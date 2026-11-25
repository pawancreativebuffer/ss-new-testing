-- Soft delete everywhere (2026-08-25).
--
-- Four tables carried real records but had no way to mark one deleted, so the
-- only way to remove a row was to erase it. Nullable column, no default and no
-- backfill: every existing row reads as "not deleted", and the legacy Laravel
-- models pick it up through SoftDeletes without a change.
--
-- Run this against production before deploying the code that expects it.

ALTER TABLE post_comments             ADD COLUMN deleted_at TIMESTAMP NULL DEFAULT NULL;
ALTER TABLE kid_task                  ADD COLUMN deleted_at TIMESTAMP NULL DEFAULT NULL;
ALTER TABLE kid_parents               ADD COLUMN deleted_at TIMESTAMP NULL DEFAULT NULL;
ALTER TABLE teacher_shift_assignments ADD COLUMN deleted_at TIMESTAMP NULL DEFAULT NULL;
