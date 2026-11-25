-- School years, so last year's report never moves.
--
-- The quarters used to be one global set that was replaced whole. That is fine
-- until September comes round: rewriting the dates for the new year would
-- silently re-cut every report already written, because a quarter block is
-- decided by its dates. A year is now its own record with its own quarters —
-- next year is created beside this one, not on top of it — and one of them is
-- the default, which is the year new work is read in.
--
-- Existing quarters are kept and gathered under one year so nothing is lost.

CREATE TABLE IF NOT EXISTS `goal_years` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `name` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  -- The year new goals and this week's sheet are read in. Exactly one is 1.
  `is_default` tinyint NOT NULL DEFAULT '0',
  `sort_order` int NOT NULL DEFAULT '0',
  `status` tinyint NOT NULL DEFAULT '1',
  `created_by` bigint unsigned DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  `deleted_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `goal_years_default_index` (`is_default`, `deleted_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Every quarter belongs to a year.
SET @has_year := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'goal_quarters'
    AND COLUMN_NAME = 'year_id'
);
SET @sql := IF(
  @has_year = 0,
  'ALTER TABLE `goal_quarters` ADD COLUMN `year_id` bigint unsigned NULL AFTER `id`, ADD KEY `goal_quarters_year_index` (`year_id`)',
  'SELECT 1'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- Anything already written down becomes the first year, and the default one.
INSERT INTO `goal_years` (`name`, `is_default`, `sort_order`, `status`, `created_at`, `updated_at`)
SELECT 'Current year', 1, 0, 1, NOW(), NOW()
FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM `goal_years` WHERE `deleted_at` IS NULL);

UPDATE `goal_quarters`
SET `year_id` = (
  SELECT `id` FROM `goal_years`
  WHERE `deleted_at` IS NULL
  ORDER BY `is_default` DESC, `id` ASC
  LIMIT 1
)
WHERE `year_id` IS NULL;
