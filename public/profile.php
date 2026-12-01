<?php

// public/profile.php — read / update the signed-in user's public profile
// GET  -> { authenticated: true, profile: {...} }
// POST -> partial update: only the JSON keys present are written
//         { ok: true, profile: {...} } | { error: "..." }

// Same session cookie settings as login
session_set_cookie_params([
    'lifetime' => 0,
    'path' => '/',
    'httponly' => true,
    'samesite' => 'Lax',
    'secure' => !empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off'
]);

session_start();

header('Content-Type: application/json; charset=utf-8');

require_once __DIR__ . '/../models/User.php';

if (!isset($_SESSION['user_id'])) {
    http_response_code(401);
    echo json_encode(['error' => 'You need to sign in first.']);
    exit;
}

$userId = (int) $_SESSION['user_id'];

// ---------------------------------------------------------------- GET: read
if ($_SERVER['REQUEST_METHOD'] === 'GET') {
    $profile = getUserProfile($userId);

    if ($profile === false) {
        http_response_code(500);
        echo json_encode(['error' => 'Could not load your profile.']);
        exit;
    }

    echo json_encode(['authenticated' => true, 'profile' => $profile]);
    exit;
}

// ---------------------------------------------------------------- POST: save
if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    http_response_code(405);
    header('Allow: GET, POST');
    echo json_encode(['error' => 'Use GET to read or POST to save.']);
    exit;
}

$payload = json_decode(file_get_contents('php://input'), true);

if (!is_array($payload)) {
    http_response_code(400);
    echo json_encode(['error' => 'Invalid request body.']);
    exit;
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

$allowedRoles = ['Student', 'Service provider', 'Student & Service provider'];

function fail($code, $message) {
    http_response_code($code);
    echo json_encode(['error' => $message]);
    exit;
}

function cleanText($value, $max, $label) {
    $value = trim((string) $value);
    if (mb_strlen($value) > $max) {
        fail(400, "$label must be $max characters or fewer.");
    }
    return $value;
}

function cleanUrl($value, $label) {
    $value = trim((string) $value);
    if ($value === '') {
        return '';
    }
    if (filter_var($value, FILTER_VALIDATE_URL) === false ||
        !preg_match('#^https?://#i', $value)) {
        fail(400, "$label must be a valid http(s) link.");
    }
    if (strlen($value) > 255) {
        fail(400, "$label must be 255 characters or fewer.");
    }
    return $value;
}

$updates = [];

foreach (array_keys($payload) as $key) {
    switch ($key) {

        case 'first_name':
            $updates['first_name'] = cleanText($payload[$key], 100, 'First name');
            break;

        case 'last_name':
            $updates['last_name'] = cleanText($payload[$key], 100, 'Last name');
            break;

        case 'email':
            $email = strtolower(trim((string) $payload[$key]));
            if (filter_var($email, FILTER_VALIDATE_EMAIL) === false) {
                fail(400, 'Please enter a valid email address.');
            }
            if (strlen($email) > 150) {
                fail(400, 'Email address must be 150 characters or fewer.');
            }
            $existing = findUserByEmail($email);
            if ($existing && (int) $existing['id'] !== $userId) {
                fail(409, 'That email address is already in use.');
            }
            $updates['email'] = $email;
            break;

        case 'university':
            $university = trim((string) $payload[$key]);
            if ($university !== '' && !isset($universities[$university])) {
                fail(400, 'Unknown university.');
            }
            $updates['university'] = $university === '' ? null : $university;
            break;

        case 'role':
            $role = trim((string) $payload[$key]);
            if ($role !== '' && !in_array($role, $allowedRoles, true)) {
                fail(400, 'Unknown role.');
            }
            $updates['role'] = $role === '' ? null : $role;
            break;

        case 'timezone':
            $timezone = trim((string) $payload[$key]);
            if (!in_array($timezone, timezone_identifiers_list(), true)) {
                fail(400, 'Unknown timezone.');
            }
            $updates['timezone'] = $timezone;
            break;

        case 'banner_style':
            $style = trim((string) $payload[$key]);
            $allowedBanners = ['aurora', 'sunset', 'ocean', 'violet', 'mono', 'none'];
            if (!in_array($style, $allowedBanners, true)) {
                fail(400, 'Unknown banner style.');
            }
            $updates['banner_style'] = $style;
            break;

        case 'bio':
            $updates['bio'] = cleanText($payload[$key], 500, 'Bio');
            break;

        case 'pronouns':
            $updates['pronouns'] = cleanText($payload[$key], 50, 'Pronouns');
            break;

        case 'company':
            $updates['company'] = cleanText($payload[$key], 100, 'Company');
            break;

        case 'location':
            $updates['location'] = cleanText($payload[$key], 100, 'Location');
            break;

        case 'url':
            $updates['url'] = cleanUrl($payload[$key], 'Website');
            break;

        case 'public_email':
            $publicEmail = trim((string) $payload[$key]);
            if ($publicEmail !== '' && filter_var($publicEmail, FILTER_VALIDATE_EMAIL) === false) {
                fail(400, 'Public email must be a valid email address.');
            }
            $updates['public_email'] = $publicEmail === '' ? null : $publicEmail;
            break;

        case 'social_x':
        case 'social_linkedin':
        case 'social_github':
            $updates[$key] = cleanUrl($payload[$key], 'Social link');
            break;

        case 'avatar':
            $avatar = (string) $payload[$key];
            if ($avatar === '') {
                $updates['avatar'] = null;
                break;
            }
            // only a real png/jpeg data URL, decoded and size-checked
            if (strlen($avatar) > 4 * 1024 * 1024) {
                fail(400, 'Profile photo must be 2 MB or less.');
            }
            if (!preg_match('#^data:image/(png|jpe?g);base64,#', $avatar, $m)) {
                fail(400, 'Profile photo must be a JPG or PNG image.');
            }
            $binary = base64_decode(substr($avatar, strpos($avatar, ',') + 1), true);
            if ($binary === false || @getimagesizefromstring($binary) === false) {
                fail(400, 'Profile photo could not be read.');
            }
            $updates['avatar'] = $avatar;
            break;

        default:
            // unknown keys are ignored on purpose (partial update contract)
            break;
    }
}

if (empty($updates)) {
    fail(400, 'Nothing to save.');
}

if (updateUserProfile($userId, $updates) === false) {
    fail(500, 'Something went wrong while saving your profile.');
}

$profile = getUserProfile($userId);
if ($profile === false) {
    fail(500, 'Profile saved, but it could not be read back.');
}

echo json_encode(['ok' => true, 'profile' => $profile]);
exit;

?>