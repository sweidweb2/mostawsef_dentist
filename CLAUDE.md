# CLAUDE.md

Mostawsef Dentist — an offline **Windows desktop app** (Electron) with a local PostgreSQL, built from a React frontend and an Express API that also run as a normal web stack in development.

**The project rules live in `.cursor/rules/` and are shared with Cursor — they are the single source of truth.** Edit them there, never duplicate them here.

## Always-on rules

@.cursor/rules/project-core.mdc

## Area rules — read the matching file before editing that area

| Editing                                            | Read first                   |
| -------------------------------------------------- | ---------------------------- |
| `desktop/**` (Electron, local Postgres, packaging) | `.cursor/rules/desktop.mdc`  |
| `backend/**`                                       | `.cursor/rules/backend.mdc`  |
| `frontend/**`                                      | `.cursor/rules/web.mdc`      |
| Clinic screens, UI text, shared UI components      | `.cursor/rules/i18n-rtl.mdc` |
| Dockerfiles, Compose, Nginx                        | `.cursor/rules/docker.mdc`   |

Decisions already taken: `Docs/` (e.g. `Docs/1-tech-stack-decision.md`). Setup and scripts: `README.md`.

## Commands (repo root)

| Task                      | Command                                                                                  |
| ------------------------- | ---------------------------------------------------------------------------------------- |
| Lint / typecheck all apps | `npm run lint` · `npm run typecheck`                                                     |
| Tests                     | `npm test --prefix backend` · `npm test --prefix frontend` · `npm test --prefix desktop` |
| Web dev flow              | `npm run db:up`, then `npm run dev` in `backend/` and `frontend/`                        |
| Real desktop app          | `npm run desktop:dev` (build + launch) · `npm run desktop:local-build` (test installer)  |
| Release                   | Push to `main` → CI uploads a draft GitHub release (`Docs/2-…`); never by hand           |

## Working notes for Claude Code

- Before calling work done: lint + typecheck every app you touched, and run **only the tests of the feature you built or changed** (its unit tests + its e2e spec file, e.g. `npm run test:e2e --prefix frontend -- tests/e2e/portal.spec.ts`). Do not run the full e2e suite during development — CI runs everything; run it locally only when asked. Report failures with their output. Details: `project-core.mdc` → Testing → Tests while developing.
- On Windows, run `vitest` from PowerShell (or a normal terminal): under the Git Bash tool it can crash with `Cannot read properties of undefined (reading 'config')` before any test runs.
- Shells spawned from VS Code may carry `ELECTRON_RUN_AS_NODE=1`; always start Electron through `npm run desktop:dev` / `npm start --prefix desktop` (the launcher clears it).
- Desktop runtime logs: `%APPDATA%\mostawsef-dentist (dev)\logs\` (`main.log`, `api.log`, `postgres.log`).
- Secrets (`.env*` except templates), build output, generated Prisma client, test reports and logs are read-denied in `.claude/settings.json` (Cursor: `.cursorignore`). Work from sources: `prisma/schema.prisma`, `src/`, `.env.example`. Keep both lists in sync when adding a new output folder.
