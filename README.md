# MyApp

Monorepo starter with a **React frontend** and an **Express API** backed by **PostgreSQL**.

| App      | Path        | Stack                                                    |
| -------- | ----------- | -------------------------------------------------------- |
| Backend  | `backend/`  | Node.js · Express 5 · TypeScript · Prisma 7 · PostgreSQL |
| Frontend | `frontend/` | React 19 · TypeScript · Vite · Tailwind 4 · shadcn/ui    |

```
React (Vite) ── REST /api/v1 ──► Express ──► PostgreSQL (Prisma)
```

Also ships as a **Windows desktop app** (`desktop/`, Electron) with its own local PostgreSQL — see [Desktop app](#desktop-app).

## Prerequisites

- Node.js 22+ and npm
- Docker (Docker Desktop on Windows/macOS) for the local PostgreSQL container

## Quick start

```bash
# 1. Database — one PostgreSQL container (creates `my_app` and `my_app_test`)
docker compose up -d

# 2. Backend — http://localhost:3000
cd backend
cp .env.example .env
npm install
npm run prisma:migrate:deploy   # apply migrations
npm run prisma:seed             # optional: super@example.com (password: "password")
npm run dev

# 3. Frontend — http://localhost:5173 (in a second terminal)
cd frontend
cp .env.example .env
npm install
npm run dev
```

Health check: `GET http://localhost:3000/api/v1/health` → `{ "ok": true }`
(`/api/v1/health/db` checks the database.)

Root `npm install` sets up Husky + lint-staged (Prettier + ESLint on staged files).

## Scripts

### Root

| Script                        | What it does                                                  |
| ----------------------------- | ------------------------------------------------------------- |
| `npm run db:up`               | Start the Postgres container and wait                         |
| `npm run db:down`             | Stop it (data is kept in a Docker volume)                     |
| `npm run lint`                | ESLint in frontend + backend                                  |
| `npm run typecheck`           | TypeScript in frontend + backend                              |
| `npm run format[:check]`      | Prettier                                                      |
| `npm run desktop:dev`         | Build and launch the desktop app                              |
| `npm run desktop:dist`        | Packaging check (dev version `0.0.0-dev`)                     |
| `npm run desktop:local-build` | Test installer `X.Y.Z-local.N` → `Desktop\Dentist\[2] Builds` |

### Backend (`backend/`)

| Script                          | What it does                                                 |
| ------------------------------- | ------------------------------------------------------------ |
| `npm run dev`                   | Start API with reload (tsx watch)                            |
| `npm run build` / `npm start`   | Prisma generate + compile to `dist/` / run it                |
| `npm run lint` / `typecheck`    | ESLint / TypeScript                                          |
| `npm test`                      | Unit + integration tests (Vitest + Supertest)                |
| `npm run test:unit`             | Unit tests only (no DB needed)                               |
| `npm run test:integration`      | Integration tests (use `my_app_test`; skipped if DB is down) |
| `npm run test:e2e`              | E2E against a real Postgres (Docker or embedded)             |
| `npm run prisma:migrate:dev`    | Create a new migration from `schema.prisma`                  |
| `npm run prisma:migrate:deploy` | Apply migrations                                             |
| `npm run prisma:seed`           | Seed the example SUPER user                                  |
| `npm run prisma:studio`         | Prisma Studio                                                |

### Frontend (`frontend/`)

| Script                       | What it does                  |
| ---------------------------- | ----------------------------- |
| `npm run dev`                | Vite dev server               |
| `npm run build`              | Type-check + production build |
| `npm run lint` / `typecheck` | ESLint / TypeScript           |
| `npm test`                   | Vitest unit tests             |
| `npm run test:e2e`           | Playwright smoke tests        |

## Environment variables

Each app has a committed `.env.example` with placeholders. Copy it to `.env` (git-ignored) and adjust.

### Backend (`backend/.env`)

| Variable                                           | Required     | Description                                                                                                                          |
| -------------------------------------------------- | ------------ | ------------------------------------------------------------------------------------------------------------------------------------ |
| `NODE_ENV`                                         | –            | `development` \| `test` \| `staging` \| `production`                                                                                 |
| `PORT`                                             | –            | API port (default `3000`)                                                                                                            |
| `APP_NAME`                                         | –            | Service name in logs (default `my-app-api`)                                                                                          |
| `DATABASE_URL`                                     | yes          | PostgreSQL connection string                                                                                                         |
| `JWT_ACCESS_SECRET` / `JWT_REFRESH_SECRET`         | yes (auth)   | Long random strings — staging/prod refuse to start unless both are ≥ 32 chars, different, and not the `change_me` placeholders       |
| `JWT_ACCESS_EXPIRES_IN` / `JWT_REFRESH_EXPIRES_IN` | –            | Defaults `15m` / `7d`                                                                                                                |
| `CORS_ORIGINS`                                     | staging/prod | Comma-separated allowlist (never `*`)                                                                                                |
| `TRUST_PROXY`                                      | –            | `true` behind a reverse proxy                                                                                                        |
| `LOG_LEVEL`                                        | –            | Pino level (default `info`)                                                                                                          |
| `JSON_BODY_LIMIT`                                  | –            | Default `100kb`                                                                                                                      |
| `RATE_LIMIT_*`, `AUTH_RATE_LIMIT_*`                | –            | Window (ms) and max requests (`AUTH_*` = login/register)                                                                             |
| `AUTH_REFRESH_RATE_LIMIT_MAX`                      | –            | Max refresh/logout calls per auth window (default `300`)                                                                             |
| `ALLOW_PUBLIC_REGISTRATION`                        | –            | `false` (default): `/auth/register` only works on an empty database and creates the owner as `SUPER`. `true`: open sign-up as `USER` |
| `ALLOWED_HOSTS`                                    | –            | Comma-separated `host:port` allowlist for the `Host` header (DNS-rebinding guard; the desktop app sets it)                           |
| `LOG_RETENTION_DAYS`                               | –            | Activity/error logs older than this are deleted daily (default `90`)                                                                 |

### Frontend (`frontend/.env`) — public, shipped to the browser

| Variable            | Description                                     |
| ------------------- | ----------------------------------------------- |
| `VITE_APP_NAME`     | Display name (titles, header) — default `MyApp` |
| `VITE_APP_ENV`      | Environment label                               |
| `VITE_API_BASE_URL` | API base, e.g. `http://localhost:3000/api/v1`   |

### Docker (`docker-compose.yml`, optional root `.env`)

`POSTGRES_USER` (default `postgres`), `POSTGRES_PASSWORD` (`postgres`), `POSTGRES_DB` (`my_app`), `POSTGRES_PORT` (`5432`).

## Folder structure

```text
.
├── backend/
│   ├── prisma/                 # schema.prisma, migrations/, seed.ts
│   ├── src/
│   │   ├── app.ts / server.ts  # Express app factory / process entry
│   │   ├── config/             # env loading + validation (Zod)
│   │   ├── database/           # Prisma client
│   │   ├── errors/             # AppError, error codes, error middleware
│   │   ├── middleware/         # auth, authorize, validate, rate limit, logging, request id
│   │   ├── authz/              # role + ownership helpers
│   │   ├── logging/            # Pino logger
│   │   ├── modules/            # auth, users, activity-logs, error-logs, health, clinic…
│   │   └── routes/v1.ts        # /api/v1 router
│   └── tests/                  # unit / integration / e2e
├── frontend/
│   └── src/
│       ├── components/         # ui/ (shadcn), layout, forms, feedback, auth guards, errors
│       ├── features/           # auth (sign-in + route guards), portal (navbar layout), dashboard, errors
│       ├── hooks/ lib/ services/ stores/
│       └── main.tsx / App.tsx  # providers / routes
├── infrastructure/postgres/init/   # SQL run on first DB start (creates test DB)
├── docker-compose.yml              # local: single Postgres container
└── .github/workflows/ci.yml
```

## Adding a backend module

Follow the existing layout in `backend/src/modules/<name>/`:
`<name>.routes.ts → .controller.ts → .service.ts → .repository.ts` plus `.schema.ts` (Zod) and `.types.ts`,
then mount it in `src/routes/v1.ts`. Add Prisma models in `prisma/schema.prisma` and run
`npm run prisma:migrate:dev -- --name <change>`.

## Roles

`SUPER` (clinic owner, the only admin role) and `USER`. By default registration is closed: the first account registered on a
new install becomes the clinic owner (`SUPER`) and later registrations are refused. Set
`ALLOW_PUBLIC_REGISTRATION=true` for open sign-up (new accounts are `USER`).

Frontend: `/login` has no register page. Signing in (SUPER) opens the admin portal (`/dashboard`):
the shadcn sidebar (collapsible, Ctrl/⌘+B) with Dashboard and an avatar menu (Sign out).
**Enter clinic** on sign-in opens the clinic area (`/clinic`) — public on purpose, since the app
runs on the clinic's own machine — with a bottom navbar: Appointments, Analytics, Settings. Route loaders guard it
(`frontend/src/features/auth/guards.ts`); unknown paths show a 404.

Refresh tokens are stored in the `refresh_tokens` table: every refresh rotates the token, logout
revokes it, and replaying an already-used token revokes all of that user's sessions.

## Desktop app

`desktop/` wraps the same backend + frontend into an Electron app that needs **no Docker, no
Postgres install and no internet**. Everything runs on `127.0.0.1` on the user's PC.

```
Electron main ── pg_ctl ──► PostgreSQL 18 (private, data in the user's app-data folder)
     │        ── migrations (backend/prisma/migrations, Prisma-compatible)
     └── utility process ──► API bundle (Express) ── serves API + built frontend on one origin
                                   ▲
                    BrowserWindow ─┘  http://127.0.0.1:47831/
```

```bash
cd desktop && npm install      # once (also installs PostgreSQL binaries for your platform)
npm run desktop:dev            # from the repo root: build everything + launch
npm run desktop:local-build    # test installer, version from GitHub Releases → Desktop\Dentist\[2] Builds
npm run desktop:dist           # packaging check only (version 0.0.0-dev) → desktop/release/
npm run lint --prefix desktop  # also: typecheck, test (unit + real-PostgreSQL integration)
```

- **Day-to-day UI/API work stays in the browser flow** (Quick start above); use the desktop
  build to check the packaged behaviour.
- **User data** (Windows): `%APPDATA%\mostawsef-dentist\` (installed app) or `%APPDATA%\mostawsef-dentist (dev)\`
  (`desktop:dev`) → `database/` (PGDATA), `logs/` (`main.log`, `api.log`, `postgres.log`),
  `settings.json` (per-install DB password + JWT secrets, generated on first launch),
  `update-snapshots/` (safety copies of `database/` taken before an update migrates it, last 3).
  Uninstalling the app does not delete it. Logs rotate at startup once they pass 10 MB
  (3 old copies kept). The database folder is not encrypted by the app — clinics should turn on
  **BitLocker** (or equivalent full-disk encryption) on the PC that holds patient data.
- **Security**: the API only answers requests whose `Host` is its own `127.0.0.1:<port>`
  (`ALLOWED_HOSTS`), and the installer ships with Electron fuses that disable
  `ELECTRON_RUN_AS_NODE`, `NODE_OPTIONS`, `--inspect` and non-asar app loading. The installer
  is not code-signed (Windows SmartScreen warns on a manual install; auto-updates still work).
- **Releases and auto-update**: every push to `main` that changes the app makes CI build the
  next version (from GitHub Releases) as a **draft** release; publish it on GitHub after
  testing. Installed apps check for published releases at start and every 4 h, download in the
  background and ask to restart. Older versions can never be installed over newer ones. Details:
  [Docs/2-desktop-release-and-auto-update.md](Docs/2-desktop-release-and-auto-update.md).
- **Migrations** are applied automatically at startup — add them the usual way
  (`npm run prisma:migrate:dev`) and they ship with the next build.
- **Frontend** is built with `--mode desktop` (`frontend/.env.desktop`, API at `/api/v1`).
  `window.desktop` (from `desktop/src/preload.ts`) is the only bridge to Electron.
- The backend options used by the desktop app also work elsewhere: `HOST` (bind address) and
  `STATIC_DIR` (serve a built SPA from the API).

## Deployment

The product ships as the desktop installer. A server deployment (several PCs sharing one
database) is not set up yet: `backend/` and `frontend/` keep their Dockerfiles, and the Compose
file for it should be written when that mode is actually planned (see `.cursor/rules/docker.mdc`).
Both images also compile the repo's `shared/` API contract, passed as a named build context:
`docker build --build-context shared=shared -t my-app-api backend` (same for `frontend`).
