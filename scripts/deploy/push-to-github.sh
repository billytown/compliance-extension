#!/usr/bin/env bash
# Initializes the git repo and pushes it to a NEW GitHub repository.
# Default repo name: compliance-extension
#
# Prereqs: git, and the GitHub CLI `gh` authenticated (gh auth login),
#          OR set GITHUB_REMOTE to an existing empty repo URL.
# Usage:   ./scripts/deploy/push-to-github.sh [repo-name] [--public]
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
cd "$ROOT"

REPO_NAME="${1:-compliance-extension}"
VISIBILITY="--private"
[ "${2:-}" = "--public" ] && VISIBILITY="--public"

# Safety: never commit secrets.
if [ -f config.ini ]; then
  echo "Note: config.ini exists and is git-ignored — it will NOT be committed."
fi

if [ ! -d .git ]; then
  git init -b main
fi
git add -A
git commit -m "Initial commit: compliance-extension (auditor + dashboard + scripts)" || echo "nothing to commit"

if [ -n "${GITHUB_REMOTE:-}" ]; then
  git remote add origin "$GITHUB_REMOTE" 2>/dev/null || git remote set-url origin "$GITHUB_REMOTE"
  git push -u origin main
elif command -v gh >/dev/null 2>&1; then
  gh repo create "$REPO_NAME" "$VISIBILITY" --source=. --remote=origin --push
else
  echo "No 'gh' CLI and no GITHUB_REMOTE set."
  echo "Create the repo manually, then run:"
  echo "  git remote add origin git@github.com:<you>/$REPO_NAME.git"
  echo "  git push -u origin main"
  exit 1
fi

echo "Pushed to GitHub repo: $REPO_NAME"
