-- Migration: widen users.role from VARCHAR(20) to VARCHAR(40) (MariaDB 10.4+, idempotent)
--
-- The earned combined role "Student & Service provider" (ROLE_BOTH) is 26 characters long,
-- which exceeded the original VARCHAR(20) column width and caused automatic role evaluation
-- to defer writes to prevent truncation.
--
-- Preserves the existing NOT NULL constraint, DEFAULT 'student', character set/collation,
-- indexes, and every existing stored role value verbatim.

ALTER TABLE `users`
  MODIFY COLUMN `role` varchar(40) NOT NULL DEFAULT 'student';
