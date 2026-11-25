-- Absences that were picked up.
--
-- A day's open session was found by looking for a row with no out-time, and an
-- absence has no times at all — so on a day a child had already been marked
-- absent, the first Drop of the morning read that absence as a child already
-- here and stamped the out-time onto it. The parent was told "picked up
-- successfully", no arrival was ever written, and the real collection that
-- afternoon found nothing open and was refused as a late drop-off.
--
-- The code now requires an arrival before it will call a row open, so no more
-- of these can be written. These are the ones already on file: a row saying a
-- child who was absent left at some hour, which is not a thing that happened.
-- Clearing the out-time leaves the plain absence it always was.
--
-- Nothing is deleted, and no row that carries a real arrival is touched.
UPDATE `attendances`
   SET `outtime` = NULL,
       `picked_by_name` = NULL,
       `out_request_id` = NULL,
       `updated_at` = NOW()
 WHERE `type` = 2
   AND `deleted_at` IS NULL
   AND `intime` IS NULL
   AND `outtime` IS NOT NULL;
