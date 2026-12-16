<?php
// public/prefs.php
// The Notifications panel's storage + the ICS subscription token.
//   GET  -> { prefs: {...}, ics: { url|null } }
//   POST -> { action: save, ...prefs }          persist the five toggles
//        -> { action: ics, op: create|revoke }  mint / drop the feed secret

session_set_cookie_params([
    'lifetime' => 0,
    'path' => '/',
    'httponly' => true,
    'samesite' => 'Lax',
    'secure' => !empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off'
]);
session_start();

header('Content-Type: application/json; charset=utf-8');

require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../models/Reminder.php';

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

const PREF_KEYS = ['booking', 'reminders', 'deadlines', 'weekly', 'news'];

try {
    $cnx = getCnx();
} catch (PDOException $e) {
    fail(500, 'Storage is unavailable right now.');
}

$icsUrl = function ($token) {
    $base = rtrim((isset($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off')
        ? 'https://' : 'http://', '') . ($_SERVER['HTTP_HOST'] ?? '127.0.0.1:8000');
    return $base . '/public/feed.php?t=' . urlencode($token);
};

if ($method === 'GET') {
    $prefs = planifyEmailPrefs($cnx, $userId);
    $stmt = $cnx->prepare("SELECT ics_token FROM users WHERE id = ?");
    $stmt->execute([$userId]);
    $token = $stmt->fetchColumn();

    echo json_encode([
        'success' => true,
        'prefs' => $prefs,
        'ics' => $token ? ['url' => $icsUrl($token)] : ['url' => null]
    ]);
    exit;
}

if ($method !== 'POST') {
    fail(405, 'Method not allowed.');
}

$raw = file_get_contents('php://input');
$input = json_decode($raw, true);
if (!is_array($input)) {
    $input = $_POST;
}
$action = $input['action'] ?? 'save';

if ($action === 'save') {
    $current = planifyEmailPrefs($cnx, $userId);
    foreach (PREF_KEYS as $key) {
        if (array_key_exists($key, $input)) {
            $current[$key] = (bool) $input[$key];
        }
    }
    planifySaveEmailPrefs($cnx, $userId, $current);
    echo json_encode(['success' => true, 'prefs' => $current]);
    exit;
}

if ($action === 'ics') {
    $op = $input['op'] ?? 'create';
    if ($op === 'revoke') {
        $stmt = $cnx->prepare("UPDATE users SET ics_token = NULL WHERE id = ?");
        $stmt->execute([$userId]);
        echo json_encode(['success' => true, 'ics' => ['url' => null]]);
        exit;
    }
    // create (or re-mint): a fresh 40-hex-char secret each time
    $token = bin2hex(random_bytes(20));
    $stmt = $cnx->prepare("UPDATE users SET ics_token = ? WHERE id = ?");
    $stmt->execute([$token, $userId]);
    echo json_encode(['success' => true, 'ics' => ['url' => $icsUrl($token)]]);
    exit;
}

fail(400, 'Unknown action.');
