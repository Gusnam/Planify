<?php
// public/messages.php
// Direct chat between two users.
//   GET                     -> list of conversation partners + unread counts
//                              (+ `mentions`: unread @username hits for me)
//   GET  ?with=<userId>     -> one thread, marked read (clears my mentions)
//   GET  ?mentions=1        -> the messages that @mentioned me, newest first
//   GET  ?people=1          -> directory of addressable accounts (handles)
//   POST {to, body}         -> send a message (records resolved @mentions)
//   POST {read: userId}     -> mark the thread from that user as read

require_once __DIR__ . '/../config/security.php';
planifyStartSession();
planifySendSecurityHeaders(false);

header('Content-Type: application/json; charset=utf-8');

require_once __DIR__ . '/../config/database.php';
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
$method = $_SERVER['REQUEST_METHOD'];

/* ------------------------------------------------- GET: people directory */
// Who can be addressed: @mentions in chat and invites to a shared list
// both need to resolve a handle to an account before anything is written.
if ($method === 'GET' && ($_GET['people'] ?? '') === '1') {
    try {
        $cnx = getCnx();
        $stmt = $cnx->prepare(
            "SELECT id, username, first_name, last_name
             FROM users
             WHERE id <> ? AND banned = 0
             ORDER BY username ASC
             LIMIT 300"
        );
        $stmt->execute([$userId]);
        echo json_encode([
            'success' => true,
            'people' => array_map(function ($r) {
                return [
                    'id' => (int) $r['id'],
                    'username' => $r['username'],
                    'name' => trim($r['first_name'] . ' ' . $r['last_name']),
                ];
            }, $stmt->fetchAll()),
        ]);
        exit;
    } catch (PDOException $e) {
        error_log($e->getMessage());
        fail(500, 'Could not load people.');
    }
}

/* --------------------------------------------------- GET: mention inbox */
if ($method === 'GET' && ($_GET['mentions'] ?? '') === '1') {
    try {
        $cnx = getCnx();
        $stmt = $cnx->prepare(
            "SELECT msg.id, msg.sender_id, msg.body, msg.Date_created_Message,
                    u.username, u.first_name, u.last_name, u.avatar
             FROM message_mentions mm
             JOIN messages msg ON msg.id = mm.message_id
             JOIN users u ON u.id = msg.sender_id
             WHERE mm.mentioned_id = ? AND mm.read_at IS NULL
               AND msg.recipient_id = ?
             ORDER BY msg.Date_created_Message DESC, msg.id DESC
             LIMIT 100"
        );
        $stmt->execute([$userId, $userId]);
        $rows = $stmt->fetchAll();

        echo json_encode([
            'success' => true,
            'mentions' => array_map(function ($r) {
                return [
                    'messageId' => (int) $r['id'],
                    'from' => [
                        'userId' => (int) $r['sender_id'],
                        'username' => $r['username'],
                        'name' => trim($r['first_name'] . ' ' . $r['last_name']),
                        'avatar' => $r['avatar'],
                    ],
                    'body' => $r['body'],
                    'at' => $r['Date_created_Message'],
                ];
            }, $rows),
        ]);
        exit;
    } catch (PDOException $e) {
        error_log($e->getMessage());
        fail(500, 'Could not load your mentions.');
    }
}

/* ------------------------------------------------------- GET: partners */
if ($method === 'GET' && !isset($_GET['with'])) {
    try {
        $cnx = getCnx();

        // Anyone the user has written to, plus anyone who wrote to them.
        // Latest message per conversation is selected deterministically by
        // (Date_created_Message DESC, id DESC) without non-aggregated GROUP BY columns.
        $stmt = $cnx->prepare(
            "SELECT u.id, u.username, u.first_name, u.last_name, u.avatar, u.verified, u.role,
                    last_msg.body AS last_body, last_msg.Date_created_Message AS last_at,
                    last_msg.sender_id AS last_sender,
                    COALESCE(unread_counts.unread, 0) AS unread
             FROM (
                SELECT id, sender_id, recipient_id, body, Date_created_Message,
                       CASE WHEN sender_id = ? THEN recipient_id ELSE sender_id END AS other_id,
                       ROW_NUMBER() OVER (
                           PARTITION BY CASE WHEN sender_id = ? THEN recipient_id ELSE sender_id END
                           ORDER BY Date_created_Message DESC, id DESC
                       ) AS rn
                FROM messages
                WHERE sender_id = ? OR recipient_id = ?
             ) last_msg
             JOIN users u ON u.id = last_msg.other_id
             LEFT JOIN (
                SELECT sender_id, COUNT(*) AS unread
                FROM messages
                WHERE recipient_id = ? AND read_at IS NULL
                GROUP BY sender_id
             ) unread_counts ON unread_counts.sender_id = u.id
             WHERE last_msg.rn = 1 AND u.id <> ?
             ORDER BY last_msg.Date_created_Message DESC, last_msg.id DESC"
        );
        $stmt->execute([$userId, $userId, $userId, $userId, $userId, $userId]);
        $rows = $stmt->fetchAll();

        // Unread @mentions across every thread — one number for the badge.
        $m = $cnx->prepare(
            "SELECT COUNT(*) FROM message_mentions mm
             JOIN messages msg ON msg.id = mm.message_id
             WHERE mm.mentioned_id = ? AND mm.read_at IS NULL
               AND msg.recipient_id = ?"
        );
        $m->execute([$userId, $userId]);
        $mentionCount = (int) $m->fetchColumn();

        echo json_encode([
            'success' => true,
            'mentions' => $mentionCount,
            'conversations' => array_map(function ($r) use ($userId) {
                return [
                    'userId' => (int) $r['id'],
                    'username' => $r['username'],
                    'name' => trim($r['first_name'] . ' ' . $r['last_name']),
                    'avatar' => $r['avatar'],
                    'verified' => (bool) $r['verified'],
                    'role' => $r['role'],
                    'lastMessage' => $r['last_body'],
                    'lastAt' => $r['last_at'],
                    'lastFromMe' => (int) $r['last_sender'] === $userId,
                    'unread' => (int) $r['unread'],
                ];
            }, $rows),
        ]);
        exit;
    } catch (PDOException $e) {
        error_log($e->getMessage());
        fail(500, 'Could not load your conversations.');
    }
}

/* ----------------------------------------------------- GET: one thread */
if ($method === 'GET' && isset($_GET['with'])) {
    $otherId = (int) $_GET['with'];
    if ($otherId <= 0 || $otherId === $userId) {
        fail(400, 'Invalid conversation partner.');
    }

    try {
        $cnx = getCnx();

        $stmt = $cnx->prepare(
            "SELECT id, sender_id, body, Date_created_Message
             FROM messages
             WHERE (sender_id = ? AND recipient_id = ?) OR (sender_id = ? AND recipient_id = ?)
             ORDER BY id ASC
             LIMIT 500"
        );
        $stmt->execute([$userId, $otherId, $otherId, $userId]);
        $rows = $stmt->fetchAll();

        // Reading the thread clears the unread badge.
        $stmt = $cnx->prepare(
            "UPDATE messages SET read_at = NOW()
             WHERE sender_id = ? AND recipient_id = ? AND read_at IS NULL"
        );
        $stmt->execute([$otherId, $userId]);

        // ...and any @mention inside those messages stops counting.
        $stmt = $cnx->prepare(
            "UPDATE message_mentions mm
             JOIN messages msg ON msg.id = mm.message_id
             SET mm.read_at = NOW()
             WHERE mm.mentioned_id = ? AND mm.read_at IS NULL
               AND msg.sender_id = ? AND msg.recipient_id = ?"
        );
        $stmt->execute([$userId, $otherId, $userId]);

        echo json_encode([
            'success' => true,
            'with' => $otherId,
            'messages' => array_map(function ($r) use ($userId) {
                return [
                    'id' => (int) $r['id'],
                    'mine' => (int) $r['sender_id'] === $userId,
                    'body' => $r['body'],
                    'at' => $r['Date_created_Message'],
                ];
            }, $rows),
        ]);
        exit;
    } catch (PDOException $e) {
        error_log($e->getMessage());
        fail(500, 'Could not load that conversation.');
    }
}

/* ---------------------------------------------------------------- POST */
if ($method === 'POST') {
    $raw = file_get_contents('php://input');
    $payload = json_decode($raw, true);
    planifyRequireCsrfJson(is_array($payload) ? $payload : null);
    if (!is_array($payload)) {
        fail(400, 'Invalid request body.');
    }

    try {
        $cnx = getCnx();
        planifyAssertActiveAccountJson($cnx, $userId);

        // Mark-as-read action
        if (isset($payload['read'])) {
            $otherId = (int) $payload['read'];
            $stmt = $cnx->prepare(
                "UPDATE messages SET read_at = NOW()
                 WHERE sender_id = ? AND recipient_id = ? AND read_at IS NULL"
            );
            $stmt->execute([$otherId, $userId]);
            $stmt = $cnx->prepare(
                "UPDATE message_mentions mm
                 JOIN messages msg ON msg.id = mm.message_id
                 SET mm.read_at = NOW()
                 WHERE mm.mentioned_id = ? AND mm.read_at IS NULL
                   AND msg.sender_id = ? AND msg.recipient_id = ?"
            );
            $stmt->execute([$userId, $otherId, $userId]);
            echo json_encode(['success' => true]);
            exit;
        }

        $to = (int) ($payload['to'] ?? 0);
        $body = trim((string) ($payload['body'] ?? ''));

        if ($to <= 0 || $to === $userId) {
            fail(400, 'Pick someone to message.');
        }
        if ($body === '' || mb_strlen($body) > 2000) {
            fail(400, 'Write a message (1-2000 characters).');
        }

        $stmt = $cnx->prepare("SELECT id, banned FROM users WHERE id = ? LIMIT 1");
        $stmt->execute([$to]);
        $target = $stmt->fetch();
        if (!$target) {
            fail(404, 'That person does not exist.');
        }
        if (!empty($target['banned'])) {
            fail(403, 'That account is suspended.');
        }

        $stmt = $cnx->prepare(
            "INSERT INTO messages (sender_id, recipient_id, body) VALUES (?, ?, ?)"
        );
        $stmt->execute([$userId, $to, $body]);
        $messageId = (int) $cnx->lastInsertId();

        // Every @username in the body that resolves to a real account (and
        // is not the sender) becomes a mention row — unknown handles are
        // plain text and cost nothing.
        preg_match_all('/@([A-Za-z0-9_]{5,20})/', $body, $hits);
        $handles = array_values(array_unique($hits[1]));
        if ($handles) {
            $placeholders = implode(',', array_fill(0, count($handles), '?'));
            $find = $cnx->prepare("SELECT id FROM users WHERE username IN ($placeholders) AND id <> ?");
            $find->execute(array_merge($handles, [$userId]));
            foreach ($find->fetchAll() as $u) {
                $ins = $cnx->prepare(
                    "INSERT IGNORE INTO message_mentions (message_id, mentioned_id, sender_id)
                     VALUES (?, ?, ?)"
                );
                $ins->execute([$messageId, (int) $u['id'], $userId]);
            }
        }

        echo json_encode([
            'success' => true,
            'id' => $messageId,
            'at' => date('Y-m-d H:i:s'),
        ]);
        exit;
    } catch (PDOException $e) {
        error_log($e->getMessage());
        fail(500, 'Could not send your message.');
    }
}

methodNotAllowed('GET, POST');
