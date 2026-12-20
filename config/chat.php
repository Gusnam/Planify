<?php
/**
 * Planify Real-Time Chat Configuration, JWT Ticket Minting & Node.js Bridge
 *
 * Security rules:
 *   - Never trusts browser-supplied user IDs; tickets are minted strictly from PHP $_SESSION['user_id'].
 *   - In production (APP_ENV=production), CHAT_SHARED_SECRET MUST be explicitly configured in .env.
 *   - In local development, if CHAT_SHARED_SECRET is unset, generates and reuses a local gitignored
 *     random secret in storage/.chat_dev_secret (mode 0600) so PHP and Node.js share the same secret
 *     without ever committing a secret to Git.
 */

require_once __DIR__ . '/database.php';

if (is_file(__DIR__ . '/../vendor/autoload.php')) {
    require_once __DIR__ . '/../vendor/autoload.php';
}

use Firebase\JWT\JWT;

const CHAT_JWT_ISSUER = 'planify-php';
const CHAT_JWT_AUDIENCE = 'planify-chat-ws';
const CHAT_JWT_TTL_SECONDS = 120;
const CHAT_EDIT_WINDOW_SECONDS = 900; // 15 minutes
const CHAT_MAX_MESSAGE_CHARS = 4000;
const CHAT_DEFAULT_RATE_LIMIT_PER_MIN = 30;

/**
 * Resolve the shared HS256 / bridge secret shared between PHP and Node.js.
 * Returns null in production if CHAT_SHARED_SECRET is missing or too short (< 32 chars).
 */
function chatSharedSecret(): ?string {
    planifyLoadEnv();
    $envSecret = trim((string) planifyEnv('CHAT_SHARED_SECRET', ''));
    if ($envSecret !== '' && strlen($envSecret) >= 32) {
        return $envSecret;
    }

    $appEnv = strtolower(trim((string) planifyEnv('APP_ENV', 'development')));
    if ($appEnv === 'production' || $appEnv === 'prod') {
        return null;
    }

    // Local development convenience: persist a random untracked secret in storage/.chat_dev_secret
    $repoRoot = realpath(dirname(__DIR__)) ?: dirname(__DIR__);
    $storageDir = $repoRoot . DIRECTORY_SEPARATOR . 'storage';
    if (!is_dir($storageDir)) {
        @mkdir($storageDir, 0750, true);
    }
    $secretFile = $storageDir . DIRECTORY_SEPARATOR . '.chat_dev_secret';
    if (is_file($secretFile) && is_readable($secretFile)) {
        $stored = trim((string) @file_get_contents($secretFile));
        if (strlen($stored) >= 32) {
            return $stored;
        }
    }

    $generated = bin2hex(random_bytes(32));
    if (@file_put_contents($secretFile, $generated . "\n", LOCK_EX) !== false) {
        @chmod($secretFile, 0600);
        return $generated;
    }

    return null;
}

/**
 * Public Socket.IO / WebSocket base URL reachable by browsers.
 */
function chatWsPublicUrl(): string {
    planifyLoadEnv();
    $configured = trim((string) planifyEnv('CHAT_WS_PUBLIC_URL', ''));
    if ($configured !== '') {
        return rtrim($configured, '/');
    }

    $appEnv = strtolower(trim((string) planifyEnv('APP_ENV', 'development')));
    if ($appEnv === 'production' || $appEnv === 'prod') {
        return '';
    }

    $port = (int) planifyEnv('CHAT_WS_PORT', '3001');
    if ($port <= 0 || $port > 65535) {
        $port = 3001;
    }
    $host = (string) ($_SERVER['HTTP_HOST'] ?? 'localhost');
    $hostOnly = preg_replace('/:\d+$/', '', $host);
    if (!is_string($hostOnly) || $hostOnly === '') {
        $hostOnly = 'localhost';
    }
    $scheme = (!empty($_SERVER['HTTPS']) && strtolower((string) $_SERVER['HTTPS']) !== 'off') ? 'https' : 'http';
    return "{$scheme}://{$hostOnly}:{$port}";
}

/**
 * Internal loopback/private HTTP URL PHP uses to push events to the Node.js Socket.IO server.
 */
function chatInternalUrl(): string {
    planifyLoadEnv();
    $configured = trim((string) planifyEnv('CHAT_INTERNAL_URL', ''));
    if ($configured !== '') {
        return rtrim($configured, '/');
    }
    $port = (int) planifyEnv('CHAT_WS_PORT', '3001');
    if ($port <= 0 || $port > 65535) {
        $port = 3001;
    }
    return "http://127.0.0.1:{$port}";
}

/**
 * Return strict CSP connect-src entries (HTTP + WS origins) for the configured chat server.
 */
function chatCspConnectSources(): array {
    $url = chatWsPublicUrl();
    if ($url === '') {
        return [];
    }
    $parts = parse_url($url);
    if (!is_array($parts) || empty($parts['scheme']) || empty($parts['host'])) {
        return [];
    }
    $scheme = strtolower($parts['scheme']);
    if (!in_array($scheme, ['http', 'https', 'ws', 'wss'], true)) {
        return [];
    }
    $host = $parts['host'];
    $port = isset($parts['port']) ? ':' . (int) $parts['port'] : '';
    $isSecure = ($scheme === 'https' || $scheme === 'wss');
    $httpScheme = $isSecure ? 'https' : 'http';
    $wsScheme = $isSecure ? 'wss' : 'ws';

    return array_values(array_unique([
        "{$httpScheme}://{$host}{$port}",
        "{$wsScheme}://{$host}{$port}",
    ]));
}

/**
 * Resolve sliding-window rate limit for chat sending (default 30 messages / 60s).
 */
function chatRateLimitPerMinute(): int {
    planifyLoadEnv();
    $val = planifyEnv('CHAT_RATE_LIMIT_PER_MIN', (string) CHAT_DEFAULT_RATE_LIMIT_PER_MIN);
    $n = is_numeric($val) ? (int) $val : CHAT_DEFAULT_RATE_LIMIT_PER_MIN;
    return max(5, min($n, 120));
}

/**
 * Mint a short-lived HS256 JWT authenticating a user's WebSocket connection to Node.js.
 */
function chatMintWsToken(array $user): ?string {
    $secret = chatSharedSecret();
    if ($secret === null || !class_exists(JWT::class)) {
        return null;
    }
    $now = time();
    $payload = [
        'iss' => CHAT_JWT_ISSUER,
        'aud' => CHAT_JWT_AUDIENCE,
        'sub' => (int) $user['id'],
        'username' => (string) ($user['username'] ?? ''),
        'name' => trim((string) ($user['first_name'] ?? '') . ' ' . (string) ($user['last_name'] ?? '')),
        'role' => (string) ($user['role'] ?? 'Student'),
        'jti' => bin2hex(random_bytes(16)),
        'iat' => $now,
        'exp' => $now + CHAT_JWT_TTL_SECONDS,
    ];
    return JWT::encode($payload, $secret, 'HS256');
}

/**
 * Verify X-Planify-Bridge-Secret header on internal PHP endpoints called by Node.js.
 */
function chatVerifyInternalBridgeHeader(): bool {
    $secret = chatSharedSecret();
    if ($secret === null) {
        return false;
    }
    $provided = (string) ($_SERVER['HTTP_X_PLANIFY_BRIDGE_SECRET'] ?? '');
    if ($provided === '') {
        return false;
    }
    return hash_equals($secret, $provided);
}

/**
 * Push a verified, sanitized real-time event from PHP to the Node.js Socket.IO server.
 * Uses a tight timeout (800 ms) so HTTP persistence never stalls if Node.js is offline.
 */
function chatDispatchEvent(string $event, array $targetUserIds, array $payload): bool {
    $secret = chatSharedSecret();
    if ($secret === null || empty($targetUserIds) || !function_exists('curl_init')) {
        return false;
    }

    $cleanTargets = array_values(array_unique(array_filter(
        array_map('intval', $targetUserIds),
        static fn (int $id): bool => $id > 0
    )));
    if (empty($cleanTargets)) {
        return false;
    }

    $body = json_encode([
        'event' => $event,
        'targets' => $cleanTargets,
        'payload' => $payload,
        'ts' => (int) round(microtime(true) * 1000),
    ], JSON_UNESCAPED_UNICODE);
    if ($body === false) {
        return false;
    }

    $url = chatInternalUrl() . '/internal/event';
    $ch = curl_init($url);
    if ($ch === false) {
        return false;
    }

    curl_setopt_array($ch, [
        CURLOPT_POST => true,
        CURLOPT_POSTFIELDS => $body,
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_CONNECTTIMEOUT_MS => 350,
        CURLOPT_TIMEOUT_MS => 800,
        CURLOPT_FOLLOWLOCATION => false,
        CURLOPT_HTTPHEADER => [
            'Content-Type: application/json',
            'X-Planify-Bridge-Secret: ' . $secret,
        ],
    ]);

    $resp = curl_exec($ch);
    $status = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
    unset($ch);

    return $resp !== false && $status >= 200 && $status < 300;
}
