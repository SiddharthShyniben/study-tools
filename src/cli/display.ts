// =============================================================================
// cli/display.ts
// All terminal output lives here. No chalk calls outside this file.
// =============================================================================

import chalk, { type ChalkInstance } from 'chalk';
import type {
  ActivityDescriptor,
  Category,
  SchedulerContext,
  OrphanInfo,
  PracticeSubType,
  MaintenanceSubType,
  TimeByCategory,
  SchedulerConfig,
} from '../types.ts';
import { formatMs, formatMsTimer, timeAgo } from '../orphan.ts';
import type { Selection } from '../selector.ts';

// ---------------------------------------------------------------------------
// Colours
// ---------------------------------------------------------------------------

const C = {
  primary:   chalk.white.bold,
  secondary: chalk.dim,
  good:      chalk.green,
  warn:      chalk.yellow,
  error:     chalk.red,
  accent:    chalk.cyan,
  muted:     chalk.gray,
  label:     chalk.white,
};

const WIDTH     = 62;
const BAR_WIDTH = 24;

// ---------------------------------------------------------------------------
// Structural
// ---------------------------------------------------------------------------

export function rule(): void  { console.log(C.muted('─'.repeat(WIDTH))); }
export function blank(): void { console.log(); }

export function header(text: string): void {
  blank();
  console.log(C.primary(text));
  rule();
}

// ---------------------------------------------------------------------------
// Category styling
// ---------------------------------------------------------------------------

const CATEGORY_LABEL: Record<Category, string> = {
  theory:      'THEORY',
  practice:    'PRACTICE',
  flashcards:  'FLASHCARDS',
  maintenance: 'MAINTENANCE',
};

const CATEGORY_COLOUR: Record<Category, ChalkInstance> = {
  theory:      chalk.blue.bold,
  practice:    chalk.magenta.bold,
  flashcards:  chalk.cyan.bold,
  maintenance: chalk.yellow.bold,
};

const PRACTICE_SUB_LABEL: Record<PracticeSubType, string> = {
  concept_build:   'Concept-build',
  isolated_sprint: 'Isolated sprint',
  error_test:      'Error test',
  interleaved:     'Interleaved',
};

const MAINTENANCE_SUB_LABEL: Record<MaintenanceSubType, string> = {
  error_review: 'Error log review',
  general:      'General maintenance',
};

// ---------------------------------------------------------------------------
// Activity
// ---------------------------------------------------------------------------

export function printActivity(activity: ActivityDescriptor): void {
  const catColour = CATEGORY_COLOUR[activity.category];
  blank();
  console.log(`  ${catColour(CATEGORY_LABEL[activity.category])}`);

  if (activity.practiceSubType) {
    console.log(`  ${C.secondary('type')}  ${PRACTICE_SUB_LABEL[activity.practiceSubType]}`);
  }
  if (activity.maintenanceSubType) {
    console.log(`  ${C.secondary('type')}  ${MAINTENANCE_SUB_LABEL[activity.maintenanceSubType]}`);
  }
  console.log(`  ${C.secondary('task')}  ${activity.detail}`);

  const tc = activity.terminationCondition;
  const endsText =
    tc.type === 'time'  ? `${tc.value} minutes` :
    tc.type === 'quota' ? 'until queue is empty' :
                          'until unit is complete';
  console.log(`  ${C.secondary('ends')}  ${endsText}`);

  if (activity.timeCeiling) {
    console.log(`  ${C.secondary('ceil')}  ${activity.timeCeiling}m wall-clock max`);
  }
  if (activity.healthModifier !== 'normal') {
    blank();
    const note = activity.healthModifier === 'reduced'
      ? '⚠  Reduced mode — no new theory today'
      : '⚠  Minimal mode — review only';
    console.log(`  ${C.warn(note)}`);
  }
  blank();
}

// ---------------------------------------------------------------------------
// What-next panel — activity + internals + ratio context + daily progress
// ---------------------------------------------------------------------------

export function printWhatNextPanel(
  selection:    Selection,
  ctx:          SchedulerContext,
  config:       SchedulerConfig,
  windowedTime: TimeByCategory
): void {
  header('What\'s next');
  printActivity(selection.activity);

  // Internals — show why this was chosen
  if (selection.topReason) {
    console.log(`  ${C.secondary('why')}   ${selection.topReason}`);
  }
  if (selection.subReason) {
    console.log(`  ${C.secondary('     ')}  ${C.muted(selection.subReason)}`);
  }
  blank();

  rule();
  blank();
  printTimeDistribution(windowedTime, config.targetRatios, config.ratioWindowDays);
  blank();
  rule();
  blank();
  printDailyProgress(ctx, config);
  blank();
}

// ---------------------------------------------------------------------------
// Status
// ---------------------------------------------------------------------------

export function printStatus(ctx: SchedulerContext, config?: SchedulerConfig, windowedTime?: TimeByCategory): void {
  header('Study Scheduler');

  const healthLabel =
    ctx.healthModifier === 'normal'         ? C.good('Nominal') :
    ctx.healthModifier === 'reduced'        ? C.warn('Fatigued') :
    ctx.healthModifier === 'out'            ? C.warn('Out') :
    ctx.healthModifier === 'out_of_station' ? C.muted('Out of station') :
                                              C.error('Sick');
  const streakLabel = ctx.productiveStreak === 0
    ? C.muted('no streak')
    : C.good(`${ctx.productiveStreak}d streak`);
  const snoozed  = ctx.dailyState.snoozedToday ?? [];
  const fcLabel  = snoozed.includes('flashcards')
    ? chalk.gray('cards snoozed')
    : chalk.cyan('cards pending');

  console.log(`  ${healthLabel}   ${streakLabel}   ${fcLabel}`);
  blank();

  printTimeDistribution(windowedTime ?? ctx.timeByCategory, config?.targetRatios, config?.ratioWindowDays);

  if (config) {
    blank();
    rule();
    blank();
    printDailyProgress(ctx, config);
  }

  if (ctx.currentSession.category) {
    blank();
    rule();
    blank();
    printActiveSession(ctx);
  }

  blank();
}

// ---------------------------------------------------------------------------
// Daily progress panel
// Shows: today's total · still needed to hit goal · time until sleep
// ---------------------------------------------------------------------------

export function printDailyProgress(
  ctx: SchedulerContext,
  config: SchedulerConfig
): void {
  const todayMs    = Object.values(ctx.dailyState.todayMsByCategory).reduce((a, b) => a + b, 0);
  const mod        = ctx.healthModifier;

  // Effective goal — null means "any activity counts" or "always counts"
  const goalMs: number | null =
    mod === 'minimal'        ? null :
    mod === 'out_of_station' ? null :
    mod === 'reduced'        ? config.fatiguedDayMinHours * 3_600_000 :
    mod === 'out'            ? config.outDayMinHours       * 3_600_000 :
                               config.productiveDayMinHours * 3_600_000;

  const untilSleep = msUntilSleep(config.sleepHour);

  if (goalMs === null) {
    // sick or out_of_station — just show today's time with a note
    const label = mod === 'out_of_station' ? 'out of station' : 'sick day';
    const todayStr = C.primary(formatMs(todayMs) || '0m');
    console.log(`  ${todayStr} today  ${C.muted(`(${label} — goal waived)`)}`);
    return;
  }

  const pct       = Math.min(1, todayMs / goalMs);
  const barFilled = Math.round(pct * BAR_WIDTH);
  const barEmpty  = BAR_WIDTH - barFilled;
  const barColour = pct >= 1 ? chalk.green : pct >= 0.5 ? chalk.cyan : chalk.red;
  const bar       = barColour('█'.repeat(barFilled)) + C.muted('░'.repeat(barEmpty));

  const goalHours = goalMs / 3_600_000;
  const todayStr  = C.primary(formatMs(todayMs) || '0m');
  const goalStr   = C.muted(`/ ${goalHours}h goal`);
  const goalNote  = mod !== 'normal' ? C.muted(` (${mod})`) : '';

  console.log(`  ${bar}  ${todayStr} ${goalStr}${goalNote}`);
  blank();

  const pendingMs = Math.max(0, goalMs - todayMs);
  if (pct >= 1) {
    console.log(`  ${C.good('✓ Daily goal reached.')}  ${C.muted(formatMs(untilSleep) + ' until sleep')}`);
  } else {
    console.log(`  ${C.warn(formatMs(pendingMs) + ' to go')}`);
  }
}

/** Milliseconds from now until the next occurrence of sleepHour. */
function msUntilSleep(sleepHour: number): number {
  const now    = new Date();
  const target = new Date(now);
  target.setHours(sleepHour, 0, 0, 0);
  if (target <= now) target.setDate(target.getDate() + 1);
  return target.getTime() - now.getTime();
}

// ---------------------------------------------------------------------------
// Time distribution
// ---------------------------------------------------------------------------

function printTimeDistribution(
  time: TimeByCategory,
  targets?: { theory: number; practice: number; flashcards: number; maintenance: number },
  windowDays?: number
): void {
  const total = Object.values(time).reduce((a, b) => a + b, 0);
  const rows: Array<{ cat: Category; label: string }> = [
    { cat: 'theory',      label: 'Theory' },
    { cat: 'practice',    label: 'Practice' },
    { cat: 'flashcards',  label: 'Flashcards' },
    { cat: 'maintenance', label: 'Maint.' },
  ];

  if (windowDays !== undefined) {
    console.log(`  ${C.secondary(`last ${windowDays} days`)}`);
    blank();
  }

  for (const { cat, label } of rows) {
    const ms     = time[cat];
    const actual = total > 0 ? (ms / total) * 100 : 0;
    const target = targets?.[cat];

    let barColour: ChalkInstance = chalk.cyan;
    let pctColour: ChalkInstance = chalk.cyan;
    if (target !== undefined && total > 0) {
      const delta = actual - target;
      if      (delta < -8) { barColour = chalk.red;    pctColour = chalk.red; }
      else if (delta >  8) { barColour = chalk.yellow; pctColour = chalk.yellow; }
      else                 { barColour = chalk.green;  pctColour = chalk.green; }
    }

    const bar      = renderBar(actual, BAR_WIDTH, barColour);
    const pctStr   = total > 0 ? `${actual.toFixed(0)}%`.padStart(4) : '  —';
    const timeStr  = C.muted(ms > 0 ? formatMs(ms) : '—');
    const labelPad = label.padEnd(10);
    const targetStr = target !== undefined ? C.muted(` / ${target}%`) : '';

    console.log(`  ${C.label(labelPad)}  ${bar}  ${pctColour(pctStr)}${targetStr}  ${timeStr}`);
  }
}

function renderBar(pct: number, width: number, colour: ChalkInstance): string {
  const filled = Math.round((pct / 100) * width);
  const empty  = width - filled;
  return colour('█'.repeat(Math.max(0, filled))) + C.muted('░'.repeat(Math.max(0, empty)));
}

function printActiveSession(ctx: SchedulerContext): void {
  const s         = ctx.currentSession;
  const cat       = s.category!;
  const catColour = CATEGORY_COLOUR[cat];
  const accMs     = s.accumulatedMs +
    (s.activelyWorking && s.workStartedAt ? Date.now() - s.workStartedAt : 0);
  const stateLabel = s.activelyWorking ? C.good('running') : C.warn('paused');

  console.log(`  ${catColour(CATEGORY_LABEL[cat])}  ${C.primary(formatMs(accMs))}  ${stateLabel}`);
  if (s.activityDetail) console.log(`  ${C.muted(s.activityDetail)}`);
}

// ---------------------------------------------------------------------------
// Timer
// ---------------------------------------------------------------------------

const ERASE_LINE = '\r\x1b[2K';

export function printTimerLine(
  category: Category,
  accumulatedMs: number,
  paused: boolean
): void {
  const time   = formatMsTimer(accumulatedMs);
  const state  = paused ? C.warn('PAUSED') : C.good('●');
  const suffix = paused ? '' : C.muted(' running');
  process.stdout.write(
    `${ERASE_LINE}  ${CATEGORY_COLOUR[category](CATEGORY_LABEL[category])}  ${C.primary(time)}  ${state}${suffix}`
  );
}

export function printTimerHelp(): void {
  console.log(C.muted('  p = pause   r = resume   d = done   a = abandon'));
  blank();
}

// ---------------------------------------------------------------------------
// Orphan
// ---------------------------------------------------------------------------

export function printOrphan(orphan: OrphanInfo): void {
  blank();
  console.log(C.warn('  ⚠  Orphaned session detected'));
  rule();
  console.log(`  ${C.label('Category')}     ${CATEGORY_LABEL[orphan.category]}`);
  console.log(`  ${C.label('Accumulated')}  ${formatMs(orphan.accumulatedMs)}`);
  console.log(`  ${C.label('Last seen')}    ${timeAgo(orphan.lastCheckpointAt)}`);
  blank();
  console.log(C.muted('  Terminal closed unexpectedly. Resolve to continue:'));
  blank();
  console.log(`  ${C.accent('r')}  Resume`);
  console.log(`  ${C.accent('d')}  Mark done — commit ${formatMs(orphan.accumulatedMs)}`);
  console.log(`  ${C.accent('a')}  Abandon — discard time`);
  blank();
}

// ---------------------------------------------------------------------------
// Messages
// ---------------------------------------------------------------------------

export function printError(msg: string): void   { console.error(`\n  ${C.error('✗')}  ${msg}\n`); }
export function printSuccess(msg: string): void { console.log(`\n  ${C.good('✓')}  ${msg}\n`); }
export function printInfo(msg: string): void    { console.log(`\n  ${C.accent('→')}  ${msg}\n`); }

// ---------------------------------------------------------------------------
// Practice prompt
// ---------------------------------------------------------------------------

export function printPracticePrompt(): void {
  blank();
  console.log(`  ${C.secondary('What fits right now?')}`);
  blank();
  console.log(`  ${C.accent('1')}  Just finished a chapter's theory   ${C.muted('→ concept-building')}`);
  console.log(`  ${C.accent('2')}  A chapter needs intensive drilling  ${C.muted('→ isolated sprint')}`);
  console.log(`  ${C.accent('3')}  Error backlog is large              ${C.muted('→ error test')}`);
  console.log(`  ${C.accent('4')}  None of the above                  ${C.muted('→ interleaved')}`);
  blank();
  process.stdout.write(`  ${C.muted('choice:')} `);
}

// ---------------------------------------------------------------------------
// Welcome
// ---------------------------------------------------------------------------

export function printWelcome(): void {
  blank();
  console.log(C.primary('  Study Scheduler'));
  console.log(C.muted('  JEE 2027 — statechart-based planner'));
  blank();
}
