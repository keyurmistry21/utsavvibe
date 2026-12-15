#!/usr/bin/env bash
# Runs on the staging server (from ~/deploy.sh, after git reset to origin/main). Never force the database.
set -euo pipefail
export PATH="$PATH:/usr/local/bin:/usr/bin"
cd "$(dirname "$0")/.."

[ -f ecosystem.config.cjs ] || { echo "ecosystem.config.cjs is missing: do step 10 of the staging guide first"; exit 1; }

npm ci
npm run db:push
npm -w frontend run build

# staging-only setting: where the admin links to the fake inbox (backend/.env is not in git)
grep -q '^MAILPIT_URL=' backend/.env || echo 'MAILPIT_URL=https://mail.staging.utsavvibe.com' >> backend/.env

# starts the apps if pm2 has none (first run, reboot, fresh daemon), restarts them otherwise
pm2 startOrRestart ecosystem.config.cjs --update-env
pm2 save
pm2 status

# wait up to 60s for the API, then the site; print the app logs if either never answers
wait_for() { for _ in $(seq 1 30); do curl -fsS -o /dev/null "$1" && return 0; sleep 2; done; return 1; }
if wait_for http://127.0.0.1:4000/api/store/markets && wait_for http://127.0.0.1:5173/; then
  echo "api ok, web ok"
else
  echo "---- health check failed: last app logs ----"
  pm2 logs --nostream --lines 60 2>&1 | sed -E 's/(secret|password|key|token)[^ ]*=[^ ]*/\1=<hidden>/Ig'
  exit 1
fi
