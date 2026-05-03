// =============================================================================
// types.ts
// =============================================================================

// -----------------------------------------------------------------------------
// Primitives
// -----------------------------------------------------------------------------

export type Category = 'theory' | 'practice' | 'flashcards' | 'maintenance';

export type PracticeSubType =
  | 'concept_build'
  | 'isolated_sprint'
  | 'error_test'
  | 'interleaved';

export type MaintenanceSubType =
  | 'error_review'
  | 'general';

export type AnySubType = PracticeSubType | MaintenanceSubType;

/** Maps a sub-type string to its parent category. */
export const SUB_TYPE_PARENT: Record<AnySubType, Category> = {
  concept_build:   'practice',
  isolated_sprint: 'practice',
  error_test:      'practice',
  interleaved:     'practice',
  error_review:    'maintenance',
  general:         'maintenance',
};

/** All valid --type values for `study start`. */
export const ALL_START_TYPES: string[] = [
  'theory', 'flashcards',
  'concept_build', 'isolated_sprint', 'error_test', 'interleaved',
  'error_review', 'general',
];

// Legacy TestType — kept for machine event compatibility with existing state.json
export type TestType =
  | 'CONCEPT_BUILD'
  | 'ISOLATED_SPRINT'
  | 'ERROR_TEST'
  | 'INTERLEAVED';

export const PRACTICE_SUB_TO_TEST_TYPE: Record<PracticeSubType, TestType> = {
  concept_build:   'CONCEPT_BUILD',
  isolated_sprint: 'ISOLATED_SPRINT',
  error_test:      'ERROR_TEST',
  interleaved:     'INTERLEAVED',
};

export const TEST_TYPE_TO_SUB: Record<TestType, PracticeSubType> = {
  CONCEPT_BUILD:   'concept_build',
  ISOLATED_SPRINT: 'isolated_sprint',
  ERROR_TEST:      'error_test',
  INTERLEAVED:     'interleaved',
};

export type TerminationConditionType = 'time' | 'quota' | 'unit';

export type HealthModifier =
  | 'normal'          // full day
  | 'reduced'         // fatigued — no new theory, reduced goal
  | 'minimal'         // sick — review only, any activity counts
  | 'out'             // going out — lighter goal, normal-ish selector
  | 'out_of_station'; // away entirely — goal 0, always counts

export type HealthLevel = 'tired' | 'sick' | 'out' | 'out-of-station';

// -----------------------------------------------------------------------------
// Sub-type time tracking
// -----------------------------------------------------------------------------

export interface PracticeTimeByType {
  concept_build:   number;  // ms
  isolated_sprint: number;
  error_test:      number;
  interleaved:     number;
}

export interface MaintenanceTimeByType {
  error_review: number;  // ms
  general:      number;
}

// -----------------------------------------------------------------------------
// ActivityDescriptor
// -----------------------------------------------------------------------------

export interface TerminationCondition {
  type: TerminationConditionType;
  value?: number;
  signal: string;
}

export interface ActivityDescriptor {
  category:           Category;
  detail:             string;
  practiceSubType?:   PracticeSubType;
  maintenanceSubType?: MaintenanceSubType;
  terminationCondition: TerminationCondition;
  timeCeiling?:       number;
  healthModifier:     HealthModifier;
  /** Human-readable explanation of why this was chosen. Shown in what-next. */
  selectionReason:    string;
}

// -----------------------------------------------------------------------------
// Machine context
// -----------------------------------------------------------------------------

export interface TimeByCategory {
  theory:      number;
  practice:    number;
  flashcards:  number;
  maintenance: number;
}

export interface DailyState {
  date:          string;
  snoozedToday:  Category[];
  /** Individual sub-types snoozed for today — more granular than full category snooze. */
  snoozedSubTypesToday: AnySubType[];
  todayMsByCategory:         TimeByCategory;
  todayPracticeTimeByType:   PracticeTimeByType;
  todayMaintenanceTimeByType: MaintenanceTimeByType;
}

export interface CurrentSession {
  category:              Category | null;
  activityDetail:        string | null;
  practiceSubType?:      PracticeSubType;
  maintenanceSubType?:   MaintenanceSubType;
  terminationCondition:  TerminationConditionType | null;
  timeCeiling:           number | null;
  pid:                   number | null;
  activelyWorking:       boolean;
  workStartedAt:         number | null;
  accumulatedMs:         number;
  lastCheckpointAt:      number | null;
}

export interface DailyLogEntry {
  date:                      string;
  timeByCategory:            TimeByCategory;
  practiceTimeByType:        PracticeTimeByType;
  maintenanceTimeByType:     MaintenanceTimeByType;
}

export interface SchedulerContext {
  timeByCategory:            TimeByCategory;
  practiceTimeByType:        PracticeTimeByType;
  maintenanceTimeByType:     MaintenanceTimeByType;
  dailyLog:                  DailyLogEntry[];
  dailyState:                DailyState;
  currentSession:            CurrentSession;
  /** Visual streak shown to user. Excused days (sick/out/oos) don't reset it. */
  productiveStreak:          number;
  /** Streak that counts toward rest-day trigger. Excused days reset it. */
  effectiveStreak:           number;
  lastProductiveDayDate:     string | null;
  healthModifier:            HealthModifier;
  lastSessionWasPractice:    boolean;
}

// -----------------------------------------------------------------------------
// Machine events
// -----------------------------------------------------------------------------

export type SchedulerEvent =
  | { type: 'SESSION_START';     activity: ActivityDescriptor }
  | { type: 'INTERRUPTED' }
  | { type: 'RESUMED' }
  | { type: 'SESSION_ABANDONED'; accumulatedMs: number }
  | { type: 'CHAPTER_COMPLETED' }
  | { type: 'FLASHCARDS_EXHAUSTED' }
  | { type: 'TEST_SUBMITTED';    testType: TestType }
  | { type: 'TIME_ELAPSED' }
  | { type: 'CEILING_REACHED';   elapsedMs: number }
  | { type: 'SNOOZE_CATEGORY';   category: Category }
  | { type: 'SNOOZE_SUB_TYPE';   subType: AnySubType }
  | { type: 'LOG_SESSION';       category: Category; minutes: number; practiceSubType?: PracticeSubType; maintenanceSubType?: MaintenanceSubType }
  | { type: 'HEALTH_FLAGGED';    level: HealthLevel }
  | { type: 'HEALTH_FLAGGED_RETROACTIVE'; level: HealthLevel; date: string }
  | { type: 'HEALTH_CLEARED' }
  | { type: 'REST_DAY_ACKNOWLEDGED' }
  | { type: 'DAY_TICK' }
  | { type: 'CHECKPOINT';        accumulatedMs: number };

// -----------------------------------------------------------------------------
// Config
// -----------------------------------------------------------------------------

export interface SchedulerConfig {
  phase:                    string;
  productiveDayMinHours:    number;
  timeCeilingHours:         number;
  declarativeLogCapHours:   number;
  deficitRelativeThreshold: number;
  streakRestDayAfter:       number;
  dayStartHour:             number;
  sleepHour:                number;
  ratioWindowDays:          number;
  /**
   * Top-level ratios. Flashcards is excluded from ratio enforcement —
   * it's tracked in stats but not used for balance decisions.
   * theory + practice + maintenance must sum to 100.
   */
  targetRatios: {
    theory:      number;
    practice:    number;
    flashcards:  number;
    maintenance: number;
  };
  /** Ratios within practice sessions (must sum to 100). */
  practiceSubRatios: {
    concept_build:   number;
    isolated_sprint: number;
    error_test:      number;
    interleaved:     number;
  };
  /** Ratios within maintenance sessions (must sum to 100). */
  maintenanceSubRatios: {
    error_review: number;
    general:      number;
  };
  /**
   * After a practice session, error_review deficit is artificially boosted
   * by this many percentage points to surface it as the next suggestion.
   */
  errorReviewBiasAfterPractice: number;
  /** Daily goal when fatigued (hours). */
  fatiguedDayMinHours: number;
  /** Daily goal when going out (hours). */
  outDayMinHours: number;
}

// -----------------------------------------------------------------------------
// Persistence
// -----------------------------------------------------------------------------

export interface PersistedState {
  version:   number;
  savedAt:   string;
  snapshot:  unknown;
  eventLog:  Array<{ timestamp: string; event: SchedulerEvent }>;
}

export interface OrphanInfo {
  category:         Category;
  accumulatedMs:    number;
  lastCheckpointAt: number;
}

// =============================================================================
// Stats types
// =============================================================================

export type CompletionType = 'done_now' | 'done_today' | 'abandoned';

export interface StatsSession {
  category:          Category;
  practiceSubType?:  PracticeSubType;
  maintenanceSubType?: MaintenanceSubType;
  startedAt:         number;
  durationMs:        number;
  completionType:    CompletionType;
}

export interface StatsDeclarativeSession {
  category:          Category;
  practiceSubType?:  PracticeSubType;
  maintenanceSubType?: MaintenanceSubType;
  durationMs:        number;
}

export interface StatsSnoozeCounts {
  theory:      number;
  practice:    number;
  flashcards:  number;
  maintenance: number;
}

export type HealthStatus = 'nominal' | 'fatigued' | 'sick' | 'out' | 'out_of_station';

export interface StatsDayEntry {
  date:                string;
  healthStatus:        HealthStatus;
  sessions:            StatsSession[];
  declarativeSessions: StatsDeclarativeSession[];
  snoozeCounts:        StatsSnoozeCounts;
}

export interface StatsFile {
  version: number;
  entries: StatsDayEntry[];
}

// ---------------------------------------------------------------------------
// Utility — effective daily goal given health state and config
// ---------------------------------------------------------------------------

export function effectiveDailyGoalMs(modifier: HealthModifier, config: {
  productiveDayMinHours: number;
  fatiguedDayMinHours:   number;
  outDayMinHours:        number;
}): number | null {
  switch (modifier) {
    case 'normal':          return config.productiveDayMinHours * 3_600_000;
    case 'reduced':         return config.fatiguedDayMinHours   * 3_600_000;
    case 'out':             return config.outDayMinHours         * 3_600_000;
    case 'minimal':         return null;   // any activity counts
    case 'out_of_station':  return null;   // always counts
  }
}