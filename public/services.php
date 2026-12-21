<?php
// public/services.php
// The offers marketplace.
//   GET    -> guests and signed-in users may browse published offers (public info only);
//             authenticated providers also see their own draft offers
//   POST   -> authenticated providers publish/update an offer
//   DELETE -> authenticated provider withdraws their own offer (creator may remove any)

require_once __DIR__ . '/../config/security.php';
planifyStartSession();
planifySendSecurityHeaders(false);

header('Content-Type: application/json; charset=utf-8');

require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../models/Role.php';

function fail($code, $message) {
    http_response_code($code);
    echo json_encode(['success' => false, 'message' => $message]);
    exit;
}

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$isAuthenticated = isset($_SESSION['user_id']);

if (!$isAuthenticated && $method !== 'GET') {
    fail(401, 'You need to sign in first.');
}

function canSafelyEvaluateRoles(PDO $cnx): bool {
    static $safe = null;
    if ($safe !== null) {
        return $safe;
    }
    try {
        $stmt = $cnx->query(
            "SELECT CHARACTER_MAXIMUM_LENGTH
             FROM INFORMATION_SCHEMA.COLUMNS
             WHERE TABLE_SCHEMA = DATABASE()
               AND TABLE_NAME = 'users'
               AND COLUMN_NAME = 'role'
             LIMIT 1"
        );
        $maxLen = (int) $stmt->fetchColumn();
        $safe = $maxLen >= strlen(ROLE_BOTH);
    } catch (PDOException $e) {
        error_log($e->getMessage());
        $safe = false;
    }
    return $safe;
}

function resolveRoleSafely(PDO $cnx, int $userId): ?string {
    if (canSafelyEvaluateRoles($cnx)) {
        return evaluateRole($userId) ?? roleNormalize($_SESSION['role'] ?? null);
    }
    // Defer automatic role writes while users.role cannot store ROLE_BOTH without truncation.
    try {
        $stmt = $cnx->prepare("SELECT username, email, role FROM users WHERE id = ? LIMIT 1");
        $stmt->execute([$userId]);
        $row = $stmt->fetch();
        if ($row) {
            if (isCreatorAccount($row['username'], $row['email'])) {
                return ROLE_CREATOR;
            }
            $normalized = roleNormalize($row['role']);
            if ($normalized !== null) {
                return $normalized;
            }
        }
    } catch (PDOException $e) {
        error_log($e->getMessage());
    }
    return roleNormalize($_SESSION['role'] ?? null);
}

function assertActiveServiceActor(PDO $cnx, int $userId): void {
    $actorStmt = $cnx->prepare("SELECT id, banned FROM users WHERE id = ? LIMIT 1");
    $actorStmt->execute([$userId]);
    $actor = $actorStmt->fetch();
    if (!$actor) {
        fail(401, 'Your account could not be verified.');
    }
    if (!empty($actor['banned'])) {
        fail(403, 'Your account is suspended.');
    }
}

$userId = $isAuthenticated ? (int) $_SESSION['user_id'] : 0;
$role = null;
if ($isAuthenticated) {
    try {
        $role = resolveRoleSafely(getCnx(), $userId);
    } catch (PDOException $e) {
        error_log($e->getMessage());
        $role = roleNormalize($_SESSION['role'] ?? null);
    }
}
$perms = rolePermissions($role);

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
        if ($isAuthenticated && $perms['manageOffers']) {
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

        // Load public active weekly booking hours for providers who have visible offers.
        // Private unavailability blocks, reasons, and personal contact fields are never included.
        $availabilityByProvider = [];
        $providerIds = array_values(array_unique(array_map(static function ($r) {
            return (int) $r['provider_id'];
        }, $rows)));
        if (!empty($providerIds)) {
            try {
                $placeholders = implode(',', array_fill(0, count($providerIds), '?'));
                $availStmt = $cnx->prepare(
                    "SELECT provider_id, day_of_week, start_time, end_time
                     FROM provider_availability
                     WHERE is_active = 1 AND provider_id IN ($placeholders)
                     ORDER BY day_of_week ASC, start_time ASC, id ASC"
                );
                $availStmt->execute($providerIds);
                foreach ($availStmt->fetchAll() as $av) {
                    $pid = (int) $av['provider_id'];
                    if (!isset($availabilityByProvider[$pid])) {
                        $availabilityByProvider[$pid] = [];
                    }
                    $availabilityByProvider[$pid][] = [
                        'day_of_week' => (int) $av['day_of_week'],
                        'start_time' => $av['start_time'],
                        'end_time' => $av['end_time'],
                        'is_active' => true,
                    ];
                }
            } catch (PDOException $e) {
                error_log('Public offer availability lookup skipped: ' . $e->getMessage());
            }
        }

        $offers = array_map(function ($r) use ($userId, $isAuthenticated, $availabilityByProvider) {
            $name = trim($r['first_name'] . ' ' . $r['last_name']);
            $initials = strtoupper(mb_substr($r['first_name'], 0, 1) . mb_substr($r['last_name'], 0, 1));
            $pid = (int) $r['provider_id'];
            return [
                'id' => (int) $r['id'],
                'providerId' => $pid,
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
                'availability' => $availabilityByProvider[$pid] ?? [],
                'mine' => $isAuthenticated && $pid === $userId,
            ];
        }, $rows);

        echo json_encode([
            'success' => true,
            'offers' => $offers,
            'canPublish' => $isAuthenticated && $perms['manageOffers'],
            'canBook' => $isAuthenticated && $perms['book'],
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
    $raw = file_get_contents('php://input');
    $payload = json_decode($raw, true);
    planifyRequireCsrfJson(is_array($payload) ? $payload : null);

    if (!$perms['manageOffers']) {
        fail(403, 'Only providers can publish offers.');
    }

    if (!is_array($payload)) {
        fail(400, 'Invalid request body.');
    }

    // Status update: { id, status: "published" | "draft" }
    if (array_key_exists('id', $payload)) {
        $rawId = $payload['id'];
        $id = null;
        if (is_int($rawId) && $rawId >= 1) {
            $id = $rawId;
        } elseif (is_string($rawId) && preg_match('/^[1-9]\d*$/', $rawId) === 1) {
            $id = (int) $rawId;
        }
        if ($id === null) {
            fail(400, 'Invalid offer id.');
        }

        $newStatus = $payload['status'] ?? null;
        if (!is_string($newStatus) || !in_array($newStatus, ['published', 'draft'], true)) {
            fail(400, 'Status must be published or draft.');
        }

        $cnx = null;
        try {
            $cnx = getCnx();
            assertActiveServiceActor($cnx, $userId);

            $offerStmt = $cnx->prepare(
                "SELECT s.id, s.provider_id, s.status, u.banned AS owner_banned
                 FROM services s
                 JOIN users u ON u.id = s.provider_id
                 WHERE s.id = ?
                 LIMIT 1"
            );
            $offerStmt->execute([$id]);
            $offer = $offerStmt->fetch();
            if (!$offer) {
                fail(404, 'That offer does not exist.');
            }

            $ownerId = (int) $offer['provider_id'];
            if ($ownerId !== $userId && !$perms['creator']) {
                fail(403, 'You can only update your own offers.');
            }
            if ($newStatus === 'published' && !empty($offer['owner_banned'])) {
                fail(403, 'Cannot publish an offer belonging to a suspended account.');
            }

            if ($offer['status'] !== $newStatus) {
                $cnx->beginTransaction();

                $upd = $cnx->prepare("UPDATE services SET status = ? WHERE id = ?");
                $upd->execute([$newStatus, $id]);

                if ($perms['creator']) {
                    $auditAction = $newStatus === 'published' ? 'publish-offer' : 'unpublish-offer';
                    $auditStmt = $cnx->prepare(
                        "INSERT INTO creator_actions (creator_id, action, target_user_id, note)
                         VALUES (?, ?, ?, ?)"
                    );
                    $auditStmt->execute([$userId, $auditAction, $ownerId, "service #$id"]);
                }

                $cnx->commit();

                // Only trigger automatic role evaluation when users.role can store ROLE_BOTH without truncation.
                if (canSafelyEvaluateRoles($cnx)) {
                    evaluateRole($ownerId);
                }
            }

            echo json_encode([
                'success' => true,
                'id' => $id,
                'status' => $newStatus,
            ]);
            exit;
        } catch (PDOException $e) {
            if ($cnx instanceof PDO && $cnx->inTransaction()) {
                $cnx->rollBack();
            }
            error_log($e->getMessage());
            fail(500, 'Could not update the offer.');
        }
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
        assertActiveServiceActor($cnx, $userId);
        $stmt = $cnx->prepare(
            "INSERT INTO services (provider_id, title, description, price, booking_mode, status, Date_created_Provider)
             VALUES (?, ?, ?, ?, ?, ?, NOW())"
        );
        $stmt->execute([$userId, $title, $description, (float) $price, $bookingMode, $status]);

        // Publishing an offer may push the provider over the promotion bar; guard against role truncation.
        if (canSafelyEvaluateRoles($cnx)) {
            evaluateRole($userId);
        }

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
    planifyRequireCsrfJson(is_array($payload) ? $payload : null);
    if (!is_array($payload)) {
        fail(400, 'Invalid request body.');
    }
    $id = (int) ($payload['id'] ?? 0);
    if ($id <= 0) {
        fail(400, 'Missing offer id.');
    }

    try {
        $cnx = getCnx();
        assertActiveServiceActor($cnx, $userId);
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

        if ($perms['creator']) {
            logCreatorAction($userId, 'remove-offer', (int) $row['provider_id'], "service #$id");
        }

        echo json_encode(['success' => true]);
        exit;
    } catch (PDOException $e) {
        error_log($e->getMessage());
        fail(500, 'Could not remove the offer.');
    }
}

methodNotAllowed('GET, POST, DELETE');
