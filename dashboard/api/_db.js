// Shared helpers for the serverless functions (Turso client, schema,
// configuration, and compliance status computation).
import { createClient } from '@libsql/client';
import { timingSafeEqual } from 'node:crypto';

// Constant-time string comparison so token validation does not leak length
// or prefix matches through response timing.
export function safeEqual(a, b) {
  const ab = Buffer.from(String(a || ''), 'utf8');
  const bb = Buffer.from(String(b || ''), 'utf8');
  if (ab.length !== bb.length) return false;
  return timingSafeEqual(ab, bb);
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS compliance_reports (
  host             TEXT PRIMARY KEY,
  username         TEXT,
  platform         TEXT,
  auditor_version  TEXT,
  intel_version    TEXT,
  audited          INTEGER DEFAULT 0,
  total            INTEGER DEFAULT 0,
  critical         INTEGER DEFAULT 0,
  high             INTEGER DEFAULT 0,
  medium           INTEGER DEFAULT 0,
  info             INTEGER DEFAULT 0,
  findings         TEXT,
  last_seen        TEXT,
  received_at      TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_cr_last_seen ON compliance_reports(last_seen);
`;

let client;
let schemaReady;

export function getDb() {
  if (!client) {
    const url = process.env.TURSO_DATABASE_URL;
    if (!url) throw new Error('Missing TURSO_DATABASE_URL environment variable');
    client = createClient({ url, authToken: process.env.TURSO_AUTH_TOKEN });
  }
  return client;
}

// Idempotent and memoized per warm instance.
export function ensureSchema() {
  if (!schemaReady) schemaReady = getDb().executeMultiple(SCHEMA);
  return schemaReady;
}

export function config() {
  return {
    collectorToken: process.env.COLLECTOR_TOKEN || '',
    dashboardToken: process.env.DASHBOARD_TOKEN || '',
    staleHours: parseFloat(process.env.STALE_HOURS || '12'),
    minVersion: process.env.MIN_AUDITOR_VERSION || '0.1.0'
  };
}

export function cmpVersion(a, b) {
  const pa = String(a || '0').split('.').map((n) => parseInt(n, 10) || 0);
  const pb = String(b || '0').split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d !== 0) return d < 0 ? -1 : 1;
  }
  return 0;
}

export function statusFor(row, now, staleHours, minVersion) {
  const lastSeen = row.last_seen ? Date.parse(row.last_seen) : NaN;
  const ageH = isNaN(lastSeen) ? Infinity : (now - lastSeen) / 3600000;
  if (ageH > staleHours) return { status: 'stale', ageHours: ageH };
  if ((row.critical || 0) + (row.high || 0) > 0)
    return { status: 'at-risk', ageHours: ageH };
  if (cmpVersion(row.auditor_version, minVersion) < 0)
    return { status: 'outdated-agent', ageHours: ageH };
  return { status: 'compliant', ageHours: ageH };
}
