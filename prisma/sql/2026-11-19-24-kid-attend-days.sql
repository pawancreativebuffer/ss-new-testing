-- The days of the week a student attends.
--
-- Some students come four days a week, and a day they are not due in is not a
-- day they missed. The days are stored as ISO weekday numbers — 1 Monday to 5
-- Friday — comma-separated, e.g. "1,2,3,4". NULL is every weekday, so every
-- student already enrolled keeps attending as before.
ALTER TABLE `kids`
  ADD COLUMN `attend_days` VARCHAR(20) NULL DEFAULT NULL AFTER `joining_date`;
