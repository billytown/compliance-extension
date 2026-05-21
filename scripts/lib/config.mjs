// Minimal INI loader shared by all scripts. No external dependencies.
// Reads config.ini (git-ignored) so secrets never live in the codebase.
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
// repo root = scripts/lib -> ../../
const REPO_ROOT = resolve(__dirname, '..', '..');

export function resolveConfigPath() {
  if (process.env.CONFIG_INI && existsSync(process.env.CONFIG_INI)) {
    return process.env.CONFIG_INI;
  }
  const candidate = join(REPO_ROOT, 'config.ini');
  if (existsSync(candidate)) return candidate;
  throw new Error(
    'config.ini not found. Copy config.example.ini to config.ini and fill it in (or set CONFIG_INI).'
  );
}

export function parseIni(text) {
  const out = {};
  let section = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith(';') || line.startsWith('#')) continue;
    const sm = line.match(/^\[(.+)\]$/);
    if (sm) {
      section = sm[1].trim();
      out[section] = out[section] || {};
      continue;
    }
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    const val = line.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
    if (section) out[section][key] = val;
    else out[key] = val;
  }
  return out;
}

export function loadConfig(path) {
  return parseIni(readFileSync(path || resolveConfigPath(), 'utf8'));
}

// Maps the parsed config to the environment variables the apps expect.
export function configToEnv(cfg) {
  const t = cfg.turso || {};
  const s = cfg.security || {};
  const p = cfg.policy || {};
  const v = cfg.vercel || {};
  return {
    TURSO_DATABASE_URL: t.database_url || '',
    TURSO_AUTH_TOKEN: t.auth_token || '',
    COLLECTOR_TOKEN: s.collector_token || '',
    DASHBOARD_TOKEN: s.dashboard_token || '',
    STALE_HOURS: p.stale_hours || '12',
    MIN_AUDITOR_VERSION: p.min_auditor_version || '0.1.0',
    VERCEL_TOKEN: v.token || '',
    VERCEL_PROJECT: v.project_name || 'extaudit-compliance'
  };
}

export { REPO_ROOT };
