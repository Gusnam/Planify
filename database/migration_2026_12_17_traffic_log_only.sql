-- Migration: add traffic_log table only (MariaDB 10.4+, safe additive replacement)
--
-- Replaces the table-creation portion of migration_2026_12_11_creator_traffic.sql
-- WITHOUT executing its unsafe UPDATE/INSERT statements against existing user accounts
-- (emails, usernames, or password hashes).
--
-- Required by models/Traffic.php and public/traffic.php (Creator dashboard analytics).

CREATE TABLE IF NOT EXISTS `traffic_log` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `path` varchar(191) NOT NULL,
  `user_id` int(11) DEFAULT NULL,
  `role` varchar(50) DEFAULT NULL,
  `visitor` varchar(64) NOT NULL,
  `created_at` datetime NOT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_traffic_created` (`created_at`),
  KEY `idx_traffic_visitor` (`visitor`, `created_at`),
  KEY `idx_traffic_path` (`path`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
