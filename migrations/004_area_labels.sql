-- Human-readable area names (D-158): census tracts keep their number as secondary info, and areas carry the
-- district they belong to (Toronto's former municipalities such as Etobicoke, Durham municipalities, Brampton
-- secondary plans). Additive: two nullable columns.
ALTER TABLE areas ADD COLUMN IF NOT EXISTS district text;
ALTER TABLE areas ADD COLUMN IF NOT EXISTS tract text;
CREATE INDEX IF NOT EXISTS areas_district_idx ON areas (version, lower(district));
