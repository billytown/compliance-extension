#!/usr/bin/env bash
# Refreshes the threat-intel feed: ingest new IOCs, then export the JSON the
# extension consumes. Intended to be run by cron (see crontab.example).
set -euo pipefail
cd "$(dirname "$0")"

# Where to write the feed the extension/dashboard will serve.
FEED_OUT="${FEED_OUT:-../../extension/data/threat-intel.json}"

node refresh-feed.mjs ingest
node refresh-feed.mjs export "$FEED_OUT"
echo "Feed refreshed at $(date -u +%Y-%m-%dT%H:%M:%SZ)"
