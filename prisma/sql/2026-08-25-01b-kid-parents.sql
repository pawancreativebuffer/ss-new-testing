-- The table a child's parents are linked through.
--
-- Every screen that asks "whose child is this?" reads it, and it was never
-- written down as a change: it was made by hand on the development database,
-- so the production one, a copy of the Laravel schema, never had it. The first
-- deploy against production stopped at `02-soft-delete-columns`, which adds a
-- column to it, and the portal did not start.
--
-- Created empty. Children enrolled under Laravel keep their first parent in
-- `kids.parent_id` and the second in `kid_second_parents`, which is how they
-- are read on development as well — only parents added through the portal are
-- written here. The old app never reads this table, so it changes nothing there.
--
-- Named to sort after `01` and before `02`, so a database that has run `01`
-- and stopped picks this up next. Where the table already exists this does
-- nothing.
CREATE TABLE IF NOT EXISTS `kid_parents` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `kid_id` bigint unsigned NOT NULL,
  `parent_user_id` bigint unsigned NOT NULL,
  `relationship` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `is_primary` tinyint NOT NULL DEFAULT '0',
  `parent_priority` int DEFAULT NULL,
  `address` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `kid_parents_kid_id_index` (`kid_id`),
  KEY `kid_parents_parent_user_id_index` (`parent_user_id`),
  CONSTRAINT `kid_parents_kid_id_foreign` FOREIGN KEY (`kid_id`) REFERENCES `kids` (`id`) ON DELETE CASCADE,
  CONSTRAINT `kid_parents_parent_user_id_foreign` FOREIGN KEY (`parent_user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
