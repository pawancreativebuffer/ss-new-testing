-- An incident's note is long text.
--
-- The old app widened it from VARCHAR(255) to LONGTEXT on production, and
-- notes longer than 255 characters are already on file. This brings every
-- other database to the same column; on production it changes nothing.
ALTER TABLE `incidents`
  MODIFY `note` LONGTEXT NULL;
