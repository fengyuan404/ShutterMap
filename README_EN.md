English | [简体中文](README.md)

# ShutterMap · Photography Spot Mapping

[![License: MIT](https://img.shields.io/badge/License-MIT-f5b32b?style=flat-square)](LICENSE)
[![CI](https://github.com/fengyuan404/ShutterMap/workflows/CI/badge.svg)](https://github.com/fengyuan404/ShutterMap/actions/workflows/ci.yml)
![TypeScript strict](https://img.shields.io/badge/TypeScript-strict-3178C6?style=flat-square&logo=typescript&logoColor=white)
![React 18](https://img.shields.io/badge/React-18-61DAFB?style=flat-square&logo=react&logoColor=black)
![PWA Workbox](https://img.shields.io/badge/PWA-Workbox-5A0FC8?style=flat-square)
![Tests 242 passing](https://img.shields.io/badge/tests-242%20passing-2E7D32?style=flat-square)
![Multi-user](https://img.shields.io/badge/multi--user-account%20isolation-0C0A09?style=flat-square)

> Every camera spot you've scouted, pinned on a map: location, facing, focal length, sample shots and notes — searchable anytime by facing / focal length / tags / keywords.

**Multi-user photography spot management** — full-stack TypeScript, single repo, single process (React 18 + Vite + Tailwind CSS v4 ｜ Hono + better-sqlite3 + sharp + exifr), with account registration and per-user data isolation, accessible from desktop and mobile browsers (PWA).

> **Live site**: [shuttermap.formyshot.icu](https://shuttermap.formyshot.icu) — production multi-user release (v0.4.3): open registration and per-user isolation; mandatory email verification, self-service password reset and email change; create groups, join by invite code, share your own spots to a group (members read-only with their own independent shooting status); sign in to manage your library and export/import local backups from the Account panel.

![ShutterMap overview: spot clustering and area markers on the Tianditu basemap](docs/images/overview.webp)

## Why I built it

Once you've accumulated a large number of photography spots — or you're scouting speculative ones — picking where to shoot gets hard when you plan a session. This project pins every spot onto a map so the whole picture is visible at a glance: attach the focal length, facing and notes you'll need on site, and planning a shoot before heading out becomes easy. It also supports speculative spots and multiple facings per spot.

## Features

**Accounts & data isolation**

- Open registration with email + password + username (password hashed with `scrypt`, `HttpOnly` session cookie, Origin checks and rate limits); every user's spots / photos / exports are isolated
- **Email verification & self-service account (Phase 3B)**: generic SMTP via nodemailer; at sign-up you request a 6-digit code with the inline "Get code" button next to the email field and enter it to finish verification and sign in (verification is mandatory; code valid 10 minutes, max 5 attempts, resend after 60s); self-service password reset and signed-in email change via a confirmation link to the new address; mail links open SPA deep links, tokens are stored only as SHA-256 and are single-use; admin CLIs `pnpm user:reset-password <email>` / `pnpm user:verify-email <email>` remain as fallbacks
- Protected media: images are served through an ownership-checked `/api/media/*` endpoint; the public `/media/*` path is no longer exposed
- **Groups & sharing (v0.3.0)**: three roles (owner / admin / member), invite-code joining; **every group member can share their own spots to the group**; spots always stay owned and editable by their publisher, while members see a read-only view (compressed web/thumb only, no originals) and keep **independent per-user shooting status**; the filter panel includes a source filter (All / Mine / Shared)
- Admin CLI: `pnpm legacy:claim <email>` assigns unclaimed legacy spots to an account

**Map & basemaps**

- Basemaps: Tianditu vector (default) / Esri satellite; inside the satellite tier you can switch imagery sources (Esri / Tianditu imagery). The OSM "standard" basemap is controlled by `SHUTTERMAP_STANDARD_BASEMAP_ENABLED` (shown by default in local development, hidden in production — only Tianditu/satellite remain)
- Place-name search: Tianditu in-view search first (two-stage expansion 0.2°→1.0°), with a server-side Photon / Nominatim view-biased proxy as fallback; candidates carry their administrative region to disambiguate same-name places, and a pulsing pin marks the chosen drop point
- Low-zoom grid clustering (self-built, zero dependencies): nearby spots merge into numbered discs; click to fly in and watch them spread apart

**Spots & sample shots**

- Multiple facings per spot, focal length ranges, multiple tags, notes;
- Sample shot upload: sharp three-tier compression (original / web / thumb), EXIF capture-parameter reading, and "prefill focal length from a sample shot"
- Three marker types: spots (gold) / **areas** (teal, large natural-landscape destinations) / **explore spots** (purple, unconfirmed candidates; confirming one auto-adds a tag)
- Three shooting statuses (Unvisited / Visited / Shot) + soft-delete recycle bin (batch restore / permanent delete)

![Filter panel: type / shooting status / facing / focal range / tag combined filtering](docs/images/filters.webp)

**Search & filtering**

- Eight-direction multi-select, focal range, AND-combined tags, keywords, multi-select status & type
- Two-way sync between filters and map / list, hit counts and condition badges

**Shoot planning**

- Sun position: sunrise/sunset compass bearing lines, golden hour / blue hour windows, sorting spots by "best light"
- FOV framing cones: full-frame horizontal angle of view computed from the focal length, drawn as a fan along the facing; cone length is a per-spot property
- Reference lines: draw multiple lines back to back, freely draggable endpoints, "bearing · length" badges and ray extensions — handy for three-point alignment

![Spot detail: satellite basemap + FOV framing cone + sun light panel](docs/images/spot-detail.webp)

![Reference line tool: bearing and length badge, endpoint dragging, ray extensions](docs/images/refline.webp)

**Trips & data safety**

- Amap "Map Marks" bulk export: fills the official Excel template (self-built zip reader/writer), converting WGS-84 → GCJ-02 at the output boundary; upload to Amap and view & navigate offline from your phone
- Local backup: one-click ZIP download/import from the Account panel (`manifest.json` + `spots.json` + `spots.geojson` + original uploaded bytes untouched — no recompression, EXIF/GPS preserved — + web images); export is streamed with low memory, import streams to a temp file and reads entries on demand (no overall ZIP size limit, temp file deleted afterwards), never stored on the server
- Recycle bin: soft-delete, restore or purge; each user keeps the 20 most recently deleted spots, older ones are auto-purged (including image files)
- PWA: add to home screen, app-shell and public map-tile caching, prompt-style update notice; private APIs and protected images are not cached offline, and stale `api`/`media` caches are cleared on sign-out/401

## Tech stack

| Layer | Choices |
| --- | --- |
| Frontend | React 18 · Vite · Tailwind CSS v4 · Leaflet · TanStack Query |
| Backend | Node.js · Hono · better-sqlite3 · sharp · exifr · nodemailer (SMTP) |
| Quality | TypeScript strict mode · Vitest (242 tests: pure-logic unit tests + API contract smoke tests + auth/email-verification & password-reset/cross-user/group-sharing/migration/backup-import tests) · typecheck / test local gates · GitHub Actions remote re-check (typecheck / test / build) |
| Delivery | PWA (Workbox) · Docker multi-stage build (incl. ARM compilation) · Windows Task Scheduler / nssm |

## Engineering design

- **Contract first**: zod schemas and types for every API live in `src/shared/api.ts`, the single dependency source for both server and client — any change one side doesn't follow fails compilation on the spot
- **Coordinate system**: WGS-84 across the entire storage pipeline; Amap export applies the GCJ-02 offset conversion only at the output boundary, so the storage iron rule is never broken
- **Restrained dependencies**: grid clustering, zip reading/writing (Node's built-in zlib + CRC32) and Amap xlsx template filling are all self-built — the project adds zero heavyweight dependencies
- **Security & isolation**: `scrypt` password hashing (random salt + timing-safe compare), opaque session tokens stored only as SHA-256, `sm_session` cookie (HttpOnly / SameSite=Lax / Secure on HTTPS), Origin/Sec-Fetch-Site validation, login/register/mail rate limits; mandatory email verification (unverified accounts cannot sign in), email tokens stored only as SHA-256, single-use with expiry, uniform responses for forgot-password/resend to prevent account enumeration; every spot/photo/export query is scoped by `owner_id` with uniform 404s; protected media uses `Cache-Control: private, no-store`
- **Caching policy**: the multi-user release does not cache `/api/*` or protected media (avoiding cross-account offline leaks) — only the app shell and public map tiles are cached; the earlier StaleWhileRevalidate lesson remains a project iron rule
- **Key boundary**: the Tianditu key is stored only in a server-side environment variable; tile / search URL templates are delivered at runtime via `GET /api/config`, never baked into the frontend build
- **Data ownership**: a single SQLite file + `data/` media directory; users can export a ZIP backup to their own device at any time, and the server keeps no backup archives; all server tests run against isolated temp directories

## Quick start

```bash
pnpm install
pnpm dev                     # Dev: API :3001 + frontend :5173
pnpm build && pnpm start     # Production single process: http://localhost:3001
pnpm typecheck && pnpm test  # Commit gates
pnpm user:reset-password <email>  # Admin: reset password and revoke all sessions
pnpm user:verify-email <email>    # Admin: mark an email verified and clear pending verification tokens
pnpm legacy:claim <email>         # Admin: assign unclaimed legacy spots to an account
```

Optional environment variables: `SHUTTERMAP_TIANDITU_KEY` (Tianditu basemap & search), `SHUTTERMAP_DATA_DIR` (data directory), `SHUTTERMAP_SESSION_DAYS` (session lifetime in days, default 30), `SHUTTERMAP_TRASH_KEEP_PER_USER` (recycle-bin retention per user, default 20), `SHUTTERMAP_COOKIE_SECURE` (default true in production HTTPS; set false for local HTTP debugging); **mail (Phase 3B)**: `SHUTTERMAP_PUBLIC_URL` (site root used in email links), `SHUTTERMAP_SMTP_HOST` / `SHUTTERMAP_SMTP_PORT` / `SHUTTERMAP_SMTP_SECURE` / `SHUTTERMAP_SMTP_USER` / `SHUTTERMAP_SMTP_PASS` / `SHUTTERMAP_MAIL_FROM` (generic SMTP; for local development set `SHUTTERMAP_MAIL_TRANSPORT=console` to print mails to the server log), `SHUTTERMAP_EMAIL_VERIFICATION_REQUIRED` (mandatory email verification; defaults to on in production and off for local development), `SHUTTERMAP_STANDARD_BASEMAP_ENABLED` (show the OSM "standard" basemap; defaults to on locally and off in production).

## Docs & deployment

- Design & architecture: [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md)
- Deployment (Windows autostart / Tailscale / Docker): [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)

## License

[MIT](LICENSE)
