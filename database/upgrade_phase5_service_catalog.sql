-- QFlow 2.0 Phase 5 Part 5: role for service catalog management.
-- Apply to the EXISTING qflow2 database AFTER Phase 4 database upgrade.
-- Does not delete tickets, services, or current staff logins.
USE qflow2;
SET @qflow_role_sql := IF(
  (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE()
   AND TABLE_NAME='staff_accounts' AND COLUMN_NAME='role')=0,
  'ALTER TABLE staff_accounts ADD COLUMN role VARCHAR(12) NOT NULL DEFAULT ''staff''',
  'SELECT ''staff_accounts.role already exists'' AS info'
);
PREPARE qflow_role_stmt FROM @qflow_role_sql;
EXECUTE qflow_role_stmt;
DEALLOCATE PREPARE qflow_role_stmt;
-- All existing accounts remain normal staff until explicitly promoted
-- via: node scripts/staff-admin.js promote <username>
