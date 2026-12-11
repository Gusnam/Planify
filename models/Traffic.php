<?php
// models/Traffic.php
// Page-visit logging for the creator dashboard.
//
// Every page load calls logTraffic(); the same visitor hitting the same
// path inside 60 seconds counts once (the preview iframe on index.php
// loads the page a second time). Logging failures are swallowed — the
// traffic table must never break a page load.

require_once __DIR__ . '/../config/database.php';

function logTraffic($path = null) {
    try {
        if (session_status() === PHP_SESSION_NONE) {
            session_set_cookie_params([
                'lifetime' => 0,
                'path' => '/',
                'httponly' => true,
                'samesite' => 'Lax',
                'secure' => !empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off'
            ]);
            session_start();
        }

        $path = $path ?? ($_SERVER['SCRIPT_NAME'] ?? 'unknown');
        $path = preg_replace('#^/public/#', '', $path);   // /public/index.php
        $path = preg_replace('#\.php$#', '', $path);      // index
        if ($path === '' || $path === null) {
            $path = 'index';
        }

        $visitor = session_id() !== '' ? hash('sha256', session_id()) : 'anon';
        $userId = isset($_SESSION['user_id']) ? (int) $_SESSION['user_id'] : null;
        $role = $_SESSION['role'] ?? null;
        if ($userId === null) {
            $role = 'guest';
        } elseif ($role === null || $role === '') {
            /* a session can exist before session-status.php has computed the
               role (right after register) — never store a NULL */
            $role = 'member';
        }

        $cnx = getCnx();

        // One hit per visitor + path per minute.
        $stmt = $cnx->prepare(
            "SELECT COUNT(*) FROM traffic_log
              WHERE visitor = ? AND path = ?
                AND created_at > (NOW() - INTERVAL 60 SECOND)"
        );
        $stmt->execute([$visitor, $path]);
        if ((int) $stmt->fetchColumn() > 0) {
            return;
        }

        $stmt = $cnx->prepare(
            "INSERT INTO traffic_log (path, user_id, role, visitor, created_at)
             VALUES (?, ?, ?, ?, NOW())"
        );
        $stmt->execute([$path, $userId, $role, $visitor]);
    } catch (PDOException $e) {
        error_log($e->getMessage());
    }
}
