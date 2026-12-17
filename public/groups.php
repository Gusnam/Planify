<?php
// public/groups.php
// Shared task lists (study groups).
//   GET                      -> my groups with their members
//   POST {action: create, name}
//   POST {action: invite, groupId, username}
//   POST {action: leave, groupId}
//   POST {action: disband, groupId}   (owner only)
//
// A member sees the group's tasks on their board; the owner gets full
// control while members may change status and comment. Disbanding a
// group nulls tasks.group_id (ON DELETE SET NULL), so every card
// survives as a private task instead of vanishing with the list.

require_once __DIR__ . '/../config/security.php';
planifyStartSession();
planifySendSecurityHeaders(false);

header('Content-Type: application/json; charset=utf-8');

require_once __DIR__ . '/../config/database.php';

function fail($code, $message) {
    http_response_code($code);
    echo json_encode(['success' => false, 'message' => $message]);
    exit;
}

if (!isset($_SESSION['user_id'])) {
    fail(401, 'You need to sign in first.');
}

$userId = (int) $_SESSION['user_id'];
$method = $_SERVER['REQUEST_METHOD'];

/* every mutation carries the session's CSRF token (header or body) */
if ($method !== 'GET') {
    $raw = file_get_contents('php://input');
    $payload = json_decode($raw, true);
    planifyRequireCsrfJson(is_array($payload) ? $payload : null);
}

const GROUP_NAME_MAX = 80;

/* ------------------------------------------------------------------ GET */
if ($method === 'GET') {
    try {
        $cnx = getCnx();

        $stmt = $cnx->prepare(
            "SELECT g.id, g.name, g.owner_id, g.Date_created_Group,
                    u.username AS owner_username,
                    m.user_id AS member_id, mu.username, mu.first_name, mu.last_name
             FROM task_groups g
             JOIN users u ON u.id = g.owner_id
             JOIN task_group_members m ON m.group_id = g.id
             JOIN users mu ON mu.id = m.user_id
             WHERE g.id IN (SELECT group_id FROM task_group_members WHERE user_id = ?)
             ORDER BY g.Date_created_Group ASC, g.id ASC, m.user_id ASC"
        );
        $stmt->execute([$userId]);

        $groups = [];
        foreach ($stmt->fetchAll() as $r) {
            $gid = (int) $r['id'];
            if (!isset($groups[$gid])) {
                $groups[$gid] = [
                    'id' => $gid,
                    'name' => $r['name'],
                    'ownerId' => (int) $r['owner_id'],
                    'mine' => (int) $r['owner_id'] === $userId,
                    'createdAt' => $r['Date_created_Group'],
                    'members' => [],
                ];
            }
            $groups[$gid]['members'][] = [
                'id' => (int) $r['member_id'],
                'username' => $r['username'],
                'name' => trim($r['first_name'] . ' ' . $r['last_name']),
            ];
        }

        echo json_encode(['success' => true, 'groups' => array_values($groups)]);
        exit;
    } catch (PDOException $e) {
        error_log($e->getMessage());
        fail(500, 'Could not load your groups.');
    }
}

/* ---------------------------------------------------------------- POST */
if ($method === 'POST') {
    $raw = file_get_contents('php://input');
    $payload = json_decode($raw, true);
    if (!is_array($payload)) {
        fail(400, 'Invalid request body.');
    }

    $action = trim((string) ($payload['action'] ?? ''));

    try {
        $cnx = getCnx();

        /* ---- create ---- */
        if ($action === 'create') {
            $name = trim((string) ($payload['name'] ?? ''));
            if ($name === '' || mb_strlen($name) > GROUP_NAME_MAX) {
                fail(400, 'Name your list (1-80 characters).');
            }

            $cnx->beginTransaction();
            $stmt = $cnx->prepare("INSERT INTO task_groups (name, owner_id) VALUES (?, ?)");
            $stmt->execute([$name, $userId]);
            $groupId = (int) $cnx->lastInsertId();

            $stmt = $cnx->prepare("INSERT INTO task_group_members (group_id, user_id) VALUES (?, ?)");
            $stmt->execute([$groupId, $userId]);
            $cnx->commit();

            echo json_encode([
                'success' => true,
                'message' => 'List created',
                'group' => [
                    'id' => $groupId,
                    'name' => $name,
                    'ownerId' => $userId,
                    'mine' => true,
                    'members' => [['id' => $userId, 'username' => null, 'name' => null]],
                ],
            ]);
            exit;
        }

        $groupId = (int) ($payload['groupId'] ?? 0);
        if ($groupId <= 0) {
            fail(400, 'Missing list id.');
        }

        $stmt = $cnx->prepare("SELECT id, name, owner_id FROM task_groups WHERE id = ? LIMIT 1");
        $stmt->execute([$groupId]);
        $group = $stmt->fetch();
        if (!$group) {
            fail(404, 'That list does not exist.');
        }

        /* ---- invite ---- */
        if ($action === 'invite') {
            // Any member may bring someone in — a study group is open by design.
            $stmt = $cnx->prepare("SELECT COUNT(*) FROM task_group_members WHERE group_id = ? AND user_id = ?");
            $stmt->execute([$groupId, $userId]);
            if ((int) $stmt->fetchColumn() === 0) {
                fail(403, 'Join this list before inviting anyone.');
            }

            $username = trim((string) ($payload['username'] ?? ''));
            if ($username === '') {
                fail(400, 'Enter a username.');
            }

            $stmt = $cnx->prepare("SELECT id FROM users WHERE username = ? LIMIT 1");
            $stmt->execute([$username]);
            $invitee = $stmt->fetch();
            if (!$invitee) {
                fail(404, 'No account with that username.');
            }
            $inviteeId = (int) $invitee['id'];
            if ($inviteeId === $userId) {
                fail(400, 'You are already on this list.');
            }

            $stmt = $cnx->prepare(
                "INSERT IGNORE INTO task_group_members (group_id, user_id) VALUES (?, ?)"
            );
            $stmt->execute([$groupId, $inviteeId]);
            if ($stmt->rowCount() === 0) {
                fail(409, 'They are already on this list.');
            }

            echo json_encode(['success' => true, 'message' => "@{$username} joined “{$group['name']}”"]);
            exit;
        }

        // Membership is checked once for the two actions below.
        $stmt = $cnx->prepare("SELECT COUNT(*) FROM task_group_members WHERE group_id = ? AND user_id = ?");
        $stmt->execute([$groupId, $userId]);
        $isMember = (int) $stmt->fetchColumn() > 0;
        if (!$isMember) {
            fail(403, 'You are not on that list.');
        }

        /* ---- leave ---- */
        if ($action === 'leave') {
            if ((int) $group['owner_id'] === $userId) {
                fail(409, 'You own this list — disband it instead.');
            }
            $stmt = $cnx->prepare("DELETE FROM task_group_members WHERE group_id = ? AND user_id = ?");
            $stmt->execute([$groupId, $userId]);
            echo json_encode(['success' => true, 'message' => 'You left the list']);
            exit;
        }

        /* ---- disband ---- */
        if ($action === 'disband') {
            if ((int) $group['owner_id'] !== $userId) {
                fail(403, 'Only the owner can disband a list.');
            }
            // tasks.group_id is ON DELETE SET NULL: the cards stay, now private.
            $stmt = $cnx->prepare("DELETE FROM task_groups WHERE id = ?");
            $stmt->execute([$groupId]);
            echo json_encode(['success' => true, 'message' => 'List disbanded — its tasks are yours alone now']);
            exit;
        }

        fail(400, 'Unknown action.');
    } catch (PDOException $e) {
        if (isset($cnx) && $cnx->inTransaction()) {
            $cnx->rollBack();
        }
        error_log($e->getMessage());
        fail(500, 'That list could not be saved.');
    }
}

methodNotAllowed('GET, POST');
