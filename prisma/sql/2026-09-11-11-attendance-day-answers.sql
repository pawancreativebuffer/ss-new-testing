-- The drop-off questions, kept with the day and the child they were asked about.
--
-- A parent answers these every morning while dropping their child off, and the
-- answers were written against the parent's own user id and nothing else: no
-- child, no date. A family with two children had one pile of answers between
-- them, and "what did they say on the 10th?" could not be asked at all — which
-- is exactly the question a calendar of a child's month is opened for.
--
-- All three are nullable so every row already on file stays valid; they are
-- filled from the drop-off that carries them from now on.
ALTER TABLE `questionnaires`
  ADD COLUMN `kid_id` BIGINT NULL AFTER `user_id`,
  ADD COLUMN `answer_date` DATE NULL AFTER `kid_id`,
  ADD COLUMN `attendance_id` BIGINT NULL AFTER `answer_date`;

-- One child's day is what the calendar asks for, over and over.
CREATE INDEX `questionnaires_kid_date_index`
  ON `questionnaires` (`kid_id`, `answer_date`);

-- And the drop-off itself, for reading a single day's answers back.
CREATE INDEX `questionnaires_attendance_index`
  ON `questionnaires` (`attendance_id`);
