-- A document's recipient row remembers which child it was about.
--
-- The office picks children when it sends a form; the server turned them into
-- the parents' user ids and kept nothing else, so a family with two children
-- was given two identical-looking rows and no way to tell whose form was
-- whose. Nullable on purpose: every row already on file stays as it is, and
-- those are shown to the family whatever child they are looking at.
ALTER TABLE `document_users`
  ADD COLUMN `kid_id` BIGINT NULL AFTER `send_user_id`;

CREATE INDEX `document_users_kid_id_index` ON `document_users` (`kid_id`);
