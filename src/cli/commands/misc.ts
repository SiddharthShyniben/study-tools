// =============================================================================
// cli/commands/misc.ts
// =============================================================================

import { dispatch, getContext } from '../../runtime.ts';
import { loadConfig } from '../../config.ts';
import type { Category, HealthLevel, HealthStatus, PracticeSubType, MaintenanceSubType } from '../../types.ts';
import { printError, printSuccess, printInfo, blank } from '../display.ts';
import { resolveOrphanIfPresent } from '../resolveOrphan.ts';
import { formatMs } from '../../orphan.ts';
import { recordDeclarative, recordHealthStatusForDate } from '../../stats.ts';
import { schedulerDateString } from '../../machine/theory-heavy.ts';

// ---------------------------------------------------------------------------
// study abandon
// ---------------------------------------------------------------------------

export async function cmdAbandon(): Promise<void> {
  await resolveOrphanIfPresent();
  const ctx = getContext();
  if (ctx.currentSession.category === null) { printInfo('No active session to abandon.'); return; }
  const ms = ctx.currentSession.accumulatedMs;
  dispatch({ type: 'SESSION_ABANDONED', accumulatedMs: ms });
  printSuccess(ms > 0
    ? `Session abandoned. ${formatMs(ms)} discarded from ${ctx.currentSession.category}.`
    : 'Session abandoned. No time was accumulated.');
}

// ---------------------------------------------------------------------------
// study log <category> <minutes> [--type <subtype>]
// ---------------------------------------------------------------------------

const VALID_CATEGORIES: Category[] = ['theory', 'practice', 'flashcards', 'maintenance'];
const PRACTICE_SUBS   = ['concept_build', 'isolated_sprint', 'error_test', 'interleaved'];
const MAINTENANCE_SUBS = ['error_review', 'general'];

export async function cmdLog(categoryArg: string, minutesArg: string, opts: { type?: string } = {}): Promise<void> {
  const category = categoryArg.toLowerCase() as Category;
  if (!VALID_CATEGORIES.includes(category)) {
    printError(`Unknown category "${categoryArg}". Valid: ${VALID_CATEGORIES.join(', ')}`);
    return;
  }
  const minutes = Number(minutesArg);
  if (isNaN(minutes) || minutes <= 0) {
    printError(`Minutes must be a positive number. Got: "${minutesArg}"`);
    return;
  }
  const config     = loadConfig();
  const capMinutes = config.declarativeLogCapHours * 60;
  if (minutes > capMinutes) {
    printError(`Single log entry capped at ${capMinutes}m. Got: ${minutes}m.`);
    return;
  }

  // Validate --type if provided
  const typeArg = opts.type?.toLowerCase();
  if (typeArg) {
    if (category === 'practice' && !PRACTICE_SUBS.includes(typeArg)) {
      printError(`Unknown practice sub-type "${typeArg}". Valid: ${PRACTICE_SUBS.join(', ')}`);
      return;
    }
    if (category === 'maintenance' && !MAINTENANCE_SUBS.includes(typeArg)) {
      printError(`Unknown maintenance sub-type "${typeArg}". Valid: ${MAINTENANCE_SUBS.join(', ')}`);
      return;
    }
    if (category !== 'practice' && category !== 'maintenance') {
      printError(`--type is only valid for practice and maintenance categories.`);
      return;
    }
  }

  const practiceSubType    = (category === 'practice'    && typeArg) ? typeArg as PracticeSubType    : undefined;
  const maintenanceSubType = (category === 'maintenance' && typeArg) ? typeArg as MaintenanceSubType : undefined;

  dispatch({ type: 'LOG_SESSION', category, minutes, practiceSubType, maintenanceSubType });
  recordDeclarative(category, minutes * 60_000, config.dayStartHour, practiceSubType, maintenanceSubType);

  const typeLabel = typeArg ? ` (${typeArg})` : '';
  printSuccess(`Logged ${minutes} min of ${category}${typeLabel}.`);
}

// ---------------------------------------------------------------------------
// study health <level> [date]
// level: tired | sick | out | out-of-station | clear
// date:  YYYY-MM-DD (optional, defaults to today — retroactive if past)
// ---------------------------------------------------------------------------

const VALID_LEVELS = ['tired', 'sick', 'out', 'out-of-station', 'clear'] as const;

const LEVEL_TO_STATUS: Record<string, HealthStatus> = {
  tired:            'fatigued',
  sick:             'sick',
  out:              'out',
  'out-of-station': 'out_of_station',
};

const LEVEL_DESCRIPTIONS: Record<string, string[]> = {
  tired:            ['Health set to fatigued.', 'No new theory — flashcards and practice only.', 'Resets next day.'],
  sick:             ['Health set to sick.', 'Flashcard review only.', 'Run  study health clear  when you recover.'],
  out:              ['Health set to out.', 'No new theory — reduced daily goal (3h).', 'Resets next day.'],
  'out-of-station': ['Health set to out of station.', 'Day counts toward visual streak automatically.', 'Run  study health clear  when back.'],
};

export async function cmdHealth(levelArg: string, dateArg?: string): Promise<void> {
  const level = levelArg.toLowerCase();

  // Validate level
  if (!VALID_LEVELS.includes(level as typeof VALID_LEVELS[number])) {
    printError(`Unknown health level "${levelArg}". Valid: ${VALID_LEVELS.join(', ')}`);
    return;
  }

  // Validate date if provided
  const config = loadConfig();
  let targetDate: string;

  if (dateArg) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateArg)) {
      printError(`Invalid date format "${dateArg}". Use YYYY-MM-DD.`);
      return;
    }
    targetDate = dateArg;
  } else {
    targetDate = schedulerDateString(config.dayStartHour);
  }

  const today    = schedulerDateString(config.dayStartHour);
  const isRetro  = targetDate !== today;
  const isToday  = !isRetro;

  if (level === 'clear') {
    if (isRetro) {
      printError('Cannot retroactively clear health. Only set a specific status for past days.');
      return;
    }
    dispatch({ type: 'HEALTH_CLEARED' });
    printSuccess('Health cleared — back to nominal.');
    return;
  }

  // Write to stats (always — retroactive or not)
  const status = LEVEL_TO_STATUS[level]!;
  recordHealthStatusForDate(status, targetDate);

  // Fire machine event only for today
  if (isToday) {
    dispatch({ type: 'HEALTH_FLAGGED', level: level as HealthLevel });
  }

  blank();
  const lines = LEVEL_DESCRIPTIONS[level] ?? [];
  for (const line of lines) console.log(`  ${line}`);
  if (isRetro) console.log(`  Applied retroactively to ${targetDate}.`);
  blank();
}

// ---------------------------------------------------------------------------
// study rest
// ---------------------------------------------------------------------------

export async function cmdRest(): Promise<void> {
  await resolveOrphanIfPresent();
  dispatch({ type: 'REST_DAY_ACKNOWLEDGED' });
  printSuccess('Rest day logged. Take care of yourself.');
}