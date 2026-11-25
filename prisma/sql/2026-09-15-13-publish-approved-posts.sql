-- Posts that were approved but never published.
--
-- The wall is ordered by `published_at`: it is the moment a post reached
-- anybody, and a post waiting for the office has not reached them. Approving
-- one from the post itself set it; approving a child's whole pile from Daily
-- Activity did not, so those posts were marked approved and then sorted below
-- every post that carried a date — the office approved a photograph and it
-- appeared nowhere near the top of the wall, which reads exactly like an
-- approval that did not happen.
--
-- The code sets it from now on. These are the ones already on file: they are
-- published as of the moment they were approved, which is the closest thing
-- recorded, rather than backdated to when they were uploaded — the wall should
-- show them where a reader would look for them.
UPDATE `posts`
   SET `published_at` = COALESCE(`updated_at`, `created_at`)
 WHERE `status` = 1
   AND `published_at` IS NULL
   AND `deleted_at` IS NULL;
