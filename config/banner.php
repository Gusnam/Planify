<?php
/**
 * Planify Custom Profile Banner Validation & Storage Helper
 *
 * Security & Architecture Rules:
 *   - Stores validated static banners OUTSIDE public/ (`storage/uploads/banners/`).
 *   - Generates strictly randomized filenames (`32-hex-chars.<ext>`) — never uses original filenames.
 *   - Validates actual file contents via finfo + getimagesize() (never trusts browser MIME or extension).
 *   - Enforces size (<= 3 MB static), dimensions (600x150 .. 3840x2160), and max pixel count (<= 8,294,400).
 *   - Disallows SVG and active/script payloads.
 *   - Because local XAMPP PHP 8.2.12 ships with gd=NO and imagick=NO, animated GIF and animated WebP
 *     are explicitly rejected with a clear message rather than flattened or unsafely passed through.
 *     If ext-gd is enabled in another environment, static JPEG/PNG/WebP uploads are automatically
 *     re-encoded through GD to strip metadata/EXIF and trailing bytes.
 */

require_once __DIR__ . '/database.php';

const BANNER_MIN_WIDTH = 600;
const BANNER_MIN_HEIGHT = 150;
const BANNER_MAX_WIDTH = 3840;
const BANNER_MAX_HEIGHT = 2160;
const BANNER_MAX_PIXELS = 8294400; // 3840 * 2160
const BANNER_DEFAULT_MAX_STATIC_BYTES = 3145728; // 3 MB
const BANNER_HARD_CAP_BYTES = 10485760; // 10 MB absolute ceiling
const BANNER_FILENAME_REGEX = '/^[0-9a-f]{32}\.(jpg|png|webp)$/';

const BANNER_ALLOWED_STATIC_MIMES = [
    'image/jpeg' => ['ext' => 'jpg', 'imagetype' => IMAGETYPE_JPEG],
    'image/png'  => ['ext' => 'png', 'imagetype' => IMAGETYPE_PNG],
    'image/webp' => ['ext' => 'webp', 'imagetype' => IMAGETYPE_WEBP],
];

/**
 * Resolve maximum allowed static banner byte size from env (default 3 MB, capped at 10 MB).
 */
function bannerMaxBytes(): int {
    planifyLoadEnv();
    $envVal = planifyEnv('BANNER_MAX_STATIC_BYTES', (string) BANNER_DEFAULT_MAX_STATIC_BYTES);
    $bytes = is_numeric($envVal) ? (int) $envVal : BANNER_DEFAULT_MAX_STATIC_BYTES;
    if ($bytes < 65536) {
        $bytes = BANNER_DEFAULT_MAX_STATIC_BYTES;
    }
    return min($bytes, BANNER_HARD_CAP_BYTES);
}

/**
 * Resolve the out-of-webroot directory for banner uploads and ensure defensive .htaccess exists.
 */
function bannerStorageDir(): string {
    planifyLoadEnv();
    $repoRoot = realpath(dirname(__DIR__)) ?: dirname(__DIR__);
    $configured = trim((string) planifyEnv('BANNER_UPLOAD_DIR', 'storage/uploads/banners'));
    $configured = str_replace('\\', '/', $configured);

    // Block path traversal or storing inside public/
    if (
        $configured === ''
        || str_contains($configured, '..')
        || preg_match('#^/?public(/|$)#i', $configured) === 1
        || preg_match('#^([A-Za-z]:|/)#', $configured) === 1
    ) {
        $configured = 'storage/uploads/banners';
    }

    $fullDir = $repoRoot . DIRECTORY_SEPARATOR . str_replace('/', DIRECTORY_SEPARATOR, trim($configured, '/'));
    if (!is_dir($fullDir)) {
        @mkdir($fullDir, 0750, true);
    }

    // Drop a defensive Apache deny rule in storage/ so uploads can never be directly served or executed.
    $storageRoot = $repoRoot . DIRECTORY_SEPARATOR . 'storage';
    if (is_dir($storageRoot)) {
        $htaccess = $storageRoot . DIRECTORY_SEPARATOR . '.htaccess';
        if (!is_file($htaccess)) {
            @file_put_contents($htaccess, "Require all denied\nOptions -Indexes\n");
        }
    }

    return $fullDir;
}

/**
 * Check whether users.banner_path exists in the active database.
 */
function bannerSchemaReady(?PDO $cnx = null): bool {
    try {
        $cnx = $cnx ?? getCnx();
        $stmt = $cnx->query(
            "SELECT COUNT(*) FROM information_schema.COLUMNS
             WHERE TABLE_SCHEMA = DATABASE()
               AND TABLE_NAME = 'users'
               AND COLUMN_NAME = 'banner_path'"
        );
        return $stmt && (int) $stmt->fetchColumn() === 1;
    } catch (PDOException $e) {
        error_log('bannerSchemaReady failed: ' . $e->getMessage());
        return false;
    }
}

/**
 * Detect whether a WebP file contains animation flags/chunks (VP8X animation bit 0x02 or ANIM/ANMF chunks).
 */
function bannerIsAnimatedWebp(string $filePath): bool {
    $fh = @fopen($filePath, 'rb');
    if (!$fh) {
        return false;
    }
    $header = @fread($fh, 65536);
    fclose($fh);
    if (!is_string($header) || strlen($header) < 16) {
        return false;
    }
    if (substr($header, 0, 4) !== 'RIFF' || substr($header, 8, 4) !== 'WEBP') {
        return false;
    }
    // Extended WebP VP8X chunk: byte 20 contains feature flags; bit 1 (0x02) indicates animation.
    if (substr($header, 12, 4) === 'VP8X' && strlen($header) >= 21) {
        $flags = ord($header[20]);
        if (($flags & 0x02) !== 0) {
            return true;
        }
    }
    return str_contains($header, 'ANIM') || str_contains($header, 'ANMF');
}

/**
 * Check whether the uploaded bytes look like SVG, HTML, or PHP script content.
 */
function bannerContainsActiveMarkup(string $filePath): bool {
    $fh = @fopen($filePath, 'rb');
    if (!$fh) {
        return true;
    }
    $head = @fread($fh, 4096);
    fclose($fh);
    if (!is_string($head)) {
        return true;
    }
    $lower = strtolower($head);
    return str_contains($lower, '<?php')
        || str_contains($lower, '<svg')
        || str_contains($lower, '<script')
        || str_contains($lower, '<!doctype html');
}

/**
 * Validate an uploaded banner file and write it to out-of-webroot storage with a random filename.
 *
 * When $localTestPath is provided (CLI tests only), skips is_uploaded_file()/move_uploaded_file()
 * and copies from $localTestPath instead.
 */
function bannerValidateAndStore(array $fileInfo, ?string $localTestPath = null): array {
    $maxBytes = bannerMaxBytes();

    if ($localTestPath === null || PHP_SAPI !== 'cli') {
        $err = (int) ($fileInfo['error'] ?? UPLOAD_ERR_NO_FILE);
        if ($err === UPLOAD_ERR_INI_SIZE || $err === UPLOAD_ERR_FORM_SIZE) {
            return ['ok' => false, 'code' => 400, 'message' => 'Banner image exceeds the 3 MB maximum size.'];
        }
        if ($err !== UPLOAD_ERR_OK) {
            return ['ok' => false, 'code' => 400, 'message' => 'Please choose a banner image to upload.'];
        }
        $tmpPath = (string) ($fileInfo['tmp_name'] ?? '');
        if ($tmpPath === '' || !is_uploaded_file($tmpPath)) {
            return ['ok' => false, 'code' => 400, 'message' => 'Invalid file upload.'];
        }
    } else {
        $tmpPath = $localTestPath;
        if (!is_file($tmpPath) || !is_readable($tmpPath)) {
            return ['ok' => false, 'code' => 400, 'message' => 'Upload file could not be read.'];
        }
    }

    $size = @filesize($tmpPath);
    if ($size === false || $size <= 0) {
        return ['ok' => false, 'code' => 400, 'message' => 'Uploaded file is empty.'];
    }
    if ($size > $maxBytes) {
        $mb = round($maxBytes / 1048576, 1);
        return ['ok' => false, 'code' => 400, 'message' => "Banner image must be {$mb} MB or smaller."];
    }

    if (bannerContainsActiveMarkup($tmpPath)) {
        return ['ok' => false, 'code' => 400, 'message' => 'SVG, HTML, and script files are not allowed.'];
    }

    // Detect actual MIME type strictly from file bytes (never trust browser MIME or filename).
    $finfo = new finfo(FILEINFO_MIME_TYPE);
    $detectedMime = strtolower(trim((string) $finfo->file($tmpPath)));

    if ($detectedMime === 'image/gif') {
        return [
            'ok' => false,
            'code' => 400,
            'message' => 'Animated GIF banners are not enabled on this server yet (requires Imagick for safe frame sanitization). Please upload a static JPG, PNG, or WebP image.',
        ];
    }

    if (!isset(BANNER_ALLOWED_STATIC_MIMES[$detectedMime])) {
        return ['ok' => false, 'code' => 400, 'message' => 'Unsupported image format. Please upload a static JPG, PNG, or WebP image.'];
    }

    if ($detectedMime === 'image/webp' && bannerIsAnimatedWebp($tmpPath)) {
        return [
            'ok' => false,
            'code' => 400,
            'message' => 'Animated WebP banners are not enabled on this server yet (requires Imagick for safe frame sanitization). Please upload a static JPG, PNG, or WebP image.',
        ];
    }

    $meta = BANNER_ALLOWED_STATIC_MIMES[$detectedMime];
    $imgInfo = @getimagesize($tmpPath);
    if ($imgInfo === false || empty($imgInfo[0]) || empty($imgInfo[1])) {
        return ['ok' => false, 'code' => 400, 'message' => 'Uploaded file is not a valid readable image.'];
    }

    $width = (int) $imgInfo[0];
    $height = (int) $imgInfo[1];
    $imgType = (int) $imgInfo[2];

    if ($imgType !== $meta['imagetype']) {
        return ['ok' => false, 'code' => 400, 'message' => 'Image header does not match its detected file format.'];
    }

    if ($width < BANNER_MIN_WIDTH || $height < BANNER_MIN_HEIGHT) {
        return [
            'ok' => false,
            'code' => 400,
            'message' => 'Banner image is too small. Minimum dimensions are ' . BANNER_MIN_WIDTH . '×' . BANNER_MIN_HEIGHT . ' px (recommended 1600×400 px).',
        ];
    }

    if ($width > BANNER_MAX_WIDTH || $height > BANNER_MAX_HEIGHT || ($width * $height) > BANNER_MAX_PIXELS) {
        return [
            'ok' => false,
            'code' => 400,
            'message' => 'Banner image dimensions exceed the maximum allowed ' . BANNER_MAX_WIDTH . '×' . BANNER_MAX_HEIGHT . ' px limit.',
        ];
    }

    $dir = bannerStorageDir();
    $filename = bin2hex(random_bytes(16)) . '.' . $meta['ext'];
    $destPath = $dir . DIRECTORY_SEPARATOR . $filename;

    // If GD is available in the host PHP environment, re-encode static images to strip metadata/EXIF.
    $stored = false;
    if (extension_loaded('gd')) {
        $gdImg = null;
        if ($imgType === IMAGETYPE_JPEG && function_exists('imagecreatefromjpeg')) {
            $gdImg = @imagecreatefromjpeg($tmpPath);
            if ($gdImg) {
                $stored = @imagejpeg($gdImg, $destPath, 88);
                imagedestroy($gdImg);
            }
        } elseif ($imgType === IMAGETYPE_PNG && function_exists('imagecreatefrompng')) {
            $gdImg = @imagecreatefrompng($tmpPath);
            if ($gdImg) {
                imagesavealpha($gdImg, true);
                $stored = @imagepng($gdImg, $destPath, 6);
                imagedestroy($gdImg);
            }
        } elseif ($imgType === IMAGETYPE_WEBP && function_exists('imagecreatefromwebp') && function_exists('imagewebp')) {
            $gdImg = @imagecreatefromwebp($tmpPath);
            if ($gdImg) {
                imagesavealpha($gdImg, true);
                $stored = @imagewebp($gdImg, $destPath, 88);
                imagedestroy($gdImg);
            }
        }
    }

    if (!$stored) {
        $stored = $localTestPath === null
            ? @move_uploaded_file($tmpPath, $destPath)
            : @copy($tmpPath, $destPath);
    }

    if (!$stored || !is_file($destPath)) {
        return ['ok' => false, 'code' => 500, 'message' => 'Could not save banner image to storage.'];
    }

    @chmod($destPath, 0640);

    return [
        'ok' => true,
        'code' => 200,
        'filename' => $filename,
        'mime' => $detectedMime,
        'width' => $width,
        'height' => $height,
        'reencoded' => extension_loaded('gd'),
    ];
}

/**
 * Safely resolve a stored banner filename inside bannerStorageDir() — rejects any traversal.
 */
function bannerResolveSafePath(?string $filename): ?string {
    if (!is_string($filename) || preg_match(BANNER_FILENAME_REGEX, $filename) !== 1) {
        return null;
    }
    $dir = realpath(bannerStorageDir());
    if ($dir === false) {
        return null;
    }
    $candidate = realpath($dir . DIRECTORY_SEPARATOR . $filename);
    if ($candidate === false || !is_file($candidate)) {
        return null;
    }
    $prefix = rtrim($dir, '/\\') . DIRECTORY_SEPARATOR;
    if (!str_starts_with($candidate, $prefix)) {
        return null;
    }
    return $candidate;
}

/**
 * Delete a previously stored custom banner file safely.
 */
function bannerSafeDelete(?string $filename): void {
    $path = bannerResolveSafePath($filename);
    if ($path !== null) {
        @unlink($path);
    }
}
