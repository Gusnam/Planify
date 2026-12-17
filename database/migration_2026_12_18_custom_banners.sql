-- Migration: custom profile banner storage reference (MariaDB 10.4+, additive, idempotent)
--
-- Stores only a server-generated relative filename inside storage/uploads/banners/
-- (never large base64 strings in MySQL and never original user filenames).
-- Preserves existing users.banner_style values ('aurora', 'sunset', 'ocean', 'violet', 'mono', 'none').
--
-- Safe rollback:
--   ALTER TABLE `users` DROP COLUMN IF EXISTS `banner_path`;

ALTER TABLE `users`
  ADD COLUMN IF NOT EXISTS `banner_path` varchar(255) DEFAULT NULL AFTER `banner_style`;
