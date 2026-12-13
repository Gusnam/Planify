<?php
// controllers/ErrorPage.php
// The full-page refusals — 404, 405 and the database connection card —
// on the same shell authErrorPage() uses in AuthController: brand, eyebrow,
// one card, one way back. Required once from config/database.php so every
// endpoint reaches it. Callers keep their own status codes and JSON bodies;
// wantsHtml() only decides which face the refusal wears.

/* A browser navigation asks for text/html; the app's fetches ask for
   anything at all. That difference is the whole negotiation: the person
   gets the card, the JavaScript keeps the exact JSON it had before. */
function wantsHtml() {
    return strpos($_SERVER['HTTP_ACCEPT'] ?? '', 'text/html') !== false;
}

/* Shared card shell. Every string is escaped here so callers can pass a
   raw request path straight into the message. */
function errorPageHtml($eyebrow, $title, $message, $backHref, $backLabel, $switchHref, $switchLabel) {
    $eyebrow = htmlspecialchars($eyebrow, ENT_QUOTES, 'UTF-8');
    $title = htmlspecialchars($title, ENT_QUOTES, 'UTF-8');
    $message = htmlspecialchars($message, ENT_QUOTES, 'UTF-8');
    $backHref = htmlspecialchars($backHref, ENT_QUOTES, 'UTF-8');
    $backLabel = htmlspecialchars($backLabel, ENT_QUOTES, 'UTF-8');
    $switchHref = htmlspecialchars($switchHref, ENT_QUOTES, 'UTF-8');
    $switchLabel = htmlspecialchars($switchLabel, ENT_QUOTES, 'UTF-8');

    return '<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>' . $title . ' | Planify</title>
  <meta name="theme-color" content="#F4F0E7" media="(prefers-color-scheme: light)">
  <meta name="theme-color" content="#171510" media="(prefers-color-scheme: dark)">
  <link rel="stylesheet" href="/public/assets/css/planify.css">
  <script>
  (function(){try{
    var d=document.documentElement;
    var t=localStorage.getItem(\'planify.theme\')||\'light\';
    d.dataset.theme=t===\'system\'?(window.matchMedia(\'(prefers-color-scheme: dark)\').matches?\'dark\':\'light\'):t;
    d.dataset.accent=localStorage.getItem(\'planify.accent.\'+(d.dataset.theme===\'dark\'?\'dark\':\'light\'))||localStorage.getItem(\'planify.accent\')||\'green\';
    d.dataset.density=localStorage.getItem(\'planify.density\')||\'comfortable\';
    d.dataset.textsize=localStorage.getItem(\'planify.textsize\')||\'default\';
  }catch(e){}})();
  </script>
  <style>.auth-card a.primary-button{text-decoration:none}</style>
</head>
<body class="redirect-body">
  <main class="auth-card">
    <a class="brand" href="/public/index.php" aria-label="Planify home">
      <span class="brand-mark"><i></i><i></i><i></i></span>
      <strong>Planify</strong>
    </a>
    <p class="eyebrow">' . $eyebrow . '</p>
    <h1>' . $title . '</h1>
    <p class="lead">' . $message . '</p>
    <a class="primary-button full lg" href="' . $backHref . '">' . $backLabel . '</a>
    <p class="auth-switch"><a href="' . $switchHref . '">' . $switchLabel . '</a></p>
  </main>
</body>
</html>';
}

/* 404 — the address asked for does not exist. The path itself goes in the
   card so the reader can see what went missing; asking for the error page
   directly gets the generic wording instead of a card about itself. */
function notFoundPage() {
    http_response_code(404);

    $uri = $_SERVER['REQUEST_URI'] ?? '';
    $path = parse_url($uri, PHP_URL_PATH);
    $path = rawurldecode($path === false || $path === null ? $uri : $path);

    if ($path === '' || preg_match('#^/public/40[45]\.php$#', $path)) {
        $message = 'We could not find that page. It may have moved, or the address may be mistyped.';
    } else {
        $message = 'We could not find ' . $path . '. It may have moved, or the address may be mistyped.';
    }

    header('Content-Type: text/html; charset=utf-8');
    echo errorPageHtml(
        'Not found',
        'That page does not exist',
        $message,
        '/public/index.php',
        'Back to home',
        '/public/login.php',
        'Go to sign in'
    );
    exit;
}

/* 405 — right address, wrong method. The Allow header the API already
   sends becomes a sentence; without one the copy stays generic. */
function notAllowedPage($allow = '') {
    http_response_code(405);
    if ($allow !== '') {
        header('Allow: ' . $allow);
    }

    $message = $allow !== ''
        ? 'This address only accepts ' . $allow . ' requests. Nothing was changed.'
        : 'Please go back and use the page or button that sent you here. Nothing was changed.';

    header('Content-Type: text/html; charset=utf-8');
    echo errorPageHtml(
        'Not allowed',
        'That action is not available',
        $message,
        '/public/index.php',
        'Back to home',
        '/public/login.php',
        'Go to sign in'
    );
    exit;
}

/* The one entry point the endpoints call: the browser navigation leaves
   with the card, every fetch keeps the status, the Allow header and the
   exact JSON body it has always had. */
function methodNotAllowed($allow, $message = 'Method not allowed.') {
    if (wantsHtml()) {
        notAllowedPage($allow);
    }

    http_response_code(405);
    if ($allow !== '') {
        header('Allow: ' . $allow);
    }
    echo json_encode(['success' => false, 'message' => $message]);
    exit;
}

/* The server answers but the database does not: 503 for the browser,
   JSON for the app's fetches, the same promise either way. */
function connectionLostResponse() {
    http_response_code(503);
    header('Retry-After: 10');

    if (wantsHtml()) {
        header('Content-Type: text/html; charset=utf-8', true);
        echo errorPageHtml(
            'Connection lost',
            'We could not reach the database',
            'The server is up, but the database is not answering. Nothing was lost — try again in a moment.',
            ($_SERVER['REQUEST_URI'] ?? '') !== '' ? $_SERVER['REQUEST_URI'] : '/public/index.php',
            'Try again',
            '/public/index.php',
            'Back to home'
        );
        exit;
    }

    header('Content-Type: application/json; charset=utf-8', true);
    echo json_encode(['success' => false, 'message' => 'Connection lost. Try again in a moment.']);
    exit;
}
