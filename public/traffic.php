<?php
// public/traffic.php
// Creator-only site traffic + platform totals for the creator dashboard.
//   GET -> visit stats (today / 7d / 30d, a 14-day daily series, top
//          pages, who is visiting) + platform totals + the recent
//          creator audit trail.

session_set_cookie_params([
    'lifetime' => 0,
    'path' => '/',
    'httponly' => true,
    'samesite' => 'Lax',
    'secure' => !empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off'
]);
session_start();

header('Content-Type: application/json; charset=utf-8');

require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../models/Role.php';

function fail($code, $message) {
    http_response_code($code);
    echo json_encode(['success' => false, 'message' => $message]);
    exit;
}

if (!isset($_SESSION['user_id'])) {
    fail(401, 'You need to sign in first.');
}

$userId = (int) $_SESSION['user_id'];
$role = evaluateRole($userId) ?? roleNormalize($_SESSION['role'] ?? null);

// Hard gate: only creators reach this file.
if ($role !== ROLE_CREATOR) {
    fail(403, 'Only the Planify creators can do that.');
}

if ($_SERVER['REQUEST_METHOD'] !== 'GET') {
    http_response_code(405);
    header('Allow: GET');
    echo json_encode(['success' => false, 'message' => 'Method not allowed.']);
    exit;
}

try {
    $cnx = getCnx();

    /* ---- visits: headline totals ---- */
    $totals = $cnx->query(
        "SELECT COUNT(*) AS total,
                SUM(created_at >= CURDATE()) AS today,
                SUM(created_at >= (CURDATE() - INTERVAL 6 DAY)) AS week,
                SUM(created_at >= (CURDATE() - INTERVAL 29 DAY)) AS month,
                COUNT(DISTINCT CASE WHEN created_at >= CURDATE() THEN visitor END) AS unique_today,
                COUNT(DISTINCT CASE WHEN created_at >= (CURDATE() - INTERVAL 6 DAY) THEN visitor END) AS unique_week
         FROM traffic_log"
    )->fetch();

    /* ---- visits: one bar per day, last 14 days ---- */
    $rows = $cnx->query(
        "SELECT DATE(created_at) AS day, COUNT(*) AS hits, COUNT(DISTINCT visitor) AS uniques
           FROM traffic_log
          WHERE created_at >= (CURDATE() - INTERVAL 13 DAY)
          GROUP BY DATE(created_at)"
    )->fetchAll();
    $byDay = [];
    foreach ($rows as $row) {
        $byDay[$row['day']] = [
            'hits' => (int) $row['hits'],
            'uniques' => (int) $row['uniques'],
        ];
    }
    $series = [];
    for ($i = 13; $i >= 0; $i--) {
        $day = date('Y-m-d', strtotime("-{$i} days"));
        $series[] = [
            'day' => $day,
            'hits' => $byDay[$day]['hits'] ?? 0,
            'uniques' => $byDay[$day]['uniques'] ?? 0,
        ];
    }

    /* ---- visits: the pages people actually open ---- */
    $topPages = $cnx->query(
        "SELECT path, COUNT(*) AS hits
           FROM traffic_log
          WHERE created_at >= (CURDATE() - INTERVAL 29 DAY)
          GROUP BY path
          ORDER BY hits DESC
          LIMIT 8"
    )->fetchAll();

    /* ---- visits: who is visiting (last 7 days) ---- */
    $whoRows = $cnx->query(
        "SELECT CASE
                    WHEN t.user_id IS NULL THEN 'guest'
                    WHEN u.role = 'Creator' THEN 'creator'
                    ELSE 'member'
                 END AS who,
                 COUNT(*) AS hits
           FROM traffic_log t
           LEFT JOIN users u ON u.id = t.user_id
          WHERE t.created_at >= (CURDATE() - INTERVAL 6 DAY)
          GROUP BY who"
    )->fetchAll();
    $who = ['guest' => 0, 'member' => 0, 'creator' => 0];
    foreach ($whoRows as $row) {
        $who[$row['who']] = (int) $row['hits'];
    }

    /* ---- the platform itself ---- */
    $platform = $cnx->query(
        "SELECT (SELECT COUNT(*) FROM users) AS users,
                (SELECT COUNT(*) FROM users WHERE date_created_user >= (CURDATE() - INTERVAL 6 DAY)) AS new_users,
                (SELECT COUNT(*) FROM users WHERE banned = 1) AS banned,
                (SELECT COUNT(*) FROM users WHERE verified = 1) AS verified,
                (SELECT COUNT(*) FROM tasks) AS tasks,
                (SELECT COUNT(*) FROM tasks WHERE status = 'completed') AS tasks_done,
                (SELECT COUNT(*) FROM appointments) AS appointments,
                (SELECT COUNT(*) FROM appointments WHERE status = 'pending') AS bookings_pending,
                (SELECT COUNT(*) FROM messages) AS messages,
                (SELECT COUNT(*) FROM services WHERE status <> 'draft') AS services,
                (SELECT COUNT(*) FROM ratings) AS ratings"
    )->fetch();

    /* ---- the audit trail: what the creators have done ---- */
    $recent = $cnx->query(
        "SELECT a.id, a.action, a.target_user_id, a.note, a.Date_created_Action,
                u.username AS creator_name
           FROM creator_actions a
           LEFT JOIN users u ON u.id = a.creator_id
          ORDER BY a.id DESC
          LIMIT 8"
    )->fetchAll();

    echo json_encode([
        'success' => true,
        'traffic' => [
            'total' => (int) ($totals['total'] ?? 0),
            'today' => (int) ($totals['today'] ?? 0),
            'week' => (int) ($totals['week'] ?? 0),
            'month' => (int) ($totals['month'] ?? 0),
            'uniqueToday' => (int) ($totals['unique_today'] ?? 0),
            'uniqueWeek' => (int) ($totals['unique_week'] ?? 0),
            'series' => $series,
            'topPages' => array_map(function ($p) {
                return ['path' => $p['path'], 'hits' => (int) $p['hits']];
            }, $topPages),
            'who' => $who,
        ],
        'platform' => array_map(function ($v) {
            return $v === null ? 0 : (int) $v;
        }, $platform),
        'recent' => array_map(function ($a) {
            return [
                'action' => $a['action'],
                'creator' => $a['creator_name'] ?? 'system',
                'note' => $a['note'],
                'at' => $a['Date_created_Action'],
            ];
        }, $recent),
    ]);
    exit;
} catch (PDOException $e) {
    error_log($e->getMessage());
    fail(500, 'Could not load the creator dashboard.');
}
