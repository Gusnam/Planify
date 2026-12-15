-- phpMyAdmin SQL Dump
-- version 5.2.1
-- https://www.phpmyadmin.net/
--
-- Host: 127.0.0.1
-- Generation Time: Dec 09, 2026 at 10:42 AM
-- Server version: 10.4.32-MariaDB
-- PHP Version: 8.2.12

SET SQL_MODE = "NO_AUTO_VALUE_ON_ZERO";
START TRANSACTION;
SET time_zone = "+00:00";


/*!40101 SET @OLD_CHARACTER_SET_CLIENT=@@CHARACTER_SET_CLIENT */;
/*!40101 SET @OLD_CHARACTER_SET_RESULTS=@@CHARACTER_SET_RESULTS */;
/*!40101 SET @OLD_COLLATION_CONNECTION=@@COLLATION_CONNECTION */;
/*!40101 SET NAMES utf8mb4 */;

--
-- Database: `planify`
--

-- --------------------------------------------------------

--
-- Table structure for table `appointments`
--

CREATE TABLE `appointments` (
  `appointments_id` int(11) NOT NULL,
  `service_id` int(11) NOT NULL,
  `student_id` int(11) NOT NULL,
  `appointment_datetime` datetime NOT NULL,
  `status` varchar(50) NOT NULL,
  `date_created_appointment` datetime NOT NULL DEFAULT current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- --------------------------------------------------------

--
-- Table structure for table `provider_availability`
--

CREATE TABLE `provider_availability` (
  `id` int(11) NOT NULL,
  `provider_id` int(11) NOT NULL,
  `day_of_week` tinyint(4) NOT NULL,
  `start_time` time NOT NULL,
  `end_time` time NOT NULL,
  `is_active` tinyint(1) NOT NULL DEFAULT 1,
  `created_at` datetime NOT NULL DEFAULT current_timestamp()
) ;

-- --------------------------------------------------------

--
-- Table structure for table `provider_unavailability`
--

CREATE TABLE `provider_unavailability` (
  `id` int(11) NOT NULL,
  `provider_id` int(11) NOT NULL,
  `start_datetime` datetime NOT NULL,
  `end_datetime` datetime NOT NULL,
  `reason` varchar(255) DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- --------------------------------------------------------

--
-- Table structure for table `services`
--

CREATE TABLE `services` (
  `id` int(11) NOT NULL,
  `provider_id` int(11) NOT NULL,
  `title` varchar(255) NOT NULL,
  `description` text NOT NULL,
  `price` decimal(10,2) NOT NULL,
  `price_mode` varchar(20) NOT NULL DEFAULT 'fixed',
  `booking_mode` varchar(50) NOT NULL,
  `status` varchar(50) NOT NULL,
  `date_created_provider` datetime NOT NULL,
  `approval_mode` varchar(20) NOT NULL DEFAULT 'manual',
  `meeting_type` varchar(20) NOT NULL DEFAULT 'online'
) ;

-- --------------------------------------------------------

--
-- Table structure for table `service_sessions`
--

CREATE TABLE `service_sessions` (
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
) ;

-- --------------------------------------------------------

--
-- Table structure for table `tasks`
--

CREATE TABLE `tasks` (
  `id` int(11) NOT NULL,
  `user_id` int(11) NOT NULL,
  `title` varchar(255) NOT NULL,
  `description` text NOT NULL,
  `status` varchar(50) NOT NULL,
  `priority` varchar(20) NOT NULL,
  `category` varchar(50) NOT NULL DEFAULT 'Study',
  `repeat` tinyint(1) NOT NULL DEFAULT 0,
  `due_date` datetime NOT NULL,
  `date_created_task` datetime NOT NULL DEFAULT current_timestamp(),
  `updated_at` datetime NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- --------------------------------------------------------

--
-- Table structure for table `users`
--

CREATE TABLE `users` (
  `id` int(11) NOT NULL,
  `first_name` varchar(100) NOT NULL,
  `last_name` varchar(100) NOT NULL,
  `username` varchar(20) NOT NULL,
  `email` varchar(150) NOT NULL,
  `phone_number` varchar(20) DEFAULT NULL,
  `password_hash` varchar(255) NOT NULL,
  `date_created_user` datetime NOT NULL DEFAULT current_timestamp(),
  `registration_type` varchar(20) NOT NULL DEFAULT 'normal',
  `university` varchar(50) DEFAULT NULL,
  `role` varchar(50) DEFAULT NULL,
  `timezone` varchar(64) DEFAULT 'Africa/Casablanca',
  `bio` text,
  `pronouns` varchar(50) DEFAULT NULL,
  `company` varchar(100) DEFAULT NULL,
  `location` varchar(100) DEFAULT NULL,
  `url` varchar(255) DEFAULT NULL,
  `public_email` varchar(150) DEFAULT NULL,
  `social_x` varchar(255) DEFAULT NULL,
  `social_linkedin` varchar(255) DEFAULT NULL,
  `social_github` varchar(255) DEFAULT NULL,
  `avatar` mediumtext,
  `banner` mediumtext,
  `banner_style` varchar(40) DEFAULT 'aurora',
  `verified` tinyint(1) NOT NULL DEFAULT 0,
  `email_verified_at` datetime DEFAULT NULL,
  `verify_code_hash` varchar(255) DEFAULT NULL,
  `verify_expires_at` datetime DEFAULT NULL,
  `verify_sent_at` datetime DEFAULT NULL,
  `banned` tinyint(1) NOT NULL DEFAULT 0,
  `ban_reason` varchar(255) DEFAULT NULL,
  `last_seen` datetime DEFAULT NULL,
  `seeded_tasks` tinyint(1) NOT NULL DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- --------------------------------------------------------

--
-- Table structure for table `ratings`
-- (clients rate a provider; the average drives promotion/demotion)
--

CREATE TABLE `ratings` (
  `id` int(11) NOT NULL,
  `service_id` int(11) NOT NULL,
  `provider_id` int(11) NOT NULL,
  `rater_id` int(11) NOT NULL,
  `score` tinyint(4) NOT NULL,
  `comment` varchar(500) DEFAULT NULL,
  `Date_created_Rating` datetime NOT NULL DEFAULT current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- --------------------------------------------------------

--
-- Table structure for table `messages`
-- (direct chat between users)
--

CREATE TABLE `messages` (
  `id` int(11) NOT NULL,
  `sender_id` int(11) NOT NULL,
  `recipient_id` int(11) NOT NULL,
  `body` text NOT NULL,
  `read_at` datetime DEFAULT NULL,
  `Date_created_Message` datetime NOT NULL DEFAULT current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- --------------------------------------------------------

--
-- Table structure for table `creator_actions`
-- (audit trail of what the creators did: ban, verify, recommend...)
--

CREATE TABLE `creator_actions` (
  `id` int(11) NOT NULL,
  `creator_id` int(11) DEFAULT NULL,
  `action` varchar(40) NOT NULL,
  `target_user_id` int(11) DEFAULT NULL,
  `note` varchar(255) DEFAULT NULL,
  `Date_created_Action` datetime NOT NULL DEFAULT current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- --------------------------------------------------------

--
-- Table structure for table `login_attempts`
-- (rejected sign-ins, one row per wrong password — the sign-in throttle)
--

CREATE TABLE `login_attempts` (
  `id` int(11) NOT NULL,
  `identity` varchar(150) NOT NULL,
  `ip` varchar(45) NOT NULL DEFAULT '',
  `attempted_at` datetime NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

--
-- Table structure for table `provider_requests`
-- (role-upgrade requests a provider sends for review)
--

CREATE TABLE `provider_requests` (
    id INT(11) NOT NULL AUTO_INCREMENT,
    user_id INT(11) NOT NULL,
    requested_role VARCHAR(20) NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'pending',
    reason TEXT NULL,
    submitted_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    reviewed_by INT(11) NULL,
    reviewed_at TIMESTAMP NULL DEFAULT NULL,
    admin_note TEXT NULL,

    PRIMARY KEY (id),

    INDEX idx_provider_requests_user (user_id),
    INDEX idx_provider_requests_status (status),

    CONSTRAINT fk_provider_requests_user
        FOREIGN KEY (user_id) REFERENCES users(id)
        ON DELETE CASCADE,

    CONSTRAINT fk_provider_requests_reviewer
        FOREIGN KEY (reviewed_by) REFERENCES users(id)
        ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

--
-- Page visits for the creator dashboard
--
CREATE TABLE `traffic_log` (
    id INT(11) NOT NULL AUTO_INCREMENT,
    path VARCHAR(191) NOT NULL,
    user_id INT(11) NULL,
    role VARCHAR(50) NULL,
    visitor VARCHAR(64) NOT NULL,
    created_at DATETIME NOT NULL,

    PRIMARY KEY (id),
    KEY idx_traffic_created (created_at),
    KEY idx_traffic_visitor (visitor, created_at),
    KEY idx_traffic_path (path)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

--
-- Indexes for dumped tables
--

--
-- Indexes for table `appointments`
--
ALTER TABLE `appointments`
  ADD PRIMARY KEY (`appointments_id`),
  ADD UNIQUE KEY `uq_appointment_slot` (`service_id`,`student_id`,`appointment_datetime`),
  ADD KEY `appointments_id` (`appointments_id`),
  ADD KEY `student_id` (`student_id`),
  ADD KEY `fk_appointments_service` (`service_id`);

--
-- Indexes for table `provider_availability`
--
ALTER TABLE `provider_availability`
  ADD PRIMARY KEY (`id`),
  ADD KEY `idx_availability_provider_day` (`provider_id`,`day_of_week`);

--
-- Indexes for table `provider_unavailability`
--
ALTER TABLE `provider_unavailability`
  ADD PRIMARY KEY (`id`),
  ADD KEY `idx_unavailability_provider` (`provider_id`);

--
-- Indexes for table `services`
--
ALTER TABLE `services`
  ADD PRIMARY KEY (`id`),
  ADD KEY `provider_id` (`provider_id`);

--
-- Indexes for table `service_sessions`
--
ALTER TABLE `service_sessions`
  ADD PRIMARY KEY (`id`),
  ADD UNIQUE KEY `uq_service_session_start` (`service_id`,`session_datetime`),
  ADD KEY `idx_sessions_service` (`service_id`);

--
-- Indexes for table `tasks`
--
ALTER TABLE `tasks`
  ADD PRIMARY KEY (`id`),
  ADD KEY `user_id` (`user_id`);

--
-- Indexes for table `users`
--
ALTER TABLE `users`
  ADD PRIMARY KEY (`id`),
  ADD UNIQUE KEY `user_name` (`username`),
  ADD UNIQUE KEY `email` (`email`);

--
-- Indexes for table `ratings`
--
ALTER TABLE `ratings`
  ADD PRIMARY KEY (`id`),
  ADD UNIQUE KEY `uniq_rating` (`service_id`,`rater_id`),
  ADD KEY `ratings_provider` (`provider_id`),
  ADD KEY `ratings_rater` (`rater_id`);

--
-- Indexes for table `messages`
--
ALTER TABLE `messages`
  ADD PRIMARY KEY (`id`),
  ADD KEY `messages_sender` (`sender_id`),
  ADD KEY `messages_recipient` (`recipient_id`),
  ADD KEY `messages_thread` (`sender_id`,`recipient_id`,`id`),
  ADD KEY `messages_unread` (`recipient_id`,`read_at`);

--
-- Indexes for table `creator_actions`
--
ALTER TABLE `creator_actions`
  ADD PRIMARY KEY (`id`),
  ADD KEY `creator_actions_creator` (`creator_id`),
  ADD KEY `creator_actions_target` (`target_user_id`);

--
-- Indexes for table `login_attempts`
--
ALTER TABLE `login_attempts`
  ADD PRIMARY KEY (`id`),
  ADD KEY `idx_login_attempts_identity` (`identity`,`attempted_at`),
  ADD KEY `idx_login_attempts_ip` (`ip`,`attempted_at`),
  ADD KEY `idx_login_attempts_at` (`attempted_at`);

--
-- AUTO_INCREMENT for dumped tables
--

--
-- AUTO_INCREMENT for table `appointments`
--
ALTER TABLE `appointments`
  MODIFY `appointments_id` int(11) NOT NULL AUTO_INCREMENT;

--
-- AUTO_INCREMENT for table `provider_availability`
--
ALTER TABLE `provider_availability`
  MODIFY `id` int(11) NOT NULL AUTO_INCREMENT;

--
-- AUTO_INCREMENT for table `provider_unavailability`
--
ALTER TABLE `provider_unavailability`
  MODIFY `id` int(11) NOT NULL AUTO_INCREMENT;

--
-- AUTO_INCREMENT for table `services`
--
ALTER TABLE `services`
  MODIFY `id` int(11) NOT NULL AUTO_INCREMENT;

--
-- AUTO_INCREMENT for table `service_sessions`
--
ALTER TABLE `service_sessions`
  MODIFY `id` int(11) NOT NULL AUTO_INCREMENT;

--
-- AUTO_INCREMENT for table `tasks`
--
ALTER TABLE `tasks`
  MODIFY `id` int(11) NOT NULL AUTO_INCREMENT;

--
-- AUTO_INCREMENT for table `users`
--
ALTER TABLE `users`
  MODIFY `id` int(11) NOT NULL AUTO_INCREMENT;

--
-- AUTO_INCREMENT for table `ratings`
--
ALTER TABLE `ratings`
  MODIFY `id` int(11) NOT NULL AUTO_INCREMENT;

--
-- AUTO_INCREMENT for table `messages`
--
ALTER TABLE `messages`
  MODIFY `id` int(11) NOT NULL AUTO_INCREMENT;

--
-- AUTO_INCREMENT for table `creator_actions`
--
ALTER TABLE `creator_actions`
  MODIFY `id` int(11) NOT NULL AUTO_INCREMENT;

--
-- AUTO_INCREMENT for table `login_attempts`
--
ALTER TABLE `login_attempts`
  MODIFY `id` int(11) NOT NULL AUTO_INCREMENT;

--
-- Constraints for dumped tables
--

--
-- Constraints for table `appointments`
--
ALTER TABLE `appointments`
  ADD CONSTRAINT `fk_appointments_service` FOREIGN KEY (`service_id`) REFERENCES `services` (`id`) ON UPDATE CASCADE,
  ADD CONSTRAINT `fk_appointments_student` FOREIGN KEY (`student_id`) REFERENCES `users` (`id`) ON UPDATE CASCADE;

--
-- Constraints for table `provider_availability`
--
ALTER TABLE `provider_availability`
  ADD CONSTRAINT `fk_availability_provider` FOREIGN KEY (`provider_id`) REFERENCES `users` (`id`) ON DELETE CASCADE ON UPDATE CASCADE;

--
-- Constraints for table `provider_unavailability`
--
ALTER TABLE `provider_unavailability`
  ADD CONSTRAINT `fk_unavailability_provider` FOREIGN KEY (`provider_id`) REFERENCES `users` (`id`) ON UPDATE CASCADE;

--
-- Constraints for table `services`
--
ALTER TABLE `services`
  ADD CONSTRAINT `fk_services_provider` FOREIGN KEY (`provider_id`) REFERENCES `users` (`id`) ON UPDATE CASCADE;

--
-- Constraints for table `service_sessions`
--
ALTER TABLE `service_sessions`
  ADD CONSTRAINT `fk_sessions_service` FOREIGN KEY (`service_id`) REFERENCES `services` (`id`) ON UPDATE CASCADE;

--
-- Constraints for table `tasks`
--
ALTER TABLE `tasks`
  ADD CONSTRAINT `fk_tasks_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON UPDATE CASCADE;

--
-- Constraints for table `ratings`
--
ALTER TABLE `ratings`
  ADD CONSTRAINT `fk_ratings_service` FOREIGN KEY (`service_id`) REFERENCES `services` (`id`) ON UPDATE CASCADE,
  ADD CONSTRAINT `fk_ratings_provider` FOREIGN KEY (`provider_id`) REFERENCES `users` (`id`) ON UPDATE CASCADE,
  ADD CONSTRAINT `fk_ratings_rater` FOREIGN KEY (`rater_id`) REFERENCES `users` (`id`) ON UPDATE CASCADE;

--
-- Constraints for table `messages`
--
ALTER TABLE `messages`
  ADD CONSTRAINT `fk_messages_sender` FOREIGN KEY (`sender_id`) REFERENCES `users` (`id`) ON UPDATE CASCADE,
  ADD CONSTRAINT `fk_messages_recipient` FOREIGN KEY (`recipient_id`) REFERENCES `users` (`id`) ON UPDATE CASCADE;

--
-- Constraints for table `creator_actions`
--
ALTER TABLE `creator_actions`
  ADD CONSTRAINT `fk_actions_creator` FOREIGN KEY (`creator_id`) REFERENCES `users` (`id`) ON UPDATE CASCADE,
  ADD CONSTRAINT `fk_actions_target` FOREIGN KEY (`target_user_id`) REFERENCES `users` (`id`) ON UPDATE CASCADE;
COMMIT;

/*!40101 SET CHARACTER_SET_CLIENT=@OLD_CHARACTER_SET_CLIENT */;
/*!40101 SET CHARACTER_SET_RESULTS=@OLD_CHARACTER_SET_RESULTS */;
/*!40101 SET COLLATION_CONNECTION=@OLD_COLLATION_CONNECTION */;
