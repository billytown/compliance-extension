# Compliance Extension

A supply-chain security toolkit for VS Code extensions across a developer fleet. It detects
malicious, typosquatted, and unverified extensions on each developer's machine, refreshes its
threat intelligence automatically, and gives security a single dashboard showing who is
compliant.

The attack surface this addresses is real: VS Code extensions run with the same OS permissions
as the user and can read environment variables, cloud tokens, and source code. Recent campaigns
(e.g. the TeamPCP repository-exfiltration breach and trojanized lookalikes of popular extensions)
have made the Marketplace a favored delivery channel.

> All configuration lives in `config.ini` (git-ignored). No secrets are hardcoded anywhere in
> this repository.

---

## What it does

The system has three parts:

1. **VS Code extension** (`extension/`) — enumerates installed extensions and cross-references
   them against threat intel to flag: known-malicious packages, typosquatting of popular
   extensions/publishers, unverified publishers, and recently installed extensions. It shows a
   per-developer report and (optionally) sends a heartbeat report to the collector after each
   audit.

2. **Compliance dashboard** (`dashboard/`) — a serverless collector (Vercel functions) plus a
   web dashboard. The extension `POST`s its report; the dashboard stores one row per host in
   Turso and shows fleet compliance status.

3. **Scripts** (`scripts/`) — database creation, the threat-intel feed pipeline (run on a 6-hour
   cron), and deployment helpers (Vercel + GitHub).

```
Developer VS Code  ──audit──▶  report (heartbeat)  ──POST──▶  Vercel /api/report ──▶ Turso
        ▲                                                                              │
        │ threat-intel.json (HTTPS / bundled)                                          │
        │                                                                              ▼
  cron (every 6h): scripts/cron/refresh-feed.mjs  ◀── Turso (sc_campaign_packages)  Dashboard /
```

### Important: detection layer, not a security boundary

An extension that audits other extensions runs at the **same privilege** as the threat it looks
for. Treat this as a developer-facing detection and awareness layer. The **authoritative**
inventory should also come out-of-band (EDR / MDM / osquery reading `extensions.json`), which
does not depend on the host cooperating.

---

## Quick start

```bash
# 1. Configure (secrets stay here; this file is git-ignored)
cp config.example.ini config.ini
# edit config.ini: organization, turso, vercel, security, policy

# 2. Apply config to the codebase (publisher, trusted list, dashboard/.env)
node scripts/lib/apply-config.mjs

# 3. Create the database tables in Turso
node scripts/db/init-db.mjs

# 4. Seed / refresh the threat-intel feed
cp scripts/cron/sources/manual.example.json scripts/cron/sources/manual.json
#    edit manual.json with real IOCs, then:
node scripts/cron/refresh-feed.mjs ingest
node scripts/cron/refresh-feed.mjs export

# 5. Deploy the dashboard to a new Vercel project
./scripts/deploy/deploy-dashboard.sh

# 6. Build & install the extension
cd extension && npm install && npx vsce package
code --install-extension extension-supply-chain-auditor-*.vsix
```

---

## Components

### `extension/` — VS Code extension

Detection rules: exact known-malicious version, malicious package/publisher, typosquatting
(Levenshtein) of popular extension ids and publishers, and unverified publishers. Settings
(`extAudit.*`) control startup behavior, the threat-intel URL, the report endpoint, and tokens.

Distribution guidance (do **not** publish to the public Marketplace): build a signed `.vsix`,
publish its hash on a separate channel, and push it via MDM (Intune/Jamf) or a private registry.

### `dashboard/` — serverless collector + dashboard

- `POST /api/report` — receives a report, upserts by host (Bearer `COLLECTOR_TOKEN`).
- `GET /api/compliance` — compliance aggregate (gated by `DASHBOARD_TOKEN`).
- `GET /` — the dashboard. Open it as `https://<project>.vercel.app/#token=<DASHBOARD_TOKEN>`.

Compliance status: **Compliant** (reported recently, no critical/high, auditor up to date),
**At risk** (≥1 critical/high), **Not reporting** (no heartbeat past `STALE_HOURS`), **Outdated
auditor** (below `MIN_AUDITOR_VERSION`).

### `scripts/`

| Path | Purpose |
| --- | --- |
| `scripts/lib/config.mjs` | INI loader shared by all scripts (reads `config.ini`). |
| `scripts/lib/apply-config.mjs` | Injects publisher + writes `dashboard/.env` from `config.ini`. |
| `scripts/lib/print-env.mjs` | Emits `export KEY=...` lines so shell scripts can load config. |
| `scripts/db/schema.sql` | Schema for `sc_campaign_packages`, `sc_campaign_publishers`, `compliance_reports`. |
| `scripts/db/init-db.mjs` | Creates the tables in Turso (idempotent). |
| `scripts/cron/refresh-feed.mjs` | Ingests IOCs into Turso and exports `threat-intel.json`. |
| `scripts/cron/run-refresh.sh` | Cron wrapper: ingest + export. |
| `scripts/cron/crontab.example` | The 6-hour cron entry. |
| `scripts/deploy/deploy-dashboard.sh` | Deploys the dashboard to a new Vercel project. |
| `scripts/deploy/push-to-github.sh` | Initializes git and pushes to a new GitHub repo. |

---

## Threat-intel sources

There is no single official feed of malicious VS Code extensions; aggregate from: your own
detections, **ExtensionTotal** (Koi Security), **OSV / OpenSSF malicious-packages** (open feed,
mainly for the npm/pip dependency side — the VS Code Marketplace is not an OSV ecosystem), and
vendor research. Normalize everything to `publisher.name@version` and store it in
`sc_campaign_packages`.

## Configuration reference

See `config.example.ini`. Sections: `[organization]`, `[turso]`, `[vercel]`, `[security]`,
`[policy]`. Copy to `config.ini` and run `node scripts/lib/apply-config.mjs`.

## Security notes

- `config.ini`, `.env`, and `*.vsix` are git-ignored.
- The dashboard write path (`/api/report`) is protected by `COLLECTOR_TOKEN`; the read path and
  UI by `DASHBOARD_TOKEN`. Do **not** enable Vercel's global Deployment Protection, or automated
  `POST`s from the extension would be blocked.
- Rotate tokens by editing `config.ini`, re-running the deploy script, and re-pushing extension
  settings via MDM.

## License

MIT — see `LICENSE`.
