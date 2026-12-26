---
kind: phase
name: phase-03-videos
sources_mtime:
  docs/project-plan.md: "2026-12-26T15:03:43+00:00"
  docs/decisions/technical-decisions-phase-03-videos.md: "2026-12-26T15:19:51+00:00"
  docs/decisions/technical-decisions-phase-02-auth.md: "2026-12-26T15:07:29+00:00"
  docs/phases/phase-02-auth/context.md: "2026-12-26T15:07:29+00:00"
  .claude/skills/testing-guide-nestjs-project/SKILL.md: "2026-12-26T15:03:43+00:00"
  docs/phases/phase-03-videos/library-refs.md: "2026-12-26T15:19:59+00:00"
---

# phase-03-videos — Context

## Scope

**Phase name:** Fase 03 — Upload e Processamento de Vídeos

**Capabilities** (literal, `docs/project-plan.md`):

- Serviço de armazenamento de arquivos (vídeos e thumbnails)
- Serviço de processamento em segundo plano (filas)
- Upload de vídeos com suporte a arquivos de até 10GB sem impacto na performance
- Pré-cadastro automático do vídeo como rascunho ao iniciar o upload
- Processamento automático do vídeo após upload (extração de duração e metadados)
- Geração automática de thumbnail a partir de um frame do vídeo
- URL única por vídeo, sem conflito com outros vídeos
- Reprodução via streaming (sem necessidade de download completo)
- Download do vídeo pelo usuário

**Out of scope:** video editing, categories, visibility and publication (Fase 04); player page and view counting (Fase 05); frontend screens.

**Deliverables:** upload de até 10GB funcional, processamento automático do vídeo, streaming funcionando, URLs únicas geradas.

**Affected subprojects:** `nestjs-project/`

**Deferred subprojects:** `next-frontend/` — the challenge statement scopes this phase to the backend.

**Sequencing notes:** depends on Fase 01 and Fase 02.

**Neighbors (for boundary detection only):**

- **Phase 02:** accounts, channels, JWT guard, error envelope, rate limiting.
- **Phase 04:** video editing, visibility (public/unlisted), draft → publication, channel pages.

## Decisions Index

| Ref | Source | Scope | Topic | Status | Decision | Libraries |
|-----|--------|-------|-------|--------|----------|-----------|
| phase-03-videos/TD-01 | phase | Backend | Job queue technology | decided | A (BullMQ + Redis) | @nestjs/bullmq@^11, bullmq@^5 |
| phase-03-videos/TD-02 | phase | Backend | Upload strategy up to 10GB | decided | A (Presigned multipart) | @aws-sdk/client-s3@^3, @aws-sdk/s3-request-presigner@^3 |
| phase-03-videos/TD-03 | phase | Backend | Object storage layout and access | decided | A (One private bucket) | — |
| phase-03-videos/TD-04 | phase | Backend | Video worker runtime | decided | A (Second entrypoint, own service) | — |
| phase-03-videos/TD-05 | phase | Backend | Metadata and thumbnail extraction | decided | A (FFmpeg CLI over presigned URL) | — |
| phase-03-videos/TD-06 | phase | Backend | Unique video URL | decided | A (Random `public_id`) | — |
| phase-03-videos/TD-07 | phase | Backend | Streaming and download | decided | A (302 to presigned URL) | — |
| phase-03-videos/TD-08 | phase | Backend | Status lifecycle and failure | decided | A (draft/processing/ready/error) | — |
| phase-03-videos/TD-09 | phase | Backend | Rate limiting on video routes | decided | A (@Throttle override) | — |

_Source files:_

- phase-03-videos — `docs/decisions/technical-decisions-phase-03-videos.md` (scope_type: phase)

## Capability Coverage

| Capability (from project-plan.md) | Covered by |
|-----------------------------------|------------|
| Serviço de armazenamento de arquivos (vídeos e thumbnails) | phase-03-videos/TD-03 |
| Serviço de processamento em segundo plano (filas) | phase-03-videos/TD-01, phase-03-videos/TD-04 |
| Upload de vídeos com suporte a arquivos de até 10GB sem impacto na performance | phase-03-videos/TD-02, phase-03-videos/TD-09 |
| Pré-cadastro automático do vídeo como rascunho ao iniciar o upload | phase-03-videos/TD-08 |
| Processamento automático do vídeo após upload (extração de duração e metadados) | phase-03-videos/TD-05, phase-03-videos/TD-08 |
| Geração automática de thumbnail a partir de um frame do vídeo | phase-03-videos/TD-05 |
| URL única por vídeo, sem conflito com outros vídeos | phase-03-videos/TD-06 |
| Reprodução via streaming (sem necessidade de download completo) | phase-03-videos/TD-07, phase-03-videos/TD-09 |
| Download do vídeo pelo usuário | phase-03-videos/TD-07 |

## Decisions Detail

### phase-03-videos/TD-01

**Recommendation:** BullMQ + Redis — retry, backoff, stall recovery and terminal failure with no hand-written machinery, using the NestJS-supported module.

**Libraries:** `@nestjs/bullmq@^11`, `bullmq@^5`

### phase-03-videos/TD-02

**Recommendation:** presigned multipart — the only option that reaches 10GB without the API touching the file. Limit 10 GiB, 64 MiB parts; declared size checked at start and stored size checked before completion.

**Libraries:** `@aws-sdk/client-s3@^3`, `@aws-sdk/s3-request-presigner@^3`

### phase-03-videos/TD-03

**Recommendation:** one private bucket with keys prefixed by video id; reads and writes through presigned URLs signed for `S3_PUBLIC_ENDPOINT`, service traffic through `S3_ENDPOINT`. Image `pgsty/minio`, pinned.

**Libraries:** —

### phase-03-videos/TD-04

**Recommendation:** second NestJS entrypoint in the same codebase, run by its own Compose service.

**Libraries:** —

### phase-03-videos/TD-05

**Recommendation:** `ffprobe`/`ffmpeg` CLI reading an internal presigned URL.

**Libraries:** —

### phase-03-videos/TD-06

**Recommendation:** random 11-character base64url `public_id` with a unique constraint and retry.

**Libraries:** —

### phase-03-videos/TD-07

**Recommendation:** `302` to a presigned GET URL; storage answers `Range` with `206`.

**Libraries:** —

### phase-03-videos/TD-08

**Recommendation:** `draft → processing → ready | error`, 3 attempts with exponential backoff; public routes serve only `ready` videos, others answer 404.

**Libraries:** —

### phase-03-videos/TD-09

**Recommendation:** `@Throttle` override (300 requests per minute) on `VideosController`.

**Libraries:** —

## Inherited Decisions Detail

### phase-02-auth/TD-06

**Recommendation:** `class-validator` + `class-transformer` behind the global `ValidationPipe`.

**Libraries:** `class-validator`, `class-transformer`

### phase-02-auth/TD-07

**Recommendation:** custom domain exception filter; envelope `{ statusCode, error, message }`.

**Libraries:** —

### phase-02-auth/TD-08

**Recommendation:** `@nestjs/throttler`, registered in `AuthModule` as a global `APP_GUARD` with 10 requests per 60s.

**Libraries:** `@nestjs/throttler`

## Inherited Conventions

- Every endpoint is JWT-protected by default; public routes use `@Public()` _(phase 02)_
- Services throw `DomainException` subclasses; controllers have no try/catch _(phase 02)_
- Containers reach each other by Compose service name, never `localhost` _(phase 01)_
- Schema changes only through TypeORM migrations; `synchronize: false` _(phase 01)_
- Config namespaces with `registerAs` + Joi validation _(phase 01)_
- Test suffixes `*.spec.ts`, `*.integration-spec.ts`, `test/*.e2e-spec.ts`; integration and e2e run in band _(phase 02)_
- Each user owns exactly one channel _(phase 02)_

## Inherited Deferred Capabilities

| Capability | Status | Origin phase | Rationale |
|-----------|--------|--------------|-----------|
| Telas de cadastro, login, confirmação e recuperação | deferred | phase-02-auth | backend-only slice |

## Non-UI / Deferred Capabilities

_None._

## Testing Requirements

### nestjs-project

| Artifact type | Required layers |
|---------------|-----------------|
| Entity | Integration (constraints, defaults) |
| Service with branching + DB | Unit + integration |
| Service against an external system (storage, queue) | Integration against the real Compose service |
| Module with configured imports | Unit compilation test |
| Controller, DTO | E2E only |
| Exception filter | Unit + E2E |
