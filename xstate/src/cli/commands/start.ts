// =============================================================================
// cli/commands/start.ts — foreground timer
// --type flag forces a specific category or sub-type, bypassing the cache.
// =============================================================================

import { dispatch, getContext } from '../../runtime.ts';
import { loadConfig } from '../../config.ts';
import { resolveSelection } from '../../selector.ts';
import type {
  ActivityDescriptor,
  PracticeSubType,
  MaintenanceSubType,
  ALL_START_TYPES,
} from '../../types.ts';
import { ALL_START_TYPES as VALID_TYPES, PRACTICE_SUB_TO_TEST_TYPE } from '../../types.ts';
import { checkpoint, loadState, saveState } from '../../persistence.ts';
import { formatMs, formatMsTimer } from '../../orphan.ts';
import { recordSession, recordSnooze } from '../../stats.ts';
import {
  printActivity, printTimerLine, printTimerHelp,
  printError, printSuccess, printInfo,
  blank, rule,
} from '../display.ts';
import { loadCachedActivity, clearCachedActivity } from './whatNext.ts';
import { resolveOrphanIfPresent } from '../resolveOrphan.ts';
import chalk from 'chalk';

const CHECKPOINT_INTERVAL_MS = 60_000;

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

export async function cmdStart(typeArg?: string): Promise<void> {
  // Validate --type if provided
  if (typeArg && !VALID_TYPES.includes(typeArg.toLowerCase())) {
    printError(
      `Unknown type "${typeArg}".\nValid: ${VALID_TYPES.join(', ')}`
    );
    return;
  }

  await resolveOrphanIfPresent();

  const ctx            = getContext();
  const config         = loadConfig();
  const wallClockStart = Date.now();

  // Re-attach to existing session regardless of --type
  if (ctx.currentSession.category !== null) {
    printInfo(`Re-attaching to active ${ctx.currentSession.category} session.`);
    blank();
    await runTimer(ctx.currentSession.category, ctx.currentSession.accumulatedMs, undefined, wallClockStart);
    return;
  }

  let activity: ActivityDescriptor;

  if (typeArg) {
    // --type was given: always bypass the cache, resolve fresh
    // This is the cache bug fix — previously the cached activity from what-next
    // would override the explicit --type flag.
    clearCachedActivity();
    const selection = resolveSelection(ctx, config, typeArg.toLowerCase());
    activity = selection.activity;
    printActivity(activity);
  } else {
    // No --type: use cache from what-next if available, otherwise resolve fresh
    const cached = loadCachedActivity();
    if (cached) {
      activity = cached;
      printActivity(activity);
    } else {
      const selection = resolveSelection(ctx, config);
      activity = selection.activity;
      printActivity(activity);
    }
  }

  clearCachedActivity();
  dispatch({ type: 'SESSION_START', activity });
  await writePid(process.pid);
  await runTimer(activity.category, 0, activity.timeCeiling, wallClockStart, activity);
}

// ---------------------------------------------------------------------------
// Timer loop
// ---------------------------------------------------------------------------

async function runTimer(
  category:             ActivityDescriptor['category'],
  initialAccumulatedMs: number,
  ceilingMinutes?:      number,
  wallClockStart:       number = Date.now(),
  activity?:            ActivityDescriptor
): Promise<void> {
  printTimerHelp();

  const ceilingMs = ceilingMinutes ? ceilingMinutes * 60_000 : null;
  const config    = loadConfig();

  let accumulatedMs  = initialAccumulatedMs;
  let paused         = false;
  let lastTickStart  = Date.now();
  let lastCheckpoint = Date.now();
  let ceilWarned     = false;
  let finishing      = false;

  printTimerLine(category, accumulatedMs, paused);

  const onDone = async () => {
    if (finishing) return;
    finishing = true;
    const finalMs = computeFinalMs(accumulatedMs, paused, lastTickStart);
    clearInterval(ticker);
    restoreInput();
    process.stdout.write('\n');
    blank(); rule();
    await finishPrompt(category, finalMs, wallClockStart, config.dayStartHour, activity);
  };

  const onAbandon = () => {
    if (finishing) return;
    finishing = true;
    clearInterval(ticker);
    restoreInput();
    process.stdout.write('\n');
    blank(); rule();
    const finalMs = computeFinalMs(accumulatedMs, paused, lastTickStart);
    dispatch({ type: 'SESSION_ABANDONED', accumulatedMs: finalMs });
    recordSession(category, wallClockStart, 0, 'abandoned', config.dayStartHour);
    printSuccess('Session abandoned. No time committed.');
    process.exit(0);
  };

  const { restoreInput } = setupInput({
    onPause: () => {
      if (paused || finishing) return;
      accumulatedMs = computeFinalMs(accumulatedMs, false, lastTickStart);
      paused = true;
      process.stdout.write('\n');
      console.log(chalk.yellow('  Paused. Press r to resume.'));
      dispatch({ type: 'INTERRUPTED' });
    },
    onResume: () => {
      if (!paused || finishing) return;
      paused = false;
      lastTickStart = Date.now();
      dispatch({ type: 'RESUMED' });
    },
    onDone,
    onAbandon,
  });

  const ticker = setInterval(() => {
    if (!paused && !finishing) {
      const now = Date.now();
      accumulatedMs += now - lastTickStart;
      lastTickStart  = now;
    }
    if (!finishing) printTimerLine(category, accumulatedMs, paused);

    if (!paused && Date.now() - lastCheckpoint >= CHECKPOINT_INTERVAL_MS) {
      checkpoint(accumulatedMs);
      lastCheckpoint = Date.now();
    }

    if (ceilingMs && !ceilWarned && Date.now() - wallClockStart >= ceilingMs) {
      ceilWarned = true;
      process.stdout.write('\n');
      blank();
      console.log(chalk.yellow('  ⚠  Wall-clock ceiling reached. How are you doing?'));
      console.log(chalk.gray('  Continue with r, or wrap up with d or a.'));
      blank();
      dispatch({ type: 'CEILING_REACHED', elapsedMs: accumulatedMs });
    }
  }, 1000);
}

// ---------------------------------------------------------------------------
// Done prompt
// ---------------------------------------------------------------------------

async function finishPrompt(
  category:       ActivityDescriptor['category'],
  finalMs:        number,
  wallClockStart: number,
  dayStartHour:   number,
  activity?:      ActivityDescriptor
): Promise<void> {
  console.log(chalk.gray(`  ${formatMsTimer(finalMs)} logged to ${category}.`));
  blank();
  console.log(`  ${chalk.cyan('n')}  Done for now  ${chalk.gray('— may come back today')}`);
  console.log(`  ${chalk.cyan('t')}  Done for today ${chalk.gray('— skip until tomorrow')}`);
  blank();
  process.stdout.write(chalk.gray('  choice: '));

  const choice = await readChar(['n', 't']);
  console.log(choice);
  blank();

  fireCompletion(category, finalMs, activity);

  const completionType = choice === 't' ? 'done_today' : 'done_now';
  recordSession(
    category, wallClockStart, finalMs, completionType, dayStartHour,
    activity?.practiceSubType, activity?.maintenanceSubType
  );

  if (choice === 't') {
    // For practice and maintenance, snooze the specific sub-type rather than the whole category
    if (category === 'practice' && activity?.practiceSubType) {
      dispatch({ type: 'SNOOZE_SUB_TYPE', subType: activity.practiceSubType });
    } else if (category === 'maintenance' && activity?.maintenanceSubType) {
      dispatch({ type: 'SNOOZE_SUB_TYPE', subType: activity.maintenanceSubType });
    } else {
      dispatch({ type: 'SNOOZE_CATEGORY', category });
    }
    recordSnooze(category, dayStartHour);
    printSuccess(`Done for today. ${formatMs(finalMs)} committed to ${category}.`);
  } else {
    printSuccess(`Done for now. ${formatMs(finalMs)} committed to ${category}.`);
  }

  console.log(chalk.gray('  Run  study what-next  to see your next activity.'));
  blank();
  process.exit(0);
}

function fireCompletion(
  category: ActivityDescriptor['category'],
  finalMs:  number,
  activity?: ActivityDescriptor
): void {
  dispatch({ type: 'CHECKPOINT', accumulatedMs: finalMs });
  switch (category) {
    case 'theory':      dispatch({ type: 'CHAPTER_COMPLETED' });     break;
    case 'flashcards':  dispatch({ type: 'FLASHCARDS_EXHAUSTED' });  break;
    case 'maintenance': dispatch({ type: 'TIME_ELAPSED' });          break;
    case 'practice': {
      // Map sub-type to legacy TestType for the machine event
      const subType  = activity?.practiceSubType ?? 'interleaved';
      const testType = PRACTICE_SUB_TO_TEST_TYPE[subType];
      dispatch({ type: 'TEST_SUBMITTED', testType });
      break;
    }
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function computeFinalMs(accumulated: number, paused: boolean, lastTickStart: number): number {
  return paused ? accumulated : accumulated + (Date.now() - lastTickStart);
}

async function writePid(pid: number): Promise<void> {
  const existing = loadState();
  if (!existing) return;
  const snap = existing.snapshot as { context?: { currentSession?: { pid?: number } } };
  if (snap?.context?.currentSession) snap.context.currentSession.pid = pid;
  saveState(snap, existing.eventLog);
}

// ---------------------------------------------------------------------------
// Raw input
// ---------------------------------------------------------------------------

interface InputHandlers {
  onPause:   () => void;
  onResume:  () => void;
  onDone:    () => Promise<void>;
  onAbandon: () => void;
}

function setupInput(handlers: InputHandlers): { restoreInput: () => void } {
  const stdin = process.stdin;
  if (!stdin.isTTY) { printError('Timer requires a TTY.'); process.exit(1); }
  stdin.setRawMode(true); stdin.resume(); stdin.setEncoding('utf-8');

  const onData = (key: string) => {
    if (key === '\u0003') { void (async () => handlers.onAbandon())(); return; }
    switch (key.toLowerCase()) {
      case 'p': handlers.onPause();         break;
      case 'r': handlers.onResume();        break;
      case 'd': void handlers.onDone();     break;
      case 'a': handlers.onAbandon();       break;
    }
  };
  stdin.on('data', onData);
  return {
    restoreInput: () => {
      stdin.removeListener('data', onData);
      stdin.setRawMode(false);
      stdin.pause();
    },
  };
}

async function readChar(valid: string[]): Promise<string> {
  return new Promise(resolve => {
    const stdin = process.stdin;
    stdin.setRawMode(true); stdin.resume(); stdin.setEncoding('utf-8');
    const onData = (key: string) => {
      if (key === '\u0003') { stdin.setRawMode(false); stdin.pause(); process.exit(0); }
      if (valid.includes(key.toLowerCase())) {
        stdin.removeListener('data', onData);
        stdin.setRawMode(false); stdin.pause();
        resolve(key.toLowerCase());
      }
    };
    stdin.on('data', onData);
  });
}