# API + pipeline image. The pipeline runs inside this image too (`docker compose run --rm app node dist/pipeline/run.js build`).
FROM node:22-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
COPY pipeline ./pipeline
RUN npx tsc -p tsconfig.build.json

FROM node:22-slim AS deps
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
RUN mkdir -p /data /raw && chown -R node:node /data /raw
USER node
EXPOSE 3000
CMD ["node", "dist/src/server.js"]
