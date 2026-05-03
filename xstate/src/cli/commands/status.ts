// =============================================================================
// cli/commands/status.ts
// `study status`
// Prints a full read-only summary of the current machine state.
// No transitions fired. Safe to run at any time.
// =============================================================================

import { dispatch, getContext } from '../../runtime.ts';
import { loadConfig } from '../../config.ts';
import { sumDailyLog } from '../../selector.ts';
import { schedulerDateString } from '../../machine/theory-heavy.ts';
import { printStatus } from '../display.ts';
import { resolveOrphanIfPresent } from '../resolveOrphan.ts';

export async function cmdStatus(): Promise<void> {
  await resolveOrphanIfPresent();
  dispatch({ type: 'DAY_TICK' });
  const ctx    = getContext();
  const config = loadConfig();
  const windowed = sumDailyLog(ctx, schedulerDateString(config.dayStartHour));
  printStatus(ctx, config, windowed);
}
