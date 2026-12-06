<?php
// controllers/AuthController.php
// connect to the database
require_once __DIR__ . '/../models/User.php';
require_once __DIR__ . '/../models/LoginAttempt.php';

function verifyEmail($email, $registrationType, $university = null) {
    $email = strtolower(trim($email));
    $university = strtolower(trim($university ?? ''));

    if (filter_var($email, FILTER_VALIDATE_EMAIL) === false) {
        return false;
    }

    if ($registrationType === 'normal') {
        return true;
    }

    $universities = [
        'emsi'  => 'emsi-edu.ma',
        'um5'   => 'um5.ac.ma',
        'uae'   => 'etu.uae.ac.ma',
        'usmba' => 'usmba.ac.ma',
        'uca'   => 'uca.ac.ma',
        'h2c'   => 'etu.univh2c.ma',
        'uit'   => 'uit.ac.ma'
    ];

    if ($registrationType === 'university') {
        if ($university === null || !isset($universities[$university])) {
            return false;
        }

        $atPosition = strrpos($email, '@');
        $emailDomain = substr($email, $atPosition + 1);
        return $emailDomain === $universities[$university];
    }

    return false;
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

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    http_response_code(405);
    header('Allow: POST');
    exit('Please submit the registration form.');

}
    // Determine which form was submitted
    $action = $_POST['action'] ?? 'register';

    // LOGIN HANDLER
    if ($action === 'login') {

        // Start the PHP session
        session_set_cookie_params([
            'lifetime' => 0,
            'path' => '/',
            'httponly' => true,
            'samesite' => 'Lax',
            'secure' => !empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off'
        ]);

        session_start();

        // Receive login credentials
        $identity = trim($_POST['identity'] ?? '');
        $password = $_POST['password'] ?? '';

        // Check required fields
        if ($identity === '' || $password === '') {
            http_response_code(400);
            exit('Please enter your identity and password.');
        }

        $ip = $_SERVER['REMOTE_ADDR'] ?? '';

        // Too many recent failures for this identity or this address: refuse
        // before the account is looked up or the hash is touched, and do NOT
        // record the refusal — recording it would let anyone keep a victim
        // locked out forever by hammering their name.
        $lockout = loginLockoutState($identity, $ip);
        if ($lockout['retry'] > 0) {
            http_response_code(429);
            header('Retry-After: ' . $lockout['retry']);
            exit('Too many failed sign-in attempts. Try again in ' . $lockout['retry'] . ' seconds.');
        }

        // Find account using email, username or phone number
        $user = findUserByIdentity($identity);

        // An unknown name still pays for one hash comparison (against a decoy),
        // so reply timing cannot be used to probe which accounts exist.
        $hash = $user ? $user['password_hash'] : LOGIN_DECOY_HASH;
        $verified = password_verify($password, $hash);

        // Verify account and password
        if (!$user || !$verified) {
            recordLoginFailure($identity, $ip);
            http_response_code(401);
            exit('Invalid identity or password.');
        }

        // A correct password empties this identity's slate of failures, so a
        // user who mistyped a few times is never left waiting out a lockout.
        clearLoginFailures($identity);

        // A creator ban locks the account out entirely
        if (!empty($user['banned'])) {
            http_response_code(403);
            $reason = trim((string) ($user['ban_reason'] ?? ''));
            exit($reason !== '' ? 'Account suspended: ' . $reason : 'This account has been suspended.');
        }

        // Regenerate session ID for security
        session_regenerate_id(true);

        // Store authenticated user information
        $_SESSION['user_id'] = $user['id'];
        $_SESSION['username'] = $user['username'];
        $_SESSION['first_name'] = $user['first_name'];
        $_SESSION['email'] = $user['email'];
        $_SESSION['role'] = $user['role'] ?? null;

        // Redirect to the Planify workspace
        header('Location: ../public/index.php#dashboard');
        exit;
}


$firstName = trim($_POST['first_name'] ?? '');
$lastName = trim($_POST['last_name'] ?? '');
$username = trim($_POST['username'] ?? '');
$email = strtolower(trim($_POST['email'] ?? ''));
$password = $_POST['password'] ?? '';
$confirmPassword = $_POST['confirm_password'] ?? '';
$registrationType = $_POST['registration_type'] ?? '';
$university = $_POST['university'] ?? null;

if ($university === '') {
    $university = null;
}

if (!checkRequiredFields($firstName, $lastName, $username, $email, $password, $confirmPassword)) {
    http_response_code(400);
    exit('Please complete all required fields.');
}

if (!verifyUsername($username)) {
    http_response_code(400);
    exit('Username must be 5-20 characters and contain only lowercase letters, numbers, and don\'t start or end with an underscore.');
}

if (!verifyPassword($password)) {
    http_response_code(400);
    exit('Password must contain at least 8 characters, one uppercase letter, one lowercase letter, one number, and one special character.');
}

if (filter_var($email, FILTER_VALIDATE_EMAIL) === false) {
    http_response_code(400);
    exit('Please enter a valid email address.');
}

if (!checkPasswordMatch($password, $confirmPassword)) {
    http_response_code(400);
    exit('Passwords do not match.');
}

if (!verifyEmail($email, $registrationType, $university)) {
    http_response_code(400);
    exit($registrationType === 'university'
        ? 'Please use an email address belonging to the selected university.'
        : 'Please choose a valid registration method and email address.');
}



// Check whether the email is already registered
if (findUserByEmail($email)) {
    http_response_code(409);
    exit('This email is already registered.');
}

// Check whether the username is already taken
if (findUserByUsername($username)) {
    http_response_code(409);
    exit('This username is already taken.');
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
    http_response_code(500);
    exit('Something went wrong while creating your account.');
}

// Registration successful
header('Location: ../public/login.php?registered=1');
exit;

?>