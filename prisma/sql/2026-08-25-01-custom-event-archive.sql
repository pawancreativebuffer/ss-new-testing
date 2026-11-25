-- Deleting a custom event, as distinct from deactivating it (2026-08-25).
--
-- `deleted_at` on this table means "deactivated": the type leaves the calendar
-- legend but stays visible in the Inactive tab, where it can be switched back
-- on. Deleting is the step after that — the type leaves the app entirely,
-- Inactive tab included — and it still must not erase the row, because past
-- calendars are marked with its slug.
--
-- Run this against production before deploying the code that expects it.

ALTER TABLE custom_calendar_events ADD COLUMN archived_at TIMESTAMP NULL DEFAULT NULL;
