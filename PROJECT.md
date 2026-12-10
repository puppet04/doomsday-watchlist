# Project: Doomsday Watchlist (`puppet04/doomsday-watchlist`)

> **Status:** `APPROVED — Option A Full-Stack Implementation In Progress`
> - **Confirmed Decisions (2026-12-09T19:20Z):**
>   1. **Option A — 100% Free Full-Stack Architecture:** Frontend deployed automatically to **GitHub Pages** (`.github/workflows/pages.yml` -> `https://puppet04.github.io/doomsday-watchlist/`) + real **Node.js 22 / TypeScript / Fastify / WebSocket / SQLite** backend (`apps/server`) ready for 100% free deploy on **Render** (`render.yaml` + `Dockerfile`) OR running locally on call night via Cloudflare Tunnel, with **JSON Room Export & Import**, optional free cloud DB support (**Turso/libSQL** via `TURSO_DATABASE_URL` + `TURSO_AUTH_TOKEN`), and **Solo/Demo local fallback mode** when the frontend is opened without a backend configured.
>   2. **No Login / Zero Friction:** Room link (`?sala=DOOM-616`) + Nickname + Host PIN (4–6 digits, `scrypt` hashed on server, never leaked to clients) + HMAC-signed persistent browser session surviving page reload (`F5`).
>   3. **Real Official Movie Posters:** Empirically verified high-resolution official posters via **TMDB Image CDN** (`https://image.tmdb.org/t/p/w500/...`, with required TMDB attribution in footer) for all **13 curated Doomsday titles**, with **automatic fallback to the 13 bespoke inline-SVG posters** on network/load error; plus Host custom movie creation supporting custom poster URLs and optional backend TMDB search (`GET /api/tmdb/search` when `TMDB_API_KEY` is set).
>   4. **Full Interactive Watch-Party Package & Visual Identity:** React 19 + TypeScript + Vite + **Tailwind CSS v4 compiled**, preserving the prototype's Doctor Doom Obsidian (`#050706`–`#18221d`) + Emerald (`#00e676`/`#10b981`) aesthetic (`Oswald` + `Inter`, full `pt-BR`), plus Ready Check, clock-synced `3-2-1 PLAY!`, Playback Timestamp Beacon + Pause Request, Floating Emoji Reactions, server-enforced Blind Voting (`🎭 Voto Secreto`) + synced animated Tie-Break Draw, Host Spotlight synced Slides (`Seguir o Host`), Spoiler-Safe Reviews, Group Podium, Live Activity Feed, Personal `"Já vi antes"`, and Loki Full (12 eps) / Enxuto (5 key eps) tracker.

## Synthesis of Step 0 Survey
- **Prototype Source:** `/home/antigravity/maratona_vingadores_doomsday_modo_host.html` (symlink → `/home/antigravity/upload/maratona_vingadores_doomsday_modo_host.html`, 1,826 lines, 94 KB, `pt-BR`).
- **Repository State:** Clean greenfield public repo on `main` (1 commit `a74c2bd`, 4 static placeholder files: `.gitignore`, `.nojekyll`, `README.md`, `index.html`). Legacy GitHub Pages is live on `main:/`. `.agents/` is untracked and MUST NEVER be committed.
- **Verified Toolchain:** Node `v22.23.5`, `npm 12.2.2`, `gcc/g++ 13.3`, `make 4.3`, `sqlite3 3.50.6`, `docker 29.10.0`, `google-chrome`, `playwright`, `gh`.
- **Survey Reports:**
  - `.agents/teamwork/teamwork_preview_explorer_survey_1/handoff.md` (1,826-line prototype audit & 21 verified defects)
  - `.agents/teamwork/teamwork_preview_explorer_survey_2/handoff.md` (repo, GitHub Pages, toolchain & workspace layout)
  - `.agents/teamwork/teamwork_preview_explorer_survey_3/handoff.md` (product UX, REST/WS contracts & milestone blueprint)

## Architecture
- **Monorepo Layout:** npm workspaces (`packages/shared`, `apps/server`, `apps/web`).
- **Shared Package (`packages/shared`):** Pure TypeScript + Zod contracts, 13-title catalog (with verified TMDB poster URLs + SVG metadata), all 12 Loki episodes (5 flagged `isKey: true`), runtime/Loki proportional progress & pacing math, REST DTOs, WS event discriminated unions, room backup export/import schema, and canonical `pt-BR` error codes.
- **Backend Track (`apps/server`):** Node.js 22 + TypeScript + Fastify 5 + `@fastify/websocket` + `@fastify/cors` + `@fastify/static` + `zod` + `node:crypto` (`scrypt` + HMAC-SHA256) + database adapter supporting **SQLite WAL** (`better-sqlite3`, `:memory:` in tests) by default and **Turso/libSQL** (`@libsql/client`) automatically when `TURSO_DATABASE_URL` is configured. Optional TMDB search proxy when `TMDB_API_KEY` is provided. Serves `/api/*`, `/ws`, and optionally built SPA (`STATIC_DIR`, default `apps/web/dist` when present) on a single `PORT`.
- **Frontend Track (`apps/web`):** React 19 + TypeScript + Vite + Tailwind CSS v4 (`@tailwindcss/vite`). Connects to same-origin API/WS by default, or remote backend via `VITE_API_URL`/`VITE_WS_URL` (or `?api=` query param / UI backend setting) for GitHub Pages split-deploy, and degrades gracefully into an explicit, functional **Modo Solo / Demo (Local)** when no backend server is configured/reachable.
- **All 21 Prototype Defects Resolved:**
  1. Zero `innerHTML` stored-XSS sinks (React auto-escaping + server Zod validation).
  2. Server-side `scrypt` Host PIN hashing + rate limiting (`5/min`) + backend-enforced Host & `lockProgress` guards (`hostPin` never transmitted).
  3. Strict room lifecycle: `409 ROOM_ALREADY_EXISTS` on duplicate create; `404 ROOM_NOT_FOUND` on unknown join; non-empty room code validation.
  4. Real-time multi-user sync via Fastify REST + WebSockets (no broken empty Firebase config).
  5. Atomic transactional SQLite mutations eliminating Firestore deep-merge delete failures and whole-map lost-update races.
  6. Persistent HMAC-signed session token stored per room in `localStorage`, preserving participant identity & Host status across reloads (`F5`).
  7. Live WebSocket presence with ~10s disconnect grace timer, Host crown (`♛`), colored avatars, and `+N` overflow badge.
  8. Loki 12-episode full checklist (highlighting the 5 key episodes) integrated proportionally into watched minutes & progress percentage.
  9. Voting guards: auto-exclude watched movies from open tallies, clean valid-transition button states, clean reset-confirm timer cleanup, server-enforced Blind Voting.
  10. Accessible UI (`role="dialog"`, `aria-modal`, focus trap, `ESC`/backdrop close, cancelable `"Trocar Sala"`, input-safe Slides `keydown`, ARIA tabs/progressbar/live-regions, `navigator.clipboard.writeText()`, `Enter` form submit, post-release countdown zero-state, `320px`-safe countdown tiles, numeric 4–6 digit PIN validation, clamped 1–5 stars, safe JSON parsing).

## Code Layout
```text
doomsday-watchlist/
├── package.json                  # npm workspaces: ["packages/*", "apps/*"] + unified scripts
├── tsconfig.base.json            # Shared strict TypeScript config (ESM, NodeNext/Bundler)
├── .gitignore                    # Includes node_modules/, dist/, data/, *.sqlite*, coverage/, playwright-report/, .agents/
├── .env.example                  # PORT, DATABASE_PATH, TURSO_DATABASE_URL, TURSO_AUTH_TOKEN, CORS_ORIGIN, TOKEN_SECRET, STATIC_DIR, TMDB_API_KEY
├── Dockerfile                    # Multi-stage Node 22 slim image (builds shared + web + server; serves SPA + API + WS)
├── render.yaml                   # 1-click free Render Blueprint for apps/server
├── .github/
│   └── workflows/
│       └── pages.yml             # Automatic GitHub Pages deploy for apps/web (Vite base=/doomsday-watchlist/)
├── scripts/
│   └── tunnel.mjs                # Helper for local call-night launch + Cloudflare Tunnel (cloudflared) instructions
├── README.md                     # Complete pt-BR setup, local run, free Render + GitHub Pages deploy & Turso/TMDB guide
├── PROJECT.md                    # Living project index & interface contracts
├── packages/
│   └── shared/                   # M1 — Exclusive ownership: packages/shared/**
│       ├── package.json
│       ├── tsconfig.json
│       └── src/
│           ├── index.ts
│           ├── catalog.ts        # 13 Doomsday titles w/ verified TMDB posterUrl + SVG palette/icon; 12 Loki eps (5 isKey); DEFAULT_TARGET_DATE
│           ├── runtime.ts        # formatDuration, computeMarathonStats (w/ proportional Loki eps), computeVoteStats, computePacing, sanitizeRoomCode
│           ├── schemas.ts        # Zod schemas: Room, Movie, CustomMovieInput, Voting, WatchSession, Review, Podium, RoomBackupExport/Import
│           ├── api-contracts.ts  # Typed REST DTOs & canonical ErrorCode enum + pt-BR messages
│           └── ws-events.ts      # Typed Client→Server & Server→Client WS discriminated unions
│       └── tests/                # Vitest unit tests for catalog, poster URLs, runtime/Loki math, schemas
├── apps/
│   ├── server/                   # M2 & M3 — Exclusive ownership: apps/server/**
│   │   ├── package.json
│   │   ├── tsconfig.json
│   │   ├── src/
│   │   │   ├── config.ts         # Typed env loader
│   │   │   ├── app.ts            # buildServer(opts) factory (supports :memory: DB)
│   │   │   ├── index.ts          # Startup, optional SPA static hosting, graceful shutdown
│   │   │   ├── db/
│   │   │   │   ├── adapter.ts    # Unified async DbAdapter interface (SQLite WAL better-sqlite3 + optional Turso @libsql/client)
│   │   │   │   ├── schema.sql    # Versioned DDL (rooms, participants, room_movies, watched_items, loki_episodes, seen_before, votes, reviews, watch_sessions, activity_events)
│   │   │   │   └── repository.ts # Transactional room/movie/progress/vote/watchSession/review/podium/backup queries
│   │   │   ├── services/         # authService (scrypt + HMAC + rate limit), roomService, progressService, votingService, watchPartyService, reviewService, podiumService, tmdbService
│   │   │   ├── routes/           # health, catalog, tmdb, rooms, progress, voting, watchSession, reviews, podium
│   │   │   └── realtime/         # wsHub (first-frame auth, presence + grace timer, clock sync, reaction rate limiter, versioned broadcasts)
│   │   └── tests/                # Vitest API, auth, concurrency, backup import/export, WS & watch-party tests
│   └── web/                      # M4 & M5 — Exclusive ownership: apps/web/**
│       ├── package.json
│       ├── tsconfig.json
│       ├── vite.config.ts        # Dev proxy /api & /ws -> localhost:3000; respects VITE_BASE_PATH; Tailwind v4 plugin
│       ├── index.html            # pt-BR entry, Oswald + Inter fonts, SEO metadata
│       ├── src/
│       │   ├── main.tsx
│       │   ├── App.tsx
│       │   ├── styles/index.css  # Tailwind v4 + Obsidian/Doom tokens, glassmorphism, animations, 320px-safe responsive rules
│       │   ├── api/              # config.ts (VITE_API_URL / ?api= / solo detection), httpClient.ts, wsClient.ts (reconnect + clock offset), soloStore.ts (graceful offline/demo engine)
│       │   ├── store/            # useRoomStore.ts (snapshot + version gap resync + persistent per-room session)
│       │   ├── components/ui/    # Accessible Modal (focus trap, ESC), Toast (aria-live), AvatarBadge, ConnectionPill
│       │   └── features/
│       │       ├── lobby/        # LobbyModal (Create/Join, cancelable Trocar Sala, ?sala= deep link, Solo/Demo option, Backend URL config)
│       │       ├── header/       # TopRoomBar, live Presence strip (+N, Host crown), Invite Copy, HostAuthModal
│       │       ├── host/         # HostPanel (voting, blind mode, lock, spotlight, target date, custom movie modal, JSON export/import)
│       │       ├── voting/       # VotingBanner (closed/open/blind/revealed), Top-3, synced animated Tie-Break Draw + confetti
│       │       ├── watch-party/  # Now Watching bar, Ready Check, synced 3-2-1 PLAY overlay + Web Audio chime, playback beacon, Pause Request, Floating Reactions
│       │       ├── marathon/     # Hero + configurable Countdown, KPIs + pacing calc, Loki 12/5 tracker, Filters/Search/Sort, MovieGrid, PosterCard (real TMDB img + SVG fallback), Synced Slides
│       │       └── reviews/      # Spoiler-Safe ReviewModal (upsert/delete + char counter), Group Podium modal, Activity Feed drawer
│       └── tests/                # Vitest component, solo fallback, XSS-safety & UI helper tests
└── tests/
    └── e2e/                      # E2E Testing Track — Exclusive ownership: tests/e2e/**, TEST_INFRA.md, TEST_READY.md
        ├── package.json          # Isolated E2E runner dependencies (Playwright + ws) so zero root package.json contention
        ├── playwright.config.ts
        └── specs/                # Tiers 1–4 opaque-box API + WS + multi-context Playwright tests
```

## Feature Inventory
Every feature is assigned to one or more milestones (ZERO unassigned features).

| # | Feature ID | Feature | Description | Milestone | Source |
|---|------------|---------|-------------|-----------|--------|
| 1 | `F-CORE-01` | Curated 13-Title Doomsday Catalog & Runtime Engine | Exact 13 titles (`#01`–`#13`), 4 universes (`Terra-616`, `Terra-10005`, `Terra-828`, `Multiverso / AVT`), `36h 40min` (Loki Full 12 eps / 580m) & `31h 00min` (Loki Enxuto 5 key eps / 240m), deterministic duration, proportional Loki episode progress & marathon pacing calculator | M1, M2, M4 | Survey 1, 2, 3 |
| 2 | `F-CORE-02` | Room Lobby, Deep Links & Persistent No-Login Identity | Create Room (`409` on duplicate) / Join Room (`404` on unknown, non-empty validation), random `DOOM-XXX`, `?sala=`/`?room=`/`#CODE` invite link via `navigator.clipboard.writeText()`, cancelable `"Trocar Sala"`, HMAC signed session token surviving `F5` (zero accounts/login) | M1, M2, M4 | Survey 1–3, Follow-up |
| 3 | `F-CORE-03` | Server-Enforced Host Mode & Hashed PIN Auth | Numeric 4–6 digit Host PIN hashed with `scrypt` (never sent to clients), rate-limited auth (`5/min`), Host leave/re-enter, server-enforced Host authorization on every protected route | M1, M2, M5 | Survey 1, 2, 3 |
| 4 | `F-CORE-04` | Atomic Live Voting Lifecycle & Tie-Breaker | 3-state machine (`closed`/`open`/`revealed`), 1 atomic toggleable vote/user, auto-exclude watched movies from open tallies, valid-transition button states, server-fair random tie-break draw or manual Host pick, 2-step reset confirm (clean timer), Winner → Slides jump | M1, M3, M5 | Survey 1, 2, 3 |
| 5 | `F-CORE-05` | Shared Progress Dashboard, Lock & Loki 12/5 Tracker | 4 KPI cards + ARIA progress bar + pacing badge, server-enforced `lockProgress`, atomic watched attribution (`por <nickname>`), Loki Full (all 12 eps with 5 key highlighted) vs Enxuto (5 key eps) synced toggle + episode checklist affecting partial progress | M1, M2, M4 | Survey 1, 2, 3 |
| 6 | `F-CORE-06` | Filters, Search/Sort, Grid & Presentation Slides | Universe & status filters, text search & sort (order/runtime/rating), responsive 1–4 col Grid + Presentation Slides (input-safe `←`/`→`/`ESC` nav + ARIA slide dots) | M4 | Survey 1, 3 |
| 7 | `F-CORE-07` | Group Star Ratings & Spoiler-Safe Reviews | Per-movie 1–5 clamped star rating + 200-char optional comment with live char counter, `hasSpoilers` blur toggle, `updatedAt` display, upsert & delete own review, live average rating on cards/slides, zero XSS | M1, M2, M5 | Survey 1, 3 |
| 8 | `F-CORE-08` | Real Verified TMDB Posters (w/ SVG Fallback) & Countdown | Verified official high-res TMDB CDN poster URLs (`image.tmdb.org/t/p/w500/...`) for all 13 titles + required TMDB footer attribution + automatic fallback to the 13 bespoke inline-SVG posters on error/offline; room-configurable Brasília countdown (default `2026-12-18T00:00:00-03:00`, celebratory zero-state, `320px`-safe) | M1, M4 | Survey 1–3, Follow-up |
| 9 | `F-PARTY-01` | Real-Time Presence & Ready Check | Live WebSocket online/offline roster with ~10s disconnect grace, colored avatar pills, Host crown (`♛`), `+N` overflow badge, and 1-tap `🍿 Tô pronto!` Ready Check | M1, M3, M5 | Survey 1, 3 |
| 10 | `F-PARTY-02` | "Assistindo Agora", Synced `3-2-1 PLAY` & Playback Beacon | Host starts movie watch session, triggers clock-offset-compensated `3… 2… 1… PLAY!` overlay (+ optional Web Audio chime), live shared playback clock (`play`/`pause`/`seek`), polite guest `"Pedir Pausa ⏸"` ping, one-click `"Finalizar → Marcar Assistido & Avaliar"` | M1, M3, M5 | Survey 1, 3 |
| 11 | `F-PARTY-03` | Live Floating Emoji Reactions | Non-intrusive live bursts (`🔥 🤯 😂 😭 👏 🍿 💚`) broadcast over WS with server-side rate limiting (`5 / 3s`), `prefers-reduced-motion` support, and local mute toggle | M1, M3, M5 | Survey 1, 3 |
| 12 | `F-PARTY-04` | Host Spotlight (Synchronized Slides) | Host enables `"📡 Apresentar para a Sala"` in Slides view so following guests glide slide-to-slide in real time without Discord screen-sharing (with guest toggle to browse freely) | M1, M3, M5 | Survey 1, 2, 3 |
| 13 | `F-PARTY-05` | Blind Voting (`🎭 Voto Secreto`) & Synced Tie-Break Roulette | Server-enforced blind voting (omits per-movie tallies until Reveal — no DevTools peeking) + animated 2.5s synced tie-breaker draw & subtle confetti celebration on reveal/100% completion | M1, M3, M5 | Survey 1, 3 |
| 14 | `F-PARTY-06` | Group Podium & Live Activity Feed | **Pódio da Maratona** modal (top-rated movies, favorite universe, most active critic, most divisive film) + collapsible live **Feed da Sala** (last 50 room events) | M1, M2, M5 | Survey 1, 3 |
| 15 | `F-PARTY-07` | Personal "Já vi antes" Indicator | Lightweight per-user flag distinguishing *"já vi antes"* from *"assistimos juntos na maratona"* so the group knows who is watching blind | M1, M2, M5 | Survey 3 |
| 16 | `F-PARTY-08` | Host Custom Titles (w/ Poster URL or Optional TMDB Search) & JSON Export/Import | Host can add/remove custom extra titles (with custom poster URL or optional `GET /api/tmdb/search` via `TMDB_API_KEY`); members export sanitized room JSON; Host can import a JSON backup to restore progress/reviews/movies cleanly | M1, M2, M5 | Survey 3, Follow-up |
| 17 | `F-PRO-01` | Shared Typed Contracts & Runtime Validation | `packages/shared` strict TypeScript + Zod DTOs, WS envelopes, canonical `ErrorCode` enum with `pt-BR` messages | M1 | Survey 2, 3 |
| 18 | `F-PRO-02` | First-Class Zero-Reset Persistence (Turso/libSQL + Local SQLite), Security & Resilience | First-class persistent storage: local SQLite WAL file when self-hosted on PC, automatic **Turso / libSQL** cloud DB (`TURSO_DATABASE_URL` + `TURSO_AUTH_TOKEN`, 100% free & zero data loss across Render sleeps/restarts), health & Host-panel discreet `ephemeralWarning` if running on Render without cloud DB (`RENDER=true` & no `TURSO_DATABASE_URL`), versioned SQL migrations, transactional writes, `scrypt`/HMAC auth, strict CORS, rate limiting, WS reconnect w/ exponential backoff + monotonic `version` gap resync | M1, M2, M3, M5, M6 | Survey 1–3, Follow-ups |
| 19 | `F-PRO-03` | Accessibility, Responsive & Zero-Friction Free Deploy Config | Full ARIA semantics & focus traps, `320px`-safe layouts, single-command dev/build/start, `.github/workflows/pages.yml` (GitHub Pages auto-deploy), `render.yaml` (free Render Blueprint w/ `TURSO_DATABASE_URL` & `TURSO_AUTH_TOKEN` `sync: false`), `Dockerfile`, local Cloudflare Tunnel helper script, and step-by-step `pt-BR` `README.md` (including 1–2 min 100% free Turso cloud DB setup) | M4, M5, M6 | Survey 1–3, Follow-ups |
| 20 | `F-PRO-04` | Solo/Demo Local Fallback & Configurable Backend URL | When frontend runs statically on GitHub Pages with no backend configured/reachable, offers an explicit, working local/solo mode (`localStorage`) + easy UI/query-param (`?api=`) option to connect to a live backend URL | M4, M5, M6 | Follow-up |

## Milestones

| # | Name | Scope & Exclusive File Ownership | Dependencies | Status |
|---|------|----------------------------------|-------------|--------|
| M1 | Shared Contracts, Verified TMDB Posters & Workspace Scaffold | Root `package.json`, `tsconfig.base.json`, `.gitignore`, `.env.example`, skeleton `apps/server/package.json` & `apps/web/package.json` + single `npm install`, AND full `packages/shared/**` (13 titles w/ live-verified TMDB poster URLs, 12 Loki eps, runtime/pacing math, Zod REST/WS/backup schemas incl. `HealthResponse` persistence flags) + unit tests | none | IN_PROGRESS (`924673a1b8e5199c415454ec4159160b`) |
| M2 | Backend Core (First-Class SQLite/Turso Persistence, Auth, REST & Backup Import/Export) | `apps/server/**`: First-class unified `DbAdapter` (local SQLite WAL + automatic Turso/libSQL via `@libsql/client` when `TURSO_DATABASE_URL` is set, tested against both local SQLite and real `@libsql/client` file/remote URI semantics), schema/migrations, `ephemeralWarning` detection (`RENDER=true` without Turso), `scrypt`/HMAC auth + rate limiting, room create/join/exists/me, progress/lock/Loki, custom movies + optional TMDB search proxy, `"já vi antes"`, spoiler-safe reviews, podium, JSON export & Host import + Vitest integration tests | M1 | PLANNED |
| M3 | Backend Realtime (WS Hub, Atomic/Blind Voting, Watch Party & Spotlight) | `apps/server/**`: WS hub (first-frame auth, live presence + 10s grace timer, clock-offset `time:ping/pong`, throttled reactions, versioned broadcasts), atomic/blind voting + tie-break draw, Watch Session (`3-2-1 PLAY`, Ready Check, playback beacon, pause ping), Host Spotlight + multi-socket concurrency tests | M2 | PLANNED |
| M4 | Frontend Core (Design System, Real Posters, Lobby, Marathon & Solo Fallback) | `apps/web/**`: React 19 + Vite + Tailwind CSS v4 Doctor Doom UI, real TMDB posters + 13 bespoke SVG fallback posters + TMDB attribution, accessible UI primitives, REST client + Solo/Demo local fallback (`?api=`/`VITE_API_URL`), Lobby (`?sala=`, cancelable switch), Hero + configurable Countdown, Progress/Pacing + Loki 12/5 tracker, Filters/Search/Sort, Grid & Slides + Vitest component tests | M1 | PLANNED |
| M5 | Frontend Interactive Watch Party & Realtime Integration | `apps/web/**`: Reconnecting WS client + clock offset + version resync, live Presence + Ready Check, Host Panel (incl. discreet `ephemeralWarning` notice if backend lacks persistent cloud DB on Render), Live/Blind Voting + synced animated tie-break + confetti, Watch Session (`3-2-1 PLAY` + Web Audio chime + playback beacon + pause ping), Floating Reactions, Synced Host Spotlight, Spoiler-Safe Reviews, Group Podium, Activity Feed, `"Já vi antes"`, Custom Titles (w/ poster URL / TMDB search) & JSON Export/Import | M3, M4 | PLANNED |
| M6 | Packaging, Free Deploy Automation & Documentation | Static SPA serving verification in `apps/server`, `.github/workflows/pages.yml` (GitHub Pages auto-deploy), `render.yaml` (free Render Blueprint w/ `TURSO_DATABASE_URL` & `TURSO_AUTH_TOKEN` `sync: false`), `Dockerfile`, `scripts/tunnel.mjs` (local Cloudflare Tunnel helper), root `index.html` cleanup/notice, comprehensive `pt-BR` `README.md` with 1–2 min 100%-free Turso setup guide | M5 | PLANNED |
| E2E | E2E Testing Track (Parallel, Opaque-Box) | `TEST_INFRA.md`, `TEST_READY.md`, `tests/e2e/**`: Isolated opaque-box test suite (Tiers 1–4 across all 20 features via REST API + raw WS + multi-context Playwright Host & Guests) | none (tracks `PROJECT.md` contracts) | IN_PROGRESS (`3490b98facf36a035c714291b398b68c`) |
| FINAL | Final Milestone (Tiers 1–4 E2E Pass + Tier 5 Adversarial Hardening) | Phase 1: Sequential Tier 1 → Tier 2 → Tier 3 → Tier 4 E2E pass (100% green); Phase 2: White-box Tier-5 adversarial coverage hardening (Challenger → Worker → Reviewer until 0 gaps) | M6, E2E (`TEST_READY.md`) | PLANNED |

## Interface Contracts

### Runtime & Startup Contract (Used by M6 & E2E Track)
- **Root commands:**
  - `npm run build` — builds `packages/shared`, `apps/server`, and `apps/web` (`apps/web/dist`).
  - `npm test` — runs Vitest unit/integration suites across `packages/shared`, `apps/server`, and `apps/web`.
  - `npm run typecheck` — runs TypeScript strict checking across all workspaces.
  - `npm start` — launches production server (`node apps/server/dist/index.js`).
- **Environment variables (`apps/server`):**
  - `PORT` (default `3000`)
  - `HOST` (default `0.0.0.0`)
  - `DATABASE_PATH` (default `./data/doomsday.sqlite`; supports `:memory:` for ephemeral/test runs)
  - `TURSO_DATABASE_URL` & `TURSO_AUTH_TOKEN` (first-class zero-reset cloud DB; automatically switches `DbAdapter` to `@libsql/client` so Render sleep/restart NEVER wipes room data)
  - `TOKEN_SECRET` (HMAC signing key; defaults to stable dev secret with warning if unset in dev, auto-generated on Render via `render.yaml`)
  - `CORS_ORIGIN` (comma-separated allowed origins, e.g. `https://puppet04.github.io,http://localhost:5173`; `*` allowed when explicitly set)
  - `STATIC_DIR` (optional path to `apps/web/dist`; auto-detected at `../../apps/web/dist` when present)
  - `TMDB_API_KEY` (optional; enables `GET /api/tmdb/search`)
- **Frontend build/runtime config (`apps/web`):**
  - `VITE_BASE_PATH` (default `/`; set to `/doomsday-watchlist/` in `.github/workflows/pages.yml`)
  - `VITE_API_URL` (optional remote backend origin, e.g. `https://doomsday-watchlist-api.onrender.com`; falls back to same-origin when hosted by `apps/server` or dev proxy; overridable at runtime via `?api=<url>` or Lobby backend config)
  - `VITE_WS_URL` (optional; derived automatically from `VITE_API_URL` by replacing `http(s)` → `ws(s)` + `/ws`)

### Auth, Error Envelope & REST Surface (`/api/*`)
- **Session Token:** HMAC-SHA256 signed `{ participantId, roomCode, iat }` returned on `POST /api/rooms` and `POST /api/rooms/:code/join`.
  - REST header: `Authorization: Bearer <token>`
  - WS first frame: `{ "type": "room:subscribe", "payload": { "roomCode": "DOOM-616", "token": "<token>" } }` (socket closed with code `4001` if unauthenticated after 5s; token never in query string).
- **Uniform Error Envelope:**
  `{ "error": { "code": ErrorCode, "message": "<pt-BR message>", "details"?: unknown } }`
  Canonical `ErrorCode` values: `INVALID_PIN`, `ROOM_ALREADY_EXISTS`, `ROOM_NOT_FOUND`, `UNAUTHORIZED`, `FORBIDDEN_HOST_ONLY`, `PROGRESS_LOCKED`, `VOTING_NOT_OPEN`, `INVALID_VOTING_TRANSITION`, `MOVIE_ALREADY_WATCHED`, `MOVIE_NOT_FOUND`, `WATCH_SESSION_NOT_ACTIVE`, `INVALID_BACKUP`, `TMDB_NOT_CONFIGURED`, `RATE_LIMITED`, `VALIDATION_ERROR`.
- **REST Endpoints:**
  - `GET /api/health` → `200 { status: "ok", serverTime, dbMode: "sqlite" | "turso", persistent: boolean, ephemeralWarning: boolean, tmdbEnabled: boolean }` (`ephemeralWarning` is `true` when `RENDER=true` and `dbMode !== "turso"`, or when `DATABASE_PATH === ":memory:"` outside tests if desired — strictly `true` whenever `process.env.RENDER === "true"` and `!process.env.TURSO_DATABASE_URL`, `false` when using Turso or local disk SQLite outside Render!)
  - `GET /api/catalog/doomsday` → `200 { movies, lokiEpisodes, defaultTargetDate }`
  - `GET /api/tmdb/search?q=<query>` (Member) → `200 { results: Array<{ tmdbId, title, year, posterUrl, overview, mediaType }> }` (or `503 TMDB_NOT_CONFIGURED` if no `TMDB_API_KEY`)
  - `POST /api/rooms` (Public) `{ code?, nickname, avatarColor?, hostPin, targetDate? }` → `201 { room, participant, token }` (`409 ROOM_ALREADY_EXISTS` on duplicate; `hostPin` must be 4–6 numeric digits)
  - `GET /api/rooms/:code/exists` (Public) → `200 { exists, title?, onlineCount? }`
  - `POST /api/rooms/:code/join` (Public) `{ nickname, avatarColor?, resumeToken? }` → `200 { room, participant, token }` (`404 ROOM_NOT_FOUND` if missing)
  - `GET /api/rooms/:code` (Member) → `200 { room: RoomSnapshot, serverTime }`
  - `PATCH /api/rooms/:code/me` (Member) `{ nickname?, avatarColor? }` → `200 { participant }`
  - `GET /api/rooms/:code/export` (Member) → `200 RoomBackupPayload` (sanitized JSON backup — NEVER includes `hostPinHash` or tokens)
  - `POST /api/rooms/:code/import` (Host) `{ backup: RoomBackupPayload }` → `200 { room: RoomSnapshot, version }` (restores movies, settings, watched, lokiEpisodes, reviews safely inside a transaction)
  - `POST /api/rooms/:code/host/auth` (Member) `{ pin }` → `200 { isHost: true }` (`401 INVALID_PIN`, `429 RATE_LIMITED` after 5 failed attempts/min)
  - `POST /api/rooms/:code/host/leave` (Host) → `200 { isHost: false }`
  - `PATCH /api/rooms/:code/settings` (Host) `{ lockProgress?, blindVoting?, targetDate?, title? }` → `200 { settings, version }`
  - `POST /api/rooms/:code/movies` (Host) `{ title, shortTitle?, year, minutes, universe, description?, posterUrl?, icon? }` → `201 { movie, version }`
  - `DELETE /api/rooms/:code/movies/:id` (Host) → `200 { removedMovieId, version }` (custom titles only, or clean removal with cascade)
  - `PUT /api/rooms/:code/movies/:id/watched` (Member; Host-only if `lockProgress`) `{ watched: boolean }` → `200 { watched, version }` (`403 PROGRESS_LOCKED`)
  - `PUT /api/rooms/:code/movies/:id/seen-before` (Member) `{ seen: boolean }` → `200 { seenBefore, version }`
  - `PATCH /api/rooms/:code/loki` (Member; Host-only if `lockProgress`) `{ mode?: "full" | "short", episodeToggle?: { id: string, watched: boolean } }` → `200 { lokiMode, lokiEpisodes, version }` (`403 PROGRESS_LOCKED`)
  - `POST /api/rooms/:code/voting/open` (Host) `{ blind?: boolean, resetExistingVotes?: boolean }` → `200 { voting, version }`
  - `POST /api/rooms/:code/voting/reveal` (Host) → `200 { voting, version }` (`400 INVALID_VOTING_TRANSITION` if not `open`)
  - `POST /api/rooms/:code/voting/tiebreak` (Host) `{ mode: "random" } | { mode: "manual", movieId: string }` → `200 { voting, winnerMovieId, candidates, version }`
  - `POST /api/rooms/:code/voting/reset` (Host) → `200 { voting, version }`
  - `PUT /api/rooms/:code/voting/vote` (Member) `{ movieId: string }` → `200 { voting, version }` (`400 VOTING_NOT_OPEN` / `400 MOVIE_ALREADY_WATCHED`)
  - `DELETE /api/rooms/:code/voting/vote` (Member) → `200 { voting, version }`
  - `POST /api/rooms/:code/watch-session/start` (Host) `{ movieId: string }` → `200 { watchSession, version }`
  - `PUT /api/rooms/:code/watch-session/ready` (Member) `{ ready: boolean }` → `200 { watchSession, version }`
  - `POST /api/rooms/:code/watch-session/countdown` (Host) `{ countdownSeconds?: 3 | 5 }` → `200 { watchSession, serverTime, version }`
  - `POST /api/rooms/:code/watch-session/playback` (Host) `{ action: "play" | "pause" | "seek", positionSec?: number, reason?: string }` → `200 { watchSession, serverTime, version }`
  - `POST /api/rooms/:code/watch-session/finish` (Host) `{ markWatched?: boolean, promptReviews?: boolean }` → `200 { watchSession: null, version }`
  - `PATCH /api/rooms/:code/spotlight` (Host) `{ active: boolean, movieId?: string }` → `200 { spotlight, version }`
  - `PUT /api/rooms/:code/movies/:id/review` (Member) `{ stars: 1..5, comment?: string, hasSpoilers?: boolean }` → `200 { reviews, averageRating, version }`
  - `DELETE /api/rooms/:code/movies/:id/review` (Member) → `200 { reviews, averageRating, version }`
  - `GET /api/rooms/:code/podium` (Member) → `200 { rankedMovies, universeAverages, awards }`

### WebSocket Protocol (`/ws`)
- **Client → Server:**
  - `room:subscribe` `{ roomCode, token }`
  - `time:ping` `{ clientSentAt }`
  - `presence:heartbeat` `{}`
  - `reaction:send` `{ emoji: "🔥" | "🤯" | "😂" | "😭" | "👏" | "🍿" | "💚" }` (server rate-limited `5 / 3s` per participant)
  - `watch:pause_request` `{ reason?: string }`
  - `spotlight:update` `{ active: boolean, movieId?: string }` (Host-only)
- **Server → Client:**
  - `room:snapshot` `{ room, serverTime }`
  - `time:pong` `{ clientSentAt, serverTime }`
  - `presence:updated` `{ participants }`
  - `settings:updated` `{ settings, version }`
  - `movies:updated` `{ movies, version }`
  - `progress:updated` `{ watched, lokiMode, lokiEpisodes, seenBefore, version }`
  - `voting:updated` `{ voting, version }` *(blind invariant: omits per-movie tallies when `status === 'open' && blind === true`)*
  - `voting:tiebreak_draw` `{ candidates, winnerMovieId, voting, version }`
  - `watch_session:updated` `{ watchSession, serverTime, version }`
  - `watch_session:pause_requested` `{ byParticipantId, byName, reason?, at }`
  - `spotlight:updated` `{ spotlight, version }`
  - `review:updated` `{ movieId, reviews, version }`
  - `review:prompt` `{ movieId, movieTitle }`
  - `reaction:burst` `{ id, emoji, byParticipantId, byName, at }`
  - `activity:appended` `{ event }`
  - `error` `{ code, message }`

### UI Accessibility & Opaque-Box Testing Contract (`apps/web`)
- Primary language: `pt-BR`.
- Accessible landmarks & semantics:
  - Single `<h1>` on page; modals use `role="dialog" aria-modal="true"`; lobby tabs use `role="tablist"` / `role="tab"` (`"Criar Sala"`, `"Entrar na Sala"`); progress bar uses `role="progressbar"` with `aria-valuenow/min/max`; toast uses `role="status" aria-live="polite"`.
  - Movie posters render `<img src="<verified-tmdb-url>" alt="<title>" />` with an `onError` handler cleanly switching to the matching bespoke SVG fallback (never broken image icons), and footer includes TMDB attribution.
  - Stable, semantic `data-testid` attributes may complement ARIA roles for unambiguous testing where multiple cards share button labels (e.g., `movie-card-<id>`, `poster-img-<id>`, `vote-btn-<id>`, `watched-btn-<id>`, `review-btn-<id>`).
