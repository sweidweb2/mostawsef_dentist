# Frontend

React + TypeScript + Vite + Tailwind (shadcn/ui components). See the root [README](../README.md) for setup.

```bash
cp .env.example .env
npm install
npm run dev        # http://localhost:5173
```

| Script              | What it does                         |
| ------------------- | ------------------------------------ |
| `npm run dev`       | Vite dev server                      |
| `npm run build`     | Type-check + production build        |
| `npm run lint`      | ESLint                               |
| `npm run typecheck` | TypeScript only                      |
| `npm test`          | Vitest unit tests                    |
| `npm run test:e2e`  | Playwright smoke tests               |
