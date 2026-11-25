-- Roles that are records, not numbers.
--
-- Until now a role was `users.role` (1–7) and what it could do lived in code.
-- These tables let the office write its own roles — each with a level per
-- screen (none / read / write / admin) and the children it is about — and
-- assign them to people, per centre and for a period.
--
-- The Laravel tables `roles`, `permissions`, `model_has_roles` are left alone:
-- the old dashboard still reads them.
--
-- The three built-in roles are seeded with what each kind of account can do in
-- the app today, so nothing changes for anybody until a custom role is
-- assigned. `legacy_role` ties a built-in role to its `users.role` number.
-- School admin is the top of the app; the legacy Admin (role 1) is not here.

CREATE TABLE `rbac_roles` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `org_id` BIGINT UNSIGNED NULL,
  `system_key` VARCHAR(32) NULL,
  `legacy_role` TINYINT UNSIGNED NULL,
  `name` VARCHAR(100) NOT NULL,
  `description` VARCHAR(255) NULL,
  `scope` VARCHAR(16) NOT NULL DEFAULT 'none',
  `is_system` TINYINT(1) NOT NULL DEFAULT 0,
  `created_by` BIGINT UNSIGNED NULL,
  `updated_by` BIGINT UNSIGNED NULL,
  `deleted_by` BIGINT UNSIGNED NULL,
  `created_at` TIMESTAMP NULL,
  `updated_at` TIMESTAMP NULL,
  `deleted_at` TIMESTAMP NULL,
  PRIMARY KEY (`id`),
  KEY `rbac_roles_org_index` (`org_id`, `deleted_at`),
  KEY `rbac_roles_legacy_index` (`legacy_role`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `rbac_role_access` (
  `role_id` BIGINT UNSIGNED NOT NULL,
  `module` VARCHAR(48) NOT NULL,
  `level` VARCHAR(8) NOT NULL,
  -- NULL: the role's own scope. Set when one screen reaches further or less
  -- far than the rest of the role.
  `scope` VARCHAR(16) NULL,
  PRIMARY KEY (`role_id`, `module`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `rbac_user_roles` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` BIGINT UNSIGNED NOT NULL,
  `role_id` BIGINT UNSIGNED NOT NULL,
  -- NULL: every centre.
  `center_id` BIGINT UNSIGNED NULL,
  `starts_on` DATE NULL,
  `ends_on` DATE NULL,
  `assigned_by` BIGINT UNSIGNED NULL,
  `deleted_by` BIGINT UNSIGNED NULL,
  `created_at` TIMESTAMP NULL,
  `updated_at` TIMESTAMP NULL,
  `deleted_at` TIMESTAMP NULL,
  PRIMARY KEY (`id`),
  KEY `rbac_user_roles_user_index` (`user_id`, `deleted_at`),
  KEY `rbac_user_roles_role_index` (`role_id`, `deleted_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- IGNORE: rows already seeded are left as they are, so the file can run again.
INSERT IGNORE INTO `rbac_roles`
  (`id`, `system_key`, `legacy_role`, `name`, `description`, `scope`, `is_system`, `created_at`, `updated_at`)
VALUES
  (2, 'school_admin', 5, 'School admin', 'Runs the school: everything, everywhere.', 'all', 1, NOW(), NOW()),
  (3, 'staff', 2, 'Staff', 'Their own rooms: records the day, reads the rest.', 'rooms', 1, NOW(), NOW()),
  (4, 'parent', 7, 'Parent', 'Their own children, in the app.', 'own_children', 1, NOW(), NOW());

INSERT IGNORE INTO `rbac_role_access` (`role_id`, `module`, `level`) VALUES
  (2, 'dashboard', 'admin'),
  (2, 'students', 'admin'),
  (2, 'student_health', 'admin'),
  (2, 'parents', 'admin'),
  (2, 'student_attendance', 'admin'),
  (2, 'staff', 'admin'),
  (2, 'staff_attendance', 'admin'),
  (2, 'payroll', 'admin'),
  (2, 'shifts', 'admin'),
  (2, 'messages', 'admin'),
  (2, 'media', 'admin'),
  (2, 'daily_activity', 'admin'),
  (2, 'notes', 'admin'),
  (2, 'campaigns', 'admin'),
  (2, 'seizures', 'admin'),
  (2, 'incidents', 'admin'),
  (2, 'rooms', 'admin'),
  (2, 'documents', 'admin'),
  (2, 'questionnaire', 'admin'),
  (2, 'goal_week', 'admin'),
  (2, 'goal_assessments', 'admin'),
  (2, 'goal_setup', 'admin'),
  (2, 'calendar', 'admin'),
  (2, 'custom_events', 'admin'),
  (2, 'logs', 'admin'),
  (2, 'fundraising', 'admin'),
  (2, 'jobs', 'admin'),
  (3, 'dashboard', 'read'),
  (3, 'students', 'read'),
  (3, 'student_health', 'write'),
  (3, 'student_attendance', 'write'),
  (3, 'messages', 'write'),
  (3, 'media', 'write'),
  (3, 'daily_activity', 'read'),
  (3, 'notes', 'write'),
  (3, 'campaigns', 'read'),
  (3, 'seizures', 'write'),
  (3, 'incidents', 'write'),
  (3, 'documents', 'write'),
  (3, 'questionnaire', 'read'),
  (3, 'goal_week', 'write'),
  (3, 'goal_assessments', 'read'),
  (3, 'calendar', 'read'),
  (4, 'dashboard', 'read'),
  (4, 'messages', 'write'),
  (4, 'media', 'read'),
  (4, 'seizures', 'read'),
  (4, 'incidents', 'read'),
  (4, 'documents', 'write'),
  (4, 'notes', 'read'),
  (4, 'goal_week', 'read'),
  (4, 'goal_assessments', 'read'),
  (4, 'calendar', 'read');
