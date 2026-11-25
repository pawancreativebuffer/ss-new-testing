-- A goal every child has, without anybody assigning it.
--
-- IXL is not chosen per child: the school's weekly packet ends with it for
-- everyone, filled in at the end of the week. Marking a goal fixed puts it on
-- every child's sheet — the assignment is created the first time that child's
-- week is opened, so the entries, the report and the export work exactly as
-- they do for a goal that was handed out by hand.

SET @has_fixed := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'goal_templates'
    AND COLUMN_NAME = 'is_fixed'
);
SET @sql := IF(
  @has_fixed = 0,
  'ALTER TABLE `goal_templates` ADD COLUMN `is_fixed` tinyint NOT NULL DEFAULT 0 AFTER `goal_type`',
  'SELECT 1'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- The one the school already keeps this way.
UPDATE `goal_templates`
SET `is_fixed` = 1, `updated_at` = NOW()
WHERE `goal_type` = 'lesson_count'
  AND `name` LIKE '%IXL%'
  AND `deleted_at` IS NULL;
