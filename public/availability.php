<?php
// public/availability.php
// The weekly hours a provider publishes on "My Availability".
//   GET  -> the signed-in provider's seven day rows
//   POST -> replace all seven rows in one transaction
//
// day_of_week follows JavaScript's Date.getDay(): 0 = Sunday .. 6 = Saturday.
// The table keeps one row per weekday (inactive days keep their hours so a
// re-enabled day restores them), which is what
// KEY idx_availability_provider_day (provider_id, day_of_week) expects.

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

if (!isset($_SESSION['user_id'])) {
    fail(401, 'You need to sign in first.');
}

$userId = (int) $_SESSION['user_id'];
$role = evaluateRole($userId) ?? roleNormalize($_SESSION['role'] ?? null);
$perms = rolePermissions($role);
$method = $_SERVER['REQUEST_METHOD'];

// The Availability page is provider-only in the UI; keep the API in step.
if (!$perms['manageOffers']) {
    fail(403, 'Only providers can publish availability.');
}

// 'HH:MM' or 'HH:MM:SS' -> 'HH:MM'
function shortTime($value): string {
    return substr((string) $value, 0, 5);
}

function validTime($value): bool {
    return is_string($value) && preg_match('/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/', $value) === 1;
}

/* ------------------------------------------------------------------ GET */
if ($method === 'GET') {
    try {
        $cnx = getCnx();
        $stmt = $cnx->prepare(
            "SELECT day_of_week, start_time, end_time, is_active
             FROM provider_availability
             WHERE provider_id = ?
             ORDER BY day_of_week ASC"
        );
        $stmt->execute([$userId]);

        $days = [];
        foreach ($stmt->fetchAll() as $r) {
            $days[] = [
                'day' => (int) $r['day_of_week'],
                'enabled' => (bool) $r['is_active'],
                'start' => shortTime($r['start_time']),
                'end' => shortTime($r['end_time']),
            ];
        }

        echo json_encode(['success' => true, 'days' => $days]);
        exit;
    } catch (PDOException $e) {
        error_log($e->getMessage());
        fail(500, 'Could not load your availability.');
    }
}

/* ---------------------------------------------------------------- POST */
if ($method === 'POST') {
    $raw = file_get_contents('php://input');
    $payload = json_decode($raw, true);
    planifyRequireCsrfJson(is_array($payload) ? $payload : null);
    if (!is_array($payload) || !isset($payload['days']) || !is_array($payload['days'])) {
        fail(400, 'Invalid request body.');
    }

    $days = $payload['days'];
    if (count($days) !== 7) {
        fail(400, 'Send all seven days of the week.');
    }

    // Validate everything before touching the table: the row set is replaced
    // wholesale, so a half-validated payload would leave the week broken.
    $seen = [];
    $clean = [];
    foreach ($days as $entry) {
        if (!is_array($entry)) {
            fail(400, 'Each day needs a day number, a start and an end.');
        }

        $day = $entry['day'] ?? null;
        if (!is_int($day) || $day < 0 || $day > 6 || isset($seen[$day])) {
            fail(400, 'Each weekday from 0 to 6 must appear exactly once.');
        }
        $seen[$day] = true;

        $start = (string) ($entry['start'] ?? '');
        $end = (string) ($entry['end'] ?? '');
        if (!validTime($start) || !validTime($end)) {
            fail(400, 'Times must be in HH:MM format.');
        }
        if ($start >= $end) {
            fail(400, 'The end time must be after the start time.');
        }

        $clean[$day] = [
            'start' => shortTime($start),
            'end' => shortTime($end),
            'enabled' => !empty($entry['enabled']) ? 1 : 0,
        ];
    }
    ksort($clean);

    try {
        $cnx = getCnx();
        planifyAssertActiveAccountJson($cnx, $userId);
        $cnx->beginTransaction();

        $del = $cnx->prepare("DELETE FROM provider_availability WHERE provider_id = ?");
        $del->execute([$userId]);

        $ins = $cnx->prepare(
            "INSERT INTO provider_availability (provider_id, day_of_week, start_time, end_time, is_active)
             VALUES (?, ?, ?, ?, ?)"
        );
        foreach ($clean as $day => $row) {
            $ins->execute([$userId, $day, $row['start'], $row['end'], $row['enabled']]);
        }

        $cnx->commit();

        $out = [];
        foreach ($clean as $day => $row) {
            $out[] = [
                'day' => $day,
                'enabled' => (bool) $row['enabled'],
                'start' => $row['start'],
                'end' => $row['end'],
            ];
        }

        echo json_encode([
            'success' => true,
            'message' => 'Availability saved',
            'days' => $out,
        ]);
        exit;
    } catch (PDOException $e) {
        if (isset($cnx) && $cnx->inTransaction()) {
            $cnx->rollBack();
        }
        error_log($e->getMessage());
        fail(500, 'Your availability could not be saved.');
    }
}

http_response_code(405);
header('Allow: GET, POST');
echo json_encode(['success' => false, 'message' => 'Method not allowed.']);
