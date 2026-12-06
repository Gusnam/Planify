-- Migration: bring the live database up to the schema shipped in planify.sql
--
-- The profile/schema commit (bd7b558) added three tables and three services
-- columns that were never applied to this database, so Tier 1 could not
-- persist availability. Everything here is additive and mirrors planify.sql
-- exactly — this file exists so the drift is reproducible, not because the
-- schema itself changed.

ALTER TABLE `services`
  ADD COLUMN IF NOT EXISTS `price_mode` varchar(20) NOT NULL DEFAULT 'fixed' AFTER `price`,
  ADD COLUMN IF NOT EXISTS `approval_mode` varchar(20) NOT NULL DEFAULT 'manual' AFTER `Date_created_Provider`,
  ADD COLUMN IF NOT EXISTS `meeting_type` varchar(20) NOT NULL DEFAULT 'online' AFTER `approval_mode`;

ALTER TABLE `services`
  ADD CONSTRAINT `chk_service_price_mode` CHECK (`price_mode` IN ('fixed', 'negotiable'));

-- day_of_week: 0 = Sunday .. 6 = Saturday (JavaScript Date.getDay()).
CREATE TABLE IF NOT EXISTS `provider_availability` (
  `id` int(11) NOT NULL,
  `provider_id` int(11) NOT NULL,
  `day_of_week` tinyint(4) NOT NULL,
  `start_time` time NOT NULL,
  `end_time` time NOT NULL,
  `is_active` tinyint(1) NOT NULL DEFAULT 1,
  `created_at` datetime NOT NULL DEFAULT current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

ALTER TABLE `provider_availability`
  ADD PRIMARY KEY (`id`),
  ADD KEY `idx_availability_provider_day` (`provider_id`,`day_of_week`);

ALTER TABLE `provider_availability`
  MODIFY `id` int(11) NOT NULL AUTO_INCREMENT;

ALTER TABLE `provider_availability`
  ADD CONSTRAINT `fk_availability_provider` FOREIGN KEY (`provider_id`) REFERENCES `users` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT `chk_availability_day` CHECK (`day_of_week` BETWEEN 0 AND 6),
  ADD CONSTRAINT `chk_availability_time` CHECK (`start_time` < `end_time`);

CREATE TABLE IF NOT EXISTS `provider_unavailability` (
  `id` int(11) NOT NULL,
  `provider_id` int(11) NOT NULL,
  `start_datetime` datetime NOT NULL,
  `end_datetime` datetime NOT NULL,
  `reason` varchar(255) DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

ALTER TABLE `provider_unavailability`
  ADD PRIMARY KEY (`id`),
  ADD KEY `idx_unavailability_provider` (`provider_id`);

ALTER TABLE `provider_unavailability`
  MODIFY `id` int(11) NOT NULL AUTO_INCREMENT;

ALTER TABLE `provider_unavailability`
  ADD CONSTRAINT `fk_unavailability_provider` FOREIGN KEY (`provider_id`) REFERENCES `users` (`id`) ON UPDATE CASCADE;

CREATE TABLE IF NOT EXISTS `service_sessions` (
  `id` int(11) NOT NULL,
  `service_id` int(11) NOT NULL,
  `session_type` varchar(20) NOT NULL DEFAULT 'individual',
  `session_datetime` datetime NOT NULL,
  `end_datetime` datetime NOT NULL,
  `creation_source` varchar(20) NOT NULL,
  `capacity` int(11) DEFAULT NULL,
  `pricing_mode` varchar(20) NOT NULL,
  `price` decimal(10,2) NOT NULL,
  `price_mode` varchar(20) NOT NULL DEFAULT 'fixed',
  `cancellation_deadline` datetime NOT NULL,
  `status` varchar(20) NOT NULL DEFAULT 'scheduled',
  `created_at` datetime NOT NULL DEFAULT current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

ALTER TABLE `service_sessions`
  ADD PRIMARY KEY (`id`),
  ADD UNIQUE KEY `uq_service_session_start` (`service_id`,`session_datetime`),
  ADD KEY `idx_sessions_service` (`service_id`);

ALTER TABLE `service_sessions`
  MODIFY `id` int(11) NOT NULL AUTO_INCREMENT;

ALTER TABLE `service_sessions`
  ADD CONSTRAINT `fk_sessions_service` FOREIGN KEY (`service_id`) REFERENCES `services` (`id`) ON UPDATE CASCADE,
  ADD CONSTRAINT `chk_session_type` CHECK (`session_type` IN ('individual', 'group')),
  ADD CONSTRAINT `chk_session_capacity_type` CHECK ((`session_type` = 'individual' AND `capacity` = 1) OR (`session_type` = 'group' AND (`capacity` > 0 OR `capacity` IS NULL))),
  ADD CONSTRAINT `chk_session_capacity` CHECK (`capacity` > 0 OR `capacity` IS NULL),
  ADD CONSTRAINT `chk_session_price` CHECK (`price` >= 0),
  ADD CONSTRAINT `chk_session_times` CHECK (`end_datetime` > `session_datetime`),
  ADD CONSTRAINT `chk_session_source` CHECK (`creation_source` IN ('automatic', 'manual')),
  ADD CONSTRAINT `chk_session_pricing` CHECK (`pricing_mode` IN ('per_student', 'per_group'));
