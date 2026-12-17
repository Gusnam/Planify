<?php
/**
 * Planify External Identity Model (`user_identities`)
 *
 * Manages Google & Microsoft external identity lookup, safe linking, unlinking,
 * and transactional OAuth user registration with explicit Terms/Privacy consent.
 */

require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/User.php';

/**
 * Check whether the OAuth schema migration (`migration_2026_12_18_oauth_identities.sql`)
 * has been applied to the active database.
 */
function oauthSchemaReady(?PDO $cnx = null): bool {
    try {
        $cnx = $cnx ?? getCnx();
        $t = $cnx->query(
            "SELECT COUNT(*) FROM information_schema.TABLES
             WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'user_identities'"
        );
        if (!$t || (int) $t->fetchColumn() !== 1) {
            return false;
        }
        $c = $cnx->query(
            "SELECT COUNT(*) FROM information_schema.COLUMNS
             WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users'
               AND COLUMN_NAME IN ('terms_accepted_at', 'privacy_version')"
        );
        return $c && (int) $c->fetchColumn() === 2;
    } catch (PDOException $e) {
        error_log('oauthSchemaReady failed: ' . $e->getMessage());
        return false;
    }
}

/**
 * Look up a linked local Planify user strictly by `(provider, provider_subject)`.
 * Never looks up external accounts by email alone.
 */
function findIdentityByProviderSubject(string $provider, string $subject) {
    try {
        $cnx = getCnx();
        $stmt = $cnx->prepare(
            "SELECT ui.id AS identity_id, ui.provider, ui.provider_subject, ui.provider_email, ui.linked_at,
                    u.id, u.first_name, u.last_name, u.username, u.email, u.role, u.banned, u.ban_reason
             FROM user_identities ui
             JOIN users u ON u.id = ui.user_id
             WHERE ui.provider = ? AND ui.provider_subject = ?
             LIMIT 1"
        );
        $stmt->execute([$provider, $subject]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);
        return $row ?: null;
    } catch (PDOException $e) {
        error_log('findIdentityByProviderSubject failed: ' . $e->getMessage());
        return false;
    }
}

/**
 * Return the external providers linked to a given Planify user (safe fields only).
 */
function getUserLinkedIdentities(int $userId) {
    try {
        $cnx = getCnx();
        $stmt = $cnx->prepare(
            "SELECT provider, provider_email, linked_at
             FROM user_identities
             WHERE user_id = ?
             ORDER BY linked_at ASC"
        );
        $stmt->execute([$userId]);
        return $stmt->fetchAll(PDO::FETCH_ASSOC);
    } catch (PDOException $e) {
        error_log('getUserLinkedIdentities failed: ' . $e->getMessage());
        return false;
    }
}

/**
 * Safely link a verified external identity to an already-authenticated Planify user.
 * Enforces uniqueness of `(provider, provider_subject)` and prevents hijacking across accounts.
 */
function linkExternalIdentity(int $userId, string $provider, string $subject, ?string $providerEmail): array {
    $cnx = null;
    try {
        $cnx = getCnx();
        $cnx->beginTransaction();

        // Lock user row and verify account exists & is active
        $uStmt = $cnx->prepare("SELECT id, banned FROM users WHERE id = ? LIMIT 1 FOR UPDATE");
        $uStmt->execute([$userId]);
        $user = $uStmt->fetch(PDO::FETCH_ASSOC);
        if (!$user) {
            $cnx->rollBack();
            return ['ok' => false, 'code' => 404, 'message' => 'Account not found.'];
        }
        if (!empty($user['banned'])) {
            $cnx->rollBack();
            return ['ok' => false, 'code' => 403, 'message' => 'Your account is suspended.'];
        }

        // Prevent one external identity from attaching to multiple Planify accounts
        $subStmt = $cnx->prepare(
            "SELECT id, user_id FROM user_identities
             WHERE provider = ? AND provider_subject = ?
             LIMIT 1 FOR UPDATE"
        );
        $subStmt->execute([$provider, $subject]);
        $existingSub = $subStmt->fetch(PDO::FETCH_ASSOC);
        if ($existingSub) {
            $cnx->rollBack();
            if ((int) $existingSub['user_id'] === $userId) {
                return ['ok' => false, 'code' => 409, 'message' => 'This external account is already linked to your Planify profile.'];
            }
            return ['ok' => false, 'code' => 409, 'message' => 'This external account is already linked to another Planify account.'];
        }

        // Prevent linking a second account from the same provider onto one user
        $provStmt = $cnx->prepare(
            "SELECT id FROM user_identities
             WHERE user_id = ? AND provider = ?
             LIMIT 1 FOR UPDATE"
        );
        $provStmt->execute([$userId, $provider]);
        if ($provStmt->fetch(PDO::FETCH_ASSOC)) {
            $cnx->rollBack();
            return ['ok' => false, 'code' => 409, 'message' => 'You already have a linked account for this provider. Unlink it first to switch.'];
        }

        $ins = $cnx->prepare(
            "INSERT INTO user_identities (user_id, provider, provider_subject, provider_email)
             VALUES (?, ?, ?, ?)"
        );
        $ins->execute([$userId, $provider, $subject, $providerEmail]);
        $cnx->commit();

        return ['ok' => true, 'code' => 200, 'message' => 'External account linked successfully.'];
    } catch (PDOException $e) {
        if ($cnx && $cnx->inTransaction()) {
            $cnx->rollBack();
        }
        if ((int) ($e->errorInfo[1] ?? 0) === 1062) {
            return ['ok' => false, 'code' => 409, 'message' => 'This external account is already linked.'];
        }
        error_log('linkExternalIdentity failed: ' . $e->getMessage());
        return ['ok' => false, 'code' => 500, 'message' => 'Could not link external account.'];
    }
}

/**
 * Unlink a provider from a user while ensuring the user is never locked out of their account.
 */
function unlinkExternalIdentity(int $userId, string $provider): array {
    $cnx = null;
    try {
        $cnx = getCnx();
        $cnx->beginTransaction();

        $uStmt = $cnx->prepare("SELECT id, password_hash, banned FROM users WHERE id = ? LIMIT 1 FOR UPDATE");
        $uStmt->execute([$userId]);
        $user = $uStmt->fetch(PDO::FETCH_ASSOC);
        if (!$user) {
            $cnx->rollBack();
            return ['ok' => false, 'code' => 404, 'message' => 'Account not found.'];
        }
        if (!empty($user['banned'])) {
            $cnx->rollBack();
            return ['ok' => false, 'code' => 403, 'message' => 'Your account is suspended.'];
        }

        $cntStmt = $cnx->prepare("SELECT COUNT(*) FROM user_identities WHERE user_id = ?");
        $cntStmt->execute([$userId]);
        $linkCount = (int) $cntStmt->fetchColumn();

        $hasPassword = !empty($user['password_hash']);
        if (!$hasPassword && $linkCount <= 1) {
            $cnx->rollBack();
            return ['ok' => false, 'code' => 400, 'message' => 'Cannot unlink your only sign-in method.'];
        }

        $del = $cnx->prepare("DELETE FROM user_identities WHERE user_id = ? AND provider = ?");
        $del->execute([$userId, $provider]);
        if ($del->rowCount() === 0) {
            $cnx->rollBack();
            return ['ok' => false, 'code' => 404, 'message' => 'No linked account found for that provider.'];
        }

        $cnx->commit();
        return ['ok' => true, 'code' => 200, 'message' => 'External account unlinked.'];
    } catch (PDOException $e) {
        if ($cnx && $cnx->inTransaction()) {
            $cnx->rollBack();
        }
        error_log('unlinkExternalIdentity failed: ' . $e->getMessage());
        return ['ok' => false, 'code' => 500, 'message' => 'Could not unlink external account.'];
    }
}

/**
 * Create a new local Planify user (with NULL password_hash and explicit consent timestamp)
 * and link their verified external identity atomically in one InnoDB transaction.
 */
function createOAuthUserWithIdentity(
    string $firstName,
    string $lastName,
    string $username,
    string $email,
    string $provider,
    string $subject,
    string $policyVersion
): array {
    $cnx = null;
    try {
        $cnx = getCnx();
        $cnx->beginTransaction();

        $subCheck = $cnx->prepare(
            "SELECT id FROM user_identities WHERE provider = ? AND provider_subject = ? LIMIT 1 FOR UPDATE"
        );
        $subCheck->execute([$provider, $subject]);
        if ($subCheck->fetch(PDO::FETCH_ASSOC)) {
            $cnx->rollBack();
            return ['ok' => false, 'code' => 409, 'message' => 'This external account is already registered. Please sign in instead.'];
        }

        $emailCheck = $cnx->prepare("SELECT id FROM users WHERE email = ? LIMIT 1 FOR UPDATE");
        $emailCheck->execute([$email]);
        if ($emailCheck->fetch(PDO::FETCH_ASSOC)) {
            $cnx->rollBack();
            return ['ok' => false, 'code' => 409, 'message' => 'An account with this email already exists. Please sign in and link your provider in Settings → Security.'];
        }

        $userCheck = $cnx->prepare("SELECT id FROM users WHERE username = ? LIMIT 1 FOR UPDATE");
        $userCheck->execute([$username]);
        if ($userCheck->fetch(PDO::FETCH_ASSOC)) {
            $cnx->rollBack();
            return ['ok' => false, 'code' => 409, 'message' => 'This username is already taken. Please choose another.'];
        }

        $insUser = $cnx->prepare(
            "INSERT INTO users
                (first_name, last_name, username, email, password_hash, registration_type, university, terms_accepted_at, privacy_version)
             VALUES (?, ?, ?, ?, NULL, 'oauth', NULL, NOW(), ?)"
        );
        $insUser->execute([$firstName, $lastName, $username, $email, $policyVersion]);
        $userId = (int) $cnx->lastInsertId();

        $insIdentity = $cnx->prepare(
            "INSERT INTO user_identities (user_id, provider, provider_subject, provider_email)
             VALUES (?, ?, ?, ?)"
        );
        $insIdentity->execute([$userId, $provider, $subject, $email]);

        $cnx->commit();

        return [
            'ok' => true,
            'code' => 201,
            'user' => [
                'id' => $userId,
                'first_name' => $firstName,
                'last_name' => $lastName,
                'username' => $username,
                'email' => $email,
                'role' => 'student',
            ],
        ];
    } catch (PDOException $e) {
        if ($cnx && $cnx->inTransaction()) {
            $cnx->rollBack();
        }
        if ((int) ($e->errorInfo[1] ?? 0) === 1062) {
            return ['ok' => false, 'code' => 409, 'message' => 'Account or external identity already exists.'];
        }
        error_log('createOAuthUserWithIdentity failed: ' . $e->getMessage());
        return ['ok' => false, 'code' => 500, 'message' => 'Could not create your account right now.'];
    }
}

/**
 * Generate a valid default Planify username suggestion (5-20 chars, lowercase alnum/underscore).
 */
function suggestOAuthUsername(string $firstName, string $lastName, string $email): string {
    $seed = strtolower(trim($firstName . ($lastName !== '' ? '_' . $lastName : '')));
    if ($seed === '' || strlen(preg_replace('/[^a-z0-9]/', '', $seed)) < 3) {
        $seed = strtolower((string) strstr($email, '@', true));
    }
    $clean = preg_replace('/[^a-z0-9_]+/', '_', $seed);
    $clean = trim((string) preg_replace('/_+/', '_', (string) $clean), '_');
    if (strlen($clean) < 5) {
        $clean = str_pad($clean !== '' ? $clean : 'user', 5, '0');
    }
    $base = substr($clean, 0, 16);
    $base = trim($base, '_');
    if (strlen($base) < 5) {
        $base = 'user_' . substr(bin2hex(random_bytes(3)), 0, 5);
    }

    if (!findUserByUsername($base)) {
        return $base;
    }
    for ($i = 0; $i < 10; $i++) {
        $suffix = (string) random_int(10, 999);
        $candidate = substr($base, 0, 20 - strlen($suffix)) . $suffix;
        $candidate = trim($candidate, '_');
        if (preg_match('/^[a-z0-9][a-z0-9_]{3,18}[a-z0-9]$/', $candidate) === 1 && !findUserByUsername($candidate)) {
            return $candidate;
        }
    }
    return 'u' . substr(bin2hex(random_bytes(6)), 0, 12);
}
