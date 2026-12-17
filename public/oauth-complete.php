<?php
/**
 * OAuth Registration Confirmation & Explicit Terms/Privacy Consent Page
 *
 * Displayed ONLY after verified Google/Microsoft OIDC authentication with `intent=register`
 * for an unlinked external identity whose email does not collide with an existing local user.
 *
 * Verified provider claims are read strictly from server-side `$_SESSION['oauth_pending_registration']`
 * — never from hidden browser fields.
 */

require_once __DIR__ . '/../config/security.php';
require_once __DIR__ . '/../config/oauth.php';
require_once __DIR__ . '/../models/OAuthIdentity.php';
require_once __DIR__ . '/../models/Role.php';

planifyStartSession();
planifySendSecurityHeaders(true);

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
if (!in_array($method, ['GET', 'POST'], true)) {
    http_response_code(405);
    header('Allow: GET, POST');
    exit('Method not allowed.');
}

$pending = $_SESSION['oauth_pending_registration'] ?? null;
if (!is_array($pending) || (int) ($pending['expires_at'] ?? 0) < time()) {
    unset($_SESSION['oauth_pending_registration']);
    oauthSetFlash('info', 'Your registration confirmation expired. Please start again.');
    header('Location: register.php');
    exit;
}

$provider = (string) $pending['provider'];
$label = (string) ($pending['label'] ?? ucfirst($provider));
$subject = (string) $pending['subject'];
$email = (string) $pending['email'];

$firstName = (string) ($pending['first_name'] ?? '');
$lastName = (string) ($pending['last_name'] ?? '');
$suggestedUsername = suggestOAuthUsername($firstName, $lastName, $email);
$username = $suggestedUsername;
$errorMessage = '';

if ($method === 'POST') {
    if (!planifyVerifyCsrfToken(planifyExtractCsrfToken())) {
        http_response_code(403);
        $errorMessage = 'Your security token was missing or expired. Please try submitting again.';
    } elseif (($_POST['oauth_action'] ?? '') === 'cancel') {
        unset($_SESSION['oauth_pending_registration']);
        oauthSetFlash('info', $label . ' registration was cancelled. No account was created.');
        header('Location: register.php');
        exit;
    } else {
        $firstName = trim((string) ($_POST['first_name'] ?? ''));
        $lastName = trim((string) ($_POST['last_name'] ?? ''));
        $username = trim((string) ($_POST['username'] ?? ''));
        $agreed = isset($_POST['agree_terms']) && $_POST['agree_terms'] === '1';

        if (!$agreed) {
            http_response_code(400);
            $errorMessage = 'You must agree to the Terms and Conditions and Privacy Policy before creating your account.';
        } elseif ($firstName === '' || $lastName === '' || $username === '') {
            http_response_code(400);
            $errorMessage = 'Please complete your first name, last name, and username.';
        } elseif (mb_strlen($firstName) > 100 || mb_strlen($lastName) > 100) {
            http_response_code(400);
            $errorMessage = 'First name and last name must be 100 characters or fewer.';
        } elseif (preg_match('/^[a-z0-9][a-z0-9_]{3,18}[a-z0-9]$/', $username) !== 1) {
            http_response_code(400);
            $errorMessage = 'Username must be 5–20 characters, lowercase letters, numbers, or underscores, and cannot start or end with an underscore.';
        } else {
            $created = createOAuthUserWithIdentity(
                $firstName,
                $lastName,
                $username,
                $email,
                $provider,
                $subject,
                PLANIFY_LEGAL_VERSION
            );

            if (!$created['ok']) {
                http_response_code($created['code']);
                $errorMessage = $created['message'];
            } else {
                unset($_SESSION['oauth_pending_registration']);
                session_regenerate_id(true);
                planifyRotateCsrfToken();

                $u = $created['user'];
                $_SESSION['user_id'] = (int) $u['id'];
                $_SESSION['username'] = $u['username'];
                $_SESSION['first_name'] = $u['first_name'];
                $_SESSION['email'] = $u['email'];
                $_SESSION['role'] = $u['role'];

                $dest = (roleIsCreator($u['role']) || isCreatorAccount($u['username'], $u['email']))
                    ? 'index.php#creator'
                    : 'index.php#dashboard';
                header('Location: ' . $dest);
                exit;
            }
        }
    }
}

$csrfToken = htmlspecialchars(planifyCsrfToken(), ENT_QUOTES, 'UTF-8');
$cspNonce = htmlspecialchars(planifyCspNonce(), ENT_QUOTES, 'UTF-8');
header('Content-Type: text/html; charset=utf-8');
?><!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Confirm registration — Planify</title>
  <meta name="csrf-token" content="<?= $csrfToken ?>">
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
  <main class="auth-card" style="max-width:540px">
    <a class="brand" href="index.php" aria-label="Planify home">
      <span class="brand-mark"><i></i><i></i><i></i></span>
      <strong>Planify</strong>
    </a>
    <p class="eyebrow">Continue with <?= htmlspecialchars($label, ENT_QUOTES, 'UTF-8') ?></p>
    <h1>Confirm your new Planify account</h1>
    <p class="lead">Your <?= htmlspecialchars($label, ENT_QUOTES, 'UTF-8') ?> account is verified. Review what Planify receives and agree to our terms before we create your account.</p>

    <div style="border:1px solid var(--rule);border-radius:10px;padding:12px 14px;background:var(--ghost);margin:14px 0;font-size:.82rem;line-height:1.55">
      <p style="margin:0 0 6px"><strong>Provider:</strong> <?= htmlspecialchars($label, ENT_QUOTES, 'UTF-8') ?> (OpenID Connect)</p>
      <p style="margin:0 0 6px"><strong>What Planify receives &amp; stores:</strong></p>
      <ul style="margin:0 0 8px;padding-left:18px">
        <li>Your stable <?= htmlspecialchars($label, ENT_QUOTES, 'UTF-8') ?> account identifier (to recognize you on future sign-ins)</li>
        <li>Your verified email address: <strong><?= htmlspecialchars($email, ENT_QUOTES, 'UTF-8') ?></strong></li>
        <li>Your first and last name (to display on your Planify profile)</li>
      </ul>
      <p style="margin:0;color:var(--muted)"><strong>Why it is needed:</strong> To create and authenticate your Planify account without storing a password or any <?= htmlspecialchars($label, ENT_QUOTES, 'UTF-8') ?> access/refresh tokens.</p>
    </div>

    <?php if ($errorMessage !== ''): ?>
      <div role="alert" style="border:1px solid var(--red);background:color-mix(in srgb,var(--red) 10%,transparent);color:var(--ink);border-radius:8px;padding:10px 12px;margin:0 0 14px;font-size:.82rem">
        <?= htmlspecialchars($errorMessage, ENT_QUOTES, 'UTF-8') ?>
      </div>
    <?php endif; ?>

    <form id="oauth-complete-form" method="POST" action="oauth-complete.php">
      <input type="hidden" name="csrf_token" value="<?= $csrfToken ?>">
      <label>First name
        <input type="text" name="first_name" value="<?= htmlspecialchars($firstName, ENT_QUOTES, 'UTF-8') ?>" required maxlength="100" autocomplete="given-name">
      </label>
      <label>Last name
        <input type="text" name="last_name" value="<?= htmlspecialchars($lastName, ENT_QUOTES, 'UTF-8') ?>" required maxlength="100" autocomplete="family-name">
      </label>
      <label>Username
        <input type="text" name="username" value="<?= htmlspecialchars($username, ENT_QUOTES, 'UTF-8') ?>" required minlength="5" maxlength="20" pattern="[a-z0-9][a-z0-9_]{3,18}[a-z0-9]" autocomplete="username">
      </label>
      <label>Verified email (from <?= htmlspecialchars($label, ENT_QUOTES, 'UTF-8') ?>)
        <input type="email" value="<?= htmlspecialchars($email, ENT_QUOTES, 'UTF-8') ?>" readonly class="readonly-field">
      </label>

      <label style="display:flex;align-items:flex-start;gap:10px;margin:14px 0 18px;font-size:.82rem;line-height:1.5;cursor:pointer">
        <input type="checkbox" name="agree_terms" value="1" required style="width:auto;margin-top:3px">
        <span>I agree to Planify's <a href="terms.php" target="_blank" rel="noopener noreferrer">Terms and Conditions</a> and <a href="privacy.php" target="_blank" rel="noopener noreferrer">Privacy Policy</a> (version <?= htmlspecialchars(PLANIFY_LEGAL_VERSION, ENT_QUOTES, 'UTF-8') ?>).</span>
      </label>

      <button class="primary-button full lg" type="submit">Create Planify account</button>
    </form>

    <form method="POST" action="oauth-complete.php" style="margin-top:10px">
      <input type="hidden" name="csrf_token" value="<?= $csrfToken ?>">
      <input type="hidden" name="oauth_action" value="cancel">
      <button class="secondary-button full" type="submit">Cancel</button>
    </form>
  </main>
</body>
</html>
