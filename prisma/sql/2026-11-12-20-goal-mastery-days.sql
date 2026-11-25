-- How a goal counts as mastered.
--
-- Until now a goal was mastered once its average reached the threshold. A
-- school's own criterion is often stricter — "85% on 3 days in a row" — so a
-- goal can now say how many of its latest recorded days must each reach the
-- threshold. 0 keeps the old rule: the average alone.
ALTER TABLE `goal_templates`
  ADD COLUMN `mastery_days` TINYINT UNSIGNED NOT NULL DEFAULT 0 AFTER `mastery_threshold`;
