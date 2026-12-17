<?php
// public/task-comments.php
// The conversation attached to one task.
//   GET  {taskId}        -> the comments on a task you can see (owner or group member)
//   POST {taskId, body, attachment?}  -> add a comment, optionally with a file
//   DELETE {id}          -> remove one of your own comments (and its file)
//
// The attachment arrives base64-encoded with its display name; the bytes
// are written under public/uploads/ with a random name, so the path on
// disk never contains anything the client sent. Only a short whitelist of
// extensions is accepted, which keeps an executable out of the uploads
// directory even if the .htaccess there is ever lost.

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

const COMMENT_BODY_MAX = 2000;
const UPLOAD_MAX_BYTES = 5242880; // 5 MB
const UPLOAD_DIRS = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'pdf', 'txt', 'csv', 'md'];

// Can this account see (and therefore comment on) the task?
function taskVisibleTo(int $cnxTaskId, int $uid) {
    $cnx = getCnx();
    $stmt = $cnx->prepare(
        "SELECT t.id, t.user_id, t.title, t.group_id
         FROM tasks t
         WHERE t.id = ?
           AND (
             t.user_id = ?
             OR (t.group_id IS NOT NULL AND EXISTS (
                 SELECT 1 FROM task_group_members m
                 WHERE m.group_id = t.group_id AND m.user_id = ?
             ))
           )
         LIMIT 1"
    );
    $stmt->execute([$cnxTaskId, $uid, $uid]);
    return $stmt->fetch() ?: null;
}

function commentRow(array $r, int $viewerId): array {
    return [
        'id' => (int) $r['id'],
        'mine' => (int) $r['user_id'] === $viewerId,
        'body' => $r['body'],
        'author' => [
            'id' => (int) $r['user_id'],
            'username' => $r['username'],
            'name' => trim($r['first_name'] . ' ' . $r['last_name']),
        ],
        'attachment' => $r['attachment_path'] !== null
            ? ['url' => $r['attachment_path'], 'name' => $r['attachment_name']]
            : null,
        'at' => $r['Date_created_Comment'],
    ];
}

/* ------------------------------------------------------------------ GET */
if ($method === 'GET') {
    $taskId = (int) ($_GET['taskId'] ?? 0);
    if ($taskId <= 0) {
        fail(400, 'Missing task id.');
    }
    if (!taskVisibleTo($taskId, $userId)) {
        fail(404, 'That task does not exist.');
    }

    try {
        $cnx = getCnx();
        $stmt = $cnx->prepare(
            "SELECT c.id, c.user_id, c.body, c.attachment_path, c.attachment_name,
                    c.Date_created_Comment, u.username, u.first_name, u.last_name
             FROM task_comments c
             JOIN users u ON u.id = c.user_id
             WHERE c.task_id = ?
             ORDER BY c.Date_created_Comment ASC, c.id ASC
             LIMIT 500"
        );
        $stmt->execute([$taskId]);
        $rows = $stmt->fetchAll();

        echo json_encode([
            'success' => true,
            'taskId' => $taskId,
            'comments' => array_map(function ($r) use ($userId) {
                return commentRow($r, $userId);
            }, $rows),
        ]);
        exit;
    } catch (PDOException $e) {
        error_log($e->getMessage());
        fail(500, 'Could not load the comments.');
    }
}

/* ---------------------------------------------------------------- POST */
if ($method === 'POST') {
    $raw = file_get_contents('php://input');
    $payload = json_decode($raw, true);
    if (!is_array($payload)) {
        fail(400, 'Invalid request body.');
    }

    $taskId = (int) ($payload['taskId'] ?? 0);
    $body = trim((string) ($payload['body'] ?? ''));
    $attachment = $payload['attachment'] ?? null;

    if ($taskId <= 0) {
        fail(400, 'Missing task id.');
    }
    if ($body === '' && empty($attachment)) {
        fail(400, 'Write something first.');
    }
    if (mb_strlen($body) > COMMENT_BODY_MAX) {
        fail(400, 'Keep the comment under 2000 characters.');
    }
    if (!taskVisibleTo($taskId, $userId)) {
        fail(404, 'That task does not exist.');
    }

    $savedPath = null;
    $savedName = null;

    if (!empty($attachment)) {
        if (!is_array($attachment) || empty($attachment['data']) || empty($attachment['name'])) {
            fail(400, 'The attachment is incomplete.');
        }
        $original = basename((string) $attachment['name']);
        $ext = strtolower(pathinfo($original, PATHINFO_EXTENSION));
        if (!in_array($ext, UPLOAD_DIRS, true)) {
            fail(400, 'Attach an image, PDF, text or CSV file.');
        }

        $bytes = base64_decode((string) $attachment['data'], true);
        if ($bytes === false) {
            fail(400, 'The attachment could not be decoded.');
        }
        if (strlen($bytes) > UPLOAD_MAX_BYTES) {
            fail(400, 'Keep attachments under 5 MB.');
        }

        $dir = __DIR__ . '/uploads';
        if (!is_dir($dir) && !mkdir($dir, 0755, true) && !is_dir($dir)) {
            fail(500, 'Could not store the attachment.');
        }

        // Random on-disk name: the client's filename is display-only.
        $stored = bin2hex(random_bytes(16)) . '.' . $ext;
        if (file_put_contents($dir . '/' . $stored, $bytes) === false) {
            fail(500, 'Could not store the attachment.');
        }

        $savedPath = 'uploads/' . $stored;
        $savedName = mb_substr($original, 0, 255);
    }

    try {
        $cnx = getCnx();
        $stmt = $cnx->prepare(
            "INSERT INTO task_comments (task_id, user_id, body, attachment_path, attachment_name)
             VALUES (?, ?, ?, ?, ?)"
        );
        $stmt->execute([$taskId, $userId, $body !== '' ? $body : null, $savedPath, $savedName]);
        $id = (int) $cnx->lastInsertId();

        $stmt = $cnx->prepare(
            "SELECT c.id, c.user_id, c.body, c.attachment_path, c.attachment_name,
                    c.Date_created_Comment, u.username, u.first_name, u.last_name
             FROM task_comments c
             JOIN users u ON u.id = c.user_id
             WHERE c.id = ? LIMIT 1"
        );
        $stmt->execute([$id]);
        $row = $stmt->fetch();

        echo json_encode([
            'success' => true,
            'message' => 'Comment posted',
            'comment' => commentRow($row, $userId),
        ]);
        exit;
    } catch (PDOException $e) {
        if ($savedPath !== null) {
            @unlink(__DIR__ . '/' . $savedPath);
        }
        error_log($e->getMessage());
        fail(500, 'Could not save your comment.');
    }
}

/* -------------------------------------------------------------- DELETE */
if ($method === 'DELETE') {
    $raw = file_get_contents('php://input');
    $payload = json_decode($raw, true);
    $id = (int) ($payload['id'] ?? 0);
    if ($id <= 0) {
        fail(400, 'Missing comment id.');
    }

    try {
        $cnx = getCnx();
        // Ownership lives in the same statement as the delete.
        $stmt = $cnx->prepare("SELECT attachment_path FROM task_comments WHERE id = ? AND user_id = ? LIMIT 1");
        $stmt->execute([$id, $userId]);
        $row = $stmt->fetch();
        if (!$row) {
            fail(404, 'That comment does not exist.');
        }

        $stmt = $cnx->prepare("DELETE FROM task_comments WHERE id = ? AND user_id = ? LIMIT 1");
        $stmt->execute([$id, $userId]);

        if ($row['attachment_path'] !== null) {
            @unlink(__DIR__ . '/' . $row['attachment_path']);
        }

        echo json_encode(['success' => true, 'message' => 'Comment deleted']);
        exit;
    } catch (PDOException $e) {
        error_log($e->getMessage());
        fail(500, 'Could not delete that comment.');
    }
}

methodNotAllowed('GET, POST, DELETE');
