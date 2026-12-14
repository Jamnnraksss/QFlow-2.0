-- Run this ONCE after importing the original Phase 1 schema.
-- Safe to run again: it checks for the column before adding it.
-- Existing tickets, staff data, and original qflow_db are not changed.
USE qflow2;
SET @existing_column := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'services'
    AND COLUMN_NAME = 'avg_service_minutes'
);
SET @statement := IF(
  @existing_column = 0,
  'ALTER TABLE services ADD COLUMN avg_service_minutes SMALLINT UNSIGNED NOT NULL DEFAULT 5',
  'SELECT ''Average service time column already exists'' AS info'
);
PREPARE s FROM @statement;
EXECUTE s;
DEALLOCATE PREPARE s;

-- The default is just 5 MINUTES, used for demo testing.
-- Update these averages after the Registrar shares its official service data.
SELECT id, name, avg_service_minutes FROM services ORDER BY id;
