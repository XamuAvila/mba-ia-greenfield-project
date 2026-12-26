---
scope_type: phase
related_phases: [3]
status: decided
date: 2026-12-26
scope_description: "Video upload, background processing and delivery: job queue, direct-to-storage upload of files up to 10GB, storage layout, video worker, metadata and thumbnail extraction, unique URL, streaming/download and the video status lifecycle."
---

# Technical Decisions — Phase 03: Upload e Processamento de Vídeos

_Subprojects in scope:_

- `nestjs-project/` — backend that delivers the video module, the video worker, the new infrastructure in Docker Compose and the migration.
- `next-frontend/` — no open decision: the challenge statement scopes this phase to the backend; video screens are not part of it.

Object storage is not an open decision: the project already targets S3-compatible storage (MinIO locally, S3 in production). Only *how* it is used is decided here (TD-03).

---

## TD-01: Job queue technology

**Scope:** Backend

**Capability:** Serviço de processamento em segundo plano (filas)

**Context:** `docs/diagrams/software-arch.mermaid` leaves the message queue as "TBD". The queue carries one job type (process an uploaded video), needs retries with backoff, a terminal failure signal and recovery from a worker that dies mid-job.

**Options:**

### Option A: BullMQ + Redis
- Redis-backed job queue with the official NestJS integration (`@nestjs/bullmq`). Producer is injected with `@InjectQueue`, consumer is a `@Processor` class.
- **Pros:** retries, exponential backoff, stalled-job recovery and job-id deduplication built in; official NestJS module; a dedicated queue service that is visible in Compose and keeps polling load off PostgreSQL.
- **Cons:** one more infrastructure service (Redis); the job and the database row are written in two different systems.

### Option B: pg-boss (PostgreSQL)
- Job tables inside the existing PostgreSQL, fetched with `SKIP LOCKED`.
- **Pros:** no new service; job insert can join the same transaction as the status change.
- **Cons:** no official NestJS module; queue traffic competes with the application database; the "queue" of the architecture diagram would not exist as its own container.

### Option C: RabbitMQ
- AMQP broker with `@nestjs/microservices` transport.
- **Pros:** mature broker, rich routing, language-neutral.
- **Cons:** retries with backoff and failed-job inspection must be assembled with dead-letter exchanges; routing features are unused by a single job type.

**Recommendation:** **Option A (BullMQ + Redis)** — covers retry, backoff, stall recovery and terminal failure with no hand-written machinery, using the NestJS-supported module.

**Decision:** A (BullMQ + Redis)

**Libraries:** `@nestjs/bullmq@^11`, `bullmq@^5`

---

## TD-02: Upload strategy for files up to 10GB

**Scope:** Backend

**Capability:** Upload de vídeos com suporte a arquivos de até 10GB sem impacto na performance

**Context:** The API must not receive the bytes. `docs/project-plan.md` § 4 also asks for the upload to be resumable after a connection failure. The draft video is pre-registered when the upload starts.

**Options:**

### Option A: S3 presigned multipart upload
- The API creates the draft and the multipart upload, returns one presigned `PUT` URL per part, the client sends parts straight to storage, then asks the API to complete.
- **Pros:** no video byte goes through the API; parts can be sent in parallel and retried one by one; resumable by listing uploaded parts; works for objects up to 5TB.
- **Cons:** three-step protocol for the client; incomplete uploads occupy storage until the storage server expires them.

### Option B: Single presigned PUT
- One presigned URL for the whole object.
- **Pros:** two-step protocol, trivial client.
- **Cons:** S3 caps a single PUT at 5GB, below the 10GB requirement; any network failure restarts from zero.

### Option C: Resumable upload through the API (tus)
- The API receives chunks with the tus protocol and writes them to storage.
- **Pros:** standard resumable protocol; API can validate bytes as they arrive.
- **Cons:** every byte crosses the API process, which is what the phase has to avoid.

**Recommendation:** **Option A (presigned multipart)** — the only option that reaches 10GB without the API touching the file.

**Decision:** A (Presigned multipart)

**Libraries:** `@aws-sdk/client-s3@^3`, `@aws-sdk/s3-request-presigner@^3`

**Revisions:**

- 2026-12-26 (resolves AMB-1): the limit is 10 × 1024³ bytes (10 GiB). The API rejects a larger declared size when the upload starts and, before completing, sums the parts actually stored: a total different from the declared size is refused and nothing is assembled. Parts are 64 MiB.

---

## TD-03: Object storage layout and access

**Scope:** Backend

**Capability:** Serviço de armazenamento de arquivos (vídeos e thumbnails)

**Context:** Videos and thumbnails need keys that never collide and an access model for upload, playback and download.

**Options:**

### Option A: One private bucket, keys prefixed by video id
- `videos/{videoId}/original` and `videos/{videoId}/thumbnail.jpg`; every access goes through a short-lived presigned URL issued by the API.
- **Pros:** one bucket to provision; nothing is public; all objects of a video share a prefix.
- **Cons:** every read needs the API to issue a URL first.

### Option B: Private video bucket plus public thumbnail bucket
- Thumbnails are readable by anonymous URL, videos are not.
- **Pros:** thumbnails are cacheable with a stable URL.
- **Cons:** two buckets and a bucket policy to maintain; thumbnails of drafts become public.

**Recommendation:** **Option A** — simplest layout that leaks nothing; publication and visibility rules belong to Phase 04.

**Decision:** A (One private bucket, presigned access)

**Libraries:** —

**Revisions:**

- 2026-12-26 (resolves ICC-2): the API and the worker talk to storage through `S3_ENDPOINT` (`http://minio:9000`, Compose service name). URLs handed to clients are signed for `S3_PUBLIC_ENDPOINT` (default `http://localhost:9000`, the address the client machine reaches), because SigV4 signs the host. `localhost` here is a client-facing address, never a container-to-container one.
- 2026-12-26 (resolves DG-1): the storage service uses `pgsty/minio` at a pinned release; the `minio/minio` images can no longer be pulled.

---

## TD-04: How the video worker runs

**Scope:** Backend

**Capability:** Serviço de processamento em segundo plano (filas)

**Context:** FFmpeg work is CPU-heavy and must not share the API process.

**Options:**

### Option A: Second NestJS entrypoint in the same codebase, own Compose service
- `src/worker/main.ts` boots an application context without HTTP; a `video-worker` service runs it from the same image.
- **Pros:** reuses entities, config and storage service; API and worker scale and crash independently.
- **Cons:** the image carries FFmpeg for both services.

### Option B: BullMQ processor inside the API process
- The API module registers the processor.
- **Pros:** no extra service.
- **Cons:** processing competes with request handling; the statement requires a separate worker.

### Option C: Standalone worker project
- Its own `package.json` and Dockerfile.
- **Pros:** minimal worker image.
- **Cons:** duplicates entity, config and storage code, which then drift.

**Recommendation:** **Option A** — separate process and container without duplicating the domain code.

**Decision:** A (Second entrypoint, own service)

**Libraries:** —

---

## TD-05: Metadata extraction and thumbnail generation

**Scope:** Backend

**Capability:** Transversal — covers: Processamento automático do vídeo após upload (extração de duração e metadados); Geração automática de thumbnail a partir de um frame do vídeo

**Context:** The worker needs duration, dimensions and codec, plus one frame, from a file that may be 10GB.

**Options:**

### Option A: `ffprobe`/`ffmpeg` CLI reading a presigned URL
- The worker calls the binaries with `execFile`, giving them an internal presigned GET URL; FFmpeg seeks with HTTP range requests.
- **Pros:** no 10GB temporary file; no wrapper library; arguments are explicit and can restrict protocols and demuxers for untrusted input.
- **Cons:** depends on HTTP seeking; a file with its index at the end costs extra range requests.

### Option B: Download to a temporary file, then run FFmpeg
- The worker streams the object to disk first.
- **Pros:** fastest seeking; independent of storage latency.
- **Cons:** needs free disk of at least the file size per concurrent job.

### Option C: `fluent-ffmpeg`
- Node wrapper over the same binaries.
- **Pros:** chainable API.
- **Cons:** package is deprecated; adds a dependency to build two command lines.

**Recommendation:** **Option A** — handles large files with no disk budget and no extra dependency.

**Decision:** A (FFmpeg CLI over presigned URL)

**Libraries:** — (FFmpeg installed in the image through `apt`)

---

## TD-06: Unique video URL

**Scope:** Backend

**Capability:** URL única por vídeo, sem conflito com outros vídeos

**Context:** `docs/project-plan.md` § 4 asks for a short URL that never collides.

**Options:**

### Option A: Random 11-character `public_id` (`crypto.randomBytes(8)`, base64url) with a unique constraint
- 64 random bits; insert retries on the unique violation.
- **Pros:** short, not guessable, no dependency, the database is the final guarantee.
- **Cons:** needs a retry path, practically never taken.

### Option B: Expose the UUID primary key
- **Pros:** nothing to generate.
- **Cons:** 36 characters; ties the public address to the primary key.

### Option C: Sequence encoded with sqids/hashids
- **Pros:** shortest ids, no collision possible.
- **Cons:** ids are enumerable by decoding; extra dependency and sequence.

**Recommendation:** **Option A** — short and unguessable using only the standard library.

**Decision:** A (Random base64url `public_id`)

**Libraries:** —

---

## TD-07: Streaming and download

**Scope:** Backend

**Capability:** Transversal — covers: Reprodução via streaming (sem necessidade de download completo); Download do vídeo pelo usuário

**Context:** Playback must start without downloading the whole file, and the original must be downloadable. `software-arch.mermaid` shows the frontend streaming from object storage.

**Options:**

### Option A: API answers `302` to a presigned GET URL
- The stable URL lives in the API; storage serves the bytes and honours `Range` with `206 Partial Content`. Download signs `response-content-disposition=attachment`.
- **Pros:** API carries no video traffic; range handling is the storage server's; matches the architecture diagram.
- **Cons:** client must follow redirects; the signed URL expires and has to be requested again.

### Option B: API proxies the object and translates `Range`
- **Pros:** single origin; storage never exposed.
- **Cons:** all video bandwidth goes through the API; range parsing and backpressure are hand-written.

### Option C: HLS transcoding
- **Pros:** adaptive bitrate.
- **Cons:** transcoding pipeline and segment storage far beyond the listed capabilities.

**Recommendation:** **Option A** — progressive playback with real `206` responses and zero video bytes in the API.

**Decision:** A (302 to presigned URL)

**Libraries:** —

---

## TD-08: Video status lifecycle and processing failure

**Scope:** Backend

**Capability:** Transversal — covers: Pré-cadastro automático do vídeo como rascunho ao iniciar o upload; Processamento automático do vídeo após upload (extração de duração e metadados)

**Context:** The status column must show where a video is, and a failed job must not leave it stuck.

**Options:**

### Option A: `draft → processing → ready | error`, queue-level retries
- `draft` at upload start; `processing` when the upload is completed; `ready` when the worker finishes; `error` with a `failure_reason` after 3 attempts with exponential backoff, or immediately when the file is not a video.
- **Pros:** the four states of the statement; transient storage errors heal themselves; transitions are conditional updates, so a repeated request or job is harmless.
- **Cons:** no manual reprocessing endpoint.

### Option B: Same states plus `uploading` and `queued`
- **Pros:** finer progress reporting.
- **Cons:** `uploading` cannot be observed by the API, which never sees the bytes; `queued` duplicates queue state in the database.

**Recommendation:** **Option A** — only states the system can really observe.

**Decision:** A (`draft → processing → ready | error`)

**Libraries:** —

**Revisions:**

- 2026-12-26 (resolves AMB-2): public routes (`/videos/{publicId}`, `/stream`, `/download`, `/thumbnail`) serve only `ready` videos, to anyone holding the URL (unlisted-like). Any other status answers `404` there, so nothing reveals a draft. The owner follows the status on an authenticated route. Visibility and publication stay in Phase 04.

---

## TD-09: Rate limiting on video routes

**Scope:** Backend

**Capability:** Transversal — covers: Upload de vídeos com suporte a arquivos de até 10GB sem impacto na performance; Reprodução via streaming (sem necessidade de download completo)

**Context:** phase-02-auth/TD-08 registers a global throttler at 10 requests per minute per route, sized for authentication. Status polling and playback exceed it (ICC-1).

**Options:**

### Option A: `@Throttle` override on `VideosController` (300 requests per minute)
- **Pros:** keeps a limit; auth routes are untouched.
- **Cons:** one more number to tune.

### Option B: `@SkipThrottle` on video routes
- **Pros:** simplest.
- **Cons:** video creation becomes unlimited.

**Recommendation:** **Option A** — relaxes the limit only where polling is expected.

**Decision:** A (`@Throttle` override on `VideosController`)

**Libraries:** —

---

## Decisions Summary

| ID | Scope | Decision | Recommendation | Choice |
|----|-------|----------|---------------|--------|
| TD-01 | Backend | Job queue | BullMQ + Redis | BullMQ + Redis |
| TD-02 | Backend | Upload strategy | Presigned multipart | Presigned multipart |
| TD-03 | Backend | Storage layout | One private bucket | One private bucket |
| TD-04 | Backend | Worker runtime | Second entrypoint, own service | Second entrypoint, own service |
| TD-05 | Backend | Metadata and thumbnail | FFmpeg CLI over presigned URL | FFmpeg CLI over presigned URL |
| TD-06 | Backend | Unique URL | Random base64url `public_id` | Random base64url `public_id` |
| TD-07 | Backend | Streaming and download | 302 to presigned URL | 302 to presigned URL |
| TD-08 | Backend | Status lifecycle | 4 states with queue retries | 4 states with queue retries |
| TD-09 | Backend | Rate limiting on video routes | `@Throttle` override | `@Throttle` override |
