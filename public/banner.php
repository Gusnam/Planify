<?php
/**
 * Hardened Custom Banner Media Proxy (`GET public/banner.php?u=<userId>`)
 *
 * Serves validated custom profile banner images stored outside `public/` without
 * exposing filesystem paths or permitting executable uploads.
 */

require_once __DIR__ . '/../config/security.php';
require_once __DIR__ . '/../config/banner.php';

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

$rawUid = $_GET['u'] ?? null;
if (!is_string($rawUid) || preg_match('/^[1-9]\d*$/', $rawUid) !== 1) {
    planifySendSecurityHeaders(false);
    http_response_code(400);
    exit;
}
$targetUserId = (int) $rawUid;

try {
    $cnx = getCnx();
    if (!bannerSchemaReady($cnx)) {
        planifySendSecurityHeaders(false);
        http_response_code(404);
        exit;
    }

    $stmt = $cnx->prepare('SELECT banner_path, banned FROM users WHERE id = ? LIMIT 1');
    $stmt->execute([$targetUserId]);
    $row = $stmt->fetch(PDO::FETCH_ASSOC);

    if (!$row || !empty($row['banned']) || empty($row['banner_path'])) {
        planifySendSecurityHeaders(false);
        http_response_code(404);
        exit;
    }

    $filePath = bannerResolveSafePath((string) $row['banner_path']);
    if ($filePath === null) {
        planifySendSecurityHeaders(false);
        http_response_code(404);
        exit;
    }

    $finfo = new finfo(FILEINFO_MIME_TYPE);
    $mime = strtolower(trim((string) $finfo->file($filePath)));
    if (!isset(BANNER_ALLOWED_SERVE_MIMES[$mime]) || !bannerVerifyMagicBytes($filePath, $mime)) {
        planifySendSecurityHeaders(false);
        http_response_code(404);
        exit;
    }

    if (function_exists('header_remove')) {
        @header_remove('X-Powered-By');
    }
    header('Content-Type: ' . $mime);
    header('Content-Length: ' . (string) filesize($filePath));
    header('Content-Disposition: inline');
    header('X-Content-Type-Options: nosniff');
    header('Cross-Origin-Resource-Policy: same-origin');
    header("Content-Security-Policy: default-src 'none'; sandbox");
    header('Cache-Control: private, max-age=3600');

    if ($method === 'GET') {
        readfile($filePath);
    }
    exit;
} catch (PDOException $e) {
    error_log('banner.php proxy failed: ' . $e->getMessage());
    planifySendSecurityHeaders(false);
    http_response_code(500);
    exit;
}
