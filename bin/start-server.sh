#!/bin/bash
set -euo pipefail
export PATH="/opt/homebrew/bin:/Users/szymon/.nvm/versions/node/v24.16.0/bin:/usr/local/bin:/usr/bin:/bin"
cd /Users/szymon/storytelly
set -a
. .env
set +a
for i in {1..30}; do
  if pg_isready -h localhost -p 5432 >/dev/null 2>&1; then break; fi
  sleep 1
done
exec /Users/szymon/.nvm/versions/node/v24.16.0/bin/npm start -- -p 30928
