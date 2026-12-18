<?php
/**
 * Planify Internal Node.js -> PHP Chat Bridge (`POST public/chat-internal.php`)
 *
 * Strictly protected by constant-time `X-Planify-Bridge-Secret` verification.
 * External browsers can never invoke this endpoint (HTTP 403).
 *
 * Supported actions:
 *   - verify_membership { userId, conversationId } -> confirms active unbanned participant & returns peer user IDs
 *   - touch_presence    { userId }                 -> updates users.last_seen = NOW() and returns contact user IDs
 *   - user_peers        { userId }                 -> returns active conversation peer user IDs for presence broadcasts
 */

require_once __DIR__ . '/../config/security.php';
require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../config/chat.php';
require_once __DIR__ . '/../models/Chat.php';

planifySendSecurityHeaders(false);
header('Content-Type: application/json; charset=utf-8');

if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'POST') {
    http_response_code(405);
    header('Allow: POST');
    echo json_encode(['success' => false, 'message' => 'Method not allowed.']);
    exit;
}

if (!chatVerifyInternalBridgeHeader()) {
    http_response_code(403);
    echo json_encode(['success' => false, 'message' => 'Forbidden.']);
    exit;
}

$payload = json_decode((string) file_get_contents('php://input'), true);
if (!is_array($payload)) {
    http_response_code(400);
    echo json_encode(['success' => false, 'message' => 'Invalid JSON payload.']);
    exit;
}

$action = strtolower(trim((string) ($payload['action'] ?? '')));
$userId = (int) ($payload['userId'] ?? 0);

if ($userId <= 0) {
    http_response_code(400);
    echo json_encode(['success' => false, 'message' => 'Invalid userId.']);
    exit;
}

try {
    $cnx = getCnx();

    $uStmt = $cnx->prepare("SELECT id, banned FROM users WHERE id = ? LIMIT 1");
    $uStmt->execute([$userId]);
    $user = $uStmt->fetch(PDO::FETCH_ASSOC);
    if (!$user || !empty($user['banned'])) {
        http_response_code(403);
        echo json_encode(['success' => false, 'banned' => true, 'message' => 'Account inactive or suspended.']);
        exit;
    }

    if (!chatSchemaReady($cnx)) {
        echo json_encode(['success' => true, 'peers' => [], 'allowed' => false]);
        exit;
    }

    if ($action === 'verify_membership') {
        $conversationId = (int) ($payload['conversationId'] ?? 0);
        if ($conversationId <= 0) {
            http_response_code(400);
            echo json_encode(['success' => false, 'allowed' => false]);
            exit;
        }
        $part = chatAssertParticipant($cnx, $conversationId, $userId);
        if ($part === null) {
            echo json_encode(['success' => true, 'allowed' => false, 'peers' => []]);
            exit;
        }
        $all = chatGetParticipantIds($cnx, $conversationId);
        $peers = array_values(array_filter($all, static fn (int $id): bool => $id !== $userId));

        // Do not leak typing indicators across blocked users
        $allowedPeers = [];
        foreach ($peers as $pid) {
            $blk = chatGetBlockState($cnx, $userId, $pid);
            if (!$blk['blocked']) {
                $allowedPeers[] = $pid;
            }
        }
        echo json_encode([
            'success' => true,
            'allowed' => !empty($allowedPeers),
            'peers' => $allowedPeers,
        ]);
        exit;
    }

    if ($action === 'touch_presence' || $action === 'user_peers') {
        if ($action === 'touch_presence') {
            $cnx->prepare("UPDATE users SET last_seen = NOW() WHERE id = ?")->execute([$userId]);
        }

        // Return peer user IDs that share a conversation and have not blocked each other
        $pStmt = $cnx->prepare(
            "SELECT DISTINCT other_cp.user_id
             FROM conversation_participants my_cp
             JOIN conversation_participants other_cp
               ON other_cp.conversation_id = my_cp.conversation_id
              AND other_cp.user_id <> my_cp.user_id
             LEFT JOIN user_blocks ub1 ON ub1.blocker_id = ? AND ub1.blocked_id = other_cp.user_id
             LEFT JOIN user_blocks ub2 ON ub2.blocker_id = other_cp.user_id AND ub2.blocked_id = ?
             WHERE my_cp.user_id = ?
               AND ub1.blocked_id IS NULL
               AND ub2.blocker_id IS NULL"
        );
        $pStmt->execute([$userId, $userId, $userId]);
        $peers = array_map('intval', $pStmt->fetchAll(PDO::FETCH_COLUMN));

        echo json_encode([
            'success' => true,
            'peers' => $peers,
            'lastSeen' => date('Y-m-d H:i:s'),
        ]);
        exit;
    }

    http_response_code(400);
    echo json_encode(['success' => false, 'message' => 'Unknown action.']);
    exit;
} catch (PDOException $e) {
    error_log('chat-internal.php failed: ' . $e->getMessage());
    http_response_code(500);
    echo json_encode(['success' => false, 'message' => 'Internal bridge error.']);
    exit;
}
