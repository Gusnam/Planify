<?php
/**
 * Planify OAuth 2.0 / OpenID Connect Configuration (Google & Microsoft)
 *
 * Credentials are read strictly from environment variables (or local untracked .env).
 * Never hardcode client IDs or client secrets in source files.
 */

require_once __DIR__ . '/database.php';
require_once __DIR__ . '/security.php';

const PLANIFY_LEGAL_VERSION = '2026-12-18';
const OAUTH_ALLOWED_PROVIDERS = ['google', 'microsoft'];

/**
 * Determine the base application URL (without trailing slash) for building strict callback URIs.
 */
function oauthAppBaseUrl(): string {
    planifyLoadEnv();
    $configured = trim((string) planifyEnv('APP_URL', ''));
    if ($configured !== '') {
        $configured = rtrim($configured, '/');
        if (str_ends_with($configured, '/public')) {
            $configured = substr($configured, 0, -7);
        }
        return $configured;
    }

    $scheme = planifyIsHttps() ? 'https' : 'http';
    $host = (string) ($_SERVER['HTTP_HOST'] ?? 'localhost');
    // Derive repository base path from SCRIPT_NAME (e.g., /School%20Projects/Planify-integration/public/oauth-start.php)
    $scriptName = str_replace('\\', '/', (string) ($_SERVER['SCRIPT_NAME'] ?? ''));
    $basePath = preg_replace('#/(public|controllers)/[^/]+$#', '', $scriptName);
    if (!is_string($basePath)) {
        $basePath = '';
    }
    return rtrim($scheme . '://' . $host . $basePath, '/');
}

/**
 * Return provider OIDC endpoints and environment-backed credentials.
 */
function oauthProviderConfig(string $provider): ?array {
    planifyLoadEnv();
    $provider = strtolower(trim($provider));
    if (!in_array($provider, OAUTH_ALLOWED_PROVIDERS, true)) {
        return null;
    }

    $baseUrl = oauthAppBaseUrl();

    if ($provider === 'google') {
        $clientId = trim((string) planifyEnv('GOOGLE_OAUTH_CLIENT_ID', ''));
        $clientSecret = trim((string) planifyEnv('GOOGLE_OAUTH_CLIENT_SECRET', ''));
        $redirectUri = trim((string) planifyEnv('GOOGLE_OAUTH_REDIRECT_URI', ''));
        if ($redirectUri === '') {
            $redirectUri = $baseUrl . '/public/oauth-callback-google.php';
        }

        return [
            'provider' => 'google',
            'label' => 'Google',
            'client_id' => $clientId,
            'client_secret' => $clientSecret,
            'redirect_uri' => $redirectUri,
            'authorize_url' => 'https://accounts.google.com/o/oauth2/v2/auth',
            'token_url' => 'https://oauth2.googleapis.com/token',
            'jwks_url' => 'https://www.googleapis.com/oauth2/v3/certs',
            'scopes' => 'openid email profile',
            'issuers' => ['https://accounts.google.com', 'accounts.google.com'],
            'configured' => ($clientId !== '' && $clientSecret !== ''
                && stripos($clientId, 'replace_with_') !== 0
                && stripos($clientSecret, 'replace_with_') !== 0),
        ];
    }

    // Microsoft Entra ID / Outlook (OIDC v2.0)
    $clientId = trim((string) planifyEnv('MICROSOFT_OAUTH_CLIENT_ID', ''));
    $clientSecret = trim((string) planifyEnv('MICROSOFT_OAUTH_CLIENT_SECRET', ''));
    $tenant = trim((string) planifyEnv('MICROSOFT_OAUTH_TENANT', 'common'));
    if ($tenant === '' || preg_match('/^(common|organizations|consumers|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i', $tenant) !== 1) {
        $tenant = 'common';
    }
    $redirectUri = trim((string) planifyEnv('MICROSOFT_OAUTH_REDIRECT_URI', ''));
    if ($redirectUri === '') {
        $redirectUri = $baseUrl . '/public/oauth-callback-microsoft.php';
    }

    return [
        'provider' => 'microsoft',
        'label' => 'Microsoft',
        'client_id' => $clientId,
        'client_secret' => $clientSecret,
        'tenant' => $tenant,
        'redirect_uri' => $redirectUri,
        'authorize_url' => "https://login.microsoftonline.com/{$tenant}/oauth2/v2.0/authorize",
        'token_url' => "https://login.microsoftonline.com/{$tenant}/oauth2/v2.0/token",
        'jwks_url' => "https://login.microsoftonline.com/{$tenant}/discovery/v2.0/keys",
        'scopes' => 'openid email profile',
        'configured' => ($clientId !== '' && $clientSecret !== ''
            && stripos($clientId, 'replace_with_') !== 0
            && stripos($clientSecret, 'replace_with_') !== 0),
    ];
}

/**
 * Strictly validate that a redirect URI is a well-formed HTTP(S) callback URI matching our provider config.
 */
function oauthValidateRedirectUri(string $uri, array $cfg): bool {
    if ($uri === '' || $uri !== ($cfg['redirect_uri'] ?? '')) {
        return false;
    }
    $parts = parse_url($uri);
    if (!is_array($parts) || empty($parts['scheme']) || empty($parts['host']) || empty($parts['path'])) {
        return false;
    }
    $scheme = strtolower($parts['scheme']);
    if (!in_array($scheme, ['http', 'https'], true)) {
        return false;
    }
    // In production require HTTPS callbacks
    $appEnv = strtolower(trim((string) planifyEnv('APP_ENV', 'development')));
    if (($appEnv === 'production' || $appEnv === 'prod') && $scheme !== 'https') {
        return false;
    }
    $provider = strtolower(trim((string) ($cfg['provider'] ?? '')));
    $path = (string) $parts['path'];
    if ($provider !== '' && str_ends_with($path, "/oauth-callback-{$provider}.php")) {
        return true;
    }
    return str_ends_with($path, '/oauth-callback.php');
}

/**
 * Set a single-use session flash message for auth screens.
 */
function oauthSetFlash(string $type, string $message, ?array $cta = null): void {
    planifyStartSession();
    $_SESSION['oauth_flash'] = [
        'type' => $type, // 'error' | 'info' | 'success'
        'message' => $message,
        'cta' => $cta,
    ];
}

/**
 * Pop and return any pending single-use flash message.
 */
function oauthConsumeFlash(): ?array {
    planifyStartSession();
    if (empty($_SESSION['oauth_flash']) || !is_array($_SESSION['oauth_flash'])) {
        return null;
    }
    $flash = $_SESSION['oauth_flash'];
    unset($_SESSION['oauth_flash']);
    return $flash;
}
