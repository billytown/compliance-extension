#!/usr/bin/env node
// Creates all tables in Turso (idempotent). Reads credentials from config.ini.
// Usage:  node scripts/db/init-db.mjs
import { createClient } from '@libsql/client';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig, configToEnv } from '../lib/config.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const env = configToEnv(loadConfig());

if (!env.TURSO_DATABASE_URL) {
  console.error('Missing turso.database_url in config.ini');
  process.exit(1);
}

const db = createClient({
  url: env.TURSO_DATABASE_URL,
  authToken: env.TURSO_AUTH_TOKEN
});

const schema = readFileSync(join(__dirname, 'schema.sql'), 'utf8');

try {
  await db.executeMultiple(schema);
  const a = await db.execute('SELECT COUNT(*) AS c FROM sc_campaign_packages');
  const b = await db.execute('SELECT COUNT(*) AS c FROM compliance_reports');
  console.log(
    `OK: schema created/verified. threat-intel packages: ${a.rows[0].c} · compliance reports: ${b.rows[0].c}`
  );
} catch (err) {
  console.error('Error:', err.message);
  process.exit(1);
}
