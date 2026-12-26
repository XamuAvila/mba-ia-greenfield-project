#!/usr/bin/env bash
# Single deterministic check (docs/adrs/ADR-002). Runs on the HOST and only
# orchestrates: every tool runs inside the Compose containers.
set -euo pipefail
cd "$(dirname "$0")/../nestjs-project"

[ -f .env ] || { echo "Missing nestjs-project/.env (cp .env.example .env)"; exit 1; }

api() { docker compose exec -T "$@" </dev/null; }
step() { printf '\n== %s\n' "$1"; }

step "compose up"
docker compose up -d
api nestjs-api sh -c 'test -f node_modules/.package-lock.json || npm ci'
api nestjs-api npm run migration:run
# The worker does not reload on code changes.
docker compose restart video-worker

step "tsc"
api nestjs-api npx tsc --noEmit
step "lint (ESLint + Biome + GritQL)"
api nestjs-api npm run lint
step "unit and integration tests"
api nestjs-api npm test -- --runInBand
step "e2e tests"
api nestjs-api npm run test:e2e

step "Bruno collection"
# A throwaway server inside the container, so the check does not depend on a
# running one nor on host ports. The client is in the network too.
api -e PORT=3100 -e APP_URL=http://localhost:3100 \
  -e S3_PUBLIC_ENDPOINT=http://minio:9000 nestjs-api sh -c '
  set -e
  npx nest build
  node dist/main > /tmp/check-server.log 2>&1 &
  server=$!
  trap "kill $server" EXIT
  for _ in $(seq 1 60); do
    curl -sf http://localhost:3100 > /dev/null && break
    sleep 1
  done
  cd bruno
  npx -y @usebruno/cli@4.4.0 run --env local \
    --env-var baseUrl=http://localhost:3100 \
    --env-var mailpitUrl=http://mailpit:8025
'

step "repository rules"
bash ../scripts/check-repo.sh

printf '\nAll checks passed.\n'
