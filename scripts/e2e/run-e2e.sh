#!/usr/bin/env bash
# End-to-end integration test runner for Storytelly.
#
# Provisions a throwaway Postgres database (storytelly_e2e), applies ALL
# committed migrations to it, boots a dedicated Next.js server on port 31999
# against that database + the real local MinIO, runs scripts/e2e/storyboard-e2e.mjs
# against the real HTTP API, then tears everything down.
#
# Live data safety: the production database is never touched — only
# storytelly_e2e is created/dropped. MinIO objects created by the test are
# deleted by the test itself (tracked keys only).
#
# Requires a fresh build first: `npm run build` (the e2e server runs the
# compiled .next, exactly like production).
#
# The e2e server talks to MinIO directly (localhost:9000) instead of the public
# Cloudflare-tunnel endpoint: HEAD requests through the tunnel intermittently
# return 403 (infra flake), which would make the upload-verify step flaky. The
# tunnel layer is deployment infra, not app code — it stays out of this suite.
set -euo pipefail
cd "$(dirname "$0")/../.."

set -a
. .env
set +a

# Override storage to the local MinIO for the e2e server process only.
export S3_ENDPOINT="http://localhost:9000"
export S3_FORCE_PATH_STYLE="true"

PORT="${E2E_PORT:-31999}"
TEST_DB="storytelly_e2e"

# Derive the test database URL by swapping the pathname on DATABASE_URL.
TEST_DB_URL=$(node -e "
  const u = new URL(process.env.DATABASE_URL);
  u.pathname = '/${TEST_DB}';
  console.log(u.toString());
")
ADMIN_URL=$(node -e "
  const u = new URL(process.env.DATABASE_URL);
  u.pathname = '/postgres';
  console.log(u.toString());
")

cleanup() {
  echo "── teardown"
  if [ -n "${SERVER_PID:-}" ]; then
    kill "$SERVER_PID" 2>/dev/null || true
    wait "$SERVER_PID" 2>/dev/null || true
  fi
  psql "$ADMIN_URL" -q -c "DROP DATABASE IF EXISTS ${TEST_DB};" >/dev/null 2>&1 || true
}
trap cleanup EXIT

echo "── provision test database"
psql "$ADMIN_URL" -q -c "DROP DATABASE IF EXISTS ${TEST_DB};" >/dev/null
psql "$ADMIN_URL" -q -c "CREATE DATABASE ${TEST_DB};" >/dev/null
DATABASE_URL="$TEST_DB_URL" npx drizzle-kit migrate >/dev/null 2>&1
echo "  migrations applied"

echo "── start e2e server on :${PORT}"
DATABASE_URL="$TEST_DB_URL" PORT="$PORT" ./node_modules/.bin/next start -p "$PORT" > /tmp/storytelly-e2e-server.log 2>&1 &
SERVER_PID=$!

for i in $(seq 1 30); do
  if curl -sf "http://127.0.0.1:${PORT}/" >/dev/null 2>&1; then break; fi
  sleep 1
done
curl -sf "http://127.0.0.1:${PORT}/" >/dev/null || {
  echo "server failed to start; log tail:"
  tail -20 /tmp/storytelly-e2e-server.log
  exit 1
}
echo "  ready"

echo "── run e2e suite"
E2E_BASE_URL="http://127.0.0.1:${PORT}" node scripts/e2e/storyboard-e2e.mjs
