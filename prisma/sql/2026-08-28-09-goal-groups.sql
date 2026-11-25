-- An assessment: the goals a child is given together, under one title.
--
-- The school does not hand out goals one at a time — it writes a packet for a
-- child for a quarter, and that packet is what everybody refers to afterwards.
-- Until now every goal stood on its own, so giving a child seven goals filled
-- the list with seven rows and nothing said they were one piece of work.
--
-- A group holds the title, the year and quarter it was written for, and the
-- goals under it. The list reads groups; opening one shows its goals.

CREATE TABLE IF NOT EXISTS `student_goal_groups` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `kid_id` bigint unsigned NOT NULL,
  `title` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  -- The year and quarter the packet was written for. Kept as ids so a renamed
  -- quarter renames everywhere, and nullable for a packet written before the
  -- office filled in the calendar.
  `year_id` bigint unsigned DEFAULT NULL,
  `quarter_id` bigint unsigned DEFAULT NULL,
  `status` tinyint NOT NULL DEFAULT '1',
  `created_by` bigint unsigned DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  `deleted_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `student_goal_groups_kid_index` (`kid_id`, `deleted_at`),
  KEY `student_goal_groups_quarter_index` (`quarter_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

SET @has_group := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'student_goals'
    AND COLUMN_NAME = 'group_id'
);
SET @sql := IF(
  @has_group = 0,
  'ALTER TABLE `student_goals` ADD COLUMN `group_id` bigint unsigned NULL AFTER `kid_id`, ADD KEY `student_goals_group_index` (`group_id`)',
  'SELECT 1'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;
