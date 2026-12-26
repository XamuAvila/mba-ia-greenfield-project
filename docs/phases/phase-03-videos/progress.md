# phase-03-videos — Progress

**Status:** in progress
**SIs:** 7/8 completed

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
