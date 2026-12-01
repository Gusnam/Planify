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

require_once __DIR__ . '/../models/Role.php';

if (isset($_SESSION['user_id'])) {

    $userId = (int) $_SESSION['user_id'];

    // Reserved accounts (Gusnam / M3 / Paramos) become creators on sight.
    $role = syncCreatorRole(
        $userId,
        $_SESSION['username'] ?? '',
        $_SESSION['email'] ?? '',
        $_SESSION['role'] ?? null
    );

    // Promotion / demotion rules run here: every page load re-checks
    // whether this user still earns the role they hold.
    $role = evaluateRole($userId) ?? $role;

    // A signed-in account that never picked a role is a plain student.
    if ($role === null || trim((string) $role) === '') {
        $role = 'Student';
    }

    $_SESSION['role'] = $role;
    touchActivity($userId);

    // Creators get one extra capability flag the front-end gates on.
    $permissions = rolePermissions($role);

    echo json_encode([
        'authenticated' => true,
        'user' => [
            'id' => $_SESSION['user_id'],
            'username' => $_SESSION['username'],
            'first_name' => $_SESSION['first_name']
        ],
        'role' => $role,
        'roleKey' => $permissions['roleKey'],
        'permissions' => $permissions
    ]);

} else {

    echo json_encode([
        'authenticated' => false,
        'user' => null,
        'role' => null,
        'roleKey' => 'guest',
        'permissions' => rolePermissions(null)
    ]);

}

?>
