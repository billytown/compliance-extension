# Task for openclaw — set up and deploy compliance-extension

## Objective
From a clone of this repository, configure it, create the database, deploy the dashboard to a
new Vercel project, and publish the repo to GitHub. Everything reads from `config.ini` — do not
hardcode secrets.

## Inputs (from the human; never print to logs)
- `vercel.token` — Vercel account token
- `turso.database_url` and `turso.auth_token` — Turso credentials (DB `tprmdb-billytown`)

## You generate
- `security.collector_token` = `openssl rand -hex 24`
- `security.dashboard_token` = `openssl rand -hex 24`

## Run (in order)
```bash
# 0) Configure
cp config.example.ini config.ini
# Fill config.ini: [organization], [turso], [vercel], [security], [policy].
# Put the generated tokens under [security].
node scripts/lib/apply-config.mjs

# 1) Database
node scripts/db/init-db.mjs

# 2) Threat-intel feed (seed; replace IOCs later)
cp scripts/cron/sources/manual.example.json scripts/cron/sources/manual.json
node scripts/cron/refresh-feed.mjs ingest
node scripts/cron/refresh-feed.mjs export

# 3) Dashboard -> new Vercel project (name from config.ini [vercel] project_name)
npm install -g vercel
./scripts/deploy/deploy-dashboard.sh   # prints DEPLOY_URL

# 4) Extension build
cd extension && npm install && npx vsce package && cd ..

# 5) Publish to GitHub
./scripts/deploy/push-to-github.sh compliance-extension
```

## Success criteria
- `init-db.mjs` prints table counts without error.
- `deploy-dashboard.sh` prints a `https://*.vercel.app` URL.
- `POST $DEPLOY_URL/api/report` with `Authorization: Bearer <COLLECTOR_TOKEN>` returns `{"ok":true}`.
- `GET $DEPLOY_URL/api/compliance` with `Authorization: Bearer <DASHBOARD_TOKEN>` returns JSON.
- The GitHub repo `compliance-extension` exists and `config.ini` was NOT committed.

## Return to the human (securely)
- Dashboard production URL
- `COLLECTOR_TOKEN` and `DASHBOARD_TOKEN`
- GitHub repo URL

## Do NOT
- Do not enable Vercel global Deployment Protection (it blocks the extension's POSTs).
- Do not commit `config.ini`, `.env`, or `*.vsix` (already git-ignored).
- Do not print secrets in shared logs.
