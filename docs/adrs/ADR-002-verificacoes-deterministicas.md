# ADR-002 — Deterministic checks

- Status: accepted
- Date: 2026-12-26

## Context

Every rule of the phase that a machine can decide should be decided by a machine, from one command.

## Decision

`npm run check` (in `nestjs-project/`, runs `scripts/check.sh` on the host) executes everything below and stops at the first failure.

| Rule | Tool |
|------|------|
| TypeScript compiles | `tsc --noEmit` |
| Existing code style and type-aware rules | ESLint (already used by the project) |
| Ultracite rule set on the code of this phase | Biome (linter only; Prettier keeps formatting) |
| A controller does not import a repository | GritQL plugin, `*.controller.ts` |
| The worker imports nothing HTTP | GritQL plugin, `src/worker/**` |
| A service does not import `express` / `@nestjs/platform-express` | GritQL plugin, `*.service.ts` |
| No video byte enters the API (no upload interceptor, no multer) | GritQL plugin, `src/**` |
| Draft pre-registration, size limit, status cycle, unique URL, `302` + `206`, download, thumbnail, ownership | Jest unit, integration and e2e against the real Compose services |
| Migration creates `videos` linked to `channels` | `migrations.integration-spec.ts` |
| HTTP contract as a client sees it | Bruno collection `nestjs-project/bruno/` |
| Storage, queue and worker are Compose services; no `localhost` between containers | `scripts/check-repo.sh` |
| Phase artifacts exist, `validation.md` is `clean`, the plan has SIs and Technical Specifications, ADR-001 and `llms.txt` exist, no stray `.md` | `scripts/check-repo.sh` |
| Paths cited in `CLAUDE.md` exist | `scripts/check-repo.sh` |
| Commits carry one author and no tool attribution | `scripts/check-repo.sh` |

## Not adopted

- Ruff, import-linter: there is no Python in the project.
- knip: it would fail on code of earlier phases, outside the scope of this one.
- LLM evals: the phase has no model behaviour to evaluate.

## Notes

- ESLint: type-safety rules that only fire on loosely typed Jest mocks and supertest bodies are off in spec files; the code of earlier phases had 150 such errors and `npm run lint` did not pass.
- Biome applies the Ultracite preset to the folders of this phase; code of earlier phases is checked by ESLint and by the architecture plugins.
