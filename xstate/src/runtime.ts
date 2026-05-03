// =============================================================================
// runtime.ts
// The glue between the machine definition, persistence, and CLI commands.
//
// Exports two functions used by every CLI command:
//   getContext()  — read current machine context (no transition)
//   dispatch()    — send an event, persist new snapshot, return new context
//
// The actor is created fresh on each CLI invocation from the persisted
// snapshot. XState v5 snapshot/restore is used for this.
// =============================================================================

import { createActor } from 'xstate';
import { loadConfig } from './config.ts';
import { loadState, saveState } from './persistence.ts';
import { createSchedulerMachine, makeInitialContext } from './machine/theory-heavy.ts';
import type { SchedulerContext, SchedulerEvent, PersistedState } from './types.ts';

// ---------------------------------------------------------------------------
// Internal: build a started actor from persisted state (or fresh)
// ---------------------------------------------------------------------------

function makeActor() {
  const config = loadConfig();
  const machine = createSchedulerMachine(config);
  const persisted = loadState();

  if (!persisted) {
    // First run — no saved state
    const actor = createActor(machine);
    actor.start();
    return { actor, log: [] as PersistedState['eventLog'] };
  }

  // Restore from snapshot
  const actor = createActor(machine, {
    snapshot: persisted.snapshot as Parameters<typeof createActor>[1] extends { snapshot?: infer S } ? S : never,
  });
  actor.start();
  return { actor, log: persisted.eventLog };
}

// ---------------------------------------------------------------------------
// Public: read context without transition
// ---------------------------------------------------------------------------

export function getContext(): SchedulerContext {
  const { actor } = makeActor();
  const snapshot = actor.getSnapshot();
  actor.stop();
  return snapshot.context;
}

// ---------------------------------------------------------------------------
// Public: send an event, persist result, return new context
// ---------------------------------------------------------------------------

export function dispatch(event: SchedulerEvent): SchedulerContext {
  const { actor, log } = makeActor();

  actor.send(event);

  const snapshot = actor.getSnapshot();
  actor.stop();

  saveState(actor.getPersistedSnapshot(), log, event);

  return snapshot.context;
}

// ---------------------------------------------------------------------------
// Public: initialize fresh state (used by `study init`)
// ---------------------------------------------------------------------------

export function initFreshState(): void {
  const config = loadConfig();
  const machine = createSchedulerMachine(config);

  // Override context with fresh initial values
  const actor = createActor(machine);
  actor.start();

  saveState(actor.getPersistedSnapshot(), []);
  actor.stop();
}
