---
kind: phase
name: phase-03-videos
sources_mtime:
  docs/phases/phase-03-videos/context.md: "2026-12-26T15:20:13+00:00"
  docs/phases/phase-03-videos/validation.md: "2026-12-26T15:20:13+00:00"
---

# Phase 03 — Upload e Processamento de Vídeos

## Objective

An authenticated user uploads a video of up to 10 GiB straight to object storage; the video exists as a draft from the first request, a worker extracts its duration, metadata and thumbnail, and anyone holding its URL can stream and download it once it is ready.

Structure follows [ADR-001](../../adrs/ADR-001-estrutura-de-pastas.md); checks follow [ADR-002](../../adrs/ADR-002-verificacoes-deterministicas.md). Decisions are cited as `TD-NN` of `technical-decisions-phase-03-videos.md`.

---

## Step Implementations

Order: checks first (SI-03.1, SI-03.2), then the feature. For each feature SI its tests are written and seen failing before the code.

### SI-03.1 — Architecture lint

**Description:** Add Biome with the Ultracite preset and the GritQL plugins, keeping ESLint and Prettier.

**Technical actions:**

- Add `@biomejs/biome` and `ultracite` as dev dependencies; `biome.jsonc` with the formatter off
- Create `lint/grit/{controller-no-repository,worker-no-http,service-no-express,no-api-file-upload}.grit`
- `npm run lint` runs ESLint and then Biome

**Tests:** each plugin is run against a temporary violating file and must report it.

**Dependencies:** None

**Acceptance criteria:**

- `npm run lint` passes on the current code and fails on a violation of any of the four rules

---

### SI-03.2 — Bruno collection and Bruno MCP

**Description:** Describe the HTTP contract of the phase as a runnable collection before it exists.

**Technical actions:**

- `bruno/` with environment `local`: register, confirm through Mailpit, login, start upload, send the part to storage, complete, poll status, public metadata, stream with `Range`, download, thumbnail
- `bruno/fixtures/sample.mp4` (generated with FFmpeg)
- Add `@usebruno/mcp` to `.mcp.json`

**Tests:** `bru run --env local` fails before SI-03.5 and passes after SI-03.7.

**Dependencies:** None

**Acceptance criteria:**

- The collection covers start upload, complete upload, status, streaming with `206` and download

---

### SI-03.3 — Dependencies, configuration and Compose infrastructure

**Description:** Libraries (TD-01, TD-02), `storage` and `queue` configuration namespaces, and the `minio`, `redis` and `video-worker` services.

**Technical actions:**

- Install `@nestjs/bullmq`, `bullmq`, `@aws-sdk/client-s3`, `@aws-sdk/s3-request-presigner`
- `src/config/storage.config.ts`, `src/config/queue.config.ts`, Joi schema and `.env.example`
- `compose.yaml`: `minio` (pinned `pgsty/minio`), `redis`, `video-worker`, health checks and `depends_on`
- `Dockerfile.dev`: install `ffmpeg`

**Tests:** `env.validation.integration-spec.ts` (required storage credentials).

**Dependencies:** None

**Acceptance criteria:**

- `docker compose up -d` brings up `nestjs-api`, `db`, `mailpit`, `minio`, `redis` and `video-worker`

---

### SI-03.4 — Video entity and migration

**Description:** `videos` table linked to `channels`.

**Technical actions:**

- `src/videos/entities/video.entity.ts`; inverse `OneToMany` on `Channel`
- Generate the migration `CreateVideos` with the TypeORM CLI
- Include `videos` in the test cleanup and in the migration runner test

**Tests:**

| File | Layer | Verifies |
|------|-------|----------|
| `src/videos/entities/video.entity.integration-spec.ts` | Integration | defaults, unique `public_id`, channel foreign key, `bigint` size as number |
| `src/database/migrations.integration-spec.ts` | Integration | the migrations create and revert `videos` |

**Dependencies:** SI-03.3

**Acceptance criteria:**

- `npm run migration:run` on an empty database creates `videos` with its enum, unique index and foreign key

---

### SI-03.5 — Storage module and upload lifecycle

**Description:** `StorageService` (TD-03), queue producer and the three owner endpoints (TD-02, TD-08).

**Technical actions:**

- `src/storage/`: internal and public S3 clients, bucket creation at start, multipart, head, put, presigned GET
- `src/queue/queue.module.ts`
- `src/videos/`: module, controller, service, DTOs, `public-id.util.ts`, constants, types
- Domain exceptions `VideoNotFoundException`, `UploadNotPendingException`, `UploadIncompleteException`, `ChannelNotFoundException`
- `ChannelsService.findByUserId`
- `@Throttle` override on the controller (TD-09)
- One Jest worker in both configs: suites share the database

**Tests:**

| File | Layer | Verifies |
|------|-------|----------|
| `src/videos/public-id.util.spec.ts` | Unit | 11 url-safe characters, no repetition in a large sample |
| `src/videos/videos.service.spec.ts` | Unit | size check, ownership, double completion, queue failure returns to draft, id collision retry |
| `src/videos/videos.module.integration-spec.ts` | Integration | module wiring against Compose |
| `src/storage/storage.service.integration-spec.ts` | Integration | multipart round trip and `Range` on MinIO |
| `test/videos.e2e-spec.ts` | E2E | draft creation, validation, auth, ownership, resume, incomplete upload |

**Dependencies:** SI-03.4

**Acceptance criteria:**

- `POST /videos` creates a `draft` and returns one signed URL per part, pointing at storage
- Declaring more than 10737418240 bytes is refused with `400`
- Completing with missing bytes returns `422` and keeps the draft
- Completing a finished upload moves the video to `processing` and enqueues one job

---

### SI-03.6 — Video worker

**Description:** Second process consuming the queue (TD-04, TD-05, TD-08).

**Technical actions:**

- `src/worker/main.ts`, `worker.module.ts`, `video.processor.ts`, `media.service.ts`
- `npm run start:worker`
- Restrict FFmpeg input protocols and demuxers; never store or log signed URLs

**Tests:**

| File | Layer | Verifies |
|------|-------|----------|
| `src/worker/media.service.integration-spec.ts` | Integration | real `ffprobe`/`ffmpeg`: metadata, thumbnail, non-video rejected |
| `src/worker/video.processor.spec.ts` | Unit | skips unknown or non-processing videos; marks `error` only on the terminal failure |
| `test/videos.e2e-spec.ts` | E2E | the `video-worker` container takes a video to `ready`; a fake video ends in `error` |

**Dependencies:** SI-03.5

**Acceptance criteria:**

- A completed upload reaches `ready` with duration, metadata and thumbnail stored
- A file that is not a video reaches `error` with a reason

---

### SI-03.7 — Public delivery

**Description:** Unique URL, streaming, download and thumbnail (TD-06, TD-07).

**Technical actions:**

- `GET /videos/:publicId`, `/stream`, `/download`, `/thumbnail` with `@Public()`

**Tests:** `test/videos.e2e-spec.ts` — metadata shape, `302` then `206` with the requested range, attachment download, thumbnail is a JPEG, `404` for non-ready videos.

**Dependencies:** SI-03.6

**Acceptance criteria:**

- A `Range` request on the redirect target answers `206` with `Content-Range`
- Download answers with `Content-Disposition: attachment`
- A draft answers `404` on every public route

---

### SI-03.8 — Documentation and single check command

**Description:** Make the state of the code discoverable and verifiable.

**Technical actions:**

- `scripts/check.sh`, `scripts/check-repo.sh`, `npm run check`
- `CLAUDE.md` and `nestjs-project/CLAUDE.md` video sections, `llms.txt`, `agent_docs/videos.md`
- Regenerate `nestjs-project/openapi.json`

**Tests:** `scripts/check-repo.sh` passes.

**Dependencies:** SI-03.1 to SI-03.7

**Acceptance criteria:**

- `npm run check` passes on a fresh environment

---

## Technical Specifications

### Data Model

#### Video (`videos`)

| Column | Type | Constraints |
|--------|------|-------------|
| `id` | uuid | PK, generated |
| `public_id` | varchar(11) | unique |
| `channel_id` | uuid | FK → `channels.id`, indexed |
| `title` | varchar(255) | not null |
| `original_filename` | varchar(255) | not null |
| `content_type` | varchar(100) | not null |
| `size_bytes` | bigint | not null, declared size |
| `status` | enum `draft`, `processing`, `ready`, `error` | default `draft` |
| `storage_key` | varchar(255) | `videos/{id}/original` |
| `upload_id` | varchar(255) | nullable, multipart upload id |
| `thumbnail_key` | varchar(255) | nullable, `videos/{id}/thumbnail.jpg` |
| `duration_seconds` | double precision | nullable |
| `metadata` | jsonb | nullable: `width`, `height`, `video_codec`, `audio_codec`, `container`, `bit_rate` |
| `failure_reason` | varchar(255) | nullable |
| `created_at`, `updated_at` | timestamp | generated |

`Channel` 1:N `Video`.

Status transitions: `draft → processing` (upload completed) → `ready` | `error`. `processing → draft` only when the job could not be enqueued.

### API Contracts

Errors use the envelope `{ statusCode, error, message }`. `publicId` is the only identifier in URLs.

#### POST /videos (SI-03.5)

- Auth: Bearer
- Body: `filename` (1–255), `content_type` (`video/*`), `size_bytes` (integer, 1–10737418240), `title?` (1–255, defaults to the file name)
- `201`: `{ public_id, status: "draft", url, upload: { part_size, expires_in, parts: [{ part_number, url }] } }`
- Errors: `400 VALIDATION_ERROR`, `401`, `404 CHANNEL_NOT_FOUND`

The client sends each part with `PUT` to its URL; `part_size` is 67108864 bytes, the last part is smaller.

#### GET /videos/{publicId}/upload (SI-03.5)

- Auth: Bearer, owner
- `200`: `{ part_size, expires_in, uploaded_parts: [{ part_number, size }], parts: [{ part_number, url }] }` — `parts` lists only what is missing
- Errors: `401`, `404 VIDEO_NOT_FOUND`, `409 UPLOAD_NOT_PENDING`

#### POST /videos/{publicId}/upload/complete (SI-03.5)

- Auth: Bearer, owner. No body: part ETags are read from storage.
- `200`: `{ public_id, status: "processing" }`
- Errors: `401`, `404 VIDEO_NOT_FOUND`, `409 UPLOAD_NOT_PENDING`, `422 UPLOAD_INCOMPLETE`

#### GET /videos/{publicId}/status (SI-03.5)

- Auth: Bearer, owner
- `200`: `{ public_id, title, status, failure_reason, duration_seconds, metadata, created_at }`
- Errors: `401`, `404 VIDEO_NOT_FOUND`

#### GET /videos/{publicId} (SI-03.7)

- Public, `ready` only
- `200`: `{ public_id, title, duration_seconds, metadata, created_at, channel: { nickname, name }, url, stream_url, download_url, thumbnail_url }`
- Errors: `404 VIDEO_NOT_FOUND`

#### GET /videos/{publicId}/stream, /download, /thumbnail (SI-03.7)

- Public, `ready` only
- `302` with `Location` = presigned storage URL; `/download` signs `Content-Disposition: attachment`
- Storage answers `Range` with `206 Partial Content`
- Errors: `404 VIDEO_NOT_FOUND`

### Authorization Matrix

| Route | Anonymous | Authenticated non-owner | Owner |
|-------|-----------|-------------------------|-------|
| `POST /videos` | 401 | creates in own channel | — |
| `GET /videos/{publicId}/upload` | 401 | 404 | allowed |
| `POST /videos/{publicId}/upload/complete` | 401 | 404 | allowed |
| `GET /videos/{publicId}/status` | 401 | 404 | allowed |
| `GET /videos/{publicId}` (+ `/stream`, `/download`, `/thumbnail`) | `ready` only | `ready` only | `ready` only |

### Error Catalog

| Code | HTTP | Exception | When |
|------|------|-----------|------|
| `VALIDATION_ERROR` | 400 | — (`ValidationPipe`) | invalid body, size above the limit, non-video content type |
| `VIDEO_NOT_FOUND` | 404 | `VideoNotFoundException` | unknown id, not the owner, or not `ready` on a public route |
| `CHANNEL_NOT_FOUND` | 404 | `ChannelNotFoundException` | authenticated user without a channel |
| `UPLOAD_NOT_PENDING` | 409 | `UploadNotPendingException` | upload of a video that is no longer a draft |
| `UPLOAD_INCOMPLETE` | 422 | `UploadIncompleteException` | stored bytes differ from the declared size |

### Events/Messages

| Field | Value |
|-------|-------|
| Queue | `video-processing` |
| Job | `process-video` |
| Payload | `{ videoId: string }` |
| Job id | the video id (one pending job per video) |
| Producer | `VideosService.completeUpload` |
| Consumer | `VideoProcessor` in the `video-worker` service, concurrency 2 |
| Retries | 3 attempts, exponential backoff from 5 s |
| Retention | completed removed; last 100 failed kept |
| Terminal failure | video → `error` with `failure_reason`; a file that is not a video fails without retry |
| Idempotency | a job for a video that is absent or not `processing` does nothing |

---

## Dependency Map

```
SI-03.1 (lint)      ─┐
SI-03.2 (bruno)     ─┤
SI-03.3 (infra) ─ SI-03.4 (entity) ─ SI-03.5 (upload) ─ SI-03.6 (worker) ─ SI-03.7 (delivery) ─ SI-03.8 (docs, check)
```

SI-03.1 and SI-03.2 are independent of the rest and feed SI-03.8.

---

## Deliverables

- [ ] `minio`, `redis` and `video-worker` in `compose.yaml`
- [ ] `videos` table by migration, linked to `channels`
- [ ] Upload up to 10 GiB with direct-to-storage multipart and draft pre-registration
- [ ] Worker producing duration, metadata and thumbnail
- [ ] Unique URL, streaming with `206`, download
- [ ] Unit, integration and e2e tests; `tsc` and `npm run lint` clean
- [ ] GritQL architecture rules and Bruno collection
- [ ] `CLAUDE.md`, `llms.txt`, ADRs, `progress.md`
