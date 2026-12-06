-- Migration: rate-limit the sign-in form (live DB, additive)
--
-- The login endpoint had no attempt limit at all: a script could try
-- passwords against one account, or spray one password across many, for as
-- long as it liked. `login_attempts` gives every rejected password a row,
-- and AuthController refuses an identity or an address once it has collected
-- too many recent rows (5 per identity, 50 per address, in a sliding
-- 15-minute window).
--
-- Deliberately a log of failures only: successful sign-ins never touch it,
-- and a refusal (lockout) is not recorded either — otherwise anyone could
-- keep a victim locked by hammering their name. A correct password deletes
-- that identity's rows, so a user who mistyped is never stuck waiting.
--
-- `identity` stores the trimmed, lowercased email/username/phone that was
-- submitted (users may type any of the three), not a foreign key: the form
-- accepts an identity that does not belong to any account, and that attempt
-- still has to be counted.
CREATE TABLE IF NOT EXISTS `login_attempts` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `identity` varchar(150) NOT NULL,
  `ip` varchar(45) NOT NULL DEFAULT '',
  `attempted_at` datetime NOT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_login_attempts_identity` (`identity`, `attempted_at`),
  KEY `idx_login_attempts_ip` (`ip`, `attempted_at`),
  KEY `idx_login_attempts_at` (`attempted_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
