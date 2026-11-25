-- The school's own report, in the engine's terms.
--
-- Everything here comes from the workbook the school actually keeps (one sheet
-- per goal, four quarter blocks, AVERAGE + PROMPT LEVEL under each column):
--
--  * a day's percentage is the average of that day's attempts, rounded DOWN
--    (three attempts of IND/GP/GP read 86, not 87);
--  * an average is turned back into a prompt level by bands — over 85 is IND,
--    over 65 GP, over 45 VP, over 25 PP, anything above zero FP;
--  * a day with no work is not blank. It says why: NO SCHOOL, ABST, PDD, a
--    field trip, a holiday. Those days are printed and left out of the average;
--  * the report is read by quarter, so the quarters are written down once.

-- Where each prompt level starts, reading an average back into a label.
ALTER TABLE `goal_prompt_levels`
  ADD COLUMN `min_average` tinyint unsigned NOT NULL DEFAULT 0 AFTER `score`;

UPDATE `goal_prompt_levels` SET `min_average` = 86 WHERE `code` = 'IND';
UPDATE `goal_prompt_levels` SET `min_average` = 66 WHERE `code` = 'GP';
UPDATE `goal_prompt_levels` SET `min_average` = 46 WHERE `code` = 'VP';
UPDATE `goal_prompt_levels` SET `min_average` = 26 WHERE `code` = 'PP';
UPDATE `goal_prompt_levels` SET `min_average` = 1  WHERE `code` = 'FP';

-- Why nothing was recorded on a day.
ALTER TABLE `goal_entries`
  ADD COLUMN `day_status` varchar(32) DEFAULT NULL AFTER `field_key`;

CREATE TABLE IF NOT EXISTS `goal_day_statuses` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `code` varchar(32) NOT NULL,
  -- Printed on the report exactly as the school writes it.
  `label` varchar(64) NOT NULL,
  `sort_order` int NOT NULL DEFAULT '0',
  `status` tinyint NOT NULL DEFAULT '1',
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  `deleted_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `goal_day_statuses_code_unique` (`code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO `goal_day_statuses` (`code`,`label`,`sort_order`,`created_at`,`updated_at`) VALUES
  ('absent','ABST',1,NOW(),NOW()),
  ('no_school','NO SCHOOL',2,NOW(),NOW()),
  ('holiday','HOLIDAY',3,NOW(),NOW()),
  ('pdd','PDD',4,NOW(),NOW()),
  ('field_trip','Field trip',5,NOW(),NOW()),
  ('therapy','Therapy',6,NOW(),NOW()),
  ('special_event','Special event',7,NOW(),NOW()),
  ('no_data','No data',8,NOW(),NOW())
ON DUPLICATE KEY UPDATE `label`=VALUES(`label`), `sort_order`=VALUES(`sort_order`);

-- The school year's quarters, written down once and read by every report.
CREATE TABLE IF NOT EXISTS `goal_quarters` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `name` varchar(64) NOT NULL,
  `start_date` date NOT NULL,
  `end_date` date NOT NULL,
  `sort_order` int NOT NULL DEFAULT '0',
  `status` tinyint NOT NULL DEFAULT '1',
  `created_by` bigint unsigned DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  `deleted_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `goal_quarters_dates_index` (`start_date`,`end_date`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
