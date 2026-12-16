-- Distinct names differing only in case exist in PostgreSQL. Preserve their IDs and foreign keys.
ALTER TABLE `Venue` MODIFY `name` VARCHAR(350) COLLATE utf8mb4_bin NOT NULL;
