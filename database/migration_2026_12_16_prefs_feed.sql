-- Planify migration — e-mail preferences + live ICS subscription feed (2026-12-16)
--
-- 1. users.email_prefs holds the Notifications panel toggles as JSON
--    (NULL = the defaults the markup ships with).
-- 2. users.ics_token is the secret capability for the subscription feed;
--    NULL until the member asks for a URL.
-- 3. email_log dedupes outbound mail — one row per (user, kind, ref),
--    inserted only after mail() succeeds, so a failed send retries on
--    the next page load and a successful one never repeats.

ALTER TABLE `users`
  ADD `email_prefs` varchar(512) DEFAULT NULL,
  ADD `ics_token` varchar(64) DEFAULT NULL;

CREATE TABLE IF NOT EXISTS email_log (
    id INT(11) NOT NULL AUTO_INCREMENT,
    user_id INT(11) NOT NULL,
    kind VARCHAR(20) NOT NULL,
    ref_key VARCHAR(64) NOT NULL,
    sent_at DATETIME NOT NULL,

    PRIMARY KEY (id),
    UNIQUE KEY uniq_email_send (user_id, kind, ref_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
