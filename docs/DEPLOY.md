# Deployment guide

Everything reads from `config.ini`, so first:

```bash
cp config.example.ini config.ini   # then fill it in
node scripts/lib/apply-config.mjs   # applies org publisher + writes dashboard/.env
```

## 1. Database (Turso)

```bash
node scripts/db/init-db.mjs
```

Creates `sc_campaign_packages`, `sc_campaign_publishers`, and `compliance_reports` (idempotent).

## 2. Threat-intel feed

```bash
cp scripts/cron/sources/manual.example.json scripts/cron/sources/manual.json
# edit manual.json with real IOCs
node scripts/cron/refresh-feed.mjs ingest
node scripts/cron/refresh-feed.mjs export   # writes extension/data/threat-intel.json
```

Automate every 6 hours (on the host where Turso/the endpoint live):

```bash
crontab scripts/cron/crontab.example   # or paste the line, fixing the absolute path
```

## 3. Dashboard (new Vercel project)

```bash
./scripts/deploy/deploy-dashboard.sh
```

This installs deps, initializes the schema, runs `vercel link` to create the project named in
`config.ini` (`[vercel] project_name`), pushes the environment variables, and deploys to
production. It prints the dashboard URL and the `/api/report` endpoint.

Open the dashboard: `https://<project>.vercel.app/#token=<DASHBOARD_TOKEN>`.

## 4. Extension

```bash
cd extension
npm install
npx vsce package                       # builds the .vsix
code --install-extension extension-supply-chain-auditor-*.vsix
```

Configure the extension (ideally via MDM `settings.json`):

```json
{
  "extAudit.reportEndpoint": "https://<project>.vercel.app/api/report",
  "extAudit.reportToken": "<COLLECTOR_TOKEN>",
  "extAudit.threatIntelUrl": "https://<your-host>/threat-intel.json"
}
```

## 5. Publish to GitHub

```bash
./scripts/deploy/push-to-github.sh compliance-extension
```

Uses the GitHub CLI (`gh`) if available, or set `GITHUB_REMOTE` to an existing empty repo URL.

## Security

- Never enable Vercel global Deployment Protection — it would block the extension's `POST`s.
  Auth is handled per-route: `COLLECTOR_TOKEN` (write) and `DASHBOARD_TOKEN` (read).
- `config.ini`, `.env`, and `*.vsix` are git-ignored.
