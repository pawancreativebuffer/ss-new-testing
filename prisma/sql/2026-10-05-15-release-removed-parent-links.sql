-- Parents taken off a child who still hold the child.
--
-- A family lives in two tables: the portal writes `kid_second_parents`, and the
-- parent app signs in against `kid_parents`, which the legacy portal wrote.
-- Removing a parent only ever marked the first of those, so the parent left the
-- office's screen and kept the child in their own app — still listed as theirs,
-- still sent the notes, the documents and the incident reports. For records
-- about children that is not a stale row; it is somebody reading what is no
-- longer theirs to read.
--
-- The code closes both from now on. This is what is already on file: a live
-- `kid_parents` link whose guardian row for the same child is gone, and who has
-- no other live guardian row for that child. Marked, not erased, as everything
-- here is — the history of who used to be on the record stays readable.
UPDATE `kid_parents` AS `p`
  JOIN `kid_second_parents` AS `g`
    ON `g`.`kid_id` = `p`.`kid_id`
   AND `g`.`user_id` = `p`.`parent_user_id`
   AND `g`.`deleted_at` IS NOT NULL
   SET `p`.`deleted_at` = NOW()
 WHERE `p`.`deleted_at` IS NULL
   AND NOT EXISTS (
         SELECT 1
           FROM `kid_second_parents` AS `live`
          WHERE `live`.`kid_id` = `p`.`kid_id`
            AND `live`.`user_id` = `p`.`parent_user_id`
            AND `live`.`deleted_at` IS NULL
       );
