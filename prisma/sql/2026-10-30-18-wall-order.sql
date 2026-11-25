-- The moment a post belongs on the wall: when it was published, or, when
-- nothing says so, when it was uploaded.
--
-- The wall was ordered by `published_at` alone. The old app approves posts
-- without setting it, and MySQL puts NULL below every date — so a photograph
-- approved there yesterday sat at the very end of the wall, after thousands of
-- older posts, and read as missing. Generated, so no writer has to remember it
-- and the old app's inserts are untouched; indexed, because the wall sorts on
-- it for every page.
ALTER TABLE `posts`
  ADD COLUMN `wall_at` TIMESTAMP GENERATED ALWAYS AS (COALESCE(`published_at`, `created_at`)) VIRTUAL;

CREATE INDEX `posts_wall_at_index` ON `posts` (`wall_at`);
