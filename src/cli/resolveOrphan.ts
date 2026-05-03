// =============================================================================
// cli/resolveOrphan.ts
// Called at the start of every CLI command.
// If an orphaned session is detected, blocks and prompts for resolution
// before the command proceeds. Returns after state is clean.
// =============================================================================

import { detectOrphan, formatMs } from '../orphan.ts';
import { getContext, dispatch } from '../runtime.ts';
import { printOrphan, printError, printSuccess } from './display.ts';
import { recordSession } from '../stats.ts';
import { loadConfig } from '../config.ts';
import type { Category } from '../types.ts';
import { PRACTICE_SUB_TO_TEST_TYPE } from '../types.ts';

export async function resolveOrphanIfPresent(): Promise<void> {
  const ctx    = getContext();
  const orphan = detectOrphan(ctx);
  if (!orphan) return;

  printOrphan(orphan);

  const choice = await promptChar(['r', 'd', 'a']);

  switch (choice) {
    case 'r':
      dispatch({ type: 'RESUMED' });
      printSuccess('Session resumed. Run `study start` to reattach the timer.');
      process.exit(0);
      break;

    case 'd': {
      // Stamp exact time, fire typed completion — same as normal timer done flow
      dispatch({ type: 'CHECKPOINT', accumulatedMs: orphan.accumulatedMs });
      fireCompletion(orphan.category, ctx.currentSession.practiceSubType);

      // Write to stats — use lastCheckpointAt as a proxy for startedAt since
      // the original wallClockStart isn't stored in context
      const config = loadConfig();
      const startedAt = orphan.lastCheckpointAt - orphan.accumulatedMs;
      recordSession(
        orphan.category,
        startedAt,
        orphan.accumulatedMs,
        'done_now',
        config.dayStartHour,
        ctx.currentSession.practiceSubType,
        ctx.currentSession.maintenanceSubType
      );

      printSuccess(
        `Session closed. ${formatMs(orphan.accumulatedMs)} committed to ${orphan.category}.`
      );
      break;
    }

    case 'a':
      dispatch({ type: 'SESSION_ABANDONED', accumulatedMs: 0 });
      printSuccess('Session abandoned. No time committed.');
      break;
  }
}

function fireCompletion(category: Category, practiceSubType?: string): void {
  switch (category) {
    case 'theory':      dispatch({ type: 'CHAPTER_COMPLETED' });     break;
    case 'flashcards':  dispatch({ type: 'FLASHCARDS_EXHAUSTED' });  break;
    case 'maintenance': dispatch({ type: 'TIME_ELAPSED' });          break;
    case 'practice': {
      const sub      = (practiceSubType ?? 'interleaved') as keyof typeof PRACTICE_SUB_TO_TEST_TYPE;
      const testType = PRACTICE_SUB_TO_TEST_TYPE[sub] ?? 'INTERLEAVED';
      dispatch({ type: 'TEST_SUBMITTED', testType });
      break;
    }
  }
}

async function promptChar(valid: string[]): Promise<string> {
  return new Promise(resolve => {
    const stdin = process.stdin;

    if (!stdin.isTTY) {
      printError('Non-interactive terminal — cannot prompt. Run with a TTY.');
      process.exit(1);
    }

    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf-8');

    const onData = (key: string) => {
      if (key === '\u0003') {
        stdin.setRawMode(false);
        stdin.pause();
        process.exit(0);
      }
      if (valid.includes(key.toLowerCase())) {
        stdin.setRawMode(false);
        stdin.pause();
        stdin.removeListener('data', onData);
        console.log(key);
        resolve(key.toLowerCase());
      }
    };

    stdin.on('data', onData);
  });
}
