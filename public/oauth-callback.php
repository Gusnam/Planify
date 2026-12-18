<?php
/**
 * OAuth 2.0 / OpenID Connect Callback Handler (Google & Microsoft)
 *
 * Enforces:
 *   - Constant-time, single-use `state` verification (blocks CSRF & callback replay).
 *   - Server-side Authorization Code + PKCE S256 token exchange.
 *   - Verified ID token signature (JWKS via firebase/php-jwt), iss, aud, exp, nonce, tenant & email.
 *   - Strict login/register/link separation:
 *       * login:    never silently creates an account; directs unregistered users to register.php.
 *       * register: never silently creates an account or auto-links by email; requires explicit
 *                   confirmation & Terms/Privacy consent in public/oauth-complete.php.
 *       * link:     requires active authenticated session matching reauthenticated `link_user_id`.
 */

require_once __DIR__ . '/../config/security.php';
require_once __DIR__ . '/../config/oauth.php';
require_once __DIR__ . '/../models/OAuthClient.php';
require_once __DIR__ . '/../models/OAuthIdentity.php';
require_once __DIR__ . '/../models/Role.php';

/**
 * Core callback processor (factored into a function so automated tests can invoke it
 * with mocked token/JWKS transports without altering production security logic).
 */
function handleOAuthCallback(array $query, ?callable $httpTransport = null, ?array $jwksOverride = null): array {
    planifyStartSession();

    $provider = strtolower(trim((string) ($query['provider'] ?? '')));
    $pending = $_SESSION['oauth_state'] ?? null;

    // Allow query-free callback URLs by reading the provider bound in server-side session state.
    if ($provider === '' && is_array($pending) && is_string($pending['provider'] ?? null)) {
        $provider = strtolower(trim($pending['provider']));
    }

    // Immediately consume the single-use OAuth state so a callback can never be replayed.
    unset($_SESSION['oauth_state']);

    $intent = is_array($pending) ? (string) ($pending['intent'] ?? 'login') : 'login';
    $fallbackPage = $intent === 'register' ? 'register.php' : ($intent === 'link' ? 'index.php#settings' : 'login.php');

    $cfg = oauthProviderConfig($provider);
    if ($cfg === null) {
        return ['redirect' => 'login.php', 'flash' => ['error', 'Unsupported authentication provider.', null]];
    }

    // Handle user cancellation or provider error cleanly without exposing raw OAuth diagnostics.
    if (isset($query['error']) && trim((string) $query['error']) !== '') {
        $errCode = strtolower(trim((string) $query['error']));
        error_log("OAuth callback error ({$provider}): {$errCode}");
        if (in_array($errCode, ['access_denied', 'user_cancelled', 'consent_required'], true)) {
            return ['redirect' => $fallbackPage, 'flash' => ['info', $cfg['label'] . ' sign-in was cancelled. No changes were made.', null]];
        }
        return ['redirect' => $fallbackPage, 'flash' => ['error', 'Authentication with ' . $cfg['label'] . ' could not be completed. Please try again.', null]];
    }

    // Validate single-use state, expiration, and provider binding.
    $returnedState = is_string($query['state'] ?? null) ? trim($query['state']) : '';
    if (
        !is_array($pending)
        || empty($pending['state'])
        || !is_string($pending['state'])
        || $returnedState === ''
        || !hash_equals($pending['state'], $returnedState)
        || ($pending['provider'] ?? '') !== $provider
        || (int) ($pending['expires_at'] ?? 0) < time()
    ) {
        return ['redirect' => $fallbackPage, 'flash' => ['error', 'Your authentication session expired or was invalid. Please start again.', null]];
    }

    $code = is_string($query['code'] ?? null) ? trim($query['code']) : '';
    if ($code === '') {
        return ['redirect' => $fallbackPage, 'flash' => ['error', 'No authorization code was returned by ' . $cfg['label'] . '. Please try again.', null]];
    }

    if (!oauthSchemaReady()) {
        return ['redirect' => $fallbackPage, 'flash' => ['info', $cfg['label'] . ' authentication requires the OAuth database migration to be applied first.', null]];
    }

    if (empty($cfg['configured']) && $httpTransport === null) {
        return ['redirect' => $fallbackPage, 'flash' => ['error', $cfg['label'] . ' authentication is not configured on this server.', null]];
    }

    // Exchange authorization code + PKCE verifier server-side.
    $exchange = oauthExchangeCodeForIdToken($cfg, $code, (string) ($pending['code_verifier'] ?? ''), $httpTransport);
    if (!$exchange['ok']) {
        return ['redirect' => $fallbackPage, 'flash' => ['error', 'We could not verify your sign-in with ' . $cfg['label'] . '. Please try again.', null]];
    }

    // Verify ID token cryptographic signature (JWKS) + iss, aud, exp, nonce, tenant, verified email.
    $verified = oauthVerifyIdToken(
        $provider,
        $exchange['id_token'],
        $cfg,
        (string) ($pending['nonce'] ?? ''),
        $jwksOverride,
        $httpTransport
    );
    if (!$verified['ok']) {
        error_log("OAuth token claim verification failed ({$provider}): " . ($verified['message'] ?? 'unknown'));
        return ['redirect' => $fallbackPage, 'flash' => ['error', 'We could not verify your identity from ' . $cfg['label'] . '. Please try again.', null]];
    }

    $claims = $verified['claims'];
    $subject = $claims['subject'];
    $email = $claims['email'];
    $label = $cfg['label'];

    // ==================== INTENT: LOGIN ====================
    if ($intent === 'login') {
        $linked = findIdentityByProviderSubject($provider, $subject);
        if ($linked === false) {
            return ['redirect' => 'login.php', 'flash' => ['error', 'Could not complete sign-in right now. Please try again later.', null]];
        }
        if ($linked === null) {
            // Strictly refuse silent account creation or email-based auto-linking!
            return [
                'redirect' => 'login.php',
                'flash' => [
                    'info',
                    'This account is not registered with Planify yet. Please register first.',
                    ['label' => 'Go to registration', 'href' => 'register.php'],
                ],
            ];
        }
        if (!empty($linked['banned'])) {
            $reason = trim((string) ($linked['ban_reason'] ?? ''));
            $msg = $reason !== '' ? 'Account suspended: ' . $reason : 'This account has been suspended.';
            return ['redirect' => 'login.php', 'flash' => ['error', $msg, null]];
        }

        // Regenerate session ID & rotate CSRF token to prevent session/token fixation.
        session_regenerate_id(true);
        planifyRotateCsrfToken();

        $_SESSION['user_id'] = (int) $linked['id'];
        $_SESSION['username'] = $linked['username'];
        $_SESSION['first_name'] = $linked['first_name'];
        $_SESSION['email'] = $linked['email'];
        $_SESSION['role'] = $linked['role'] ?? null;

        $dest = (roleIsCreator($linked['role'] ?? null) || isCreatorAccount($linked['username'], $linked['email']))
            ? 'index.php#creator'
            : 'index.php#dashboard';

        return ['redirect' => $dest, 'flash' => null];
    }

    // ==================== INTENT: REGISTER ====================
    if ($intent === 'register') {
        $linked = findIdentityByProviderSubject($provider, $subject);
        if ($linked === false) {
            return ['redirect' => 'register.php', 'flash' => ['error', 'Could not verify your account status right now. Please try again.', null]];
        }
        if ($linked !== null) {
            return [
                'redirect' => 'login.php',
                'flash' => [
                    'info',
                    'This ' . $label . ' account is already registered with Planify. Please sign in instead.',
                    null,
                ],
            ];
        }

        // Never auto-link a new external provider solely because the email matches an existing local user!
        $existingEmail = findUserByEmail($email);
        if ($existingEmail === false) {
            return ['redirect' => 'register.php', 'flash' => ['error', 'Could not verify your email status right now. Please try again.', null]];
        }
        if ($existingEmail !== null) {
            return [
                'redirect' => 'login.php',
                'flash' => [
                    'info',
                    'An account with this email already exists in Planify. Sign in with your existing account first, then link ' . $label . ' securely in Settings → Security.',
                    null,
                ],
            ];
        }

        // Store verified claims strictly server-side in session and require explicit confirmation + consent.
        $_SESSION['oauth_pending_registration'] = [
            'provider' => $provider,
            'label' => $label,
            'subject' => $subject,
            'email' => $email,
            'first_name' => $claims['first_name'] !== '' ? $claims['first_name'] : 'Planify',
            'last_name' => $claims['last_name'] !== '' ? $claims['last_name'] : 'Member',
            'expires_at' => time() + 900,
        ];
        planifyRotateCsrfToken();

        return ['redirect' => 'oauth-complete.php', 'flash' => null];
    }

    // ==================== INTENT: SAFE ACCOUNT LINKING ====================
    if ($intent === 'link') {
        $currentUserId = isset($_SESSION['user_id']) ? (int) $_SESSION['user_id'] : 0;
        $expectedUserId = (int) ($pending['link_user_id'] ?? 0);
        $verifiedAt = (int) ($pending['link_verified_at'] ?? 0);

        if ($currentUserId <= 0 || $currentUserId !== $expectedUserId || (time() - $verifiedAt) > 600) {
            return ['redirect' => 'login.php', 'flash' => ['error', 'Account linking verification expired. Please sign in and try again from Settings → Security.', null]];
        }

        $linkRes = linkExternalIdentity($currentUserId, $provider, $subject, $email);
        if (!$linkRes['ok']) {
            return ['redirect' => 'index.php#settings', 'flash' => ['error', $linkRes['message'], null]];
        }

        planifyRotateCsrfToken();
        return ['redirect' => 'index.php#settings', 'flash' => ['success', $label . ' account linked successfully.', null]];
    }

    return ['redirect' => 'login.php', 'flash' => ['error', 'Unsupported authentication flow.', null]];
}

// Execute only when accessed directly as a web script (not when included by automated tests).
if (realpath(__FILE__) === realpath((string) ($_SERVER['SCRIPT_FILENAME'] ?? ''))) {
    planifySendSecurityHeaders(true);
    if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'GET') {
        http_response_code(405);
        header('Allow: GET');
        exit('Method not allowed.');
    }

    $outcome = handleOAuthCallback($_GET);
    if (is_array($outcome['flash'])) {
        oauthSetFlash($outcome['flash'][0], $outcome['flash'][1], $outcome['flash'][2] ?? null);
    }
    header('Location: ' . $outcome['redirect']);
    exit;
}
