<?php
// router.php — dev-server router for `php -S`.
// Real files and directories pass straight through so every page, API and
// asset behaves exactly as it does without a router; anything else lands
// on the styled 404 card instead of the server's raw text. The bare host
// redirects to the landing page.
//
// Static assets are served from here instead of `return false` for two
// reasons the built-in server cannot do on its own: an ETag, so a repeat
// visit revalidates with a 304 instead of re-downloading 250 KB of JS, and
// gzip, which turns that 250 KB into ~40 KB. Pages and APIs keep the
// built-in execution path and are compressed through zlib instead.
//
// Start the dev server with:  php -S localhost:8000 router.php
// (Apache does the same job with the ErrorDocument lines in .htaccess.)

/* Serve one static file with a content hash ETag and optional gzip.
   Everything is decided from the request, so a client that cannot decode
   gzip still receives the plain bytes. */
function planifyServeStatic(string $file): void
{
    static $types = [
        'css'       => 'text/css; charset=UTF-8',
        'js'        => 'application/javascript; charset=UTF-8',
        'json'      => 'application/json; charset=UTF-8',
        'webmanifest' => 'application/manifest+json',
        'svg'       => 'image/svg+xml',
        'png'       => 'image/png',
        'jpg'       => 'image/jpeg',
        'jpeg'      => 'image/jpeg',
        'gif'       => 'image/gif',
        'webp'      => 'image/webp',
        'ico'       => 'image/x-icon',
        'woff'      => 'font/woff',
        'woff2'     => 'font/woff2',
        'txt'       => 'text/plain; charset=UTF-8',
    ];

    $ext = strtolower(pathinfo($file, PATHINFO_EXTENSION));
    if (!isset($types[$ext])) {
        return; // unknown type — let the built-in server handle it
    }

    $etag = '"' . md5_file($file) . '"';
    header('Content-Type: ' . $types[$ext]);
    header('ETag: ' . $etag);
    header('Cache-Control: no-cache, must-revalidate');
    header('Vary: Accept-Encoding');

    if (isset($_SERVER['HTTP_IF_NONE_MATCH'])
        && trim($_SERVER['HTTP_IF_NONE_MATCH']) === $etag) {
        http_response_code(304);
        exit;
    }

    $body = file_get_contents($file);
    if ($body === false) {
        http_response_code(500);
        exit;
    }

    // Only text compresses meaningfully; PNG/JPEG/WOFF are already packed.
    $compressible = in_array($ext, ['css', 'js', 'json', 'webmanifest', 'svg', 'txt'], true);
    $acceptsGzip = !empty($_SERVER['HTTP_ACCEPT_ENCODING'])
        && strpos($_SERVER['HTTP_ACCEPT_ENCODING'], 'gzip') !== false;

    if ($compressible && $acceptsGzip) {
        $gz = gzencode($body, 6);
        if ($gz !== false && strlen($gz) < strlen($body)) {
            header('Content-Encoding: gzip');
            header('Content-Length: ' . strlen($gz));
            echo $gz;
            exit;
        }
    }

    header('Content-Length: ' . strlen($body));
    echo $body;
    exit;
}

$path = rawurldecode(parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/');

if ($path === '/') {
    header('Location: /public/index.php');
    exit;
}

// Block direct web access to dotfiles and non-public server/storage directories
// so private uploads (storage/uploads/chat, storage/uploads/banners), secrets (.env),
// migrations, models, and the Node.js chat server are never exposed via `php -S router.php`.
$normalizedPath = str_replace('\\', '/', $path);
if (preg_match('#/(?:\.[^/]+)#', $normalizedPath)
    || !preg_match('#^/(?:public|controllers)(?:/|$)#i', $normalizedPath)) {
    require __DIR__ . '/public/404.php';
    exit;
}

// realpath() resolves `..` so nothing outside the repository can be
// served by accident; anything that resolves outside falls to the 404 card.
$root = realpath(__DIR__);
$rootPrefix = $root !== false ? rtrim($root, DIRECTORY_SEPARATOR) . DIRECTORY_SEPARATOR : '';
$target = realpath(__DIR__ . $path);

if ($target !== false && $rootPrefix !== '' && strpos($target, $rootPrefix) === 0 && (is_dir($target) || is_file($target))) {
    if (is_file($target) && !preg_match('/\.php$/i', $target)) {
        // Static assets are only served from /public/ (never /controllers/)
        $publicPrefix = realpath(__DIR__ . '/public');
        if ($publicPrefix === false || strpos($target, rtrim($publicPrefix, DIRECTORY_SEPARATOR) . DIRECTORY_SEPARATOR) !== 0) {
            require __DIR__ . '/public/404.php';
            exit;
        }
        planifyServeStatic($target);
        // an unknown extension falls through to the built-in server
    }

    // Pages and APIs: compress the generated output when the client can
    // take it. zlib.output_compression is request-local and adjusts the
    // Content-Length itself, so no buffering games are needed here.
    if (!headers_sent() && !ini_get('zlib.output_compression')
        && !empty($_SERVER['HTTP_ACCEPT_ENCODING'])
        && strpos($_SERVER['HTTP_ACCEPT_ENCODING'], 'gzip') !== false) {
        ini_set('zlib.output_compression', '1');
    }

    return false; // php -S serves or executes it exactly as before
}

require __DIR__ . '/public/404.php';
