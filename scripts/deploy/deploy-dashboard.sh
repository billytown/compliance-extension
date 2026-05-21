#!/usr/bin/env bash
# Deploys the dashboard (dashboard/) to a NEW Vercel project.
# Reads all secrets from config.ini via scripts/lib/print-env.mjs — nothing hardcoded.
#
# Prereqs: node, npm, vercel CLI (npm i -g vercel), and a filled-in config.ini.
# Usage:   ./scripts/deploy/deploy-dashboard.sh
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"

# Load config.ini into the environment.
eval "$(node "$ROOT/scripts/lib/print-env.mjs")"

: "${VERCEL_TOKEN:?Set vercel.token in config.ini}"
: "${TURSO_DATABASE_URL:?Set turso.database_url in config.ini}"
PROJECT="${VERCEL_PROJECT:-extaudit-compliance}"

cd "$ROOT/dashboard"
npm install

# 1) Initialize the schema in Turso (idempotent).
node "$ROOT/scripts/db/init-db.mjs"

# 2) Create / link the new Vercel project.
vercel link --yes --project "$PROJECT" --token "$VERCEL_TOKEN"

# 3) Push environment variables to production.
for NAME in TURSO_DATABASE_URL TURSO_AUTH_TOKEN COLLECTOR_TOKEN DASHBOARD_TOKEN STALE_HOURS MIN_AUDITOR_VERSION; do
  printf "%s" "${!NAME}" | vercel env add "$NAME" production --token "$VERCEL_TOKEN" --force
done

# 4) Deploy to production.
DEPLOY_URL=$(vercel deploy --prod --yes --token "$VERCEL_TOKEN")
echo "Dashboard deployed: $DEPLOY_URL"
echo "Open it with: $DEPLOY_URL/#token=\$DASHBOARD_TOKEN"
echo "Point the extension's extAudit.reportEndpoint at: $DEPLOY_URL/api/report"
