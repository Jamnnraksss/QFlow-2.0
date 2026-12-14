-- Run ONCE on the existing qflow2 database, after Phase 3.
-- Does not delete or modify tickets, counters, or services.
USE qflow2;
-- Phase 4: Staff credentials are stored independently of queue tickets.
CREATE TABLE IF NOT EXISTS staff_accounts (
 id INT AUTO_INCREMENT PRIMARY KEY,
 username VARCHAR(60) NOT NULL UNIQUE,
 password_hash VARCHAR(100) NOT NULL,
 recovery_code_hash CHAR(64) NULL,
 auth_version INT UNSIGNED NOT NULL DEFAULT 0,
 active BOOLEAN NOT NULL DEFAULT TRUE,
 password_updated_at DATETIME NULL
);
SELECT 'Phase 4 staff account table ready' AS message;
