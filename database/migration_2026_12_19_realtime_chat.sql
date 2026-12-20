-- Migration: Planify Real-Time Messaging System (MariaDB 10.4+, additive, idempotent)
--
-- Extends the existing `messages` table non-destructively (preserving all historical
-- messages and Creator Dashboard analytics) and adds normalized conversation, participant,
-- attachment, per-user deletion, user block, and rate-limit tables.
--
-- Features enabled:
--   - Unique canonical 1:1 conversations (`direct_key`) with optional authorized booking/service context
--   - Distinct Sent / Delivered / Read receipt tracking (`delivered_at`, `read_at`, `last_read_message_id`)
--   - Per-user archive, mute, hide/clear history, and delete-for-me without affecting the other participant
--   - Delete-for-everyone and time-bounded message editing with audit timestamps
--   - Quoted replies (`reply_to_message_id`) and idempotent sending (`client_msg_id`)
--   - Out-of-webroot message attachment metadata (`message_attachments`)
--   - User-level blocking (`user_blocks`) and sliding-window spam throttling (`chat_rate_limits`)

-- 1. Normalized conversations table
CREATE TABLE IF NOT EXISTS `conversations` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `conversation_type` varchar(20) NOT NULL DEFAULT 'direct',
  `direct_key` varchar(40) DEFAULT NULL,
  `booking_id` int(11) DEFAULT NULL,
  `service_id` int(11) DEFAULT NULL,
  `last_message_id` int(11) DEFAULT NULL,
  `last_message_at` datetime DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  `updated_at` datetime NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_conversations_direct_key` (`direct_key`),
  KEY `idx_conversations_updated` (`updated_at`),
  KEY `idx_conversations_last_msg_at` (`last_message_at`),
  KEY `idx_conversations_booking` (`booking_id`),
  KEY `idx_conversations_service` (`service_id`),
  CONSTRAINT `fk_conversations_booking` FOREIGN KEY (`booking_id`) REFERENCES `appointments` (`appointments_id`) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `fk_conversations_service` FOREIGN KEY (`service_id`) REFERENCES `services` (`id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- 2. Per-participant conversation state (unread cursor, archive, mute, hide/clear)
CREATE TABLE IF NOT EXISTS `conversation_participants` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `conversation_id` int(11) NOT NULL,
  `user_id` int(11) NOT NULL,
  `joined_at` datetime NOT NULL DEFAULT current_timestamp(),
  `last_delivered_message_id` int(11) NOT NULL DEFAULT 0,
  `last_read_message_id` int(11) NOT NULL DEFAULT 0,
  `archived_at` datetime DEFAULT NULL,
  `muted_at` datetime DEFAULT NULL,
  `hidden_at` datetime DEFAULT NULL,
  `cleared_before_message_id` int(11) NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_cp_conv_user` (`conversation_id`, `user_id`),
  KEY `idx_cp_user_state` (`user_id`, `hidden_at`, `archived_at`),
  CONSTRAINT `fk_cp_conversation` FOREIGN KEY (`conversation_id`) REFERENCES `conversations` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `fk_cp_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- 3. Extend existing `messages` table non-destructively
ALTER TABLE `messages`
  ADD COLUMN IF NOT EXISTS `conversation_id` int(11) DEFAULT NULL AFTER `id`,
  ADD COLUMN IF NOT EXISTS `message_type` varchar(20) NOT NULL DEFAULT 'text' AFTER `recipient_id`,
  ADD COLUMN IF NOT EXISTS `reply_to_message_id` int(11) DEFAULT NULL AFTER `body`,
  ADD COLUMN IF NOT EXISTS `client_msg_id` varchar(64) DEFAULT NULL AFTER `reply_to_message_id`,
  ADD COLUMN IF NOT EXISTS `delivered_at` datetime DEFAULT NULL AFTER `client_msg_id`,
  ADD COLUMN IF NOT EXISTS `edited_at` datetime DEFAULT NULL AFTER `read_at`,
  ADD COLUMN IF NOT EXISTS `deleted_for_everyone_at` datetime DEFAULT NULL AFTER `edited_at`,
  ADD COLUMN IF NOT EXISTS `deleted_by_user_id` int(11) DEFAULT NULL AFTER `deleted_for_everyone_at`;

ALTER TABLE `messages`
  ADD INDEX IF NOT EXISTS `idx_messages_conv_id` (`conversation_id`, `id`),
  ADD INDEX IF NOT EXISTS `idx_messages_reply` (`reply_to_message_id`),
  ADD UNIQUE KEY IF NOT EXISTS `uq_messages_sender_client` (`sender_id`, `client_msg_id`);

ALTER TABLE `messages`
  ADD CONSTRAINT `fk_messages_conversation` FOREIGN KEY IF NOT EXISTS (`conversation_id`) REFERENCES `conversations` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT `fk_messages_reply` FOREIGN KEY IF NOT EXISTS (`reply_to_message_id`) REFERENCES `messages` (`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- 4. Attachment metadata (actual binaries stored outside public/ in storage/uploads/chat/)
CREATE TABLE IF NOT EXISTS `message_attachments` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `message_id` int(11) NOT NULL,
  `storage_path` varchar(255) NOT NULL,
  `original_filename` varchar(255) NOT NULL,
  `mime_type` varchar(100) NOT NULL,
  `file_size` int(10) unsigned NOT NULL,
  `width` int(11) DEFAULT NULL,
  `height` int(11) DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_message_attachments_storage` (`storage_path`),
  KEY `idx_message_attachments_msg` (`message_id`),
  CONSTRAINT `fk_ma_message` FOREIGN KEY (`message_id`) REFERENCES `messages` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- 5. Per-user "delete for me" visibility markers
CREATE TABLE IF NOT EXISTS `message_user_deletions` (
  `message_id` int(11) NOT NULL,
  `user_id` int(11) NOT NULL,
  `deleted_at` datetime NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`message_id`, `user_id`),
  KEY `idx_mud_user` (`user_id`),
  CONSTRAINT `fk_mud_message` FOREIGN KEY (`message_id`) REFERENCES `messages` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `fk_mud_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- 6. User-to-user messaging blocks
CREATE TABLE IF NOT EXISTS `user_blocks` (
  `blocker_id` int(11) NOT NULL,
  `blocked_id` int(11) NOT NULL,
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`blocker_id`, `blocked_id`),
  KEY `idx_user_blocks_blocked` (`blocked_id`),
  CONSTRAINT `fk_ub_blocker` FOREIGN KEY (`blocker_id`) REFERENCES `users` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `fk_ub_blocked` FOREIGN KEY (`blocked_id`) REFERENCES `users` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- 7. Sliding-window chat anti-spam rate limiter
CREATE TABLE IF NOT EXISTS `chat_rate_limits` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `user_id` int(11) NOT NULL,
  `action` varchar(20) NOT NULL DEFAULT 'send',
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  KEY `idx_chat_rl_user_time` (`user_id`, `action`, `created_at`),
  CONSTRAINT `fk_chat_rl_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- 8. Safe idempotent backfill of any legacy `messages` rows into `conversations` + `conversation_participants`
INSERT IGNORE INTO `conversations` (`conversation_type`, `direct_key`, `last_message_id`, `last_message_at`, `created_at`, `updated_at`)
SELECT 'direct',
       CONCAT(LEAST(m.sender_id, m.recipient_id), ':', GREATEST(m.sender_id, m.recipient_id)),
       MAX(m.id),
       MAX(m.Date_created_Message),
       MIN(m.Date_created_Message),
       MAX(m.Date_created_Message)
FROM `messages` m
WHERE m.conversation_id IS NULL
  AND m.sender_id <> m.recipient_id
GROUP BY LEAST(m.sender_id, m.recipient_id), GREATEST(m.sender_id, m.recipient_id);

UPDATE `messages` m
JOIN `conversations` c
  ON c.direct_key = CONCAT(LEAST(m.sender_id, m.recipient_id), ':', GREATEST(m.sender_id, m.recipient_id))
SET m.conversation_id = c.id,
    m.delivered_at = COALESCE(m.delivered_at, m.read_at)
WHERE m.conversation_id IS NULL;

INSERT IGNORE INTO `conversation_participants` (`conversation_id`, `user_id`, `joined_at`, `last_read_message_id`)
SELECT c.id,
       u.uid,
       c.created_at,
       COALESCE((
         SELECT MAX(m2.id)
         FROM `messages` m2
         WHERE m2.conversation_id = c.id
           AND m2.recipient_id = u.uid
           AND m2.read_at IS NOT NULL
       ), 0)
FROM `conversations` c
JOIN (
  SELECT DISTINCT conversation_id, sender_id AS uid FROM `messages` WHERE conversation_id IS NOT NULL
  UNION
  SELECT DISTINCT conversation_id, recipient_id AS uid FROM `messages` WHERE conversation_id IS NOT NULL
) u ON u.conversation_id = c.id;
