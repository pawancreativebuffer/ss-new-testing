-- The school's own words for a day with no work on it.
--
-- The report prints these verbatim — SPRING BREAK, THANKSGIVING, VALENTINES —
-- so the file that comes out of the app reads like the file that went in. The
-- generic "Holiday" stays for anything the list does not name.
--
-- Safe to run twice: each row is keyed on its code.

INSERT INTO goal_day_statuses (code, label, sort_order, status, created_at, updated_at)
VALUES
  ('spring_break', 'SPRING BREAK', 9, 1, NOW(), NOW()),
  ('winter_break', 'WINTER BREAK', 10, 1, NOW(), NOW()),
  ('thanksgiving', 'THANKSGIVING', 11, 1, NOW(), NOW()),
  ('halloween', 'HALLOWEEN', 12, 1, NOW(), NOW()),
  ('valentines', 'VALENTINES', 13, 1, NOW(), NOW()),
  ('special_olympics', 'Special Olympics', 14, 1, NOW(), NOW())
ON DUPLICATE KEY UPDATE
  label = VALUES(label),
  sort_order = VALUES(sort_order),
  status = 1,
  deleted_at = NULL,
  updated_at = NOW();
