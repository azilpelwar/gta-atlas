-- Phase 2 (docs/specs/PHASE-2.md §3): Brampton and Durham Region, whose main areas are census tracts (unit ct_area).
-- Additive: widens two CHECK constraints; no existing row changes.
ALTER TABLE areas DROP CONSTRAINT IF EXISTS areas_unit_check;
ALTER TABLE areas ADD CONSTRAINT areas_unit_check CHECK (unit IN ('tor_nbhd', 'mis_area', 'ct_area', 'ct', 'peel_div'));
ALTER TABLE areas DROP CONSTRAINT IF EXISTS areas_city_check;
ALTER TABLE areas ADD CONSTRAINT areas_city_check CHECK (city IN ('toronto', 'mississauga', 'brampton', 'durham'));
