#!/usr/bin/env node
// Initializes the schema in Turso and verifies the connection.
// Usage (with TURSO_DATABASE_URL and TURSO_AUTH_TOKEN set):
//   node setup.mjs
import { ensureSchema, getDb } from './api/_db.js';

try {
  await ensureSchema();
  const r = await getDb().execute('SELECT COUNT(*) AS c FROM compliance_reports');
  console.log(`OK: schema ready in Turso. Current records: ${r.rows[0].c}`);
} catch (err) {
  console.error('Error initializing schema:', err.message);
  process.exit(1);
}
