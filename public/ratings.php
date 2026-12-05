<?php
// public/ratings.php
//   GET  {providerId} -> the ratings a provider collected (and the average)
//   POST {serviceId, score, comment?} -> a client rates a completed booking
// Posting a rating re-runs the promotion/demotion rules for that provider.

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
$method = $_SERVER['REQUEST_METHOD'];

/* ------------------------------------------------------------------ GET */
if ($method === 'GET') {
    $providerId = (int) ($_GET['providerId'] ?? 0);
    if ($providerId <= 0) {
        fail(400, 'Missing provider id.');
    }

    try {
        $cnx = getCnx();
        $stmt = $cnx->prepare(
            "SELECT r.id, r.score, r.comment, r.Date_created_Rating,
                    u.username, u.first_name, u.last_name, u.avatar
             FROM ratings r
             JOIN users u ON u.id = r.rater_id
             WHERE r.provider_id = ?
             ORDER BY r.Date_created_Rating DESC
             LIMIT 100"
        );
        $stmt->execute([$providerId]);
        $rows = $stmt->fetchAll();

        $list = array_map(function ($r) {
            return [
                'score' => (int) $r['score'],
                'comment' => $r['comment'],
                'date' => $r['Date_created_Rating'],
                'rater' => [
                    'username' => $r['username'],
                    'name' => trim($r['first_name'] . ' ' . $r['last_name']),
                    'avatar' => $r['avatar'],
                ],
            ];
        }, $rows);

        $count = count($list);
        $avg = $count ? round(array_sum(array_column($list, 'score')) / $count, 2) : null;

        echo json_encode([
            'success' => true,
            'providerId' => $providerId,
            'ratings' => $list,
            'count' => $count,
            'average' => $avg,
        ]);
        exit;
    } catch (PDOException $e) {
        error_log($e->getMessage());
        fail(500, 'Could not load the ratings.');
    }
}

/* ---------------------------------------------------------------- POST */
if ($method === 'POST') {
    $raw = file_get_contents('php://input');
    $payload = json_decode($raw, true);
    if (!is_array($payload)) {
        fail(400, 'Invalid request body.');
    }

    $serviceId = (int) ($payload['serviceId'] ?? 0);
    $score = (int) ($payload['score'] ?? 0);
    $comment = trim((string) ($payload['comment'] ?? ''));

    if ($serviceId <= 0) {
        fail(400, 'Missing offer id.');
    }
    if ($score < 1 || $score > 5) {
        fail(400, 'A rating must be between 1 and 5.');
    }
    if (mb_strlen($comment) > 500) {
        fail(400, 'Keep the comment under 500 characters.');
    }

    try {
        $cnx = getCnx();

        $stmt = $cnx->prepare("SELECT id, provider_id FROM services WHERE id = ? LIMIT 1");
        $stmt->execute([$serviceId]);
        $service = $stmt->fetch();
        if (!$service) {
            fail(404, 'That offer does not exist.');
        }

        $providerId = (int) $service['provider_id'];

        if ($providerId === $userId) {
            fail(403, 'You cannot rate your own offer.');
        }

        // You may only rate something you actually booked.
        $stmt = $cnx->prepare(
            "SELECT COUNT(*) FROM appointments
             WHERE service_id = ? AND student_id = ?"
        );
        $stmt->execute([$serviceId, $userId]);
        if ((int) $stmt->fetchColumn() === 0) {
            fail(403, 'Book this offer before rating it.');
        }

        $stmt = $cnx->prepare(
            "INSERT INTO ratings (service_id, provider_id, rater_id, score, comment)
             VALUES (?, ?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE score = VALUES(score), comment = VALUES(comment)"
        );
        $stmt->execute([$serviceId, $providerId, $userId, $score, $comment !== '' ? $comment : null]);

        // The provider may have just earned — or lost — the combined role.
        $newRole = evaluateRole($providerId);

        $stmt = $cnx->prepare(
            "SELECT COUNT(*) AS n, AVG(score) AS avg_score FROM ratings WHERE provider_id = ?"
        );
        $stmt->execute([$providerId]);
        $stat = $stmt->fetch();

        echo json_encode([
            'success' => true,
            'providerRole' => $newRole,
            'count' => (int) $stat['n'],
            'average' => round((float) $stat['avg_score'], 2),
        ]);
        exit;
    } catch (PDOException $e) {
        error_log($e->getMessage());
        fail(500, 'Could not save your rating.');
    }
}

http_response_code(405);
header('Allow: GET, POST');
echo json_encode(['success' => false, 'message' => 'Method not allowed.']);
