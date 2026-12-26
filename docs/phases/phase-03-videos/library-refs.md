---
kind: phase
name: phase-03-videos
libs:
  "@nestjs/bullmq": { version: "11.0.5", context7_id: "/nestjs/docs.nestjs.com", fetched_at: "2026-12-26" }
  "bullmq": { version: "5.81.6", context7_id: "/taskforcesh/bullmq", fetched_at: "2026-12-26" }
  "@aws-sdk/client-s3": { version: "3.1197.0", context7_id: "/aws/aws-sdk-js-v3", fetched_at: "2026-12-26" }
  "@aws-sdk/s3-request-presigner": { version: "3.1197.0", context7_id: "/aws/aws-sdk-js-v3", fetched_at: "2026-12-26" }
---

# phase-03-videos — Library references

Documentation was read through the context7 HTTP API (`https://context7.com/api/v1/...`).

### @nestjs/bullmq

`@nestjs/bullmq@12` is ESM-only and this project compiles to CommonJS, so the 11.x line is pinned.

```ts
BullModule.forRootAsync({
  inject: [queueConfig.KEY],
  useFactory: (cfg) => ({ connection: { host: cfg.host, port: cfg.port } }),
});
BullModule.registerQueue({ name: 'video-processing' });

// producer
constructor(@InjectQueue('video-processing') private readonly queue: Queue) {}

// consumer
@Processor('video-processing')
export class VideoProcessor extends WorkerHost {
  async process(job: Job<Payload>): Promise<void> {}

  @OnWorkerEvent('failed')
  onFailed(job: Job<Payload>, error: Error) {}
}
```

### bullmq

- `queue.add(name, data, { jobId, attempts: 3, backoff: { type: 'exponential', delay: 5000 }, removeOnComplete: true, removeOnFail: 100 })`.
- Throwing `UnrecoverableError` fails the job immediately, ignoring `attempts`.
- The `failed` event fires on every failed attempt; the job is terminal when `job.attemptsMade >= job.opts.attempts` or the error is an `UnrecoverableError`.
- Custom job ids must not contain `:`.

### @aws-sdk/client-s3

- MinIO needs `forcePathStyle: true`.
- `requestChecksumCalculation: 'WHEN_REQUIRED'` keeps CRC32 parameters out of presigned `UploadPart` URLs, so a plain HTTP `PUT` of the part works.
- Commands: `CreateMultipartUploadCommand`, `UploadPartCommand`, `ListPartsCommand` (1000 parts per page), `CompleteMultipartUploadCommand` (parts in ascending order with `ETag`), `HeadObjectCommand`, `PutObjectCommand`, `GetObjectCommand` (`ResponseContentDisposition`), `HeadBucketCommand`, `CreateBucketCommand`.

### @aws-sdk/s3-request-presigner

```ts
getSignedUrl(client, new UploadPartCommand({ Bucket, Key, UploadId, PartNumber }), { expiresIn });
```

The signature covers the host, so URLs for clients are signed by a client configured with the public endpoint.
