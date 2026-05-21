// Applies config.ini to the codebase:
//   1) sets the extension publisher (extension/package.json)
//   2) puts the org publisher first in the trusted-publisher list (extension/data/reference.json)
//   3) writes dashboard/.env for local `vercel dev` / `node setup.mjs`
//
// Run after editing config.ini:  node scripts/lib/apply-config.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadConfig, configToEnv, REPO_ROOT } from './config.mjs';

const cfg = loadConfig();
const org = cfg.organization || {};
const publisher = (org.publisher || 'guillermo-burgos').toLowerCase();

// 1) extension/package.json -> publisher
const pkgPath = join(REPO_ROOT, 'extension', 'package.json');
const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
pkg.publisher = publisher;
writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n');

// 2) extension/data/reference.json -> trusted publisher first
const refPath = join(REPO_ROOT, 'extension', 'data', 'reference.json');
const ref = JSON.parse(readFileSync(refPath, 'utf8'));
ref.verifiedPublishers = [
  publisher,
  ...(ref.verifiedPublishers || []).filter((p) => p.toLowerCase() !== publisher)
];
writeFileSync(refPath, JSON.stringify(ref, null, 2) + '\n');

// 3) dashboard/.env (git-ignored) for local development
const env = configToEnv(cfg);
const envBody = Object.entries(env)
  .filter(([k]) => k.startsWith('TURSO') || ['COLLECTOR_TOKEN', 'DASHBOARD_TOKEN', 'STALE_HOURS', 'MIN_AUDITOR_VERSION'].includes(k))
  .map(([k, v]) => `${k}=${v}`)
  .join('\n');
writeFileSync(join(REPO_ROOT, 'dashboard', '.env'), envBody + '\n');

console.log(`OK: applied config. publisher="${publisher}". Wrote extension/package.json, extension/data/reference.json, dashboard/.env`);
