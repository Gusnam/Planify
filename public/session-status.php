<?php

require_once __DIR__ . '/../config/security.php';

planifyStartSession();
planifySendSecurityHeaders(false);

header('Content-Type: application/json; charset=utf-8');

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
if (!in_array($method, ['GET', 'HEAD'], true)) {
    http_response_code(405);
    header('Allow: GET, HEAD');
    echo json_encode([
        'success' => false,
        'message' => 'Method not allowed.'
    ]);
    exit;
}

require_once __DIR__ . '/../models/Role.php';

if (isset($_SESSION['user_id'])) {

    $userId = (int) $_SESSION['user_id'];

    // Verify account still exists and is not suspended — bans take effect on active sessions too.
    try {
        $cnx = getCnx();
        $accStmt = $cnx->prepare("SELECT id, banned FROM users WHERE id = ? LIMIT 1");
        $accStmt->execute([$userId]);
        $account = $accStmt->fetch();
        if (!$account || !empty($account['banned'])) {
            $_SESSION = [];
            if (ini_get('session.use_cookies')) {
                $params = session_get_cookie_params();
                setcookie(session_name(), '', [
                    'expires' => time() - 42000,
                    'path' => $params['path'],
                    'domain' => $params['domain'],
                    'secure' => $params['secure'],
                    'httponly' => $params['httponly'],
                    'samesite' => $params['samesite'],
                ]);
            }
            if (session_status() === PHP_SESSION_ACTIVE) {
                session_destroy();
            }
            echo json_encode([
                'authenticated' => false,
                'user' => null,
                'role' => null,
                'roleKey' => 'guest',
                'permissions' => rolePermissions(null),
                'csrfToken' => null
            ]);
            exit;
        }
    } catch (PDOException $e) {
        error_log($e->getMessage());
    }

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

    // Creators get one extra capability flag the interface gates on.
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
        'permissions' => $permissions,
        'csrfToken' => planifyCsrfToken()
    ]);

} else {

    echo json_encode([
        'authenticated' => false,
        'user' => null,
        'role' => null,
        'roleKey' => 'guest',
        'permissions' => rolePermissions(null),
        'csrfToken' => planifyCsrfToken()
    ]);

}

?>
