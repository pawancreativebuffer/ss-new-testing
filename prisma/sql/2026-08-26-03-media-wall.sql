-- The media wall (2026-08-26).
--
-- Two things the wall needs that the tables did not carry.
--
-- 1. `posts.published_at` — when a post reached the people it is for. A post
--    sits pending for as long as the office takes to look at it, so ordering a
--    feed by `created_at` buries a photo approved this morning under one that
--    was uploaded yesterday and approved before it. Nullable: a pending post
--    has not been published, and the feed falls back to `created_at` for the
--    rows below, so nothing about today's ordering changes.
--
--    The backfill gives every already-approved post its creation time. The
--    real approval time was never recorded, and inventing one would be worse
--    than a time that is at least true about the post.
--
-- 2. `post_views` — one row per person per post, so the school can be told how
--    many people a photo actually reached, not only how many times it was
--    scrolled past. `view_count` carries the repeats; the row itself is the
--    reach. The unique key is what keeps it one row.
--
-- A post with `kid_id` NULL is a school-wide post — that is the whole of the
-- visibility model, and it needs no column: the legacy app filters on
-- `kid_id`, so those posts are simply invisible to it, which is what we want.
--
-- Run this against production before deploying the code that expects it.

ALTER TABLE posts ADD COLUMN published_at TIMESTAMP NULL DEFAULT NULL;

UPDATE posts
   SET published_at = created_at
 WHERE status = 1
   AND published_at IS NULL;

CREATE TABLE post_views (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  post_id       BIGINT UNSIGNED NOT NULL,
  user_id       BIGINT UNSIGNED NOT NULL,
  view_count    INT UNSIGNED NOT NULL DEFAULT 1,
  first_seen_at TIMESTAMP NULL DEFAULT NULL,
  last_seen_at  TIMESTAMP NULL DEFAULT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY post_views_post_user_unique (post_id, user_id),
  KEY post_views_post_id_index (post_id),
  KEY post_views_last_seen_index (last_seen_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
