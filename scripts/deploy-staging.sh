#!/usr/bin/env bash
# Runs on the staging server (from ~/deploy.sh, after git reset to origin/main). Never force the database.
set -euo pipefail
export PATH="$PATH:/usr/local/bin:/usr/bin"
cd "$(dirname "$0")/.."

[ -f ecosystem.config.cjs ] || { echo "ecosystem.config.cjs is missing: do step 10 of the staging guide first"; exit 1; }

npm ci
npm run db:push
npm -w frontend run build

# starts the apps if pm2 has none (first run, reboot, fresh daemon), restarts them otherwise
pm2 startOrRestart ecosystem.config.cjs --update-env
pm2 save
pm2 status

sleep 5
curl -fsS -o /dev/null http://127.0.0.1:4000/api/store/markets && echo "api ok"
curl -fsS -o /dev/null http://127.0.0.1:5173/uk && echo "web ok"
