-- Staff assigned to a student by name, beside the student's room.
--
-- A room says which class a child sits in. This says who else works with
-- them — a speech or occupational therapist, say — and it is what a role's
-- "Students assigned to them" scope reads. A child may have several, a member
-- of staff many. A row is never erased: taking someone off a child marks it.
CREATE TABLE `kid_staff_assignments` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `kid_id` BIGINT UNSIGNED NOT NULL,
  -- The staff member's login (`users.id`), which is what a role is held by.
  `user_id` BIGINT UNSIGNED NOT NULL,
  -- NULL: every centre.
  `center_id` BIGINT UNSIGNED NULL,
  `assigned_by` BIGINT UNSIGNED NULL,
  `deleted_by` BIGINT UNSIGNED NULL,
  `created_at` TIMESTAMP NULL,
  `updated_at` TIMESTAMP NULL,
  `deleted_at` TIMESTAMP NULL,
  PRIMARY KEY (`id`),
  KEY `kid_staff_assignments_user_index` (`user_id`, `deleted_at`),
  KEY `kid_staff_assignments_kid_index` (`kid_id`, `deleted_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
