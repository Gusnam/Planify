<?php
/**
 * Planify Custom Profile Banner Upload & Removal Controller
 *
 * Endpoints:
 *   GET                                        -> report server banner upload capabilities & limits
 *   POST   (multipart/form-data `banner` file) -> validate, sanitize & store custom static/animated banner
 *   POST   (action=remove) / DELETE            -> clear current user's custom banner & delete file
 *
 * Enforces authentication, active/unbanned account check, CSRF protection, and strict self-only ownership.
 */

require_once __DIR__ . '/../config/security.php';
require_once __DIR__ . '/../config/banner.php';

planifyStartSession();
planifySendSecurityHeaders(false);
header('Content-Type: application/json; charset=utf-8');

function bannerRespond(int $code, array $payload): void {
    http_response_code($code);
    echo json_encode($payload);
    exit;
}

if (!isset($_SESSION['user_id'])) {
    bannerRespond(401, ['success' => false, 'message' => 'You must be logged in.']);
}

$userId = (int) $_SESSION['user_id'];
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

if ($method === 'GET') {
    try {
        $cnx = getCnx();
        planifyAssertActiveAccountJson($cnx, $userId);
        $caps = bannerCapabilities($cnx);
        bannerRespond(200, array_merge(['success' => true], $caps));
    } catch (PDOException $e) {
        error_log('BannerController GET capabilities failed: ' . $e->getMessage());
        bannerRespond(500, ['success' => false, 'message' => 'Could not load banner capabilities.']);
    }
}

if (!in_array($method, ['POST', 'DELETE'], true)) {
    header('Allow: GET, POST, DELETE');
    bannerRespond(405, ['success' => false, 'message' => 'Method not allowed.']);
}

$jsonPayload = null;
$contentType = (string) ($_SERVER['CONTENT_TYPE'] ?? '');
if ($method === 'DELETE' || stripos($contentType, 'application/json') !== false) {
    $raw = file_get_contents('php://input');
    $decoded = json_decode((string) $raw, true);
    if (is_array($decoded)) {
        $jsonPayload = $decoded;
    }
}

planifyRequireCsrfJson($jsonPayload);

try {
    $cnx = getCnx();
    planifyAssertActiveAccountJson($cnx, $userId);

    if (!bannerSchemaReady($cnx)) {
        bannerRespond(503, [
            'success' => false,
            'message' => 'Custom banners require the banner database migration (migration_2026_12_18_custom_banners.sql) to be applied first.',
        ]);
    }

    $curStmt = $cnx->prepare('SELECT banner_path, banner_style FROM users WHERE id = ? LIMIT 1');
    $curStmt->execute([$userId]);
    $current = $curStmt->fetch(PDO::FETCH_ASSOC);
    if (!$current) {
        bannerRespond(404, ['success' => false, 'message' => 'User profile not found.']);
    }
    $oldBanner = $current['banner_path'] ?? null;

    $action = strtolower(trim((string) ($_POST['action'] ?? ($jsonPayload['action'] ?? ''))));
    if ($method === 'DELETE' || $action === 'remove') {
        $upd = $cnx->prepare('UPDATE users SET banner_path = NULL WHERE id = ?');
        $upd->execute([$userId]);
        bannerSafeDelete($oldBanner);

        bannerRespond(200, [
            'success' => true,
            'message' => 'Custom banner removed.',
            'banner_path' => null,
            'bannerUrl' => null,
            'banner_style' => $current['banner_style'] ?? 'aurora',
        ]);
    }

    // Upload new static banner image
    if (!isset($_FILES['banner']) || !is_array($_FILES['banner'])) {
        bannerRespond(400, ['success' => false, 'message' => 'Please select a banner image to upload.']);
    }

    $stored = bannerValidateAndStore($_FILES['banner']);
    if (!$stored['ok']) {
        bannerRespond($stored['code'], ['success' => false, 'message' => $stored['message']]);
    }

    $newFilename = $stored['filename'];
    try {
        $upd = $cnx->prepare('UPDATE users SET banner_path = ? WHERE id = ?');
        $upd->execute([$newFilename, $userId]);
    } catch (PDOException $dbErr) {
        // Never leave orphan files behind if DB update fails
        bannerSafeDelete($newFilename);
        throw $dbErr;
    }

    // Delete replaced custom banner file cleanly
    if (is_string($oldBanner) && $oldBanner !== '' && $oldBanner !== $newFilename) {
        bannerSafeDelete($oldBanner);
    }

    bannerRespond(200, [
        'success' => true,
        'message' => !empty($stored['animated']) ? 'Animated banner saved.' : 'Custom banner saved.',
        'banner_path' => $newFilename,
        'bannerUrl' => 'banner.php?u=' . $userId . '&v=' . rawurlencode($newFilename),
        'width' => $stored['width'],
        'height' => $stored['height'],
        'frames' => (int) ($stored['frames'] ?? 1),
        'animated' => !empty($stored['animated']),
    ]);
} catch (PDOException $e) {
    error_log('BannerController failed: ' . $e->getMessage());
    bannerRespond(500, ['success' => false, 'message' => 'Could not update your banner right now.']);
}
