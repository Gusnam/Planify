-- Planify migration — collaboration: study groups, task comments,
-- message mentions and streak badges (2026-12-17)
--
-- 1. task_groups + task_group_members are the shared lists (study groups).
--    tasks.group_id points a card at one of them (NULL = private); the
--    foreign key sets it back to NULL when a group is disbanded, so the
--    card survives and simply becomes private again.
-- 2. task_comments holds the per-task conversation; attachment_path is a
--    file under public/uploads/ with a random name (never user-supplied),
--    attachment_name keeps the original filename for display only.
-- 3. message_mentions records every @username that resolved to a real
--    account in a sent message, so the mentioned member gets a count they
--    can work through; read_at clears when the thread is opened.
-- 4. user_badges is append-only: a badge is earned once and kept even if
--    the streak behind it later resets.

CREATE TABLE IF NOT EXISTS task_groups (
    id INT(11) NOT NULL AUTO_INCREMENT,
    name VARCHAR(80) NOT NULL,
    owner_id INT(11) NOT NULL,
    Date_created_Group DATETIME NOT NULL DEFAULT current_timestamp(),

    PRIMARY KEY (id),
    KEY tg_owner (owner_id),
    CONSTRAINT fk_tg_owner FOREIGN KEY (owner_id) REFERENCES users (id) ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE IF NOT EXISTS task_group_members (
    group_id INT(11) NOT NULL,
    user_id INT(11) NOT NULL,

    PRIMARY KEY (group_id, user_id),
    KEY tgm_user (user_id),
    CONSTRAINT fk_tgm_group FOREIGN KEY (group_id) REFERENCES task_groups (id) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT fk_tgm_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

ALTER TABLE `tasks`
  ADD `group_id` INT(11) DEFAULT NULL,
  ADD KEY `tasks_group` (`group_id`),
  ADD CONSTRAINT `fk_tasks_group` FOREIGN KEY (`group_id`) REFERENCES `task_groups` (`id`) ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE IF NOT EXISTS task_comments (
    id INT(11) NOT NULL AUTO_INCREMENT,
    task_id INT(11) NOT NULL,
    user_id INT(11) NOT NULL,
    body TEXT NOT NULL,
    attachment_path VARCHAR(255) DEFAULT NULL,
    attachment_name VARCHAR(255) DEFAULT NULL,
    Date_created_Comment DATETIME NOT NULL DEFAULT current_timestamp(),

    PRIMARY KEY (id),
    KEY tc_task (task_id),
    KEY tc_user (user_id),
    CONSTRAINT fk_tc_task FOREIGN KEY (task_id) REFERENCES tasks (id) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT fk_tc_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE IF NOT EXISTS message_mentions (
    id INT(11) NOT NULL AUTO_INCREMENT,
    message_id INT(11) NOT NULL,
    mentioned_id INT(11) NOT NULL,
    sender_id INT(11) NOT NULL,
    read_at DATETIME DEFAULT NULL,
    Date_created_Mention DATETIME NOT NULL DEFAULT current_timestamp(),

    PRIMARY KEY (id),
    UNIQUE KEY uniq_mention (message_id, mentioned_id),
    KEY mm_inbox (mentioned_id, read_at),
    KEY mm_sender (sender_id),
    CONSTRAINT fk_mm_message FOREIGN KEY (message_id) REFERENCES messages (id) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT fk_mm_mentioned FOREIGN KEY (mentioned_id) REFERENCES users (id) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT fk_mm_sender FOREIGN KEY (sender_id) REFERENCES users (id) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE IF NOT EXISTS user_badges (
    id INT(11) NOT NULL AUTO_INCREMENT,
    user_id INT(11) NOT NULL,
    badge_key VARCHAR(40) NOT NULL,
    earned_at DATETIME NOT NULL DEFAULT current_timestamp(),

    PRIMARY KEY (id),
    UNIQUE KEY uniq_badge (user_id, badge_key),
    KEY ub_user (user_id),
    CONSTRAINT fk_ub_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
