# ADR-001 — Folder structure of the video module and worker

- Status: accepted
- Date: 2026-12-26
- Sources: `.claude/rules/nestjs-*.md`, `src/auth/` as the reference shape, `technical-decisions-phase-03-videos.md` (TD-01, TD-03, TD-04).

## Context

Phase 03 adds an HTTP domain (videos), two pieces of infrastructure used by two processes (object storage, job queue) and a second process (the video worker). The existing convention is one folder per domain module (`auth/`, `users/`, `channels/`, `mail/`), with `entities/` and `dto/` subfolders, `<module>.constants.ts` and `<module>.types.ts`, and configuration namespaces in `config/`.

## Decision

```
nestjs-project/src/
├── videos/                  # HTTP side of the domain
│   ├── videos.module.ts
│   ├── videos.controller.ts
│   ├── videos.service.ts
│   ├── videos.constants.ts  # limits, queue and job names
│   ├── videos.types.ts      # job payload
│   ├── public-id.util.ts
│   ├── dto/
│   └── entities/video.entity.ts
├── storage/                 # S3 client, shared by API and worker
│   ├── storage.module.ts
│   └── storage.service.ts
├── queue/                   # BullMQ connection, shared by API and worker
│   └── queue.module.ts
├── worker/                  # second process, no HTTP
│   ├── main.ts
│   ├── worker.module.ts
│   ├── video.processor.ts
│   └── media.service.ts     # ffprobe / ffmpeg
└── config/                  # + storage.config.ts, queue.config.ts
```

## Rules

- `worker/` may import `videos/` entities, constants and types, `storage/`, `queue/` and `config/`. It imports nothing HTTP: no `express`, `@nestjs/platform-express`, `@nestjs/swagger`, controllers or DTOs.
- Controllers talk to services only; repositories stay inside services.
- Services do not import `express` or `@nestjs/platform-express`.
- Tests sit next to the source (`*.spec.ts`, `*.integration-spec.ts`); end-to-end tests stay in `test/`.

The three import rules are enforced by the GritQL plugins in `nestjs-project/lint/grit/`.

## Consequences

The worker is a separate process without a separate package: entities and storage code exist once. `storage/` and `queue/` are infrastructure modules, so later phases (custom thumbnails, more job types) can use them without depending on `videos/`.
