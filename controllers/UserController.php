<?php

require_once __DIR__ . '/../config/security.php';
require_once __DIR__ . '/../config/banner.php';
require_once __DIR__ . '/../models/User.php';
require_once __DIR__ . '/../models/Role.php';

planifyStartSession();
planifySendSecurityHeaders(false);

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

    $user['banner_animated'] = !empty($user['banner_path'])
        ? bannerStoredFileIsAnimated((string) $user['banner_path'])
        : false;

    echo json_encode([
        'success' => true,
        'user' => $user
    ]);

    exit;
}

// Helpers for the optional public-profile fields
function fail($code, $message) {
    http_response_code($code);
    echo json_encode([
        'success' => false,
        'message' => $message
    ]);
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

function validateSelfServiceRoleUpdate(array $currentUser, $rawRole): array {
    if (!is_string($rawRole)) {
        return ['ok' => false, 'code' => 400, 'message' => 'Invalid role value.'];
    }

    $submittedRole = trim($rawRole);
    if ($submittedRole === '') {
        return ['ok' => false, 'code' => 400, 'message' => 'Role cannot be empty.'];
    }

    // Determine effective role from the fresh database record, independent of session state.
    $currentEffectiveRole = isCreatorAccount($currentUser['username'] ?? '', $currentUser['email'] ?? '')
        ? ROLE_CREATOR
        : roleNormalize($currentUser['role'] ?? null);

    if ($currentEffectiveRole === ROLE_CREATOR || $currentEffectiveRole === ROLE_BOTH) {
        return ['ok' => false, 'code' => 403, 'message' => 'Your current role cannot be changed from profile settings.'];
    }

    if (!in_array($submittedRole, ROLE_CHOICEABLE, true)) {
        if ($submittedRole === ROLE_BOTH || $submittedRole === ROLE_CREATOR) {
            return ['ok' => false, 'code' => 403, 'message' => 'You cannot assign yourself this role.'];
        }
        return ['ok' => false, 'code' => 400, 'message' => 'Unknown role.'];
    }

    return ['ok' => true, 'role' => $submittedRole];
}

// POST: Update profile
if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    planifyRequireCsrfJson();

    // The settings form always posts the first name; lighter posts (photo,
    // role, banner style) only carry the fields they change.
    $isFullSave = isset($_POST['first_name']);

    $firstName = trim($_POST['first_name'] ?? '');
    $lastName = trim($_POST['last_name'] ?? '');
    $username = trim($_POST['username'] ?? '');
    $email = trim($_POST['email'] ?? '');
    $university = trim($_POST['university'] ?? '');

    // Protect university account email from modification
    $currentUser = getUserProfile($userId);

    if (!$currentUser) {
        http_response_code(404);
        echo json_encode([
            'success' => false,
            'message' => 'User profile not found.'
        ]);
        exit;
    }

    try {
        $banStmt = getCnx()->prepare('SELECT banned FROM users WHERE id = ? LIMIT 1');
        $banStmt->execute([$userId]);
        $banRow = $banStmt->fetch(PDO::FETCH_ASSOC);
        if (!$banRow) {
            fail(401, 'Your account could not be verified.');
        }
        if (!empty($banRow['banned'])) {
            fail(403, 'Your account is suspended.');
        }
    } catch (PDOException $e) {
        error_log('Profile actor verification failed: ' . $e->getMessage());
        fail(500, 'Unable to verify your account status.');
    }

    // A university account's address and selection are frozen — but only
    // once a university is actually on file. A sign-up that somehow ended
    // up without one gets a single chance to complete it here.
    $currentUniversity = trim((string) ($currentUser['university'] ?? ''));

    if ($currentUser['registration_type'] === 'university' && $currentUniversity !== '') {

        // Preserve original university email
        $email = $currentUser['email'];

        // Preserve original university selection
        $university = $currentUser['university'];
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

    $validatedRole = null;
    if (array_key_exists('role', $_POST)) {
        $roleCheck = validateSelfServiceRoleUpdate($currentUser, $_POST['role']);
        if (!$roleCheck['ok']) {
            fail($roleCheck['code'], $roleCheck['message']);
        }
        $validatedRole = $roleCheck['role'];
    }

    if ($isFullSave) {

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

        if (mb_strlen($firstName) > 100 || mb_strlen($lastName) > 100) {
            fail(400, 'First name and last name must be 100 characters or fewer.');
        }

        if (mb_strlen($email) > 150) {
            fail(400, 'Email address must be 150 characters or fewer.');
        }

        // Email validation
        if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
            http_response_code(400);
            echo json_encode([
                'success' => false,
                'message' => 'Please enter a valid email address.'
            ]);
            exit;
        }

        // Username validation: 5-20 characters, lowercase letters, numbers, underscores, cannot start or end with an underscore
        if (!preg_match('/^[a-z0-9][a-z0-9_]{3,18}[a-z0-9]$/', $username)) {
            http_response_code(400);

            echo json_encode([
                'success' => false,
                'message' => 'Username must contain 5 to 20 characters, lowercase letters, numbers, underscores, cannot start or end with an underscore.'
            ]);

            exit;
        }

        // University must come from the shared list (empty means "none")
        if ($university !== '' && $university !== null && !isset($universities[$university])) {
            fail(400, 'Unknown university.');
        }

        // Check whether email belongs to another user
        $existingEmail = findUserByEmail($email);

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
            $university !== '' ? $university : null
        );

        if (!$updated) {
            http_response_code(500);
            echo json_encode([
                'success' => false,
                'message' => 'Unable to update your profile.'
            ]);
            exit;
        }

        // Refresh username stored in session
        $_SESSION['username'] = $username;
        $_SESSION['first_name'] = $firstName;
    }

    // Optional public-profile fields (role, bio, banner, photo, socials...)
    $fields = [];

    foreach (array_keys($_POST) as $key) {
        switch ($key) {

            case 'role':
                $fields['role'] = $validatedRole;
                break;

            case 'timezone':
                $timezone = trim((string) $_POST[$key]);
                // An empty value means the form had nothing to say — keep the
                // timezone already stored instead of rejecting the save.
                if ($timezone === '') {
                    break;
                }
                if (!in_array($timezone, timezone_identifiers_list(), true)) {
                    fail(400, 'Unknown timezone.');
                }
                $fields['timezone'] = $timezone;
                break;

            case 'banner_style':
                $style = trim((string) $_POST[$key]);
                $allowedBanners = ['aurora', 'sunset', 'ocean', 'violet', 'mono', 'forest', 'rose', 'none'];
                if (!in_array($style, $allowedBanners, true)) {
                    fail(400, 'Unknown banner style.');
                }
                $fields['banner_style'] = $style;
                break;

            case 'banner':
                // the cover photo that sits on top of the animated gradient —
                // same contract as avatar: an empty value clears it, anything
                // else must be a real png/jpeg data URL, size-checked
                $banner = (string) $_POST[$key];
                if ($banner === '') {
                    $fields['banner'] = null;
                    break;
                }
                if (strlen($banner) > 4 * 1024 * 1024) {
                    fail(400, 'Cover image must be 4 MB or less.');
                }
                if (!preg_match('#^data:image/(png|jpe?g);base64,#', $banner)) {
                    fail(400, 'Cover image must be a JPG or PNG image.');
                }
                $binary = base64_decode(substr($banner, strpos($banner, ',') + 1), true);
                if ($binary === false || @getimagesizefromstring($binary) === false) {
                    fail(400, 'Cover image could not be read.');
                }
                $fields['banner'] = $banner;
                break;

            case 'bio':
                $fields['bio'] = cleanText($_POST[$key], 500, 'Bio');
                break;

            case 'pronouns':
                $fields['pronouns'] = cleanText($_POST[$key], 50, 'Pronouns');
                break;

            case 'company':
                $fields['company'] = cleanText($_POST[$key], 100, 'Company');
                break;

            case 'location':
                $fields['location'] = cleanText($_POST[$key], 100, 'Location');
                break;

            case 'url':
                $fields['url'] = cleanUrl($_POST[$key], 'Website');
                break;

            case 'public_email':
                $publicEmail = trim((string) $_POST[$key]);
                if ($publicEmail !== '' && filter_var($publicEmail, FILTER_VALIDATE_EMAIL) === false) {
                    fail(400, 'Public email must be a valid email address.');
                }
                $fields['public_email'] = $publicEmail === '' ? null : $publicEmail;
                break;

            case 'social_x':
            case 'social_linkedin':
            case 'social_github':
                $fields[$key] = cleanUrl($_POST[$key], 'Social link');
                break;

            case 'avatar':
                $avatar = (string) $_POST[$key];
                if ($avatar === '') {
                    $fields['avatar'] = null;
                    break;
                }
                // only a real png/jpeg data URL, decoded and size-checked
                if (strlen($avatar) > 4 * 1024 * 1024) {
                    fail(400, 'Profile photo must be 2 MB or less.');
                }
                if (!preg_match('#^data:image/(png|jpe?g);base64,#', $avatar)) {
                    fail(400, 'Profile photo must be a JPG or PNG image.');
                }
                $binary = base64_decode(substr($avatar, strpos($avatar, ',') + 1), true);
                if ($binary === false || @getimagesizefromstring($binary) === false) {
                    fail(400, 'Profile photo could not be read.');
                }
                $fields['avatar'] = $avatar;
                break;

            default:
                // the identity fields handled above, and anything unknown, are ignored here
                break;
        }
    }

    if (!empty($fields)) {
        if (updateUserProfileFields($userId, $fields) === false) {
            fail(500, 'Unable to update your profile.');
        }
        if (array_key_exists('role', $fields)) {
            $_SESSION['role'] = $fields['role'];
        }
    } elseif (!$isFullSave) {
        fail(400, 'Nothing to save.');
    }

    $user = getUserProfile($userId);
    if (is_array($user)) {
        $user['banner_animated'] = !empty($user['banner_path'])
            ? bannerStoredFileIsAnimated((string) $user['banner_path'])
            : false;
    }

    echo json_encode([
        'success' => true,
        'message' => 'Your profile has been updated successfully.',
        'user' => $user
    ]);

    exit;
}

// Unsupported request method
methodNotAllowed('GET, POST');

?>