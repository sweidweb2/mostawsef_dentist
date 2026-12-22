# syntax=docker/dockerfile:1

# Build React + Vite static assets, serve with Nginx in the web image.
# In production, put an edge reverse proxy (TLS) in front of this container.

FROM node:22-alpine AS build
# Vite resolves `@shared/*` to ../shared/src (the API contract), passed as a named build context:
#   docker build --build-context shared=shared -t my-app-web frontend
WORKDIR /repo/frontend
COPY --from=shared . /repo/shared
COPY package.json package-lock.json ./
RUN npm ci
COPY index.html vite.config.ts tsconfig.json tsconfig.app.json tsconfig.node.json components.json ./
COPY public ./public
COPY src ./src
ARG VITE_API_BASE_URL=/api/v1
ARG VITE_APP_NAME=MyApp
ENV VITE_API_BASE_URL=$VITE_API_BASE_URL
ENV VITE_APP_NAME=$VITE_APP_NAME
RUN npm run build

FROM nginx:1.27-alpine AS runtime
COPY --from=build /repo/frontend/dist /usr/share/nginx/html
# SPA fallback, security headers (CSP), asset caching, gzip
COPY nginx.conf /etc/nginx/conf.d/default.conf
EXPOSE 80
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1/ || exit 1
CMD ["nginx", "-g", "daemon off;"]
