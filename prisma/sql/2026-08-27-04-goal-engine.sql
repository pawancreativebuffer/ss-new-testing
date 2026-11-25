-- Goal & Assessment engine — one configurable module for every kind of goal.
--
-- Deliberately alongside the legacy `skills` / `tasks` / `kids_assessments`
-- tables, which the old portal and the old phone app still write to. Nothing
-- here touches them; when those apps are retired, they can be dropped.
--
-- What is NOT here, on purpose: weekly periods and days. A goal due in a year
-- would need a row per week per student, kept in step with every date change.
-- A week is a calculation over the entries that exist, so it is calculated.

-- A reusable definition. Never holds a student, a target date, or a name.
CREATE TABLE IF NOT EXISTS `goal_templates` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `name` varchar(255) NOT NULL,
  -- `lesson_count` counts things done (IXL lessons); `prompt_skill` scores how
  -- much help each attempt needed.
  `goal_type` varchar(32) NOT NULL DEFAULT 'lesson_count',
  -- Bumped whenever the items change, so an assignment made last term keeps
  -- reading the way it was written.
  `version` int unsigned NOT NULL DEFAULT '1',
  -- "{student} will be able to complete {target} {unit} by {due}".
  `statement_template` text,
  `target_default` int unsigned DEFAULT NULL,
  `unit` varchar(64) DEFAULT NULL,
  `frequency` varchar(16) NOT NULL DEFAULT 'weekly',
  -- Per cent at or above which a week counts as mastered.
  `mastery_threshold` tinyint unsigned NOT NULL DEFAULT '80',
  `status` tinyint NOT NULL DEFAULT '1',
  `created_by` bigint unsigned DEFAULT NULL,
  `updated_by` bigint unsigned DEFAULT NULL,
  `deleted_by` bigint unsigned DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  `deleted_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `goal_templates_status_index` (`status`),
  KEY `goal_templates_deleted_index` (`deleted_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- What a teacher records under a template. One row per skill / question / task.
CREATE TABLE IF NOT EXISTS `goal_template_items` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `template_id` bigint unsigned NOT NULL,
  `template_version` int unsigned NOT NULL DEFAULT '1',
  `title` varchar(255) NOT NULL,
  -- `prompt_attempts` = n attempts, each scored by prompt level.
  -- `number` / `text` = a single value (a grade, a lesson name).
  `input_type` varchar(32) NOT NULL DEFAULT 'prompt_attempts',
  -- How many attempts this item asks for. Set per item, not per template.
  `attempts` tinyint unsigned NOT NULL DEFAULT '3',
  -- Extra values recorded beside the attempts: [{"key":"lesson","label":"Lesson","type":"text"}]
  `extra_fields` json DEFAULT NULL,
  `sort_order` int NOT NULL DEFAULT '0',
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  `deleted_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `goal_template_items_template_index` (`template_id`,`template_version`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- A template given to one child: their target, their dates, their statement.
CREATE TABLE IF NOT EXISTS `student_goals` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `kid_id` bigint unsigned NOT NULL,
  `template_id` bigint unsigned NOT NULL,
  -- Pinned: editing the template later cannot rewrite this child's history.
  `template_version` int unsigned NOT NULL DEFAULT '1',
  `target` int unsigned DEFAULT NULL,
  `unit` varchar(64) DEFAULT NULL,
  `start_date` date NOT NULL,
  `due_date` date DEFAULT NULL,
  -- Set only when somebody writes the sentence by hand; otherwise generated.
  `statement_override` text,
  -- 1 = active, 2 = completed, 0 = stopped.
  `status` tinyint NOT NULL DEFAULT '1',
  `assigned_by` bigint unsigned DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  `deleted_at` timestamp NULL DEFAULT NULL,
  `deleted_by` bigint unsigned DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `student_goals_kid_index` (`kid_id`,`status`),
  KEY `student_goals_template_index` (`template_id`),
  KEY `student_goals_due_index` (`due_date`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- One row per attempt, or per extra value. Never overwritten in place, so any
-- number the school reads can be worked out again from what was recorded.
CREATE TABLE IF NOT EXISTS `goal_entries` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `student_goal_id` bigint unsigned NOT NULL,
  `item_id` bigint unsigned DEFAULT NULL,
  `entry_date` date NOT NULL,
  -- 1..n for attempts; 0 for an extra value such as the day's lesson name.
  `attempt_no` tinyint unsigned NOT NULL DEFAULT '1',
  `prompt_code` varchar(8) DEFAULT NULL,
  `number_value` decimal(10,2) DEFAULT NULL,
  `text_value` varchar(255) DEFAULT NULL,
  `field_key` varchar(64) DEFAULT NULL,
  `recorded_by` bigint unsigned DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  `deleted_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `goal_entries_goal_date_index` (`student_goal_id`,`entry_date`),
  KEY `goal_entries_item_index` (`item_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- How much help each prompt level means, as a score out of 100. In a table
-- rather than in code: a school that adds a level should not need a release.
CREATE TABLE IF NOT EXISTS `goal_prompt_levels` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `code` varchar(8) NOT NULL,
  `label` varchar(64) NOT NULL,
  `score` tinyint unsigned NOT NULL,
  `sort_order` int NOT NULL DEFAULT '0',
  `status` tinyint NOT NULL DEFAULT '1',
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  `deleted_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `goal_prompt_levels_code_unique` (`code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO `goal_prompt_levels` (`code`,`label`,`score`,`sort_order`,`created_at`,`updated_at`)
VALUES
  ('IND','Independent',100,1,NOW(),NOW()),
  ('GP','Gestural Prompt',80,2,NOW(),NOW()),
  ('VP','Verbal Prompt',60,3,NOW(),NOW()),
  ('PP','Physical Prompt',40,4,NOW(),NOW()),
  ('FP','Full Physical Prompt',20,5,NOW(),NOW())
ON DUPLICATE KEY UPDATE `label`=VALUES(`label`), `score`=VALUES(`score`), `sort_order`=VALUES(`sort_order`);
