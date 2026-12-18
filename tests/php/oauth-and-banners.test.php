<?php
/**
 * Planify Automated Security & Functional Test Suite — OAuth 2.0/OIDC & Custom/Animated Banners
 *
 * Designed to run strictly against a disposable test database (`DB_NAME=planify_unit_tmp`).
 * Refuses to run against `planify` directly so existing user/task data is never touched.
 *
 * Usage:
 *   DB_NAME=planify_unit_tmp php tests/php/oauth-and-banners.test.php
 */

if (PHP_SAPI !== 'cli') {
    exit("CLI only.\n");
}

ob_start();
require_once __DIR__ . '/../../vendor/autoload.php';
require_once __DIR__ . '/../../config/database.php';
require_once __DIR__ . '/../../config/security.php';
require_once __DIR__ . '/../../config/oauth.php';
require_once __DIR__ . '/../../config/banner.php';
require_once __DIR__ . '/../../models/OAuthClient.php';
require_once __DIR__ . '/../../models/OAuthIdentity.php';
require_once __DIR__ . '/../../public/oauth-callback.php';

planifyStartSession();
ob_end_flush();

use Firebase\JWT\JWT;

$targetDb = planifyEnv('DB_NAME', '');
if ($targetDb === '' || strtolower($targetDb) === 'planify') {
    fwrite(STDERR, "SAFETY REFUSAL: Set DB_NAME to a disposable test database (not `planify`).\n");
    exit(2);
}

$pass = 0;
$fail = 0;

function tCheck(string $name, bool $ok, string $detail = ''): void {
    global $pass, $fail;
    if ($ok) {
        $pass++;
        echo "  PASS  {$name}\n";
    } else {
        $fail++;
        echo "  FAIL  {$name}" . ($detail !== '' ? "  - {$detail}" : '') . "\n";
    }
}

function tSection(string $title): void {
    echo "--- {$title} ---\n";
}

// ---------- Binary Fixture Generators (Pure PHP, zero external dependencies) ----------

/**
 * Build a minimal valid GIF89a image with exact logical dimensions and N frames.
 * Each frame is a valid 1x1 LZW image descriptor positioned within the canvas.
 */
function makeMinimalGif(int $width, int $height, int $frames = 2, string $comment = ''): string {
    $buf = 'GIF89a';
    // Logical Screen Descriptor: width, height, packed (GCT flag 0x80 | color res 0x10 | size 0 => 2 colors), bg=0, aspect=0
    $buf .= pack('vvCCC', $width, $height, 0x80, 0, 0);
    // Global Color Table: 2 colors (6 bytes)
    $buf .= "\x1F\x6F\x50\x2B\x5F\x9E";
    if ($comment !== '') {
        // Comment extension (0x21 0xFE)
        $buf .= "\x21\xFE";
        $chunks = str_split($comment, 250);
        foreach ($chunks as $chunk) {
            $buf .= chr(strlen($chunk)) . $chunk;
        }
        $buf .= "\x00";
    }
    if ($frames > 1) {
        // NETSCAPE2.0 looping application extension
        $buf .= "\x21\xFF\x0BNETSCAPE2.0\x03\x01\x00\x00\x00";
    }
    for ($i = 0; $i < $frames; $i++) {
        // Graphic Control Extension (delay = 10 cs = 100ms)
        $buf .= "\x21\xF9\x04\x04" . pack('v', 10) . "\x00\x00";
        // Image Descriptor (1x1 at 0,0)
        $buf .= "\x2C" . pack('vvvvC', 0, 0, 1, 1, 0);
        // LZW min code size = 2, 2 bytes of minimal LZW data (clear=4, index=0/1, end=5)
        $buf .= "\x02\x02\x4C\x01\x00";
    }
    $buf .= "\x3B"; // Trailer
    return $buf;
}

/**
 * Build a minimal valid WebP VP8L lossless bitstream chunk (1x1 pixel).
 */
function makeMinimalVp8lPayload(): string {
    // 1x1 VP8L minimal valid bitstream (used inside static or ANMF WebP)
    return base64_decode('LwsAAABwAAA=');
}

/**
 * Build a minimal spec-valid animated WebP container (RIFF/WEBP/VP8X/ANIM/ANMF*N).
 * Note: getimagesize() parses VP8X width/height directly from the container header.
 */
function makeMinimalAnimatedWebp(int $width, int $height, int $frames = 2, int $frameOffsetX = 0): string {
    $packU24 = static function (int $v): string {
        return chr($v & 0xFF) . chr(($v >> 8) & 0xFF) . chr(($v >> 16) & 0xFF);
    };

    // VP8X chunk: flags=0x02 (Animation), 3 reserved bytes, width-1 (24-bit), height-1 (24-bit)
    $vp8xData = chr(0x02) . "\x00\x00\x00" . $packU24($width - 1) . $packU24($height - 1);
    $chunks = 'VP8X' . pack('V', strlen($vp8xData)) . $vp8xData;

    // ANIM chunk: bg color (4 bytes) + loop count (2 bytes)
    $animData = "\x00\x00\x00\x00\x00\x00";
    $chunks .= 'ANIM' . pack('V', strlen($animData)) . $animData;

    // Tiny VP8L sub-chunk inside each ANMF frame
    $vp8lData = "\x2F\x00\x00\x00\x00\x07\x10\xFE\x8F\x00\x00";
    $vp8lChunk = 'VP8L' . pack('V', strlen($vp8lData)) . $vp8lData . ((strlen($vp8lData) & 1) ? "\x00" : '');

    for ($i = 0; $i < $frames; $i++) {
        // ANMF header (16 bytes): X/2, Y/2, W-1, H-1, durationMs (24-bit), flags (1 byte)
        $anmfHeader = $packU24((int) floor($frameOffsetX / 2))
            . $packU24(0)
            . $packU24(0) // 1 px wide
            . $packU24(0) // 1 px tall
            . $packU24(100) // 100 ms
            . "\x00";
        $anmfPayload = $anmfHeader . $vp8lChunk;
        $chunks .= 'ANMF' . pack('V', strlen($anmfPayload)) . $anmfPayload . ((strlen($anmfPayload) & 1) ? "\x00" : '');
    }

    $body = 'WEBP' . $chunks;
    return 'RIFF' . pack('V', strlen($body)) . $body;
}

/**
 * Build a minimal valid static PNG of arbitrary dimensions using GD (or fallback raw PNG).
 */
function makeMinimalPng(int $width, int $height, string $path): bool {
    if (extension_loaded('gd') && function_exists('imagecreatetruecolor') && function_exists('imagepng')) {
        $im = imagecreatetruecolor($width, $height);
        $bg = imagecolorallocate($im, 31, 111, 80);
        imagefill($im, 0, 0, $bg);
        $ok = imagepng($im, $path, 9);
        unset($im);
        return $ok;
    }
    return false;
}

/**
 * Generate an ephemeral RSA-2048 keypair and JWKS payload for real RS256 JWT testing.
 */
function makeTestRsaKeypair(string $kid, string $tmpDir): array {
    $cfg = [
        'private_key_bits' => 2048,
        'private_key_type' => OPENSSL_KEYTYPE_RSA,
    ];
    $res = @openssl_pkey_new($cfg);
    if ($res === false) {
        // Windows PHP often has no default OPENSSL_CONF path; provide a minimal temporary config.
        $cnfPath = $tmpDir . DIRECTORY_SEPARATOR . 'openssl_test.cnf';
        file_put_contents($cnfPath, "[req]\ndistinguished_name = req_dn\n[req_dn]\n");
        $cfg['config'] = $cnfPath;
        $res = openssl_pkey_new($cfg);
    }
    if ($res === false) {
        throw new RuntimeException('OpenSSL failed to generate RSA test keypair: ' . (openssl_error_string() ?: 'unknown'));
    }
    openssl_pkey_export($res, $privatePem, null, $cfg);
    $details = openssl_pkey_get_details($res);
    $n = oauthBase64UrlEncode($details['rsa']['n']);
    $e = oauthBase64UrlEncode($details['rsa']['e']);
    $jwks = [
        'keys' => [[
            'kty' => 'RSA',
            'use' => 'sig',
            'alg' => 'RS256',
            'kid' => $kid,
            'n' => $n,
            'e' => $e,
        ]],
    ];
    return ['privatePem' => $privatePem, 'jwks' => $jwks, 'kid' => $kid];
}

$tmpDir = rtrim(sys_get_temp_dir(), '/\\') . DIRECTORY_SEPARATOR . 'planify_test_' . bin2hex(random_bytes(6));
mkdir($tmpDir, 0700, true);
$storedToClean = [];

try {
    // =========================================================================
    // 1. PURE-PHP BINARY INSPECTORS (GIF & WEBP)
    // =========================================================================
    tSection('banner binary inspection (GIF & WebP)');

    $gifOkPath = $tmpDir . '/valid_anim.gif';
    file_put_contents($gifOkPath, makeMinimalGif(800, 200, 4));
    $gi = bannerInspectGif($gifOkPath, 120);
    tCheck('valid animated GIF (800x200, 4 frames) passes inspector',
        $gi['ok'] === true && $gi['width'] === 800 && $gi['height'] === 200 && $gi['frames'] === 4 && $gi['is_animated'] === true,
        json_encode($gi));

    $gif1Path = $tmpDir . '/single.gif';
    file_put_contents($gif1Path, makeMinimalGif(800, 200, 1));
    $gi1 = bannerInspectGif($gif1Path, 120);
    tCheck('single-frame GIF detected as non-animated (frames=1)',
        $gi1['ok'] === true && $gi1['frames'] === 1 && $gi1['is_animated'] === false,
        json_encode($gi1));

    $gifBombPath = $tmpDir . '/frame_bomb.gif';
    file_put_contents($gifBombPath, makeMinimalGif(800, 200, 125));
    $giBomb = bannerInspectGif($gifBombPath, 120);
    tCheck('frame-bomb GIF (125 frames > 120) rejected before decode',
        $giBomb['ok'] === false && ($giBomb['reason'] ?? '') === 'too_many_frames',
        json_encode($giBomb));

    $gifTruncPath = $tmpDir . '/truncated.gif';
    file_put_contents($gifTruncPath, substr(makeMinimalGif(800, 200, 2), 0, 28));
    $giTrunc = bannerInspectGif($gifTruncPath, 120);
    tCheck('truncated/corrupt GIF rejected as malformed',
        $giTrunc['ok'] === false && ($giTrunc['reason'] ?? '') === 'malformed',
        json_encode($giTrunc));

    $webpOkPath = $tmpDir . '/valid_anim.webp';
    file_put_contents($webpOkPath, makeMinimalAnimatedWebp(900, 250, 3));
    $wi = bannerInspectWebp($webpOkPath, 120);
    tCheck('valid animated WebP (900x250, 3 frames) passes inspector',
        $wi['ok'] === true && $wi['width'] === 900 && $wi['height'] === 250 && $wi['frames'] === 3 && $wi['is_animated'] === true,
        json_encode($wi));

    $webpBombPath = $tmpDir . '/frame_bomb.webp';
    file_put_contents($webpBombPath, makeMinimalAnimatedWebp(800, 200, 122));
    $wiBomb = bannerInspectWebp($webpBombPath, 120);
    tCheck('frame-bomb animated WebP (122 frames > 120) rejected before decode',
        $wiBomb['ok'] === false && ($wiBomb['reason'] ?? '') === 'too_many_frames',
        json_encode($wiBomb));

    $webpOobPath = $tmpDir . '/oob_frame.webp';
    file_put_contents($webpOobPath, makeMinimalAnimatedWebp(800, 200, 2, 900));
    $wiOob = bannerInspectWebp($webpOobPath, 120);
    tCheck('animated WebP with out-of-bounds sub-frame rejected',
        $wiOob['ok'] === false && ($wiOob['reason'] ?? '') === 'malformed',
        json_encode($wiOob));

    $webpTrailPath = $tmpDir . '/trailing.webp';
    file_put_contents($webpTrailPath, makeMinimalAnimatedWebp(800, 200, 2) . str_repeat('PAYLOAD', 10));
    $wiTrail = bannerInspectWebp($webpTrailPath, 120);
    tCheck('animated WebP with suspicious trailing payload rejected',
        $wiTrail['ok'] === false && ($wiTrail['reason'] ?? '') === 'malformed',
        json_encode($wiTrail));

    // =========================================================================
    // 2. END-TO-END BANNER VALIDATION, RESOURCE LIMITS & FAIL-CLOSED SECURITY
    // =========================================================================
    tSection('bannerValidateAndStore security & limits');

    // Malicious SVG / PHP / HTML uploads rejected
    $svgPath = $tmpDir . '/evil.svg';
    file_put_contents($svgPath, '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    $rSvg = bannerValidateAndStore([], $svgPath);
    tCheck('SVG with script rejected', $rSvg['ok'] === false && $rSvg['code'] === 400, json_encode($rSvg));

    $phpPolyPath = $tmpDir . '/polyglot.gif';
    file_put_contents($phpPolyPath, makeMinimalGif(800, 200, 2, '<?php system($_GET["c"]); ?>'));
    $rPoly = bannerValidateAndStore([], $phpPolyPath);
    tCheck('GIF polyglot with <?php header comment rejected immediately',
        $rPoly['ok'] === false && $rPoly['code'] === 400, json_encode($rPoly));

    // Dimension & pixel-budget bomb checks
    $gifSmallPath = $tmpDir . '/small.gif';
    file_put_contents($gifSmallPath, makeMinimalGif(400, 100, 2));
    $rSmall = bannerValidateAndStore([], $gifSmallPath);
    tCheck('undersized animated GIF (400x100) rejected', $rSmall['ok'] === false && $rSmall['code'] === 400, json_encode($rSmall));

    $gifHugePath = $tmpDir . '/huge.gif';
    file_put_contents($gifHugePath, makeMinimalGif(2560, 1200, 2));
    $rHuge = bannerValidateAndStore([], $gifHugePath);
    tCheck('oversized animated GIF (2560x1200 > 1920x1080) rejected', $rHuge['ok'] === false && $rHuge['code'] === 400, json_encode($rHuge));

    $gifPixBombPath = $tmpDir . '/pixel_bomb.gif';
    file_put_contents($gifPixBombPath, makeMinimalGif(1920, 1080, 35)); // 72.5M pixels > 60M cap
    $rPixBomb = bannerValidateAndStore([], $gifPixBombPath);
    tCheck('GIF total-pixel-budget bomb (1920x1080x35 = 72.5M px) rejected',
        $rPixBomb['ok'] === false && $rPixBomb['code'] === 400, json_encode($rPixBomb));

    $webpPixBombPath = $tmpDir . '/pixel_bomb.webp';
    file_put_contents($webpPixBombPath, makeMinimalAnimatedWebp(1920, 1080, 35));
    $rWPixBomb = bannerValidateAndStore([], $webpPixBombPath);
    tCheck('WebP total-pixel-budget bomb (1920x1080x35 = 72.5M px) rejected',
        $rWPixBomb['ok'] === false && $rWPixBomb['code'] === 400, json_encode($rWPixBomb));

    // Fail-closed test when host has neither ext-imagick nor magick CLI
    $procStatus = bannerAnimationProcessorStatus();
    if (!$procStatus['available']) {
        $rNoProcGif = bannerValidateAndStore([], $gifOkPath);
        tCheck('fail-closed: animated GIF rejected (503) when no ImageMagick/Imagick installed',
            $rNoProcGif['ok'] === false && $rNoProcGif['code'] === 503, json_encode($rNoProcGif));

        $rNoProcWebp = bannerValidateAndStore([], $webpOkPath);
        tCheck('fail-closed: animated WebP rejected (503) when no ImageMagick/Imagick installed',
            $rNoProcWebp['ok'] === false && $rNoProcWebp['code'] === 503, json_encode($rNoProcWebp));
    } else {
        tCheck('server has live animation processor: ' . $procStatus['processor'], true);
    }

    // Controlled processor test proving animated GIF & animated WebP storage, post-verify, and cleanup
    $mockSanitizer = static function (string $src, string $dest, string $fmt): array {
        if ($fmt === 'gif') {
            file_put_contents($dest, makeMinimalGif(800, 200, 4));
        } else {
            file_put_contents($dest, makeMinimalAnimatedWebp(900, 250, 3));
        }
        return ['ok' => true, 'code' => 200, 'processor' => 'mock-sanitizer'];
    };

    $rStoreGif = bannerValidateAndStore([], $gifOkPath, $mockSanitizer);
    tCheck('animated GIF stored securely with randomized .gif filename & post-verified',
        $rStoreGif['ok'] === true
        && preg_match('/^[0-9a-f]{32}\.gif$/', (string) ($rStoreGif['filename'] ?? '')) === 1
        && $rStoreGif['animated'] === true
        && $rStoreGif['frames'] === 4
        && bannerStoredFileIsAnimated($rStoreGif['filename']) === true,
        json_encode($rStoreGif));
    if (!empty($rStoreGif['filename'])) {
        $storedToClean[] = $rStoreGif['filename'];
    }

    $rStoreWebp = bannerValidateAndStore([], $webpOkPath, $mockSanitizer);
    tCheck('animated WebP stored securely with randomized .webp filename & post-verified',
        $rStoreWebp['ok'] === true
        && preg_match('/^[0-9a-f]{32}\.webp$/', (string) ($rStoreWebp['filename'] ?? '')) === 1
        && $rStoreWebp['animated'] === true
        && $rStoreWebp['frames'] === 3
        && bannerStoredFileIsAnimated($rStoreWebp['filename']) === true,
        json_encode($rStoreWebp));
    if (!empty($rStoreWebp['filename'])) {
        $storedToClean[] = $rStoreWebp['filename'];
    }

    // Static PNG upload still works and re-encodes via GD
    $pngPath = $tmpDir . '/static_banner.png';
    if (makeMinimalPng(800, 200, $pngPath)) {
        $rPng = bannerValidateAndStore([], $pngPath);
        tCheck('static PNG (800x200) stored with randomized .png filename',
            $rPng['ok'] === true
            && preg_match('/^[0-9a-f]{32}\.png$/', (string) ($rPng['filename'] ?? '')) === 1
            && $rPng['animated'] === false
            && bannerStoredFileIsAnimated($rPng['filename']) === false,
            json_encode($rPng));
        if (!empty($rPng['filename'])) {
            $storedToClean[] = $rPng['filename'];
        }
    }

    // Path traversal checks
    tCheck('bannerResolveSafePath rejects traversal & non-hex filenames',
        bannerResolveSafePath('../.env') === null
        && bannerResolveSafePath('00000000000000000000000000000000.php') === null
        && bannerResolveSafePath('not-a-hash.gif') === null);

    // Delete stored test files and confirm removed
    foreach ($storedToClean as $fn) {
        bannerSafeDelete($fn);
        tCheck("bannerSafeDelete removes {$fn}", bannerResolveSafePath($fn) === null);
    }
    $storedToClean = [];

    // =========================================================================
    // 3. OAUTH 2.0 / OIDC CONFIG, CRYPTO VERIFICATION & FULL STATE MACHINE
    // =========================================================================
    tSection('OAuth config & redirect URI rules');

    putenv('APP_URL=http://localhost:8000');
    putenv('GOOGLE_OAUTH_CLIENT_ID=test-google-client.apps.googleusercontent.com');
    putenv('GOOGLE_OAUTH_CLIENT_SECRET=test-google-secret');
    putenv('MICROSOFT_OAUTH_CLIENT_ID=11111111-2222-3333-4444-555555555555');
    putenv('MICROSOFT_OAUTH_CLIENT_SECRET=test-ms-secret');
    putenv('MICROSOFT_OAUTH_TENANT=common');

    $gCfg = oauthProviderConfig('google');
    $mCfg = oauthProviderConfig('microsoft');

    tCheck('Google default redirect URI is clean & query-free',
        $gCfg['redirect_uri'] === 'http://localhost:8000/public/oauth-callback-google.php'
        && oauthValidateRedirectUri($gCfg['redirect_uri'], $gCfg) === true,
        $gCfg['redirect_uri']);
    tCheck('Microsoft default redirect URI is clean & query-free (Entra common-safe)',
        $mCfg['redirect_uri'] === 'http://localhost:8000/public/oauth-callback-microsoft.php'
        && oauthValidateRedirectUri($mCfg['redirect_uri'], $mCfg) === true,
        $mCfg['redirect_uri']);

    tSection('OIDC RS256 ID token cryptographic verification');

    $rsa = makeTestRsaKeypair('planify-test-k1', $tmpDir);
    $nonce = bin2hex(random_bytes(16));
    $now = time();

    $googleJwt = JWT::encode([
        'iss' => 'https://accounts.google.com',
        'aud' => $gCfg['client_id'],
        'sub' => 'google-sub-1001',
        'email' => 'alice.oauth@example.com',
        'email_verified' => true,
        'given_name' => 'Alice',
        'family_name' => 'Planner',
        'nonce' => $nonce,
        'iat' => $now - 5,
        'exp' => $now + 600,
    ], $rsa['privatePem'], 'RS256', $rsa['kid']);

    $gVer = oauthVerifyIdToken('google', $googleJwt, $gCfg, $nonce, $rsa['jwks']);
    tCheck('valid RS256 Google ID token verifies cleanly',
        $gVer['ok'] === true && $gVer['claims']['subject'] === 'google-sub-1001' && $gVer['claims']['email'] === 'alice.oauth@example.com',
        json_encode($gVer));

    $gBadNonce = oauthVerifyIdToken('google', $googleJwt, $gCfg, 'wrong-nonce', $rsa['jwks']);
    tCheck('Google ID token with wrong nonce is rejected', $gBadNonce['ok'] === false);

    $googleUnverifiedJwt = JWT::encode([
        'iss' => 'https://accounts.google.com',
        'aud' => $gCfg['client_id'],
        'sub' => 'google-sub-unverified',
        'email' => 'unverified@example.com',
        'email_verified' => false,
        'nonce' => $nonce,
        'iat' => $now - 5,
        'exp' => $now + 600,
    ], $rsa['privatePem'], 'RS256', $rsa['kid']);
    tCheck('Google ID token with email_verified=false is rejected',
        oauthVerifyIdToken('google', $googleUnverifiedJwt, $gCfg, $nonce, $rsa['jwks'])['ok'] === false);

    $msaTid = '9188040d-6c67-4c5b-b112-36a304b66dad';
    $orgTid = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
    $msPersonalJwt = JWT::encode([
        'iss' => "https://login.microsoftonline.com/{$msaTid}/v2.0",
        'aud' => $mCfg['client_id'],
        'tid' => $msaTid,
        'sub' => 'ms-sub-2001',
        'preferred_username' => 'bob.ms@outlook.com',
        'name' => 'Bob Entra',
        'nonce' => $nonce,
        'iat' => $now - 5,
        'exp' => $now + 600,
    ], $rsa['privatePem'], 'RS256', $rsa['kid']);

    $mVer = oauthVerifyIdToken('microsoft', $msPersonalJwt, $mCfg, $nonce, $rsa['jwks']);
    tCheck('valid RS256 Microsoft personal ID token verifies under tenant=common',
        $mVer['ok'] === true && $mVer['claims']['subject'] === 'ms-sub-2001' && $mVer['claims']['email'] === 'bob.ms@outlook.com',
        json_encode($mVer));

    $mOrgOnlyCfg = array_merge($mCfg, ['tenant' => 'organizations']);
    tCheck('Microsoft tenant=organizations rejects personal MSA tenant GUID',
        oauthVerifyIdToken('microsoft', $msPersonalJwt, $mOrgOnlyCfg, $nonce, $rsa['jwks'])['ok'] === false);

    $mSingleCfg = array_merge($mCfg, ['tenant' => $orgTid]);
    tCheck('Microsoft specific tenant GUID rejects mismatched tenant',
        oauthVerifyIdToken('microsoft', $msPersonalJwt, $mSingleCfg, $nonce, $rsa['jwks'])['ok'] === false);

    // =========================================================================
    // 4. FULL CALLBACK + REGISTRATION CONSENT + LINK/UNLINK + PASSWORD LOGIN
    // =========================================================================
    tSection('OAuth callback, explicit consent & account linking on disposable DB');

    tCheck('OAuth schema is ready on disposable test DB', oauthSchemaReady() === true);

    // Create a local password user first
    $pwUserId = addUser('Local', 'User', 'local_pw_user', 'localpw@example.com', 'StrongPass1!', 'normal', null);
    tCheck('password-based account created cleanly', is_numeric($pwUserId) && (int) $pwUserId > 0);
    $pwUserId = (int) $pwUserId;

    $mockTransportFor = static function (string $idToken): callable {
        return static function (string $method, string $url) use ($idToken): array {
            return ['ok' => true, 'status' => 200, 'body' => json_encode(['id_token' => $idToken]), 'error' => ''];
        };
    };

    // 4a. Unlinked Google user trying LOGIN must NEVER auto-register
    $_SESSION = [
        'oauth_state' => [
            'state' => 'state-login-unlinked',
            'nonce' => $nonce,
            'code_verifier' => 'verifier-123',
            'provider' => 'google',
            'intent' => 'login',
            'expires_at' => time() + 300,
        ],
    ];
    $resLoginUnlinked = handleOAuthCallback(
        ['provider' => 'google', 'state' => 'state-login-unlinked', 'code' => 'auth-code-1'],
        $mockTransportFor($googleJwt),
        $rsa['jwks']
    );
    tCheck('unlinked Google login refused (redirects to login.php, no user created)',
        $resLoginUnlinked['redirect'] === 'login.php'
        && str_contains((string) ($resLoginUnlinked['flash'][1] ?? ''), 'not registered')
        && findUserByEmail('alice.oauth@example.com') === null,
        json_encode($resLoginUnlinked));

    // 4b. Replaying the consumed state fails immediately
    $resReplay = handleOAuthCallback(
        ['provider' => 'google', 'state' => 'state-login-unlinked', 'code' => 'auth-code-1'],
        $mockTransportFor($googleJwt),
        $rsa['jwks']
    );
    tCheck('replayed single-use state is rejected',
        $resReplay['redirect'] === 'login.php' && ($resReplay['flash'][0] ?? '') === 'error',
        json_encode($resReplay));

    // 4c. Registering with Google email matching an existing local user NEVER auto-links
    $collisionJwt = JWT::encode([
        'iss' => 'https://accounts.google.com',
        'aud' => $gCfg['client_id'],
        'sub' => 'google-sub-collision',
        'email' => 'localpw@example.com',
        'email_verified' => true,
        'given_name' => 'Attacker',
        'family_name' => 'Test',
        'nonce' => $nonce,
        'iat' => $now - 5,
        'exp' => $now + 600,
    ], $rsa['privatePem'], 'RS256', $rsa['kid']);

    $_SESSION = [
        'oauth_state' => [
            'state' => 'state-reg-collision',
            'nonce' => $nonce,
            'code_verifier' => 'verifier-123',
            'provider' => 'google',
            'intent' => 'register',
            'expires_at' => time() + 300,
        ],
    ];
    $resCollision = handleOAuthCallback(
        ['provider' => 'google', 'state' => 'state-reg-collision', 'code' => 'auth-code-2'],
        $mockTransportFor($collisionJwt),
        $rsa['jwks']
    );
    tCheck('register callback refuses silent email auto-linking against existing local account',
        $resCollision['redirect'] === 'login.php'
        && findIdentityByProviderSubject('google', 'google-sub-collision') === null,
        json_encode($resCollision));

    // 4d. Registering brand-new Google account stages pending session & requires explicit consent
    $_SESSION = [
        'oauth_state' => [
            'state' => 'state-reg-new',
            'nonce' => $nonce,
            'code_verifier' => 'verifier-123',
            'provider' => 'google',
            'intent' => 'register',
            'expires_at' => time() + 300,
        ],
    ];
    $resRegNew = handleOAuthCallback(
        ['provider' => 'google', 'state' => 'state-reg-new', 'code' => 'auth-code-3'],
        $mockTransportFor($googleJwt),
        $rsa['jwks']
    );
    tCheck('register callback redirects to oauth-complete.php WITHOUT creating user automatically',
        $resRegNew['redirect'] === 'oauth-complete.php'
        && !empty($_SESSION['oauth_pending_registration'])
        && findUserByEmail('alice.oauth@example.com') === null,
        json_encode($resRegNew));

    // Complete registration with explicit Terms/Privacy acceptance
    $createdAlice = createOAuthUserWithIdentity(
        'Alice',
        'Planner',
        'alice_oauth',
        'alice.oauth@example.com',
        'google',
        'google-sub-1001',
        PLANIFY_LEGAL_VERSION
    );
    tCheck('explicit-consent OAuth registration creates NULL-password user + identity atomically',
        $createdAlice['ok'] === true && !empty($createdAlice['user']['id']),
        json_encode($createdAlice));
    $aliceId = (int) $createdAlice['user']['id'];

    $aliceRow = findUserByEmail('alice.oauth@example.com');
    tCheck('OAuth-only user has password_hash=NULL and recorded terms_accepted_at + privacy_version',
        $aliceRow !== null
        && $aliceRow['password_hash'] === null
        && !empty($aliceRow['terms_accepted_at'])
        && $aliceRow['privacy_version'] === PLANIFY_LEGAL_VERSION);

    // 4e. Linked Google user can now sign in cleanly
    $_SESSION = [
        'oauth_state' => [
            'state' => 'state-login-linked',
            'nonce' => $nonce,
            'code_verifier' => 'verifier-123',
            'provider' => 'google',
            'intent' => 'login',
            'expires_at' => time() + 300,
        ],
    ];
    $resLoginLinked = handleOAuthCallback(
        ['provider' => 'google', 'state' => 'state-login-linked', 'code' => 'auth-code-4'],
        $mockTransportFor($googleJwt),
        $rsa['jwks']
    );
    tCheck('linked Google account signs in and sets authenticated session',
        $resLoginLinked['redirect'] === 'index.php#dashboard'
        && (int) ($_SESSION['user_id'] ?? 0) === $aliceId,
        json_encode($resLoginLinked));

    // 4f. Cannot unlink sole sign-in method on OAuth-only account
    $resUnlinkSole = unlinkExternalIdentity($aliceId, 'google');
    tCheck('cannot unlink sole sign-in method from OAuth-only user (400)',
        $resUnlinkSole['ok'] === false && $resUnlinkSole['code'] === 400,
        json_encode($resUnlinkSole));

    // 4g. Link Microsoft as second provider onto Alice, then unlink Google, then block unlinking Microsoft
    $resLinkMs = linkExternalIdentity($aliceId, 'microsoft', 'ms-sub-2001', 'bob.ms@outlook.com');
    tCheck('linking Microsoft onto existing Google user succeeds', $resLinkMs['ok'] === true, json_encode($resLinkMs));

    $resHijack = linkExternalIdentity($pwUserId, 'microsoft', 'ms-sub-2001', 'bob.ms@outlook.com');
    tCheck('linking already-claimed Microsoft identity onto another user fails (409)',
        $resHijack['ok'] === false && $resHijack['code'] === 409, json_encode($resHijack));

    $resUnlinkG = unlinkExternalIdentity($aliceId, 'google');
    tCheck('unlinking Google succeeds once Microsoft is also linked', $resUnlinkG['ok'] === true, json_encode($resUnlinkG));

    $resUnlinkMsSole = unlinkExternalIdentity($aliceId, 'microsoft');
    tCheck('unlinking remaining sole Microsoft provider is blocked (400)',
        $resUnlinkMsSole['ok'] === false && $resUnlinkMsSole['code'] === 400, json_encode($resUnlinkMsSole));

    // 4h. Linked Microsoft account signs in cleanly via query-free callback (provider from session state)
    $_SESSION = [
        'oauth_state' => [
            'state' => 'state-ms-login',
            'nonce' => $nonce,
            'code_verifier' => 'verifier-ms',
            'provider' => 'microsoft',
            'intent' => 'login',
            'expires_at' => time() + 300,
        ],
    ];
    $resMsLogin = handleOAuthCallback(
        ['state' => 'state-ms-login', 'code' => 'ms-code-1'], // no ?provider in query!
        $mockTransportFor($msPersonalJwt),
        $rsa['jwks']
    );
    tCheck('linked Microsoft account signs in via query-free callback',
        $resMsLogin['redirect'] === 'index.php#dashboard'
        && (int) ($_SESSION['user_id'] ?? 0) === $aliceId,
        json_encode($resMsLogin));

    // 4i. Password-based user can link & unlink Google cleanly while keeping password login intact
    $resLinkPw = linkExternalIdentity($pwUserId, 'google', 'google-sub-pw-1', 'localpw@example.com');
    $resUnlinkPw = unlinkExternalIdentity($pwUserId, 'google');
    $pwRow = findUserByIdentity('local_pw_user');
    tCheck('password-based account links & unlinks Google cleanly and password_verify still works',
        $resLinkPw['ok'] === true
        && $resUnlinkPw['ok'] === true
        && is_array($pwRow)
        && password_verify('StrongPass1!', (string) $pwRow['password_hash']));

} finally {
    foreach ($storedToClean as $fn) {
        bannerSafeDelete($fn);
    }
    if (is_dir($tmpDir)) {
        foreach (glob($tmpDir . DIRECTORY_SEPARATOR . '*') ?: [] as $f) {
            @unlink($f);
        }
        @rmdir($tmpDir);
    }
}

echo "---\nTOTAL: pass={$pass} fail={$fail}\n";
exit($fail > 0 ? 1 : 0);
