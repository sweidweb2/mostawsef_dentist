# syntax=docker/dockerfile:1

# Build Express + TypeScript API (multi-stage).
# Runtime image: production deps + compiled dist only.
#
# The API compiles the repo's `shared/` contract too, passed as a named build context:
#   docker build --build-context shared=shared -t my-app-api backend

FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

FROM node:22-alpine AS build
# tsconfig's rootDir is the repo root (backend/ + shared/), so keep that layout here.
WORKDIR /repo/backend
COPY --from=shared . /repo/shared
COPY --from=deps /app/node_modules ./node_modules
COPY package.json package-lock.json tsconfig.json prisma.config.ts ./
COPY prisma ./prisma
COPY src ./src
RUN npx prisma generate \
  && printf '%s\n' '{"extends":"./tsconfig.json","include":["src/**/*","../shared/src/**/*"]}' > tsconfig.docker.json \
  && npx tsc -p tsconfig.docker.json \
  && npm prune --omit=dev

FROM node:22-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production
RUN addgroup -S app && adduser -S app -G app
COPY --from=build --chown=app:app /repo/backend/package.json /repo/backend/package-lock.json ./
COPY --from=build --chown=app:app /repo/backend/node_modules ./node_modules
COPY --from=build --chown=app:app /repo/backend/dist ./dist
USER app
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/v1/health').then((r)=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/backend/src/server.js"]
