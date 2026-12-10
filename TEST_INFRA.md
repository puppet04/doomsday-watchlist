# E2E Test Infrastructure & 4-Tier Specification (`TEST_INFRA.md`)

> **Track:** Opaque-Box E2E Testing Track (`sub_orch_e2e`)  
> **Project:** Doomsday Watchlist (`puppet04/doomsday-watchlist`)  
> **Sources of Truth:** `.agents/teamwork/ORIGINAL_REQUEST.md` (including Follow-up `2026-12-09T19:25:30Z`) and `PROJECT.md` (Interface Contracts & Feature Inventory)  
> **Isolation & Opaque-Box Invariant:** `tests/e2e/**` is a standalone npm package completely outside root npm workspaces (`["packages/*", "apps/*"]`). ZERO imports from `apps/server/src`, `apps/web/src`, or `packages/shared/src`. ZERO mock/fake target servers shipped inside `tests/e2e/`.

---

## 1. Architecture & Isolated Package Layout

```text
tests/e2e/
├── .gitignore                  # Ignores node_modules/, playwright-report/, test-results/, blob-report/, playwright/.cache/, .tmp/, *.sqlite*
├── package.json                # Isolated ESM package (zero edits to root package.json or root package-lock.json)
├── package-lock.json           # Deterministic lockfile tracked in git
├── tsconfig.json               # Strict TypeScript (ES2022, ESNext, moduleResolution: Bundler, noEmit: true)
├── playwright.config.ts        # 4 tier projects (tier1..tier4), zero side effects on --list, portable Chromium launcher
├── global-setup.ts             # Validates E2E_BASE_URL OR spawns managed server on ephemeral port + temp SQLite dir
├── global-teardown.ts          # Graceful SIGTERM -> SIGKILL + removes temp SQLite dir & runtime state file
├── helpers/
│   ├── types.ts                # Self-contained opaque-box DTOs, 15 ErrorCodes, 33 REST & 22 WS contracts
│   ├── server.ts               # Ephemeral port allocator, env sanitizer, managed server spawner, restart(), spawnIsolatedServer()
│   ├── api-client.ts           # Typed fetch client (never throws on 4xx/5xx) covering all 33 REST endpoints
│   ├── ws-client.ts            # Buffered cursor-indexed ws client (raw unauthenticated mode for 4001, mark/wait/collect/close)
│   ├── fixtures.ts             # Extended Playwright test fixtures (baseURL, api, wsFactory, spawnServer, multiBrowser)
│   └── ui-helpers.ts           # Resilient pt-BR ARIA + semantic data-testid helpers, Solo/Demo & Poster SVG fallback helpers
└── specs/
    ├── tier1/                  # Feature Coverage (36 isolated happy-path tests across Groups A–E; >=7/group)
    ├── tier2/                  # Boundary & Corner Cases (37 tests across Groups A–E; >=6/group)
    ├── tier3/                  # Cross-Feature Pairwise Combinations (13 multi-seam tests)
    └── tier4/                  # Real-World Multi-Browser Call-Night Scenarios (12 multi-context Playwright journeys)
```

### Verified Isolated Dependencies (`tests/e2e/package.json`)
- `@playwright/test`: `"~1.65.2"` (pins minor to match pre-installed `/opt/ms-playwright/chromium-1255` with 0 MB downloads on this host; portable to CI via `npm --prefix tests/e2e exec -- playwright install chromium`)
- `ws`: `"^8.23.1"` & `@types/ws`: `"^8.18.2"` (raw WebSocket `/ws` protocol verification)
- `typescript`: `"^5.9.3"` (pure JS TS 5.x, avoids TS 7 native binary churn)
- `@types/node`: `"^22.20.7"` (matches Node `v22.23.5` runtime)

### Invocation Rule & Scripts
Because `/opt/pyenv/shims/playwright` (Python CLI) may appear on `PATH`, **always** invoke Playwright via npm scripts so `tests/e2e/node_modules/.bin` takes precedence:
- `npm --prefix tests/e2e run typecheck` — `tsc --noEmit`
- `npm --prefix tests/e2e run list` — `playwright test --list` (zero side effects; does NOT invoke `globalSetup`)
- `npm --prefix tests/e2e test` — runs full Tiers 1–4 (`playwright test`)
- `npm --prefix tests/e2e run test:tier1` — runs Tier 1 (`playwright test --project=tier1`)
- `npm --prefix tests/e2e run test:tier2` — runs Tier 2 (`playwright test --project=tier2`)
- `npm --prefix tests/e2e run test:tier3` — runs Tier 3 (`playwright test --project=tier3`)
- `npm --prefix tests/e2e run test:tier4` — runs Tier 4 (`playwright test --project=tier4`)

---

## 2. Server Lifecycle, Isolation & Persistence Semantics

### Mode A — External Server (`E2E_BASE_URL` set)
- Validates URL syntax (`http:` / `https:`), does NOT spawn a child process, polls `GET ${E2E_BASE_URL}/api/health` until HTTP `200` with `status === "ok"`, writes ephemeral runtime metadata JSON (`/tmp/doomsday-e2e-runtime-<runId>.json`), and propagates `baseURL` to all workers.
- `globalTeardown` removes only the runtime metadata JSON (never terminates an external server).

### Mode B — Managed Local Server (`E2E_BASE_URL` unset — Default)
- Resolves repo root via `fileURLToPath(import.meta.url)` (`REPO_ROOT = path.resolve(E2E_ROOT, '../..')`, independent of `process.cwd()`).
- Server entrypoint defaults unconditionally to `<repo>/apps/server/dist/index.js` (optional `E2E_SERVER_ENTRY` override exists strictly for external harness verification; zero mock servers live in `tests/e2e/`). Fails fast with an actionable `npm run build` message if the artifact is missing.
- Allocates an ephemeral free TCP port on `127.0.0.1` (with `EADDRINUSE` spawn retry) and creates an isolated temporary directory for SQLite (`DATABASE_PATH=<tmp>/doomsday-e2e.sqlite`).
- **Environment Sanitization:** Explicitly unsets `TMDB_API_KEY`, `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN`, `RENDER`, `RENDER_SERVICE_ID`, and `E2E_BASE_URL` before injecting:
  - `PORT=<ephemeral>`, `HOST=127.0.0.1`, `DATABASE_PATH=<temp-sqlite>`, `STATIC_DIR=<repo>/apps/web/dist`, `TOKEN_SECRET=e2e-test-secret-do-not-use-in-prod`, `CORS_ORIGIN=*`, `NODE_ENV=test`.
  - Guarantees deterministic default `/api/health`: `{ status: "ok", serverTime, dbMode: "sqlite", persistent: true, ephemeralWarning: false, tmdbEnabled: false }`.
- Captures rolling `stdout`/`stderr` buffers and races child `'exit'` against `GET /api/health` readiness polling so startup crashes surface immediately.
- Cleans up cleanly via `SIGTERM` → 5s → `SIGKILL` + recursive removal of the temp SQLite directory (`.sqlite`, `.sqlite-wal`, `.sqlite-shm`) in `globalTeardown` and process exit hooks.

### Reusable `spawnIsolatedServer()` & `ManagedServer.restart()`
1. **Rate-Limit Bucket Isolation (`T2-A4`):** Spawns an isolated server instance when local server binary is present so exhausting `5 failed PIN attempts/min` (`429 RATE_LIMITED`) never poisons shared-server tests on `127.0.0.1` (gracefully targeting a unique room on `E2E_BASE_URL` when running remotely).
2. **Real Server Restart Persistence (`T1-A7`, `T3-13`):** `ManagedServer.restart()` gracefully stops the process (`SIGTERM` flushing SQLite WAL), preserves the exact same temp `DATABASE_PATH` and `TOKEN_SECRET`, launches a fresh server process, waits for `/api/health` `200`, and verifies rooms, watched progress, Loki episodes, reviews, custom movies, and Host PIN/HMAC tokens survive intact with zero data loss.
3. **Render Ephemeral Warning (`T2-A10`):** Spawns an isolated server with `envOverrides: { RENDER: 'true' }` (and `TURSO_DATABASE_URL` stripped) to verify `GET /api/health` returns `{ dbMode: "sqlite", persistent: false, ephemeralWarning: true }` AND the Host Panel renders the discreet warning recommending Turso or JSON backup export (while hidden when `ephemeralWarning: false`).

---

## 3. Complete 20-Feature Coverage & 4-Tier Matrix

All **20 / 20 features** (`F-CORE-01..08`, `F-PARTY-01..08`, `F-PRO-01..04`), **33 REST endpoints**, **22 WS events** (6 C→S, 16 S→C), **15 canonical `ErrorCode`s**, and all UI/ARIA/responsive contracts are partitioned across 5 cohesive Feature Groups:

| Feature Group | Covered Features | Tier 1 (Feature) | Tier 2 (Boundary) | Tier 3 (Pairwise) | Tier 4 (Call-Night) |
|---|---|---:|---:|---:|---:|
| **Group A:** Core Catalog, Lobby, Session, Auth & Resilience | `F-CORE-01`, `F-CORE-02`, `F-CORE-03`, `F-PRO-01`, `F-PRO-02`, `F-PRO-03` | 8 | 10 | T3-03, 07, 08, 09, 13 | T4-01, 04, 05, 07, 08, 09 |
| **Group B:** Progress, Loki 12/5, Filters, Slides, Posters & Countdown | `F-CORE-05`, `F-CORE-06`, `F-CORE-08`, `F-PARTY-07`, `F-PRO-03` | 7 | 7 | T3-01, 02, 03, 07, 10 | T4-02, 03, 09, 10, 12 |
| **Group C:** Atomic Live Voting, Blind Mode & Tie-Breaker | `F-CORE-04`, `F-PARTY-05` | 7 | 6 | T3-01, 02, 05, 07 | T4-01, 02, 04, 06 |
| **Group D:** Watch Party, Presence, Reactions & Host Spotlight | `F-PARTY-01`, `F-PARTY-02`, `F-PARTY-03`, `F-PARTY-04` | 7 | 7 | T3-02, 04, 08, 09, 12 | T4-01, 02, 04, 08, 09, 12 |
| **Group E:** Reviews, Podium, Activity Feed, Custom Titles, Backup & Solo | `F-CORE-07`, `F-PARTY-06`, `F-PARTY-08`, `F-PRO-04` | 7 | 7 | T3-04, 05, 06, 11, 13 | T4-01, 06, 07, 08, 11, 12 |
| **Total** | **20 / 20 Features (0 unassigned)** | **36** | **37** | **13** | **12** |

### Tier 1 — Feature Coverage (36 Isolated Happy-Path Tests; ≥7/Group)
- **Group A (`specs/tier1/group-a-core-auth-persistence.spec.ts` — T1-A1..A8):** `/api/health` persistence/warning flags; `/api/catalog/doomsday` (13 titles, 4 universes, verified TMDB URLs, 12 Loki eps w/ 5 `isKey`, `36h 40min` / `31h 00min`, default targetDate); Room create/exists/join/snapshot; `PATCH /me` & `resumeToken`; Host PIN auth/leave/re-enter; Lobby UI + `?sala=` deep link + `F5` reload persistence; Real SQLite server-restart persistence (`SIGTERM` + relaunch); WS `room:subscribe` → `room:snapshot` & `time:ping/pong`.
- **Group B (`specs/tier1/group-b-progress-loki-ui.spec.ts` — T1-B1..B7):** Watched toggle + attribution + WS `progress:updated`; Loki Full (12 eps) vs Enxuto (5 key eps) proportional KPIs + `role="progressbar"`; Personal `"Já vi antes"` independence; Universe/status filters + search + sort; Presentation Slides + `ArrowRight`/`ArrowLeft`/slide dot/`Escape`; Verified TMDB posters + footer TMDB attribution; Configurable Brasília countdown & settings sync.
- **Group C (`specs/tier1/group-c-voting-blind-tiebreak.spec.ts` — T1-C1..C7):** Voting state machine (`closed` → `open` → `revealed` → `reset`); Atomic single toggleable vote (cast/switch/retract); `resetExistingVotes` true vs false; Random tie-break draw (`voting:tiebreak_draw`); Blind Voting (`🎭 Voto Secreto`) lifecycle & reveal; Manual Host tie-break pick; Voting UI Winner → Slides jump & 2-step reset confirm.
- **Group D (`specs/tier1/group-d-watch-party-spotlight.spec.ts` — T1-D1..D7):** Live presence roster + Host crown (`♛`) + heartbeat; Watch session start + Ready Check (`🍿 Tô pronto!`); Clock-synced `3-2-1 PLAY!` countdown + `play`/`pause`/`seek` beacon; Guest `watch:pause_request` + `finish` (`markWatched` + `promptReviews` → `review:prompt`); All 7 floating emoji reactions + local mute; Host Spotlight via REST & WS; Synced Spotlight Slides + Guest `"Seguir o Host"` free-browse toggle.
- **Group E (`specs/tier1/group-e-reviews-podium-backup-solo.spec.ts` — T1-E1..E7):** Review upsert/average/delete; Spoiler-safe Review modal (`N/200` counter + blur toggle); Group Podium rankings/universe averages/awards; Live Activity Feed (`activity:appended` + last-50 cap); Custom movie add/delete + WS `movies:updated`; Sanitized JSON export + transactional Host import; Solo/Demo local fallback mode (`localStorage`) + `?api=` backend configuration.

### Tier 2 — Boundary & Corner Cases (37 Tests; ≥6/Group)
- **Group A (`specs/tier2/group-a-auth-security-xss.spec.ts` — T2-A1..A10):** `409 ROOM_ALREADY_EXISTS` (exact + case variant); `404 ROOM_NOT_FOUND` & empty/invalid room codes (`400 VALIDATION_ERROR`); invalid PIN formats; `401 INVALID_PIN` & `429 RATE_LIMITED` (5/min on isolated server); `401 UNAUTHORIZED` (missing/malformed/tampered/cross-room Bearer token); unauthenticated WS close `4001` (~5s) & invalid token rejection; zero token in WS query string (`page.on('websocket')`); full 14-endpoint `403 FORBIDDEN_HOST_ONLY` matrix; Stored-XSS neutralization in nickname (`<img src=x onerror=...>` / `<script>`); `RENDER=true` without `TURSO_DATABASE_URL` → `ephemeralWarning: true` + Host Panel warning notice.
- **Group B (`specs/tier2/group-b-lock-mobile-posters-a11y.spec.ts` — T2-B1..B7):** `403 PROGRESS_LOCKED` on watched & Loki for non-host (`seen-before` still `200`, Host still `200`); `320x568` narrow mobile zero horizontal overflow + readable countdown tiles; past-date countdown celebratory zero-state (zero negative numbers); `image.tmdb.org/**` abort → 13 bespoke inline `<svg>` fallbacks + zero broken `<img>` icons + TMDB attribution; full ARIA & modal accessibility audit (single `<h1>`, `role="dialog" aria-modal="true"`, `ESC`, cancelable `"Trocar Sala"`, `role="tablist"`/`"tab"`, `role="progressbar"`, `role="status" aria-live="polite"`); input-safe Slides keyboard navigation; `404 MOVIE_NOT_FOUND` & invalid Loki payload (`400 VALIDATION_ERROR`).
- **Group C (`specs/tier2/group-c-blind-voting-guards.spec.ts` — T2-C1..C6):** Blind Voting REST & WS payload secrecy (cross-participant inspection proving zero per-movie tallies/choices leaked before reveal); watched movie excluded (`400 MOVIE_ALREADY_WATCHED` + mid-vote auto-exclusion); voting when closed/revealed (`400 VOTING_NOT_OPEN`); invalid reveal transitions (`400 INVALID_VOTING_TRANSITION`); invalid tie-break conditions (unrevealed, no tie, non-tied candidate); unknown movie vote (`404 MOVIE_NOT_FOUND`) & guest voting admin guards (`403 FORBIDDEN_HOST_ONLY`).
- **Group D (`specs/tier2/group-d-reactions-session-ws-bounds.spec.ts` — T2-D1..D7):** Reaction rate limit (`5 / 3s` per participant + independent second participant bucket + window recovery); invalid emoji rejection (`VALIDATION_ERROR`, zero broadcast); inactive watch session (`400 WATCH_SESSION_NOT_ACTIVE` on `/ready`, `/countdown`, `/playback`, `/finish`); watch session parameter bounds (`404 MOVIE_NOT_FOUND`, invalid `countdownSeconds`, negative `positionSec`); Stored-XSS neutralization in `watch:pause_request` reason; non-host WS `spotlight:update` (`FORBIDDEN_HOST_ONLY`) & unknown spotlight movie (`404`); abrupt WS disconnect grace timer (~10s) presence update.
- **Group E (`specs/tier2/group-e-reviews-backup-tmdb-bounds.spec.ts` — T2-E1..E7):** Review star bounds (`0`, `6`, `-1`, `3.5`) & 200/201-char comment boundary; delete isolation (deleting own nonexistent review never deletes another user's review); deep recursive export & snapshot secret sanitization (zero `pin`/`hash`/`secret`/`token` keys or values); Stored-XSS neutralization in review comments & custom movie title/description; malformed backup import (`400 INVALID_BACKUP`) + atomic rollback + `403 FORBIDDEN_HOST_ONLY`; `503 TMDB_NOT_CONFIGURED` without `TMDB_API_KEY` + `401 UNAUTHORIZED`; custom movie validation bounds (`javascript:` poster URL rejected, `404 MOVIE_NOT_FOUND` on delete).

### Tier 3 — Cross-Feature Pairwise Combinations (13 Specs — Cycle 2)
`T3-01`..`T3-13` covering: concurrent multi-user blind voting + mid-vote watched toggle; tie-break draw → winner slides jump → Host Spotlight + Guest free-browse; Loki 12/5 + `lockProgress` + `"Já vi antes"` + proportional KPIs; watch-session finish (`markWatched + promptReviews`) → spoiler reviews → Podium & Feed; custom movie full lifecycle & cascade delete; export → mutate → transactional Host import + live WS sync; `F5` reload preserving Host status, active vote & `"Já vi antes"`; Host handoff (`leave` → Guest `auth`); WS disconnect grace + monotonic `version` gap resync; active filters/sort + poster CDN outage + live remote mutations; Solo/Demo offline → `localStorage` reload → live backend (`?api=`) switch; concurrent watch-party storm (ready + reactions + rename + pause ping); real server restart persistence + browser `F5` resume + export verification.

### Tier 4 — Realistic Multi-Browser Call-Night Scenarios (12 Multi-Context Playwright Journeys — Cycle 2)
`T4-01`..`T4-12` across 2–4 independent Playwright `BrowserContext`s (Host + 2–3 Guests): full Avengers: Doomsday call-night end-to-end journey; dramatic tie-break roulette → synced Spotlight + free-browse; Host lock + Loki 12/5 debate + veteran `"Já vi antes"`; mid-call `F5` reload + tab reopen + cancelable `"Trocar Sala"`; mid-marathon Host handoff + brute-force PIN `429` defense; bonus custom movie night + Podium + cascade delete; disaster recovery export & transactional restore; adversarial XSS + reaction flood + mute night; TMDB CDN outage SVG fallback + WS drop auto-resync; `320px` narrow mobile guest + past-date countdown zero-state; Solo/Demo offline → live room upgrade (`?api=`); crowded 6-participant night (`+N` presence overflow) + live filters & Activity Feed.

---

## 4. Opaque-Box Resilience & Quality Standards
1. **Dynamic Catalog IDs:** Always query `GET /api/catalog/doomsday` dynamically instead of hardcoding internal movie/episode ID slugs.
2. **Field-Name-Agnostic Blind Voting Secrecy Check:** Guest A votes for `movieX`; Guest B's REST snapshot & WS `voting:updated` MUST satisfy `status === 'open'`, `blind === true`, and `JSON.stringify(voting)` MUST NOT contain `movieX` until `POST /voting/reveal`.
3. **Resilient pt-BR Selectors:** Prioritize ARIA roles (`role="dialog"`, `role="tab"`, `role="progressbar"`, `role="status"`, `<h1>`) + case/accent-tolerant pt-BR regexes + documented semantic `data-testid`s (`movie-card-<id>`, `poster-img-<id>`, `vote-btn-<id>`, `watched-btn-<id>`, `review-btn-<id>`).
4. **Zero Cheating / Zero Skips:** ZERO `test.skip`, ZERO `test.fixme`, ZERO vacuous assertions, ZERO mock/stub target servers inside `tests/e2e/`, ZERO raw `waitForTimeout` where web-first assertions or WS event waiters apply (sole exception: observing the `3s` reaction rate-limit window recovery).
5. **Pre-M6 Validation Protocol:** Before `apps/server/dist` & `apps/web/dist` are built, verification combines `tsc --noEmit`, `playwright test --list` for all tier scripts, missing-build fast-fail check, and Challenger ephemeral probe-server executions strictly inside `/tmp/teamwork_probe.XXXXXX` (deleted before handoff) proving both positive passes AND adversarial defect detection.
