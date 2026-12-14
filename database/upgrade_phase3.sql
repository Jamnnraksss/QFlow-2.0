-- QFlow 2.0 Phase 3 database UPGRADE for existing qflow2 databases.
-- Run this file in phpMyAdmin on your CURRENT qflow2 database, not schema.sql.
-- Preserves existing tickets. Creates no SMS, Telegram or AI tables.
USE qflow2;

-- Add services.avg_service_minutes only if not already present.
SET @qflow_stmt := IF((SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='services' AND COLUMN_NAME='avg_service_minutes')=0,
  'ALTER TABLE services ADD COLUMN avg_service_minutes SMALLINT UNSIGNED NOT NULL DEFAULT 5', 'SELECT 1');
PREPARE qflow_migration FROM @qflow_stmt;
EXECUTE qflow_migration;
DEALLOCATE PREPARE qflow_migration;

-- Add tickets.requester_type only if not already present.
SET @qflow_stmt := IF((SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='tickets' AND COLUMN_NAME='requester_type')=0,
  'ALTER TABLE tickets ADD COLUMN requester_type VARCHAR(20) NOT NULL DEFAULT ''student''', 'SELECT 1');
PREPARE qflow_migration FROM @qflow_stmt;
EXECUTE qflow_migration;
DEALLOCATE PREPARE qflow_migration;

-- Add tickets.education_level only if not already present.
SET @qflow_stmt := IF((SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='tickets' AND COLUMN_NAME='education_level')=0,
  'ALTER TABLE tickets ADD COLUMN education_level VARCHAR(20) NOT NULL DEFAULT ''senior_high''', 'SELECT 1');
PREPARE qflow_migration FROM @qflow_stmt;
EXECUTE qflow_migration;
DEALLOCATE PREPARE qflow_migration;

-- Add tickets.window_id only if not already present.
SET @qflow_stmt := IF((SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='tickets' AND COLUMN_NAME='window_id')=0,
  'ALTER TABLE tickets ADD COLUMN window_id INT NULL', 'SELECT 1');
PREPARE qflow_migration FROM @qflow_stmt;
EXECUTE qflow_migration;
DEALLOCATE PREPARE qflow_migration;

-- Add tickets.cancel_token_hash only if not already present.
SET @qflow_stmt := IF((SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='tickets' AND COLUMN_NAME='cancel_token_hash')=0,
  'ALTER TABLE tickets ADD COLUMN cancel_token_hash CHAR(64) NULL', 'SELECT 1');
PREPARE qflow_migration FROM @qflow_stmt;
EXECUTE qflow_migration;
DEALLOCATE PREPARE qflow_migration;

-- Add tickets.cancelled_at only if not already present.
SET @qflow_stmt := IF((SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='tickets' AND COLUMN_NAME='cancelled_at')=0,
  'ALTER TABLE tickets ADD COLUMN cancelled_at DATETIME NULL', 'SELECT 1');
PREPARE qflow_migration FROM @qflow_stmt;
EXECUTE qflow_migration;
DEALLOCATE PREPARE qflow_migration;

-- Add tickets.no_show_at only if not already present.
SET @qflow_stmt := IF((SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='tickets' AND COLUMN_NAME='no_show_at')=0,
  'ALTER TABLE tickets ADD COLUMN no_show_at DATETIME NULL', 'SELECT 1');
PREPARE qflow_migration FROM @qflow_stmt;
EXECUTE qflow_migration;
DEALLOCATE PREPARE qflow_migration;

-- Allows student cancellation and staff No-show without deleting history.
ALTER TABLE tickets MODIFY COLUMN status
  ENUM('waiting','serving','completed','cancelled','no_show') NOT NULL DEFAULT 'waiting';

CREATE TABLE IF NOT EXISTS service_levels (
 service_id INT NOT NULL,
 education_level VARCHAR(20) NOT NULL,
 PRIMARY KEY(service_id,education_level),
 FOREIGN KEY (service_id) REFERENCES services(id)
);

-- Existing test tickets are preserved: serving ticket keeps its old counter;
-- other legacy tickets default to SHS/Window 3 because old tickets had no level.
UPDATE tickets SET window_id=CASE
  WHEN status='serving' AND counter_id IN (1,2,3) THEN counter_id ELSE 3 END
 WHERE window_id IS NULL;

-- Same physical windows: Window 1 covers Elementary AND Junior High.
UPDATE counters SET label='Window 1 - Elementary / Junior High',active=1 WHERE id=1;
UPDATE counters SET label='Window 2 - College',active=1 WHERE id=2;
UPDATE counters SET label='Window 3 - Senior High',active=1 WHERE id=3;

-- DEMO SERVICES ONLY: Replace/disable once the Registrar confirms its official list.
INSERT IGNORE INTO services(name,avg_service_minutes) VALUES ('Elementary - SAMPLE document request',5);
INSERT IGNORE INTO service_levels(service_id,education_level) SELECT id,'elementary' FROM services WHERE name='Elementary - SAMPLE document request';
INSERT IGNORE INTO services(name,avg_service_minutes) VALUES ('Elementary - SAMPLE general inquiry',5);
INSERT IGNORE INTO service_levels(service_id,education_level) SELECT id,'elementary' FROM services WHERE name='Elementary - SAMPLE general inquiry';
INSERT IGNORE INTO services(name,avg_service_minutes) VALUES ('Junior High - SAMPLE document request',5);
INSERT IGNORE INTO service_levels(service_id,education_level) SELECT id,'junior_high' FROM services WHERE name='Junior High - SAMPLE document request';
INSERT IGNORE INTO services(name,avg_service_minutes) VALUES ('Junior High - SAMPLE general inquiry',5);
INSERT IGNORE INTO service_levels(service_id,education_level) SELECT id,'junior_high' FROM services WHERE name='Junior High - SAMPLE general inquiry';
INSERT IGNORE INTO services(name,avg_service_minutes) VALUES ('College - SAMPLE document request',5);
INSERT IGNORE INTO service_levels(service_id,education_level) SELECT id,'college' FROM services WHERE name='College - SAMPLE document request';
INSERT IGNORE INTO services(name,avg_service_minutes) VALUES ('College - SAMPLE general inquiry',5);
INSERT IGNORE INTO service_levels(service_id,education_level) SELECT id,'college' FROM services WHERE name='College - SAMPLE general inquiry';
INSERT IGNORE INTO services(name,avg_service_minutes) VALUES ('Senior High - SAMPLE document request',5);
INSERT IGNORE INTO service_levels(service_id,education_level) SELECT id,'senior_high' FROM services WHERE name='Senior High - SAMPLE document request';
INSERT IGNORE INTO services(name,avg_service_minutes) VALUES ('Senior High - SAMPLE general inquiry',5);
INSERT IGNORE INTO service_levels(service_id,education_level) SELECT id,'senior_high' FROM services WHERE name='Senior High - SAMPLE general inquiry';

SELECT 'QFlow Phase 3 upgrade finished' AS message;
