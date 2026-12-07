# Production database image (D-187): the official Postgres 16 image plus PostGIS 3 from the PGDG apt repository that
# image already uses. Built for amd64 and arm64 by .github/workflows/images.yml (the postgis/postgis image is
# amd64-only). migrations/001_init.sql creates the postgis extension itself, so no init script is needed here.
FROM postgres:16-bookworm
RUN apt-get update \
 && apt-get install -y --no-install-recommends postgresql-16-postgis-3 postgresql-16-postgis-3-scripts \
 && rm -rf /var/lib/apt/lists/*
