// =============================================================================
// cli/commands/whatNext.ts — `study what-next`
// Machine decides everything. No practice prompt.
// Cache is written but start --type overrides it (bug fix).
// =============================================================================

import fs from 'fs';
import path from 'path';
import { getContext, dispatch } from '../../runtime.ts';
import { loadConfig, getDataDir } from '../../config.ts';
import { resolveSelection, sumDailyLog } from '../../selector.ts';
import { schedulerDateString } from '../../machine/theory-heavy.ts';
import type { ActivityDescriptor } from '../../types.ts';
import { printWhatNextPanel, printInfo, blank } from '../display.ts';
import { resolveOrphanIfPresent } from '../resolveOrphan.ts';

export async function cmdWhatNext(): Promise<void> {
  await resolveOrphanIfPresent();
  dispatch({ type: 'DAY_TICK' });

  const ctx    = getContext();
  const config = loadConfig();

  if (ctx.currentSession.category !== null) {
    printInfo(
      `Session already active: ${ctx.currentSession.category}. ` +
      `Run \`study start\` to reattach, or \`study abandon\` to cancel it.`
    );
    return;
  }

  const selection  = resolveSelection(ctx, config);
  const windowed   = sumDailyLog(ctx, schedulerDateString(config.dayStartHour));
  printWhatNextPanel(selection, ctx, config, windowed);

  console.log(`  Run  study start  to begin.`);
  blank();

  cacheActivity(selection.activity);
}

// ---------------------------------------------------------------------------
// Activity cache
// Written by what-next, read by start ONLY when no --type is given.
// If --type is passed, start ignores this file entirely.
// ---------------------------------------------------------------------------

function cachePath(): string { return path.join(getDataDir(), 'pending-activity.json'); }

export function cacheActivity(activity: ActivityDescriptor): void {
  fs.writeFileSync(cachePath(), JSON.stringify(activity, null, 2) + '\n', 'utf-8');
}

export function loadCachedActivity(): ActivityDescriptor | null {
  const p = cachePath();
  if (!fs.existsSync(p)) return null;
  try { return JSON.parse(fs.readFileSync(p, 'utf-8')) as ActivityDescriptor; }
  catch { return null; }
}

export function clearCachedActivity(): void {
  const p = cachePath();
  if (fs.existsSync(p)) fs.unlinkSync(p);
}
