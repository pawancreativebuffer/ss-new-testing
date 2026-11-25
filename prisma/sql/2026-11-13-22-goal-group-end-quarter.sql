-- The last quarter an assessment was written for.
--
-- An assessment kept only its first quarter; the last was worked out from the
-- latest goal due date. A goal due before the last quarter starts lost it — a
-- Quarter 2 – Quarter 3 assessment whose goals are all due in November read as
-- Quarter 2 alone, and a duplicate of it came back with one quarter. NULL on
-- older rows keeps the old reading.
ALTER TABLE `student_goal_groups`
  ADD COLUMN `end_quarter_id` BIGINT UNSIGNED NULL AFTER `quarter_id`;
