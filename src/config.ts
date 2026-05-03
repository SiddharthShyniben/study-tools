import fs from 'fs';
import path from 'path';
import type { SchedulerConfig } from './types.ts';

export function getDataDir(): string {
  if (process.env.STUDY_STATE_PATH) return process.env.STUDY_STATE_PATH;
  // Resolve relative to this file's location: src/config.ts → ../data
  return path.join(import.meta.dirname, '..', 'data');
}
export function getConfigPath(): string { return path.join(getDataDir(), 'config.json'); }
export function getStatePath():  string { return path.join(getDataDir(), 'state.json'); }

const DEFAULTS: SchedulerConfig = {
  phase:                    'theory-heavy',
  productiveDayMinHours:    7,
  timeCeilingHours:         3,
  declarativeLogCapHours:   4,
  deficitRelativeThreshold: 0.7,
  streakRestDayAfter:       6,
  dayStartHour:             5,
  sleepHour:                21,
  ratioWindowDays:          14,
  targetRatios: {
    theory:      50,
    practice:    35,
    flashcards:  0,   // excluded from balance enforcement
    maintenance: 15,
  },
  practiceSubRatios: {
    concept_build:   18,
    isolated_sprint: 36,
    error_test:      18,
    interleaved:     28,
  },
  maintenanceSubRatios: {
    error_review: 33,
    general:      67,
  },
  errorReviewBiasAfterPractice: 25,
  fatiguedDayMinHours: 5,
  outDayMinHours: 3,
};

export function loadConfig(): SchedulerConfig {
  const configPath = getConfigPath();
  if (!fs.existsSync(configPath)) return DEFAULTS;

  let raw: unknown;
  try { raw = JSON.parse(fs.readFileSync(configPath, 'utf-8')); }
  catch { throw new Error(`config.json is malformed JSON: ${configPath}`); }

  if (typeof raw !== 'object' || raw === null) throw new Error('config.json must be a JSON object.');

  const merged: SchedulerConfig = {
    ...DEFAULTS,
    ...(raw as Partial<SchedulerConfig>),
    targetRatios:         { ...DEFAULTS.targetRatios,         ...((raw as Partial<SchedulerConfig>).targetRatios         ?? {}) },
    practiceSubRatios:    { ...DEFAULTS.practiceSubRatios,    ...((raw as Partial<SchedulerConfig>).practiceSubRatios    ?? {}) },
    maintenanceSubRatios: { ...DEFAULTS.maintenanceSubRatios, ...((raw as Partial<SchedulerConfig>).maintenanceSubRatios ?? {}) },
  };

  validateConfig(merged, configPath);
  return merged;
}

function validateConfig(cfg: SchedulerConfig, p: string): void {
  const errors: string[] = [];
  if (cfg.productiveDayMinHours <= 0 || cfg.productiveDayMinHours > 24) errors.push('productiveDayMinHours must be 1–24');
  if (cfg.timeCeilingHours <= 0)   errors.push('timeCeilingHours must be > 0');
  if (cfg.deficitRelativeThreshold <= 0 || cfg.deficitRelativeThreshold >= 1) errors.push('deficitRelativeThreshold must be 0–1');
  if (cfg.dayStartHour < 0 || cfg.dayStartHour > 23) errors.push('dayStartHour must be 0–23');
  if (cfg.sleepHour    < 0 || cfg.sleepHour    > 23) errors.push('sleepHour must be 0–23');
  if (cfg.ratioWindowDays < 1 || cfg.ratioWindowDays > 365) errors.push('ratioWindowDays must be 1–365');
  if (cfg.fatiguedDayMinHours <= 0 || cfg.fatiguedDayMinHours > 24) errors.push('fatiguedDayMinHours must be 1–24');
  if (cfg.outDayMinHours <= 0 || cfg.outDayMinHours > 24) errors.push('outDayMinHours must be 1–24');

  // Only theory + practice + maintenance need to sum to 100 (flashcards excluded)
  const { theory, practice, maintenance } = cfg.targetRatios;
  if (Math.abs(theory + practice + maintenance - 100) > 0.01)
    errors.push(`targetRatios theory+practice+maintenance must sum to 100 (got ${theory + practice + maintenance})`);

  const pSum = Object.values(cfg.practiceSubRatios).reduce((a, b) => a + b, 0);
  if (Math.abs(pSum - 100) > 0.01) errors.push(`practiceSubRatios must sum to 100 (got ${pSum})`);

  const mSum = Object.values(cfg.maintenanceSubRatios).reduce((a, b) => a + b, 0);
  if (Math.abs(mSum - 100) > 0.01) errors.push(`maintenanceSubRatios must sum to 100 (got ${mSum})`);

  if (errors.length > 0) throw new Error(`Invalid config at ${p}:\n` + errors.map(e => `  - ${e}`).join('\n'));
}

export function writeDefaultConfig(): void {
  const dir = getDataDir();
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(getConfigPath(), JSON.stringify(DEFAULTS, null, 2) + '\n', 'utf-8');
}
