<?php
/**
 * Planify Short-Lived WebSocket Authentication Ticket Endpoint (`GET public/chat-token.php`)
 *
 * Authenticates strictly via the existing PHP session (`$_SESSION['user_id']`), verifies the
 * account is active & unbanned, and returns a 120-second HS256-signed JWT for connecting to
 * the Node.js Socket.IO real-time service. Never accepts a user ID from client parameters.
 */

require_once __DIR__ . '/../config/security.php';
require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../config/chat.php';
require_once __DIR__ . '/../models/Chat.php';

planifyStartSession();
planifySendSecurityHeaders(false);
header('Content-Type: application/json; charset=utf-8');

if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'GET') {
    http_response_code(405);
    header('Allow: GET');
    echo json_encode(['success' => false, 'message' => 'Method not allowed.']);
    exit;
}

if (!isset($_SESSION['user_id'])) {
    http_response_code(401);
    echo json_encode(['success' => false, 'message' => 'You need to sign in first.']);
    exit;
}

$userId = (int) $_SESSION['user_id'];

try {
    $cnx = getCnx();
    planifyAssertActiveAccountJson($cnx, $userId);

    $stmt = $cnx->prepare("SELECT id, username, first_name, last_name, role FROM users WHERE id = ? LIMIT 1");
    $stmt->execute([$userId]);
    $user = $stmt->fetch(PDO::FETCH_ASSOC);
    if (!$user) {
        http_response_code(401);
        echo json_encode(['success' => false, 'message' => 'Account not found.']);
        exit;
    }

    $wsUrl = chatWsPublicUrl();
    $token = ($wsUrl !== '') ? chatMintWsToken($user) : null;

    echo json_encode([
        'success' => true,
        'enabled' => ($token !== null && $wsUrl !== ''),
        'wsUrl' => $wsUrl,
        'token' => $token,
        'expiresIn' => CHAT_JWT_TTL_SECONDS,
        'userId' => (int) $user['id'],
        'schemaReady' => chatSchemaReady($cnx),
    ]);
    exit;
} catch (PDOException $e) {
    error_log('chat-token.php failed: ' . $e->getMessage());
    http_response_code(500);
    echo json_encode(['success' => false, 'message' => 'Could not issue chat session token.']);
    exit;
}
