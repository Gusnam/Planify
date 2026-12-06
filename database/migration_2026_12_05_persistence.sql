-- Migration: persist tasks + provider availability (live DB, additive only)
--
-- tasks: the kanban already renders a category chip and a recurring marker,
-- but the table predates both columns, so demo data could never be saved.
-- The live table was also missing `updated_at`, which planify.sql declares.
ALTER TABLE `tasks`
  ADD COLUMN `category` varchar(50) NOT NULL DEFAULT 'Study' AFTER `priority`,
  ADD COLUMN `repeat` tinyint(1) NOT NULL DEFAULT 0 AFTER `category`,
  ADD COLUMN `updated_at` datetime NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp() AFTER `Date_created_Task`;

-- One-time starter board. The flag (not "are there any rows?") is what makes
-- this safe: a user who deletes every task keeps the empty board instead of
-- having the demo data reappear on the next reload.
ALTER TABLE `users`
  ADD COLUMN `seeded_tasks` tinyint(1) NOT NULL DEFAULT 0 AFTER `last_seen`;

-- provider_availability / provider_unavailability already ship from
-- bd7b558 with their indexes and CHECK constraints:
--   day_of_week BETWEEN 0 AND 6   (0 = Sunday .. 6 = Saturday, JS getDay())
--   start_time < end_time
--   KEY idx_availability_provider_day (provider_id, day_of_week)
-- No schema change is needed for them — this migration only records the
-- convention the application code relies on.
