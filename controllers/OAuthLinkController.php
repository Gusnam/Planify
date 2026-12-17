<?php
/**
 * Authenticated External Account Linking Controller (Settings -> Security)
 *
 * Enforces:
 *   - Active authenticated session & unbanned user check.
 *   - Strict CSRF verification on all POST mutations.
 *   - Current-password reauthentication for password-based accounts before initiating
 *     an OAuth link or unlink operation (prevents unauthorized linking on unlocked sessions).
 *   - Refuses to unlink the user's sole authentication method.
 */

require_once __DIR__ . '/../config/security.php';
require_once __DIR__ . '/../config/oauth.php';
require_once __DIR__ . '/../models/OAuthClient.php';
require_once __DIR__ . '/../models/OAuthIdentity.php';

planifyStartSession();
planifySendSecurityHeaders(false);
header('Content-Type: application/json; charset=utf-8');

function oauthLinkRespond(int $code, array $payload): void {
    http_response_code($code);
    echo json_encode($payload);
    exit;
}

if (!isset($_SESSION['user_id'])) {
    oauthLinkRespond(401, ['success' => false, 'message' => 'You must log in first.']);
}

$userId = (int) $_SESSION['user_id'];
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

if ($method === 'GET') {
    $schemaReady = oauthSchemaReady();
    $googleCfg = oauthProviderConfig('google');
    $msCfg = oauthProviderConfig('microsoft');

    try {
        $cnx = getCnx();
        planifyAssertActiveAccountJson($cnx, $userId);
        $pwStmt = $cnx->prepare('SELECT password_hash FROM users WHERE id = ? LIMIT 1');
        $pwStmt->execute([$userId]);
        $pwHash = $pwStmt->fetchColumn();
        $hasPassword = is_string($pwHash) && $pwHash !== '';

        $linked = $schemaReady ? getUserLinkedIdentities($userId) : [];
        if ($linked === false) {
            oauthLinkRespond(500, ['success' => false, 'message' => 'Could not load linked accounts.']);
        }

        oauthLinkRespond(200, [
            'success' => true,
            'schemaReady' => $schemaReady,
            'hasPassword' => $hasPassword,
            'linked' => $linked,
            'providers' => [
                'google' => ['label' => 'Google', 'configured' => (bool) ($googleCfg['configured'] ?? false)],
                'microsoft' => ['label' => 'Microsoft', 'configured' => (bool) ($msCfg['configured'] ?? false)],
            ],
        ]);
    } catch (PDOException $e) {
        error_log('OAuthLinkController GET failed: ' . $e->getMessage());
        oauthLinkRespond(500, ['success' => false, 'message' => 'Could not load linked accounts.']);
    }
}

if ($method === 'POST') {
    $raw = file_get_contents('php://input');
    $payload = json_decode($raw, true);
    if (!is_array($payload)) {
        $payload = $_POST;
    }
    planifyRequireCsrfJson(is_array($payload) ? $payload : null);

    if (!oauthSchemaReady()) {
        oauthLinkRespond(503, ['success' => false, 'message' => 'External account linking requires the OAuth database migration to be applied first.']);
    }

    $action = strtolower(trim((string) ($payload['action'] ?? '')));
    $provider = strtolower(trim((string) ($payload['provider'] ?? '')));
    $currentPassword = (string) ($payload['current_password'] ?? '');

    $cfg = oauthProviderConfig($provider);
    if ($cfg === null) {
        oauthLinkRespond(400, ['success' => false, 'message' => 'Unsupported provider.']);
    }

    try {
        $cnx = getCnx();
        planifyAssertActiveAccountJson($cnx, $userId);

        $stmt = $cnx->prepare('SELECT password_hash FROM users WHERE id = ? LIMIT 1');
        $stmt->execute([$userId]);
        $pwHash = $stmt->fetchColumn();
        $hasPassword = is_string($pwHash) && $pwHash !== '';

        // Password-based accounts MUST reauthenticate with their current password before linking or unlinking.
        if ($hasPassword) {
            if ($currentPassword === '' || !password_verify($currentPassword, $pwHash)) {
                oauthLinkRespond(403, ['success' => false, 'message' => 'Please enter your current Planify password to confirm this change.']);
            }
        }
    } catch (PDOException $e) {
        error_log('OAuthLinkController reauth failed: ' . $e->getMessage());
        oauthLinkRespond(500, ['success' => false, 'message' => 'Could not verify your account.']);
    }

    if ($action === 'start_link') {
        if (empty($cfg['configured']) || !oauthValidateRedirectUri((string) $cfg['redirect_uri'], $cfg)) {
            oauthLinkRespond(503, ['success' => false, 'message' => $cfg['label'] . ' authentication is not configured on this server yet.']);
        }

        $state = bin2hex(random_bytes(32));
        $nonce = bin2hex(random_bytes(32));
        $pkce = oauthGeneratePkce();

        $_SESSION['oauth_state'] = [
            'state' => $state,
            'nonce' => $nonce,
            'code_verifier' => $pkce['verifier'],
            'provider' => $provider,
            'intent' => 'link',
            'link_user_id' => $userId,
            'link_verified_at' => time(),
            'created_at' => time(),
            'expires_at' => time() + 600,
        ];

        $url = oauthBuildAuthorizationUrl($cfg, $state, $nonce, $pkce['challenge']);
        oauthLinkRespond(200, [
            'success' => true,
            'redirectUrl' => $url,
        ]);
    }

    if ($action === 'unlink') {
        $res = unlinkExternalIdentity($userId, $provider);
        oauthLinkRespond($res['code'], ['success' => $res['ok'], 'message' => $res['message']]);
    }

    oauthLinkRespond(400, ['success' => false, 'message' => 'Unknown action.']);
}

http_response_code(405);
header('Allow: GET, POST');
echo json_encode(['success' => false, 'message' => 'Method not allowed.']);
