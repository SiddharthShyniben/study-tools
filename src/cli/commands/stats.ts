// =============================================================================
// cli/commands/stats.ts
// `study stats`
// Renders all-time statistics from stats.json.
// Pure read — no machine events, no state changes.
// =============================================================================

import chalk, { type ChalkInstance } from 'chalk';
import { loadStats } from '../../stats.ts';
import { loadConfig } from '../../config.ts';
import { formatMs } from '../../orphan.ts';
import { blank, rule, header } from '../display.ts';
import type { Category, HealthStatus, StatsDayEntry } from '../../types.ts';

// ---------------------------------------------------------------------------
// Category colours (consistent with display.ts)
// ---------------------------------------------------------------------------

const CAT_COLOUR: Record<Category, ChalkInstance> = {
  theory:      chalk.blue,
  practice:    chalk.magenta,
  flashcards:  chalk.cyan,
  maintenance: chalk.yellow,
};
const CAT_LABEL: Record<Category, string> = {
  theory: 'Theory', practice: 'Practice', flashcards: 'Flashcards', maintenance: 'Maint.',
};
const HEALTH_COLOUR: Record<HealthStatus, ChalkInstance> = {
  nominal:        chalk.green,
  fatigued:       chalk.yellow,
  sick:           chalk.red,
  out:            chalk.yellow,
  out_of_station: chalk.gray,
};
const CATS: Category[] = ['theory', 'practice', 'flashcards', 'maintenance'];

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

export async function cmdStats(): Promise<void> {
  const file   = loadStats();
  const config = loadConfig();
  const entries = file.entries;

  if (entries.length === 0) {
    blank();
    console.log(chalk.gray('  No study data yet. Complete some sessions first.'));
    blank();
    return;
  }

  header('Study Statistics');

  printAllTimeSummary(entries, config.productiveDayMinHours);
  blank();
  rule();
  blank();
  printLast7Days(entries, config.productiveDayMinHours);
  blank();
  rule();
  blank();
  printInsights(entries, config.productiveDayMinHours);
  blank();
}

// ---------------------------------------------------------------------------
// All-time summary bar
// ---------------------------------------------------------------------------

function printAllTimeSummary(entries: StatsDayEntry[], goalHours: number): void {
  const totalMs   = sumAll(entries);
  const totalCat  = sumByCategory(entries);
  const goalMs    = goalHours * 3_600_000;
  const daysHit   = entries.filter(e => dayTotalMs(e) >= goalMs).length;
  const totalDays = entries.length;

  console.log(chalk.white.bold(`  All time  `) + chalk.gray(`${totalDays} days tracked`));
  blank();

  // Segmented horizontal bar — one block per category
  printSegmentedBar(totalCat, totalMs, 56);
  blank();

  // Totals per category
  for (const cat of CATS) {
    const ms  = totalCat[cat];
    const pct = totalMs > 0 ? ((ms / totalMs) * 100).toFixed(1) : '0.0';
    const lbl = CAT_LABEL[cat].padEnd(10);
    console.log(`  ${CAT_COLOUR[cat](lbl)}  ${chalk.white(formatMs(ms).padStart(8))}  ${chalk.gray(pct + '%')}`);
  }

  blank();
  console.log(
    `  ${chalk.white('Total')}       ${chalk.white.bold(formatMs(totalMs))}  ` +
    chalk.gray(`across ${totalDays} days  ·  ${daysHit}/${totalDays} days hit goal`)
  );
}

// ---------------------------------------------------------------------------
// Last 7 days — one row per day with segmented bar and health indicator
// ---------------------------------------------------------------------------

function printLast7Days(entries: StatsDayEntry[], goalHours: number): void {
  const goalMs  = goalHours * 3_600_000;
  const last7   = entries.slice(-7);
  const maxMs   = Math.max(...last7.map(dayTotalMs), goalMs);

  console.log(chalk.white.bold('  Last 7 days'));
  blank();

  for (const entry of last7) {
    const total  = dayTotalMs(entry);
    const catMs  = sumByCategory([entry]);
    const health = entry.healthStatus;

    // Date label
    const dateLabel = formatDate(entry.date);

    // Health dot on the left
    const dot = HEALTH_COLOUR[health]('●');

    // Segmented bar scaled to maxMs, width 36
    const BAR_W = 36;
    const bar   = renderSegmentedBar(catMs, total, maxMs, BAR_W);

    // Time label
    const timeLabel = total > 0 ? chalk.white(formatMs(total)) : chalk.gray('—');

    // Goal marker
    const hitGoal = total >= goalMs ? chalk.green(' ✓') : '';

    console.log(`  ${dot}  ${chalk.gray(dateLabel)}  ${bar}  ${timeLabel}${hitGoal}`);
  }

  blank();

  // Legend
  const legend = CATS
    .map(c => CAT_COLOUR[c]('█ ' + CAT_LABEL[c]))
    .join(chalk.gray('  '));
  console.log(`  ${legend}`);
  console.log(
    `  ${chalk.green('●')} nominal  ` +
    `${chalk.yellow('●')} fatigued  ` +
    `${chalk.red('●')} sick`
  );
}

// ---------------------------------------------------------------------------
// Insights — computed stats in natural sentences and small tables
// ---------------------------------------------------------------------------

function printInsights(entries: StatsDayEntry[], goalHours: number): void {
  const goalMs = goalHours * 3_600_000;

  console.log(chalk.white.bold('  Insights'));
  blank();

  // --- Consistency ---
  const last14  = entries.slice(-14);
  const daysHit = last14.filter(e => dayTotalMs(e) >= goalMs).length;
  console.log(`  Consistency     ${chalk.white(`${daysHit} of last ${last14.length} days`)} hit the daily goal`);

  // --- Average daily time ---
  const totalMs  = sumAll(entries);
  const avgMs    = entries.length > 0 ? totalMs / entries.length : 0;
  console.log(`  Avg daily       ${chalk.white(formatMs(avgMs))}`);

  // --- Average per category ---
  const catMs = sumByCategory(entries);
  for (const cat of CATS) {
    const avg = entries.length > 0 ? catMs[cat] / entries.length : 0;
    if (avg > 0) {
      console.log(`  Avg ${CAT_LABEL[cat].padEnd(11)} ${CAT_COLOUR[cat](formatMs(avg))}`);
    }
  }

  blank();

  // --- Best day / best week ---
  const bestDay = entries.reduce<StatsDayEntry | null>(
    (best, e) => (!best || dayTotalMs(e) > dayTotalMs(best)) ? e : best, null
  );
  if (bestDay) {
    console.log(
      `  Best day        ${chalk.white(formatDate(bestDay.date))}  ` +
      chalk.white.bold(formatMs(dayTotalMs(bestDay)))
    );
  }

  const bestWeek = findBestWeek(entries);
  if (bestWeek) {
    console.log(
      `  Best week       ${chalk.white(`${formatDate(bestWeek.start)} – ${formatDate(bestWeek.end)}`)}  ` +
      chalk.white.bold(formatMs(bestWeek.totalMs))
    );
  }

  blank();

  // --- Longest single session per category ---
  console.log('  Longest sessions');
  for (const cat of CATS) {
    const longest = longestSession(entries, cat);
    if (longest) {
      console.log(
        `  ${CAT_LABEL[cat].padEnd(12)} ${CAT_COLOUR[cat](formatMs(longest.durationMs))}  ` +
        chalk.gray(formatDate(longest.date))
      );
    }
  }

  blank();

  // --- Most productive time of day ---
  const peakHour = mostProductiveHour(entries);
  if (peakHour !== null) {
    console.log(`  Peak hour       ${chalk.white(formatHour(peakHour))}`);
  }

  // --- Goal hit time ---
  const avgGoalHour = averageGoalHitHour(entries, goalMs);
  if (avgGoalHour !== null) {
    console.log(`  Goal hit avg    ${chalk.white(formatHour(avgGoalHour))} (when hit)`);
  }

  blank();

  // --- Ratio drift ---
  printRatioDrift(entries);

  // --- Snooze patterns ---
  printSnoozeSummary(entries);
}

// ---------------------------------------------------------------------------
// Ratio drift — compare oldest third vs most recent third of days
// ---------------------------------------------------------------------------

function printRatioDrift(entries: StatsDayEntry[]): void {
  if (entries.length < 6) return;

  const third  = Math.floor(entries.length / 3);
  const early  = entries.slice(0, third);
  const recent = entries.slice(-third);

  const earlyMs  = sumByCategory(early);
  const recentMs = sumByCategory(recent);
  const earlyTotal  = Object.values(earlyMs).reduce((a, b) => a + b, 0);
  const recentTotal = Object.values(recentMs).reduce((a, b) => a + b, 0);

  if (earlyTotal === 0 || recentTotal === 0) return;

  console.log('  Ratio drift     ' + chalk.gray(`(first ${third} days → last ${third} days)`));

  for (const cat of CATS) {
    const earlyPct  = (earlyMs[cat]  / earlyTotal)  * 100;
    const recentPct = (recentMs[cat] / recentTotal) * 100;
    const delta     = recentPct - earlyPct;
    const arrow     = delta > 2 ? chalk.green(`▲ +${delta.toFixed(0)}%`) :
                      delta < -2 ? chalk.red(`▼ ${delta.toFixed(0)}%`) :
                      chalk.gray('  ~');

    console.log(
      `  ${CAT_LABEL[cat].padEnd(14)} ${chalk.gray(earlyPct.toFixed(0).padStart(3) + '%')} → ` +
      `${chalk.white(recentPct.toFixed(0).padStart(3) + '%')}  ${arrow}`
    );
  }

  blank();
}

// ---------------------------------------------------------------------------
// Snooze summary
// ---------------------------------------------------------------------------

function printSnoozeSummary(entries: StatsDayEntry[]): void {
  const totals: Record<Category, number> = { theory: 0, practice: 0, flashcards: 0, maintenance: 0 };
  for (const e of entries) {
    for (const cat of CATS) totals[cat] += e.snoozeCounts[cat];
  }
  const anySnooze = CATS.some(c => totals[c] > 0);
  if (!anySnooze) return;

  console.log('  Snoozes all-time');
  for (const cat of CATS) {
    if (totals[cat] > 0) {
      console.log(`  ${CAT_LABEL[cat].padEnd(14)} ${chalk.white(totals[cat])}x`);
    }
  }
  blank();
}

// ---------------------------------------------------------------------------
// Bar rendering helpers
// ---------------------------------------------------------------------------

function printSegmentedBar(
  catMs: Record<Category, number>,
  totalMs: number,
  width: number
): void {
  process.stdout.write('  ');
  if (totalMs === 0) {
    console.log(chalk.gray('░'.repeat(width)));
    return;
  }
  for (const cat of CATS) {
    const filled = Math.round((catMs[cat] / totalMs) * width);
    if (filled > 0) process.stdout.write(CAT_COLOUR[cat]('█'.repeat(filled)));
  }
  console.log();
}

function renderSegmentedBar(
  catMs: Record<Category, number>,
  totalMs: number,
  maxMs: number,
  width: number
): string {
  if (totalMs === 0) return chalk.gray('░'.repeat(width));

  const filledTotal = Math.round((totalMs / maxMs) * width);
  let bar = '';
  let placed = 0;

  for (const cat of CATS) {
    const chars = Math.round((catMs[cat] / totalMs) * filledTotal);
    if (chars > 0) { bar += CAT_COLOUR[cat]('█'.repeat(chars)); placed += chars; }
  }

  // Rounding gap
  if (placed < filledTotal) bar += CAT_COLOUR[CATS[0]]('█'.repeat(filledTotal - placed));

  // Empty remainder
  const empty = width - filledTotal;
  if (empty > 0) bar += chalk.gray('░'.repeat(empty));

  return bar;
}

// ---------------------------------------------------------------------------
// Computation helpers
// ---------------------------------------------------------------------------

function dayTotalMs(entry: StatsDayEntry): number {
  const sessions     = entry.sessions.reduce((s, e) => s + e.durationMs, 0);
  const declarative  = entry.declarativeSessions.reduce((s, e) => s + e.durationMs, 0);
  return sessions + declarative;
}

function sumAll(entries: StatsDayEntry[]): number {
  return entries.reduce((s, e) => s + dayTotalMs(e), 0);
}

function sumByCategory(entries: StatsDayEntry[]): Record<Category, number> {
  const out: Record<Category, number> = { theory: 0, practice: 0, flashcards: 0, maintenance: 0 };
  for (const entry of entries) {
    for (const s of entry.sessions)            out[s.category] += s.durationMs;
    for (const s of entry.declarativeSessions) out[s.category] += s.durationMs;
  }
  return out;
}

function longestSession(entries: StatsDayEntry[], cat: Category): { durationMs: number; date: string } | null {
  let best: { durationMs: number; date: string } | null = null;
  for (const entry of entries) {
    for (const s of entry.sessions) {
      if (s.category === cat && (!best || s.durationMs > best.durationMs)) {
        best = { durationMs: s.durationMs, date: entry.date };
      }
    }
  }
  return best;
}

function mostProductiveHour(entries: StatsDayEntry[]): number | null {
  const hourMs: number[] = new Array(24).fill(0);
  for (const entry of entries) {
    for (const s of entry.sessions) {
      if (s.durationMs === 0) continue;
      const hour = new Date(s.startedAt).getHours();
      hourMs[hour] += s.durationMs;
    }
  }
  const max = Math.max(...hourMs);
  if (max === 0) return null;
  return hourMs.indexOf(max);
}

function averageGoalHitHour(entries: StatsDayEntry[], goalMs: number): number | null {
  const hitHours: number[] = [];

  for (const entry of entries) {
    // Walk sessions in order, accumulate until goal is hit
    let accumulated = 0;
    const sorted = [...entry.sessions].sort((a, b) => a.startedAt - b.startedAt);
    for (const s of sorted) {
      accumulated += s.durationMs;
      if (accumulated >= goalMs) {
        hitHours.push(new Date(s.startedAt).getHours());
        break;
      }
    }
  }

  if (hitHours.length === 0) return null;
  return Math.round(hitHours.reduce((a, b) => a + b, 0) / hitHours.length);
}

function findBestWeek(entries: StatsDayEntry[]): { start: string; end: string; totalMs: number } | null {
  if (entries.length < 7) return null;

  let bestMs  = 0;
  let bestIdx = 0;

  for (let i = 0; i <= entries.length - 7; i++) {
    const weekMs = entries.slice(i, i + 7).reduce((s, e) => s + dayTotalMs(e), 0);
    if (weekMs > bestMs) { bestMs = weekMs; bestIdx = i; }
  }

  if (bestMs === 0) return null;
  return {
    start:   entries[bestIdx].date,
    end:     entries[bestIdx + 6].date,
    totalMs: bestMs,
  };
}

// ---------------------------------------------------------------------------
// Formatting helpers
// ---------------------------------------------------------------------------

function formatDate(dateStr: string): string {
  // "2026-04-22" → "Apr 22"
  const d = new Date(dateStr + 'T12:00:00');
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function formatHour(hour: number): string {
  const ampm = hour < 12 ? 'am' : 'pm';
  const h    = hour % 12 === 0 ? 12 : hour % 12;
  return `${h}${ampm}`;
}
