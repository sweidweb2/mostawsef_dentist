# shared

The API contract between `backend/` and `frontend/`: response types and pure rules both sides must
agree on. Plain TypeScript with **no dependencies and no runtime imports** outside this folder,
so both toolchains can compile it from source (no build step, no `node_modules`).

- Backend imports it with relative paths (`../../../../shared/src/doctors.js`) — usually re-exported
  from the module's `*.types.ts`. Its `tsconfig` compiles from the repo root for that reason.
- Frontend imports it as `@shared/<file>` (Vite + tsconfig alias).

Put here: response DTO types, enum value lists, pure domain rules the client mirrors for
optimistic UI. Keep out: Zod schemas (each app owns its validation), I/O, framework code.
Relative imports inside `shared/src` use the `.js` extension (Node ESM).
