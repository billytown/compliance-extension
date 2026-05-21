#!/usr/bin/env node
// Threat-intel feed pipeline for the Extension Supply-Chain Auditor.
// Reads Turso credentials from config.ini (no hardcoded secrets).
//
// Commands:
//   node refresh-feed.mjs ingest            -> load IOCs from sources into Turso
//   node refresh-feed.mjs export [file]     -> export threat-intel.json from Turso
//   node refresh-feed.mjs stats             -> show counts
//
// Default export path: ../../extension/data/threat-intel.json
//
// Dependency: @libsql/client  ->  npm i @libsql/client

import { createClient } from '@libsql/client';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig, configToEnv } from '../lib/config.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const env = configToEnv(loadConfig());

const db = createClient({
  url: env.TURSO_DATABASE_URL || 'file:local.db',
  authToken: env.TURSO_AUTH_TOKEN
});

// --- sources ---------------------------------------------------------------
// 1) Manual list / export from your orchestrator. Edit sources/manual.json.
function loadManual() {
  for (const f of ['manual.json', 'manual.example.json']) {
    try {
      return JSON.parse(readFileSync(join(__dirname, 'sources', f), 'utf8'));
    } catch (_) {
      /* try next */
    }
  }
  return { packages: [], publishers: [] };
}

// 2) ExtensionTotal (VS Code extension risk). Stub: fill in when you have access.
async function fetchExtensionTotal() {
  const key = process.env.EXTENSIONTOTAL_API_KEY;
  if (!key) return [];
  // TODO: implement the real call when you have feed/export access.
  return [];
}

// --- upserts ---------------------------------------------------------------
async function upsertPackage(p) {
  await db.execute({
    sql: `INSERT INTO sc_campaign_packages
            (ecosystem, package_id, version, publisher, campaign, severity, ioc_type, source, reference_url, last_seen, active)
          VALUES (?,?,?,?,?,?,?,?,?, datetime('now'), 1)
          ON CONFLICT(ecosystem, package_id, version) DO UPDATE SET
            campaign=excluded.campaign, severity=excluded.severity,
            ioc_type=excluded.ioc_type, source=excluded.source,
            reference_url=excluded.reference_url, last_seen=datetime('now'), active=1`,
    args: [
      (p.ecosystem || 'vscode').toLowerCase(),
      String(p.package_id || p.id).toLowerCase(),
      p.version ?? null,
      (p.publisher || '').toLowerCase() || null,
      p.campaign || null,
      p.severity || 'critical',
      p.ioc_type || 'malicious',
      p.source || 'manual',
      p.reference_url || null
    ]
  });
}

async function upsertPublisher(pub) {
  await db.execute({
    sql: `INSERT INTO sc_campaign_publishers
            (ecosystem, publisher, campaign, source, reference_url, active)
          VALUES (?,?,?,?,?,1)
          ON CONFLICT(ecosystem, publisher) DO UPDATE SET
            campaign=excluded.campaign, source=excluded.source,
            reference_url=excluded.reference_url, active=1`,
    args: [
      (pub.ecosystem || 'vscode').toLowerCase(),
      String(pub.publisher).toLowerCase(),
      pub.campaign || null,
      pub.source || 'manual',
      pub.reference_url || null
    ]
  });
}

async function ingest() {
  const manual = loadManual();
  let n = 0;
  for (const p of manual.packages || []) {
    await upsertPackage(p);
    n++;
  }
  for (const pub of manual.publishers || []) await upsertPublisher(pub);
  for (const p of await fetchExtensionTotal()) {
    await upsertPackage({ ...p, source: 'ExtensionTotal' });
    n++;
  }
  console.log(`OK: ingest complete. ${n} package(s) upserted, ${(manual.publishers || []).length} publisher(s).`);
}

async function exportFeed(outPath) {
  const out = outPath || resolve(__dirname, '..', '..', 'extension', 'data', 'threat-intel.json');
  const pkgs = await db.execute(
    `SELECT package_id, version, campaign, source, reference_url
       FROM sc_campaign_packages WHERE active = 1 AND ecosystem IN ('vscode','openvsx')`
  );
  const pubs = await db.execute(
    `SELECT publisher FROM sc_campaign_publishers WHERE active = 1 AND ecosystem IN ('vscode','openvsx')`
  );
  const byId = new Map();
  for (const r of pkgs.rows) {
    if (!byId.has(r.package_id)) {
      byId.set(r.package_id, {
        id: r.package_id,
        versions: [],
        campaign: r.campaign,
        source: r.source,
        ref: r.reference_url
      });
    }
    if (r.version) byId.get(r.package_id).versions.push(r.version);
  }
  const feed = {
    version: new Date().toISOString(),
    _note: 'Generated automatically from sc_campaign_packages (Turso) by refresh-feed.mjs export.',
    maliciousPackages: [...byId.values()],
    maliciousPublishers: pubs.rows.map((r) => r.publisher)
  };
  writeFileSync(out, JSON.stringify(feed, null, 2), 'utf8');
  console.log(`OK: exported ${feed.maliciousPackages.length} package(s) and ${feed.maliciousPublishers.length} publisher(s) -> ${out}`);
}

async function stats() {
  const a = await db.execute('SELECT COUNT(*) AS c FROM sc_campaign_packages WHERE active=1');
  const b = await db.execute('SELECT COUNT(*) AS c FROM sc_campaign_publishers WHERE active=1');
  console.log(`Active packages: ${a.rows[0].c} · active publishers: ${b.rows[0].c}`);
}

const [cmd, arg] = process.argv.slice(2);
try {
  if (cmd === 'ingest') await ingest();
  else if (cmd === 'export') await exportFeed(arg);
  else if (cmd === 'stats') await stats();
  else {
    console.log('Usage: node refresh-feed.mjs <ingest|export [file]|stats>');
    process.exit(1);
  }
} catch (err) {
  console.error('Error:', err.message);
  process.exit(1);
}
