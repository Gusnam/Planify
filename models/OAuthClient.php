<?php
/**
 * Planify OAuth 2.0 / OpenID Connect Protocol Client
 *
 * Uses the vetted `firebase/php-jwt` library (`JWT::decode` + `JWK::parseKeySet`)
 * for RS256 ID-token signature and expiration verification — never manual crypto.
 *
 * Supports optional injectable HTTP callables so automated tests can verify every
 * cryptographic & protocol branch deterministically with mocked provider responses.
 */

require_once __DIR__ . '/../config/oauth.php';

if (is_file(__DIR__ . '/../vendor/autoload.php')) {
    require_once __DIR__ . '/../vendor/autoload.php';
}

use Firebase\JWT\JWK;
use Firebase\JWT\JWT;

function oauthBase64UrlEncode(string $binary): string {
    return rtrim(strtr(base64_encode($binary), '+/', '-_'), '=');
}

/**
 * Generate RFC 7636 PKCE verifier and S256 challenge.
 */
function oauthGeneratePkce(): array {
    $verifier = oauthBase64UrlEncode(random_bytes(32));
    $challenge = oauthBase64UrlEncode(hash('sha256', $verifier, true));
    return [
        'verifier' => $verifier,
        'challenge' => $challenge,
        'method' => 'S256',
    ];
}

/**
 * Build the provider's OAuth 2.0 Authorization Code + PKCE + OIDC URL.
 */
function oauthBuildAuthorizationUrl(array $cfg, string $state, string $nonce, string $codeChallenge): string {
    $params = [
        'client_id' => $cfg['client_id'],
        'redirect_uri' => $cfg['redirect_uri'],
        'response_type' => 'code',
        'scope' => $cfg['scopes'],
        'state' => $state,
        'nonce' => $nonce,
        'code_challenge' => $codeChallenge,
        'code_challenge_method' => 'S256',
        'prompt' => 'select_account',
    ];

    if ($cfg['provider'] === 'microsoft') {
        $params['response_mode'] = 'query';
    }

    return $cfg['authorize_url'] . '?' . http_build_query($params, '', '&', PHP_QUERY_RFC3986);
}

/**
 * Default hardened cURL transport for server-side OAuth token exchange & JWKS fetches.
 */
function oauthHttpRequest(string $method, string $url, ?array $formBody = null): array {
    if (!function_exists('curl_init')) {
        return ['ok' => false, 'status' => 0, 'body' => '', 'error' => 'cURL extension is unavailable.'];
    }

    $ch = curl_init($url);
    if ($ch === false) {
        return ['ok' => false, 'status' => 0, 'body' => '', 'error' => 'Failed to initialize cURL.'];
    }

    $opts = [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT => 15,
        CURLOPT_CONNECTTIMEOUT => 10,
        CURLOPT_SSL_VERIFYPEER => true,
        CURLOPT_SSL_VERIFYHOST => 2,
        CURLOPT_FOLLOWLOCATION => false,
        CURLOPT_HTTPHEADER => ['Accept: application/json'],
    ];

    if (strtoupper($method) === 'POST') {
        $opts[CURLOPT_POST] = true;
        $opts[CURLOPT_POSTFIELDS] = http_build_query($formBody ?? [], '', '&', PHP_QUERY_RFC3986);
        $opts[CURLOPT_HTTPHEADER][] = 'Content-Type: application/x-www-form-urlencoded';
    }

    curl_setopt_array($ch, $opts);
    $body = curl_exec($ch);
    $err = curl_error($ch);
    $status = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
    unset($ch);

    if ($body === false) {
        return ['ok' => false, 'status' => $status, 'body' => '', 'error' => $err ?: 'HTTP request failed.'];
    }

    return ['ok' => ($status >= 200 && $status < 300), 'status' => $status, 'body' => (string) $body, 'error' => ''];
}

/**
 * Exchange authorization code + PKCE verifier server-side and return only the ID token.
 * Access/refresh tokens are deliberately discarded because Planify does not need provider API access.
 */
function oauthExchangeCodeForIdToken(
    array $cfg,
    string $code,
    string $codeVerifier,
    ?callable $httpTransport = null
): array {
    if (!oauthValidateRedirectUri((string) ($cfg['redirect_uri'] ?? ''), $cfg)) {
        return ['ok' => false, 'message' => 'Invalid OAuth redirect URI configuration.'];
    }

    $transport = $httpTransport ?? 'oauthHttpRequest';
    $resp = $transport('POST', $cfg['token_url'], [
        'grant_type' => 'authorization_code',
        'code' => $code,
        'redirect_uri' => $cfg['redirect_uri'],
        'client_id' => $cfg['client_id'],
        'client_secret' => $cfg['client_secret'],
        'code_verifier' => $codeVerifier,
    ]);

    if (empty($resp['ok'])) {
        error_log("OAuth token exchange failed ({$cfg['provider']}): HTTP " . ($resp['status'] ?? 0));
        return ['ok' => false, 'message' => 'Could not complete authentication with the provider.'];
    }

    $data = json_decode((string) ($resp['body'] ?? ''), true);
    if (!is_array($data) || empty($data['id_token']) || !is_string($data['id_token'])) {
        error_log("OAuth token response missing id_token ({$cfg['provider']}).");
        return ['ok' => false, 'message' => 'Provider did not return a valid identity token.'];
    }

    return ['ok' => true, 'id_token' => $data['id_token']];
}

/**
 * Fetch and cache provider JWKS (with automatic cache bypass when forceRefresh is true).
 */
function oauthFetchJwks(array $cfg, bool $forceRefresh = false, ?callable $httpTransport = null): array {
    $cacheKey = hash('sha256', $cfg['jwks_url']);
    $cacheFile = rtrim(sys_get_temp_dir(), '/\\') . DIRECTORY_SEPARATOR . 'planify_jwks_' . $cacheKey . '.json';

    if (!$forceRefresh && $httpTransport === null && is_file($cacheFile)) {
        $age = time() - (int) @filemtime($cacheFile);
        if ($age >= 0 && $age < 600) {
            $cached = json_decode((string) @file_get_contents($cacheFile), true);
            if (is_array($cached) && !empty($cached['keys']) && is_array($cached['keys'])) {
                return ['ok' => true, 'jwks' => $cached];
            }
        }
    }

    $transport = $httpTransport ?? 'oauthHttpRequest';
    $resp = $transport('GET', $cfg['jwks_url'], null);
    if (empty($resp['ok'])) {
        error_log("OAuth JWKS fetch failed ({$cfg['provider']}): HTTP " . ($resp['status'] ?? 0));
        return ['ok' => false, 'message' => 'Could not retrieve provider signing keys.'];
    }

    $jwks = json_decode((string) ($resp['body'] ?? ''), true);
    if (!is_array($jwks) || empty($jwks['keys']) || !is_array($jwks['keys'])) {
        return ['ok' => false, 'message' => 'Invalid provider JWKS payload.'];
    }

    if ($httpTransport === null) {
        @file_put_contents($cacheFile, json_encode($jwks), LOCK_EX);
    }

    return ['ok' => true, 'jwks' => $jwks];
}

/**
 * Cryptographically verify an OIDC ID token using `firebase/php-jwt` + provider JWKS
 * and enforce issuer, audience, expiration, nonce, tenant, and email rules.
 */
function oauthVerifyIdToken(
    string $provider,
    string $idToken,
    array $cfg,
    string $expectedNonce,
    ?array $jwksOverride = null,
    ?callable $httpTransport = null
): array {
    if (!class_exists(JWT::class) || !class_exists(JWK::class)) {
        error_log('OAuth dependency missing: firebase/php-jwt is not installed (run composer install).');
        return ['ok' => false, 'message' => 'OAuth verification library is not installed on this server.'];
    }

    if (trim($idToken) === '' || substr_count($idToken, '.') !== 2) {
        return ['ok' => false, 'message' => 'Malformed identity token.'];
    }

    if (trim($expectedNonce) === '') {
        return ['ok' => false, 'message' => 'Missing expected OIDC nonce.'];
    }

    $jwks = $jwksOverride;
    if ($jwks === null) {
        $fetched = oauthFetchJwks($cfg, false, $httpTransport);
        if (!$fetched['ok']) {
            return $fetched;
        }
        $jwks = $fetched['jwks'];
    }

    JWT::$leeway = 60;

    $claims = null;
    try {
        $keys = JWK::parseKeySet($jwks, 'RS256');
        $claims = JWT::decode($idToken, $keys);
    } catch (Throwable $e) {
        // Retry once with fresh JWKS in case the provider rotated signing keys
        if ($jwksOverride === null) {
            $refreshed = oauthFetchJwks($cfg, true, $httpTransport);
            if ($refreshed['ok']) {
                try {
                    $keys = JWK::parseKeySet($refreshed['jwks'], 'RS256');
                    $claims = JWT::decode($idToken, $keys);
                } catch (Throwable $retryErr) {
                    error_log("OAuth ID token verification failed ({$provider}): " . $retryErr->getMessage());
                    return ['ok' => false, 'message' => 'Could not verify the provider identity token.'];
                }
            }
        }
        if ($claims === null) {
            error_log("OAuth ID token verification failed ({$provider}): " . $e->getMessage());
            return ['ok' => false, 'message' => 'Could not verify the provider identity token.'];
        }
    }

    // Required temporal claim check (JWT::decode validates exp if set; require it explicitly)
    if (!isset($claims->exp) || !is_numeric($claims->exp) || (int) $claims->exp <= time() - 60) {
        return ['ok' => false, 'message' => 'Identity token has expired.'];
    }

    // Audience validation (OIDC Core 3.1.3.7)
    $clientId = (string) ($cfg['client_id'] ?? '');
    $aud = $claims->aud ?? null;
    $audOk = false;
    if (is_string($aud)) {
        $audOk = hash_equals($clientId, $aud);
    } elseif (is_array($aud)) {
        $audOk = in_array($clientId, $aud, true);
        if ($audOk && count($aud) > 1) {
            $azp = is_string($claims->azp ?? null) ? $claims->azp : '';
            $audOk = hash_equals($clientId, $azp);
        }
    }
    if (!$audOk) {
        return ['ok' => false, 'message' => 'Identity token audience mismatch.'];
    }

    // Nonce validation (prevents token substitution / replay)
    $tokenNonce = is_string($claims->nonce ?? null) ? $claims->nonce : '';
    if ($tokenNonce === '' || !hash_equals($expectedNonce, $tokenNonce)) {
        return ['ok' => false, 'message' => 'Identity token nonce mismatch.'];
    }

    // Stable subject identifier validation
    $subject = is_string($claims->sub ?? null) ? trim($claims->sub) : '';
    if ($subject === '' || strlen($subject) > 255) {
        return ['ok' => false, 'message' => 'Identity token is missing a valid subject identifier.'];
    }

    $iss = is_string($claims->iss ?? null) ? trim($claims->iss) : '';

    if ($provider === 'google') {
        if (!in_array($iss, $cfg['issuers'] ?? ['https://accounts.google.com', 'accounts.google.com'], true)) {
            return ['ok' => false, 'message' => 'Invalid Google token issuer.'];
        }
        $emailVerified = $claims->email_verified ?? false;
        if ($emailVerified !== true && $emailVerified !== 'true') {
            return ['ok' => false, 'message' => 'Your Google email address must be verified before continuing.'];
        }
        $email = is_string($claims->email ?? null) ? trim($claims->email) : '';
        if ($email === '' || filter_var($email, FILTER_VALIDATE_EMAIL) === false || mb_strlen($email) > 150) {
            return ['ok' => false, 'message' => 'Google did not provide a valid email address.'];
        }
        $firstName = is_string($claims->given_name ?? null) ? trim($claims->given_name) : '';
        $lastName = is_string($claims->family_name ?? null) ? trim($claims->family_name) : '';
        if ($firstName === '' && is_string($claims->name ?? null)) {
            $parts = preg_split('/\s+/', trim($claims->name), 2);
            $firstName = $parts[0] ?? '';
            $lastName = $parts[1] ?? '';
        }

        return [
            'ok' => true,
            'claims' => [
                'provider' => 'google',
                'subject' => $subject,
                'email' => $email,
                'first_name' => mb_substr($firstName, 0, 100),
                'last_name' => mb_substr($lastName, 0, 100),
            ],
        ];
    }

    if ($provider === 'microsoft') {
        $tid = is_string($claims->tid ?? null) ? strtolower(trim($claims->tid)) : '';
        if (preg_match('/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/', $tid) !== 1) {
            return ['ok' => false, 'message' => 'Invalid Microsoft tenant identifier.'];
        }

        // Enforce tenant audience restrictions matching MICROSOFT_OAUTH_TENANT.
        $msaConsumerTenant = '9188040d-6c67-4c5b-b112-36a304b66dad';
        $configuredTenant = strtolower((string) ($cfg['tenant'] ?? 'common'));
        if ($configuredTenant === 'consumers' && $tid !== $msaConsumerTenant) {
            return ['ok' => false, 'message' => 'Only personal Microsoft accounts are allowed for this configuration.'];
        }
        if ($configuredTenant === 'organizations' && $tid === $msaConsumerTenant) {
            return ['ok' => false, 'message' => 'Only work or school Microsoft accounts are allowed for this configuration.'];
        }
        if (!in_array($configuredTenant, ['common', 'organizations', 'consumers'], true) && $tid !== $configuredTenant) {
            return ['ok' => false, 'message' => 'Microsoft account does not belong to the allowed tenant.'];
        }

        $expectedIss = "https://login.microsoftonline.com/{$tid}/v2.0";
        if (!hash_equals($expectedIss, strtolower($iss)) && !hash_equals($expectedIss, $iss)) {
            return ['ok' => false, 'message' => 'Invalid Microsoft token issuer.'];
        }

        $email = '';
        foreach (['email', 'preferred_username'] as $field) {
            if (is_string($claims->$field ?? null) && filter_var(trim($claims->$field), FILTER_VALIDATE_EMAIL) !== false) {
                $email = trim($claims->$field);
                break;
            }
        }
        if ($email === '' || mb_strlen($email) > 150) {
            return ['ok' => false, 'message' => 'Microsoft did not provide a valid email address.'];
        }

        $firstName = is_string($claims->given_name ?? null) ? trim($claims->given_name) : '';
        $lastName = is_string($claims->family_name ?? null) ? trim($claims->family_name) : '';
        if ($firstName === '' && is_string($claims->name ?? null)) {
            $parts = preg_split('/\s+/', trim($claims->name), 2);
            $firstName = $parts[0] ?? '';
            $lastName = $parts[1] ?? '';
        }

        return [
            'ok' => true,
            'claims' => [
                'provider' => 'microsoft',
                'subject' => $subject,
                'email' => $email,
                'first_name' => mb_substr($firstName, 0, 100),
                'last_name' => mb_substr($lastName, 0, 100),
            ],
        ];
    }

    return ['ok' => false, 'message' => 'Unsupported OAuth provider.'];
}
