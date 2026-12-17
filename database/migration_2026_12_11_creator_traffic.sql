-- ============================================================================
-- DEPRECATED / NON-EXECUTABLE HISTORICAL MIGRATION (2026-12-11)
-- ============================================================================
-- DO NOT EXECUTE THIS FILE.
--
-- Historical record only:
--   On 2026-12-11, an early development migration combined:
--     1. Account reassignments for reserved creator usernames/emails
--        (mthree_x -> m3, gusnam -> gusnam@planify.app, paramos seed row).
--     2. Hardcoded bcrypt password hash overwrites on creator accounts
--        [REDACTED — sensitive credential hashes removed for repository safety].
--     3. Creation of the `traffic_log` table for the Creator dashboard.
--
-- Why this file is neutralized:
--   Executing account email/password rewrites in a schema migration risks
--   overwriting real accounts and exposing static credentials across clones.
--
-- Safe replacement:
--   Use `database/migration_2026_12_17_traffic_log_only.sql` via:
--     php database/migrate.php --status
--     php database/migrate.php --apply --yes
-- ============================================================================

SIGNAL SQLSTATE '45000'
  SET MESSAGE_TEXT = 'DEPRECATED UNSAFE MIGRATION: Do not execute migration_2026_12_11_creator_traffic.sql. Use migration_2026_12_17_traffic_log_only.sql via database/migrate.php instead.';
