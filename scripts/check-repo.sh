#!/usr/bin/env bash
# Rules about the repository itself (docs/adrs/ADR-002). Runs on the HOST.
set -uo pipefail
cd "$(dirname "$0")/.."

# Last commit before phase 03.
PHASE_BASE=8459b2f
PHASE=docs/phases/phase-03-videos
failures=0
fail() { echo "FAIL: $1"; failures=$((failures + 1)); }

services=$(cd nestjs-project && docker compose config --services)
for service in minio redis video-worker; do
  grep -qx "$service" <<< "$services" || fail "compose.yaml lacks the $service service"
done

if grep -nE '(DB_HOST|MAIL_HOST|REDIS_HOST|S3_ENDPOINT)\b.*(localhost|127\.0\.0\.1)' \
  nestjs-project/compose.yaml nestjs-project/.env.example; then
  fail "containers must reach each other by Compose service name"
fi

for file in context validation phase-03-videos progress library-refs; do
  [ -f "$PHASE/$file.md" ] || fail "missing $PHASE/$file.md"
done
for file in docs/decisions/technical-decisions-phase-03-videos.md \
  docs/adrs/ADR-001-estrutura-de-pastas.md llms.txt; do
  [ -f "$file" ] || fail "missing $file"
done
grep -qx 'status: clean' "$PHASE/validation.md" || fail "validation.md is not clean"
for section in 'SI-03.' '## Technical Specifications' '### Data Model' \
  '### API Contracts' '### Authorization Matrix' '### Error Catalog' \
  '### Events/Messages' '## Dependency Map' '## Deliverables'; do
  grep -qF -- "$section" "$PHASE/phase-03-videos.md" || fail "the plan lacks '$section'"
done

stray=$( {
  git diff --name-only --diff-filter=A "$PHASE_BASE" -- '*.md'
  git ls-files --others --exclude-standard -- '*.md'
} | grep -vE "^(docs/decisions|$PHASE|docs/adrs|docs/rfcs|agent_docs)/|(^|/)CLAUDE\.md$")
[ -z "$stray" ] || fail "unexpected Markdown files: $stray"

# Paths cited in the guides must exist, from the repo root or nestjs-project/.
for guide in CLAUDE.md nestjs-project/CLAUDE.md llms.txt agent_docs/*.md; do
  [ -f "$guide" ] || continue
  cited=$( {
    grep -oE '`(src|test|docs|scripts|lint|bruno|agent_docs|nestjs-project|\.claude)/[A-Za-z0-9_./-]*`' "$guide" | tr -d '`'
    grep -oE '\]\([^)#]+\)' "$guide" | sed -E 's/^\]\(//; s/\)$//' | grep -v '^http'
  } | sort -u)
  for path in $cited; do
    [ -e "$path" ] || [ -e "nestjs-project/$path" ] || [ -e "$(dirname "$guide")/$path" ] ||
      fail "$guide cites $path, which does not exist"
  done
done

authors=$(git log --no-merges --format='%ae' "$PHASE_BASE..HEAD" | sort -u | wc -l)
[ "$authors" -le 1 ] || fail "commits of the phase have more than one author"
if git log --format='%B' "$PHASE_BASE..HEAD" | grep -qiE '^co-authored-by:|generated (with|by)'; then
  fail "commit messages carry co-author or tool attribution"
fi

[ "$failures" -eq 0 ] && echo "Repository rules: OK"
exit "$((failures > 0))"
