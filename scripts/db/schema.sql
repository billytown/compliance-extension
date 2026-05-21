-- Database schema for compliance-extension (Turso / libSQL, SQLite-compatible).
-- Run with: node scripts/db/init-db.mjs
--
-- Two domains share the same Turso database:
--   * Threat intel  : sc_campaign_packages, sc_campaign_publishers
--   * Compliance     : compliance_reports

-- ---------------------------------------------------------------------------
-- Threat intel: known-malicious extension packages (source of truth for the feed)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS sc_campaign_packages (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  ecosystem     TEXT NOT NULL DEFAULT 'vscode',  -- vscode | openvsx | npm | pypi | ...
  package_id    TEXT NOT NULL,                    -- 'publisher.name' lowercase
  version       TEXT,                             -- exact affected version; NULL = all
  publisher     TEXT,
  campaign      TEXT,                             -- campaign name (e.g. 'TeamPCP')
  severity      TEXT NOT NULL DEFAULT 'critical', -- critical | high
  ioc_type      TEXT,                             -- malicious | typosquat | trojanized
  source        TEXT,                             -- ExtensionTotal | OSV | research | manual
  reference_url TEXT,
  first_seen    TEXT NOT NULL DEFAULT (datetime('now')),
  last_seen     TEXT NOT NULL DEFAULT (datetime('now')),
  active        INTEGER NOT NULL DEFAULT 1,       -- 0 = retracted / false positive
  UNIQUE(ecosystem, package_id, version)
);
CREATE INDEX IF NOT EXISTS idx_scp_pkg    ON sc_campaign_packages(package_id);
CREATE INDEX IF NOT EXISTS idx_scp_active ON sc_campaign_packages(active);
CREATE INDEX IF NOT EXISTS idx_scp_eco    ON sc_campaign_packages(ecosystem);

-- Publishers flagged as fully malicious (all of their extensions).
CREATE TABLE IF NOT EXISTS sc_campaign_publishers (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  ecosystem     TEXT NOT NULL DEFAULT 'vscode',
  publisher     TEXT NOT NULL,
  campaign      TEXT,
  source        TEXT,
  reference_url TEXT,
  first_seen    TEXT NOT NULL DEFAULT (datetime('now')),
  active        INTEGER NOT NULL DEFAULT 1,
  UNIQUE(ecosystem, publisher)
);

-- ---------------------------------------------------------------------------
-- Compliance: one row per developer host (written by the dashboard collector)
-- ---------------------------------------------------------------------------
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
