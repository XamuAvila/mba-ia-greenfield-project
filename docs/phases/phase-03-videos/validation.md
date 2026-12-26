---
kind: phase
name: phase-03-videos
status: dirty
sources_mtime:
  docs/phases/phase-03-videos/context.md: "2026-12-26T15:20:00+00:00"
  docs/decisions/technical-decisions-phase-03-videos.md: "2026-12-26T15:18:28+00:00"
issues:
  - id: OQ-1
    category: open-question
    status: open
    summary: "TD-01..TD-08 are pending"
  - id: ICC-1
    category: inherited-constraint
    status: open
    summary: "Global throttler (10 req/60s) from phase-02/TD-08 blocks status polling and playback"
  - id: ICC-2
    category: inherited-constraint
    status: open
    summary: "Presigned URLs signed with the Compose host are unreachable by the client"
  - id: AMB-1
    category: ambiguity
    status: open
    summary: "10GB limit unit and where it is enforced are undefined"
  - id: AMB-2
    category: ambiguity
    status: open
    summary: "Who may read, stream and download a video before publication exists (Fase 04)"
  - id: DG-1
    category: dependency-gap
    status: open
    summary: "No official MinIO image is pullable for the storage service"
---

# phase-03-videos — Validation

## Findings

### Inconsistencies

_None._

### Ambiguities

- **AMB-1** — "arquivos de até 10GB" does not say whether 10GB is 10^10 or 10 × 1024³ bytes, nor which side rejects a larger file when the bytes go straight to storage.
- **AMB-2** — publication and visibility belong to Fase 04, so phase 03 must state who can read a video that exists but was never published, and what a non-ready video looks like to others.

### Missing Decisions

_None._

### Dependency Gaps

- **DG-1** — the storage service needs a pullable image: `minio/minio` on Docker Hub and `quay.io/minio/minio` are refused (`docker pull` fails on 2026-12-26).

### Inherited Constraint Conflicts

- **ICC-1** — phase-02-auth/TD-08 registers a global throttler at 10 requests per minute per route. Polling the processing status every few seconds, or a player re-requesting the stream URL, would receive `429`.
- **ICC-2** — the convention "use the Compose service name" makes the API reach storage at `http://minio:9000`, but SigV4 signs the `Host` header: a URL signed for `minio` cannot be used by a client outside the Docker network.

### Unresolved Open Questions

- **OQ-1** — TD-01 to TD-08 have no `Decision:`.

### UI Coverage Gaps

_None._

## Resolved Issues

_None._
