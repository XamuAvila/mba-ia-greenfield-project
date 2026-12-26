# CLAUDE.md

## Project Overview

StreamTube — a video sharing platform (YouTube-like). Users can upload, manage, and publish videos. Anonymous users can watch freely; social features (comments, subscriptions, likes) require authentication.

More info in the project overview: [docs/project-plan.md](docs/project-plan.md)

## Repository Structure

This is a monorepo with two main areas:

- `nestjs-project/` — Backend API and video worker (NestJS 11, TypeScript, Express). Modules: auth, users, channels, videos, mail.
- `docs/` — Project documentation, architecture diagrams, and planning.
- `next-frontend/` — Web frontend (Next.js), with the screens of phases 01 and 02. It has no video UI yet.
- `agent_docs/` — Task-specific notes for agents; `llms.txt` is the index.

## Architecture (C4 Container Diagram)

See `docs/diagrams/software-arch.mermaid` for the full diagram. Key containers:

- **Frontend** (Next.js) → calls API via REST, streams from Object Storage
- **API** (Nest.js) → business rules, auth, reads/writes DB, signs storage URLs (video bytes never pass through it), publishes jobs to queue, sends emails
- **Video Worker** (FFmpeg) → consumes jobs from queue, processes videos, updates DB and storage
- **Database** (PostgreSQL) → users, channels, videos, comments, likes
- **Object Storage** (S3/MinIO) → video files and thumbnails
- **Message Queue** (Redis + BullMQ) → video processing job queue
- **Email Service** (SMTP) → account confirmation and password recovery

## Docker Networking

This project runs entirely in Docker containers. When configuring connections between services (database, cache, queue, etc.), **always use the Docker Compose service name** as the host — never `localhost` or `127.0.0.1`.

Inside a container, `localhost` refers to the container itself, not the host machine or other containers. Services communicate through the Docker Compose network using their service names (e.g., `db`, `nestjs-api`).

- **Correct:** `DB_HOST=db` (the Compose service name)
- **Wrong:** `DB_HOST=localhost`

This applies to all environment variables, configuration files, and code that references service hosts.

## Videos

Implemented in `nestjs-project/src/videos/`, `nestjs-project/src/storage/`, `nestjs-project/src/queue/` and `nestjs-project/src/worker/`. Decisions: [technical-decisions-phase-03-videos.md](docs/decisions/technical-decisions-phase-03-videos.md). How it works and how to test it: [agent_docs/videos.md](agent_docs/videos.md).

| Endpoint | Access | Result |
|----------|--------|--------|
| `POST /videos` | owner | creates a `draft` and returns presigned part URLs (64 MiB parts, up to 10 GiB) |
| `GET /videos/{publicId}/upload` | owner | stored parts and URLs for the missing ones |
| `POST /videos/{publicId}/upload/complete` | owner | assembles the object, moves to `processing`, enqueues one job |
| `GET /videos/{publicId}/status` | owner | status, failure reason, duration, metadata |
| `GET /videos/{publicId}` | public | page data of a `ready` video |
| `GET /videos/{publicId}/stream`, `/download`, `/thumbnail` | public | `302` to a presigned storage URL; storage answers `Range` with `206` |

- Status cycle: `draft` → `processing` → `ready` or `error`. Videos that are not `ready` answer `404` on public routes, and another user gets `404` on owner routes.
- `publicId` is 11 random URL-safe characters, unique in the database.
- The `video-worker` service consumes the `video-processing` queue, reads the file from storage with `ffprobe`/`ffmpeg`, stores a JPEG thumbnail and records duration and metadata. A file that is not a video ends in `error` at once; other processing errors get up to 3 attempts in total (the first run and 2 retries), with exponential backoff starting at 5 s, before the video ends in `error`.
- Storage keys: `videos/{videoId}/original` and `videos/{videoId}/thumbnail.jpg`, in one private bucket.
- Two storage addresses: `S3_ENDPOINT` between containers, `S3_PUBLIC_ENDPOINT` in the URLs handed to clients.

## Working Principles

- **Single Responsibility:** each module, service, and function should have a clear, focused responsibility. Re-evaluate adherence at every step — when a module starts owning logic or entities that are not its own (e.g., a service creating an entity from another domain), extract it immediately into the proper module instead of deferring to a later corrective task.
- **Type Safety:** Strict TypeScript usage across all layers.
- **Testing:** Strong emphasis on pyramid testing at all levels to ensure reliability and maintainability.
- **Code Quality:** Use ESLint and Prettier for consistent code style. Code reviews should focus on readability, maintainability, and adherence to best practices.
- **Documentation:** Comprehensive docs for architecture, setup, and troubleshooting in `docs/`.

## Definition of Done (Technical)

A change is only considered complete when **all** of the following pass:

1. The relevant test suite passes (unit + integration + e2e affected by the change).
2. The full test suite passes before finishing the task.
3. TypeScript compiles cleanly: `npx tsc --noEmit` exits with code 0. Compilation errors must never be left as debt for future tasks.
4. Lint passes: `npm run lint`.

If any of these fails, the task is not done — fix the underlying issue before declaring completion.


## Git Conventions

- **Main branch:** `main` — never commit directly to it
- Branches: `feature/*`, `bugfix/*`, `hotfix/*`, `docs/*`
- **Commits:** short, descriptive messages focused on the "why" of the change
- **Workflow:** Git Flow conventions. Two long-lived branches:
  - `main` — stable, production-ready code 
  - `dev` — integration branch; all feature/bugfix/hotfix branches start from `dev` and merge back into `dev`
  - When `dev` is stable, it is merged into `main`

## Testing Policy

Every change must be tested. During development, run only the tests related to the modified code. Before finishing, always run the full test suite to ensure nothing is broken.

## Scope Limits

- Work on **one feature, fix, or refactoring at a time** — do not mix scopes
- Do not include cosmetic changes (formatting, renaming) alongside functional changes
- If something out of scope comes up during work, note it as a separate task instead of acting on it
- Focus on the defined scope for each task to ensure clarity and maintainability of the codebase.
- If you identify a necessary change that is out of scope, create a new issue or task for it instead of including it in the current work.

## Agent Skill Usage

When working on any task (planning, implementing, debugging, refactoring, 
reviewing, etc.), decompose the request into its underlying subtasks and 
concerns, then identify which available skills match any of them and activate 
those skills.

## Library Documentation Lookup

Before implementing any feature, you MUST use the **context7** MCP tool to look up the relevant library APIs and official documentation.

Always:

- Check the installed library version in the project manifest
- Retrieve the corresponding documentation using context7
- Cross-reference APIs to avoid deprecated or incompatible patterns
- Follow the official documentation over training data

Skip documentation lookup only for trivial operations such as:

- Variable declarations
- Basic control flow
- Simple CRUD using established project patterns

If a library is involved and there is uncertainty, documentation lookup is mandatory.
If the documentation returned does not match the installed version, flag the discrepancy before proceeding.