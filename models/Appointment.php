<?php

require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/Availability.php';

/**
 * Format a joined appointment row into a consistent response structure.
 */
function formatAppointmentRow(array $row): array {
    return [
        'id' => (int) $row['appointments_id'],
        'appointments_id' => (int) $row['appointments_id'],
        'service_id' => (int) $row['service_id'],
        'student_id' => (int) $row['student_id'],
        'provider_id' => (int) $row['provider_id'],
        'title' => $row['service_title'],
        'price' => (float) $row['service_price'],
        'appointment_datetime' => $row['appointment_datetime'],
        'status' => $row['status'],
        'date_created_appointment' => $row['date_created_appointment'],
        'provider' => [
            'id' => (int) $row['provider_id'],
            'username' => $row['provider_username'],
            'name' => trim($row['provider_first_name'] . ' ' . $row['provider_last_name']),
        ],
        'student' => [
            'id' => (int) $row['student_id'],
            'username' => $row['student_username'],
            'name' => trim($row['student_first_name'] . ' ' . $row['student_last_name']),
        ],
    ];
}

/**
 * Shared SELECT clause for joined appointment records.
 */
function appointmentSelectSql(): string {
    return "SELECT a.appointments_id,
                   a.service_id,
                   a.student_id,
                   a.appointment_datetime,
                   a.status,
                   a.date_created_appointment,
                   s.provider_id,
                   s.title AS service_title,
                   s.price AS service_price,
                   p.username AS provider_username,
                   p.first_name AS provider_first_name,
                   p.last_name AS provider_last_name,
                   st.username AS student_username,
                   st.first_name AS student_first_name,
                   st.last_name AS student_last_name
            FROM appointments a
            JOIN services s ON s.id = a.service_id
            JOIN users p ON p.id = s.provider_id
            JOIN users st ON st.id = a.student_id";
}

/**
 * Retrieve all appointments booked by a student.
 */
function getStudentAppointments($studentId) {
    try {
        $cnx = getCnx();

        $sql = appointmentSelectSql() . "
                WHERE a.student_id = ?
                ORDER BY a.appointment_datetime DESC, a.appointments_id DESC
                LIMIT 200";

        $stmt = $cnx->prepare($sql);
        $stmt->execute([(int) $studentId]);

        return array_map('formatAppointmentRow', $stmt->fetchAll());
    } catch (PDOException $e) {
        error_log("Student appointments retrieval failed: " . $e->getMessage());
        return false;
    }
}

/**
 * Retrieve all appointments belonging to a provider's services.
 */
function getProviderAppointments($providerId) {
    try {
        $cnx = getCnx();

        $sql = appointmentSelectSql() . "
                WHERE s.provider_id = ?
                ORDER BY a.appointment_datetime DESC, a.appointments_id DESC
                LIMIT 200";

        $stmt = $cnx->prepare($sql);
        $stmt->execute([(int) $providerId]);

        return array_map('formatAppointmentRow', $stmt->fetchAll());
    } catch (PDOException $e) {
        error_log("Provider appointments retrieval failed: " . $e->getMessage());
        return false;
    }
}

/**
 * Retrieve one appointment by its primary key (appointments_id).
 */
function getAppointmentById($appointmentId) {
    try {
        $cnx = getCnx();

        $sql = appointmentSelectSql() . "
                WHERE a.appointments_id = ?
                LIMIT 1";

        $stmt = $cnx->prepare($sql);
        $stmt->execute([(int) $appointmentId]);

        $row = $stmt->fetch();
        return $row ? formatAppointmentRow($row) : null;
    } catch (PDOException $e) {
        error_log("Appointment lookup failed: " . $e->getMessage());
        return false;
    }
}

/**
 * Book an appointment inside a transaction using deterministic row locking.
 *
 * Concurrency strategy (without modifying the existing database schema):
 * 1. Pre-read the service's provider_id to determine the two participant user IDs.
 * 2. Inside a transaction, lock both participant rows in `users` in strict
 *    ascending ID order (`min(student, provider)` then `max(student, provider)`),
 *    then lock the target `services` row (`FOR UPDATE`).
 *    - Deterministic ascending user-row lock ordering prevents deadlocks when
 *      two users interact concurrently.
 *    - Locking both user rows serializes concurrent bookings involving the same
 *      student across different services AND involving the same provider across
 *      different services (as well as two students booking the same service).
 * 3. Perform all four active-appointment conflict checks with `FOR UPDATE`
 *    locking reads so InnoDB always checks the latest committed rows even under
 *    REPEATABLE READ.
 * 4. Insert the appointment and also translate MySQL 1062 duplicate-key errors
 *    to HTTP 409 if a unique index exists.
 */
function bookAppointment($studentId, $serviceId, $appointmentDatetime): array {
    $studentId = (int) $studentId;
    $serviceId = (int) $serviceId;
    $cnx = null;

    try {
        $cnx = getCnx();

        // Pre-read provider_id so we know which two user rows to lock in order.
        $preStmt = $cnx->prepare(
            "SELECT id, provider_id, status FROM services WHERE id = ? LIMIT 1"
        );
        $preStmt->execute([$serviceId]);
        $preService = $preStmt->fetch();

        if (!$preService) {
            return ['ok' => false, 'code' => 404, 'message' => 'Service not found.'];
        }

        $providerId = (int) $preService['provider_id'];

        if ($providerId === $studentId) {
            return ['ok' => false, 'code' => 400, 'message' => 'You cannot book your own service.'];
        }

        $cnx->beginTransaction();

        // Deterministic ascending lock order on participant user rows.
        $firstUserId = min($studentId, $providerId);
        $secondUserId = max($studentId, $providerId);

        $lockUser = $cnx->prepare("SELECT id FROM users WHERE id = ? FOR UPDATE");
        $lockUser->execute([$firstUserId]);
        if (!$lockUser->fetch()) {
            $cnx->rollBack();
            return ['ok' => false, 'code' => 404, 'message' => 'Account not found.'];
        }

        if ($secondUserId !== $firstUserId) {
            $lockUser->execute([$secondUserId]);
            if (!$lockUser->fetch()) {
                $cnx->rollBack();
                return ['ok' => false, 'code' => 404, 'message' => 'Service provider not found.'];
            }
        }

        // Lock and re-verify the service row inside the transaction.
        $svcStmt = $cnx->prepare(
            "SELECT id, provider_id, status, booking_mode
             FROM services
             WHERE id = ?
             FOR UPDATE"
        );
        $svcStmt->execute([$serviceId]);
        $service = $svcStmt->fetch();

        if (!$service) {
            $cnx->rollBack();
            return ['ok' => false, 'code' => 404, 'message' => 'Service not found.'];
        }

        if ((int) $service['provider_id'] !== $providerId) {
            $cnx->rollBack();
            return ['ok' => false, 'code' => 409, 'message' => 'Service details changed. Please try again.'];
        }

        if ($service['status'] !== 'published') {
            $cnx->rollBack();
            return ['ok' => false, 'code' => 400, 'message' => 'This service is not available for booking.'];
        }

        // Enforce provider weekly availability and unavailability inside the transaction.
        $availCheck = checkProviderAvailabilityForBooking($cnx, $providerId, $appointmentDatetime);
        if (!$availCheck['ok']) {
            $cnx->rollBack();
            return $availCheck;
        }

        // 1. Same student booking the same service and slot twice.
        $dupStmt = $cnx->prepare(
            "SELECT appointments_id
             FROM appointments
             WHERE service_id = ?
               AND student_id = ?
               AND appointment_datetime = ?
               AND status IN ('pending', 'confirmed')
             LIMIT 1
             FOR UPDATE"
        );
        $dupStmt->execute([$serviceId, $studentId, $appointmentDatetime]);
        if ($dupStmt->fetch()) {
            $cnx->rollBack();
            return ['ok' => false, 'code' => 409, 'message' => 'You already booked this slot.'];
        }

        // 2. Same service slot already booked by another student.
        $slotStmt = $cnx->prepare(
            "SELECT appointments_id
             FROM appointments
             WHERE service_id = ?
               AND appointment_datetime = ?
               AND status IN ('pending', 'confirmed')
             LIMIT 1
             FOR UPDATE"
        );
        $slotStmt->execute([$serviceId, $appointmentDatetime]);
        if ($slotStmt->fetch()) {
            $cnx->rollBack();
            return ['ok' => false, 'code' => 409, 'message' => 'This time slot is already booked.'];
        }

        // 3. Same student has another active appointment at that datetime (any service).
        $studentOverlapStmt = $cnx->prepare(
            "SELECT appointments_id
             FROM appointments
             WHERE student_id = ?
               AND appointment_datetime = ?
               AND status IN ('pending', 'confirmed')
             LIMIT 1
             FOR UPDATE"
        );
        $studentOverlapStmt->execute([$studentId, $appointmentDatetime]);
        if ($studentOverlapStmt->fetch()) {
            $cnx->rollBack();
            return ['ok' => false, 'code' => 409, 'message' => 'You already have another appointment at this time.'];
        }

        // 4. Same provider has another active appointment at that datetime (any service).
        $providerOverlapStmt = $cnx->prepare(
            "SELECT a.appointments_id
             FROM appointments a
             JOIN services s ON s.id = a.service_id
             WHERE s.provider_id = ?
               AND a.appointment_datetime = ?
               AND a.status IN ('pending', 'confirmed')
             LIMIT 1
             FOR UPDATE"
        );
        $providerOverlapStmt->execute([$providerId, $appointmentDatetime]);
        if ($providerOverlapStmt->fetch()) {
            $cnx->rollBack();
            return ['ok' => false, 'code' => 409, 'message' => 'The provider already has an appointment at this time.'];
        }

        $initialStatus = $service['booking_mode'] === 'Approve each request'
            ? 'pending'
            : 'confirmed';

        $insertStmt = $cnx->prepare(
            "INSERT INTO appointments (service_id, student_id, appointment_datetime, status)
             VALUES (?, ?, ?, ?)"
        );

        try {
            $insertStmt->execute([$serviceId, $studentId, $appointmentDatetime, $initialStatus]);
        } catch (PDOException $e) {
            if ($cnx->inTransaction()) {
                $cnx->rollBack();
            }
            if ((int) ($e->errorInfo[1] ?? 0) === 1062) {
                return ['ok' => false, 'code' => 409, 'message' => 'This slot is already booked.'];
            }
            throw $e;
        }

        $appointmentId = (int) $cnx->lastInsertId();
        $cnx->commit();

        $appointment = getAppointmentById($appointmentId);
        if (!$appointment) {
            return ['ok' => false, 'code' => 500, 'message' => 'Appointment was created but could not be loaded.'];
        }

        return [
            'ok' => true,
            'code' => 201,
            'appointment' => $appointment,
        ];
    } catch (PDOException $e) {
        if ($cnx && $cnx->inTransaction()) {
            $cnx->rollBack();
        }
        error_log("Appointment booking failed: " . $e->getMessage());
        return ['ok' => false, 'code' => 500, 'message' => 'Could not book the appointment.'];
    }
}

/**
 * Confirm or cancel an appointment inside a transaction with row locking.
 */
function updateAppointmentStatus($appointmentId, $actorUserId, $action): array {
    $appointmentId = (int) $appointmentId;
    $actorUserId = (int) $actorUserId;
    $cnx = null;

    if (!in_array($action, ['confirm', 'cancel'], true)) {
        return ['ok' => false, 'code' => 400, 'message' => 'Invalid appointment action.'];
    }

    try {
        $cnx = getCnx();
        $cnx->beginTransaction();

        $stmt = $cnx->prepare(
            "SELECT a.appointments_id,
                    a.service_id,
                    a.student_id,
                    a.appointment_datetime,
                    a.status,
                    s.provider_id
             FROM appointments a
             JOIN services s ON s.id = a.service_id
             WHERE a.appointments_id = ?
             LIMIT 1
             FOR UPDATE"
        );
        $stmt->execute([$appointmentId]);
        $appt = $stmt->fetch();

        if (!$appt) {
            $cnx->rollBack();
            return ['ok' => false, 'code' => 404, 'message' => 'Appointment not found.'];
        }

        $isStudent = (int) $appt['student_id'] === $actorUserId;
        $isProvider = (int) $appt['provider_id'] === $actorUserId;

        if (!$isStudent && !$isProvider) {
            $cnx->rollBack();
            return ['ok' => false, 'code' => 403, 'message' => 'You are not authorized to modify this appointment.'];
        }

        $currentStatus = $appt['status'];
        $scheduledTs = strtotime((string) $appt['appointment_datetime']);

        if ($action === 'confirm') {
            if (!$isProvider) {
                $cnx->rollBack();
                return ['ok' => false, 'code' => 403, 'message' => 'Only the service provider can confirm this appointment.'];
            }

            if ($currentStatus !== 'pending') {
                $cnx->rollBack();
                $msg = $currentStatus === 'confirmed'
                    ? 'Appointment is already confirmed.'
                    : 'Only pending appointments can be confirmed.';
                return ['ok' => false, 'code' => 409, 'message' => $msg];
            }

            if ($scheduledTs === false || $scheduledTs <= time()) {
                $cnx->rollBack();
                return ['ok' => false, 'code' => 400, 'message' => 'Past appointments cannot be confirmed.'];
            }

            $newStatus = 'confirmed';
        } else {
            if (!in_array($currentStatus, ['pending', 'confirmed'], true)) {
                $cnx->rollBack();
                $msg = $currentStatus === 'cancelled'
                    ? 'Appointment is already cancelled.'
                    : 'This appointment cannot be cancelled.';
                return ['ok' => false, 'code' => 409, 'message' => $msg];
            }

            if ($scheduledTs === false || $scheduledTs <= time()) {
                $cnx->rollBack();
                return ['ok' => false, 'code' => 400, 'message' => 'Past appointments cannot be cancelled.'];
            }

            $newStatus = 'cancelled';
        }

        $updStmt = $cnx->prepare(
            "UPDATE appointments
             SET status = ?
             WHERE appointments_id = ?"
        );
        $updStmt->execute([$newStatus, $appointmentId]);

        $cnx->commit();

        $updated = getAppointmentById($appointmentId);
        if (!$updated) {
            return ['ok' => false, 'code' => 500, 'message' => 'Appointment updated but could not be loaded.'];
        }

        return [
            'ok' => true,
            'code' => 200,
            'status' => $newStatus,
            'appointment' => $updated,
        ];
    } catch (PDOException $e) {
        if ($cnx && $cnx->inTransaction()) {
            $cnx->rollBack();
        }
        error_log("Appointment status update failed: " . $e->getMessage());
        return ['ok' => false, 'code' => 500, 'message' => 'Could not update the appointment.'];
    }
}

?>
