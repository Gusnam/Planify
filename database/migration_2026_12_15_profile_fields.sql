-- Migration: add expanded public-profile columns to users (MariaDB 10.4+, additive, idempotent)
--
-- Records the 10 profile columns required by models/User.php and
-- controllers/UserController.php that were absent from the base planify.sql export.
-- Preserves all existing user rows, roles, timezones, and university fields.

ALTER TABLE `users`
  ADD COLUMN IF NOT EXISTS `pronouns` varchar(50) DEFAULT NULL AFTER `bio`,
  ADD COLUMN IF NOT EXISTS `company` varchar(100) DEFAULT NULL AFTER `pronouns`,
  ADD COLUMN IF NOT EXISTS `location` varchar(100) DEFAULT NULL AFTER `company`,
  ADD COLUMN IF NOT EXISTS `url` varchar(255) DEFAULT NULL AFTER `location`,
  ADD COLUMN IF NOT EXISTS `public_email` varchar(150) DEFAULT NULL AFTER `url`,
  ADD COLUMN IF NOT EXISTS `social_x` varchar(255) DEFAULT NULL AFTER `public_email`,
  ADD COLUMN IF NOT EXISTS `social_linkedin` varchar(255) DEFAULT NULL AFTER `social_x`,
  ADD COLUMN IF NOT EXISTS `social_github` varchar(255) DEFAULT NULL AFTER `social_linkedin`,
  ADD COLUMN IF NOT EXISTS `avatar` mediumtext DEFAULT NULL AFTER `social_github`,
  ADD COLUMN IF NOT EXISTS `banner_style` varchar(40) DEFAULT 'aurora' AFTER `avatar`;
