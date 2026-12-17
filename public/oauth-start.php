<?php
/**
 * Start OAuth 2.0 + PKCE (S256) + OpenID Connect authentication for Google or Microsoft.
 *
 * Supported GET parameters:
 *   - provider: 'google' | 'microsoft'
 *   - intent:   'login' | 'register'
 *
 * Account linking (`intent=link`) is initiated exclusively via POST + CSRF + reauthentication
 * in controllers/OAuthLinkController.php, never via an unauthenticated GET redirect here.
 */

require_once __DIR__ . '/../config/security.php';
require_once __DIR__ . '/../config/oauth.php';
require_once __DIR__ . '/../models/OAuthClient.php';
require_once __DIR__ . '/../models/OAuthIdentity.php';

planifyStartSession();
planifySendSecurityHeaders(true);

if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'GET') {
    http_response_code(405);
    header('Allow: GET');
    exit('Method not allowed.');
}

$provider = strtolower(trim((string) ($_GET['provider'] ?? '')));
$intent = strtolower(trim((string) ($_GET['intent'] ?? 'login')));

if (!in_array($intent, ['login', 'register'], true)) {
    $intent = 'login';
}

$backPage = $intent === 'register' ? 'register.php' : 'login.php';
$cfg = oauthProviderConfig($provider);

if ($cfg === null) {
    oauthSetFlash('error', 'Unsupported sign-in provider.');
    header('Location: ' . $backPage);
    exit;
}

if (!oauthSchemaReady()) {
    oauthSetFlash('info', $cfg['label'] . ' authentication is pending database migration approval. Please use email and password for now.');
    header('Location: ' . $backPage);
    exit;
}

if (empty($cfg['configured']) || !oauthValidateRedirectUri((string) $cfg['redirect_uri'], $cfg)) {
    oauthSetFlash('info', $cfg['label'] . ' authentication is not configured on this server yet. Please use email and password or contact the administrator.');
    header('Location: ' . $backPage);
    exit;
}

$state = bin2hex(random_bytes(32));
$nonce = bin2hex(random_bytes(32));
$pkce = oauthGeneratePkce();

$_SESSION['oauth_state'] = [
    'state' => $state,
    'nonce' => $nonce,
    'code_verifier' => $pkce['verifier'],
    'provider' => $provider,
    'intent' => $intent,
    'created_at' => time(),
    'expires_at' => time() + 600,
];

$authUrl = oauthBuildAuthorizationUrl($cfg, $state, $nonce, $pkce['challenge']);
header('Location: ' . $authUrl);
exit;
