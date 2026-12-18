<?php

require_once __DIR__ . '/../config/database.php';

// Sign up functions
// Add a new user to the database
function addUser(
    $first_name,
    $last_name,
    $username,
    $email,
    $password,
    $registration_type,
    $university = null
) {
    try {
        $cnx = getCnx();

        $passwordHash = password_hash($password, PASSWORD_DEFAULT);

        $query = "INSERT INTO users
                  (first_name, last_name, username, email,
                   password_hash, registration_type, university)
                  VALUES (?, ?, ?, ?, ?, ?, ?)";

        $stmt = $cnx->prepare($query);

        $stmt->execute([
            $first_name,
            $last_name,
            $username,
            $email,
            $passwordHash,
            $registration_type,
            $university
        ]);

        return $cnx->lastInsertId();

    } catch (PDOException $e) {
        error_log($e->getMessage());
        return false;
    }
}

// Find a user by their email address
// Returns the row, null when nobody uses it, false on a database error —
// callers tell "not found" (null) apart from "lookup failed" (false).
function findUserByEmail($email) {
    try {
        $cnx = getCnx();

        $query = "SELECT * FROM users WHERE email = ? LIMIT 1";

        $stmt = $cnx->prepare($query);
        $stmt->execute([$email]);

        return $stmt->fetch() ?: null;

    } catch (PDOException $e) {
        error_log($e->getMessage());
        return false;
    }
}

// Find a user by their username (same row / null / false contract)
function findUserByUsername($username) {
    try {
        $cnx = getCnx();

        $query = "SELECT * FROM users WHERE username = ? LIMIT 1";

        $stmt = $cnx->prepare($query);
        $stmt->execute([$username]);

        return $stmt->fetch() ?: null;

    } catch (PDOException $e) {
        error_log($e->getMessage());
        return false;
    }
}

// Find a user by primary key (same row / null / false contract) — the
// verification flow resolves the session's account with it.
function findUserById($id) {
    try {
        $cnx = getCnx();

        $query = "SELECT * FROM users WHERE id = ? LIMIT 1";

        $stmt = $cnx->prepare($query);
        $stmt->execute([(int) $id]);

        return $stmt->fetch() ?: null;

    } catch (PDOException $e) {
        error_log($e->getMessage());
        return false;
    }
}

// Profile functions:
// Columns of the public profile (everything the Profile & Settings page edits)
const PROFILE_COLUMNS = [
    'first_name', 'last_name', 'email', 'university', 'role', 'timezone',
    'banner_style', 'banner',
    'bio', 'pronouns', 'company', 'location', 'url', 'public_email',
    'social_x', 'social_linkedin', 'social_github', 'avatar'
];

// Read the full profile of one user — account details + public profile fields
function getUserProfile($userId) {
    try {
        $cnx = getCnx();

        // Detect optional custom banner_path column cleanly so existing unmigrated
        // databases keep working seamlessly until migration_2026_12_18_custom_banners.sql runs.
        static $hasBannerPath = null;
        if ($hasBannerPath === null) {
            $colCheck = $cnx->query(
                "SELECT COUNT(*) FROM information_schema.COLUMNS
                 WHERE TABLE_SCHEMA = DATABASE()
                   AND TABLE_NAME = 'users'
                   AND COLUMN_NAME = 'banner_path'"
            );
            $hasBannerPath = $colCheck && (int) $colCheck->fetchColumn() === 1;
        }

        $columns = array_unique(array_merge(
            ['id', 'first_name', 'last_name', 'username', 'email',
             'phone_number', 'registration_type', 'university', 'date_created_user'],
            PROFILE_COLUMNS,
            $hasBannerPath ? ['banner_path'] : []
        ));

        $query = "SELECT " . implode(', ', $columns) . "
                  FROM users
                  WHERE id = ?
                  LIMIT 1";

        $stmt = $cnx->prepare($query);
        $stmt->execute([$userId]);

        $row = $stmt->fetch();
        if (!$row) {
            return null;
        }
        if (!$hasBannerPath) {
            $row['banner_path'] = null;
        }
        return $row;

    } catch (PDOException $e) {
        error_log("Profile retrieval failed: " . $e->getMessage());
        return false;
    }
}

// Update the profile fields that were actually sent (partial update)
function updateUserProfileFields($userId, array $fields) {
    $known = array_intersect(array_keys($fields), PROFILE_COLUMNS);
    if (empty($known)) {
        return true;
    }

    try {
        $cnx = getCnx();

        $sets = [];
        $values = [];
        foreach ($known as $column) {
            $sets[] = "`$column` = ?";
            $values[] = $fields[$column];
        }
        $values[] = $userId;

        $query = "UPDATE users SET " . implode(', ', $sets) . " WHERE id = ?";
        $stmt = $cnx->prepare($query);
        $stmt->execute($values);

        return true;

    } catch (PDOException $e) {
        error_log($e->getMessage());
        return false;
    }
}

// Login functions:
// Find a user by their identity (email, username, or phone number)
function findUserByIdentity($identity) {
    try {
        $cnx = getCnx();

        $query = "SELECT * FROM users
                  WHERE email = ?
                     OR username = ?
                     OR phone_number = ?
                  LIMIT 1";

        $stmt = $cnx->prepare($query);

        $stmt->execute([
            $identity,
            $identity,
            $identity
        ]);

        return $stmt->fetch();

    } catch (PDOException $e) {
        error_log($e->getMessage());
        return false;
    }
}

// Update a user's profile (the full identity block, as posted by the settings form)
function updateUserProfile($userId, $firstName, $lastName, $username, $email, $university) {
    try {
        $cnx = getCnx();

        $query = "UPDATE users
                  SET first_name = ?,
                      last_name = ?,
                      username = ?,
                      email = ?,
                      university = ?
                  WHERE id = ?";

        $stmt = $cnx->prepare($query);

        return $stmt->execute([
            $firstName,
            $lastName,
            $username,
            $email,
            $university,
            $userId
        ]);

    } catch (PDOException $e) {
        error_log("Profile update failed: " . $e->getMessage());
        return false;
    }
}


?>