\echo == reports pointing at an area that does not exist in the live version
SELECT r.id, r.area_id FROM reports r
 WHERE NOT EXISTS (SELECT 1 FROM areas a JOIN data_versions d ON d.version = a.version AND d.status = 'live' WHERE a.id = r.area_id);
\echo == duplicate report ids
SELECT id, count(*) FROM reports GROUP BY id HAVING count(*) > 1;
\echo == more than one live data version
SELECT count(*) FROM data_versions WHERE status = 'live' HAVING count(*) <> 1;
\echo == reports with an empty or oversized comment
SELECT id FROM reports WHERE length(coalesce(comment, '')) = 0 OR length(comment) > 1000;
