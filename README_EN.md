English | [简体中文](README.md)

# ShutterMap · Photography Spot Mapping

[![License: MIT](https://img.shields.io/badge/License-MIT-f5b32b?style=flat-square)](LICENSE)
[![CI](https://github.com/fengyuan404/ShutterMap/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/fengyuan404/ShutterMap/actions/workflows/ci.yml)
![TypeScript strict](https://img.shields.io/badge/TypeScript-strict-3178C6?style=flat-square&logo=typescript&logoColor=white)
![React 18](https://img.shields.io/badge/React-18-61DAFB?style=flat-square&logo=react&logoColor=black)
![PWA Workbox](https://img.shields.io/badge/PWA-Workbox-5A0FC8?style=flat-square)
![Tests 169 passing](https://img.shields.io/badge/tests-169%20passing-2E7D32?style=flat-square)
![Self-hosted](https://img.shields.io/badge/self--hosted-single%20process-0C0A09?style=flat-square)

> Every camera spot you've scouted, pinned on a map: location, facing, focal length, sample shots and notes — searchable anytime by facing / focal length / tags / keywords.

**Self-hosted photography spot management** — full-stack TypeScript, single repo, single process (React 18 + Vite + Tailwind CSS v4 ｜ Hono + better-sqlite3 + sharp + exifr). Your data stays entirely in your own hands, accessible from desktop and mobile browsers (PWA).

> **Live demo**: [shuttermap.formyshot.icu](https://shuttermap.formyshot.icu) — a public sandbox with daily data resets (no sample photos yet). This demo exists to collect real-world feedback and keep polishing the product; a production release is coming. Feel free to try it and share suggestions.

![ShutterMap overview: spot clustering and area markers on the Tianditu basemap](docs/images/overview.webp)

## Why I built it

Once you've accumulated a large number of photography spots — or you're scouting speculative ones — picking where to shoot gets hard when you plan a session. This project pins every spot onto a map so the whole picture is visible at a glance: attach the focal length, facing and notes you'll need on site, and planning a shoot before heading out becomes easy. It also supports speculative spots and multiple facings per spot.

## Features

**Map & basemaps**

- Three basemap tiers: Tianditu vector (default) / OSM standard / Esri satellite; inside the satellite tier you can switch imagery sources (Esri / Tianditu imagery)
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
- Backups: one click on the web page or via CLI; SQLite online backup + hard-linked image mirror (automatic fallback to copying across volumes), rolling retention of 20 copies
- PWA: add to home screen, offline tile & image caching, prompt-style update notice

## Tech stack

| Layer | Choices |
| --- | --- |
| Frontend | React 18 · Vite · Tailwind CSS v4 · Leaflet · TanStack Query |
| Backend | Node.js · Hono · better-sqlite3 · sharp · exifr |
| Quality | TypeScript strict mode · Vitest (169 tests: pure-logic unit tests + API contract smoke tests) · typecheck / test local gates · GitHub Actions remote re-check (typecheck / test / build) |
| Delivery | PWA (Workbox) · Docker multi-stage build (incl. ARM compilation) · Windows Task Scheduler / nssm |

## Engineering design

- **Contract first**: zod schemas and types for every API live in `src/shared/api.ts`, the single dependency source for both server and client — any change one side doesn't follow fails compilation on the spot
- **Coordinate system**: WGS-84 across the entire storage pipeline; Amap export applies the GCJ-02 offset conversion only at the output boundary, so the storage iron rule is never broken
- **Restrained dependencies**: grid clustering, zip reading/writing (Node's built-in zlib + CRC32) and Amap xlsx template filling are all self-built — the project adds zero heavyweight dependencies
- **Caching policy**: Service Worker API caching is always NetworkFirst — StaleWhileRevalidate once let a stale cache swallow mutation results; after root-cause fixing it became a project iron rule
- **Key boundary**: the Tianditu key is stored only in a server-side environment variable; tile / search URL templates are delivered at runtime via `GET /api/config`, never baked into the frontend build
- **Self-owned data**: a single SQLite file + copying the whole `data/` directory is a full backup; all server tests run against isolated temp directories

## Quick start

```bash
pnpm install
pnpm dev                     # Dev: API :3001 + frontend :5173
pnpm build && pnpm start     # Production single process: http://localhost:3001
pnpm typecheck && pnpm test  # Commit gates
```

Optional environment variables: `SHUTTERMAP_TIANDITU_KEY` (Tianditu basemap & search), `SHUTTERMAP_DATA_DIR` (data directory), `BACKUP_KEEP` (number of backups to keep)

## Docs & deployment

- Design & architecture: [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md)
- Deployment (Windows autostart / Tailscale / Docker): [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)

## License

[MIT](LICENSE)
