// =============================================================================
// persistence.ts
// Reads and writes state.json. No machine logic — pure I/O.
//
// Versioning:
//   STATE_VERSION is bumped whenever the context shape changes in a way that
//   would break snapshot restoration. On load, if versions differ, the user
//   is warned and the old file is not restored — a fresh state is used instead.
//
// Hydration:
//   After snapshot restoration, hydrateContext() fills in any fields that are
//   missing from an older snapshot with safe defaults. This handles additions
//   that don't require a full version bump.
// =============================================================================

import fs from 'fs';
import { getStatePath, getDataDir } from './config.ts';
import type { PersistedState, SchedulerEvent, SchedulerContext, TimeByCategory } from './types.ts';

export const STATE_VERSION = 6;

// ---------------------------------------------------------------------------
// Read
// ---------------------------------------------------------------------------

export function loadState(): PersistedState | null {
  const statePath = getStatePath();
  if (!fs.existsSync(statePath)) return null;

  let raw: unknown;
  try {
    raw = JSON.parse(fs.readFileSync(statePath, 'utf-8'));
  } catch {
    throw new Error(
      `state.json is malformed JSON.\nBack up and delete to start fresh: ${statePath}`
    );
  }

  const persisted = raw as PersistedState;

  // Version mismatch — warn and return null so caller starts fresh
  if (persisted.version !== STATE_VERSION) {
    const bakPath = statePath + '.bak';
    fs.copyFileSync(statePath, bakPath);
    // Delete the old file so subsequent loadState() calls return null cleanly
    // instead of re-triggering the warning on every call within the same command.
    fs.unlinkSync(statePath);
    console.error(
      `\n  ⚠  state.json version mismatch (found v${persisted.version ?? 0}, expected v${STATE_VERSION}).`
    );
    console.error(`  Your old state has been backed up to state.json.bak`);
    console.error(`  Starting fresh.\n`);
    return null;
  }

  // Hydrate missing fields introduced since last save
  hydrateSnapshot(persisted.snapshot);

  return persisted;
}

// ---------------------------------------------------------------------------
// Hydration
// Fills in any fields that might be missing from an older compatible snapshot.
// Safe to run on every load — it's a no-op if fields already exist.
// ---------------------------------------------------------------------------

const EMPTY_TIME: TimeByCategory = { theory: 0, practice: 0, flashcards: 0, maintenance: 0 };
const EMPTY_PRACTICE = () => ({ concept_build: 0, isolated_sprint: 0, error_test: 0, interleaved: 0 });
const EMPTY_MAINTENANCE = () => ({ error_review: 0, general: 0 });

function hydrateSnapshot(snapshot: unknown): void {
  const ctx = (snapshot as { context?: Partial<SchedulerContext> })?.context;
  if (!ctx) return;

  ctx.dailyLog ??= [];
  ctx.practiceTimeByType    ??= EMPTY_PRACTICE();
  ctx.maintenanceTimeByType ??= EMPTY_MAINTENANCE();
  ctx.lastSessionWasPractice ??= false;
  ctx.effectiveStreak        ??= ctx.productiveStreak ?? 0;

  if (!ctx.dailyState) {
    ctx.dailyState = {
      date: '', snoozedToday: [], snoozedSubTypesToday: [],
      todayMsByCategory: { ...EMPTY_TIME },
      todayPracticeTimeByType: EMPTY_PRACTICE(),
      todayMaintenanceTimeByType: EMPTY_MAINTENANCE(),
    };
  } else {
    const daily = ctx.dailyState as unknown as Record<string, unknown>;
    if (daily['flashcardsDoneToday'] !== undefined) delete daily['flashcardsDoneToday'];
    ctx.dailyState.snoozedToday        ??= [];
    (ctx.dailyState as unknown as Record<string, unknown>)['snoozedSubTypesToday'] ??= [];
    ctx.dailyState.todayMsByCategory   ??= { ...EMPTY_TIME };
    const d = ctx.dailyState as unknown as Record<string, unknown>;
    d['todayPracticeTimeByType']    ??= EMPTY_PRACTICE();
    d['todayMaintenanceTimeByType'] ??= EMPTY_MAINTENANCE();
  }

  if (ctx.currentSession) {
    ctx.currentSession.accumulatedMs        ??= 0;
    ctx.currentSession.activelyWorking      ??= false;
    ctx.currentSession.pid                  ??= null;
    ctx.currentSession.workStartedAt        ??= null;
    ctx.currentSession.lastCheckpointAt     ??= null;
    ctx.currentSession.timeCeiling          ??= null;
    ctx.currentSession.category             ??= null;
    ctx.currentSession.activityDetail       ??= null;
    ctx.currentSession.terminationCondition ??= null;
  }

  if (ctx.timeByCategory) {
    ctx.timeByCategory.theory      ??= 0;
    ctx.timeByCategory.practice    ??= 0;
    ctx.timeByCategory.flashcards  ??= 0;
    ctx.timeByCategory.maintenance ??= 0;
  }
}

// ---------------------------------------------------------------------------
// Write (atomic)
// ---------------------------------------------------------------------------

export function saveState(
  snapshot: unknown,
  existingLog: PersistedState['eventLog'] = [],
  newEvent?: SchedulerEvent
): void {
  const dir = getDataDir();
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

  const eventLog = newEvent
    ? [...existingLog, { timestamp: new Date().toISOString(), event: newEvent }]
    : existingLog;

  const state: PersistedState = {
    version: STATE_VERSION,
    savedAt: new Date().toISOString(),
    snapshot,
    eventLog,
  };

  const statePath = getStatePath();
  const tmpPath = statePath + '.tmp';
  fs.writeFileSync(tmpPath, JSON.stringify(state, null, 2) + '\n', 'utf-8');
  fs.renameSync(tmpPath, statePath);
}

// ---------------------------------------------------------------------------
// Checkpoint — updates accumulatedMs in place without a full machine transition
// ---------------------------------------------------------------------------

export function checkpoint(accumulatedMs: number): void {
  const existing = loadState();
  if (!existing) return;

  const snap = existing.snapshot as {
    context?: { currentSession?: { accumulatedMs?: number; lastCheckpointAt?: number } };
  };

  if (snap?.context?.currentSession) {
    snap.context.currentSession.accumulatedMs = accumulatedMs;
    snap.context.currentSession.lastCheckpointAt = Date.now();
  }

  saveState(snap, existing.eventLog);
}