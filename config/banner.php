<?php
/**
 * Planify Custom Profile Banner Validation, Sanitization & Storage Helper
 *
 * Security & Architecture Rules:
 *   - Stores validated banners OUTSIDE public/ (`storage/uploads/banners/`).
 *   - Generates strictly randomized filenames (`32-hex-chars.<ext>`) — never uses original filenames.
 *   - Validates actual file bytes via finfo + magic headers + getimagesize() (never trusts browser MIME/extension).
 *   - Blocks SVG, HTML, PHP, and active script payloads immediately.
 *   - Static JPEG/PNG/WebP: <= 3 MB (configurable, hard cap 10 MB), 600x150..3840x2160, <= 8,294,400 px.
 *     Automatically re-encoded when GD or ImageMagick is available to strip EXIF/metadata and trailing bytes.
 *   - Animated GIF & Animated WebP:
 *       1. Pre-decode binary structure inspection in pure PHP (GIF87a/89a block walker & WebP RIFF/VP8X/ANIM/ANMF parser)
 *          enforcing strict canvas dimensions (600x150..1920x1080), frame count (<= 120), total decoded pixel budget
 *          (<= 60,000,000 px across all frames), and file size (<= 5 MB, hard cap 10 MB) BEFORE any image decoder runs.
 *       2. Mandatory safe frame-preserving re-encoding + metadata stripping via `ext-imagick` (preferred) or
 *          ImageMagick 7 CLI (`magick`, invoked via proc_open argument array without shell, strict `-limit` resource caps,
 *          explicit `gif:`/`webp:` coder prefixes, `-coalesce`, `-strip`, wall-clock timeout).
 *       3. Post-reencode re-verification of output format, structure, dimensions, frame count, and byte size.
 *       4. FAIL-CLOSED: If neither `ext-imagick` nor ImageMagick 7 (`magick`) is available on the host,
 *          animated GIF and animated WebP uploads are strictly rejected — raw unverified animations are never stored.
 */

require_once __DIR__ . '/database.php';

const BANNER_MIN_WIDTH = 600;
const BANNER_MIN_HEIGHT = 150;
const BANNER_MAX_WIDTH = 3840;
const BANNER_MAX_HEIGHT = 2160;
const BANNER_MAX_PIXELS = 8294400; // 3840 * 2160

const BANNER_MAX_ANIMATED_WIDTH = 1920;
const BANNER_MAX_ANIMATED_HEIGHT = 1080;
const BANNER_DEFAULT_MAX_ANIMATED_FRAMES = 120;
const BANNER_HARD_MAX_ANIMATED_FRAMES = 150;
const BANNER_DEFAULT_MAX_ANIMATED_PIXELS = 60000000; // 60M total decoded pixels across all frames
const BANNER_HARD_MAX_ANIMATED_PIXELS = 80000000;

const BANNER_DEFAULT_MAX_STATIC_BYTES = 3145728;   // 3 MB
const BANNER_DEFAULT_MAX_ANIMATED_BYTES = 5242880; // 5 MB
const BANNER_HARD_CAP_BYTES = 10485760;            // 10 MB absolute ceiling
const BANNER_FILENAME_REGEX = '/^[0-9a-f]{32}\.(jpg|png|webp|gif)$/';

const BANNER_ALLOWED_STATIC_MIMES = [
    'image/jpeg' => ['ext' => 'jpg',  'imagetype' => IMAGETYPE_JPEG],
    'image/png'  => ['ext' => 'png',  'imagetype' => IMAGETYPE_PNG],
    'image/webp' => ['ext' => 'webp', 'imagetype' => IMAGETYPE_WEBP],
];

const BANNER_ALLOWED_SERVE_MIMES = [
    'image/jpeg' => ['ext' => 'jpg',  'imagetype' => IMAGETYPE_JPEG],
    'image/png'  => ['ext' => 'png',  'imagetype' => IMAGETYPE_PNG],
    'image/webp' => ['ext' => 'webp', 'imagetype' => IMAGETYPE_WEBP],
    'image/gif'  => ['ext' => 'gif',  'imagetype' => IMAGETYPE_GIF],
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
 * Resolve maximum allowed animated banner byte size from env (default 5 MB, capped at 10 MB).
 */
function bannerMaxAnimatedBytes(): int {
    planifyLoadEnv();
    $envVal = planifyEnv('BANNER_MAX_ANIMATED_BYTES', (string) BANNER_DEFAULT_MAX_ANIMATED_BYTES);
    $bytes = is_numeric($envVal) ? (int) $envVal : BANNER_DEFAULT_MAX_ANIMATED_BYTES;
    if ($bytes < 65536) {
        $bytes = BANNER_DEFAULT_MAX_ANIMATED_BYTES;
    }
    return min($bytes, BANNER_HARD_CAP_BYTES);
}

/**
 * Resolve maximum allowed animated frame count (default 120, hard cap 150).
 */
function bannerMaxAnimatedFrames(): int {
    planifyLoadEnv();
    $envVal = planifyEnv('BANNER_MAX_ANIMATED_FRAMES', (string) BANNER_DEFAULT_MAX_ANIMATED_FRAMES);
    $frames = is_numeric($envVal) ? (int) $envVal : BANNER_DEFAULT_MAX_ANIMATED_FRAMES;
    if ($frames < 2) {
        $frames = BANNER_DEFAULT_MAX_ANIMATED_FRAMES;
    }
    return min($frames, BANNER_HARD_MAX_ANIMATED_FRAMES);
}

/**
 * Resolve maximum allowed total decoded pixel budget across all frames (default 60M, hard cap 80M).
 */
function bannerMaxAnimatedTotalPixels(): int {
    planifyLoadEnv();
    $envVal = planifyEnv('BANNER_MAX_ANIMATED_TOTAL_PIXELS', (string) BANNER_DEFAULT_MAX_ANIMATED_PIXELS);
    $pixels = is_numeric($envVal) ? (int) $envVal : BANNER_DEFAULT_MAX_ANIMATED_PIXELS;
    if ($pixels < 1000000) {
        $pixels = BANNER_DEFAULT_MAX_ANIMATED_PIXELS;
    }
    return min($pixels, BANNER_HARD_MAX_ANIMATED_PIXELS);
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
 * Run a subprocess cleanly without a shell using an explicit argv array and a hard timeout.
 */
function bannerRunCommand(array $argv, int $timeoutSeconds = 12): array {
    if (!function_exists('proc_open')) {
        return ['ok' => false, 'code' => -1, 'stdout' => '', 'stderr' => 'proc_open is disabled.'];
    }

    $descriptors = [
        0 => ['pipe', 'r'],
        1 => ['pipe', 'w'],
        2 => ['pipe', 'w'],
    ];

    $proc = @proc_open($argv, $descriptors, $pipes, null, null, ['bypass_shell' => true]);
    if (!is_resource($proc)) {
        return ['ok' => false, 'code' => -1, 'stdout' => '', 'stderr' => 'Failed to start image processor.'];
    }

    fclose($pipes[0]);
    stream_set_blocking($pipes[1], false);
    stream_set_blocking($pipes[2], false);

    $stdout = '';
    $stderr = '';
    $deadline = microtime(true) + max(1, $timeoutSeconds);
    $timedOut = false;

    while (true) {
        $status = proc_get_status($proc);
        $chunkOut = stream_get_contents($pipes[1]);
        $chunkErr = stream_get_contents($pipes[2]);
        if (is_string($chunkOut) && strlen($stdout) < 131072) {
            $stdout .= substr($chunkOut, 0, 131072 - strlen($stdout));
        }
        if (is_string($chunkErr) && strlen($stderr) < 131072) {
            $stderr .= substr($chunkErr, 0, 131072 - strlen($stderr));
        }

        if (!$status['running']) {
            break;
        }
        if (microtime(true) >= $deadline) {
            $timedOut = true;
            @proc_terminate($proc);
            usleep(100000);
            $stAfter = proc_get_status($proc);
            if ($stAfter['running']) {
                @proc_terminate($proc, 9);
            }
            break;
        }
        usleep(20000);
    }

    // Drain any final bytes after process exit
    $tailOut = stream_get_contents($pipes[1]);
    $tailErr = stream_get_contents($pipes[2]);
    if (is_string($tailOut) && strlen($stdout) < 131072) {
        $stdout .= substr($tailOut, 0, 131072 - strlen($stdout));
    }
    if (is_string($tailErr) && strlen($stderr) < 131072) {
        $stderr .= substr($tailErr, 0, 131072 - strlen($stderr));
    }

    fclose($pipes[1]);
    fclose($pipes[2]);
    $exitCode = proc_close($proc);

    if ($timedOut) {
        return ['ok' => false, 'code' => 124, 'stdout' => $stdout, 'stderr' => 'Image processing timed out.'];
    }

    return [
        'ok' => ($exitCode === 0),
        'code' => $exitCode,
        'stdout' => $stdout,
        'stderr' => $stderr,
    ];
}

/**
 * Locate a verified ImageMagick 7 `magick` binary (supporting GIF + WEBP read/write).
 * Returns the executable path or null if unavailable.
 */
function bannerFindMagickBinary(bool $resetCache = false): ?string {
    static $cached = false;
    if ($cached !== false && !$resetCache) {
        return $cached;
    }

    planifyLoadEnv();
    $candidates = [];

    $configured = trim((string) planifyEnv('BANNER_MAGICK_BIN', ''));
    if ($configured !== '') {
        // Strict basename allowlist so env config cannot point to arbitrary executables
        if (preg_match('/^magick(\.exe)?$/i', basename($configured)) === 1 && is_file($configured)) {
            $candidates[] = $configured;
        }
    }

    if (DIRECTORY_SEPARATOR === '\\') {
        $programFiles = [
            getenv('ProgramFiles') ?: 'C:\\Program Files',
            getenv('ProgramFiles(x86)') ?: 'C:\\Program Files (x86)',
        ];
        foreach ($programFiles as $pf) {
            foreach (glob($pf . '\\ImageMagick*\\magick.exe') ?: [] as $match) {
                $candidates[] = $match;
            }
        }
        $pathEnv = (string) (getenv('PATH') ?: '');
        foreach (explode(';', $pathEnv) as $dir) {
            $dir = trim($dir, " \t\n\r\0\x0B\"");
            if ($dir !== '' && is_file($dir . '\\magick.exe')) {
                $candidates[] = $dir . '\\magick.exe';
            }
        }
    } else {
        foreach (['/usr/bin/magick', '/usr/local/bin/magick', '/opt/homebrew/bin/magick'] as $stdPath) {
            if (is_file($stdPath) && is_executable($stdPath)) {
                $candidates[] = $stdPath;
            }
        }
        $pathEnv = (string) (getenv('PATH') ?: '');
        foreach (explode(':', $pathEnv) as $dir) {
            $dir = trim($dir);
            if ($dir !== '' && is_file($dir . '/magick') && is_executable($dir . '/magick')) {
                $candidates[] = $dir . '/magick';
            }
        }
    }

    $candidates = array_values(array_unique($candidates));
    foreach ($candidates as $bin) {
        $ver = bannerRunCommand([$bin, '-version'], 5);
        if (!$ver['ok'] || stripos($ver['stdout'], 'ImageMagick 7.') === false) {
            continue;
        }
        $fmt = bannerRunCommand([$bin, '-list', 'format'], 5);
        if (
            $fmt['ok']
            && preg_match('/^\s*GIF\*?\s+GIF\s+rw/mi', $fmt['stdout']) === 1
            && preg_match('/^\s*WEBP\*?\s+WEBP\s+rw/mi', $fmt['stdout']) === 1
        ) {
            $cached = $bin;
            return $bin;
        }
    }

    $cached = null;
    return null;
}

/**
 * Inspect whether safe server-side animation processing (GIF + animated WebP re-encoding) is available.
 */
function bannerAnimationProcessorStatus(bool $resetCache = false): array {
    if (extension_loaded('imagick') && class_exists('Imagick')) {
        try {
            $gifFormats = Imagick::queryFormats('GIF');
            $webpFormats = Imagick::queryFormats('WEBP');
            if (!empty($gifFormats) && !empty($webpFormats)) {
                return [
                    'available' => true,
                    'processor' => 'imagick',
                    'binary' => null,
                    'missingRequirement' => null,
                ];
            }
        } catch (Throwable $e) {
            error_log('Imagick capability check failed: ' . $e->getMessage());
        }
    }

    $magickBin = bannerFindMagickBinary($resetCache);
    if ($magickBin !== null) {
        return [
            'available' => true,
            'processor' => 'magick-cli',
            'binary' => $magickBin,
            'missingRequirement' => null,
        ];
    }

    return [
        'available' => false,
        'processor' => null,
        'binary' => null,
        'missingRequirement' => 'Install PHP ext-imagick (with GIF & WebP delegates) or ImageMagick 7 (`magick` CLI, optionally pointed to via BANNER_MAGICK_BIN in .env) to enable secure animated GIF and animated WebP banners.',
    ];
}

/**
 * Return public capability metadata for the profile banner uploader UI.
 */
function bannerCapabilities(?PDO $cnx = null): array {
    $anim = bannerAnimationProcessorStatus();
    $gdInfo = (extension_loaded('gd') && function_exists('gd_info')) ? gd_info() : [];
    $staticReencode = $anim['available'] || (
        !empty($gdInfo['JPEG Support'])
        && !empty($gdInfo['PNG Support'])
        && !empty($gdInfo['WebP Support'])
    );

    return [
        'schemaReady' => bannerSchemaReady($cnx),
        'static' => [
            'enabled' => true,
            'reencode' => $staticReencode,
            'maxBytes' => bannerMaxBytes(),
            'minWidth' => BANNER_MIN_WIDTH,
            'minHeight' => BANNER_MIN_HEIGHT,
            'maxWidth' => BANNER_MAX_WIDTH,
            'maxHeight' => BANNER_MAX_HEIGHT,
            'mimes' => array_keys(BANNER_ALLOWED_STATIC_MIMES),
        ],
        'animated' => [
            'enabled' => $anim['available'],
            'processor' => $anim['processor'],
            'maxBytes' => bannerMaxAnimatedBytes(),
            'minWidth' => BANNER_MIN_WIDTH,
            'minHeight' => BANNER_MIN_HEIGHT,
            'maxWidth' => BANNER_MAX_ANIMATED_WIDTH,
            'maxHeight' => BANNER_MAX_ANIMATED_HEIGHT,
            'maxFrames' => bannerMaxAnimatedFrames(),
            'maxTotalPixels' => bannerMaxAnimatedTotalPixels(),
            'mimes' => ['image/gif', 'image/webp'],
            'missingRequirement' => $anim['missingRequirement'],
        ],
    ];
}

/**
 * Pre-decode binary inspection of a GIF87a/GIF89a stream without decompressing pixel buffers.
 * Enforces structure integrity, canvas dimensions, and frame count cap BEFORE calling any decoder.
 */
function bannerInspectGif(string $filePath, ?int $maxFrames = null): array {
    $maxFrames = $maxFrames ?? bannerMaxAnimatedFrames();
    $data = @file_get_contents($filePath);
    if (!is_string($data) || strlen($data) < 14) {
        return ['ok' => false, 'reason' => 'malformed', 'message' => 'GIF file is incomplete or unreadable.'];
    }

    $len = strlen($data);
    $sig = substr($data, 0, 6);
    if ($sig !== 'GIF87a' && $sig !== 'GIF89a') {
        return ['ok' => false, 'reason' => 'malformed', 'message' => 'File does not have a valid GIF header.'];
    }

    $lsd = unpack('vwidth/vheight/Cpacked/Cbg/Caspect', substr($data, 6, 7));
    $width = (int) $lsd['width'];
    $height = (int) $lsd['height'];
    if ($width <= 0 || $height <= 0) {
        return ['ok' => false, 'reason' => 'malformed', 'message' => 'GIF has invalid canvas dimensions.'];
    }

    $pos = 13;
    if (($lsd['packed'] & 0x80) !== 0) {
        $gctSize = 3 * (1 << (($lsd['packed'] & 0x07) + 1));
        $pos += $gctSize;
        if ($pos > $len) {
            return ['ok' => false, 'reason' => 'malformed', 'message' => 'GIF global color table is truncated.'];
        }
    }

    $frames = 0;
    $effWidth = $width;
    $effHeight = $height;
    $totalDelayCs = 0;
    $pendingDelayCs = 0;
    $zeroPadRuns = 0;
    $sawTrailer = false;

    while ($pos < $len) {
        $introducer = ord($data[$pos]);
        $pos++;

        if ($introducer === 0x3B) {
            $sawTrailer = true;
            break;
        }

        if ($introducer === 0x00) {
            $zeroPadRuns++;
            if ($zeroPadRuns > 64) {
                return ['ok' => false, 'reason' => 'malformed', 'message' => 'GIF contains unexpected trailing padding.'];
            }
            continue;
        }

        if ($introducer === 0x21) {
            // Extension block
            if ($pos >= $len) {
                return ['ok' => false, 'reason' => 'malformed', 'message' => 'GIF extension block is truncated.'];
            }
            $label = ord($data[$pos]);
            $pos++;

            if ($label === 0xF9) {
                // Graphic Control Extension
                if ($pos >= $len) {
                    return ['ok' => false, 'reason' => 'malformed', 'message' => 'GIF graphic control extension is truncated.'];
                }
                $subLen = ord($data[$pos]);
                $pos++;
                if ($subLen === 4 && ($pos + 4) <= $len) {
                    $gce = unpack('Cflags/vdelay/Ctrans', substr($data, $pos, 4));
                    $pendingDelayCs = max(2, (int) $gce['delay']);
                    $pos += 4;
                    if ($pos >= $len || ord($data[$pos]) !== 0x00) {
                        return ['ok' => false, 'reason' => 'malformed', 'message' => 'GIF graphic control extension is unterminated.'];
                    }
                    $pos++;
                    continue;
                }
                // Fallback generic sub-block walk if non-standard GCE size
                $pos--;
            }

            // Skip sub-blocks safely
            while ($pos < $len) {
                $subLen = ord($data[$pos]);
                $pos++;
                if ($subLen === 0) {
                    break;
                }
                $pos += $subLen;
                if ($pos > $len) {
                    return ['ok' => false, 'reason' => 'malformed', 'message' => 'GIF extension sub-block is truncated.'];
                }
            }
            continue;
        }

        if ($introducer === 0x2C) {
            // Image Descriptor (1 frame)
            if (($pos + 9) > $len) {
                return ['ok' => false, 'reason' => 'malformed', 'message' => 'GIF frame header is truncated.'];
            }
            $img = unpack('vleft/vtop/vfw/vfh/Cpacked', substr($data, $pos, 9));
            $pos += 9;

            if ($img['fw'] <= 0 || $img['fh'] <= 0) {
                return ['ok' => false, 'reason' => 'malformed', 'message' => 'GIF frame has invalid dimensions.'];
            }

            $effWidth = max($effWidth, (int) $img['left'] + (int) $img['fw']);
            $effHeight = max($effHeight, (int) $img['top'] + (int) $img['fh']);

            $frames++;
            $totalDelayCs += ($pendingDelayCs > 0 ? $pendingDelayCs : 10);
            $pendingDelayCs = 0;

            if ($frames > $maxFrames) {
                return [
                    'ok' => false,
                    'reason' => 'too_many_frames',
                    'frames' => $frames,
                    'message' => "Animated GIF exceeds the maximum allowed {$maxFrames} frames.",
                ];
            }

            if (($img['packed'] & 0x80) !== 0) {
                $lctSize = 3 * (1 << (($img['packed'] & 0x07) + 1));
                $pos += $lctSize;
                if ($pos > $len) {
                    return ['ok' => false, 'reason' => 'malformed', 'message' => 'GIF local color table is truncated.'];
                }
            }

            // LZW minimum code size byte
            if ($pos >= $len) {
                return ['ok' => false, 'reason' => 'malformed', 'message' => 'GIF LZW image data is truncated.'];
            }
            $lzwMinCode = ord($data[$pos]);
            $pos++;
            if ($lzwMinCode < 2 || $lzwMinCode > 12) {
                return ['ok' => false, 'reason' => 'malformed', 'message' => 'GIF contains an invalid LZW code size.'];
            }

            // Walk LZW data sub-blocks without decompressing
            $terminated = false;
            while ($pos < $len) {
                $subLen = ord($data[$pos]);
                $pos++;
                if ($subLen === 0) {
                    $terminated = true;
                    break;
                }
                $pos += $subLen;
                if ($pos > $len) {
                    return ['ok' => false, 'reason' => 'malformed', 'message' => 'GIF image data sub-block is truncated.'];
                }
            }
            if (!$terminated) {
                return ['ok' => false, 'reason' => 'malformed', 'message' => 'GIF frame data is unterminated.'];
            }
            continue;
        }

        return ['ok' => false, 'reason' => 'malformed', 'message' => 'GIF contains an unrecognized or corrupt block structure.'];
    }

    if ($frames < 1 || !$sawTrailer) {
        return ['ok' => false, 'reason' => 'malformed', 'message' => 'GIF is incomplete or contains no readable frames.'];
    }

    return [
        'ok' => true,
        'width' => $effWidth,
        'height' => $effHeight,
        'frames' => $frames,
        'is_animated' => ($frames > 1),
        'duration_ms' => $totalDelayCs * 10,
        'total_pixels' => $effWidth * $effHeight * $frames,
    ];
}

/**
 * Pre-decode RIFF/VP8X/ANIM/ANMF binary inspection of a WebP file without decompressing frames.
 */
function bannerInspectWebp(string $filePath, ?int $maxFrames = null): array {
    $maxFrames = $maxFrames ?? bannerMaxAnimatedFrames();
    $data = @file_get_contents($filePath);
    if (!is_string($data) || strlen($data) < 20) {
        return ['ok' => false, 'reason' => 'malformed', 'message' => 'WebP file is incomplete or unreadable.'];
    }

    $fileLen = strlen($data);
    if (substr($data, 0, 4) !== 'RIFF' || substr($data, 8, 4) !== 'WEBP') {
        return ['ok' => false, 'reason' => 'malformed', 'message' => 'File does not have a valid WebP RIFF header.'];
    }

    $riffSize = unpack('Vsize', substr($data, 4, 4))['size'];
    $riffEnd = 8 + $riffSize;
    if ($riffSize < 12 || $riffEnd > $fileLen) {
        return ['ok' => false, 'reason' => 'malformed', 'message' => 'WebP RIFF container size is invalid or truncated.'];
    }
    if (($fileLen - $riffEnd) > 16) {
        return ['ok' => false, 'reason' => 'malformed', 'message' => 'WebP file contains unexpected trailing payload bytes.'];
    }

    $pos = 12;
    $hasVp8x = false;
    $hasAnimationFlag = false;
    $hasAnimChunk = false;
    $hasStaticBitstream = false;
    $canvasWidth = 0;
    $canvasHeight = 0;
    $anmfCount = 0;
    $totalDurationMs = 0;
    $chunkCount = 0;

    while ($pos < $riffEnd) {
        if (($pos + 8) > $riffEnd) {
            return ['ok' => false, 'reason' => 'malformed', 'message' => 'WebP chunk header is truncated.'];
        }
        $chunkCount++;
        if ($chunkCount > 512) {
            return ['ok' => false, 'reason' => 'malformed', 'message' => 'WebP contains too many container chunks.'];
        }

        $fourcc = substr($data, $pos, 4);
        $chunkSize = unpack('Vsize', substr($data, $pos + 4, 4))['size'];
        $dataStart = $pos + 8;
        $dataEnd = $dataStart + $chunkSize;
        if ($dataEnd > $riffEnd) {
            return ['ok' => false, 'reason' => 'malformed', 'message' => "WebP chunk '{$fourcc}' exceeds container bounds."];
        }

        if ($fourcc === 'VP8X') {
            if ($chunkSize < 10) {
                return ['ok' => false, 'reason' => 'malformed', 'message' => 'WebP VP8X header is invalid.'];
            }
            $hasVp8x = true;
            $flags = ord($data[$dataStart]);
            $hasAnimationFlag = (($flags & 0x02) !== 0);
            $canvasWidth = 1 + (ord($data[$dataStart + 4]) | (ord($data[$dataStart + 5]) << 8) | (ord($data[$dataStart + 6]) << 16));
            $canvasHeight = 1 + (ord($data[$dataStart + 7]) | (ord($data[$dataStart + 8]) << 8) | (ord($data[$dataStart + 9]) << 16));
        } elseif ($fourcc === 'ANIM') {
            if ($chunkSize < 6) {
                return ['ok' => false, 'reason' => 'malformed', 'message' => 'WebP ANIM chunk is invalid.'];
            }
            $hasAnimChunk = true;
        } elseif ($fourcc === 'ANMF') {
            if ($chunkSize < 16) {
                return ['ok' => false, 'reason' => 'malformed', 'message' => 'WebP ANMF frame chunk is invalid.'];
            }
            $anmfCount++;
            if ($anmfCount > $maxFrames) {
                return [
                    'ok' => false,
                    'reason' => 'too_many_frames',
                    'frames' => $anmfCount,
                    'message' => "Animated WebP exceeds the maximum allowed {$maxFrames} frames.",
                ];
            }
            $fx = 2 * (ord($data[$dataStart]) | (ord($data[$dataStart + 1]) << 8) | (ord($data[$dataStart + 2]) << 16));
            $fy = 2 * (ord($data[$dataStart + 3]) | (ord($data[$dataStart + 4]) << 8) | (ord($data[$dataStart + 5]) << 16));
            $fw = 1 + (ord($data[$dataStart + 6]) | (ord($data[$dataStart + 7]) << 8) | (ord($data[$dataStart + 8]) << 16));
            $fh = 1 + (ord($data[$dataStart + 9]) | (ord($data[$dataStart + 10]) << 8) | (ord($data[$dataStart + 11]) << 16));
            $dur = ord($data[$dataStart + 12]) | (ord($data[$dataStart + 13]) << 8) | (ord($data[$dataStart + 14]) << 16);
            $totalDurationMs += max(20, $dur);

            if ($canvasWidth > 0 && $canvasHeight > 0 && (($fx + $fw) > $canvasWidth || ($fy + $fh) > $canvasHeight)) {
                return ['ok' => false, 'reason' => 'malformed', 'message' => 'Animated WebP frame exceeds declared canvas bounds.'];
            }
        } elseif ($fourcc === 'VP8 ' || $fourcc === 'VP8L') {
            $hasStaticBitstream = true;
        }

        $pos = $dataEnd + ($chunkSize & 1);
    }

    $isAnimated = ($hasAnimationFlag || $hasAnimChunk || $anmfCount > 0);
    if ($isAnimated) {
        if (!$hasVp8x || !$hasAnimationFlag || !$hasAnimChunk || $anmfCount < 1 || $canvasWidth <= 0 || $canvasHeight <= 0) {
            return ['ok' => false, 'reason' => 'malformed', 'message' => 'Animated WebP structure is incomplete or malformed.'];
        }
        return [
            'ok' => true,
            'width' => $canvasWidth,
            'height' => $canvasHeight,
            'frames' => $anmfCount,
            'is_animated' => ($anmfCount > 1),
            'duration_ms' => $totalDurationMs,
            'total_pixels' => $canvasWidth * $canvasHeight * $anmfCount,
        ];
    }

    if (!$hasStaticBitstream) {
        return ['ok' => false, 'reason' => 'malformed', 'message' => 'WebP file does not contain valid image data.'];
    }

    return [
        'ok' => true,
        'width' => $canvasWidth,
        'height' => $canvasHeight,
        'frames' => 1,
        'is_animated' => false,
        'duration_ms' => 0,
        'total_pixels' => 0,
    ];
}

/**
 * Detect whether a WebP file contains animation flags/chunks (VP8X animation bit 0x02 or ANIM/ANMF chunks).
 */
function bannerIsAnimatedWebp(string $filePath): bool {
    $info = bannerInspectWebp($filePath, BANNER_HARD_MAX_ANIMATED_FRAMES + 1);
    if ($info['ok']) {
        return !empty($info['is_animated']);
    }
    // Fallback quick scan if file failed frame-count cap (still clearly animated)
    if (($info['reason'] ?? '') === 'too_many_frames') {
        return true;
    }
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
    if (substr($header, 12, 4) === 'VP8X' && strlen($header) >= 21 && (ord($header[20]) & 0x02) !== 0) {
        return true;
    }
    return str_contains($header, 'ANIM') || str_contains($header, 'ANMF');
}

/**
 * Determine whether a stored banner filename is an animated GIF or animated WebP.
 */
function bannerStoredFileIsAnimated(?string $filename): bool {
    $path = bannerResolveSafePath($filename);
    if ($path === null) {
        return false;
    }
    $ext = strtolower(pathinfo($path, PATHINFO_EXTENSION));
    if ($ext === 'gif') {
        $info = bannerInspectGif($path, BANNER_HARD_MAX_ANIMATED_FRAMES);
        return !empty($info['ok']) && !empty($info['is_animated']);
    }
    if ($ext === 'webp') {
        $info = bannerInspectWebp($path, BANNER_HARD_MAX_ANIMATED_FRAMES);
        return !empty($info['ok']) && !empty($info['is_animated']);
    }
    return false;
}

/**
 * Check whether the uploaded file header contains SVG, HTML, or PHP script content.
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
        || str_contains($lower, '<!doctype html')
        || str_contains($lower, '<html');
}

/**
 * Verify file magic bytes match the finfo-detected MIME type.
 */
function bannerVerifyMagicBytes(string $filePath, string $mime): bool {
    $fh = @fopen($filePath, 'rb');
    if (!$fh) {
        return false;
    }
    $head = @fread($fh, 16);
    fclose($fh);
    if (!is_string($head)) {
        return false;
    }
    return match ($mime) {
        'image/jpeg' => strlen($head) >= 3 && substr($head, 0, 3) === "\xFF\xD8\xFF",
        'image/png'  => strlen($head) >= 8 && substr($head, 0, 8) === "\x89PNG\r\n\x1A\n",
        'image/gif'  => strlen($head) >= 6 && (substr($head, 0, 6) === 'GIF87a' || substr($head, 0, 6) === 'GIF89a'),
        'image/webp' => strlen($head) >= 12 && substr($head, 0, 4) === 'RIFF' && substr($head, 8, 4) === 'WEBP',
        default      => false,
    };
}

/**
 * Safely decode, strip metadata/comments, validate frame/pixel budgets, and re-encode
 * an animated GIF or animated WebP using ext-imagick or ImageMagick 7 CLI (`magick`).
 *
 * Fail-closed: returns ok=false whenever no safe animation processor is available.
 */
function bannerReencodeAnimated(
    string $srcPath,
    string $destPath,
    string $format,
    int $maxFrames,
    int $maxTotalPixels,
    ?callable $processorOverride = null
): array {
    if (!in_array($format, ['gif', 'webp'], true)) {
        return ['ok' => false, 'code' => 400, 'message' => 'Unsupported animated banner format.'];
    }

    if ($processorOverride !== null && PHP_SAPI === 'cli') {
        return $processorOverride($srcPath, $destPath, $format, $maxFrames, $maxTotalPixels);
    }

    $status = bannerAnimationProcessorStatus();
    if (!$status['available']) {
        $label = $format === 'gif' ? 'Animated GIF' : 'Animated WebP';
        return [
            'ok' => false,
            'code' => 503,
            'message' => "{$label} banners require ext-imagick or ImageMagick 7 (`magick`) on the server for safe frame sanitization. Please install ImageMagick or upload a static JPG, PNG, or WebP image.",
        ];
    }

    // ---- Path A: PHP ext-imagick (native, resource-capped) ----
    if ($status['processor'] === 'imagick' && class_exists('Imagick')) {
        $img = null;
        $coalesced = null;
        try {
            Imagick::setResourceLimit(Imagick::RESOURCETYPE_MEMORY, 128 * 1024 * 1024);
            Imagick::setResourceLimit(Imagick::RESOURCETYPE_MAP, 128 * 1024 * 1024);
            Imagick::setResourceLimit(Imagick::RESOURCETYPE_DISK, 256 * 1024 * 1024);
            Imagick::setResourceLimit(Imagick::RESOURCETYPE_AREA, $maxTotalPixels);
            if (defined('Imagick::RESOURCETYPE_WIDTH')) {
                Imagick::setResourceLimit(Imagick::RESOURCETYPE_WIDTH, BANNER_MAX_ANIMATED_WIDTH);
            }
            if (defined('Imagick::RESOURCETYPE_HEIGHT')) {
                Imagick::setResourceLimit(Imagick::RESOURCETYPE_HEIGHT, BANNER_MAX_ANIMATED_HEIGHT);
            }
            if (defined('Imagick::RESOURCETYPE_TIME')) {
                Imagick::setResourceLimit(Imagick::RESOURCETYPE_TIME, 10);
            }

            $img = new Imagick();
            // Explicit coder prefix prevents SVG/MVG/HTTP/LABEL delegation
            $img->readImage($format . ':' . $srcPath);

            $frameCount = $img->getNumberImages();
            if ($frameCount < 1 || $frameCount > $maxFrames) {
                return ['ok' => false, 'code' => 400, 'message' => "Animated banner exceeds the maximum allowed {$maxFrames} frames."];
            }

            $coalesced = $img->coalesceImages();
            $coalesced->resetIterator();

            $w = 0;
            $h = 0;
            $decodedFrames = 0;
            foreach ($coalesced as $frame) {
                $decodedFrames++;
                if ($decodedFrames > $maxFrames) {
                    return ['ok' => false, 'code' => 400, 'message' => "Animated banner exceeds the maximum allowed {$maxFrames} frames."];
                }
                $fw = $frame->getImageWidth();
                $fh = $frame->getImageHeight();
                $w = max($w, $fw);
                $h = max($h, $fh);
                if ($fw < BANNER_MIN_WIDTH || $fh < BANNER_MIN_HEIGHT || $fw > BANNER_MAX_ANIMATED_WIDTH || $fh > BANNER_MAX_ANIMATED_HEIGHT) {
                    return ['ok' => false, 'code' => 400, 'message' => 'Animated banner dimensions must be between ' . BANNER_MIN_WIDTH . '×' . BANNER_MIN_HEIGHT . ' and ' . BANNER_MAX_ANIMATED_WIDTH . '×' . BANNER_MAX_ANIMATED_HEIGHT . ' px.'];
                }
                if (($w * $h * $decodedFrames) > $maxTotalPixels) {
                    return ['ok' => false, 'code' => 400, 'message' => 'Animated banner exceeds the maximum decoded pixel budget. Try fewer frames or smaller dimensions.'];
                }
                // Strip ALL metadata, comments, EXIF, XMP, ICC profiles from every frame
                $frame->stripImage();
                if ($frame->getImageDelay() < 2) {
                    $frame->setImageDelay(2);
                }
                $frame->setImageFormat($format);
                if ($format === 'webp') {
                    $frame->setImageCompressionQuality(82);
                }
            }

            $out = $format === 'gif' ? $coalesced->optimizeImageLayers() : $coalesced;
            $written = $out->writeImages($format . ':' . $destPath, true);
            if (!$written || !is_file($destPath)) {
                return ['ok' => false, 'code' => 500, 'message' => 'Could not safely re-encode animated banner.'];
            }

            return [
                'ok' => true,
                'code' => 200,
                'processor' => 'imagick',
                'width' => $w,
                'height' => $h,
                'frames' => $decodedFrames,
            ];
        } catch (Throwable $e) {
            error_log("bannerReencodeAnimated (imagick/{$format}) failed: " . $e->getMessage());
            @unlink($destPath);
            return ['ok' => false, 'code' => 400, 'message' => 'Animated banner could not be safely processed. Please ensure it is a valid GIF or WebP file within limits.'];
        } finally {
            if ($coalesced instanceof Imagick) {
                $coalesced->clear();
                $coalesced->destroy();
            }
            if ($img instanceof Imagick) {
                $img->clear();
                $img->destroy();
            }
        }
    }

    // ---- Path B: ImageMagick 7 CLI (`magick`) via shell-free proc_open argv ----
    $magickBin = $status['binary'];
    if (!is_string($magickBin) || $magickBin === '') {
        return ['ok' => false, 'code' => 503, 'message' => 'Animated banner processor is unavailable on this server.'];
    }

    // Stage input to a clean random temporary path so no metacharacters exist in the filename
    $stagedInput = rtrim(sys_get_temp_dir(), '/\\') . DIRECTORY_SEPARATOR . 'planify_anim_' . bin2hex(random_bytes(12)) . '.' . $format;
    if (!@copy($srcPath, $stagedInput)) {
        return ['ok' => false, 'code' => 500, 'message' => 'Could not prepare animated banner for processing.'];
    }

    try {
        $areaMp = max(1, (int) ceil($maxTotalPixels / 1000000));
        $argv = [
            $magickBin,
            '-limit', 'memory', '128MiB',
            '-limit', 'map', '128MiB',
            '-limit', 'disk', '256MiB',
            '-limit', 'area', $areaMp . 'MP',
            '-limit', 'width', (string) BANNER_MAX_ANIMATED_WIDTH,
            '-limit', 'height', (string) BANNER_MAX_ANIMATED_HEIGHT,
            '-limit', 'time', '10',
            $format . ':' . $stagedInput,
            '-coalesce',
            '-strip',
        ];
        if ($format === 'gif') {
            $argv[] = '-layers';
            $argv[] = 'Optimize';
        } else {
            $argv[] = '-quality';
            $argv[] = '82';
            $argv[] = '-define';
            $argv[] = 'webp:lossless=false';
        }
        $argv[] = $format . ':' . $destPath;

        $res = bannerRunCommand($argv, 12);
        if (!$res['ok'] || !is_file($destPath)) {
            error_log("bannerReencodeAnimated (magick-cli/{$format}) failed (rc={$res['code']}): " . trim($res['stderr']));
            @unlink($destPath);
            $msg = $res['code'] === 124
                ? 'Animated banner processing timed out. Try fewer frames or smaller dimensions.'
                : 'Animated banner could not be safely processed. Please ensure it is a valid GIF or WebP file within limits.';
            return ['ok' => false, 'code' => 400, 'message' => $msg];
        }

        return [
            'ok' => true,
            'code' => 200,
            'processor' => 'magick-cli',
        ];
    } finally {
        @unlink($stagedInput);
    }
}

/**
 * Re-encode a static JPG, PNG, or WebP banner through GD or ImageMagick to strip EXIF/metadata
 * and trailing bytes when a host processor is available.
 */
function bannerReencodeStatic(string $srcPath, string $destPath, int $imgType): bool {
    if (extension_loaded('gd')) {
        $gdImg = null;
        $ok = false;
        if ($imgType === IMAGETYPE_JPEG && function_exists('imagecreatefromjpeg') && function_exists('imagejpeg')) {
            $gdImg = @imagecreatefromjpeg($srcPath);
            if ($gdImg) {
                $ok = @imagejpeg($gdImg, $destPath, 88);
            }
        } elseif ($imgType === IMAGETYPE_PNG && function_exists('imagecreatefrompng') && function_exists('imagepng')) {
            $gdImg = @imagecreatefrompng($srcPath);
            if ($gdImg) {
                imagesavealpha($gdImg, true);
                $ok = @imagepng($gdImg, $destPath, 6);
            }
        } elseif ($imgType === IMAGETYPE_WEBP && function_exists('imagecreatefromwebp') && function_exists('imagewebp')) {
            $gdImg = @imagecreatefromwebp($srcPath);
            if ($gdImg) {
                imagesavealpha($gdImg, true);
                $ok = @imagewebp($gdImg, $destPath, 88);
            }
        }
        unset($gdImg);
        if ($ok && is_file($destPath) && filesize($destPath) > 0) {
            return true;
        }
        @unlink($destPath);
    }

    // Fallback static sanitization via ImageMagick 7 CLI if present (strips EXIF/XMP/trailing payloads)
    $magickBin = bannerFindMagickBinary();
    if ($magickBin !== null) {
        $fmt = match ($imgType) {
            IMAGETYPE_JPEG => 'jpeg',
            IMAGETYPE_PNG  => 'png',
            IMAGETYPE_WEBP => 'webp',
            default        => null,
        };
        if ($fmt !== null) {
            $staged = rtrim(sys_get_temp_dir(), '/\\') . DIRECTORY_SEPARATOR . 'planify_static_' . bin2hex(random_bytes(10)) . '.' . ($fmt === 'jpeg' ? 'jpg' : $fmt);
            if (@copy($srcPath, $staged)) {
                try {
                    $argv = [
                        $magickBin,
                        '-limit', 'memory', '128MiB',
                        '-limit', 'map', '128MiB',
                        '-limit', 'disk', '256MiB',
                        '-limit', 'width', (string) BANNER_MAX_WIDTH,
                        '-limit', 'height', (string) BANNER_MAX_HEIGHT,
                        '-limit', 'time', '8',
                        $fmt . ':' . $staged,
                        '-strip',
                    ];
                    if ($fmt === 'jpeg' || $fmt === 'webp') {
                        $argv[] = '-quality';
                        $argv[] = '88';
                    }
                    $argv[] = $fmt . ':' . $destPath;
                    $res = bannerRunCommand($argv, 10);
                    if ($res['ok'] && is_file($destPath) && filesize($destPath) > 0) {
                        return true;
                    }
                    @unlink($destPath);
                } finally {
                    @unlink($staged);
                }
            }
        }
    }

    return false;
}

/**
 * Validate an uploaded banner file (static JPG/PNG/WebP OR animated GIF/WebP)
 * and write it safely to out-of-webroot storage with a randomized filename.
 *
 * When $localTestPath is provided (CLI tests only), skips is_uploaded_file()/move_uploaded_file().
 */
function bannerValidateAndStore(
    array $fileInfo,
    ?string $localTestPath = null,
    ?callable $animatedProcessorOverride = null
): array {
    $maxStaticBytes = bannerMaxBytes();
    $maxAnimatedBytes = bannerMaxAnimatedBytes();
    $maxAnimatedFrames = bannerMaxAnimatedFrames();
    $maxAnimatedPixels = bannerMaxAnimatedTotalPixels();

    if ($localTestPath === null || PHP_SAPI !== 'cli') {
        $err = (int) ($fileInfo['error'] ?? UPLOAD_ERR_NO_FILE);
        if ($err === UPLOAD_ERR_INI_SIZE || $err === UPLOAD_ERR_FORM_SIZE) {
            $mb = round($maxAnimatedBytes / 1048576, 1);
            return ['ok' => false, 'code' => 400, 'message' => "Banner image exceeds the maximum upload size ({$mb} MB)."];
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
    if ($size > max($maxStaticBytes, $maxAnimatedBytes)) {
        $mb = round(max($maxStaticBytes, $maxAnimatedBytes) / 1048576, 1);
        return ['ok' => false, 'code' => 400, 'message' => "Banner file must be {$mb} MB or smaller."];
    }

    if (bannerContainsActiveMarkup($tmpPath)) {
        return ['ok' => false, 'code' => 400, 'message' => 'SVG, HTML, and script files are not allowed.'];
    }

    // Detect actual MIME type strictly from file bytes (never trust browser MIME or filename).
    $finfo = new finfo(FILEINFO_MIME_TYPE);
    $detectedMime = strtolower(trim((string) $finfo->file($tmpPath)));

    if (!isset(BANNER_ALLOWED_SERVE_MIMES[$detectedMime])) {
        return ['ok' => false, 'code' => 400, 'message' => 'Unsupported image format. Please upload a JPG, PNG, WebP, or animated GIF/WebP banner.'];
    }

    if (!bannerVerifyMagicBytes($tmpPath, $detectedMime)) {
        return ['ok' => false, 'code' => 400, 'message' => 'Image header bytes do not match its detected format.'];
    }

    $meta = BANNER_ALLOWED_SERVE_MIMES[$detectedMime];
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

    $isGif = ($detectedMime === 'image/gif');
    $isWebp = ($detectedMime === 'image/webp');
    $webpInfo = null;
    $gifInfo = null;
    $isAnimatedPath = false;

    if ($isGif) {
        $isAnimatedPath = true;
    } elseif ($isWebp) {
        $webpInfo = bannerInspectWebp($tmpPath, $maxAnimatedFrames);
        if (!$webpInfo['ok']) {
            return ['ok' => false, 'code' => 400, 'message' => $webpInfo['message']];
        }
        $isAnimatedPath = !empty($webpInfo['is_animated']);
    }

    // ======================== ANIMATED GIF / ANIMATED WEBP PATH ========================
    if ($isAnimatedPath) {
        if ($size > $maxAnimatedBytes) {
            $mb = round($maxAnimatedBytes / 1048576, 1);
            return ['ok' => false, 'code' => 400, 'message' => "Animated banner must be {$mb} MB or smaller."];
        }

        if ($isGif) {
            $gifInfo = bannerInspectGif($tmpPath, $maxAnimatedFrames);
            if (!$gifInfo['ok']) {
                return ['ok' => false, 'code' => 400, 'message' => $gifInfo['message']];
            }
            $width = max($width, (int) $gifInfo['width']);
            $height = max($height, (int) $gifInfo['height']);
            $frames = (int) $gifInfo['frames'];
            $isActuallyAnimated = !empty($gifInfo['is_animated']);
        } else {
            $width = max($width, (int) ($webpInfo['width'] ?? $width));
            $height = max($height, (int) ($webpInfo['height'] ?? $height));
            $frames = (int) ($webpInfo['frames'] ?? 1);
            $isActuallyAnimated = !empty($webpInfo['is_animated']);
        }

        if ($width < BANNER_MIN_WIDTH || $height < BANNER_MIN_HEIGHT) {
            return [
                'ok' => false,
                'code' => 400,
                'message' => 'Animated banner is too small. Minimum dimensions are ' . BANNER_MIN_WIDTH . '×' . BANNER_MIN_HEIGHT . ' px.',
            ];
        }

        if ($width > BANNER_MAX_ANIMATED_WIDTH || $height > BANNER_MAX_ANIMATED_HEIGHT) {
            return [
                'ok' => false,
                'code' => 400,
                'message' => 'Animated banner dimensions exceed the maximum allowed ' . BANNER_MAX_ANIMATED_WIDTH . '×' . BANNER_MAX_ANIMATED_HEIGHT . ' px limit.',
            ];
        }

        if ($frames > $maxAnimatedFrames) {
            return [
                'ok' => false,
                'code' => 400,
                'message' => "Animated banner exceeds the maximum allowed {$maxAnimatedFrames} frames.",
            ];
        }

        if (($width * $height * $frames) > $maxAnimatedPixels) {
            return [
                'ok' => false,
                'code' => 400,
                'message' => 'Animated banner exceeds the maximum decoded pixel limit. Please use fewer frames or smaller dimensions.',
            ];
        }

        $dir = bannerStorageDir();
        $ext = $isGif ? 'gif' : 'webp';
        $filename = bin2hex(random_bytes(16)) . '.' . $ext;
        $destPath = $dir . DIRECTORY_SEPARATOR . $filename;

        // Mandatory safe frame-preserving re-encoding & metadata stripping (FAIL-CLOSED!)
        $reencoded = bannerReencodeAnimated(
            $tmpPath,
            $destPath,
            $ext,
            $maxAnimatedFrames,
            $maxAnimatedPixels,
            $animatedProcessorOverride
        );
        if (!$reencoded['ok']) {
            @unlink($destPath);
            return [
                'ok' => false,
                'code' => $reencoded['code'] ?? 400,
                'message' => $reencoded['message'] ?? 'Could not safely process animated banner.',
            ];
        }

        // Post-reencode strict verification of generated file
        $outSize = @filesize($destPath);
        $outMime = strtolower(trim((string) $finfo->file($destPath)));
        $outImg = @getimagesize($destPath);
        if (
            $outSize === false
            || $outSize <= 0
            || $outSize > $maxAnimatedBytes
            || $outMime !== $detectedMime
            || !bannerVerifyMagicBytes($destPath, $detectedMime)
            || $outImg === false
            || (int) $outImg[2] !== $meta['imagetype']
            || bannerContainsActiveMarkup($destPath)
        ) {
            @unlink($destPath);
            $msg = ($outSize !== false && $outSize > $maxAnimatedBytes)
                ? 'Processed animated banner exceeds the maximum allowed file size. Try fewer frames or smaller dimensions.'
                : 'Processed animated banner failed post-sanitization verification.';
            return ['ok' => false, 'code' => 400, 'message' => $msg];
        }

        $postInspect = $isGif
            ? bannerInspectGif($destPath, $maxAnimatedFrames)
            : bannerInspectWebp($destPath, $maxAnimatedFrames);
        if (!$postInspect['ok']) {
            @unlink($destPath);
            return ['ok' => false, 'code' => 400, 'message' => 'Processed animated banner failed structure verification.'];
        }

        @chmod($destPath, 0640);

        return [
            'ok' => true,
            'code' => 200,
            'filename' => $filename,
            'mime' => $detectedMime,
            'width' => (int) $outImg[0],
            'height' => (int) $outImg[1],
            'frames' => (int) ($postInspect['frames'] ?? $frames),
            'animated' => !empty($postInspect['is_animated']) || $isActuallyAnimated,
            'reencoded' => true,
            'processor' => $reencoded['processor'] ?? 'imagick',
        ];
    }

    // ======================== STATIC JPEG / PNG / WEBP PATH ========================
    if ($size > $maxStaticBytes) {
        $mb = round($maxStaticBytes / 1048576, 1);
        return ['ok' => false, 'code' => 400, 'message' => "Banner image must be {$mb} MB or smaller."];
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

    $reencodedStatic = bannerReencodeStatic($tmpPath, $destPath, $imgType);
    $stored = $reencodedStatic;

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
        'frames' => 1,
        'animated' => false,
        'reencoded' => $reencodedStatic,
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
