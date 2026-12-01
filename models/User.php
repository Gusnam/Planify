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
function findUserByEmail($email) {
    try {
        $cnx = getCnx();

        $query = "SELECT * FROM users WHERE email = ? LIMIT 1";

        $stmt = $cnx->prepare($query);
        $stmt->execute([$email]);

        return $stmt->fetch();

    } catch (PDOException $e) {
        error_log($e->getMessage());
        return false;
    }
}

// Find a user by their username
function findUserByUsername($username) {
    try {
        $cnx = getCnx();

        $query = "SELECT * FROM users WHERE username = ? LIMIT 1";

        $stmt = $cnx->prepare($query);
        $stmt->execute([$username]);

        return $stmt->fetch();

    } catch (PDOException $e) {
        error_log($e->getMessage());
        return false;
    }
}

// Profile functions:
// Columns of the public profile (everything the Profile & Settings page edits)
const PROFILE_COLUMNS = [
    'first_name', 'last_name', 'email', 'university', 'role', 'timezone',
    'banner_style',
    'bio', 'pronouns', 'company', 'location', 'url', 'public_email',
    'social_x', 'social_linkedin', 'social_github', 'avatar'
];

// Read the full profile of one user
function getUserProfile($id) {
    try {
        $cnx = getCnx();

        $query = "SELECT id, username, " . implode(', ', PROFILE_COLUMNS) . "
                  FROM users WHERE id = ? LIMIT 1";

        $stmt = $cnx->prepare($query);
        $stmt->execute([$id]);

        $row = $stmt->fetch();
        return $row ?: false;

    } catch (PDOException $e) {
        error_log($e->getMessage());
        return false;
    }
}

// Update the profile fields that were actually sent (partial update)
function updateUserProfile($id, array $fields) {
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
        $values[] = $id;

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
