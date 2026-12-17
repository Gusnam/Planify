-- Migration: Google & Microsoft OAuth 2.0 / OIDC external identities + legal consent (MariaDB 10.4+, additive, idempotent)
--
-- Supports external identity linking without storing fake passwords or auto-linking by email:
--   1. Allows users.password_hash to be NULL for OAuth-only accounts (AuthController rejects NULL hashes on password login).
--   2. Records explicit Terms & Privacy consent timestamp and policy version on users.
--   3. Creates user_identities linking each (provider, provider_subject) uniquely to one local Planify user.
--
-- Rollback notes:
--   - DROP TABLE IF EXISTS user_identities;
--   - ALTER TABLE users DROP COLUMN IF EXISTS privacy_version, DROP COLUMN IF EXISTS terms_accepted_at;
--   - WARNING: Reverting users.password_hash back to NOT NULL is UNSAFE if any OAuth-only account has password_hash IS NULL.

ALTER TABLE `users`
  MODIFY COLUMN `password_hash` varchar(255) DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS `terms_accepted_at` datetime DEFAULT NULL AFTER `last_seen`,
  ADD COLUMN IF NOT EXISTS `privacy_version` varchar(20) DEFAULT NULL AFTER `terms_accepted_at`;

CREATE TABLE IF NOT EXISTS `user_identities` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `user_id` int(11) NOT NULL,
  `provider` varchar(32) NOT NULL,
  `provider_subject` varchar(255) NOT NULL,
  `provider_email` varchar(150) DEFAULT NULL,
  `linked_at` datetime NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_user_identities_provider_sub` (`provider`, `provider_subject`),
  KEY `idx_user_identities_user` (`user_id`),
  CONSTRAINT `fk_user_identities_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
