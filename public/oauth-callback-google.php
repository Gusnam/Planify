<?php
/**
 * Dedicated query-free OAuth 2.0 / OIDC callback endpoint for Google.
 * Pins `provider=google` server-side to prevent provider mix-up attacks (RFC 9207).
 */

require_once __DIR__ . '/oauth-callback.php';

planifySendSecurityHeaders(true);
if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'GET') {
    http_response_code(405);
    header('Allow: GET');
    exit('Method not allowed.');
}

$query = $_GET;
$query['provider'] = 'google';
$outcome = handleOAuthCallback($query);
if (is_array($outcome['flash'])) {
    oauthSetFlash($outcome['flash'][0], $outcome['flash'][1], $outcome['flash'][2] ?? null);
}
header('Location: ' . $outcome['redirect']);
exit;
