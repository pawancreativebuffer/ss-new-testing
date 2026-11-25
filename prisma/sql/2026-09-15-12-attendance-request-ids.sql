-- Which press wrote this row: one id for the arrival, one for the departure.
--
-- A repeated request had to be recognised by time alone — a second write for
-- the same child within a minute was taken to be the same tap arriving twice,
-- and nothing was written. That is right for a retry and wrong for a person:
-- a parent who drops a child at the gate and collects them two minutes later
-- (a forgotten bag, a child sent home, a school testing the app) pressed Pick,
-- signed, and watched the pick-up quietly not happen.
--
-- The phone now names each press. The same name arriving twice is the same
-- press and is answered with what it was answered before; a different name is a
-- different press, however close together the two are, and is acted on.
--
-- Both nullable: every row already on file has no name, and an older build that
-- sends none still falls back to the window it has always used.
ALTER TABLE `attendances`
  ADD COLUMN `in_request_id` VARCHAR(64) NULL AFTER `in_file_name`,
  ADD COLUMN `out_request_id` VARCHAR(64) NULL AFTER `out_file_name`;

-- The only question asked of them: "have I already answered this press?"
CREATE INDEX `attendances_in_request_index`
  ON `attendances` (`in_request_id`);

CREATE INDEX `attendances_out_request_index`
  ON `attendances` (`out_request_id`);
