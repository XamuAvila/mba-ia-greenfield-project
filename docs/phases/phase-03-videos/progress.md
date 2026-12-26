# phase-03-videos — Progress

**Status:** completed
**SIs:** 8/8 completed

### SI-03.1 — Architecture lint
- **Status:** completed
- **Tests:** 4/4 GritQL rules reported on temporary violating files; `npm run lint` clean without them
- **Observations:** `ultracite@8` requires ESLint 10 as optional peer and breaks `npm install`; pinned `ultracite@7.10.0` with `@biomejs/biome@2.5.6` (2.4 silently ignores per-plugin `includes`). Regex capture groups are read by GritQL as variables: groups must be non-capturing.

### SI-03.2 — Bruno collection and Bruno MCP
- **Status:** completed
- **Tests:** red as expected before the feature (5/16 assertions, only the auth steps pass)
- **Observations:** `body:file` needs `settings.encodeUrl: false`, otherwise the signed URL could be re-encoded.

### SI-03.3 — Dependencies, configuration and Compose infrastructure
- **Status:** completed
- **Tests:** 5/5 passing (env.validation.integration-spec.ts)
- **Observations:** `@nestjs/bullmq@12` is ESM-only, 11.x pinned. `video-worker` waits for `node_modules` installed from `nestjs-api`; it only starts consuming after SI-03.6 adds its entrypoint.

### SI-03.4 — Video entity and migration
- **Status:** completed
- **Tests:** 5/5 video.entity.integration-spec.ts (seen failing first); full suite 151/151, e2e 52/52
- **Observations:** the inverse relation on `Channel` required `Video` in the entity lists of earlier specs. Without `VideosModule` registering the entity the app exits at boot (`openapi-export` spec caught it).

### SI-03.5 — Storage module and upload lifecycle
- **Status:** completed
- **Tests:** unit + integration 21/21 (public-id, service, module, storage on MinIO, entity); e2e 8/8; full 167/167 and 60/60 (seen failing first)
- **Observations:** the e2e suites ran in parallel despite the project docs saying otherwise; with a second suite touching the database, auth e2e failed. `maxWorkers: 1` added to both Jest configs. JSON fields follow the snake_case of `auth/` (the plan first had camelCase).

### SI-03.6 — Video worker
- **Status:** completed
- **Tests:** unit + integration 12/12 (processor, media service on real FFmpeg/MinIO); e2e 10/10 with the `video-worker` container consuming (seen failing first: videos stayed `processing`); full 179/179 and 62/62
- **Observations:** FFmpeg reads the presigned URL, so no temporary 10GB file. `file:` protocol and playlist demuxers are blocked for uploaded input, and error messages drop the signed URL.

### SI-03.7 — Public delivery: page data, stream, download, thumbnail
- **Status:** completed
- **Tests:** e2e 16/16 (5 of the 6 new ones seen failing first; the unknown-id one already answered 404 because the route did not exist); full 179/179 and 68/68
- **Observations:** the range test reads the redirect target on MinIO and compares the bytes, not only the 206. No API code touches the file content.

### SI-03.8 — Documentation and single check command
- **Status:** completed
- **Tests:** `npm run check` green from a fresh clone with new volumes: 179/179 unit + integration, 68/68 e2e, Bruno 13/13 requests and 18/18 tests, tsc 0, lint 0, repository rules OK. The repository rules were seen failing on a stray Markdown file and on a cited path that does not exist.
- **Observations:** manual check with a 1.2 GB video uploaded from outside the Compose network: the API kept answering during the upload and received only a few KB; the video reached `ready` with duration and thumbnail; a `Range` request answered `206` with the same bytes as the source file.

### Fix after the last SI — reason of a stalled job
- A job failed by BullMQ for stalling also arrives as `UnrecoverableError` and was reported as an unreadable file. Covered by a unit test seen failing first; full `npm run check`: 180/180, 68/68.

## Known limits

- No cleanup of drafts whose upload is never completed, and no endpoint to abort an upload.
- `next-frontend/openapi.json` was not synced: the frontend is out of scope for this phase.
