<?php
/**
 * Dedicated query-free OAuth 2.0 / OIDC callback endpoint for Microsoft Entra ID.
 * Microsoft Entra ID rejects query parameters in redirect URIs when personal Microsoft
 * accounts (`common` or `consumers`) are enabled, and pinning `provider=microsoft`
 * server-side also prevents OAuth mix-up attacks (RFC 9207).
 */

require_once __DIR__ . '/oauth-callback.php';

planifySendSecurityHeaders(true);
if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'GET') {
    http_response_code(405);
    header('Allow: GET');
    exit('Method not allowed.');
}

$query = $_GET;
$query['provider'] = 'microsoft';
$outcome = handleOAuthCallback($query);
if (is_array($outcome['flash'])) {
    oauthSetFlash($outcome['flash'][0], $outcome['flash'][1], $outcome['flash'][2] ?? null);
}
header('Location: ' . $outcome['redirect']);
exit;
