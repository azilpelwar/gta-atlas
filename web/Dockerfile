# Build the React app with Node, serve it with nginx:alpine on :8080 (AGENTS.md frontend profile).
# The static build is the same on every platform, so it runs natively on the CI machine; only the nginx stage is
# per-platform (D-186).
FROM --platform=$BUILDPLATFORM node:22-alpine AS build
WORKDIR /web
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
# Optional basemap overrides (blank = OpenFreeMap; "none" = plain background).
ARG VITE_BASEMAP_LIGHT=
ARG VITE_BASEMAP_DARK=
RUN npm run build
# Hash every inline <script> in index.html for the Content-Security-Policy.
RUN node -e "const fs=require('fs'),c=require('crypto');const h=fs.readFileSync('dist/index.html','utf8');const m=[...h.matchAll(/<script>([\s\S]*?)<\/script>/g)];if(m.length!==1){console.error('expected exactly one inline script, found '+m.length);process.exit(1)}process.stdout.write('sha256-'+c.createHash('sha256').update(m[0][1]).digest('base64'))" > /web/csp-hash

FROM nginx:alpine
# Pick up Alpine security fixes newer than the base image (busybox, openssl, libxml2 in the weekly scan).
RUN apk upgrade --no-cache
ENV BASEMAP_ORIGIN=https://tiles.openfreemap.org
ENV REAL_IP_FROM=127.0.0.1/32
COPY nginx.conf /etc/nginx/templates/default.conf.template
COPY --from=build /web/dist /usr/share/nginx/html
COPY --from=build /web/csp-hash /tmp/csp-hash
RUN sed -i "s|__CSP_SCRIPT_HASH__|$(cat /tmp/csp-hash)|" /etc/nginx/templates/default.conf.template && rm /tmp/csp-hash
EXPOSE 8080
HEALTHCHECK --interval=5s --timeout=3s --retries=20 CMD wget -qO- http://127.0.0.1:8080/ >/dev/null || exit 1
