-- The days of the week a member of staff works.
--
-- Part-time staff come in on some days only, and a day they are not due in is
-- not a day they missed. Stored as ISO weekday numbers — 1 Monday to 5 Friday —
-- comma-separated, e.g. "1,3,5", the same as a student's `attend_days`. NULL is
-- every weekday, so everybody already on the books keeps working as before.
ALTER TABLE `teachers`
  ADD COLUMN `work_days` VARCHAR(20) NULL DEFAULT NULL AFTER `joining_date`;
