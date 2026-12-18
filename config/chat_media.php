<?php
/**
 * Planify Secure Chat Attachment Validation & Storage Helper
 *
 * Security rules:
 *   - Stores validated attachments OUTSIDE public/ in `storage/uploads/chat/`.
 *   - Uses randomized `32-hex.<ext>` disk filenames — NEVER trusts client filenames on disk.
 *   - Strictly validates actual MIME type via finfo + magic bytes + extension allowlist.
 *   - Blocks SVG, HTML, PHP, JS, shell scripts, executables, and double-extension payloads.
 *   - Re-encodes static JPEG/PNG/WebP images via GD when available to strip EXIF/metadata.
 *   - Enforces size limits: images <= 5 MB, approved documents (PDF, TXT, DOCX) <= 10 MB.
 */

require_once __DIR__ . '/database.php';

const CHAT_MEDIA_MAX_IMAGE_BYTES = 5242880;  // 5 MB
const CHAT_MEDIA_MAX_DOC_BYTES = 10485760;   // 10 MB
const CHAT_MEDIA_MAX_IMAGE_WIDTH = 4096;
const CHAT_MEDIA_MAX_IMAGE_HEIGHT = 4096;
const CHAT_MEDIA_MAX_IMAGE_PIXELS = 16777216;
const CHAT_MEDIA_STORAGE_REGEX = '/^[0-9a-f]{32}\.(jpg|png|webp|gif|pdf|txt|docx)$/';

const CHAT_MEDIA_ALLOWED = [
    'image/jpeg' => ['ext' => 'jpg',  'kind' => 'image', 'maxBytes' => CHAT_MEDIA_MAX_IMAGE_BYTES, 'exts' => ['jpg', 'jpeg']],
    'image/png'  => ['ext' => 'png',  'kind' => 'image', 'maxBytes' => CHAT_MEDIA_MAX_IMAGE_BYTES, 'exts' => ['png']],
    'image/webp' => ['ext' => 'webp', 'kind' => 'image', 'maxBytes' => CHAT_MEDIA_MAX_IMAGE_BYTES, 'exts' => ['webp']],
    'image/gif'  => ['ext' => 'gif',  'kind' => 'image', 'maxBytes' => CHAT_MEDIA_MAX_IMAGE_BYTES, 'exts' => ['gif']],
    'application/pdf' => ['ext' => 'pdf', 'kind' => 'file', 'maxBytes' => CHAT_MEDIA_MAX_DOC_BYTES, 'exts' => ['pdf']],
    'text/plain' => ['ext' => 'txt', 'kind' => 'file', 'maxBytes' => CHAT_MEDIA_MAX_DOC_BYTES, 'exts' => ['txt']],
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document' => [
        'ext' => 'docx',
        'kind' => 'file',
        'maxBytes' => CHAT_MEDIA_MAX_DOC_BYTES,
        'exts' => ['docx'],
    ],
];

const CHAT_MEDIA_FORBIDDEN_EXTS = [
    'php', 'phtml', 'php3', 'php4', 'php5', 'phar', 'html', 'htm', 'xhtml',
    'svg', 'svgz', 'js', 'mjs', 'cjs', 'exe', 'dll', 'bat', 'cmd', 'ps1',
    'sh', 'bash', 'com', 'scr', 'msi', 'vbs', 'jar', 'jsp', 'asp', 'aspx',
];

function chatMediaStorageDir(): string {
    $repoRoot = realpath(dirname(__DIR__)) ?: dirname(__DIR__);
    $dir = $repoRoot . DIRECTORY_SEPARATOR . 'storage' . DIRECTORY_SEPARATOR . 'uploads' . DIRECTORY_SEPARATOR . 'chat';
    if (!is_dir($dir)) {
        @mkdir($dir, 0750, true);
    }
    $storageRoot = $repoRoot . DIRECTORY_SEPARATOR . 'storage';
    $htaccess = $storageRoot . DIRECTORY_SEPARATOR . '.htaccess';
    if (is_dir($storageRoot) && !is_file($htaccess)) {
        @file_put_contents($htaccess, "Require all denied\nOptions -Indexes\n");
    }
    return $dir;
}

/**
 * Sanitize an uploaded filename strictly for safe display/download metadata (never used as disk path).
 */
function chatMediaSanitizeDisplayName(string $rawName, string $fallbackExt): string {
    $base = basename(str_replace('\\', '/', $rawName));
    $base = preg_replace('/[\x00-\x1F\x7F<>:"\/\\\\|?*]+/', '_', $base);
    $base = trim((string) preg_replace('/\s+/', ' ', (string) $base), " ._\t\n\r");
    if ($base === '') {
        $base = 'attachment.' . $fallbackExt;
    }
    if (mb_strlen($base) > 180) {
        $ext = pathinfo($base, PATHINFO_EXTENSION);
        $stem = mb_substr(pathinfo($base, PATHINFO_FILENAME), 0, 160);
        $base = $stem . ($ext !== '' ? '.' . $ext : '.' . $fallbackExt);
    }
    return $base;
}

function chatMediaContainsActiveMarkup(string $filePath): bool {
    $fh = @fopen($filePath, 'rb');
    if (!$fh) {
        return true;
    }
    $head = @fread($fh, 8192);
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

function chatMediaVerifyMagicBytes(string $filePath, string $mime): bool {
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
        'image/jpeg'      => strlen($head) >= 3 && substr($head, 0, 3) === "\xFF\xD8\xFF",
        'image/png'       => strlen($head) >= 8 && substr($head, 0, 8) === "\x89PNG\r\n\x1A\n",
        'image/gif'       => strlen($head) >= 6 && (substr($head, 0, 6) === 'GIF87a' || substr($head, 0, 6) === 'GIF89a'),
        'image/webp'      => strlen($head) >= 12 && substr($head, 0, 4) === 'RIFF' && substr($head, 8, 4) === 'WEBP',
        'application/pdf' => strlen($head) >= 5 && substr($head, 0, 5) === '%PDF-',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
                          => strlen($head) >= 4 && substr($head, 0, 4) === "PK\x03\x04",
        'text/plain'      => !str_contains($head, "\x00"),
        default           => false,
    };
}

/**
 * Validate and store a chat attachment safely outside public/.
 */
function chatMediaValidateAndStore(array $fileInfo, ?string $localTestPath = null): array {
    if ($localTestPath === null || PHP_SAPI !== 'cli') {
        $err = (int) ($fileInfo['error'] ?? UPLOAD_ERR_NO_FILE);
        if ($err === UPLOAD_ERR_INI_SIZE || $err === UPLOAD_ERR_FORM_SIZE) {
            return ['ok' => false, 'code' => 400, 'message' => 'Attachment exceeds the maximum allowed upload size (10 MB).'];
        }
        if ($err !== UPLOAD_ERR_OK) {
            return ['ok' => false, 'code' => 400, 'message' => 'Could not receive the uploaded file.'];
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

    $origName = (string) ($fileInfo['name'] ?? basename($tmpPath));
    // Reject forbidden or executable extensions anywhere in filename (including double extensions like foo.php.jpg)
    $parts = explode('.', strtolower(basename(str_replace('\\', '/', $origName))));
    $clientExt = count($parts) > 1 ? end($parts) : '';
    foreach (array_slice($parts, 1) as $extPart) {
        if (in_array($extPart, CHAT_MEDIA_FORBIDDEN_EXTS, true)) {
            return ['ok' => false, 'code' => 400, 'message' => 'Executable, SVG, HTML, and script files are not allowed.'];
        }
    }

    $size = @filesize($tmpPath);
    if ($size === false || $size <= 0) {
        return ['ok' => false, 'code' => 400, 'message' => 'Uploaded file is empty.'];
    }
    if ($size > CHAT_MEDIA_MAX_DOC_BYTES) {
        return ['ok' => false, 'code' => 400, 'message' => 'Attachments must be 10 MB or smaller.'];
    }

    $finfo = new finfo(FILEINFO_MIME_TYPE);
    $detectedMime = strtolower(trim((string) $finfo->file($tmpPath)));

    // DOCX is a ZIP container; finfo may report application/zip on some platforms — verify explicitly
    if ($detectedMime === 'application/zip' && $clientExt === 'docx') {
        if (class_exists('ZipArchive')) {
            $zip = new ZipArchive();
            if ($zip->open($tmpPath) === true) {
                $hasDocXml = ($zip->locateName('word/document.xml') !== false && $zip->locateName('[Content_Types].xml') !== false);
                $zip->close();
                if ($hasDocXml) {
                    $detectedMime = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
                }
            }
        }
    }

    if (!isset(CHAT_MEDIA_ALLOWED[$detectedMime])) {
        return ['ok' => false, 'code' => 400, 'message' => 'Unsupported file type. Allowed: JPG, PNG, WebP, GIF, PDF, TXT, DOCX.'];
    }

    $spec = CHAT_MEDIA_ALLOWED[$detectedMime];
    if ($clientExt !== '' && !in_array($clientExt, $spec['exts'], true)) {
        return ['ok' => false, 'code' => 400, 'message' => 'File extension does not match its detected content type.'];
    }

    if ($size > $spec['maxBytes']) {
        $mb = (int) round($spec['maxBytes'] / 1048576);
        return ['ok' => false, 'code' => 400, 'message' => ucfirst($spec['kind']) . " attachments must be {$mb} MB or smaller."];
    }

    if (!chatMediaVerifyMagicBytes($tmpPath, $detectedMime)) {
        return ['ok' => false, 'code' => 400, 'message' => 'File header bytes do not match its declared format.'];
    }

    // Block active markup in images and plain text
    if (($spec['kind'] === 'image' || $detectedMime === 'text/plain') && chatMediaContainsActiveMarkup($tmpPath)) {
        return ['ok' => false, 'code' => 400, 'message' => 'File contains disallowed active script or markup content.'];
    }

    $width = null;
    $height = null;
    $stored = false;
    $filename = bin2hex(random_bytes(16)) . '.' . $spec['ext'];
    $destPath = chatMediaStorageDir() . DIRECTORY_SEPARATOR . $filename;

    if ($spec['kind'] === 'image') {
        $imgInfo = @getimagesize($tmpPath);
        if ($imgInfo === false || empty($imgInfo[0]) || empty($imgInfo[1])) {
            return ['ok' => false, 'code' => 400, 'message' => 'Uploaded image could not be decoded.'];
        }
        $width = (int) $imgInfo[0];
        $height = (int) $imgInfo[1];
        $imgType = (int) $imgInfo[2];

        if ($width > CHAT_MEDIA_MAX_IMAGE_WIDTH || $height > CHAT_MEDIA_MAX_IMAGE_HEIGHT || ($width * $height) > CHAT_MEDIA_MAX_IMAGE_PIXELS) {
            return ['ok' => false, 'code' => 400, 'message' => 'Image dimensions exceed maximum allowed 4096×4096 px.'];
        }

        // Re-encode static JPG/PNG/WebP via GD when available to strip EXIF metadata
        if (extension_loaded('gd') && $imgType !== IMAGETYPE_GIF) {
            $gd = null;
            if ($imgType === IMAGETYPE_JPEG && function_exists('imagecreatefromjpeg') && function_exists('imagejpeg')) {
                $gd = @imagecreatefromjpeg($tmpPath);
                if ($gd) {
                    $stored = @imagejpeg($gd, $destPath, 86);
                }
            } elseif ($imgType === IMAGETYPE_PNG && function_exists('imagecreatefrompng') && function_exists('imagepng')) {
                $gd = @imagecreatefrompng($tmpPath);
                if ($gd) {
                    imagesavealpha($gd, true);
                    $stored = @imagepng($gd, $destPath, 6);
                }
            } elseif ($imgType === IMAGETYPE_WEBP && function_exists('imagecreatefromwebp') && function_exists('imagewebp')) {
                // Skip GD if animated WebP so we don't flatten frames unexpectedly
                $head = (string) @file_get_contents($tmpPath, false, null, 0, 64);
                $isAnimWebp = str_contains($head, 'ANIM') || (strlen($head) >= 21 && substr($head, 12, 4) === 'VP8X' && (ord($head[20]) & 0x02) !== 0);
                if (!$isAnimWebp) {
                    $gd = @imagecreatefromwebp($tmpPath);
                    if ($gd) {
                        imagesavealpha($gd, true);
                        $stored = @imagewebp($gd, $destPath, 86);
                    }
                }
            }
            unset($gd);
        }
    }

    if (!$stored) {
        $stored = ($localTestPath === null)
            ? @move_uploaded_file($tmpPath, $destPath)
            : @copy($tmpPath, $destPath);
    }

    if (!$stored || !is_file($destPath)) {
        return ['ok' => false, 'code' => 500, 'message' => 'Could not store uploaded attachment.'];
    }

    @chmod($destPath, 0640);
    $finalSize = (int) (@filesize($destPath) ?: $size);

    return [
        'ok' => true,
        'code' => 200,
        'storage_path' => $filename,
        'original_filename' => chatMediaSanitizeDisplayName($origName, $spec['ext']),
        'mime_type' => $detectedMime,
        'kind' => $spec['kind'],
        'file_size' => $finalSize,
        'width' => $width,
        'height' => $height,
    ];
}

function chatMediaResolveSafePath(?string $filename): ?string {
    if (!is_string($filename) || preg_match(CHAT_MEDIA_STORAGE_REGEX, $filename) !== 1) {
        return null;
    }
    $dir = realpath(chatMediaStorageDir());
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

function chatMediaSafeDelete(?string $filename): void {
    $path = chatMediaResolveSafePath($filename);
    if ($path !== null) {
        @unlink($path);
    }
}
