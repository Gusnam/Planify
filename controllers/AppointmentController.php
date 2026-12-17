<?php

require_once __DIR__ . '/../config/security.php';
require_once __DIR__ . '/../models/Appointment.php';

planifyStartSession();
planifySendSecurityHeaders(false);

header('Content-Type: application/json; charset=utf-8');

function appointmentRespond(int $statusCode, array $payload): void {
    http_response_code($statusCode);
    echo json_encode($payload);
    exit;
}

/**
 * Strictly parse a positive integer ID (rejects booleans, floats, strings with junk, <= 0).
 */
function parsePositiveAppointmentInt($value): ?int {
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
 * Validate and normalize an appointment datetime to `Y-m-d H:i:s` and require a future timestamp.
 */
function parseFutureAppointmentDatetime($raw): array {
    if (!is_string($raw)) {
        return ['ok' => false, 'message' => 'Please provide a valid appointment date and time.'];
    }

    $value = str_replace('T', ' ', trim($raw));

    if (preg_match('/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/', $value) === 1) {
        $value .= ':00';
    } elseif (preg_match('/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/', $value) !== 1) {
        return ['ok' => false, 'message' => 'Appointment date and time must use YYYY-MM-DD HH:MM format.'];
    }

    $dt = DateTime::createFromFormat('!Y-m-d H:i:s', $value);
    $errors = DateTime::getLastErrors();
    $hasErrors = is_array($errors) && (($errors['warning_count'] ?? 0) > 0 || ($errors['error_count'] ?? 0) > 0);

    if (!$dt || $hasErrors || $dt->format('Y-m-d H:i:s') !== $value) {
        return ['ok' => false, 'message' => 'Please provide a valid calendar date and time.'];
    }

    if ($dt->getTimestamp() <= time()) {
        return ['ok' => false, 'message' => 'Appointment date and time must be in the future.'];
    }

    return ['ok' => true, 'datetime' => $value];
}

/**
 * Read POST payload from either application/json or standard form encoding.
 */
function readAppointmentPayload(): ?array {
    $contentType = $_SERVER['CONTENT_TYPE'] ?? '';
    if (stripos($contentType, 'application/json') !== false) {
        $raw = file_get_contents('php://input');
        $decoded = json_decode($raw, true);
        return is_array($decoded) ? $decoded : null;
    }

    return $_POST;
}

// Authentication required for every endpoint
if (!isset($_SESSION['user_id'])) {
    appointmentRespond(401, [
        'success' => false,
        'message' => 'You must log in first.',
    ]);
}

$userId = (int) $_SESSION['user_id'];
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

// GET: Retrieve one appointment or list appointments for the authenticated user
if ($method === 'GET') {
    $rawId = $_GET['id'] ?? ($_GET['appointments_id'] ?? null);

    if ($rawId !== null) {
        $appointmentId = parsePositiveAppointmentInt($rawId);
        if ($appointmentId === null) {
            appointmentRespond(400, [
                'success' => false,
                'message' => 'Invalid appointment ID.',
            ]);
        }

        $appointment = getAppointmentById($appointmentId);
        if ($appointment === false) {
            appointmentRespond(500, [
                'success' => false,
                'message' => 'Could not retrieve appointment.',
            ]);
        }
        if ($appointment === null) {
            appointmentRespond(404, [
                'success' => false,
                'message' => 'Appointment not found.',
            ]);
        }

        $isClient = $appointment['student_id'] === $userId;
        $isProvider = $appointment['provider_id'] === $userId;

        if (!$isClient && !$isProvider) {
            appointmentRespond(403, [
                'success' => false,
                'message' => 'You are not authorized to view this appointment.',
            ]);
        }

        appointmentRespond(200, [
            'success' => true,
            'side' => $isProvider ? 'provider' : 'client',
            'appointment' => $appointment,
        ]);
    }

    $roleFilter = isset($_GET['role']) ? strtolower(trim((string) $_GET['role'])) : '';

    if ($roleFilter === '' || $roleFilter === 'all') {
        $asClient = getStudentAppointments($userId);
        $asProvider = getProviderAppointments($userId);

        if ($asClient === false || $asProvider === false) {
            appointmentRespond(500, [
                'success' => false,
                'message' => 'Could not retrieve appointments.',
            ]);
        }

        appointmentRespond(200, [
            'success' => true,
            'asClient' => $asClient,
            'asProvider' => $asProvider,
        ]);
    }

    if (in_array($roleFilter, ['client', 'student'], true)) {
        $asClient = getStudentAppointments($userId);
        if ($asClient === false) {
            appointmentRespond(500, [
                'success' => false,
                'message' => 'Could not retrieve student appointments.',
            ]);
        }

        appointmentRespond(200, [
            'success' => true,
            'asClient' => $asClient,
            'appointments' => $asClient,
        ]);
    }

    if ($roleFilter === 'provider') {
        $asProvider = getProviderAppointments($userId);
        if ($asProvider === false) {
            appointmentRespond(500, [
                'success' => false,
                'message' => 'Could not retrieve provider appointments.',
            ]);
        }

        appointmentRespond(200, [
            'success' => true,
            'asProvider' => $asProvider,
            'appointments' => $asProvider,
        ]);
    }

    appointmentRespond(400, [
        'success' => false,
        'message' => 'Invalid role filter.',
    ]);
}

/**
 * Fail closed if the authenticated user no longer exists or has been banned.
 */
function assertActiveAppointmentActor(int $userId): void {
    try {
        $cnx = getCnx();
        $stmt = $cnx->prepare('SELECT id, banned FROM users WHERE id = ? LIMIT 1');
        $stmt->execute([$userId]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$row) {
            appointmentRespond(401, [
                'success' => false,
                'message' => 'Your account could not be verified.',
            ]);
        }
        if (!empty($row['banned'])) {
            appointmentRespond(403, [
                'success' => false,
                'message' => 'Your account is suspended.',
            ]);
        }
    } catch (PDOException $e) {
        error_log('Appointment actor verification failed: ' . $e->getMessage());
        appointmentRespond(500, [
            'success' => false,
            'message' => 'Could not verify your account status.',
        ]);
    }
}

// POST: Book, confirm, or cancel an appointment
if ($method === 'POST') {
    $payload = readAppointmentPayload();
    planifyRequireCsrfJson(is_array($payload) ? $payload : null);
    assertActiveAppointmentActor($userId);

    if ($payload === null) {
        appointmentRespond(400, [
            'success' => false,
            'message' => 'Invalid JSON request body.',
        ]);
    }

    $action = strtolower(trim((string) ($payload['action'] ?? '')));

    // BOOK / CREATE APPOINTMENT
    if (in_array($action, ['create', 'book'], true)) {
        $rawServiceId = $payload['service_id'] ?? ($payload['serviceId'] ?? null);
        $serviceId = parsePositiveAppointmentInt($rawServiceId);
        if ($serviceId === null) {
            appointmentRespond(400, [
                'success' => false,
                'message' => 'Invalid service ID.',
            ]);
        }

        $rawDatetime = $payload['appointment_datetime'] ?? ($payload['when'] ?? null);
        $parsedDate = parseFutureAppointmentDatetime($rawDatetime);
        if (!$parsedDate['ok']) {
            appointmentRespond(400, [
                'success' => false,
                'message' => $parsedDate['message'],
            ]);
        }

        $result = bookAppointment($userId, $serviceId, $parsedDate['datetime']);
        if (!$result['ok']) {
            appointmentRespond($result['code'], [
                'success' => false,
                'message' => $result['message'],
            ]);
        }

        $appt = $result['appointment'];
        appointmentRespond(201, [
            'success' => true,
            'message' => 'Appointment booked successfully.',
            'id' => $appt['id'],
            'status' => $appt['status'],
            'appointment' => $appt,
        ]);
    }

    // CONFIRM OR CANCEL APPOINTMENT
    if (in_array($action, ['confirm', 'cancel'], true)) {
        $rawId = $payload['id'] ?? ($payload['appointments_id'] ?? null);
        $appointmentId = parsePositiveAppointmentInt($rawId);
        if ($appointmentId === null) {
            appointmentRespond(400, [
                'success' => false,
                'message' => 'Invalid appointment ID.',
            ]);
        }

        $result = updateAppointmentStatus($appointmentId, $userId, $action);
        if (!$result['ok']) {
            appointmentRespond($result['code'], [
                'success' => false,
                'message' => $result['message'],
            ]);
        }

        $message = $action === 'confirm'
            ? 'Appointment confirmed.'
            : 'Appointment cancelled.';

        appointmentRespond(200, [
            'success' => true,
            'message' => $message,
            'status' => $result['status'],
            'appointment' => $result['appointment'],
        ]);
    }

    appointmentRespond(400, [
        'success' => false,
        'message' => 'Invalid action.',
    ]);
}

// Unsupported HTTP method
header('Allow: GET, POST');
appointmentRespond(405, [
    'success' => false,
    'message' => 'Method not allowed.',
]);

?>
