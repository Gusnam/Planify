<?php
// public/services.php
// The offers market place.
//   GET    -> everyone signed in may browse published offers
//   POST   -> providers publish an offer for one of their services
//   DELETE -> a provider withdraws their own offer (creator may remove any)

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
$perms = rolePermissions($role);
$method = $_SERVER['REQUEST_METHOD'];

/* ------------------------------------------------------------------ GET */
if ($method === 'GET') {
    try {
        $cnx = getCnx();

        $stmt = $cnx->query(
            "SELECT s.id, s.provider_id, s.title, s.description, s.price,
                    s.booking_mode, s.status, s.Date_created_Provider,
                    u.username, u.first_name, u.last_name, u.verified,
                    (SELECT COUNT(*) FROM appointments a WHERE a.service_id = s.id) AS bookings,
                    (SELECT COUNT(*) FROM ratings r WHERE r.service_id = s.id) AS rating_count,
                    (SELECT AVG(r.score) FROM ratings r WHERE r.service_id = s.id) AS avg_score
             FROM services s
             JOIN users u ON u.id = s.provider_id
             WHERE s.status = 'published' AND u.banned = 0
             ORDER BY s.Date_created_Provider DESC
             LIMIT 200"
        );
        $rows = $stmt->fetchAll();

        // A provider sees their own draft offers too, so they can manage them.
        if ($perms['manageOffers']) {
            $mine = $cnx->prepare(
                "SELECT s.id, s.provider_id, s.title, s.description, s.price,
                        s.booking_mode, s.status, s.Date_created_Provider,
                        u.username, u.first_name, u.last_name, u.verified,
                        (SELECT COUNT(*) FROM appointments a WHERE a.service_id = s.id) AS bookings,
                        (SELECT COUNT(*) FROM ratings r WHERE r.service_id = s.id) AS rating_count,
                        (SELECT AVG(r.score) FROM ratings r WHERE r.service_id = s.id) AS avg_score
                 FROM services s
                 JOIN users u ON u.id = s.provider_id
                 WHERE s.provider_id = ? AND s.status <> 'published'
                 ORDER BY s.Date_created_Provider DESC"
            );
            $mine->execute([$userId]);
            $rows = array_merge($mine->fetchAll(), $rows);
        }

        $offers = array_map(function ($r) use ($userId) {
            $name = trim($r['first_name'] . ' ' . $r['last_name']);
            $initials = strtoupper(mb_substr($r['first_name'], 0, 1) . mb_substr($r['last_name'], 0, 1));
            return [
                'id' => (int) $r['id'],
                'providerId' => (int) $r['provider_id'],
                'title' => $r['title'],
                'description' => $r['description'],
                'price' => (float) $r['price'],
                'bookingMode' => $r['booking_mode'],
                'status' => $r['status'],
                'created' => $r['Date_created_Provider'],
                'provider' => [
                    'username' => $r['username'],
                    'name' => $name,
                    'initials' => $initials,
                    'verified' => (bool) $r['verified'],
                ],
                'bookings' => (int) $r['bookings'],
                'ratingCount' => (int) $r['rating_count'],
                'avgScore' => $r['avg_score'] === null ? null : round((float) $r['avg_score'], 2),
                'mine' => (int) $r['provider_id'] === $userId,
            ];
        }, $rows);

        echo json_encode([
            'success' => true,
            'offers' => $offers,
            'canPublish' => $perms['manageOffers'],
            'canBook' => $perms['book'] && !$perms['manageOffers'] ? true : $perms['book'],
            'role' => $role,
        ]);
        exit;
    } catch (PDOException $e) {
        error_log($e->getMessage());
        fail(500, 'Could not load the offers.');
    }
}

/* ---------------------------------------------------------------- POST */
if ($method === 'POST') {
    if (!$perms['manageOffers']) {
        fail(403, 'Only providers can publish offers.');
    }

    $raw = file_get_contents('php://input');
    $payload = json_decode($raw, true);
    if (!is_array($payload)) {
        fail(400, 'Invalid request body.');
    }

    $title = trim((string) ($payload['title'] ?? ''));
    $description = trim((string) ($payload['description'] ?? ''));
    $price = $payload['price'] ?? 0;
    $bookingMode = trim((string) ($payload['bookingMode'] ?? 'Auto-confirm'));
    $status = ($payload['status'] ?? 'published') === 'draft' ? 'draft' : 'published';

    if ($title === '' || mb_strlen($title) > 255) {
        fail(400, 'Give your offer a title (1-255 characters).');
    }
    if ($description === '' || mb_strlen($description) > 2000) {
        fail(400, 'Describe your offer (1-2000 characters).');
    }
    if (!is_numeric($price) || (float) $price < 0 || (float) $price > 999999) {
        fail(400, 'Price must be a positive number.');
    }
    if (!in_array($bookingMode, ['Auto-confirm', 'Approve each request'], true)) {
        $bookingMode = 'Auto-confirm';
    }

    try {
        $cnx = getCnx();
        $stmt = $cnx->prepare(
            "INSERT INTO services (provider_id, title, description, price, booking_mode, status, Date_created_Provider)
             VALUES (?, ?, ?, ?, ?, ?, NOW())"
        );
        $stmt->execute([$userId, $title, $description, (float) $price, $bookingMode, $status]);

        // Publishing an offer may push the provider over the promotion bar.
        evaluateRole($userId);

        echo json_encode([
            'success' => true,
            'id' => (int) $cnx->lastInsertId(),
            'status' => $status,
        ]);
        exit;
    } catch (PDOException $e) {
        error_log($e->getMessage());
        fail(500, 'Could not save your offer.');
    }
}

/* -------------------------------------------------------------- DELETE */
if ($method === 'DELETE') {
    $raw = file_get_contents('php://input');
    $payload = json_decode($raw, true);
    $id = (int) ($payload['id'] ?? 0);
    if ($id <= 0) {
        fail(400, 'Missing offer id.');
    }

    try {
        $cnx = getCnx();
        $stmt = $cnx->prepare("SELECT provider_id FROM services WHERE id = ? LIMIT 1");
        $stmt->execute([$id]);
        $row = $stmt->fetch();
        if (!$row) {
            fail(404, 'That offer does not exist.');
        }
        if ((int) $row['provider_id'] !== $userId && !$perms['creator']) {
            fail(403, 'You can only remove your own offers.');
        }

        $stmt = $cnx->prepare("DELETE FROM services WHERE id = ?");
        $stmt->execute([$id]);

        logCreatorAction($userId, 'remove-offer', null, "service #$id");

        echo json_encode(['success' => true]);
        exit;
    } catch (PDOException $e) {
        error_log($e->getMessage());
        fail(500, 'Could not remove the offer.');
    }
}

http_response_code(405);
header('Allow: GET, POST, DELETE');
echo json_encode(['success' => false, 'message' => 'Method not allowed.']);
