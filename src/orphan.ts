// =============================================================================
// orphan.ts
// Detects and reports orphaned sessions on startup.
//
// An orphaned session is one where:
//   - currentSession.category is non-null (a session is marked active)
//   - currentSession.pid is non-null
//   - that PID is no longer alive
//
// Any CLI command calls checkOrphan() at startup. If an orphan is found,
// the command halts and prompts the user to resolve it before continuing.
// This ensures state is always consistent before any transition fires.
// =============================================================================

import type { SchedulerContext, OrphanInfo } from './types.ts';

/**
 * Check if the current session in context is orphaned.
 * Returns OrphanInfo if orphaned, null if everything is clean.
 */
export function detectOrphan(ctx: SchedulerContext): OrphanInfo | null {
  const session = ctx.currentSession;

  // No active session — nothing to check
  if (session.category === null) return null;

  // Session is active but has no PID — this happens if the session was
  // started but the timer process hasn't written its PID yet (race window
  // of a few ms on startup). Not an orphan.
  if (session.pid === null) return null;

  // Check if the PID is still alive
  if (isPidAlive(session.pid)) return null;

  // PID is dead — orphaned session
  return {
    category: session.category,
    accumulatedMs: session.accumulatedMs,
    lastCheckpointAt: session.lastCheckpointAt ?? Date.now(),
  };
}

/**
 * Check if a process is alive by sending signal 0.
 * Signal 0 doesn't actually send anything — it just checks existence.
 * Returns false if the process doesn't exist or we lack permission.
 */
function isPidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/**
 * Format elapsed ms as "Xh Ym Zs" or "Ym Zs" or "Zs"
 */
export function formatMs(ms: number): string {
  const totalSeconds = Math.floor(ms / 1000);
  const hours   = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  if (hours > 0 && minutes > 0) return `${hours}h ${minutes}m`;
  if (hours > 0)                 return `${hours}h`;
  if (minutes > 0)               return `${minutes}m`;
  return `${seconds}s`;
}

/** Like formatMs but always shows seconds — used by the live timer. */
export function formatMsTimer(ms: number): string {
  const totalSeconds = Math.floor(ms / 1000);
  const hours   = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  if (hours > 0) return `${hours}h ${String(minutes).padStart(2, '0')}m ${String(seconds).padStart(2, '0')}s`;
  return `${minutes}m ${String(seconds).padStart(2, '0')}s`;
}

/**
 * Calculate how long ago a timestamp was, in human-readable form.
 */
export function timeAgo(epochMs: number): string {
  const deltaMs = Date.now() - epochMs;
  return formatMs(deltaMs) + ' ago';
}
