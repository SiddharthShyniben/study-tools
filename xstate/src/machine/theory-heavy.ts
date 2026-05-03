// =============================================================================
// machine/theory-heavy.ts
// =============================================================================

import { assign, createMachine } from 'xstate';
import type {
  HealthModifier,
  MaintenanceSubType,
  PracticeSubType,
  PracticeTimeByType,
  MaintenanceTimeByType,
  SchedulerConfig,
  SchedulerContext,
  SchedulerEvent,
  TimeByCategory,
} from '../types.ts';
import { TEST_TYPE_TO_SUB } from '../types.ts';

/** Returns the effective goal ms for streak purposes given health modifier. */
function effectiveDailyGoalForStreak(
  mod:    HealthModifier,
  config: SchedulerConfig
): number | null {
  switch (mod) {
    case 'normal':         return config.productiveDayMinHours * 3_600_000;
    case 'reduced':        return config.fatiguedDayMinHours   * 3_600_000;
    case 'out':            return config.outDayMinHours         * 3_600_000;
    case 'minimal':        return null;   // any activity counts
    case 'out_of_station': return null;   // always counts
  }
}

// ---------------------------------------------------------------------------
// Initial context
// ---------------------------------------------------------------------------

export function makeInitialContext(dayStartHour: number): SchedulerContext {
  return {
    timeByCategory:        zeroTime(),
    practiceTimeByType:    zeroPracticeTime(),
    maintenanceTimeByType: zeroMaintenanceTime(),
    dailyLog:              [],
    dailyState: {
      date:                       schedulerDateString(dayStartHour),
      snoozedToday:               [],
      snoozedSubTypesToday:       [],
      todayMsByCategory:          zeroTime(),
      todayPracticeTimeByType:    zeroPracticeTime(),
      todayMaintenanceTimeByType: zeroMaintenanceTime(),
    },
    currentSession:          emptySession(),
    productiveStreak:        0,
    effectiveStreak:         0,
    lastProductiveDayDate:   null,
    healthModifier:          'normal',
    lastSessionWasPractice:  false,
  };
}

// ---------------------------------------------------------------------------
// Machine factory
// ---------------------------------------------------------------------------

export function createSchedulerMachine(config: SchedulerConfig) {
  return createMachine(
    {
      id: 'scheduler',
      types: { context: {} as SchedulerContext, events: {} as SchedulerEvent },
      context: makeInitialContext(config.dayStartHour),
      type: 'parallel',

      states: {
        // =================================================================
        // REGION 1: BALANCE
        // =================================================================
        balance: {
          initial: 'IDLE',
          states: { IDLE: {} },
          on: {
            SESSION_START: {
              actions: assign({
                currentSession: ({ event }) => ({
                  category:             event.activity.category,
                  activityDetail:       event.activity.detail,
                  practiceSubType:      event.activity.practiceSubType,
                  maintenanceSubType:   event.activity.maintenanceSubType,
                  terminationCondition: event.activity.terminationCondition.type,
                  timeCeiling:          event.activity.timeCeiling
                    ? event.activity.timeCeiling * 60_000 : null,
                  pid:              null,
                  activelyWorking:  true,
                  workStartedAt:    Date.now(),
                  accumulatedMs:    0,
                  lastCheckpointAt: null,
                }),
              }),
            },

            INTERRUPTED: {
              guard: 'isSessionActive',
              actions: assign({
                currentSession: ({ context }) => {
                  const s       = context.currentSession;
                  const elapsed = s.workStartedAt ? Date.now() - s.workStartedAt : 0;
                  return { ...s, activelyWorking: false, workStartedAt: null,
                    accumulatedMs: s.accumulatedMs + elapsed };
                },
              }),
            },

            RESUMED: {
              guard: 'isSessionPaused',
              actions: assign({
                currentSession: ({ context }) => ({
                  ...context.currentSession,
                  activelyWorking: true,
                  workStartedAt:   Date.now(),
                }),
              }),
            },

            CHECKPOINT: {
              actions: assign({
                currentSession: ({ context, event }) => ({
                  ...context.currentSession,
                  accumulatedMs:    event.accumulatedMs,
                  lastCheckpointAt: Date.now(),
                }),
              }),
            },

            CHAPTER_COMPLETED:   { actions: ['commitTime', 'setLastSessionWasPractice', 'clearSession', 'checkNewDay', 'updateStreak'] },
            FLASHCARDS_EXHAUSTED:{ actions: ['commitTime', 'setLastSessionWasPractice', 'clearSession', 'checkNewDay', 'updateStreak'] },
            TEST_SUBMITTED:      { actions: ['commitTime', 'setLastSessionWasPractice', 'clearSession', 'checkNewDay', 'updateStreak'] },
            TIME_ELAPSED:        { actions: ['commitTime', 'setLastSessionWasPractice', 'clearSession', 'checkNewDay', 'updateStreak'] },

            SNOOZE_CATEGORY: {
              actions: assign(({ context, event }) => {
                if (event.type !== 'SNOOZE_CATEGORY') return {};
                return {
                  dailyState: {
                    ...context.dailyState,
                    snoozedToday: [...context.dailyState.snoozedToday, event.category],
                  },
                };
              }),
            },

            SNOOZE_SUB_TYPE: {
              actions: assign(({ context, event }) => {
                if (event.type !== 'SNOOZE_SUB_TYPE') return {};
                return {
                  dailyState: {
                    ...context.dailyState,
                    snoozedSubTypesToday: [...(context.dailyState.snoozedSubTypesToday ?? []), event.subType],
                  },
                };
              }),
            },

            SESSION_ABANDONED: { actions: ['clearSession'] },
            DAY_TICK:          { actions: ['checkNewDay'] },

            LOG_SESSION: {
              guard: 'logSessionIsValid',
              actions: assign(({ context, event }) => {
                if (event.type !== 'LOG_SESSION') return {};
                const ms  = Math.min(event.minutes * 60_000, config.declarativeLogCapHours * 3_600_000);
                const cat = event.category;

                const newPracticeTime   = { ...context.practiceTimeByType };
                const newTodayPractice  = { ...context.dailyState.todayPracticeTimeByType };
                if (cat === 'practice' && event.practiceSubType) {
                  newPracticeTime[event.practiceSubType]  += ms;
                  newTodayPractice[event.practiceSubType] += ms;
                }

                const newMaintenanceTime  = { ...context.maintenanceTimeByType };
                const newTodayMaintenance = { ...context.dailyState.todayMaintenanceTimeByType };
                if (cat === 'maintenance' && event.maintenanceSubType) {
                  newMaintenanceTime[event.maintenanceSubType]  += ms;
                  newTodayMaintenance[event.maintenanceSubType] += ms;
                }

                return {
                  timeByCategory: { ...context.timeByCategory, [cat]: context.timeByCategory[cat] + ms },
                  practiceTimeByType:    newPracticeTime,
                  maintenanceTimeByType: newMaintenanceTime,
                  dailyState: {
                    ...context.dailyState,
                    todayMsByCategory: {
                      ...context.dailyState.todayMsByCategory,
                      [cat]: context.dailyState.todayMsByCategory[cat] + ms,
                    },
                    todayPracticeTimeByType:    newTodayPractice,
                    todayMaintenanceTimeByType: newTodayMaintenance,
                  },
                };
              }),
            },
          },
        },

        // =================================================================
        // REGION 2: HEALTH
        // =================================================================
        health: {
          initial: 'NOMINAL',
          states: {
            NOMINAL: {
              entry: assign({ healthModifier: 'normal' as HealthModifier }),
              on: {
                HEALTH_FLAGGED: [
                  { guard: ({ event }) => event.level === 'tired',          target: 'FATIGUED' },
                  { guard: ({ event }) => event.level === 'sick',           target: 'SICK' },
                  { guard: ({ event }) => event.level === 'out',            target: 'OUT' },
                  { guard: ({ event }) => event.level === 'out-of-station', target: 'OUT_OF_STATION' },
                ],
              },
            },
            FATIGUED: {
              entry: assign({ healthModifier: 'reduced' as HealthModifier }),
              on: {
                HEALTH_CLEARED:      { target: 'NOMINAL' },
                CHAPTER_COMPLETED:   { target: 'NOMINAL', guard: 'isNewDay' },
                FLASHCARDS_EXHAUSTED:{ target: 'NOMINAL', guard: 'isNewDay' },
                TEST_SUBMITTED:      { target: 'NOMINAL', guard: 'isNewDay' },
                TIME_ELAPSED:        { target: 'NOMINAL', guard: 'isNewDay' },
                HEALTH_FLAGGED: [
                  { guard: ({ event }) => event.level === 'sick',           target: 'SICK' },
                  { guard: ({ event }) => event.level === 'out',            target: 'OUT' },
                  { guard: ({ event }) => event.level === 'out-of-station', target: 'OUT_OF_STATION' },
                ],
              },
            },
            SICK: {
              entry: assign({ healthModifier: 'minimal' as HealthModifier }),
              on: {
                HEALTH_CLEARED: { target: 'NOMINAL' },
                HEALTH_FLAGGED: [
                  { guard: ({ event }) => event.level === 'out-of-station', target: 'OUT_OF_STATION' },
                ],
              },
            },
            OUT: {
              entry: assign({ healthModifier: 'out' as HealthModifier }),
              on: {
                HEALTH_CLEARED:      { target: 'NOMINAL' },
                CHAPTER_COMPLETED:   { target: 'NOMINAL', guard: 'isNewDay' },
                FLASHCARDS_EXHAUSTED:{ target: 'NOMINAL', guard: 'isNewDay' },
                TEST_SUBMITTED:      { target: 'NOMINAL', guard: 'isNewDay' },
                TIME_ELAPSED:        { target: 'NOMINAL', guard: 'isNewDay' },
                HEALTH_FLAGGED: [
                  { guard: ({ event }) => event.level === 'sick',           target: 'SICK' },
                  { guard: ({ event }) => event.level === 'out-of-station', target: 'OUT_OF_STATION' },
                ],
              },
            },
            OUT_OF_STATION: {
              entry: assign({ healthModifier: 'out_of_station' as HealthModifier }),
              on: {
                HEALTH_CLEARED: { target: 'NOMINAL' },
                CHAPTER_COMPLETED:   { target: 'NOMINAL', guard: 'isNewDay' },
                FLASHCARDS_EXHAUSTED:{ target: 'NOMINAL', guard: 'isNewDay' },
                TEST_SUBMITTED:      { target: 'NOMINAL', guard: 'isNewDay' },
                TIME_ELAPSED:        { target: 'NOMINAL', guard: 'isNewDay' },
              },
            },
            REST_DAY: {
              entry: assign({ healthModifier: 'normal' as HealthModifier }),
              on: { REST_DAY_ACKNOWLEDGED: { target: 'NOMINAL' } },
            },
          },
        },
      },
    },

    {
      actions: {
        commitTime: assign(({ context, event }) => {
          const s   = context.currentSession;
          const cat = s.category;
          if (!cat) return {};
          const ms = s.accumulatedMs;

          // Determine sub-type from session or event payload
          const practiceSubType: PracticeSubType | undefined =
            s.practiceSubType ??
            (event.type === 'TEST_SUBMITTED' ? TEST_TYPE_TO_SUB[event.testType] : undefined);
          const maintenanceSubType: MaintenanceSubType | undefined = s.maintenanceSubType;

          // Update sub-type time if applicable
          const newPracticeTime: PracticeTimeByType = { ...context.practiceTimeByType };
          const newTodayPractice: PracticeTimeByType = { ...context.dailyState.todayPracticeTimeByType };
          if (cat === 'practice' && practiceSubType) {
            newPracticeTime[practiceSubType]  += ms;
            newTodayPractice[practiceSubType] += ms;
          }

          const newMaintenanceTime: MaintenanceTimeByType = { ...context.maintenanceTimeByType };
          const newTodayMaintenance: MaintenanceTimeByType = { ...context.dailyState.todayMaintenanceTimeByType };
          if (cat === 'maintenance' && maintenanceSubType) {
            newMaintenanceTime[maintenanceSubType]  += ms;
            newTodayMaintenance[maintenanceSubType] += ms;
          }

          return {
            timeByCategory: { ...context.timeByCategory, [cat]: context.timeByCategory[cat] + ms },
            practiceTimeByType:    newPracticeTime,
            maintenanceTimeByType: newMaintenanceTime,
            dailyState: {
              ...context.dailyState,
              todayMsByCategory: {
                ...context.dailyState.todayMsByCategory,
                [cat]: context.dailyState.todayMsByCategory[cat] + ms,
              },
              todayPracticeTimeByType:    newTodayPractice,
              todayMaintenanceTimeByType: newTodayMaintenance,
            },
          };
        }),

        setLastSessionWasPractice: assign(({ context }) => ({
          lastSessionWasPractice: context.currentSession.category === 'practice',
        })),

        clearSession: assign({ currentSession: () => emptySession() }),

        checkNewDay: assign({
          dailyLog: ({ context }) => {
            const today = schedulerDateString(config.dayStartHour);
            if (context.dailyState.date === today) return context.dailyLog;
            const entry = {
              date:                  context.dailyState.date,
              timeByCategory:        { ...context.dailyState.todayMsByCategory },
              practiceTimeByType:    { ...context.dailyState.todayPracticeTimeByType },
              maintenanceTimeByType: { ...context.dailyState.todayMaintenanceTimeByType },
            };
            return [...context.dailyLog, entry].slice(-config.ratioWindowDays);
          },
          dailyState: ({ context }) => {
            const today = schedulerDateString(config.dayStartHour);
            if (context.dailyState.date === today) return context.dailyState;
            return {
              date:                       today,
              snoozedToday:               [],
              snoozedSubTypesToday:       [],
              todayMsByCategory:          zeroTime(),
              todayPracticeTimeByType:    zeroPracticeTime(),
              todayMaintenanceTimeByType: zeroMaintenanceTime(),
            };
          },
        }),

        updateStreak: assign(({ context }) => {
          const todayMs     = Object.values(context.dailyState.todayMsByCategory).reduce((a, b) => a + b, 0);
          const today       = schedulerDateString(config.dayStartHour);
          const mod         = context.healthModifier;

          // Already recorded today
          if (context.lastProductiveDayDate === today) return {};

          // Effective goal varies by health state
          const goalMs = effectiveDailyGoalForStreak(mod, config);

          // out_of_station: always counts for visual streak, never for effective streak
          if (mod === 'out_of_station') {
            return {
              productiveStreak:    context.productiveStreak + 1,
              effectiveStreak:     0,           // reset — excused but doesn't count toward rest day
              lastProductiveDayDate: today,
            };
          }

          // sick/minimal: any activity counts for visual streak, never for effective streak
          if (mod === 'minimal') {
            const hit = todayMs > 0;
            if (!hit) return {};
            return {
              productiveStreak:    context.productiveStreak + 1,
              effectiveStreak:     0,
              lastProductiveDayDate: today,
            };
          }

          // nominal / reduced / out: must hit the effective goal
          const hit = goalMs !== null && todayMs >= goalMs;
          if (!hit) return {};

          return {
            productiveStreak:    context.productiveStreak + 1,
            effectiveStreak:     context.effectiveStreak + 1,
            lastProductiveDayDate: today,
          };
        }),
      },

      guards: {
        isSessionActive: ({ context }) =>
          context.currentSession.activelyWorking && context.currentSession.category !== null,
        isSessionPaused: ({ context }) =>
          !context.currentSession.activelyWorking && context.currentSession.category !== null,
        isNewDay: ({ context }) =>
          context.dailyState.date !== schedulerDateString(config.dayStartHour),
        logSessionIsValid: ({ event }) =>
          event.type === 'LOG_SESSION' &&
          event.minutes > 0 &&
          event.minutes <= config.declarativeLogCapHours * 60,
      },
    }
  );
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

export function schedulerDateString(dayStartHour: number): string {
  const now = new Date();
  if (now.getHours() < dayStartHour) {
    const yesterday = new Date(now);
    yesterday.setDate(yesterday.getDate() - 1);
    return localDateString(yesterday);
  }
  return localDateString(now);
}

function localDateString(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export function zeroTime(): TimeByCategory {
  return { theory: 0, practice: 0, flashcards: 0, maintenance: 0 };
}
export function zeroPracticeTime(): PracticeTimeByType {
  return { concept_build: 0, isolated_sprint: 0, error_test: 0, interleaved: 0 };
}
export function zeroMaintenanceTime(): MaintenanceTimeByType {
  return { error_review: 0, general: 0 };
}

function emptySession(): SchedulerContext['currentSession'] {
  return {
    category: null, activityDetail: null,
    practiceSubType: undefined, maintenanceSubType: undefined,
    terminationCondition: null, timeCeiling: null,
    pid: null, activelyWorking: false,
    workStartedAt: null, accumulatedMs: 0, lastCheckpointAt: null,
  };
}