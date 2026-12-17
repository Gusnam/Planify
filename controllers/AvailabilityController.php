<?php

require_once __DIR__ . '/../config/security.php';
require_once __DIR__ . '/../models/Availability.php';
require_once __DIR__ . '/../models/Role.php';

planifyStartSession();
planifySendSecurityHeaders(false);

header('Content-Type: application/json; charset=utf-8');

function availabilityRespond(int $statusCode, array $payload): void {
    http_response_code($statusCode);
    echo json_encode($payload);
    exit;
}

/**
 * Strictly parse a positive integer ID.
 */
function parsePositiveAvailabilityInt($value): ?int {
    if (is_int($value)) {
        return $value >= 1 ? $value : null;
    }
    if (is_string($value)) {
        $trimmed = trim($value);
        if (preg_match('/^[1-9]\d*$/', $trimmed) === 1) {
            $intVal = (int) $trimmed;
            return $intVal >= 1 ? $intVal : null;
        }
    }
    return null;
}

/**
 * Strictly parse a weekday integer (0 = Sunday .. 6 = Saturday).
 */
function parseDayOfWeek($value): ?int {
    if (is_int($value)) {
        return ($value >= 0 && $value <= 6) ? $value : null;
    }
    if (is_string($value)) {
        $trimmed = trim($value);
        if (preg_match('/^[0-6]$/', $trimmed) === 1) {
            return (int) $trimmed;
        }
    }
    return null;
}

/**
 * Strictly parse a time string (`HH:MM` or `HH:MM:SS`) into `HH:MM:SS`.
 */
function parseTimeOfDay($value): ?string {
    if (!is_string($value)) {
        return null;
    }
    $trimmed = trim($value);
    if (preg_match('/^([01]\d|2[0-3]):[0-5]\d$/', $trimmed) === 1) {
        return $trimmed . ':00';
    }
    if (preg_match('/^([01]\d|2[0-3]):[0-5]\d:[0-5]\d$/', $trimmed) === 1) {
        return $trimmed;
    }
    return null;
}

/**
 * Strictly parse a calendar datetime (`YYYY-MM-DD HH:MM[:SS]` or ISO `T`) into `Y-m-d H:i:s`.
 */
function parseAvailabilityDatetime($value): ?string {
    if (!is_string($value)) {
        return null;
    }
    $normalized = str_replace('T', ' ', trim($value));
    if (preg_match('/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/', $normalized) === 1) {
        $normalized .= ':00';
    } elseif (preg_match('/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/', $normalized) !== 1) {
        return null;
    }

    $dt = DateTime::createFromFormat('!Y-m-d H:i:s', $normalized);
    $errors = DateTime::getLastErrors();
    $hasErrors = is_array($errors) && (($errors['warning_count'] ?? 0) > 0 || ($errors['error_count'] ?? 0) > 0);

    if (!$dt || $hasErrors || $dt->format('Y-m-d H:i:s') !== $normalized) {
        return null;
    }
    return $normalized;
}

/**
 * Strictly parse an optional boolean flag (`is_active`).
 */
function parseAvailabilityBool($value, bool $default = true): ?bool {
    if ($value === null) {
        return $default;
    }
    if (is_bool($value)) {
        return $value;
    }
    if (is_int($value)) {
        if ($value === 1) return true;
        if ($value === 0) return false;
        return null;
    }
    if (is_string($value)) {
        $v = strtolower(trim($value));
        if (in_array($v, ['1', 'true', 'yes', 'on'], true)) return true;
        if (in_array($v, ['0', 'false', 'no', 'off'], true)) return false;
        return null;
    }
    return null;
}

/**
 * Validate optional unavailability reason (max 255 chars).
 */
function parseUnavailabilityReason($value): array {
    if ($value === null) {
        return ['ok' => true, 'reason' => null];
    }
    if (!is_string($value)) {
        return ['ok' => false, 'message' => 'Reason must be a text value.'];
    }
    $trimmed = trim($value);
    if ($trimmed === '') {
        return ['ok' => true, 'reason' => null];
    }
    if (mb_strlen($trimmed) > 255) {
        return ['ok' => false, 'message' => 'Reason must be 255 characters or fewer.'];
    }
    return ['ok' => true, 'reason' => $trimmed];
}

/**
 * Read POST/DELETE payload from either application/json or form encoding.
 */
function readAvailabilityPayload(string $method): ?array {
    $contentType = $_SERVER['CONTENT_TYPE'] ?? '';
    if (stripos($contentType, 'application/json') !== false || $method === 'DELETE') {
        $raw = file_get_contents('php://input');
        if ($raw === '' && $method === 'DELETE') {
            return $_GET;
        }
        $decoded = json_decode($raw, true);
        return is_array($decoded) ? $decoded : null;
    }
    return $_POST;
}

/**
 * Fail closed if the authenticated user no longer exists or has been banned.
 */
function assertActiveAvailabilityActor(int $userId): void {
    try {
        $cnx = getCnx();
        $stmt = $cnx->prepare('SELECT id, banned FROM users WHERE id = ? LIMIT 1');
        $stmt->execute([$userId]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$row) {
            availabilityRespond(401, [
                'success' => false,
                'message' => 'Your account could not be verified.',
            ]);
        }
        if (!empty($row['banned'])) {
            availabilityRespond(403, [
                'success' => false,
                'message' => 'Your account is suspended.',
            ]);
        }
    } catch (PDOException $e) {
        error_log('Availability actor verification failed: ' . $e->getMessage());
        availabilityRespond(500, [
            'success' => false,
            'message' => 'Could not verify your account status.',
        ]);
    }
}

// Authentication required for every endpoint
if (!isset($_SESSION['user_id'])) {
    availabilityRespond(401, [
        'success' => false,
        'message' => 'You must log in first.',
    ]);
}

$userId = (int) $_SESSION['user_id'];
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

// GET: Retrieve availability / unavailability
if ($method === 'GET') {
    $rawProviderId = $_GET['provider_id'] ?? ($_GET['providerId'] ?? null);

    // Public read-only active weekly availability lookup for any authenticated user (e.g., students)
    if ($rawProviderId !== null) {
        $requestedType = isset($_GET['type']) ? strtolower(trim((string) $_GET['type'])) : '';
        if ($requestedType === 'unavailability') {
            availabilityRespond(403, [
                'success' => false,
                'message' => 'Unavailability records are private to the provider.',
            ]);
        }
        if ($requestedType !== '' && $requestedType !== 'availability') {
            availabilityRespond(400, [
                'success' => false,
                'message' => 'Invalid type parameter.',
            ]);
        }

        $targetProviderId = parsePositiveAvailabilityInt($rawProviderId);
        if ($targetProviderId === null) {
            availabilityRespond(400, [
                'success' => false,
                'message' => 'Invalid provider ID.',
            ]);
        }

        $exists = availabilityUserExists($targetProviderId);
        if ($exists === false) {
            availabilityRespond(404, [
                'success' => false,
                'message' => 'Provider not found.',
            ]);
        }

        $activeAvailability = getProviderAvailability($targetProviderId, true);
        if ($activeAvailability === false) {
            availabilityRespond(500, [
                'success' => false,
                'message' => 'Could not retrieve provider availability.',
            ]);
        }

        availabilityRespond(200, [
            'success' => true,
            'provider_id' => $targetProviderId,
            'availability' => $activeAvailability,
        ]);
    }

    // Provider management GET (requires authorized provider role)
    $role = evaluateRole($userId) ?? roleNormalize($_SESSION['role'] ?? null);
    $perms = rolePermissions($role);
    if (empty($perms['ownAvailability'])) {
        availabilityRespond(403, [
            'success' => false,
            'message' => 'Only service providers can manage availability.',
        ]);
    }

    $type = isset($_GET['type']) ? strtolower(trim((string) $_GET['type'])) : '';
    $rawId = $_GET['id'] ?? null;

    if ($rawId !== null) {
        $recordId = parsePositiveAvailabilityInt($rawId);
        if ($recordId === null) {
            availabilityRespond(400, [
                'success' => false,
                'message' => 'Invalid record ID.',
            ]);
        }

        if ($type === 'unavailability') {
            $record = getUnavailabilityById($recordId);
            if ($record === false) {
                availabilityRespond(500, ['success' => false, 'message' => 'Could not retrieve unavailability period.']);
            }
            if ($record === null) {
                availabilityRespond(404, ['success' => false, 'message' => 'Unavailability period not found.']);
            }
            if ($record['provider_id'] !== $userId) {
                availabilityRespond(403, ['success' => false, 'message' => 'You are not authorized to view this unavailability period.']);
            }
            availabilityRespond(200, ['success' => true, 'unavailability' => $record]);
        }

        if ($type === '' || $type === 'availability') {
            $record = getAvailabilityById($recordId);
            if ($record === false) {
                availabilityRespond(500, ['success' => false, 'message' => 'Could not retrieve availability schedule.']);
            }
            if ($record === null) {
                availabilityRespond(404, ['success' => false, 'message' => 'Availability schedule not found.']);
            }
            if ($record['provider_id'] !== $userId) {
                availabilityRespond(403, ['success' => false, 'message' => 'You are not authorized to view this availability schedule.']);
            }
            availabilityRespond(200, ['success' => true, 'availability' => $record]);
        }

        availabilityRespond(400, ['success' => false, 'message' => 'Invalid type parameter.']);
    }

    if ($type === '' || $type === 'all') {
        $availability = getProviderAvailability($userId, false);
        $unavailability = getProviderUnavailability($userId);

        if ($availability === false || $unavailability === false) {
            availabilityRespond(500, [
                'success' => false,
                'message' => 'Could not retrieve availability data.',
            ]);
        }

        availabilityRespond(200, [
            'success' => true,
            'availability' => $availability,
            'unavailability' => $unavailability,
        ]);
    }

    if ($type === 'availability') {
        $availability = getProviderAvailability($userId, false);
        if ($availability === false) {
            availabilityRespond(500, ['success' => false, 'message' => 'Could not retrieve availability schedules.']);
        }
        availabilityRespond(200, ['success' => true, 'availability' => $availability]);
    }

    if ($type === 'unavailability') {
        $unavailability = getProviderUnavailability($userId);
        if ($unavailability === false) {
            availabilityRespond(500, ['success' => false, 'message' => 'Could not retrieve unavailability periods.']);
        }
        availabilityRespond(200, ['success' => true, 'unavailability' => $unavailability]);
    }

    availabilityRespond(400, [
        'success' => false,
        'message' => 'Invalid type parameter.',
    ]);
}

// POST / DELETE: Management operations (provider role strictly required)
if ($method === 'POST' || $method === 'DELETE') {
    $payload = readAvailabilityPayload($method);
    planifyRequireCsrfJson(is_array($payload) ? $payload : null);
    assertActiveAvailabilityActor($userId);

    $role = evaluateRole($userId) ?? roleNormalize($_SESSION['role'] ?? null);
    $perms = rolePermissions($role);
    if (empty($perms['ownAvailability'])) {
        availabilityRespond(403, [
            'success' => false,
            'message' => 'Only service providers can manage availability.',
        ]);
    }

    if ($payload === null) {
        availabilityRespond(400, [
            'success' => false,
            'message' => 'Invalid request body.',
        ]);
    }

    if ($method === 'DELETE') {
        $type = strtolower(trim((string) ($payload['type'] ?? 'availability')));
        $action = $type === 'unavailability' ? 'delete_unavailability' : 'delete_availability';
    } else {
        $action = strtolower(trim((string) ($payload['action'] ?? '')));
    }

    // CREATE AVAILABILITY SCHEDULE
    if ($action === 'create_availability') {
        $dayOfWeek = parseDayOfWeek($payload['day_of_week'] ?? ($payload['dayOfWeek'] ?? null));
        if ($dayOfWeek === null) {
            availabilityRespond(400, ['success' => false, 'message' => 'day_of_week must be an integer between 0 (Sunday) and 6 (Saturday).']);
        }

        $startTime = parseTimeOfDay($payload['start_time'] ?? ($payload['startTime'] ?? null));
        $endTime = parseTimeOfDay($payload['end_time'] ?? ($payload['endTime'] ?? null));
        if ($startTime === null || $endTime === null) {
            availabilityRespond(400, ['success' => false, 'message' => 'start_time and end_time must use HH:MM or HH:MM:SS format.']);
        }
        if ($startTime >= $endTime) {
            availabilityRespond(400, ['success' => false, 'message' => 'end_time must be after start_time.']);
        }

        $isActive = parseAvailabilityBool($payload['is_active'] ?? ($payload['isActive'] ?? null), true);
        if ($isActive === null) {
            availabilityRespond(400, ['success' => false, 'message' => 'Invalid is_active value.']);
        }

        $result = createAvailability($userId, $dayOfWeek, $startTime, $endTime, $isActive);
        if (!$result['ok']) {
            availabilityRespond($result['code'], ['success' => false, 'message' => $result['message']]);
        }

        availabilityRespond(201, [
            'success' => true,
            'message' => 'Availability schedule created successfully.',
            'id' => $result['availability']['id'],
            'availability' => $result['availability'],
        ]);
    }

    // UPDATE AVAILABILITY SCHEDULE
    if ($action === 'update_availability') {
        $id = parsePositiveAvailabilityInt($payload['id'] ?? null);
        if ($id === null) {
            availabilityRespond(400, ['success' => false, 'message' => 'Invalid availability ID.']);
        }

        $dayOfWeek = parseDayOfWeek($payload['day_of_week'] ?? ($payload['dayOfWeek'] ?? null));
        if ($dayOfWeek === null) {
            availabilityRespond(400, ['success' => false, 'message' => 'day_of_week must be an integer between 0 (Sunday) and 6 (Saturday).']);
        }

        $startTime = parseTimeOfDay($payload['start_time'] ?? ($payload['startTime'] ?? null));
        $endTime = parseTimeOfDay($payload['end_time'] ?? ($payload['endTime'] ?? null));
        if ($startTime === null || $endTime === null) {
            availabilityRespond(400, ['success' => false, 'message' => 'start_time and end_time must use HH:MM or HH:MM:SS format.']);
        }
        if ($startTime >= $endTime) {
            availabilityRespond(400, ['success' => false, 'message' => 'end_time must be after start_time.']);
        }

        $isActive = parseAvailabilityBool($payload['is_active'] ?? ($payload['isActive'] ?? null), true);
        if ($isActive === null) {
            availabilityRespond(400, ['success' => false, 'message' => 'Invalid is_active value.']);
        }

        $result = updateAvailability($id, $userId, $dayOfWeek, $startTime, $endTime, $isActive);
        if (!$result['ok']) {
            availabilityRespond($result['code'], ['success' => false, 'message' => $result['message']]);
        }

        availabilityRespond(200, [
            'success' => true,
            'message' => 'Availability schedule updated successfully.',
            'availability' => $result['availability'],
        ]);
    }

    // DELETE AVAILABILITY SCHEDULE
    if ($action === 'delete_availability') {
        $id = parsePositiveAvailabilityInt($payload['id'] ?? null);
        if ($id === null) {
            availabilityRespond(400, ['success' => false, 'message' => 'Invalid availability ID.']);
        }

        $result = deleteAvailability($id, $userId);
        if (!$result['ok']) {
            availabilityRespond($result['code'], ['success' => false, 'message' => $result['message']]);
        }

        availabilityRespond(200, [
            'success' => true,
            'message' => 'Availability schedule deleted successfully.',
        ]);
    }

    // CREATE UNAVAILABILITY PERIOD
    if ($action === 'create_unavailability') {
        $startDt = parseAvailabilityDatetime($payload['start_datetime'] ?? ($payload['startDatetime'] ?? null));
        $endDt = parseAvailabilityDatetime($payload['end_datetime'] ?? ($payload['endDatetime'] ?? null));
        if ($startDt === null || $endDt === null) {
            availabilityRespond(400, ['success' => false, 'message' => 'start_datetime and end_datetime must be valid YYYY-MM-DD HH:MM values.']);
        }
        if ($startDt >= $endDt) {
            availabilityRespond(400, ['success' => false, 'message' => 'end_datetime must be after start_datetime.']);
        }
        if (strtotime($endDt) <= time()) {
            availabilityRespond(400, ['success' => false, 'message' => 'Unavailability end date and time must be in the future.']);
        }

        $reasonCheck = parseUnavailabilityReason($payload['reason'] ?? null);
        if (!$reasonCheck['ok']) {
            availabilityRespond(400, ['success' => false, 'message' => $reasonCheck['message']]);
        }

        $result = createUnavailability($userId, $startDt, $endDt, $reasonCheck['reason']);
        if (!$result['ok']) {
            availabilityRespond($result['code'], ['success' => false, 'message' => $result['message']]);
        }

        availabilityRespond(201, [
            'success' => true,
            'message' => 'Unavailability period created successfully.',
            'id' => $result['unavailability']['id'],
            'unavailability' => $result['unavailability'],
        ]);
    }

    // UPDATE UNAVAILABILITY PERIOD
    if ($action === 'update_unavailability') {
        $id = parsePositiveAvailabilityInt($payload['id'] ?? null);
        if ($id === null) {
            availabilityRespond(400, ['success' => false, 'message' => 'Invalid unavailability ID.']);
        }

        $startDt = parseAvailabilityDatetime($payload['start_datetime'] ?? ($payload['startDatetime'] ?? null));
        $endDt = parseAvailabilityDatetime($payload['end_datetime'] ?? ($payload['endDatetime'] ?? null));
        if ($startDt === null || $endDt === null) {
            availabilityRespond(400, ['success' => false, 'message' => 'start_datetime and end_datetime must be valid YYYY-MM-DD HH:MM values.']);
        }
        if ($startDt >= $endDt) {
            availabilityRespond(400, ['success' => false, 'message' => 'end_datetime must be after start_datetime.']);
        }
        if (strtotime($endDt) <= time()) {
            availabilityRespond(400, ['success' => false, 'message' => 'Unavailability end date and time must be in the future.']);
        }

        $reasonCheck = parseUnavailabilityReason($payload['reason'] ?? null);
        if (!$reasonCheck['ok']) {
            availabilityRespond(400, ['success' => false, 'message' => $reasonCheck['message']]);
        }

        $result = updateUnavailability($id, $userId, $startDt, $endDt, $reasonCheck['reason']);
        if (!$result['ok']) {
            availabilityRespond($result['code'], ['success' => false, 'message' => $result['message']]);
        }

        availabilityRespond(200, [
            'success' => true,
            'message' => 'Unavailability period updated successfully.',
            'unavailability' => $result['unavailability'],
        ]);
    }

    // DELETE UNAVAILABILITY PERIOD
    if ($action === 'delete_unavailability') {
        $id = parsePositiveAvailabilityInt($payload['id'] ?? null);
        if ($id === null) {
            availabilityRespond(400, ['success' => false, 'message' => 'Invalid unavailability ID.']);
        }

        $result = deleteUnavailability($id, $userId);
        if (!$result['ok']) {
            availabilityRespond($result['code'], ['success' => false, 'message' => $result['message']]);
        }

        availabilityRespond(200, [
            'success' => true,
            'message' => 'Unavailability period deleted successfully.',
        ]);
    }

    availabilityRespond(400, [
        'success' => false,
        'message' => 'Invalid action.',
    ]);
}

header('Allow: GET, POST, DELETE');
availabilityRespond(405, [
    'success' => false,
    'message' => 'Method not allowed.',
]);

?>
