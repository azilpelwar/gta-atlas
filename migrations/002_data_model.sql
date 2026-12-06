-- Versioned data (SPEC.md §15 Data model). Every spatial row belongs to one data version.
CREATE TABLE data_versions (
  version       text PRIMARY KEY CHECK (version ~ '^v[0-9]{8}(-[0-9]+)?$'),
  built_at      timestamptz NOT NULL DEFAULT now(),
  status        text NOT NULL CHECK (status IN ('staged', 'live', 'retired')),
  content_hash  text NOT NULL,
  census_years  jsonb NOT NULL DEFAULT '{}'::jsonb,
  meta          jsonb NOT NULL DEFAULT '{}'::jsonb,
  report        jsonb NOT NULL DEFAULT '{}'::jsonb,
  approved_at   timestamptz
);
CREATE UNIQUE INDEX data_versions_one_live ON data_versions ((status)) WHERE status = 'live';

CREATE TABLE areas (
  version          text NOT NULL REFERENCES data_versions(version) ON DELETE CASCADE,
  id               text NOT NULL,
  unit             text NOT NULL CHECK (unit IN ('tor_nbhd', 'mis_area', 'ct', 'peel_div')),
  city             text NOT NULL CHECK (city IN ('toronto', 'mississauga')),
  name             text NOT NULL,
  slug             text NOT NULL,
  parent_id        text,
  population       integer CHECK (population IS NULL OR population >= 0),
  geom             geometry(MultiPolygon, 4326) NOT NULL,
  centroid         geometry(Point, 4326) NOT NULL,
  boundary_version text NOT NULL,
  PRIMARY KEY (version, id)
);
CREATE INDEX areas_geom_idx ON areas USING gist (geom);
CREATE INDEX areas_version_unit_idx ON areas (version, unit, city);
CREATE INDEX areas_name_trgm_idx ON areas (version, lower(name));

CREATE TABLE area_metrics (
  version    text NOT NULL REFERENCES data_versions(version) ON DELETE CASCADE,
  area_id    text NOT NULL,
  metric_id  text NOT NULL,
  value      double precision,
  pct_city   double precision CHECK (pct_city IS NULL OR (pct_city >= 0 AND pct_city <= 100)),
  class      smallint CHECK (class IS NULL OR (class >= 0 AND class <= 4)),
  status     text NOT NULL CHECK (status IN ('ok', 'suppressed', 'low_confidence', 'not_available', 'stale')),
  year       text NOT NULL,
  source_id  text NOT NULL,
  PRIMARY KEY (version, area_id, metric_id),
  -- E-07: a hidden value is never stored as a number.
  CHECK (status NOT IN ('suppressed', 'not_available') OR value IS NULL)
);

CREATE TABLE area_breakdowns (
  version       text NOT NULL REFERENCES data_versions(version) ON DELETE CASCADE,
  area_id       text NOT NULL,
  breakdown_id  text NOT NULL,
  items         jsonb NOT NULL,
  year          text NOT NULL,
  source_id     text NOT NULL,
  status        text NOT NULL CHECK (status IN ('ok', 'suppressed', 'low_confidence', 'not_available', 'stale')),
  PRIMARY KEY (version, area_id, breakdown_id)
);

CREATE TABLE pois (
  version    text NOT NULL REFERENCES data_versions(version) ON DELETE CASCADE,
  id         text NOT NULL,
  type       text NOT NULL,
  name       text NOT NULL,
  source_id  text NOT NULL,
  attrs      jsonb NOT NULL DEFAULT '{}'::jsonb,
  geom       geometry(Point, 4326) NOT NULL,
  PRIMARY KEY (version, id)
);
CREATE INDEX pois_geom_idx ON pois USING gist (geom);
CREATE INDEX pois_geog_idx ON pois USING gist ((geom::geography));
CREATE INDEX pois_version_type_idx ON pois (version, type);

CREATE TABLE overlays (
  version    text NOT NULL REFERENCES data_versions(version) ON DELETE CASCADE,
  id         text NOT NULL,
  type       text NOT NULL CHECK (type IN ('flood', 'flood_unavailable', 'airport_noise', 'future_transit', 'future_station', 'highway', 'rail')),
  label      text NOT NULL,
  source_id  text NOT NULL,
  geom       geometry(Geometry, 4326) NOT NULL,
  PRIMARY KEY (version, id)
);
CREATE INDEX overlays_geom_idx ON overlays USING gist (geom);
CREATE INDEX overlays_version_type_idx ON overlays (version, type);

CREATE TABLE sources (
  id            text PRIMARY KEY,
  name          text NOT NULL,
  publisher     text NOT NULL,
  url           text NOT NULL,
  licence       text NOT NULL,
  last_fetched  timestamptz,
  checksum      text,
  status        text NOT NULL DEFAULT 'ok' CHECK (status IN ('ok', 'stale', 'failed'))
);

CREATE TABLE geocode_cache (
  query_hash  text PRIMARY KEY CHECK (length(query_hash) = 64),
  results     jsonb NOT NULL,
  fetched_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE reports (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  area_id     text NOT NULL CHECK (length(area_id) <= 32),
  metric      text CHECK (metric IS NULL OR length(metric) <= 64),
  comment     text NOT NULL CHECK (length(comment) BETWEEN 1 AND 1000),
  email       text CHECK (email IS NULL OR length(email) <= 254),
  created_at  timestamptz NOT NULL DEFAULT now(),
  status      text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'digested', 'closed'))
);
CREATE INDEX reports_status_created_idx ON reports (status, created_at);
