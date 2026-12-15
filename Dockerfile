# API + pipeline image. The pipeline runs inside this image too (`docker compose run --rm app node dist/pipeline/run.js build`).
# Build stages run on the CI machine's own platform ($BUILDPLATFORM): their output (compiled JS, pure-JS node_modules)
# is the same on amd64 and arm64, so a multi-arch build only emulates the short final stage (D-186). If a production
# dependency ever needs a native build, move the deps stage back to the target platform.
FROM --platform=$BUILDPLATFORM node:22-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
COPY pipeline ./pipeline
RUN npx tsc -p tsconfig.build.json

FROM --platform=$BUILDPLATFORM node:22-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund

FROM node:22-slim
ENV NODE_ENV=production
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json ./
COPY migrations ./migrations
COPY config ./config
# The spec-check publication gate (D-172) reads the panel sections the web app shows.
COPY web/src/lib/sections.ts ./web/src/lib/sections.ts
COPY fixtures ./fixtures
# Pick up Debian security fixes newer than the base image, and drop the npm CLI the base image ships: the app and the
# pipeline run with plain `node`, and npm's bundled packages are what the weekly image scan flags.
RUN apt-get update && apt-get upgrade -y --no-install-recommends && rm -rf /var/lib/apt/lists/* \
 && rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx
RUN mkdir -p /data /raw && chown -R node:node /data /raw
USER node
EXPOSE 3000
CMD ["node", "dist/src/server.js"]
