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

// Retrieve a user's profile using their ID
function getUserProfile($userId) {
    try {
        $cnx = getCnx();

        $query = "SELECT
                    id,
                    first_name,
                    last_name,
                    username,
                    email,
                    phone_number,
                    registration_type,
                    university,
                    role,
                    timezone,
                    bio,
                    date_created_user
                  FROM users
                  WHERE id = ?
                  LIMIT 1";

        $stmt = $cnx->prepare($query);
        $stmt->execute([$userId]);

        return $stmt->fetch();

    } catch (PDOException $e) {
        error_log("Profile retrieval failed: " . $e->getMessage());
        return false;
    }
}

// Update a user's profile
function updateUserProfile(
    $userId,
    $firstName,
    $lastName,
    $username,
    $email,
    $university,
    $timezone,
    $bio
) {
    try {
        $cnx = getCnx();

        // Notice: role is intentionally NOT updated here.
        $query = "UPDATE users
                  SET first_name = ?,
                      last_name = ?,
                      username = ?,
                      email = ?,
                      university = ?,
                      timezone = ?,
                      bio = ?
                  WHERE id = ?";

        $stmt = $cnx->prepare($query);

        return $stmt->execute([
            $firstName,
            $lastName,
            $username,
            $email,
            $university,
            $timezone,
            $bio,
            $userId
        ]);

    } catch (PDOException $e) {
        error_log("Profile update failed: " . $e->getMessage());
        return false;
    }
}

?>
