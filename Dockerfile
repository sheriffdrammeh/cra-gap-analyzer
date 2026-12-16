# syntax=docker/dockerfile:1

# ---------- build: compile TypeScript to dist/ ----------
FROM node:22-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json ./
COPY src ./src
RUN npm run build

# ---------- runtime: production dependencies and compiled code only ----------
FROM node:22-slim AS runtime
# LISTEN_HOST=0.0.0.0: inside a container, 127.0.0.1 is the container's own loopback. Docker
# forwards a published port to the container's network interface, not to its loopback, so a
# server on the default 127.0.0.1 could not be reached from the host, and nginx could not proxy
# to it. This is the only place it is set. Listening on all of the container's interfaces does
# not expose the API by itself: docker-compose.prod.yml publishes the port on the host's
# 127.0.0.1 only, and nginx proxies to that.
ENV NODE_ENV=production \
    MODEL_CACHE_DIR=/home/node/.cache/huggingface \
    LISTEN_HOST=0.0.0.0
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY --from=build /app/dist ./dist
# Read at runtime: the annex and schema (for the ingest step) and the product evidence (for assess).
COPY db/schema.sql ./db/schema.sql
COPY data/cra-annex-i.md ./data/cra-annex-i.md
COPY data/evidence ./data/evidence

# Writable by the app user: the model cache (mount a volume here) and the LLM answer caches.
# The application code itself stays owned by root and read-only to the app.
RUN mkdir -p /home/node/.cache/huggingface /app/eval/cache \
 && chown -R node:node /home/node/.cache /app/eval

USER node
EXPOSE 3000

# Generous start period: the first start downloads the embedding model before listening.
HEALTHCHECK --interval=30s --timeout=5s --start-period=120s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3000/health').then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]

CMD ["node", "dist/http-server.js"]
