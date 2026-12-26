# phase-03-videos — Progress

**Status:** in progress
**SIs:** 2/8 completed

### SI-03.1 — Architecture lint
- **Status:** completed
- **Tests:** 4/4 GritQL rules reported on temporary violating files; `npm run lint` clean without them
- **Observations:** `ultracite@8` requires ESLint 10 as optional peer and breaks `npm install`; pinned `ultracite@7.10.0` with `@biomejs/biome@2.5.6` (2.4 silently ignores per-plugin `includes`). Regex capture groups are read by GritQL as variables: groups must be non-capturing.

### SI-03.2 — Bruno collection and Bruno MCP
- **Status:** completed
- **Tests:** red as expected before the feature (5/16 assertions, only the auth steps pass)
- **Observations:** `body:file` needs `settings.encodeUrl: false`, otherwise the signed URL could be re-encoded.
