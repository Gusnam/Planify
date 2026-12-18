<?php
// controllers/AuthController.php
// connect to the database
require_once __DIR__ . '/../config/security.php';
require_once __DIR__ . '/../models/User.php';
require_once __DIR__ . '/../models/LoginAttempt.php';
require_once __DIR__ . '/../models/Role.php';

function verifyEmail($email, $registrationType, $university = null) {
    // Keep the address exactly as typed: the sign-up form validates the
    // local-part case (Prenom.Nom@...) and a lowercased copy would be
    // refused later when the profile is edited.
    $email = trim($email);
    $university = strtolower(trim($university ?? ''));

    if (filter_var($email, FILTER_VALIDATE_EMAIL) === false) {
        return false;
    }

    if ($registrationType === 'normal') {
        return true;
    }

    // Domain + local-part format per institution. Mirrors
    // public/assets/js/universities.js so the server and the sign-up
    // form refuse exactly the same addresses.
    $universities = [
        'emsi'  => ['domain' => 'emsi-edu.ma',    'sep' => '.', 'case' => 'pascal'],
        'um5'   => ['domain' => 'um5.ac.ma',      'sep' => '_', 'case' => 'lower'],
        'uae'   => ['domain' => 'etu.uae.ac.ma',  'sep' => '.', 'case' => 'lower'],
        'usmba' => ['domain' => 'usmba.ac.ma',    'sep' => '.', 'case' => 'lower'],
        'uca'   => ['domain' => 'uca.ac.ma',      'sep' => '.', 'case' => 'lower', 'massar' => true],
        'h2c'   => ['domain' => 'etu.univh2c.ma', 'sep' => '.', 'case' => 'lower'],
        'uit'   => ['domain' => 'uit.ac.ma',      'sep' => '.', 'case' => 'lower']
    ];

    if ($registrationType !== 'university') {
        return false;
    }

    if ($university === null || !isset($universities[$university])) {
        return false;
    }

    $spec = $universities[$university];

    $atPosition = strrpos($email, '@');
    if ($atPosition === false) {
        return false;
    }

    $local = substr($email, 0, $atPosition);
    $emailDomain = strtolower(substr($email, $atPosition + 1));
    if ($emailDomain !== $spec['domain']) {
        return false;
    }

    // An optional 4-digit Massar code may follow the local part (UCA).
    $head = $local;
    if (!empty($spec['massar'])) {
        $head = preg_replace('/\d{4}$/', '', $head);
    }

    $parts = explode($spec['sep'], $head);
    if (count($parts) !== 2) {
        return false;
    }

    foreach ($parts as $part) {
        if (!preg_match("/^[a-z][a-z'\x{2019}\-]*$/ui", $part)) {
            return false;
        }
    }

    if ($spec['case'] === 'lower') {
        return $head === mb_strtolower($head, 'UTF-8');
    }

    // pascal: each part starts with a capital, the rest stays lowercase
    foreach ($parts as $part) {
        $first = mb_substr($part, 0, 1, 'UTF-8');
        $rest = mb_substr($part, 1, null, 'UTF-8');
        if ($first !== mb_strtoupper($first, 'UTF-8') ||
            $rest !== mb_strtolower($rest, 'UTF-8')) {
            return false;
        }
    }

    return true;
}

// Verify username: 5-20 characters, lowercase letters, numbers, underscores, cannot start or end with an underscore
function verifyUsername($username) {
    return preg_match('/^[a-z0-9][a-z0-9_]{3,18}[a-z0-9]$/', $username) === 1;
}

// Verify password: at least 8 characters, one uppercase letter, one lowercase letter, one number, and one special character
function verifyPassword($password) {
    return preg_match(
        '/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^a-zA-Z\d]).{8,}$/',
        $password
    ) === 1;
}

// Check if password and confirm password match
function checkPasswordMatch($password, $confirmPassword) {

    if ($password !== $confirmPassword) {
        return false;
    }

    return true;
}

function checkRequiredFields($firstName, $lastName, $username, $email, $password, $confirmPassword) {

    if (
        $firstName === '' ||
        $lastName === '' ||
        $username === '' ||
        $email === '' ||
        $password === '' ||
        $confirmPassword === ''
    ) {
        return false;
    }

    return true;
}

/* Refusals used to drop the browser onto raw text against a blank page.
   Same status code, same message — now presented on a Planify card with
   a way back to the form that was being filled in. */
function authErrorPage($status, $message, $back = 'login') {
    http_response_code($status);

    /* the browser lands on /controllers/AuthController.php, so every link on
       this page has to climb back into /public — a bare login.php would 404 */
    if ($back === 'register') {
        $backHref = '../public/register.php';
        $backLabel = 'Back to registration';
    } elseif ($back === 'verify') {
        $backHref = '../public/verify.php';
        $backLabel = 'Back to verification';
    } else {
        $backHref = '../public/login.php';
        $backLabel = 'Back to sign in';
    }

    $heads = [
        400 => ['Check the form', 'Something needs another look'],
        401 => ['Sign-in refused', 'We could not sign you in'],
        403 => ['Access denied', 'This account cannot continue'],
        405 => ['Not allowed', 'That action is not available'],
        409 => ['Already in use', 'That detail is already taken'],
        429 => ['Slow down', 'Too many failed attempts'],
        500 => ['Something went wrong', 'Please try again in a moment'],
    ];
    $head = $heads[$status] ?? ['Error', 'Something went wrong'];
    $eyebrow = $head[0];
    $title = $head[1];
    $message = htmlspecialchars($message, ENT_QUOTES, 'UTF-8');

    planifySendSecurityHeaders(true);
    $cspNonce = htmlspecialchars(planifyCspNonce(), ENT_QUOTES, 'UTF-8');
    header('Content-Type: text/html; charset=utf-8');

    echo '<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>' . $title . ' | Planify</title>
  <meta name="theme-color" content="#F4F0E7" media="(prefers-color-scheme: light)">
  <meta name="theme-color" content="#171510" media="(prefers-color-scheme: dark)">
  <link rel="stylesheet" href="../public/assets/css/planify.css">
  <script nonce="' . $cspNonce . '">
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
    <a class="brand" href="../public/index.php" aria-label="Planify home">
      <span class="brand-mark"><i></i><i></i><i></i></span>
      <strong>Planify</strong>
    </a>
    <p class="eyebrow">' . $eyebrow . '</p>
    <h1>' . $title . '</h1>
    <p class="lead">' . $message . '</p>
    <a class="primary-button full lg" href="' . $backHref . '">' . $backLabel . '</a>
    <p class="auth-switch"><a href="../public/index.php">Continue as guest</a></p>
  </main>
</body>
</html>';
    exit;
}

/* The verification pages are session-bound: this boots the same secure
   cookie the sign-in handler uses, so verify.php always knows which
   account is confirming its address without an id in the URL. */
function startPlanifySession() {
    if (session_status() === PHP_SESSION_ACTIVE) {
        return;
    }
    session_set_cookie_params([
        'lifetime' => 0,
        'path' => '/',
        'httponly' => true,
        'samesite' => 'Lax',
        'secure' => !empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off'
    ]);
    session_start();
}

/* Mint a fresh 6-digit code: the hash lands in users, the plaintext only
   ever exists here. mail() is attempted for real; a box with no MTA
   (local dev) fails, and the plaintext is then parked in the session so
   verify.php can print it — a working mail server never stores it. */
function issueVerificationCode($userId, $email) {
    $code = str_pad((string) random_int(0, 999999), 6, '0', STR_PAD_LEFT);

    try {
        $cnx = getCnx();
        $stmt = $cnx->prepare(
            "UPDATE users
                SET verify_code_hash = ?,
                    verify_expires_at = DATE_ADD(NOW(), INTERVAL 10 MINUTE),
                    verify_sent_at = NOW()
              WHERE id = ?"
        );
        $stmt->execute([password_hash($code, PASSWORD_DEFAULT), (int) $userId]);
    } catch (PDOException $e) {
        error_log($e->getMessage());
        return false;
    }

    $body = "Your Planify verification code is:\n\n    " . $code . "\n\n"
          . "It expires in 10 minutes. If you did not create a Planify account, "
          . "you can safely ignore this message.\n\n— Planify";
    $sent = @mail(
        $email,
        'Your Planify verification code',
        $body,
        "From: Planify <no-reply@planify.local>\r\nContent-Type: text/plain; charset=utf-8\r\n"
    );

    $_SESSION['verify_mail_ok'] = (bool) $sent;
    if ($sent) {
        unset($_SESSION['verify_code_plain']);
    } else {
        $_SESSION['verify_code_plain'] = $code;
    }

    return true;
}

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    header('Allow: POST');
    authErrorPage(405, 'Please submit the registration form.');
}

planifyStartSession();

    // Determine which form was submitted
    $action = $_POST['action'] ?? 'register';
    $csrfBack = $action === 'login' ? 'login' : 'register';

    if (!planifyVerifyCsrfToken(planifyExtractCsrfToken())) {
        authErrorPage(403, 'Your session security token is missing or expired. Please reload the page and try again.', $csrfBack);
    }

    // EMAIL VERIFICATION — check the 6-digit code, or mint a new one.
    // The session from register/login identifies the account; neither the
    // code nor the address ever travels in a URL.
    if ($action === 'verify') {
        startPlanifySession();
        $uid = (int) ($_SESSION['user_id'] ?? 0);
        $user = $uid ? findUserById($uid) : null;
        if (!$user) {
            authErrorPage(401, 'Sign in to verify your e-mail address.', 'login');
        }
        if (!empty($user['email_verified_at'])) {
            header('Location: ../public/index.php#dashboard');
            exit;
        }

        $code = trim($_POST['code'] ?? '');
        if (!preg_match('/^\d{6}$/', $code)) {
            authErrorPage(400, 'Enter the 6-digit code from your e-mail.', 'verify');
        }

        $attempts = (int) ($_SESSION['verify_attempts'] ?? 0);
        if ($attempts >= 5) {
            // burn the code — a fresh one has to be requested
            try {
                $cnx = getCnx();
                $cnx->prepare("UPDATE users SET verify_code_hash = NULL, verify_expires_at = NULL WHERE id = ?")
                    ->execute([$uid]);
            } catch (PDOException $e) {
                error_log($e->getMessage());
            }
            unset($_SESSION['verify_attempts'], $_SESSION['verify_code_plain']);
            authErrorPage(429, 'Too many attempts — request a new code.', 'verify');
        }

        if (empty($user['verify_code_hash']) || empty($user['verify_expires_at'])
            || strtotime($user['verify_expires_at']) < time()) {
            authErrorPage(400, 'That code has expired — request a new one.', 'verify');
        }

        if (!password_verify($code, $user['verify_code_hash'])) {
            $_SESSION['verify_attempts'] = $attempts + 1;
            authErrorPage(401, 'That code is not correct.', 'verify');
        }

        try {
            $cnx = getCnx();
            $cnx->prepare(
                "UPDATE users
                    SET email_verified_at = NOW(),
                        verify_code_hash = NULL,
                        verify_expires_at = NULL,
                        verify_sent_at = NULL
                  WHERE id = ?"
            )->execute([$uid]);
        } catch (PDOException $e) {
            error_log($e->getMessage());
            authErrorPage(500, 'Something went wrong while saving your verification.', 'verify');
        }

        unset($_SESSION['verify_attempts'], $_SESSION['verify_code_plain'], $_SESSION['verify_mail_ok']);
        header('Location: ../public/index.php#dashboard');
        exit;
    }

    if ($action === 'resend-code') {
        startPlanifySession();
        $uid = (int) ($_SESSION['user_id'] ?? 0);
        $user = $uid ? findUserById($uid) : null;
        if (!$user) {
            authErrorPage(401, 'Sign in to verify your e-mail address.', 'login');
        }
        if (!empty($user['email_verified_at'])) {
            header('Location: ../public/index.php#dashboard');
            exit;
        }
        // one code every 30 seconds — the page counts down, this enforces it
        $last = $user['verify_sent_at'] ? strtotime($user['verify_sent_at']) : 0;
        if ($last && (time() - $last) < 30) {
            header('Location: ../public/verify.php?resent=cooldown');
            exit;
        }
        issueVerificationCode($user['id'], $user['email']);
        unset($_SESSION['verify_attempts']);
        header('Location: ../public/verify.php?resent=1');
        exit;
    }

    // LOGIN HANDLER
    if ($action === 'login') {

        // Receive login credentials
        $identity = trim($_POST['identity'] ?? '');
        $password = $_POST['password'] ?? '';

        // Check required fields
        if ($identity === '' || $password === '') {
            authErrorPage(400, 'Please enter your identity and password.');
        }

        $ip = $_SERVER['REMOTE_ADDR'] ?? '';

        // Too many recent failures for this identity or this address: refuse
        // before the account is looked up or the hash is touched, and do NOT
        // record the refusal — recording it would let anyone keep a victim
        // locked out forever by hammering their name.
        $lockout = loginLockoutState($identity, $ip);
        if ($lockout['retry'] > 0) {
            header('Retry-After: ' . $lockout['retry']);
            authErrorPage(429, 'Too many failed sign-in attempts. Try again in ' . $lockout['retry'] . ' seconds.');
        }

        // Find account using email, username or phone number
        $user = findUserByIdentity($identity);

        // An unknown name or an OAuth-only account (NULL/empty password_hash) still pays for
        // one hash comparison against a decoy so timing cannot probe accounts and NULL hashes
        // can never authenticate via password login.
        $hasLocalPassword = $user && is_string($user['password_hash'] ?? null) && $user['password_hash'] !== '';
        $hash = $hasLocalPassword ? $user['password_hash'] : LOGIN_DECOY_HASH;
        $verified = password_verify($password, $hash) && $hasLocalPassword;

        // Verify account and password
        if (!$user || !$verified) {
            recordLoginFailure($identity, $ip);
            authErrorPage(401, 'Invalid identity or password.');
        }

        // A correct password empties this identity's slate of failures, so a
        // user who mistyped a few times is never left waiting out a lockout.
        clearLoginFailures($identity);

        // A creator ban locks the account out entirely
        if (!empty($user['banned'])) {
            $reason = trim((string) ($user['ban_reason'] ?? ''));
            authErrorPage(403, $reason !== '' ? 'Account suspended: ' . $reason : 'This account has been suspended.');
        }

        // Regenerate session ID and rotate CSRF token to prevent session/token fixation
        session_regenerate_id(true);
        planifyRotateCsrfToken();

        // Store authenticated user information
        $_SESSION['user_id'] = $user['id'];
        $_SESSION['username'] = $user['username'];
        $_SESSION['first_name'] = $user['first_name'];
        $_SESSION['email'] = $user['email'];
        $_SESSION['role'] = $user['role'] ?? null;

        // The workspace opens only once the address is confirmed — the
        // session above is already live, so verify.php knows exactly who
        // is signing in (existing accounts were verified at ship time).
        if (empty($user['email_verified_at'])) {
            header('Location: ../public/verify.php');
            exit;
        }

        // The creators land on their own dashboard; everyone else on the workspace
        $destination = (roleIsCreator($user['role'] ?? null)
            || isCreatorAccount($user['username'], $user['email']))
            ? '#creator'
            : '#dashboard';
        header('Location: ../public/index.php' . $destination);
        exit;
}


$firstName = trim($_POST['first_name'] ?? '');
$lastName = trim($_POST['last_name'] ?? '');
$username = trim($_POST['username'] ?? '');
// Stored as typed — university addresses are case-sensitive format-wise
// (Prenom.Nom@emsi-edu.ma) and the profile editor validates them again.
$email = trim($_POST['email'] ?? '');
$password = $_POST['password'] ?? '';
$confirmPassword = $_POST['confirm_password'] ?? '';
$registrationType = $_POST['registration_type'] ?? '';
$university = $_POST['university'] ?? null;

if ($university === '') {
    $university = null;
}

if (!checkRequiredFields($firstName, $lastName, $username, $email, $password, $confirmPassword)) {
    authErrorPage(400, 'Please complete all required fields.', 'register');
}

if (mb_strlen($firstName) > 100 || mb_strlen($lastName) > 100) {
    authErrorPage(400, 'First name and last name must be 100 characters or fewer.', 'register');
}

if (mb_strlen($email) > 150) {
    authErrorPage(400, 'Email address must be 150 characters or fewer.', 'register');
}

if (!verifyUsername($username)) {
    authErrorPage(400, 'Username must be 5-20 characters and contain only lowercase letters, numbers, and don\'t start or end with an underscore.', 'register');
}

if (!verifyPassword($password)) {
    authErrorPage(400, 'Password must contain at least 8 characters, one uppercase letter, one lowercase letter, one number, and one special character.', 'register');
}

if (filter_var($email, FILTER_VALIDATE_EMAIL) === false) {
    authErrorPage(400, 'Please enter a valid email address.', 'register');
}

if (!checkPasswordMatch($password, $confirmPassword)) {
    authErrorPage(400, 'Passwords do not match.', 'register');
}

if (!verifyEmail($email, $registrationType, $university)) {
    authErrorPage(400, $registrationType === 'university'
        ? 'Please use the university e-mail format for the selected university — e.g. Prenom.Nom@emsi-edu.ma.'
        : 'Please choose a valid registration method and email address.', 'register');
}



// Check whether the email is already registered
if (findUserByEmail($email)) {
    authErrorPage(409, 'This email is already registered.', 'register');
}

// Check whether the username is already taken
if (findUserByUsername($username)) {
    authErrorPage(409, 'This username is already taken.', 'register');
}

// Save the new account
$userId = addUser(
    $firstName,
    $lastName,
    $username,
    $email,
    $password,
    $registrationType,
    $university
);

if ($userId === false) {
    authErrorPage(500, 'Something went wrong while creating your account.', 'register');
}

// Sign the new account in immediately: verify.php is session-bound (see
// issueVerificationCode), so the confirmation step knows whose address
// it is checking without putting anything sensitive in the URL.
startPlanifySession();
session_regenerate_id(true);
$newUser = findUserByUsername($username);
$_SESSION['user_id'] = (int) $userId;
$_SESSION['username'] = $username;
$_SESSION['first_name'] = $firstName;
$_SESSION['email'] = $email;
$_SESSION['role'] = ($newUser && !empty($newUser['role'])) ? $newUser['role'] : null;
unset($_SESSION['verify_attempts']);
issueVerificationCode((int) $userId, $email);
// The registration form's token cannot be replayed against the fresh session
planifyRotateCsrfToken();
planifySendSecurityHeaders(true);

// Registration successful → the verification page (still a 302, as before)
header('Location: ../public/verify.php?registered=1');
exit;

?>