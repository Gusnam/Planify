<?php

require_once __DIR__ . '/../models/User.php';

if (session_status() === PHP_SESSION_NONE) {
    session_start();
}

header('Content-Type: application/json; charset=utf-8');

// Authentication check
if (!isset($_SESSION['user_id'])) {
    http_response_code(401);

    echo json_encode([
        'success' => false,
        'message' => 'You must be logged in.'
    ]);

    exit;
}

$userId = (int) $_SESSION['user_id'];

// GET: Retrieve profile
if ($_SERVER['REQUEST_METHOD'] === 'GET') {

    $user = getUserProfile($userId);

    if ($user === false) {
        http_response_code(500);

        echo json_encode([
            'success' => false,
            'message' => 'Unable to retrieve your profile.'
        ]);

        exit;
    }

    if ($user === null) {
        http_response_code(404);

        echo json_encode([
            'success' => false,
            'message' => 'User profile not found.'
        ]);

        exit;
    }

    echo json_encode([
        'success' => true,
        'user' => $user
    ]);

    exit;
}

// POST: Update profile
if ($_SERVER['REQUEST_METHOD'] === 'POST') {

    $firstName = trim($_POST['first_name'] ?? '');
    $lastName = trim($_POST['last_name'] ?? '');
    $username = trim($_POST['username'] ?? '');
    $email = trim($_POST['email'] ?? '');
    $university = trim($_POST['university'] ?? '');

    $timezone = trim($_POST['timezone'] ?? '');
    $bio = trim($_POST['bio'] ?? '');

    // Retrieve current profile
    $currentUser = getUserProfile($userId);

    if ($currentUser === false) {
        http_response_code(500);

        echo json_encode([
            'success' => false,
            'message' => 'Unable to retrieve your current profile.'
        ]);

        exit;
    }

    if ($currentUser === null) {
        http_response_code(404);

        echo json_encode([
            'success' => false,
            'message' => 'User profile not found.'
        ]);

        exit;
    }

    // Protect university account email and university
    if ($currentUser['registration_type'] === 'university') {

        $email = $currentUser['email'];
        $university = $currentUser['university'];
    }

    // Preserve existing values if optional fields are omitted
    if ($timezone === '') {
        $timezone = $currentUser['timezone'];
    }

    // Required fields
    if (
        $firstName === '' ||
        $lastName === '' ||
        $username === '' ||
        $email === ''
    ) {
        http_response_code(400);

        echo json_encode([
            'success' => false,
            'message' => 'Please complete all required fields.'
        ]);

        exit;
    }

    // Validate email
    if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
        http_response_code(400);

        echo json_encode([
            'success' => false,
            'message' => 'Please enter a valid email address.'
        ]);

        exit;
    }

    // Validate username
    if (!preg_match('/^[a-z0-9][a-z0-9_]{3,18}[a-z0-9]$/', $username)) {
        http_response_code(400);

        echo json_encode([
            'success' => false,
            'message' => 'Username must contain 5 to 20 characters, lowercase letters, numbers, or underscores. It cannot start or end with an underscore.'
        ]);

        exit;
    }

    // Validate timezone
    $validTimezones = DateTimeZone::listIdentifiers();

    if (
        $timezone !== 'UTC' &&
        !in_array($timezone, $validTimezones, true)
    ) {
        http_response_code(400);

        echo json_encode([
            'success' => false,
            'message' => 'Please select a valid timezone.'
        ]);

        exit;
    }

    // Validate bio length
    if (strlen($bio) > 1000) {
        http_response_code(400);

        echo json_encode([
            'success' => false,
            'message' => 'Your bio cannot exceed 1000 characters.'
        ]);

        exit;
    }

    // Check whether email belongs to another user
    $existingEmail = findUserByEmail($email);

    if ($existingEmail === false) {
        http_response_code(500);

        echo json_encode([
            'success' => false,
            'message' => 'Unable to verify email availability.'
        ]);

        exit;
    }

    if (
        $existingEmail &&
        (int) $existingEmail['id'] !== $userId
    ) {
        http_response_code(409);

        echo json_encode([
            'success' => false,
            'message' => 'This email is already used by another account.'
        ]);

        exit;
    }

    // Check whether username belongs to another user
    $existingUsername = findUserByUsername($username);

    if ($existingUsername === false) {
        http_response_code(500);

        echo json_encode([
            'success' => false,
            'message' => 'Unable to verify username availability.'
        ]);

        exit;
    }

    if (
        $existingUsername &&
        (int) $existingUsername['id'] !== $userId
    ) {
        http_response_code(409);

        echo json_encode([
            'success' => false,
            'message' => 'This username is already taken.'
        ]);

        exit;
    }

    // Update profile
    $updated = updateUserProfile(
        $userId,
        $firstName,
        $lastName,
        $username,
        $email,
        $university !== '' ? $university : null,
        $timezone,
        $bio !== '' ? $bio : null
    );

    if (!$updated) {
        http_response_code(500);

        echo json_encode([
            'success' => false,
            'message' => 'Unable to update your profile.'
        ]);

        exit;
    }

    // Refresh session information
    $_SESSION['username'] = $username;
    $_SESSION['first_name'] = $firstName;

    echo json_encode([
        'success' => true,
        'message' => 'Your profile has been updated successfully.'
    ]);

    exit;
}

// Unsupported request method
http_response_code(405);

echo json_encode([
    'success' => false,
    'message' => 'Method not allowed.'
]);

?>
