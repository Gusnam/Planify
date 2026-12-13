<?php
// router.php — dev-server router for `php -S`.
// Real files and directories pass straight through so every page, API and
// asset behaves exactly as it does without a router; everything else lands
// on the styled 404 card instead of the server's raw text. The bare host
// redirects to the landing page.
//
// Start the dev server with:  php -S localhost:8000 router.php
// (Apache does the same job with the ErrorDocument lines in .htaccess.)

$path = rawurldecode(parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/');

if ($path === '/') {
    header('Location: /public/index.php');
    exit;
}

// realpath() resolves `..` so nothing outside the repository can be
// served by accident; anything that resolves outside falls to the 404 card.
$root = realpath(__DIR__);
$target = realpath(__DIR__ . $path);

if ($target !== false && strpos($target, $root) === 0 && (is_dir($target) || is_file($target))) {
    if ($target === $root) {
        header('Location: /public/index.php');
        exit;
    }
    return false; // php -S serves or executes it exactly as before
}

require __DIR__ . '/public/404.php';
