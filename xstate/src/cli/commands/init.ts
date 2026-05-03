// =============================================================================
// cli/commands/init.ts
// `study init`
// Scaffolds ~/.study-scheduler/ with a default config.json and fresh state.
// Safe to run multiple times — warns before overwriting existing state.
// =============================================================================

import fs from 'fs';
import * as readline from 'readline';
import { getDataDir, getConfigPath, getStatePath, writeDefaultConfig } from '../../config.ts';
import { initFreshState } from '../../runtime.ts';
import { printWelcome, printSuccess, printError, printInfo, blank, rule } from '../display.ts';

export async function cmdInit(): Promise<void> {
  printWelcome();

  const dir        = getDataDir();
  const configPath = getConfigPath();
  const statePath  = getStatePath();

  const configExists = fs.existsSync(configPath);
  const stateExists  = fs.existsSync(statePath);

  if (configExists || stateExists) {
    console.log('  Existing scheduler data found:');
    blank();
    if (configExists) console.log(`    ${configPath}`);
    if (stateExists)  console.log(`    ${statePath}`);
    blank();
    console.log('  Reinitialising will reset your session history.');
    blank();

    const confirmed = await confirm('  Overwrite? [y/N] ');
    if (!confirmed) {
      printInfo('Init cancelled — nothing changed.');
      return;
    }
  }

  try {
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    writeDefaultConfig();
    initFreshState();
  } catch (err) {
    printError(`Init failed: ${(err as Error).message}`);
    process.exit(1);
  }

  blank();
  rule();
  console.log(`  Data directory   ${dir}`);
  console.log(`  Config           ${configPath}`);
  console.log(`  State            ${statePath}`);
  rule();
  blank();
  console.log('  To customise thresholds, edit config.json directly.');
  console.log('  To sync across devices, put the data directory in iCloud/Dropbox.');
  blank();
  console.log('  Run  study what-next  to begin.');
  blank();
}

async function confirm(prompt: string): Promise<boolean> {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise(resolve => {
    rl.question(prompt, answer => {
      rl.close();
      resolve(answer.trim().toLowerCase() === 'y');
    });
  });
}
