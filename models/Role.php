<?php
// models/Role.php
// Role rules for Planify:
//   * client (Student)              — sees the offers, books appointments
//   * provider (Service provider)   — publishes offers for their services
//   * client & provider             — earned automatically: 3 published services
//                                     with an average rating of 4.0+; never picked
//                                     in Settings
//   * creator                       — the three people who built Planify
//                                     (Gusnam, M3, Paramos); they can ban,
//                                     verify, recommend and read everything
//
// Providers are demoted back to plain clients when they disappear for 90+ days
// or their average rating sinks below 2.5 — unless a creator verified them.

require_once __DIR__ . '/../config/database.php';

/* ------------------------------------------------------------------
   Who the creators are
   Reserved usernames are matched case-insensitively; the custom e-mail
   list is the fallback for accounts created before a reserved name was
   taken over.
   ------------------------------------------------------------------ */
const CREATOR_USERNAMES = ['gusnam', 'm3', 'paramos'];
const CREATOR_EMAILS = ['gusnam@planify.app', 'm3@planify.app', 'paramos@planify.app'];

/* ------------------------------------------------------------------
   Tunables — promotion / demotion
   ------------------------------------------------------------------ */
const ROLE_MIN_SERVICES = 3;          // published services to earn the combined role
const ROLE_MIN_RATING_COUNT = 2;      // ratings that must exist before we trust the average
const ROLE_PROMOTE_AVG = 4.0;         // average score needed to earn it
const ROLE_DEMOTE_AVG = 2.5;          // average below this loses the provider role
const ROLE_MAX_SILENCE_DAYS = 90;     // days offline before a provider is demoted

/* ------------------------------------------------------------------
   The role vocabulary used across the database and the UI
   ------------------------------------------------------------------ */
const ROLE_CLIENT = 'Student';
const ROLE_PROVIDER = 'Service provider';
const ROLE_BOTH = 'Student & Service provider';
const ROLE_CREATOR = 'Creator';

// Everything Settings is allowed to write (the combined role and Creator are not)
const ROLE_CHOICEABLE = [ROLE_CLIENT, ROLE_PROVIDER];

// Everything a profile row may ever hold
const ROLE_ALL = [ROLE_CLIENT, ROLE_PROVIDER, ROLE_BOTH, ROLE_CREATOR];

// Supported automatic transition audit actions
const ROLE_AUDIT_ACTIONS = ['promote', 'demote'];

function roleNormalize($role) {
    $role = trim((string) $role);
    if ($role === 'student') {
        return ROLE_CLIENT;
    }
    return in_array($role, ROLE_ALL, true) ? $role : null;
}

function roleIsCreator($role) {
    return $role === ROLE_CREATOR;
}

/* ------------------------------------------------------------------
   Creator identification: reserved username OR custom e-mail
   ------------------------------------------------------------------ */
function isCreatorAccount($username, $email) {
    $username = strtolower(trim((string) $username));
    $email = strtolower(trim((string) $email));

    if (in_array($username, CREATOR_USERNAMES, true)) {
        return true;
    }
    if (in_array($email, CREATOR_EMAILS, true)) {
        return true;
    }
    return false;
}

/* ------------------------------------------------------------------
   Promote reserved accounts the moment we see them (login / session).
   Safe to call on every request: it only writes when something changed.
   ------------------------------------------------------------------ */
function syncCreatorRole($userId, $username, $email, $currentRole) {
    if ($currentRole === ROLE_CREATOR) {
        return ROLE_CREATOR;
    }
    if (!isCreatorAccount($username, $email)) {
        return $currentRole;
    }

    try {
        $cnx = getCnx();
        $stmt = $cnx->prepare(
            "UPDATE users SET role = ?
             WHERE id = ? AND (role IS NULL OR role <> ?)"
        );
        $stmt->execute([ROLE_CREATOR, $userId, ROLE_CREATOR]);
        return ROLE_CREATOR;
    } catch (PDOException $e) {
        error_log($e->getMessage());
        return $currentRole;
    }
}

/* ------------------------------------------------------------------
   Activity: called whenever an authenticated request touches the app.
   Drives the "provider disappeared" demotion rule.
   ------------------------------------------------------------------ */
function touchActivity($userId) {
    try {
        $cnx = getCnx();
        $stmt = $cnx->prepare("UPDATE users SET last_seen = NOW() WHERE id = ?");
        $stmt->execute([$userId]);
    } catch (PDOException $e) {
        error_log($e->getMessage());
    }
}

/* ------------------------------------------------------------------
   What a provider has actually done: published services + rating stats
   ------------------------------------------------------------------ */
function providerStats($userId) {
    $stats = [
        'services' => 0,
        'ratings' => 0,
        'average' => null,
        'last_seen' => null,
        'verified' => false,
        'banned' => false,
    ];

    try {
        $cnx = getCnx();

        $stmt = $cnx->prepare(
            "SELECT COUNT(*) AS n FROM services
             WHERE provider_id = ? AND status <> 'draft'"
        );
        $stmt->execute([$userId]);
        $stats['services'] = (int) $stmt->fetchColumn();

        $stmt = $cnx->prepare(
            "SELECT COUNT(*) AS n, AVG(score) AS avg_score
             FROM ratings WHERE provider_id = ?"
        );
        $stmt->execute([$userId]);
        $row = $stmt->fetch();
        $stats['ratings'] = (int) $row['n'];
        $stats['average'] = $row['avg_score'] === null ? null : round((float) $row['avg_score'], 2);

        $stmt = $cnx->prepare(
            "SELECT last_seen, verified, banned FROM users WHERE id = ? LIMIT 1"
        );
        $stmt->execute([$userId]);
        if ($user = $stmt->fetch()) {
            $stats['last_seen'] = $user['last_seen'];
            $stats['verified'] = (bool) $user['verified'];
            $stats['banned'] = (bool) $user['banned'];
        }
    } catch (PDOException $e) {
        error_log($e->getMessage());
    }

    return $stats;
}

/* ------------------------------------------------------------------
   Does this user qualify for the combined "Client & Provider" role?
   Needs enough published services AND a good average from enough people.
   ------------------------------------------------------------------ */
function qualifiesForBoth($stats) {
    if ($stats['services'] < ROLE_MIN_SERVICES) {
        return false;
    }
    if ($stats['ratings'] < ROLE_MIN_RATING_COUNT || $stats['average'] === null) {
        return false;
    }
    return $stats['average'] >= ROLE_PROMOTE_AVG;
}

/* ------------------------------------------------------------------
   Should a provider lose the role?
   Verified providers are protected — only the creators can take it away.
   ------------------------------------------------------------------ */
function qualifiesForDemotion($stats) {
    if ($stats['verified']) {
        return false;
    }
    if ($stats['average'] !== null && $stats['ratings'] >= ROLE_MIN_RATING_COUNT
        && $stats['average'] < ROLE_DEMOTE_AVG) {
        return ['reason' => 'rating', 'detail' => "average rating {$stats['average']} is below " . ROLE_DEMOTE_AVG];
    }
    if ($stats['last_seen'] !== null) {
        $days = (time() - strtotime($stats['last_seen'])) / 86400;
        if ($days >= ROLE_MAX_SILENCE_DAYS) {
            return ['reason' => 'inactive', 'detail' => 'offline for ' . (int) $days . ' days'];
        }
    }
    return false;
}

/* ------------------------------------------------------------------
   Re-evaluate one user's role. Returns the role they now hold.

   Order matters: creators are untouchable, then the combined role is
   granted, then a provider who stopped performing falls back to client.
   ------------------------------------------------------------------ */
function evaluateRole($userId) {
    try {
        $cnx = getCnx();
        $stmt = $cnx->prepare("SELECT id, username, email, role FROM users WHERE id = ? LIMIT 1");
        $stmt->execute([$userId]);
        $user = $stmt->fetch();
    } catch (PDOException $e) {
        error_log($e->getMessage());
        return null;
    }
    if (!$user) {
        return null;
    }

    // Reserved accounts always win.
    if (isCreatorAccount($user['username'], $user['email'])) {
        return syncCreatorRole($userId, $user['username'], $user['email'], $user['role']);
    }

    $role = roleNormalize($user['role']);

    // Creators are never demoted or reshuffled by the automatic rules.
    if ($role === ROLE_CREATOR) {
        return $role;
    }

    $stats = providerStats($userId);

    // Already holds the combined role — keep it unless demotion applies
    // (the combined role still contains the provider half).
    if ($role === ROLE_BOTH && !qualifiesForDemotion($stats)) {
        return $role;
    }

    // Earn the combined role.
    if (($role === ROLE_CLIENT || $role === ROLE_PROVIDER) && qualifiesForBoth($stats)) {
        if ($role !== ROLE_BOTH) {
            return transitionRole($userId, 'promote', $role, ROLE_BOTH);
        }
        return $role;
    }

    // Fall back to a plain client.
    if (($role === ROLE_PROVIDER || $role === ROLE_BOTH) && qualifiesForDemotion($stats)) {
        if ($role !== ROLE_CLIENT) {
            return transitionRole($userId, 'demote', $role, ROLE_CLIENT);
        }
        return $role;
    }

    return $role;
}

/**
 * Inspect users.role CHARACTER_MAXIMUM_LENGTH on the active PDO connection.
 */
function usersRoleMaxLength(PDO $cnx): ?int {
    $stmt = $cnx->query(
        "SELECT CHARACTER_MAXIMUM_LENGTH
         FROM INFORMATION_SCHEMA.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE()
           AND TABLE_NAME = 'users'
           AND COLUMN_NAME = 'role'
         LIMIT 1"
    );
    $value = $stmt->fetchColumn();
    if ($value === false || $value === null) {
        return null;
    }
    $len = (int) $value;
    return $len > 0 ? $len : null;
}

/**
 * Atomically transition a user's role and record the audit entry on one PDO
 * connection and one InnoDB transaction, guarded against stale reads,
 * concurrent duplicates, creator overwrites, and column-width truncation.
 */
function transitionRole($userId, $action, $expectedRole, $toRole, ?PDO $cnx = null) {
    $userId = (int) $userId;
    if ($userId < 1) {
        throw new InvalidArgumentException('Invalid user ID for role transition.');
    }
    if (!is_string($action) || !in_array($action, ROLE_AUDIT_ACTIONS, true)) {
        throw new InvalidArgumentException('Unsupported role transition audit action.');
    }
    $allowedTransitionRoles = [ROLE_CLIENT, ROLE_PROVIDER, ROLE_BOTH];
    if (!is_string($expectedRole) || !in_array($expectedRole, $allowedTransitionRoles, true)) {
        throw new InvalidArgumentException('Invalid expected role for transition.');
    }
    if (!is_string($toRole) || !in_array($toRole, $allowedTransitionRoles, true)) {
        throw new InvalidArgumentException('Invalid target role for transition.');
    }

    $ownsCnx = ($cnx === null);
    if (!$ownsCnx && $cnx->inTransaction()) {
        throw new RuntimeException('Cannot start a role transition inside an existing transaction.');
    }

    $startedTx = false;
    try {
        if ($ownsCnx) {
            $cnx = getCnx();
        }

        $maxLen = usersRoleMaxLength($cnx);
        if ($maxLen === null || mb_strlen($toRole, 'UTF-8') > $maxLen) {
            // Column cannot safely store $toRole without truncation: refuse write and audit cleanly.
            $curStmt = $cnx->prepare("SELECT username, email, role FROM users WHERE id = ? LIMIT 1");
            $curStmt->execute([$userId]);
            $cur = $curStmt->fetch();
            if (!$cur) {
                return null;
            }
            if (isCreatorAccount($cur['username'], $cur['email'])) {
                return ROLE_CREATOR;
            }
            return roleNormalize($cur['role']);
        }

        $cnx->beginTransaction();
        $startedTx = true;

        $lockStmt = $cnx->prepare(
            "SELECT id, username, email, role FROM users WHERE id = ? LIMIT 1 FOR UPDATE"
        );
        $lockStmt->execute([$userId]);
        $locked = $lockStmt->fetch();
        if (!$locked) {
            $cnx->rollBack();
            $startedTx = false;
            return null;
        }

        if (isCreatorAccount($locked['username'], $locked['email'])) {
            $cnx->rollBack();
            $startedTx = false;
            return ROLE_CREATOR;
        }

        $currentNormalized = roleNormalize($locked['role']);
        if ($currentNormalized === ROLE_CREATOR) {
            $cnx->rollBack();
            $startedTx = false;
            return ROLE_CREATOR;
        }
        if ($currentNormalized === $toRole) {
            $cnx->rollBack();
            $startedTx = false;
            return $toRole;
        }
        if ($currentNormalized !== $expectedRole) {
            $cnx->rollBack();
            $startedTx = false;
            return $currentNormalized;
        }

        $upd = $cnx->prepare("UPDATE users SET role = ? WHERE id = ?");
        $upd->execute([$toRole, $userId]);

        $audit = $cnx->prepare(
            "INSERT INTO creator_actions (creator_id, action, target_user_id, note)
             VALUES (?, ?, ?, ?)"
        );
        $audit->execute([null, $action, $userId, "$expectedRole -> $toRole"]);

        $cnx->commit();
        $startedTx = false;
        return $toRole;
    } catch (PDOException $e) {
        if ($startedTx && $cnx instanceof PDO && $cnx->inTransaction()) {
            $cnx->rollBack();
        }
        error_log($e->getMessage());
        return null;
    } catch (Throwable $e) {
        if ($startedTx && $cnx instanceof PDO && $cnx->inTransaction()) {
            $cnx->rollBack();
        }
        throw $e;
    }
}

function writeRole($userId, $role) {
    try {
        $cnx = getCnx();
        $stmt = $cnx->prepare("UPDATE users SET role = ? WHERE id = ?");
        $stmt->execute([$role, $userId]);
        return $role;
    } catch (PDOException $e) {
        error_log($e->getMessage());
        return null;
    }
}

// Keep an audit trail of every automatic role change.
function recordRoleChange($userId, $action, $from, $to) {
    try {
        $cnx = getCnx();
        $stmt = $cnx->prepare(
            "INSERT INTO creator_actions (creator_id, action, target_user_id, note)
             VALUES (?, ?, ?, ?)"
        );
        // NULL creator_id = the system itself, not a human
        $stmt->execute([null, $action, $userId, "$from -> $to"]);
    } catch (PDOException $e) {
        // The audit trail must never break a role change.
        error_log($e->getMessage());
    }
}

/* ------------------------------------------------------------------
   What each role is allowed to do — the interface gates on this.
   ------------------------------------------------------------------ */
function rolePermissions($role) {
    $role = roleNormalize($role);

    return [
        'seeOffers'     => true,                                  // everyone browses offers
        'book'          => true,                                  // everyone may book
        'manageOffers'  => in_array($role, [ROLE_PROVIDER, ROLE_BOTH, ROLE_CREATOR], true),
        'ownAvailability'=> in_array($role, [ROLE_PROVIDER, ROLE_BOTH, ROLE_CREATOR], true),
        'chat'          => true,
        'moderate'      => $role === ROLE_CREATOR,                // ban / verify / recommend
        'creator'       => $role === ROLE_CREATOR,
        'verified'      => false,
        'role'          => $role,
        'roleKey'       => [
            ROLE_CLIENT => 'client',
            ROLE_PROVIDER => 'provider',
            ROLE_BOTH => 'both',
            ROLE_CREATOR => 'creator',
        ][$role ?? ''] ?? 'guest',
    ];
}

/* ------------------------------------------------------------------
   Creators: audit what they did
   ------------------------------------------------------------------ */
function logCreatorAction($creatorId, $action, $targetUserId = null, $note = null) {
    try {
        $cnx = getCnx();
        $stmt = $cnx->prepare(
            "INSERT INTO creator_actions (creator_id, action, target_user_id, note)
             VALUES (?, ?, ?, ?)"
        );
        $stmt->execute([$creatorId, $action, $targetUserId, $note]);
        return true;
    } catch (PDOException $e) {
        error_log($e->getMessage());
        return false;
    }
}
