-- Migration: role system + chat + banners (live DB, additive only)

ALTER TABLE `users`
  ADD COLUMN `banner` mediumtext AFTER `avatar`,
  ADD COLUMN `banner_style` varchar(40) DEFAULT 'aurora' AFTER `banner`,
  ADD COLUMN `verified` tinyint(1) NOT NULL DEFAULT 0 AFTER `banner_style`,
  ADD COLUMN `banned` tinyint(1) NOT NULL DEFAULT 0 AFTER `verified`,
  ADD COLUMN `ban_reason` varchar(255) DEFAULT NULL AFTER `banned`,
  ADD COLUMN `last_seen` datetime DEFAULT NULL AFTER `ban_reason`;

CREATE TABLE IF NOT EXISTS `ratings` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `service_id` int(11) NOT NULL,
  `provider_id` int(11) NOT NULL,
  `rater_id` int(11) NOT NULL,
  `score` tinyint(4) NOT NULL,
  `comment` varchar(500) DEFAULT NULL,
  `Date_created_Rating` datetime NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uniq_rating` (`service_id`,`rater_id`),
  KEY `ratings_provider` (`provider_id`),
  KEY `ratings_rater` (`rater_id`),
  CONSTRAINT `fk_ratings_service` FOREIGN KEY (`service_id`) REFERENCES `services` (`id`) ON UPDATE CASCADE,
  CONSTRAINT `fk_ratings_provider` FOREIGN KEY (`provider_id`) REFERENCES `users` (`id`) ON UPDATE CASCADE,
  CONSTRAINT `fk_ratings_rater` FOREIGN KEY (`rater_id`) REFERENCES `users` (`id`) ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE IF NOT EXISTS `messages` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `sender_id` int(11) NOT NULL,
  `recipient_id` int(11) NOT NULL,
  `body` text NOT NULL,
  `read_at` datetime DEFAULT NULL,
  `Date_created_Message` datetime NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  KEY `messages_sender` (`sender_id`),
  KEY `messages_recipient` (`recipient_id`),
  KEY `messages_thread` (`sender_id`,`recipient_id`,`id`),
  KEY `messages_unread` (`recipient_id`,`read_at`),
  CONSTRAINT `fk_messages_sender` FOREIGN KEY (`sender_id`) REFERENCES `users` (`id`) ON UPDATE CASCADE,
  CONSTRAINT `fk_messages_recipient` FOREIGN KEY (`recipient_id`) REFERENCES `users` (`id`) ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE IF NOT EXISTS `creator_actions` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `creator_id` int(11) DEFAULT NULL,
  `action` varchar(40) NOT NULL,
  `target_user_id` int(11) DEFAULT NULL,
  `note` varchar(255) DEFAULT NULL,
  `Date_created_Action` datetime NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  KEY `creator_actions_creator` (`creator_id`),
  KEY `creator_actions_target` (`target_user_id`),
  CONSTRAINT `fk_actions_creator` FOREIGN KEY (`creator_id`) REFERENCES `users` (`id`) ON UPDATE CASCADE,
  CONSTRAINT `fk_actions_target` FOREIGN KEY (`target_user_id`) REFERENCES `users` (`id`) ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
