<?php
/**
 * Planify Real-Time Direct Messaging REST API (`public/messages.php`)
 *
 * Preserves backward compatibility with legacy callers and collaboration @mentions
 * while powering the complete real-time messaging experience:
 *
 *   GET                                                -> list active conversations + totalUnread + mentions
 *   GET  ?filter=active|archived|all&q=<search>        -> filtered/searched conversations
 *   GET  ?conversation_id=<id>&before_id=<id>&limit=40 -> cursor-paginated thread
 *   GET  ?with=<userId>[&before_id=<id>&after_id=<id>] -> open/load direct thread with user
 *   GET  ?action=users&q=<search>                      -> search active Planify users to message
 *   GET  ?action=sync[&conversation_id=<id>&after_id=] -> polling fallback when WS is offline
 *   GET  ?people=1                                     -> addressable accounts directory (@mentions / shared lists)
 *   GET  ?mentions=1                                   -> unread @username mentions inbox
 *
 *   POST (JSON or multipart/form-data with CSRF):
 *     action=start          { to, bookingId?, serviceId? }
 *     action=send (default) { conversationId?|to, body?, replyToId?, clientMsgId?, bookingId?, serviceId? } + optional $_FILES['attachment']
 *     action=deliver        { messageIds?: [...], conversationId?: int }
 *     action=read           { conversationId?: int, read?: otherUserId, upToMessageId?: int }
 *     action=edit           { messageId, body }
 *     action=delete         { messageId, scope: 'me'|'everyone' }
 *     action=prefs          { conversationId, archived?, muted?, hide?, clear? }
 *     action=block          { userId, blocked: true|false }
 */

require_once __DIR__ . '/../config/security.php';
require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../models/Role.php';
require_once __DIR__ . '/../models/Chat.php';

planifyStartSession();
planifySendSecurityHeaders(false);
header('Content-Type: application/json; charset=utf-8');

function chatRespond(int $code, array $payload): void {
    http_response_code($code);
    echo json_encode($payload, JSON_UNESCAPED_UNICODE);
    exit;
}

if (!isset($_SESSION['user_id'])) {
    chatRespond(401, ['success' => false, 'message' => 'You need to sign in first.']);
}

$userId = (int) $_SESSION['user_id'];
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

try {
    $cnx = getCnx();
    // Enforce active, unbanned account on EVERY read AND write endpoint
    planifyAssertActiveAccountJson($cnx, $userId);

    // Addressable accounts directory (used by @mentions picker and shared list invites)
    if ($method === 'GET' && ($_GET['people'] ?? '') === '1') {
        $stmt = $cnx->prepare(
            "SELECT id, username, first_name, last_name
             FROM users
             WHERE id <> ? AND banned = 0
             ORDER BY username ASC
             LIMIT 300"
        );
        $stmt->execute([$userId]);
        chatRespond(200, [
            'success' => true,
            'people' => array_map(static function (array $r): array {
                return [
                    'id' => (int) $r['id'],
                    'username' => (string) $r['username'],
                    'name' => trim((string) $r['first_name'] . ' ' . (string) $r['last_name']),
                ];
            }, $stmt->fetchAll(PDO::FETCH_ASSOC)),
        ]);
    }

    // Unread @username mention inbox (from collaboration feature)
    if ($method === 'GET' && ($_GET['mentions'] ?? '') === '1') {
        if (!chatMentionsTableExists($cnx)) {
            chatRespond(200, ['success' => true, 'mentions' => []]);
        }
        $notDeletedSql = chatSchemaReady($cnx) ? 'AND msg.deleted_for_everyone_at IS NULL' : '';
        $stmt = $cnx->prepare(
            "SELECT msg.id, msg.sender_id, msg.body, msg.Date_created_Message,
                    u.username, u.first_name, u.last_name, u.avatar
             FROM message_mentions mm
             JOIN messages msg ON msg.id = mm.message_id
             JOIN users u ON u.id = msg.sender_id
             WHERE mm.mentioned_id = ? AND mm.read_at IS NULL
               AND msg.recipient_id = ?
               {$notDeletedSql}
             ORDER BY msg.Date_created_Message DESC, msg.id DESC
             LIMIT 100"
        );
        $stmt->execute([$userId, $userId]);
        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);

        chatRespond(200, [
            'success' => true,
            'mentions' => array_map(static function (array $r): array {
                return [
                    'messageId' => (int) $r['id'],
                    'from' => [
                        'userId' => (int) $r['sender_id'],
                        'username' => (string) $r['username'],
                        'name' => trim((string) $r['first_name'] . ' ' . (string) $r['last_name']),
                        'avatar' => $r['avatar'],
                    ],
                    'body' => (string) $r['body'],
                    'at' => (string) $r['Date_created_Message'],
                ];
            }, $rows),
        ]);
    }

    if (!chatSchemaReady($cnx)) {
        chatRespond(503, [
            'success' => false,
            'schemaReady' => false,
            'message' => 'Real-time messaging requires the chat database migration (migration_2026_12_19_realtime_chat.sql) to be applied first.',
        ]);
    }

    // =========================================================================
    // GET ENDPOINTS
    // =========================================================================
    if ($method === 'GET') {
        $action = strtolower(trim((string) ($_GET['action'] ?? '')));

        if ($action === 'users') {
            $q = (string) ($_GET['q'] ?? '');
            $users = chatSearchUsers($cnx, $userId, $q);
            chatRespond(200, ['success' => true, 'users' => $users]);
        }

        if ($action === 'sync') {
            $filter = (string) ($_GET['filter'] ?? 'active');
            $conversations = chatListConversations($cnx, $userId, $filter, '');
            $totalUnread = chatTotalUnreadCount($cnx, $userId);
            $mentions = chatUnreadMentionCount($cnx, $userId);
            $activeConvId = isset($_GET['conversation_id']) ? (int) $_GET['conversation_id'] : 0;
            $afterId = isset($_GET['after_id']) ? (int) $_GET['after_id'] : 0;
            $newMessages = [];

            if ($activeConvId > 0) {
                $thread = chatGetMessages($cnx, $userId, $activeConvId, null, $afterId > 0 ? $afterId : null, 50);
                if ($thread['ok']) {
                    $newMessages = $thread['messages'];
                }
            }

            // Acknowledge delivery for any pending incoming messages on sync
            chatAckDelivered($cnx, $userId);

            chatRespond(200, [
                'success' => true,
                'conversations' => $conversations,
                'totalUnread' => $totalUnread,
                'mentions' => $mentions,
                'newMessages' => $newMessages,
                'serverTime' => date('Y-m-d H:i:s'),
            ]);
        }

        // Load a specific conversation by conversation_id OR legacy ?with=<userId>
        $convId = isset($_GET['conversation_id']) ? (int) $_GET['conversation_id'] : 0;
        $withId = isset($_GET['with']) ? (int) $_GET['with'] : 0;

        if ($convId > 0 || $withId > 0) {
            if ($convId <= 0 && $withId > 0) {
                $bookingId = isset($_GET['booking_id']) ? (int) $_GET['booking_id'] : null;
                $serviceId = isset($_GET['service_id']) ? (int) $_GET['service_id'] : null;
                $convRes = chatGetOrCreateDirectConversation($cnx, $userId, $withId, $bookingId, $serviceId);
                if (!$convRes['ok']) {
                    chatRespond($convRes['code'], ['success' => false, 'message' => $convRes['message']]);
                }
                $convId = $convRes['conversationId'];
            }

            $beforeId = isset($_GET['before_id']) && (int) $_GET['before_id'] > 0 ? (int) $_GET['before_id'] : null;
            $afterId = isset($_GET['after_id']) && (int) $_GET['after_id'] > 0 ? (int) $_GET['after_id'] : null;
            $limit = isset($_GET['limit']) ? (int) $_GET['limit'] : 40;

            $thread = chatGetMessages($cnx, $userId, $convId, $beforeId, $afterId, $limit);
            if (!$thread['ok']) {
                chatRespond($thread['code'], ['success' => false, 'message' => $thread['message']]);
            }

            // Legacy ?with=<userId> contract clears unread @mentions in this thread on open
            if ($withId > 0 && !isset($_GET['conversation_id']) && $beforeId === null && $afterId === null) {
                chatClearConversationMentions($cnx, $convId, $userId);
            }

            chatRespond(200, [
                'success' => true,
                'with' => $thread['conversation']['userId'],
                'conversationId' => $convId,
                'conversation' => $thread['conversation'],
                'messages' => $thread['messages'],
                'hasMore' => $thread['hasMore'],
                'oldestId' => $thread['oldestId'],
                'newestId' => $thread['newestId'],
            ]);
        }

        // Default GET: conversation list
        $filter = (string) ($_GET['filter'] ?? 'active');
        $search = (string) ($_GET['q'] ?? '');
        $conversations = chatListConversations($cnx, $userId, $filter, $search);
        $totalUnread = chatTotalUnreadCount($cnx, $userId);
        $mentions = chatUnreadMentionCount($cnx, $userId);

        chatRespond(200, [
            'success' => true,
            'schemaReady' => true,
            'conversations' => $conversations,
            'totalUnread' => $totalUnread,
            'mentions' => $mentions,
            'serverTime' => date('Y-m-d H:i:s'),
        ]);
    }

    // =========================================================================
    // POST ENDPOINTS (JSON or multipart/form-data, strictly CSRF-protected)
    // =========================================================================
    if ($method === 'POST') {
        $contentType = (string) ($_SERVER['CONTENT_TYPE'] ?? '');
        $isMultipart = stripos($contentType, 'multipart/form-data') !== false;

        if ($isMultipart) {
            $payload = $_POST;
            planifyRequireCsrfJson($payload);
        } else {
            $raw = file_get_contents('php://input');
            $decoded = json_decode((string) $raw, true);
            $payload = is_array($decoded) ? $decoded : $_POST;
            planifyRequireCsrfJson(is_array($payload) ? $payload : null);
        }

        if (!is_array($payload)) {
            chatRespond(400, ['success' => false, 'message' => 'Invalid request body.']);
        }

        // Backward-compatible legacy mark-read payload: { read: otherUserId }
        if (isset($payload['read']) && !isset($payload['action'])) {
            $otherId = (int) $payload['read'];
            $convRes = chatGetOrCreateDirectConversation($cnx, $userId, $otherId);
            if (!$convRes['ok']) {
                chatRespond($convRes['code'], ['success' => false, 'message' => $convRes['message']]);
            }
            $r = chatMarkConversationRead($cnx, $userId, $convRes['conversationId']);
            chatRespond($r['code'], array_merge(['success' => $r['ok']], $r));
        }

        $action = strtolower(trim((string) ($payload['action'] ?? 'send')));

        switch ($action) {
            case 'start': {
                $to = (int) ($payload['to'] ?? 0);
                $bookingId = isset($payload['bookingId']) ? (int) $payload['bookingId'] : null;
                $serviceId = isset($payload['serviceId']) ? (int) $payload['serviceId'] : null;
                $res = chatGetOrCreateDirectConversation($cnx, $userId, $to, $bookingId, $serviceId);
                if (!$res['ok']) {
                    chatRespond($res['code'], ['success' => false, 'message' => $res['message']]);
                }
                chatRespond(200, [
                    'success' => true,
                    'conversationId' => $res['conversationId'],
                    'partner' => $res['partner'],
                ]);
            }

            case 'send': {
                $file = ($isMultipart && isset($_FILES['attachment']) && is_array($_FILES['attachment']))
                    ? $_FILES['attachment']
                    : null;
                $res = chatSendMessage($cnx, $userId, $payload, $file);
                if (!$res['ok']) {
                    if (!empty($res['retryAfter'])) {
                        header('Retry-After: ' . (int) $res['retryAfter']);
                    }
                    chatRespond($res['code'], ['success' => false, 'message' => $res['message']]);
                }
                $extra = [];
                if (isset($res['message']['id'])) {
                    $extra['id'] = (int) $res['message']['id'];
                }
                if (isset($res['message']['at'])) {
                    $extra['at'] = (string) $res['message']['at'];
                }
                chatRespond(200, array_merge(['success' => true], $extra, $res));
            }

            case 'deliver': {
                $ids = isset($payload['messageIds']) && is_array($payload['messageIds']) ? $payload['messageIds'] : [];
                $cid = isset($payload['conversationId']) && (int) $payload['conversationId'] > 0 ? (int) $payload['conversationId'] : null;
                $res = chatAckDelivered($cnx, $userId, $ids, $cid);
                chatRespond($res['code'], array_merge(['success' => $res['ok']], $res));
            }

            case 'read': {
                $cid = (int) ($payload['conversationId'] ?? 0);
                if ($cid <= 0 && isset($payload['userId'])) {
                    $convRes = chatGetOrCreateDirectConversation($cnx, $userId, (int) $payload['userId']);
                    if (!$convRes['ok']) {
                        chatRespond($convRes['code'], ['success' => false, 'message' => $convRes['message']]);
                    }
                    $cid = $convRes['conversationId'];
                }
                $upTo = isset($payload['upToMessageId']) && (int) $payload['upToMessageId'] > 0
                    ? (int) $payload['upToMessageId']
                    : null;
                $res = chatMarkConversationRead($cnx, $userId, $cid, $upTo);
                chatRespond($res['code'], array_merge(['success' => $res['ok']], $res));
            }

            case 'edit': {
                $mid = (int) ($payload['messageId'] ?? 0);
                $body = (string) ($payload['body'] ?? '');
                $res = chatEditMessage($cnx, $userId, $mid, $body);
                chatRespond($res['code'], array_merge(['success' => $res['ok']], $res));
            }

            case 'delete': {
                $mid = (int) ($payload['messageId'] ?? 0);
                $scope = (string) ($payload['scope'] ?? 'me');
                $res = chatDeleteMessage($cnx, $userId, $mid, $scope);
                chatRespond($res['code'], array_merge(['success' => $res['ok']], $res));
            }

            case 'prefs': {
                $cid = (int) ($payload['conversationId'] ?? 0);
                $res = chatUpdateConversationPrefs($cnx, $userId, $cid, $payload);
                chatRespond($res['code'], array_merge(['success' => $res['ok']], $res));
            }

            case 'block': {
                $targetId = (int) ($payload['userId'] ?? 0);
                $blocked = !empty($payload['blocked']);
                $res = chatSetUserBlock($cnx, $userId, $targetId, $blocked);
                chatRespond($res['code'], array_merge(['success' => $res['ok']], $res));
            }

            default:
                chatRespond(400, ['success' => false, 'message' => 'Unknown chat action.']);
        }
    }

    header('Allow: GET, POST');
    chatRespond(405, ['success' => false, 'message' => 'Method not allowed.']);
} catch (PDOException $e) {
    error_log('public/messages.php error: ' . $e->getMessage());
    chatRespond(500, ['success' => false, 'message' => 'Messaging service encountered an error.']);
}
