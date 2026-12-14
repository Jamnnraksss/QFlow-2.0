-- QFlow Phase 5 / Part 2: optional Android push notifications.
-- Safe upgrade for an EXISTING qflow2 database. No tickets are deleted.
-- Export/backup qflow2 before importing any migration.
USE qflow2;
SET @qflow_stmt := IF((SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='tickets'
    AND COLUMN_NAME='push_token')=0,
  'ALTER TABLE tickets ADD COLUMN push_token VARCHAR(256) NULL', 'SELECT 1');
PREPARE qflow_migration FROM @qflow_stmt;
EXECUTE qflow_migration;
DEALLOCATE PREPARE qflow_migration;
SELECT 'QFlow Phase 5 notification migration complete' AS message;
