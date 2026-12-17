<?php

require_once __DIR__ . '/../config/security.php';

planifyStartSession();

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

if ($method === 'POST') {
    $submittedToken = planifyExtractCsrfToken();
    if (!planifyVerifyCsrfToken($submittedToken)) {
        $wantsJson = stripos((string) ($_SERVER['HTTP_ACCEPT'] ?? ''), 'application/json') !== false;
        if ($wantsJson) {
            planifySendSecurityHeaders(false);
            http_response_code(403);
            header('Content-Type: application/json; charset=utf-8');
            echo json_encode(['success' => false, 'message' => 'Invalid or missing CSRF token.']);
            exit;
        }
        planifySendSecurityHeaders(true);
        http_response_code(403);
        header('Content-Type: text/html; charset=utf-8');
        $nonce = htmlspecialchars(planifyCspNonce(), ENT_QUOTES, 'UTF-8');
        echo '<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0">'
            . '<title>Sign out refused | Planify</title><link rel="stylesheet" href="assets/css/planify.css"></head>'
            . '<body class="redirect-body"><main class="auth-card"><p class="eyebrow">Security check</p>'
            . '<h1>Could not sign you out</h1><p class="lead">Your session token was missing or expired. Return to Planify and try again.</p>'
            . '<a class="primary-button full lg" href="index.php" style="text-decoration:none">Back to Planify</a></main></body></html>';
        exit;
    }

    // Clear all session variables
    $_SESSION = [];

    // Delete the session cookie
    if (ini_get('session.use_cookies')) {
        $params = session_get_cookie_params();
        setcookie(
            session_name(),
            '',
            [
                'expires' => time() - 42000,
                'path' => $params['path'],
                'domain' => $params['domain'],
                'secure' => $params['secure'],
                'httponly' => $params['httponly'],
                'samesite' => $params['samesite'],
            ]
        );
    }

    // Destroy the session
    session_destroy();

    planifySendSecurityHeaders(false);
    header('Clear-Site-Data: "cookies", "cache"');

    $wantsJson = stripos((string) ($_SERVER['HTTP_ACCEPT'] ?? ''), 'application/json') !== false;
    if ($wantsJson) {
        header('Content-Type: application/json; charset=utf-8');
        echo json_encode(['success' => true, 'message' => 'Signed out.']);
        exit;
    }

    header('Location: login.php');
    exit;
}

if ($method !== 'GET') {
    planifySendSecurityHeaders(false);
    http_response_code(405);
    header('Allow: GET, POST');
    header('Content-Type: text/plain; charset=utf-8');
    echo 'Method not allowed.';
    exit;
}

// GET requests never terminate the session (prevents cross-site GET logout CSRF).
if (!isset($_SESSION['user_id'])) {
    planifySendSecurityHeaders(true);
    header('Location: login.php');
    exit;
}

planifySendSecurityHeaders(true);
$csrfToken = htmlspecialchars(planifyCsrfToken(), ENT_QUOTES, 'UTF-8');
$cspNonce = htmlspecialchars(planifyCspNonce(), ENT_QUOTES, 'UTF-8');
header('Content-Type: text/html; charset=utf-8');
?><!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Sign out — Planify</title>
  <link rel="stylesheet" href="assets/css/planify.css">
  <script nonce="<?= $cspNonce ?>">
  (function(){try{
    var d=document.documentElement;
    var t=localStorage.getItem('planify.theme')||'light';
    d.dataset.theme=t==='system'?(window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'):t;
    d.dataset.accent=localStorage.getItem('planify.accent.'+(d.dataset.theme==='dark'?'dark':'light'))||localStorage.getItem('planify.accent')||'green';
  }catch(e){}})();
  </script>
</head>
<body class="redirect-body">
  <main class="auth-card">
    <a class="brand" href="index.php" aria-label="Planify home">
      <span class="brand-mark"><i></i><i></i><i></i></span>
      <strong>Planify</strong>
    </a>
    <p class="eyebrow">Session</p>
    <h1>Sign out of Planify?</h1>
    <p class="lead">Confirm below to end your current session securely.</p>
    <form method="POST" action="logout.php">
      <input type="hidden" name="csrf_token" value="<?= $csrfToken ?>">
      <button class="primary-button full lg" type="submit">Sign out</button>
    </form>
    <p class="auth-switch"><a href="index.php">Cancel and return</a></p>
  </main>
</body>
</html>
