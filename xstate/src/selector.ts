// =============================================================================
// selector.ts
// Two-stage deficit resolution: top-level category, then sub-type within it.
// Flashcards excluded from ratio enforcement.
// Error review biased after practice sessions.
// =============================================================================

import type {
  ActivityDescriptor,
  Category,
  MaintenanceSubType,
  MaintenanceTimeByType,
  PracticeSubType,
  PracticeTimeByType,
  SchedulerContext,
  SchedulerConfig,
  TimeByCategory,
  DailyLogEntry,
} from './types.ts';
import { PRACTICE_SUB_TO_TEST_TYPE } from './types.ts';
import { schedulerDateString, zeroPracticeTime, zeroMaintenanceTime } from './machine/theory-heavy.ts';

// ---------------------------------------------------------------------------
// Public entry points
// ---------------------------------------------------------------------------

export interface Selection {
  activity: ActivityDescriptor;
  topReason: string;
  subReason: string;
}

export function selectActivity(
  ctx:       SchedulerContext,
  config:    SchedulerConfig,
  forceType?: string   // from --type flag
): ActivityDescriptor {
  return resolveSelection(ctx, config, forceType).activity;
}

export function resolveSelection(
  ctx:       SchedulerContext,
  config:    SchedulerConfig,
  forceType?: string
): Selection {
  // ---------------------------------------------------------------------------
  // Handle --type override
  // ---------------------------------------------------------------------------
  if (forceType) {
    return buildForcedSelection(forceType, ctx, config);
  }

  // ---------------------------------------------------------------------------
  // Daily-first flashcard rule
  // ---------------------------------------------------------------------------
  const today   = schedulerDateString(config.dayStartHour);
  const snoozed = new Set<Category>(
    ctx.dailyState.date === today ? ctx.dailyState.snoozedToday : []
  );
  const mod = ctx.healthModifier;

  if (mod === 'minimal' || mod === 'out_of_station') {
    const cat = snoozed.has('flashcards') ? 'maintenance' : 'flashcards';
    const reason = mod === 'out_of_station'
      ? 'Out of station — minimal suggestions.'
      : 'Health: minimal — flashcards or rest only.';
    return buildSimpleSelection(cat, ctx, config, snoozed, reason);
  }

  if (!snoozed.has('flashcards')) {
    return buildSimpleSelection('flashcards', ctx, config, snoozed, 'Flashcards always first each day.');
  }

  // ---------------------------------------------------------------------------
  // Top-level category selection (flashcards excluded from ratios)
  // ---------------------------------------------------------------------------
  // out behaves like reduced for category selection — no new theory
  const skip: Category[] = [
    'flashcards',
    ...(mod === 'reduced' || mod === 'out' ? ['theory'] as Category[] : []),
    ...snoozed,
  ];

  const windowed  = sumDailyLog(ctx, today);
  const { cat: topCat, reason: topReason } = findMostNeededCategory(windowed, config, skip);

  // ---------------------------------------------------------------------------
  // Sub-type selection
  // ---------------------------------------------------------------------------
  if (topCat === 'practice') {
    const windowedPractice = sumPracticeDailyLog(ctx, today);
    const snoozedSubs      = new Set<string>(ctx.dailyState.snoozedSubTypesToday ?? []);
    const PSUBS: PracticeSubType[] = ['concept_build', 'isolated_sprint', 'error_test', 'interleaved'];
    const availablePSubs   = PSUBS.filter(s => !snoozedSubs.has(s));

    // All practice sub-types snoozed — treat whole category as snoozed and re-resolve
    if (availablePSubs.length === 0) {
      const fallbackSkip = [...skip, 'practice' as Category];
      const { cat: fallbackCat, reason: fallbackReason } = findMostNeededCategory(windowed, config, fallbackSkip);
      return resolveSubSelection(fallbackCat, fallbackReason, ctx, config, today, windowed, snoozedSubs);
    }

    const { subType, reason: subReason } = findMostNeededPracticeType(
      windowedPractice, config, ctx.lastSessionWasPractice, availablePSubs
    );
    return {
      activity:  buildPracticeDescriptor(subType, ctx, config),
      topReason,
      subReason,
    };
  }

  if (topCat === 'maintenance') {
    const windowedMaintenance = sumMaintenanceDailyLog(ctx, today);
    const snoozedSubs         = new Set<string>(ctx.dailyState.snoozedSubTypesToday ?? []);
    const MSUBS: MaintenanceSubType[] = ['error_review', 'general'];
    const availableMSubs      = MSUBS.filter(s => !snoozedSubs.has(s));

    // All maintenance sub-types snoozed — treat whole category as snoozed and re-resolve
    if (availableMSubs.length === 0) {
      const fallbackSkip = [...skip, 'maintenance' as Category];
      const { cat: fallbackCat, reason: fallbackReason } = findMostNeededCategory(windowed, config, fallbackSkip);
      return resolveSubSelection(fallbackCat, fallbackReason, ctx, config, today, windowed, new Set(ctx.dailyState.snoozedSubTypesToday ?? []));
    }

    const { subType, reason: subReason } = findMostNeededMaintenanceType(
      windowedMaintenance, config, ctx.lastSessionWasPractice, availableMSubs
    );
    return {
      activity:  buildMaintenanceDescriptor(subType, ctx, config),
      topReason,
      subReason,
    };
  }

  return {
    activity:  buildSimpleDescriptor(topCat, ctx, config),
    topReason,
    subReason: '',
  };
}

export function resolveCategory(ctx: SchedulerContext, config: SchedulerConfig): Category {
  return resolveSelection(ctx, config).activity.category;
}

/** Resolve sub-selection after a fallback category pick (all sub-types of original were snoozed). */
function resolveSubSelection(
  cat:        Category,
  topReason:  string,
  ctx:        SchedulerContext,
  config:     SchedulerConfig,
  today:      string,
  windowed:   TimeByCategory,
  snoozedSubs: Set<string>
): Selection {
  if (cat === 'practice') {
    const PSUBS: PracticeSubType[] = ['concept_build', 'isolated_sprint', 'error_test', 'interleaved'];
    const available = PSUBS.filter(s => !snoozedSubs.has(s));
    if (available.length === 0) return { activity: buildSimpleDescriptor('theory', ctx, config), topReason, subReason: '' };
    const wp = sumPracticeDailyLog(ctx, today);
    const { subType, reason } = findMostNeededPracticeType(wp, config, ctx.lastSessionWasPractice, available);
    return { activity: buildPracticeDescriptor(subType, ctx, config), topReason, subReason: reason };
  }
  if (cat === 'maintenance') {
    const MSUBS: MaintenanceSubType[] = ['error_review', 'general'];
    const available = MSUBS.filter(s => !snoozedSubs.has(s));
    if (available.length === 0) return { activity: buildSimpleDescriptor('theory', ctx, config), topReason, subReason: '' };
    const wm = sumMaintenanceDailyLog(ctx, today);
    const { subType, reason } = findMostNeededMaintenanceType(wm, config, ctx.lastSessionWasPractice, available);
    return { activity: buildMaintenanceDescriptor(subType, ctx, config), topReason, subReason: reason };
  }
  return { activity: buildSimpleDescriptor(cat, ctx, config), topReason, subReason: '' };
}

// ---------------------------------------------------------------------------
// Forced selection from --type flag
// ---------------------------------------------------------------------------

function buildForcedSelection(
  forceType: string,
  ctx:       SchedulerContext,
  config:    SchedulerConfig
): Selection {
  const t = forceType.toLowerCase();

  const PRACTICE_TYPES: PracticeSubType[] = ['concept_build', 'isolated_sprint', 'error_test', 'interleaved'];
  const MAINTENANCE_TYPES: MaintenanceSubType[] = ['error_review', 'general'];

  if (PRACTICE_TYPES.includes(t as PracticeSubType)) {
    return {
      activity:  buildPracticeDescriptor(t as PracticeSubType, ctx, config),
      topReason: `Forced: ${t}`,
      subReason: 'Manually specified via --type.',
    };
  }
  if (MAINTENANCE_TYPES.includes(t as MaintenanceSubType)) {
    return {
      activity:  buildMaintenanceDescriptor(t as MaintenanceSubType, ctx, config),
      topReason: `Forced: ${t}`,
      subReason: 'Manually specified via --type.',
    };
  }
  // Top-level category
  return {
    activity:  buildSimpleDescriptor(t as Category, ctx, config),
    topReason: `Forced: ${t}`,
    subReason: '',
  };
}

// ---------------------------------------------------------------------------
// Rolling window sums
// ---------------------------------------------------------------------------

export function sumDailyLog(ctx: SchedulerContext, today: string): TimeByCategory {
  const log  = ctx.dailyLog ?? [];
  const sum: TimeByCategory = { theory: 0, practice: 0, flashcards: 0, maintenance: 0 };

  for (const entry of log) {
    for (const cat of TOP_CATS) sum[cat] += entry.timeByCategory[cat];
  }
  if (ctx.dailyState.date === today) {
    for (const cat of TOP_CATS) sum[cat] += ctx.dailyState.todayMsByCategory[cat];
  }
  // fallback to cumulative on first day
  if (Object.values(sum).every(v => v === 0)) return ctx.timeByCategory;
  return sum;
}

function sumPracticeDailyLog(ctx: SchedulerContext, today: string): PracticeTimeByType {
  const log = ctx.dailyLog ?? [];
  const sum = zeroPracticeTime();
  const PSUBS: PracticeSubType[] = ['concept_build', 'isolated_sprint', 'error_test', 'interleaved'];

  for (const entry of log) {
    if (!entry.practiceTimeByType) continue;
    for (const s of PSUBS) sum[s] += entry.practiceTimeByType[s] ?? 0;
  }
  if (ctx.dailyState.date === today) {
    for (const s of PSUBS) sum[s] += ctx.dailyState.todayPracticeTimeByType?.[s] ?? 0;
  }
  if (Object.values(sum).every(v => v === 0)) return ctx.practiceTimeByType ?? zeroPracticeTime();
  return sum;
}

function sumMaintenanceDailyLog(ctx: SchedulerContext, today: string): MaintenanceTimeByType {
  const log = ctx.dailyLog ?? [];
  const sum = zeroMaintenanceTime();
  const MSUBS: MaintenanceSubType[] = ['error_review', 'general'];

  for (const entry of log) {
    if (!entry.maintenanceTimeByType) continue;
    for (const s of MSUBS) sum[s] += entry.maintenanceTimeByType[s] ?? 0;
  }
  if (ctx.dailyState.date === today) {
    for (const s of MSUBS) sum[s] += ctx.dailyState.todayMaintenanceTimeByType?.[s] ?? 0;
  }
  if (Object.values(sum).every(v => v === 0)) return ctx.maintenanceTimeByType ?? zeroMaintenanceTime();
  return sum;
}

// ---------------------------------------------------------------------------
// Top-level deficit resolution (flashcards excluded)
// ---------------------------------------------------------------------------

function findMostNeededCategory(
  time:   TimeByCategory,
  config: SchedulerConfig,
  skip:   Category[]
): { cat: Category; reason: string } {
  // Only theory, practice, maintenance participate in ratios
  const RATIO_CATS: Category[] = (['theory', 'practice', 'maintenance'] as Category[])
    .filter(c => !skip.includes(c));

  if (RATIO_CATS.length === 0) return { cat: 'theory', reason: 'Default.' };

  // Compute total excluding flashcards
  const total = RATIO_CATS.reduce((s, c) => s + time[c], 0);
  const ratios = config.targetRatios;
  const thresh = config.deficitRelativeThreshold;

  let deficitCat: Category | null = null;
  let worstRelShortfall = 0;

  for (const cat of RATIO_CATS) {
    const actual      = total > 0 ? (time[cat] / total) * 100 : 0;
    const deficitLine = ratios[cat] * thresh;
    if (actual < deficitLine) {
      const rel = (deficitLine - actual) / ratios[cat];
      if (rel > worstRelShortfall) { worstRelShortfall = rel; deficitCat = cat; }
    }
  }

  if (deficitCat) {
    const actual = total > 0 ? ((time[deficitCat] / total) * 100).toFixed(0) : '0';
    return {
      cat:    deficitCat,
      reason: `${deficitCat} in deficit: ${actual}% actual vs ${ratios[deficitCat]}% target.`,
    };
  }

  // Tiebreaker
  let tiebreakCat = RATIO_CATS[0]!;
  let tiebreakGap = -Infinity;
  if (total > 0) {
    for (const cat of RATIO_CATS) {
      const gap = ratios[cat] - (time[cat] / total) * 100;
      if (gap > tiebreakGap) { tiebreakGap = gap; tiebreakCat = cat; }
    }
  }

  return {
    cat:    tiebreakCat,
    reason: `Balanced — ${tiebreakCat} furthest below target.`,
  };
}

// ---------------------------------------------------------------------------
// Practice sub-type deficit resolution
// ---------------------------------------------------------------------------

function findMostNeededPracticeType(
  time:                   PracticeTimeByType,
  config:                 SchedulerConfig,
  lastSessionWasPractice: boolean,
  available:              PracticeSubType[] = ['concept_build', 'isolated_sprint', 'error_test', 'interleaved']
): { subType: PracticeSubType; reason: string } {
  const ratios = config.practiceSubRatios;
  const thresh = config.deficitRelativeThreshold;
  const total  = Object.values(time).reduce((a, b) => a + b, 0);

  let deficitSub: PracticeSubType | null = null;
  let worstRel = 0;

  for (const sub of available) {
    const actual      = total > 0 ? (time[sub] / total) * 100 : 0;
    const deficitLine = ratios[sub] * thresh;
    if (actual < deficitLine) {
      const rel = (deficitLine - actual) / ratios[sub];
      if (rel > worstRel) { worstRel = rel; deficitSub = sub; }
    }
  }

  if (deficitSub) {
    const actual = total > 0 ? ((time[deficitSub] / total) * 100).toFixed(0) : '0';
    return {
      subType: deficitSub,
      reason:  `${deficitSub} in deficit: ${actual}% vs ${ratios[deficitSub]}% target.`,
    };
  }

  let best = available[0]!;
  let bestGap = -Infinity;
  if (total > 0) {
    for (const sub of available) {
      const gap = ratios[sub] - (time[sub] / total) * 100;
      if (gap > bestGap) { bestGap = gap; best = sub; }
    }
  }

  return {
    subType: best,
    reason:  `Balanced — ${best} furthest below target.`,
  };
}

// ---------------------------------------------------------------------------
// Maintenance sub-type deficit resolution (with error_review bias)
// ---------------------------------------------------------------------------

function findMostNeededMaintenanceType(
  time:                   MaintenanceTimeByType,
  config:                 SchedulerConfig,
  lastSessionWasPractice: boolean,
  available:              MaintenanceSubType[] = ['error_review', 'general']
): { subType: MaintenanceSubType; reason: string } {
  const ratios = { ...config.maintenanceSubRatios };
  const thresh = config.deficitRelativeThreshold;

  // Bias: treat error_review as if its target is higher when last session was practice.
  // This makes it bubble to the top without hardcoding it.
  const bias = lastSessionWasPractice ? config.errorReviewBiasAfterPractice : 0;

  const total = Object.values(time).reduce((a, b) => a + b, 0);

  let deficitSub: MaintenanceSubType | null = null;
  let worstRel = 0;

  for (const sub of available) {
    const effectiveTarget = sub === 'error_review' ? ratios[sub] + bias : ratios[sub];
    const actual          = total > 0 ? (time[sub] / total) * 100 : 0;
    const deficitLine     = effectiveTarget * thresh;
    if (actual < deficitLine) {
      const rel = (deficitLine - actual) / effectiveTarget;
      if (rel > worstRel) { worstRel = rel; deficitSub = sub; }
    }
  }

  if (deficitSub) {
    const actual = total > 0 ? ((time[deficitSub] / total) * 100).toFixed(0) : '0';
    const biasNote = deficitSub === 'error_review' && bias > 0 ? ' (boosted after practice)' : '';
    return {
      subType: deficitSub,
      reason:  `${deficitSub} in deficit: ${actual}% vs ${ratios[deficitSub]}% target${biasNote}.`,
    };
  }

  // Tiebreaker — apply bias here too
  let best: MaintenanceSubType = available[0] ?? 'general';
  let bestGap = -Infinity;
  if (total > 0) {
    for (const sub of available) {
      const effectiveTarget = sub === 'error_review' ? ratios[sub] + bias : ratios[sub];
      const gap = effectiveTarget - (time[sub] / total) * 100;
      if (gap > bestGap) { bestGap = gap; best = sub; }
    }
  } else {
    // No history — if last session was practice, prefer error_review if available
    best = (lastSessionWasPractice && available.includes('error_review')) ? 'error_review' : available[0] ?? 'general';
  }

  const biasNote = best === 'error_review' && bias > 0 ? ' (boosted after practice)' : '';
  return {
    subType: best,
    reason:  `Balanced — ${best} furthest below target${biasNote}.`,
  };
}

// ---------------------------------------------------------------------------
// Descriptor builders
// ---------------------------------------------------------------------------

function buildPracticeDescriptor(
  subType: PracticeSubType,
  ctx:     SchedulerContext,
  config:  SchedulerConfig
): ActivityDescriptor {
  return {
    category:        'practice',
    practiceSubType: subType,
    detail:          practiceDetail(subType),
    terminationCondition: { type: 'unit', signal: 'TEST_SUBMITTED' },
    timeCeiling:     config.timeCeilingHours * 60,
    healthModifier:  ctx.healthModifier,
    selectionReason: '',  // filled in by resolveSelection
  };
}

function buildMaintenanceDescriptor(
  subType: MaintenanceSubType,
  ctx:     SchedulerContext,
  config:  SchedulerConfig
): ActivityDescriptor {
  return {
    category:           'maintenance',
    maintenanceSubType: subType,
    detail:             maintenanceDetail(subType),
    terminationCondition: { type: 'time', value: 45, signal: 'TIME_ELAPSED' },
    timeCeiling:        config.timeCeilingHours * 60,
    healthModifier:     ctx.healthModifier,
    selectionReason:    '',
  };
}

function buildSimpleDescriptor(
  category: Category,
  ctx:      SchedulerContext,
  config:   SchedulerConfig
): ActivityDescriptor {
  switch (category) {
    case 'flashcards':
      return {
        category: 'flashcards',
        detail:   ctx.healthModifier === 'minimal'
          ? 'Anki review (reduced — take it easy)'
          : 'Anki — do your flashcards for today.',
        terminationCondition: { type: 'quota', signal: 'FLASHCARDS_EXHAUSTED' },
        timeCeiling:     config.timeCeilingHours * 60,
        healthModifier:  ctx.healthModifier,
        selectionReason: '',
      };
    case 'theory':
      return {
        category: 'theory',
        detail:   'Theory — work through one chapter. You decide which.',
        terminationCondition: { type: 'unit', signal: 'CHAPTER_COMPLETED' },
        timeCeiling:     config.timeCeilingHours * 60,
        healthModifier:  ctx.healthModifier,
        selectionReason: '',
      };
    case 'practice':
      return buildPracticeDescriptor('interleaved', ctx, config);
    case 'maintenance':
      return buildMaintenanceDescriptor('general', ctx, config);
  }
}

function buildSimpleSelection(
  category: Category,
  ctx:      SchedulerContext,
  config:   SchedulerConfig,
  _snoozed: Set<Category>,
  reason:   string
): Selection {
  return {
    activity:  buildSimpleDescriptor(category, ctx, config),
    topReason: reason,
    subReason: '',
  };
}

// ---------------------------------------------------------------------------
// Detail strings
// ---------------------------------------------------------------------------

function practiceDetail(t: PracticeSubType): string {
  switch (t) {
    case 'concept_build':   return 'Concept-building test — one chapter, post-theory.';
    case 'isolated_sprint': return 'Isolated sprint — one chapter that needs intensive drilling.';
    case 'error_test':      return 'Error test — work through past mistakes in your error log.';
    case 'interleaved':     return 'Interleaved practice — mixed chapters, spaced recall.';
  }
}

function maintenanceDetail(t: MaintenanceSubType): string {
  switch (t) {
    case 'error_review': return 'Error log review — analyse mistakes from your last practice session.';
    case 'general':      return 'General maintenance — reread weak sections, consolidate notes, targeted drills.';
  }
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const TOP_CATS: Category[] = ['theory', 'practice', 'flashcards', 'maintenance'];