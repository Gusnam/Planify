-- Migration: add schema_migrations tracking table (MariaDB 10.4+, additive, idempotent)
--
-- Tracks applied database migrations by filename and SHA-256 checksum to prevent
-- duplicate execution and make schema drift auditable across environments.

CREATE TABLE IF NOT EXISTS `schema_migrations` (
  `migration` varchar(191) NOT NULL,
  `checksum` char(64) NOT NULL,
  `status` varchar(20) NOT NULL DEFAULT 'applied',
  `applied_at` datetime NOT NULL DEFAULT current_timestamp(),
  `notes` varchar(255) DEFAULT NULL,
  PRIMARY KEY (`migration`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
