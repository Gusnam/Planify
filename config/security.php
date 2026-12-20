<?php
/**
 * Planify Shared Security Bootstrap
 *
 * Centralizes:
 *   1. Hardened session initialization (`session.use_strict_mode`, HttpOnly, SameSite=Lax, Secure on HTTPS).
 *   2. Cryptographically secure session-bound CSRF token generation, rotation, and constant-time validation.
 *   3. HTTP security headers including nonce-based Content-Security-Policy (no script unsafe-inline).
 *   4. Reusable active/unbanned actor check for API endpoints.
 */

function planifyIsHttps(): bool {
    if (!empty($_SERVER['HTTPS']) && strtolower((string) $_SERVER['HTTPS']) !== 'off') {
        return true;
    }
    if ((int) ($_SERVER['SERVER_PORT'] ?? 0) === 443) {
        return true;
    }
    if (strtolower((string) ($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '')) === 'https') {
        return true;
    }
    return false;
}

function planifyStartSession(): void {
    if (session_status() === PHP_SESSION_NONE) {
        @ini_set('session.use_strict_mode', '1');
        @ini_set('session.use_only_cookies', '1');
        session_set_cookie_params([
            'lifetime' => 0,
            'path' => '/',
            'httponly' => true,
            'samesite' => 'Lax',
            'secure' => planifyIsHttps(),
        ]);
        session_start();
    }
}

function planifyCspNonce(): string {
    static $nonce = null;
    if ($nonce === null) {
        $nonce = base64_encode(random_bytes(16));
    }
    return $nonce;
}

function planifySendSecurityHeaders(bool $isHtml = true): void {
    if (headers_sent()) {
        return;
    }

    if (function_exists('header_remove')) {
        @header_remove('X-Powered-By');
    }

    header('X-Content-Type-Options: nosniff');
    header('Referrer-Policy: strict-origin-when-cross-origin');
    header('Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=()');
    header('Cross-Origin-Resource-Policy: same-origin');
    header('Cross-Origin-Opener-Policy: same-origin-allow-popups');

    if (planifyIsHttps()) {
        header('Strict-Transport-Security: max-age=31536000; includeSubDomains');
    }

    if ($isHtml) {
        // SAMEORIGIN allows index.php's own same-origin intro preview iframe while blocking external clickjacking.
        header('X-Frame-Options: SAMEORIGIN');
        $nonce = planifyCspNonce();
        $connectSources = ["'self'"];
        if (is_file(__DIR__ . '/chat.php')) {
            require_once __DIR__ . '/chat.php';
            foreach (chatCspConnectSources() as $src) {
                $connectSources[] = $src;
            }
        }
        $csp = implode('; ', [
            "default-src 'self'",
            "script-src 'self' 'nonce-{$nonce}'",
            "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
            "font-src 'self' https://fonts.gstatic.com data:",
            "img-src 'self' data: blob:",
            'connect-src ' . implode(' ', array_values(array_unique($connectSources))),
            "frame-src 'self'",
            "frame-ancestors 'self'",
            "object-src 'none'",
            "base-uri 'self'",
            "form-action 'self'",
        ]);
        header('Content-Security-Policy: ' . $csp);
    } else {
        header('X-Frame-Options: DENY');
        header("Content-Security-Policy: default-src 'none'; frame-ancestors 'none'");
        header('Cache-Control: no-store');
    }
}

function planifyCsrfToken(): string {
    planifyStartSession();
    if (empty($_SESSION['csrf_token']) || !is_string($_SESSION['csrf_token']) || strlen($_SESSION['csrf_token']) < 32) {
        $_SESSION['csrf_token'] = bin2hex(random_bytes(32));
    }
    return $_SESSION['csrf_token'];
}

function planifyRotateCsrfToken(): string {
    planifyStartSession();
    $_SESSION['csrf_token'] = bin2hex(random_bytes(32));
    return $_SESSION['csrf_token'];
}

function planifyExtractCsrfToken(?array $jsonPayload = null): ?string {
    $headerToken = $_SERVER['HTTP_X_CSRF_TOKEN'] ?? null;
    if (is_string($headerToken) && trim($headerToken) !== '') {
        return trim($headerToken);
    }

    if (isset($_POST['csrf_token']) && is_string($_POST['csrf_token']) && trim($_POST['csrf_token']) !== '') {
        return trim($_POST['csrf_token']);
    }

    if (is_array($jsonPayload) && isset($jsonPayload['csrf_token']) && is_string($jsonPayload['csrf_token']) && trim($jsonPayload['csrf_token']) !== '') {
        return trim($jsonPayload['csrf_token']);
    }

    return null;
}

function planifyVerifyCsrfToken(?string $submittedToken): bool {
    planifyStartSession();
    $sessionToken = $_SESSION['csrf_token'] ?? null;
    if (!is_string($sessionToken) || strlen($sessionToken) < 32) {
        return false;
    }
    if (!is_string($submittedToken) || $submittedToken === '') {
        return false;
    }
    return hash_equals($sessionToken, $submittedToken);
}

function planifyRequireCsrfJson(?array $jsonPayload = null): void {
    $submitted = planifyExtractCsrfToken($jsonPayload);
    if (!planifyVerifyCsrfToken($submitted)) {
        http_response_code(403);
        header('Content-Type: application/json; charset=utf-8');
        echo json_encode([
            'success' => false,
            'message' => 'Invalid or missing CSRF token.',
        ]);
        exit;
    }
}

function planifyAssertActiveAccountJson(PDO $cnx, int $userId): void {
    try {
        $stmt = $cnx->prepare('SELECT id, banned FROM users WHERE id = ? LIMIT 1');
        $stmt->execute([$userId]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$row) {
            http_response_code(401);
            header('Content-Type: application/json; charset=utf-8');
            echo json_encode([
                'success' => false,
                'message' => 'Your account could not be verified.',
            ]);
            exit;
        }
        if (!empty($row['banned'])) {
            http_response_code(403);
            header('Content-Type: application/json; charset=utf-8');
            echo json_encode([
                'success' => false,
                'message' => 'Your account is suspended.',
            ]);
            exit;
        }
    } catch (PDOException $e) {
        error_log('Account status check failed: ' . $e->getMessage());
        http_response_code(500);
        header('Content-Type: application/json; charset=utf-8');
        echo json_encode([
            'success' => false,
            'message' => 'Could not verify your account status.',
        ]);
        exit;
    }
}
