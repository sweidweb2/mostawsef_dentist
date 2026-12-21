# MyApp

Monorepo starter with a **React frontend** and an **Express API** backed by **PostgreSQL**.

| App      | Path        | Stack                                                    |
| -------- | ----------- | -------------------------------------------------------- |
| Backend  | `backend/`  | Node.js · Express 5 · TypeScript · Prisma 7 · PostgreSQL |
| Frontend | `frontend/` | React 19 · TypeScript · Vite · Tailwind 4 · shadcn/ui    |

```
React (Vite) ── REST /api/v1 ──► Express ──► PostgreSQL (Prisma)
                                    ├── Redis (optional cache / queue)
                                    └── S3-compatible storage (optional, e.g. Cloudflare R2)
```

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
npm run prisma:seed             # optional: super@example.com / admin@example.com (password: "password")
npm run dev

# 3. Frontend — http://localhost:5173 (in a second terminal)
cd frontend
cp .env.example .env
npm install
npm run dev
```

Health check: `GET http://localhost:3000/api/v1/health` → `{ "ok": true }`
(`/api/v1/health/db` checks the database, `/api/v1/health/redis` checks Redis.)

Root `npm install` sets up Husky + lint-staged (Prettier + ESLint on staged files).

## Scripts

### Root

| Script                   | What it does                              |
| ------------------------ | ----------------------------------------- |
| `npm run db:up`          | Start the Postgres container and wait     |
| `npm run db:down`        | Stop it (data is kept in a Docker volume) |
| `npm run lint`           | ESLint in frontend + backend              |
| `npm run typecheck`      | TypeScript in frontend + backend          |
| `npm run format[:check]` | Prettier                                  |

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
| `npm run prisma:seed`           | Seed example SUPER + ADMIN users                             |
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

| Variable                                           | Required     | Description                                           |
| -------------------------------------------------- | ------------ | ----------------------------------------------------- |
| `NODE_ENV`                                         | –            | `development` \| `test` \| `staging` \| `production`  |
| `PORT`                                             | –            | API port (default `3000`)                             |
| `APP_NAME`                                         | –            | Service name in logs (default `my-app-api`)           |
| `DATABASE_URL`                                     | yes          | PostgreSQL connection string                          |
| `JWT_ACCESS_SECRET` / `JWT_REFRESH_SECRET`         | yes (auth)   | Long random strings                                   |
| `JWT_ACCESS_EXPIRES_IN` / `JWT_REFRESH_EXPIRES_IN` | –            | Defaults `15m` / `7d`                                 |
| `CORS_ORIGINS`                                     | staging/prod | Comma-separated allowlist (never `*`)                 |
| `TRUST_PROXY`                                      | –            | `true` behind a reverse proxy                         |
| `LOG_LEVEL`                                        | –            | Pino level (default `info`)                           |
| `JSON_BODY_LIMIT`                                  | –            | Default `100kb`                                       |
| `RATE_LIMIT_*`, `AUTH_RATE_LIMIT_*`                | –            | Window (ms) and max requests                          |
| `REDIS_URL`                                        | –            | Optional; without it cache helpers are no-ops         |
| `STORAGE_*`                                        | –            | Optional S3-compatible storage for `/api/v1/files`    |
| `EXPO_ACCESS_TOKEN`                                | –            | Optional; Expo push notifications (`/api/v1/devices`) |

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
│   │   ├── redis/              # optional Redis client + cache helpers
│   │   ├── storage/            # S3-compatible storage service
│   │   ├── jobs/               # background job seams
│   │   ├── modules/            # auth, users, files, devices, logging, health
│   │   └── routes/v1.ts        # /api/v1 router
│   └── tests/                  # unit / integration / e2e
├── frontend/
│   └── src/
│       ├── components/         # ui/ (shadcn), layout, forms, feedback, auth guards, errors
│       ├── features/           # auth, home, errors (404/500), panels (super/admin)
│       ├── hooks/ lib/ services/ stores/ theme/
│       └── main.tsx / App.tsx  # providers / routes
├── infrastructure/postgres/init/   # SQL run on first DB start (creates test DB)
├── docker-compose.yml              # local: single Postgres container
├── docker-compose.{staging,production}.yml
└── .github/workflows/ci.yml
```

## Adding a backend module

Follow the existing layout in `backend/src/modules/<name>/`:
`<name>.routes.ts → .controller.ts → .service.ts → .repository.ts` plus `.schema.ts` (Zod) and `.types.ts`,
then mount it in `src/routes/v1.ts`. Add Prisma models in `prisma/schema.prisma` and run
`npm run prisma:migrate:dev -- --name <change>`.

## Roles

`SUPER`, `ADMIN`, `USER` (public registration creates `USER`). Frontend panels: `/super` (activity + error logs), `/admin`.

## Deployment

`docker-compose.staging.yml` / `docker-compose.production.yml` build the API and frontend images with Postgres.
Fill in `backend/.env.staging` / `.env.production` on the host (never commit real secrets), run
`prisma migrate deploy` as a release step, and put a TLS reverse proxy in front.
