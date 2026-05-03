#!/usr/bin/env -S node --experimental-strip-types --no-warnings
// =============================================================================
// cli/index.ts
// Entry point. Wires Commander commands to handler functions.
// Run directly: node --experimental-strip-types src/cli/index.ts
// Or via npm link / alias: study <command>
// =============================================================================

import { program } from 'commander';
import { cmdInit }    from './commands/init.ts';
import { cmdStatus }  from './commands/status.ts';
import { cmdWhatNext }from './commands/whatNext.ts';
import { cmdStart }   from './commands/start.ts';
import { cmdStats }   from './commands/stats.ts';
import { cmdAbandon, cmdLog, cmdHealth, cmdRest } from './commands/misc.ts';

program
  .name('study')
  .description('Statechart-based JEE study scheduler')
  .version('0.2.0');

program
  .command('init')
  .description('Initialise scheduler data directory with default config')
  .action(cmdInit);

program
  .command('status')
  .description('Print current machine state: time distribution, health, active session')
  .action(cmdStatus);

program
  .command('what-next')
  .alias('wn')
  .description('Resolve and display the next activity')
  .action(cmdWhatNext);

program
  .command('start')
  .description('Begin session and launch foreground timer')
  .option('--type <type>', 'Force a specific type (theory, flashcards, concept_build, isolated_sprint, error_test, interleaved, error_review, general)')
  .action((opts) => cmdStart(opts.type));

program
  .command('abandon')
  .description('Discard the current session')
  .action(cmdAbandon);

program
  .command('log <category> <minutes>')
  .description('Declarative log for offline study. Use --type for practice/maintenance sub-types.')
  .option('--type <subtype>', 'Sub-type: concept_build, isolated_sprint, error_test, interleaved, error_review, general')
  .action((cat, min, opts) => cmdLog(cat, min, opts));

program
  .command('health <level> [date]')
  .description('Set health state: tired, sick, out, out-of-station, clear. Optional YYYY-MM-DD date for retroactive.')
  .action((level, date) => cmdHealth(level, date));

program
  .command('rest')
  .description('Acknowledge a rest day')
  .action(cmdRest);

program
  .command('stats')
  .description('Show all-time study statistics')
  .action(cmdStats);

program.parseAsync(process.argv).catch(err => {
  console.error('\n  Error:', err.message, '\n');
  process.exit(1);
});