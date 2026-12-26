# Videos: flow and testing

## Upload, end to end

1. `POST /videos` with `filename`, `content_type`, `size_bytes` and optionally `title`.
2. `PUT` each slice of `part_size` bytes to the URL of its `part_number`. The requests go to storage, not to the API.
3. `POST /videos/{publicId}/upload/complete`. It answers `422 UPLOAD_INCOMPLETE` while the stored parts do not match the declared size.
4. Poll `GET /videos/{publicId}/status` until it leaves `processing`.

An interrupted upload resumes with `GET /videos/{publicId}/upload`.

## Where things are

| Concern | File |
|---------|------|
| Routes | `nestjs-project/src/videos/videos.controller.ts` |
| Upload lifecycle and delivery | `nestjs-project/src/videos/videos.service.ts` |
| Entity | `nestjs-project/src/videos/entities/video.entity.ts` |
| S3 calls and URL signing | `nestjs-project/src/storage/storage.service.ts` |
| Queue connection | `nestjs-project/src/queue/queue.module.ts` |
| Job handling | `nestjs-project/src/worker/video.processor.ts` |
| FFmpeg and ffprobe | `nestjs-project/src/worker/media.service.ts` |

## Testing

- `docker compose exec nestjs-api npm test` and `docker compose exec nestjs-api npm run test:e2e` use the real database, Redis and MinIO; the e2e suite also needs `video-worker` running.
- The e2e client runs inside the network, so it sets `S3_PUBLIC_ENDPOINT` to the internal address.
- Bruno collection in `nestjs-project/bruno/`: it runs inside the `nestjs-api` container, so the server must sign storage URLs with the internal address. From `nestjs-project/`, start the server and, in another shell, run the collection:

  ```bash
  docker compose exec -e S3_PUBLIC_ENDPOINT=http://minio:9000 nestjs-api npm run start:dev
  docker compose exec -w /home/node/app/bruno nestjs-api npx -y @usebruno/cli@4.4.0 run --env local --env-var mailpitUrl=http://mailpit:8025
  ```

- Worker logs: `docker compose logs video-worker`.

## Pitfalls

- FFmpeg reads user files through presigned URLs with `file:` access and playlist demuxers disabled. Keep it that way.
- Signed URLs are credentials: keep them out of logs and of `failure_reason`.
- `S3_PUBLIC_ENDPOINT` must be an address the client can reach; the signature covers the host.
- An upload that is never completed stays as a `draft` with parts in storage; there is no cleanup job yet.
