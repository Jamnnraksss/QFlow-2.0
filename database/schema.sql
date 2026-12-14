-- QFlow 2.0 Fresh database, ONLY for NEW installations.
-- If you have existing tickets, import upgrade_phase3.sql instead!
CREATE DATABASE IF NOT EXISTS qflow2 CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE qflow2;
CREATE TABLE IF NOT EXISTS services (
 id INT AUTO_INCREMENT PRIMARY KEY,
 name VARCHAR(120) NOT NULL UNIQUE,
 avg_service_minutes SMALLINT UNSIGNED NOT NULL DEFAULT 5,
 active BOOLEAN NOT NULL DEFAULT TRUE
);
CREATE TABLE IF NOT EXISTS counters (
 id INT AUTO_INCREMENT PRIMARY KEY,
 label VARCHAR(60) NOT NULL UNIQUE,
 active BOOLEAN NOT NULL DEFAULT TRUE
);
CREATE TABLE IF NOT EXISTS service_levels (
 service_id INT NOT NULL,
 education_level VARCHAR(20) NOT NULL,
 PRIMARY KEY(service_id,education_level),
 FOREIGN KEY (service_id) REFERENCES services(id)
);
CREATE TABLE IF NOT EXISTS tickets (
 id BIGINT AUTO_INCREMENT PRIMARY KEY,
 ticket_number VARCHAR(25) UNIQUE,
 service_id INT NOT NULL,
 priority_type ENUM('Regular','Senior Citizen','PWD','Pregnant','Other Priority Group') NOT NULL DEFAULT 'Regular',
 priority_reason VARCHAR(160) NULL,
 requester_type VARCHAR(20) NOT NULL DEFAULT 'student',
 education_level VARCHAR(20) NOT NULL DEFAULT 'senior_high',
 window_id INT NOT NULL,
 cancel_token_hash CHAR(64) NULL,
 status ENUM('waiting','serving','completed','cancelled','no_show') NOT NULL DEFAULT 'waiting',
 counter_id INT NULL,
 created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 called_at DATETIME NULL,
 completed_at DATETIME NULL,
 cancelled_at DATETIME NULL,
 no_show_at DATETIME NULL,
 FOREIGN KEY (service_id) REFERENCES services(id),
 FOREIGN KEY (counter_id) REFERENCES counters(id),
 INDEX idx_status_created(status,created_at),
 INDEX idx_counter_status(counter_id,status),
 INDEX idx_window_status(window_id,status)
);
INSERT IGNORE INTO counters(id,label) VALUES
 (1,'Window 1 - Elementary / Junior High'),
 (2,'Window 2 - College'),
 (3,'Window 3 - Senior High');
-- Temporary demonstration services, not the official Registrar service list.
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
