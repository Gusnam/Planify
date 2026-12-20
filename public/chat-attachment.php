<?php
/**
 * Hardened Chat Attachment Media Proxy (`GET public/chat-attachment.php?id=<attachmentId>`)
 *
 * Security checks:
 *   - Active, unbanned authenticated PHP session required.
 *   - Caller MUST be a current participant of the attachment's conversation.
 *   - Refuses deleted-for-everyone, deleted-for-me, and cleared-history attachments.
 *   - Resolves file strictly inside storage/uploads/chat/ via realpath containment + regex.
 *   - Re-verifies MIME & magic bytes from disk; serves images inline and documents as attachment
 *     with nosniff, same-origin CORP, and sandbox CSP.
 */

require_once __DIR__ . '/../config/security.php';
require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../config/chat_media.php';
require_once __DIR__ . '/../models/Chat.php';

planifyStartSession();

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
if (!in_array($method, ['GET', 'HEAD'], true)) {
    planifySendSecurityHeaders(false);
    http_response_code(405);
    header('Allow: GET, HEAD');
    exit;
}

if (!isset($_SESSION['user_id'])) {
    planifySendSecurityHeaders(false);
    http_response_code(401);
    exit;
}

$rawId = $_GET['id'] ?? null;
if (!is_string($rawId) || preg_match('/^[1-9]\d*$/', $rawId) !== 1) {
    planifySendSecurityHeaders(false);
    http_response_code(400);
    exit;
}
$attachmentId = (int) $rawId;
$userId = (int) $_SESSION['user_id'];
$forceDownload = isset($_GET['download']) && $_GET['download'] === '1';

try {
    $cnx = getCnx();

    // Verify caller is active & unbanned
    $uStmt = $cnx->prepare('SELECT id, banned FROM users WHERE id = ? LIMIT 1');
    $uStmt->execute([$userId]);
    $actor = $uStmt->fetch(PDO::FETCH_ASSOC);
    if (!$actor) {
        planifySendSecurityHeaders(false);
        http_response_code(401);
        exit;
    }
    if (!empty($actor['banned'])) {
        planifySendSecurityHeaders(false);
        http_response_code(403);
        exit;
    }

    if (!chatSchemaReady($cnx)) {
        planifySendSecurityHeaders(false);
        http_response_code(404);
        exit;
    }

    // Authorize strictly via conversation_participants + deletion/history visibility checks
    $stmt = $cnx->prepare(
        "SELECT ma.id, ma.storage_path, ma.original_filename, ma.mime_type, ma.file_size,
                m.id AS message_id, m.conversation_id, m.deleted_for_everyone_at,
                cp.cleared_before_message_id,
                mud.message_id AS deleted_for_me
         FROM message_attachments ma
         JOIN messages m ON m.id = ma.message_id
         JOIN conversation_participants cp
           ON cp.conversation_id = m.conversation_id AND cp.user_id = ?
         LEFT JOIN message_user_deletions mud
           ON mud.message_id = m.id AND mud.user_id = ?
         WHERE ma.id = ?
         LIMIT 1"
    );
    $stmt->execute([$userId, $userId, $attachmentId]);
    $row = $stmt->fetch(PDO::FETCH_ASSOC);

    if (
        !$row
        || $row['deleted_for_everyone_at'] !== null
        || $row['deleted_for_me'] !== null
        || (int) $row['message_id'] <= (int) $row['cleared_before_message_id']
    ) {
        planifySendSecurityHeaders(false);
        http_response_code(404);
        exit;
    }

    $filePath = chatMediaResolveSafePath((string) $row['storage_path']);
    if ($filePath === null) {
        planifySendSecurityHeaders(false);
        http_response_code(404);
        exit;
    }

    $storedMime = strtolower(trim((string) $row['mime_type']));
    if (!isset(CHAT_MEDIA_ALLOWED[$storedMime]) || !chatMediaVerifyMagicBytes($filePath, $storedMime)) {
        planifySendSecurityHeaders(false);
        http_response_code(404);
        exit;
    }

    $isImage = CHAT_MEDIA_ALLOWED[$storedMime]['kind'] === 'image';
    $disposition = ($forceDownload || !$isImage) ? 'attachment' : 'inline';
    $safeFilename = str_replace(['"', "\r", "\n", '\\', '/'], '_', (string) $row['original_filename']);

    if (function_exists('header_remove')) {
        @header_remove('X-Powered-By');
    }
    header('Content-Type: ' . $storedMime);
    header('Content-Length: ' . (string) filesize($filePath));
    header("Content-Disposition: {$disposition}; filename=\"{$safeFilename}\"");
    header('X-Content-Type-Options: nosniff');
    header('Cross-Origin-Resource-Policy: same-origin');
    header("Content-Security-Policy: default-src 'none'; sandbox");
    header('Cache-Control: private, max-age=3600');

    if ($method === 'GET') {
        readfile($filePath);
    }
    exit;
} catch (PDOException $e) {
    error_log('chat-attachment.php failed: ' . $e->getMessage());
    planifySendSecurityHeaders(false);
    http_response_code(500);
    exit;
}
