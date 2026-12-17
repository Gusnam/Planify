<?php
// public/appointments.php
//   GET                -> my bookings (as a client) + bookings I received (as a provider)
//   POST {serviceId, when, note?}  -> book an offer
//   POST {id, action}  -> provider accepts/cancels, client cancels

require_once __DIR__ . '/../config/security.php';
planifyStartSession();
planifySendSecurityHeaders(false);

header('Content-Type: application/json; charset=utf-8');

require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../models/Role.php';
require_once __DIR__ . '/../models/Availability.php';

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
    try {
        $cnx = getCnx();

        // Appointments I made as a client.
        $stmt = $cnx->prepare(
            "SELECT a.appointments_id, a.service_id, a.appointment_datetime, a.status,
                    a.Date_created_Appointment,
                    s.title, s.price, s.provider_id,
                    u.username AS provider_username,
                    u.first_name AS provider_first, u.last_name AS provider_last
             FROM appointments a
             JOIN services s ON s.id = a.service_id
             JOIN users u ON u.id = s.provider_id
             WHERE a.student_id = ?
             ORDER BY a.appointment_datetime DESC
             LIMIT 200"
        );
        $stmt->execute([$userId]);
        $mine = $stmt->fetchAll();

        // Appointments on my offers (provider side).
        $stmt = $cnx->prepare(
            "SELECT a.appointments_id, a.service_id, a.appointment_datetime, a.status,
                    a.Date_created_Appointment,
                    s.title, s.price, s.provider_id,
                    u.username AS client_username,
                    u.first_name AS client_first, u.last_name AS client_last
             FROM appointments a
             JOIN services s ON s.id = a.service_id
             JOIN users u ON u.id = a.student_id
             WHERE s.provider_id = ?
             ORDER BY a.appointment_datetime DESC
             LIMIT 200"
        );
        $stmt->execute([$userId]);
        $theirs = $stmt->fetchAll();

        $shape = function ($r, $side) {
            $other = $side === 'client'
                ? ['username' => $r['provider_username'], 'name' => trim($r['provider_first'] . ' ' . $r['provider_last'])]
                : ['username' => $r['client_username'], 'name' => trim($r['client_first'] . ' ' . $r['client_last'])];
            return [
                'id' => (int) $r['appointments_id'],
                'serviceId' => (int) $r['service_id'],
                'title' => $r['title'],
                'price' => (float) $r['price'],
                'when' => $r['appointment_datetime'],
                'status' => $r['status'],
                'created' => $r['Date_created_Appointment'],
                'other' => $other,
                'side' => $side,
            ];
        };

        echo json_encode([
            'success' => true,
            'asClient' => array_map(function ($r) use ($shape) { return $shape($r, 'client'); }, $mine),
            'asProvider' => array_map(function ($r) use ($shape) { return $shape($r, 'provider'); }, $theirs),
        ]);
        exit;
    } catch (PDOException $e) {
        error_log($e->getMessage());
        fail(500, 'Could not load your appointments.');
    }
}

/* ---------------------------------------------------------------- POST */
if ($method === 'POST') {
    $payload = json_decode(file_get_contents('php://input'), true);
    planifyRequireCsrfJson(is_array($payload) ? $payload : null);
    if (!is_array($payload)) {
        fail(400, 'Invalid request body.');
    }

    $action = (string) ($payload['action'] ?? 'book');

    try {
        $cnx = getCnx();
        planifyAssertActiveAccountJson($cnx, $userId);

        /* ---- book an offer ---- */
        if ($action === 'book') {
            $serviceId = (int) ($payload['serviceId'] ?? 0);
            $when = trim((string) ($payload['when'] ?? ''));

            if ($serviceId <= 0) {
                fail(400, 'Pick an offer first.');
            }
            if ($when === '' || !preg_match('/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}/', $when)) {
                fail(400, 'Pick a date and time for the appointment.');
            }
            $when = str_replace('T', ' ', substr($when, 0, 16));
            if (strtotime($when) === false) {
                fail(400, 'That date does not look right.');
            }
            if (strtotime($when) <= time()) {
                fail(400, 'Pick a time in the future.');
            }

            $stmt = $cnx->prepare(
                "SELECT id, provider_id, status, booking_mode FROM services WHERE id = ? LIMIT 1"
            );
            $stmt->execute([$serviceId]);
            $service = $stmt->fetch();
            if (!$service) {
                fail(404, 'That offer does not exist.');
            }
            if ($service['status'] !== 'published') {
                fail(400, 'That offer is not open for booking.');
            }
            if ((int) $service['provider_id'] === $userId) {
                fail(400, 'You cannot book your own offer.');
            }

            // Enforce the same provider availability/unavailability rules as AppointmentController.php
            $availCheck = checkProviderAvailabilityForBooking($cnx, (int) $service['provider_id'], $when . ':00');
            if (!$availCheck['ok']) {
                fail($availCheck['code'], $availCheck['message']);
            }

            // The friendly pre-check: it answers the common case with a clean
            // 409. It is not the guarantee — two requests can both read zero
            // here, which is why uq_appointment_slot is what actually says no.
            $stmt = $cnx->prepare(
                "SELECT COUNT(*) FROM appointments
                 WHERE service_id = ? AND student_id = ? AND appointment_datetime = ?"
            );
            $stmt->execute([$serviceId, $userId, $when]);
            if ((int) $stmt->fetchColumn() > 0) {
                fail(409, 'You already booked that slot.');
            }

            $status = $service['booking_mode'] === 'Approve each request' ? 'pending' : 'confirmed';
            $stmt = $cnx->prepare(
                "INSERT INTO appointments (service_id, student_id, appointment_datetime, status)
                 VALUES (?, ?, ?, ?)"
            );
            try {
                $stmt->execute([$serviceId, $userId, $when, $status]);
            } catch (PDOException $e) {
                // Lost the race — the unique key rejected the second insert.
                // 1062 is MySQL/MariaDB's duplicate-entry code; anything else
                // still falls through to the 500 below.
                if ((int) ($e->errorInfo[1] ?? 0) === 1062) {
                    fail(409, 'You already booked that slot.');
                }
                throw $e;
            }

            echo json_encode([
                'success' => true,
                'id' => (int) $cnx->lastInsertId(),
                'status' => $status,
                'when' => $when,
            ]);
            exit;
        }

        /* ---- provider accepts / either side cancels ---- */
        if (in_array($action, ['confirm', 'cancel'], true)) {
            $id = (int) ($payload['id'] ?? 0);
            if ($id <= 0) {
                fail(400, 'Missing appointment id.');
            }

            $stmt = $cnx->prepare(
                "SELECT a.appointments_id, a.student_id, a.status, s.provider_id
                 FROM appointments a JOIN services s ON s.id = a.service_id
                 WHERE a.appointments_id = ? LIMIT 1"
            );
            $stmt->execute([$id]);
            $appt = $stmt->fetch();
            if (!$appt) {
                fail(404, 'That appointment does not exist.');
            }

            $isProvider = (int) $appt['provider_id'] === $userId;
            $isClient = (int) $appt['student_id'] === $userId;
            if (!$isProvider && !$isClient) {
                fail(403, 'That appointment is not yours.');
            }

            if ($action === 'confirm') {
                if (!$isProvider) {
                    fail(403, 'Only the provider can confirm a booking.');
                }
                $newStatus = 'confirmed';
            } else {
                $newStatus = 'cancelled';
            }

            $stmt = $cnx->prepare(
                "UPDATE appointments SET status = ? WHERE appointments_id = ?"
            );
            $stmt->execute([$newStatus, $id]);

            echo json_encode(['success' => true, 'status' => $newStatus]);
            exit;
        }

        fail(400, 'Unknown action.');
    } catch (PDOException $e) {
        error_log($e->getMessage());
        fail(500, 'That booking could not be saved.');
    }
}

http_response_code(405);
header('Allow: GET, POST');
echo json_encode(['success' => false, 'message' => 'Method not allowed.']);
