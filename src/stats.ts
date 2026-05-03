// =============================================================================
// stats.ts
// Maintains stats.json — an append-only log of daily study entries.
//
// Design:
//   - Every relevant event (session complete, abandon, health change, snooze)
//     calls into this module immediately after the machine event fires.
//   - On each write, the last entry is updated if its date matches today,
//     otherwise a fresh entry is appended.
//   - Writes are atomic: tmp file → rename. A crash mid-write never corrupts.
//   - The machine is never touched here — pure side-effect module.
// =============================================================================

import fs from 'fs';
import path from 'path';
import { getDataDir } from './config.ts';
import { schedulerDateString } from './machine/theory-heavy.ts';
import type {
  Category,
  CompletionType,
  HealthStatus,
  MaintenanceSubType,
  PracticeSubType,
  StatsDayEntry,
  StatsFile,
  StatsSession,
} from './types.ts';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

export const STATS_VERSION = 1;

function getStatsPath(): string {
  return path.join(getDataDir(), 'stats.json');
}

// ---------------------------------------------------------------------------
// Read
// ---------------------------------------------------------------------------

export function loadStats(): StatsFile {
  const p = getStatsPath();
  if (!fs.existsSync(p)) return { version: STATS_VERSION, entries: [] };

  let raw: unknown;
  try {
    raw = JSON.parse(fs.readFileSync(p, 'utf-8'));
  } catch {
    // Corrupted — back up and start fresh
    fs.copyFileSync(p, p + '.bak');
    return { version: STATS_VERSION, entries: [] };
  }

  const file = raw as StatsFile;

  // Version mismatch — back up, start fresh
  if (file.version !== STATS_VERSION) {
    fs.copyFileSync(p, p + '.bak');
    return { version: STATS_VERSION, entries: [] };
  }

  return file;
}

// ---------------------------------------------------------------------------
// Write (atomic)
// ---------------------------------------------------------------------------

function saveStats(file: StatsFile): void {
  const dir = getDataDir();
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

  const p   = getStatsPath();
  const tmp = p + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(file, null, 2) + '\n', 'utf-8');
  fs.renameSync(tmp, p);
}

// ---------------------------------------------------------------------------
// Entry resolution
// Always returns the entry for today, creating or appending as needed.
// The date check is the corruption guard — if the last entry's date doesn't
// match today, we never mutate it, we append a new one.
// ---------------------------------------------------------------------------

function todayEntry(file: StatsFile, dayStartHour: number): StatsDayEntry {
  const today = schedulerDateString(dayStartHour);
  const last  = file.entries[file.entries.length - 1];

  if (last && last.date === today) return last;

  const fresh: StatsDayEntry = {
    date:                today,
    healthStatus:        'nominal',
    sessions:            [],
    declarativeSessions: [],
    snoozeCounts:        { theory: 0, practice: 0, flashcards: 0, maintenance: 0 },
  };

  file.entries.push(fresh);
  return fresh;
}

// ---------------------------------------------------------------------------
// Public event handlers
// Called from the CLI layer immediately after dispatch().
// ---------------------------------------------------------------------------

/**
 * Record a completed or abandoned session.
 * startedAt is the wall-clock epoch ms when the session began.
 */
export function recordSession(
  category:           Category,
  startedAt:          number,
  durationMs:         number,
  completionType:     CompletionType,
  dayStartHour:       number,
  practiceSubType?:   PracticeSubType,
  maintenanceSubType?: MaintenanceSubType
): void {
  const file  = loadStats();
  const entry = todayEntry(file, dayStartHour);

  const session: StatsSession = {
    category, startedAt, durationMs, completionType,
    ...(practiceSubType   ? { practiceSubType }   : {}),
    ...(maintenanceSubType ? { maintenanceSubType } : {}),
  };
  entry.sessions.push(session);

  saveStats(file);
}

/**
 * Record an offline declarative log entry.
 */
export function recordDeclarative(
  category:           Category,
  durationMs:         number,
  dayStartHour:       number,
  practiceSubType?:   PracticeSubType,
  maintenanceSubType?: MaintenanceSubType
): void {
  const file  = loadStats();
  const entry = todayEntry(file, dayStartHour);

  entry.declarativeSessions.push({
    category, durationMs,
    ...(practiceSubType    ? { practiceSubType }    : {}),
    ...(maintenanceSubType ? { maintenanceSubType } : {}),
  });

  saveStats(file);
}

/**
 * Update health status for a specific date (today or retroactive).
 * Always overrides — no severity guard. The caller decides the status.
 * Creates an entry for the date if one doesn't exist.
 * Inserts in chronological order for retroactive writes.
 */
export function recordHealthStatusForDate(status: HealthStatus, date: string): void {
  const file    = loadStats();
  const existing = file.entries.find(e => e.date === date);

  if (existing) {
    existing.healthStatus = status;
  } else {
    // Insert in sorted order
    const fresh: StatsDayEntry = {
      date,
      healthStatus:        status,
      sessions:            [],
      declarativeSessions: [],
      snoozeCounts:        { theory: 0, practice: 0, flashcards: 0, maintenance: 0 },
    };
    const idx = file.entries.findIndex(e => e.date > date);
    if (idx === -1) {
      file.entries.push(fresh);
    } else {
      file.entries.splice(idx, 0, fresh);
    }
  }

  saveStats(file);
}

/** Legacy alias for today — used by resolveOrphan and other callers. */
export function recordHealthStatus(status: HealthStatus, dayStartHour: number): void {
  const today = schedulerDateString(dayStartHour);
  recordHealthStatusForDate(status, today);
}

/**
 * Increment the snooze count for a category today.
 */
export function recordSnooze(category: Category, dayStartHour: number): void {
  const file  = loadStats();
  const entry = todayEntry(file, dayStartHour);

  entry.snoozeCounts[category]++;

  saveStats(file);
}