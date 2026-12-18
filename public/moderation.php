<?php
// public/moderation.php
// Creator-only control panel: ban, verify, recommend, inspect status.
//   GET                -> every account + its role/stats + recent audit trail
//   POST {action, ...} -> one moderation action
//
// Actions:
//   {action:'ban',    userId, reason?}
//   {action:'unban',  userId}
//   {action:'verify', userId, on:true|false}
//   {action:'role',   userId, role}
//   {action:'recommend', userId, on:true|false}   (verified = recommended)

require_once __DIR__ . '/../config/security.php';
planifyStartSession();
planifySendSecurityHeaders(false);

header('Content-Type: application/json; charset=utf-8');

require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../config/chat.php';
require_once __DIR__ . '/../models/Role.php';

function fail($code, $message) {
    http_response_code($code);
    echo json_encode(['success' => false, 'message' => $message]);
    exit;
}

if (!isset($_SESSION['user_id'])) {
    fail(401, 'You need to sign in first.');
}

$userId = (int) $_SESSION['user_id'];
$role = evaluateRole($userId) ?? roleNormalize($_SESSION['role'] ?? null);

// Hard gate: only creators reach this file.
if ($role !== ROLE_CREATOR) {
    fail(403, 'Only the Planify creators can do that.');
}

$method = $_SERVER['REQUEST_METHOD'];

/* ------------------------------------------------------------------ GET */
if ($method === 'GET') {
    try {
        $cnx = getCnx();
        planifyAssertActiveAccountJson($cnx, $userId);

        $stmt = $cnx->query(
            "SELECT u.id, u.username, u.first_name, u.last_name, u.email, u.role,
                    u.verified, u.banned, u.ban_reason, u.last_seen,
                    u.date_created_user, u.registration_type,
                    (SELECT COUNT(*) FROM services s WHERE s.provider_id = u.id) AS services,
                    (SELECT COUNT(*) FROM ratings r WHERE r.provider_id = u.id) AS ratings,
                    (SELECT AVG(r.score) FROM ratings r WHERE r.provider_id = u.id) AS avg_score,
                    (SELECT COUNT(*) FROM appointments a
                       JOIN services s2 ON s2.id = a.service_id
                      WHERE s2.provider_id = u.id) AS bookings
             FROM users u
             ORDER BY u.date_created_user ASC"
        );
        $users = $stmt->fetchAll();

        $audit = $cnx->query(
            "SELECT a.id, a.creator_id, a.action, a.target_user_id, a.note,
                    a.Date_created_Action, u.username AS creator_name
             FROM creator_actions a
             LEFT JOIN users u ON u.id = a.creator_id
             ORDER BY a.id DESC
             LIMIT 50"
        )->fetchAll();

        echo json_encode([
            'success' => true,
            'users' => array_map(function ($u) {
                $lastSeen = $u['last_seen'];
                $silenceDays = $lastSeen
                    ? (int) floor((time() - strtotime($lastSeen)) / 86400)
                    : null;
                return [
                    'id' => (int) $u['id'],
                    'username' => $u['username'],
                    'name' => trim($u['first_name'] . ' ' . $u['last_name']),
                    'email' => $u['email'],
                    'role' => roleNormalize($u['role']),
                    'roleKey' => rolePermissions($u['role'])['roleKey'],
                    'verified' => (bool) $u['verified'],
                    'banned' => (bool) $u['banned'],
                    'banReason' => $u['ban_reason'],
                    'lastSeen' => $lastSeen,
                    'silenceDays' => $silenceDays,
                    'created' => $u['date_created_user'],
                    'registration' => $u['registration_type'],
                    'stats' => [
                        'services' => (int) $u['services'],
                        'ratings' => (int) $u['ratings'],
                        'average' => $u['avg_score'] === null ? null : round((float) $u['avg_score'], 2),
                        'bookings' => (int) $u['bookings'],
                    ],
                ];
            }, $users),
            'audit' => array_map(function ($a) {
                return [
                    'id' => (int) $a['id'],
                    'creator' => $a['creator_name'] ?? 'system',
                    'action' => $a['action'],
                    'targetUserId' => $a['target_user_id'] === null ? null : (int) $a['target_user_id'],
                    'note' => $a['note'],
                    'at' => $a['Date_created_Action'],
                ];
            }, $audit),
        ]);
        exit;
    } catch (PDOException $e) {
        error_log($e->getMessage());
        fail(500, 'Could not load the moderation panel.');
    }
}

/* ---------------------------------------------------------------- POST */
if ($method !== 'POST') {
    http_response_code(405);
    header('Allow: GET, POST');
    echo json_encode(['success' => false, 'message' => 'Method not allowed.']);
    exit;
}

$payload = json_decode(file_get_contents('php://input'), true);
planifyRequireCsrfJson(is_array($payload) ? $payload : null);
if (!is_array($payload)) {
    fail(400, 'Invalid request body.');
}

$action = (string) ($payload['action'] ?? '');
$targetId = (int) ($payload['userId'] ?? 0);

if ($targetId <= 0) {
    fail(400, 'Pick an account first.');
}
if ($targetId === $userId && in_array($action, ['ban', 'role', 'lift-role'], true)) {
    fail(400, 'You cannot do that to your own account.');
}

try {
    $cnx = getCnx();
    $actorStmt = $cnx->prepare("SELECT id, banned FROM users WHERE id = ? LIMIT 1");
    $actorStmt->execute([$userId]);
    $actor = $actorStmt->fetch();
    if (!$actor) {
        fail(401, 'Your account could not be verified.');
    }
    if (!empty($actor['banned'])) {
        fail(403, 'Your account is suspended.');
    }

    $stmt = $cnx->prepare("SELECT id, username, email, role, banned FROM users WHERE id = ? LIMIT 1");
    $stmt->execute([$targetId]);
    $target = $stmt->fetch();
    if (!$target) {
        fail(404, 'That account does not exist.');
    }

    $targetIsCreator = roleNormalize($target['role']) === ROLE_CREATOR
        || isCreatorAccount($target['username'] ?? '', $target['email'] ?? '');
    if ($targetIsCreator && in_array($action, ['ban', 'role', 'lift-role'], true)) {
        fail(403, 'Creator accounts cannot be modified here.');
    }

    switch ($action) {
        case 'ban':
        case 'unban': {
            $banned = $action === 'ban' ? 1 : 0;
            $reason = $banned
                ? mb_substr(trim((string) ($payload['reason'] ?? '')), 0, 255)
                : null;
            if ($banned && $reason === '') {
                $reason = 'Suspended by a creator';
            }
            $stmt = $cnx->prepare("UPDATE users SET banned = ?, ban_reason = ? WHERE id = ?");
            $stmt->execute([$banned, $reason, $targetId]);
            logCreatorAction($userId, $action, $targetId, $reason);
            if ($banned) {
                chatDispatchEvent('user:banned', [$targetId], ['reason' => $reason]);
            }
            echo json_encode(['success' => true, 'banned' => (bool) $banned]);
            exit;
        }

        case 'verify':
        case 'recommend': {
            $on = !empty($payload['on']) ? 1 : 0;
            $stmt = $cnx->prepare("UPDATE users SET verified = ? WHERE id = ?");
            $stmt->execute([$on, $targetId]);
            logCreatorAction($userId, $action, $targetId, $on ? 'recommended' : 'unrecommended');
            echo json_encode(['success' => true, 'verified' => (bool) $on]);
            exit;
        }

        case 'role': {
            $newRole = roleNormalize($payload['role'] ?? '');
            if (!$newRole) {
                fail(400, 'Unknown role.');
            }
            if (!in_array($newRole, ROLE_ALL, true)) {
                fail(400, 'Unknown role.');
            }
            $stmt = $cnx->prepare("UPDATE users SET role = ? WHERE id = ?");
            $stmt->execute([$newRole, $targetId]);
            logCreatorAction($userId, 'set-role', $targetId, $newRole);
            echo json_encode(['success' => true, 'role' => $newRole]);
            exit;
        }

        case 'lift-role': {
            // Put an earned role back on the shelf (e.g. a flagged provider).
            $stmt = $cnx->prepare("UPDATE users SET role = ? WHERE id = ?");
            $stmt->execute([ROLE_CLIENT, $targetId]);
            logCreatorAction($userId, 'lift-role', $targetId, '-> ' . ROLE_CLIENT);
            echo json_encode(['success' => true, 'role' => ROLE_CLIENT]);
            exit;
        }

        default:
            fail(400, 'Unknown moderation action.');
    }
} catch (PDOException $e) {
    error_log($e->getMessage());
    fail(500, 'That action could not be completed.');
}
