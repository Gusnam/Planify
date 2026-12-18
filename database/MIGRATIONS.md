# Planify Database Schema & Migration Guide

## 1. Architecture Overview

Planify targets **MariaDB 10.4+** / MySQL with InnoDB tables (`utf8mb4_general_ci`) and uses a CLI-only migration tracker ([database/migrate.php](migrate.php)) backed by a `schema_migrations` table.

### Database Source of Truth

- **`database/planify.sql`** is the reconciled, schema-only **fresh-install source of truth** containing all **21 InnoDB tables** (core/security tables + `traffic_log` + `user_identities` + real-time chat tables `conversations`, `conversation_participants`, `message_attachments`, `message_user_deletions`, `user_blocks`, `chat_rate_limits` + `schema_migrations`, with `users.role VARCHAR(40)`, `users.password_hash NULL`, `users.terms_accepted_at`, `users.privacy_version`, and `users.banner_path`) and **zero pre-seeded accounts or passwords**.
- **Separate additive migrations** remain the upgrade path for existing databases (such as the live local development `planify` database) so existing user rows and data are preserved.

### Fresh Installation Sequence

1. Create an empty database:
   ```sql
   CREATE DATABASE planify CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci;
   ```
2. Import the full schema:
   ```sh
   mysql -u root planify < database/planify.sql
   ```
3. Inspect migration tracking status (read-only):
   ```sh
   php database/migrate.php --status
   ```
4. Baseline all already-present schema migrations into `schema_migrations` so future upgrades apply cleanly:
   ```sh
   php database/migrate.php --baseline --yes
   ```

### Existing Upgraded Database Sequence

1. Always create a verified `mysqldump` backup outside the repository first:
   ```sh
   mysqldump -u root --single-transaction --routines --triggers planify > planify_backup.sql
   ```
2. Audit current state (read-only — makes zero changes):
   ```sh
   php database/migrate.php --status
   ```
3. Record already-applied migrations in `schema_migrations`:
   ```sh
   php database/migrate.php --baseline --yes
   ```
4. Apply any remaining pending additive migrations (`traffic_log`, `oauth_identities`, `custom_banners`):
   ```sh
   php database/migrate.php --apply --yes
   ```

---

## 2. Complete Reconciliation of All SQL Files

| SQL File | Managed by `migrate.php`? | Live Local Dev DB Status | Notes |
|---|---|---|---|
| `planify.sql` | Base fresh-install schema | Reconciled source of truth | Schema-only fresh install with all 15 InnoDB tables, no user rows, no redundant indexes. |
| `migration_2026_12_15_profile_fields.sql` | Yes (#1) | **Present** (untracked) | Additive `ADD COLUMN IF NOT EXISTS` for the 10 Priority-1 profile columns (`pronouns`..`banner_style`). |
| `migration_2026_12_01_roles.sql` | Yes (#2, via idempotent DDL) | **Present** (untracked) | Adds `verified`, `banned`, `ban_reason`, `last_seen` + `ratings`, `messages`, `creator_actions` tables. Legacy `users.banner` omitted (app uses `banner_style` + `banner_path`). |
| `migration_2026_12_08_login_attempts.sql` | Yes (#3) | **Present** (untracked) | Additive `CREATE TABLE IF NOT EXISTS login_attempts` for login brute-force throttling. |
| `migration_2026_12_17_role_varchar40.sql` | Yes (#4) | **Present** (untracked) | Widens `users.role` to `VARCHAR(40) NOT NULL DEFAULT 'student'` so 26-char `Student & Service provider` stores without truncation. |
| `migration_2026_12_17_traffic_log_only.sql` | Yes (#5) | **Pending** (awaits approval) | Safe additive-only replacement creating `traffic_log` without touching existing user rows. |
| `migration_2026_12_18_oauth_identities.sql` | Yes (#6) | **Pending** (awaits approval) | Makes `users.password_hash NULL` for OAuth-only users, adds `terms_accepted_at` and `privacy_version`, and creates `user_identities` (`UNIQUE (provider, provider_subject)` + FK to `users(id)` ON DELETE CASCADE). |
| `migration_2026_12_18_custom_banners.sql` | Yes (#7) | **Present** (untracked) | Adds `users.banner_path VARCHAR(255) DEFAULT NULL AFTER banner_style` while keeping all 6 built-in `banner_style` themes intact. |
| `migration_2026_12_19_realtime_chat.sql` | Yes (#8) | **Pending** (awaits approval) | Extends `messages` non-destructively (backfilling legacy threads) and adds `conversations`, `conversation_participants`, `message_attachments`, `message_user_deletions`, `user_blocks`, and `chat_rate_limits`. |
| `migration_2026_12_17_schema_migrations.sql` | Tracking table | **Pending** (awaits approval) | Creates `schema_migrations` when `--baseline` or `--apply` is run after approval. |
| `migration_2026_12_05_persistence.sql` | Excluded (Legacy) | Partially in base (`tasks.*`); `users.seeded_tasks` NOT applied | Active frontend uses `controllers/TaskController.php`; `users.seeded_tasks` is only referenced by legacy `public/tasks.php`. |
| `migration_2026_12_06_schema_sync.sql` | Excluded (Superseded) | Tables/columns already in `planify.sql` | Historical sync script from an earlier commit; `CHECK` constraints are enforced in PHP models/controllers. |
| `migration_2026_12_07_booking_race.sql` | Excluded (Deferred) | **Not applied** | `UNIQUE KEY uq_appointment_slot (service_id, student_id, appointment_datetime)` prevents a student from re-booking the same slot after cancelling because cancelled rows remain in `appointments`. Concurrency is currently protected via InnoDB `SELECT ... FOR UPDATE` in `models/Appointment.php`. |
| `migration_2026_12_11_creator_traffic.sql` | **Excluded (DEPRECATED/NON-EXECUTABLE)** | **Not applied** | Historical file neutralized with `SIGNAL SQLSTATE '45000'` and sensitive hashes redacted so it cannot be executed accidentally. Use `migration_2026_12_17_traffic_log_only.sql` instead. |

---

## 3. Rollback & Recovery Notes for Phase 5 & 6 Migrations

Always restore from a pre-migration `mysqldump` snapshot for full transactional rollback. If manual additive rollback is ever required before any OAuth-only accounts exist:

- **OAuth identities (`migration_2026_12_18_oauth_identities.sql`):**
  1. Verify no rows exist with `password_hash IS NULL`: `SELECT COUNT(*) FROM users WHERE password_hash IS NULL;`
  2. `DROP TABLE IF EXISTS user_identities;`
  3. `ALTER TABLE users DROP COLUMN IF EXISTS privacy_version, DROP COLUMN IF EXISTS terms_accepted_at;`
  4. Only if count in step 1 is `0`: `ALTER TABLE users MODIFY COLUMN password_hash VARCHAR(255) NOT NULL;`
- **Custom banners (`migration_2026_12_18_custom_banners.sql`):**
  1. `ALTER TABLE users DROP COLUMN IF EXISTS banner_path;`
  2. Remove uploaded files under `storage/uploads/banners/` if desired.
