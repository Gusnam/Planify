<?php

// Configure the session cookie before starting the session
session_set_cookie_params([
    'lifetime' => 0,
    'path' => '/',
    'httponly' => true,
    'samesite' => 'Lax',
    'secure' => !empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off'
]);

session_start();

header('Content-Type: application/json; charset=utf-8');

if (isset($_SESSION['user_id'])) {

    echo json_encode([
        'authenticated' => true,
        'user' => [
            'id' => $_SESSION['user_id'],
            'username' => $_SESSION['username'],
            'first_name' => $_SESSION['first_name']
        ]
    ]);

} else {

    echo json_encode([
        'authenticated' => false,
        'user' => null
    ]);

}

?>