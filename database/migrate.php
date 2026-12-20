<?php
/**
 * Planify CLI Database Migration Tracker & Runner
 *
 * Usage (CLI only — never callable over HTTP):
 *   php database/migrate.php --status
 *   php database/migrate.php --baseline --yes
 *   php database/migrate.php --apply --yes
 *
 * Design rules:
 *   - Read-only in --status mode (never creates or alters tables).
 *   - Explicitly orders only reviewed, safe, additive migrations.
 *   - Excludes migration_2026_12_11_creator_traffic.sql (mutates user passwords/emails).
 *   - Excludes migration_2026_12_05_persistence.sql (legacy users.seeded_tasks).
 *   - Excludes migration_2026_12_07_booking_race.sql (unique key blocks rebooking cancelled slots).
 *   - Detects already-applied schema states on upgraded databases so --baseline can
 *     adopt an existing database without re-running non-idempotent DDL.
 */

if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    header('Content-Type: text/plain; charset=utf-8');
    echo "Forbidden: CLI only.\n";
    exit(1);
}

require_once __DIR__ . '/../config/database.php';

/**
 * Ordered manifest of safe, reviewed migrations after base database/planify.sql.
 * Each entry includes a read-only schema detector so upgraded databases can be
 * audited accurately even before schema_migrations is initialized.
 */
function migrationManifest(): array {
    return [
        [
            'name' => 'migration_2026_12_15_profile_fields.sql',
            'description' => 'Add 10 expanded profile columns to users',
            'detect' => static function (PDO $cnx): bool {
                $required = ['pronouns', 'company', 'location', 'url', 'public_email',
                    'social_x', 'social_linkedin', 'social_github', 'avatar', 'banner_style'];
                return allColumnsExist($cnx, 'users', $required);
            },
        ],
        [
            'name' => 'migration_2026_12_16_prefs_feed.sql',
            'description' => 'Add users.email_prefs + users.ics_token and the email_log dedupe table',
            'detect' => static function (PDO $cnx): bool {
                return allColumnsExist($cnx, 'users', ['email_prefs', 'ics_token'])
                    && allTablesExist($cnx, ['email_log']);
            },
        ],
        [
            'name' => 'migration_2026_12_01_roles.sql',
            'description' => 'Role moderation columns (verified, banned, ban_reason, last_seen) + ratings, messages, creator_actions tables',
            'detect' => static function (PDO $cnx): bool {
                return allColumnsExist($cnx, 'users', ['verified', 'banned', 'ban_reason', 'last_seen'])
                    && allTablesExist($cnx, ['ratings', 'messages', 'creator_actions']);
            },
            // Safe additive statements equivalent to migration_2026_12_01_roles.sql when upgrading
            // a fresh planify.sql import where banner_style already exists from profile_fields.
            'safe_sql' => <<<'SQL'
ALTER TABLE `users`
  ADD COLUMN IF NOT EXISTS `verified` tinyint(1) NOT NULL DEFAULT 0 AFTER `banner_style`,
  ADD COLUMN IF NOT EXISTS `banned` tinyint(1) NOT NULL DEFAULT 0 AFTER `verified`,
  ADD COLUMN IF NOT EXISTS `ban_reason` varchar(255) DEFAULT NULL AFTER `banned`,
  ADD COLUMN IF NOT EXISTS `last_seen` datetime DEFAULT NULL AFTER `ban_reason`;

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
SQL
        ],
        [
            'name' => 'migration_2026_12_08_login_attempts.sql',
            'description' => 'Add login_attempts table for sign-in brute-force throttling',
            'detect' => static function (PDO $cnx): bool {
                return allTablesExist($cnx, ['login_attempts']);
            },
        ],
        [
            'name' => 'migration_2026_12_17_role_varchar40.sql',
            'description' => 'Widen users.role from VARCHAR(20) to VARCHAR(40) for ROLE_BOTH',
            'detect' => static function (PDO $cnx): bool {
                $stmt = $cnx->query(
                    "SELECT CHARACTER_MAXIMUM_LENGTH
                     FROM information_schema.COLUMNS
                     WHERE TABLE_SCHEMA = DATABASE()
                       AND TABLE_NAME = 'users'
                       AND COLUMN_NAME = 'role'"
                );
                $len = $stmt ? (int) $stmt->fetchColumn() : 0;
                return $len >= 40;
            },
        ],
        [
            'name' => 'migration_2026_12_17_traffic_log_only.sql',
            'description' => 'Add traffic_log table safely without mutating user accounts',
            'detect' => static function (PDO $cnx): bool {
                return allTablesExist($cnx, ['traffic_log']);
            },
        ],
        [
            'name' => 'migration_2026_12_17_collab.sql',
            'description' => 'Add shared task lists, task comments, message mentions and streak badges',
            'detect' => static function (PDO $cnx): bool {
                return allTablesExist($cnx, ['task_groups', 'task_group_members', 'task_comments',
                    'message_mentions', 'user_badges'])
                    && allColumnsExist($cnx, 'tasks', ['group_id']);
            },
        ],
        [
            'name' => 'migration_2026_12_18_oauth_identities.sql',
            'description' => 'Add user_identities table, nullable users.password_hash, and legal consent columns for OAuth/OIDC',
            'detect' => static function (PDO $cnx): bool {
                if (!allTablesExist($cnx, ['user_identities'])) {
                    return false;
                }
                if (!allColumnsExist($cnx, 'users', ['terms_accepted_at', 'privacy_version'])) {
                    return false;
                }
                $stmt = $cnx->query(
                    "SELECT IS_NULLABLE
                     FROM information_schema.COLUMNS
                     WHERE TABLE_SCHEMA = DATABASE()
                       AND TABLE_NAME = 'users'
                       AND COLUMN_NAME = 'password_hash'"
                );
                return $stmt && strtoupper((string) $stmt->fetchColumn()) === 'YES';
            },
        ],
        [
            'name' => 'migration_2026_12_18_custom_banners.sql',
            'description' => 'Add users.banner_path for out-of-webroot custom profile banner storage',
            'detect' => static function (PDO $cnx): bool {
                return allColumnsExist($cnx, 'users', ['banner_path']);
            },
        ],
        [
            'name' => 'migration_2026_12_19_realtime_chat.sql',
            'description' => 'Add normalized real-time chat tables (conversations, participants, attachments, deletions, blocks, rate limits) and extend messages',
            'detect' => static function (PDO $cnx): bool {
                return allTablesExist($cnx, [
                    'conversations',
                    'conversation_participants',
                    'message_attachments',
                    'message_user_deletions',
                    'user_blocks',
                    'chat_rate_limits',
                ]) && allColumnsExist($cnx, 'messages', [
                    'conversation_id',
                    'message_type',
                    'reply_to_message_id',
                    'client_msg_id',
                    'delivered_at',
                    'edited_at',
                    'deleted_for_everyone_at',
                    'deleted_by_user_id',
                ]);
            },
        ],
    ];
}

function allTablesExist(PDO $cnx, array $tables): bool {
    $placeholders = implode(',', array_fill(0, count($tables), '?'));
    $stmt = $cnx->prepare(
        "SELECT COUNT(*)
         FROM information_schema.TABLES
         WHERE TABLE_SCHEMA = DATABASE()
           AND TABLE_NAME IN ($placeholders)"
    );
    $stmt->execute($tables);
    return (int) $stmt->fetchColumn() === count($tables);
}

function allColumnsExist(PDO $cnx, string $table, array $columns): bool {
    $placeholders = implode(',', array_fill(0, count($columns), '?'));
    $stmt = $cnx->prepare(
        "SELECT COUNT(*)
         FROM information_schema.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE()
           AND TABLE_NAME = ?
           AND COLUMN_NAME IN ($placeholders)"
    );
    $stmt->execute(array_merge([$table], $columns));
    return (int) $stmt->fetchColumn() === count($columns);
}

function splitSqlStatements(string $sql): array {
    // Strip single-line SQL comments while keeping statement order deterministic.
    $lines = preg_split('/\r\n|\r|\n/', $sql);
    $clean = [];
    foreach ($lines as $line) {
        if (preg_match('/^\s*--/', $line) === 1) {
            continue;
        }
        $clean[] = $line;
    }
    $joined = implode("\n", $clean);
    $parts = explode(';', $joined);
    $statements = [];
    foreach ($parts as $part) {
        $trimmed = trim($part);
        if ($trimmed !== '') {
            $statements[] = $trimmed;
        }
    }
    return $statements;
}

function getTrackedMigrations(PDO $cnx): array {
    if (!allTablesExist($cnx, ['schema_migrations'])) {
        return [];
    }
    $stmt = $cnx->query("SELECT migration, checksum, status, applied_at, notes FROM schema_migrations");
    $tracked = [];
    foreach ($stmt->fetchAll(PDO::FETCH_ASSOC) as $row) {
        $tracked[$row['migration']] = $row;
    }
    return $tracked;
}

function ensureTrackingTable(PDO $cnx): void {
    $sql = file_get_contents(__DIR__ . '/migration_2026_12_17_schema_migrations.sql');
    if ($sql === false) {
        throw new RuntimeException('Cannot read migration_2026_12_17_schema_migrations.sql');
    }
    foreach (splitSqlStatements($sql) as $stmt) {
        $cnx->exec($stmt);
    }
}

function migrationChecksum(array $entry): string {
    $path = __DIR__ . '/' . $entry['name'];
    if (!is_file($path)) {
        throw new RuntimeException("Migration file missing: {$entry['name']}");
    }
    if (isset($entry['safe_sql'])) {
        return hash('sha256', $entry['safe_sql']);
    }
    return hash_file('sha256', $path);
}

function excludedMigrationFiles(): array {
    return [
        'planify.sql' => 'BASE SCHEMA (imported once on fresh installation)',
        'migration_2026_12_17_schema_migrations.sql' => 'TRACKING TABLE (managed automatically by migrate.php)',
        'migration_2026_12_11_creator_traffic.sql' => 'DEPRECATED/UNSAFE (neutralized; use migration_2026_12_17_traffic_log_only.sql)',
        'migration_2026_12_05_persistence.sql' => 'LEGACY (users.seeded_tasks intentionally deferred)',
        'migration_2026_12_06_schema_sync.sql' => 'SUPERSEDED (tables already in planify.sql)',
        'migration_2026_12_07_booking_race.sql' => 'DEFERRED (unique key blocks rebooking cancelled slots)',
    ];
}

function findUnknownSqlFiles(array $manifest): array {
    $known = array_fill_keys(array_keys(excludedMigrationFiles()), true);
    foreach ($manifest as $entry) {
        $known[$entry['name']] = true;
    }
    $unknown = [];
    foreach (glob(__DIR__ . '/*.sql') ?: [] as $file) {
        $base = basename($file);
        if (!isset($known[$base])) {
            $unknown[] = $base;
        }
    }
    sort($unknown);
    return $unknown;
}

function recordMigration(PDO $cnx, string $name, string $checksum, string $status, string $notes): void {
    $stmt = $cnx->prepare(
        "INSERT INTO schema_migrations (migration, checksum, status, applied_at, notes)
         VALUES (?, ?, ?, NOW(), ?)
         ON DUPLICATE KEY UPDATE checksum = VALUES(checksum), status = VALUES(status), applied_at = NOW(), notes = VALUES(notes)"
    );
    $stmt->execute([$name, $checksum, $status, $notes]);
}

$args = array_slice($argv, 1);
$allowedFlags = ['--status', '--baseline', '--apply', '--yes'];
foreach ($args as $arg) {
    if (!in_array($arg, $allowedFlags, true)) {
        fwrite(STDERR, "Rejected unknown or unsupported argument: {$arg}\n");
        fwrite(STDERR, "Usage: php database/migrate.php [--status | --baseline --yes | --apply --yes]\n");
        exit(2);
    }
}

$modes = array_values(array_intersect($args, ['--status', '--baseline', '--apply']));
if (count($modes) > 1) {
    fwrite(STDERR, "Specify only one mode: --status, --baseline, or --apply.\n");
    exit(2);
}

$mode = empty($modes) ? 'status' : ltrim($modes[0], '-');
$confirmed = in_array('--yes', $args, true);

try {
    $cnx = getCnx();
    $dbName = (string) $cnx->query('SELECT DATABASE()')->fetchColumn();
    $trackingExists = allTablesExist($cnx, ['schema_migrations']);
    $tracked = getTrackedMigrations($cnx);
    $manifest = migrationManifest();

    echo "Planify Migration Tracker — database: {$dbName}\n";
    echo "Tracking table (schema_migrations): " . ($trackingExists ? 'PRESENT' : 'NOT CREATED YET') . "\n";
    echo str_repeat('-', 78) . "\n";

    if ($mode === 'status') {
        $pendingCount = 0;
        $untrackedApplied = 0;
        $failedCount = 0;
        $driftCount = 0;
        foreach ($manifest as $entry) {
            $name = $entry['name'];
            $checksum = migrationChecksum($entry);
            $detected = ($entry['detect'])($cnx);
            $row = $tracked[$name] ?? null;

            if ($row !== null && $row['status'] === 'applied') {
                $changed = $row['checksum'] !== $checksum;
                if ($changed) {
                    $driftCount++;
                }
                $drift = $changed ? ' [CHECKSUM CHANGED]' : '';
                echo "[APPLIED]   {$name} (tracked {$row['applied_at']}){$drift}\n";
            } elseif ($row !== null && $row['status'] === 'failed') {
                $failedCount++;
                echo "[FAILED]    {$name} (last failed {$row['applied_at']}: {$row['notes']})\n";
            } elseif ($detected) {
                $untrackedApplied++;
                echo "[DETECTED]  {$name} (schema present, not yet recorded in schema_migrations)\n";
            } else {
                $pendingCount++;
                echo "[PENDING]   {$name} — {$entry['description']}\n";
            }
        }
        $unknownFiles = findUnknownSqlFiles($manifest);
        echo str_repeat('-', 78) . "\n";
        echo "Summary: pending={$pendingCount}, detected_untracked={$untrackedApplied}, tracked=" . count($tracked)
            . ", failed={$failedCount}, checksum_drift={$driftCount}, unknown_sql=" . count($unknownFiles) . "\n";
        echo "Excluded legacy/unsafe files (not managed automatically):\n";
        foreach (excludedMigrationFiles() as $exName => $exReason) {
            if (in_array($exName, ['planify.sql', 'migration_2026_12_17_schema_migrations.sql'], true)) {
                continue;
            }
            echo "  - {$exName} ({$exReason})\n";
        }
        if (!empty($unknownFiles)) {
            echo "WARNING — Unreviewed SQL files in database/ (will NOT be executed):\n";
            foreach ($unknownFiles as $uf) {
                echo "  - {$uf}\n";
            }
        }
        exit($failedCount > 0 || $driftCount > 0 ? 1 : 0);
    }

    if (!$confirmed) {
        fwrite(STDERR, "Refusing to modify the database without --yes. Create a mysqldump backup first.\n");
        exit(2);
    }

    // Refuse to proceed if unreviewed SQL files were dropped into database/ or if another runner holds the lock.
    $unknownFiles = findUnknownSqlFiles($manifest);
    if (!empty($unknownFiles)) {
        fwrite(STDERR, "Refusing to run while unreviewed SQL file(s) exist in database/: " . implode(', ', $unknownFiles) . "\n");
        exit(1);
    }

    $lockAcquired = (int) $cnx->query("SELECT GET_LOCK('planify_schema_migrations', 10)")->fetchColumn();
    if ($lockAcquired !== 1) {
        fwrite(STDERR, "Could not acquire migration lock (another migration process may be running).\n");
        exit(1);
    }

    try {
        ensureTrackingTable($cnx);
        $tracked = getTrackedMigrations($cnx);

        // Enforce checksum integrity on all previously applied migrations before making any change.
        foreach ($manifest as $entry) {
            $name = $entry['name'];
            $checksum = migrationChecksum($entry);
            if (isset($tracked[$name]) && $tracked[$name]['status'] === 'applied' && $tracked[$name]['checksum'] !== $checksum) {
                fwrite(STDERR, "Integrity error: applied migration {$name} checksum mismatch (expected {$tracked[$name]['checksum']}, got {$checksum}).\n");
                exit(1);
            }
        }

        if ($mode === 'baseline') {
            $recorded = 0;
            foreach ($manifest as $entry) {
                $name = $entry['name'];
                $checksum = migrationChecksum($entry);
                if (isset($tracked[$name]) && $tracked[$name]['status'] === 'applied') {
                    echo "[SKIP]      {$name} (already tracked)\n";
                    continue;
                }
                if (($entry['detect'])($cnx)) {
                    recordMigration($cnx, $name, $checksum, 'applied', 'Baselined from existing schema');
                    $recorded++;
                    echo "[BASELINED] {$name}\n";
                } else {
                    echo "[PENDING]   {$name} (not present in schema — not baselined)\n";
                }
            }
            echo "Baseline complete: recorded {$recorded} migration(s).\n";
            exit(0);
        }

        if ($mode === 'apply') {
            $applied = 0;
            foreach ($manifest as $entry) {
                $name = $entry['name'];
                $checksum = migrationChecksum($entry);
                if (isset($tracked[$name]) && $tracked[$name]['status'] === 'applied') {
                    echo "[SKIP]      {$name} (already tracked)\n";
                    continue;
                }
                if (($entry['detect'])($cnx)) {
                    recordMigration($cnx, $name, $checksum, 'applied', 'Detected already present during apply');
                    echo "[ADOPTED]   {$name} (schema already satisfied; recorded in schema_migrations)\n";
                    continue;
                }

                echo "[APPLYING]  {$name} — {$entry['description']}\n";
                $sql = $entry['safe_sql'] ?? file_get_contents(__DIR__ . '/' . $name);
                if ($sql === false) {
                    throw new RuntimeException("Could not read {$name}");
                }

                try {
                    foreach (splitSqlStatements($sql) as $stmt) {
                        $cnx->exec($stmt);
                    }
                    recordMigration($cnx, $name, $checksum, 'applied', 'Applied by database/migrate.php');
                    $applied++;
                    echo "[OK]        {$name}\n";
                } catch (Throwable $e) {
                    try {
                        recordMigration($cnx, $name, $checksum, 'failed', substr($e->getMessage(), 0, 250));
                    } catch (Throwable $ignored) {
                    }
                    fwrite(STDERR, "[FAILED]    {$name}: {$e->getMessage()}\n");
                    exit(1);
                }
            }
            echo "Apply complete: executed {$applied} pending migration(s).\n";
            exit(0);
        }
    } finally {
        try {
            $cnx->query("SELECT RELEASE_LOCK('planify_schema_migrations')");
        } catch (Throwable $ignored) {
        }
    }
} catch (Throwable $e) {
    fwrite(STDERR, "Migration error: " . $e->getMessage() . "\n");
    exit(1);
}
