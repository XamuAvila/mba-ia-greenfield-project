---
kind: phase
name: phase-03-videos
status: clean
sources_mtime:
  docs/phases/phase-03-videos/context.md: "2026-12-26T15:20:13+00:00"
  docs/decisions/technical-decisions-phase-03-videos.md: "2026-12-26T15:19:51+00:00"
  docs/phases/phase-03-videos/library-refs.md: "2026-12-26T15:19:59+00:00"
issues:
  - id: OQ-1
    category: open-question
    status: resolved
    summary: "TD-01..TD-08 are pending"
  - id: ICC-1
    category: inherited-constraint
    status: resolved
    summary: "Global throttler (10 req/60s) from phase-02/TD-08 blocks status polling and playback"
  - id: ICC-2
    category: inherited-constraint
    status: resolved
    summary: "Presigned URLs signed with the Compose host are unreachable by the client"
  - id: AMB-1
    category: ambiguity
    status: resolved
    summary: "10GB limit unit and where it is enforced are undefined"
  - id: AMB-2
    category: ambiguity
    status: resolved
    summary: "Who may read, stream and download a video before publication exists (Fase 04)"
  - id: DG-1
    category: dependency-gap
    status: resolved
    summary: "No official MinIO image is pullable for the storage service"
---

# phase-03-videos — Validation

## Findings

### Inconsistencies

_None._

### Ambiguities

_None._

### Missing Decisions

_None._

### Dependency Gaps

_None._

### Inherited Constraint Conflicts

_None._

### Unresolved Open Questions

_None._

### UI Coverage Gaps

_None._

## Resolved Issues

- **OQ-1** — TD-01 to TD-08 had no decision. TD-01..TD-08 decided.
- **ICC-1** — global throttler blocked polling and playback. New TD-09: `@Throttle` override of 300 requests per minute on `VideosController`.
- **ICC-2** — presigned URLs signed for the Compose host. TD-03 revision: `S3_ENDPOINT` for services, `S3_PUBLIC_ENDPOINT` for URLs signed for clients.
- **AMB-1** — 10GB unit and enforcement point. TD-02 revision: 10 GiB, checked on the declared size and on the stored parts before completion.
- **AMB-2** — access before publication. TD-08 revision: public routes serve only `ready` videos; 404 otherwise.
- **DG-1** — no pullable official MinIO image. TD-03 revision: `pgsty/minio` at a pinned release.
