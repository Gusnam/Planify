<?php

require_once __DIR__ . '/../config/database.php';

/**
 * Format a provider_availability row consistently.
 */
function formatAvailabilityRow(array $row): array {
    return [
        'id' => (int) $row['id'],
        'provider_id' => (int) $row['provider_id'],
        'day_of_week' => (int) $row['day_of_week'],
        'start_time' => $row['start_time'],
        'end_time' => $row['end_time'],
        'is_active' => (bool) $row['is_active'],
        'created_at' => $row['created_at'],
    ];
}

/**
 * Format a provider_unavailability row consistently.
 */
function formatUnavailabilityRow(array $row): array {
    return [
        'id' => (int) $row['id'],
        'provider_id' => (int) $row['provider_id'],
        'start_datetime' => $row['start_datetime'],
        'end_datetime' => $row['end_datetime'],
        'reason' => $row['reason'],
        'created_at' => $row['created_at'],
    ];
}

/**
 * Check whether a user row exists (used for public provider_id lookup).
 */
function availabilityUserExists($userId) {
    try {
        $cnx = getCnx();
        $stmt = $cnx->prepare("SELECT id FROM users WHERE id = ? LIMIT 1");
        $stmt->execute([(int) $userId]);
        return $stmt->fetch() !== false;
    } catch (PDOException $e) {
        error_log("Provider lookup failed: " . $e->getMessage());
        return false;
    }
}

/**
 * Retrieve weekly availability schedules for a provider.
 */
function getProviderAvailability($providerId, bool $onlyActive = false) {
    try {
        $cnx = getCnx();

        $sql = "SELECT id, provider_id, day_of_week, start_time, end_time, is_active, created_at
                FROM provider_availability
                WHERE provider_id = ?";
        if ($onlyActive) {
            $sql .= " AND is_active = 1";
        }
        $sql .= " ORDER BY day_of_week ASC, start_time ASC, id ASC";

        $stmt = $cnx->prepare($sql);
        $stmt->execute([(int) $providerId]);

        return array_map('formatAvailabilityRow', $stmt->fetchAll());
    } catch (PDOException $e) {
        error_log("Availability retrieval failed: " . $e->getMessage());
        return false;
    }
}

/**
 * Retrieve a single availability schedule by ID.
 */
function getAvailabilityById($availabilityId) {
    try {
        $cnx = getCnx();
        $stmt = $cnx->prepare(
            "SELECT id, provider_id, day_of_week, start_time, end_time, is_active, created_at
             FROM provider_availability
             WHERE id = ?
             LIMIT 1"
        );
        $stmt->execute([(int) $availabilityId]);
        $row = $stmt->fetch();
        return $row ? formatAvailabilityRow($row) : null;
    } catch (PDOException $e) {
        error_log("Availability lookup failed: " . $e->getMessage());
        return false;
    }
}

/**
 * Create a weekly availability schedule inside a transaction.
 * Locks the provider's `users` row first to serialize concurrent availability
 * writes and concurrent appointment bookings for that provider.
 */
function createAvailability($providerId, int $dayOfWeek, string $startTime, string $endTime, bool $isActive = true): array {
    $providerId = (int) $providerId;
    $activeInt = $isActive ? 1 : 0;
    $cnx = null;

    try {
        $cnx = getCnx();
        $cnx->beginTransaction();

        $lockUser = $cnx->prepare("SELECT id FROM users WHERE id = ? FOR UPDATE");
        $lockUser->execute([$providerId]);
        if (!$lockUser->fetch()) {
            $cnx->rollBack();
            return ['ok' => false, 'code' => 404, 'message' => 'Provider account not found.'];
        }

        // Reject overlapping schedules on the same weekday (adjacent intervals allowed).
        $overlapStmt = $cnx->prepare(
            "SELECT id
             FROM provider_availability
             WHERE provider_id = ?
               AND day_of_week = ?
               AND start_time < ?
               AND end_time > ?
             LIMIT 1
             FOR UPDATE"
        );
        $overlapStmt->execute([$providerId, $dayOfWeek, $endTime, $startTime]);
        if ($overlapStmt->fetch()) {
            $cnx->rollBack();
            return ['ok' => false, 'code' => 409, 'message' => 'This schedule overlaps an existing availability block on that day.'];
        }

        $insStmt = $cnx->prepare(
            "INSERT INTO provider_availability (provider_id, day_of_week, start_time, end_time, is_active)
             VALUES (?, ?, ?, ?, ?)"
        );
        $insStmt->execute([$providerId, $dayOfWeek, $startTime, $endTime, $activeInt]);

        $newId = (int) $cnx->lastInsertId();
        $cnx->commit();

        $record = getAvailabilityById($newId);
        if (!$record) {
            return ['ok' => false, 'code' => 500, 'message' => 'Availability was created but could not be loaded.'];
        }

        return ['ok' => true, 'code' => 201, 'availability' => $record];
    } catch (PDOException $e) {
        if ($cnx && $cnx->inTransaction()) {
            $cnx->rollBack();
        }
        error_log("Availability creation failed: " . $e->getMessage());
        return ['ok' => false, 'code' => 500, 'message' => 'Could not create availability schedule.'];
    }
}

/**
 * Update an existing availability schedule owned by the provider.
 */
function updateAvailability($availabilityId, $providerId, int $dayOfWeek, string $startTime, string $endTime, bool $isActive): array {
    $availabilityId = (int) $availabilityId;
    $providerId = (int) $providerId;
    $activeInt = $isActive ? 1 : 0;
    $cnx = null;

    try {
        $cnx = getCnx();
        $cnx->beginTransaction();

        $lockUser = $cnx->prepare("SELECT id FROM users WHERE id = ? FOR UPDATE");
        $lockUser->execute([$providerId]);
        if (!$lockUser->fetch()) {
            $cnx->rollBack();
            return ['ok' => false, 'code' => 404, 'message' => 'Provider account not found.'];
        }

        $existingStmt = $cnx->prepare(
            "SELECT id, provider_id
             FROM provider_availability
             WHERE id = ?
             LIMIT 1
             FOR UPDATE"
        );
        $existingStmt->execute([$availabilityId]);
        $existing = $existingStmt->fetch();

        if (!$existing) {
            $cnx->rollBack();
            return ['ok' => false, 'code' => 404, 'message' => 'Availability schedule not found.'];
        }

        if ((int) $existing['provider_id'] !== $providerId) {
            $cnx->rollBack();
            return ['ok' => false, 'code' => 403, 'message' => 'You are not authorized to modify this availability schedule.'];
        }

        $overlapStmt = $cnx->prepare(
            "SELECT id
             FROM provider_availability
             WHERE provider_id = ?
               AND day_of_week = ?
               AND id <> ?
               AND start_time < ?
               AND end_time > ?
             LIMIT 1
             FOR UPDATE"
        );
        $overlapStmt->execute([$providerId, $dayOfWeek, $availabilityId, $endTime, $startTime]);
        if ($overlapStmt->fetch()) {
            $cnx->rollBack();
            return ['ok' => false, 'code' => 409, 'message' => 'This schedule overlaps an existing availability block on that day.'];
        }

        $updStmt = $cnx->prepare(
            "UPDATE provider_availability
             SET day_of_week = ?,
                 start_time = ?,
                 end_time = ?,
                 is_active = ?
             WHERE id = ? AND provider_id = ?"
        );
        $updStmt->execute([$dayOfWeek, $startTime, $endTime, $activeInt, $availabilityId, $providerId]);

        $cnx->commit();

        $record = getAvailabilityById($availabilityId);
        if (!$record) {
            return ['ok' => false, 'code' => 500, 'message' => 'Availability updated but could not be loaded.'];
        }

        return ['ok' => true, 'code' => 200, 'availability' => $record];
    } catch (PDOException $e) {
        if ($cnx && $cnx->inTransaction()) {
            $cnx->rollBack();
        }
        error_log("Availability update failed: " . $e->getMessage());
        return ['ok' => false, 'code' => 500, 'message' => 'Could not update availability schedule.'];
    }
}

/**
 * Delete an availability schedule owned by the provider.
 */
function deleteAvailability($availabilityId, $providerId): array {
    $availabilityId = (int) $availabilityId;
    $providerId = (int) $providerId;
    $cnx = null;

    try {
        $cnx = getCnx();
        $cnx->beginTransaction();

        $lockUser = $cnx->prepare("SELECT id FROM users WHERE id = ? FOR UPDATE");
        $lockUser->execute([$providerId]);
        if (!$lockUser->fetch()) {
            $cnx->rollBack();
            return ['ok' => false, 'code' => 404, 'message' => 'Provider account not found.'];
        }

        $existingStmt = $cnx->prepare(
            "SELECT id, provider_id
             FROM provider_availability
             WHERE id = ?
             LIMIT 1
             FOR UPDATE"
        );
        $existingStmt->execute([$availabilityId]);
        $existing = $existingStmt->fetch();

        if (!$existing) {
            $cnx->rollBack();
            return ['ok' => false, 'code' => 404, 'message' => 'Availability schedule not found.'];
        }

        if ((int) $existing['provider_id'] !== $providerId) {
            $cnx->rollBack();
            return ['ok' => false, 'code' => 403, 'message' => 'You are not authorized to delete this availability schedule.'];
        }

        $delStmt = $cnx->prepare(
            "DELETE FROM provider_availability WHERE id = ? AND provider_id = ?"
        );
        $delStmt->execute([$availabilityId, $providerId]);

        $cnx->commit();

        return ['ok' => true, 'code' => 200];
    } catch (PDOException $e) {
        if ($cnx && $cnx->inTransaction()) {
            $cnx->rollBack();
        }
        error_log("Availability deletion failed: " . $e->getMessage());
        return ['ok' => false, 'code' => 500, 'message' => 'Could not delete availability schedule.'];
    }
}

/**
 * Retrieve unavailability periods for a provider.
 */
function getProviderUnavailability($providerId) {
    try {
        $cnx = getCnx();
        $stmt = $cnx->prepare(
            "SELECT id, provider_id, start_datetime, end_datetime, reason, created_at
             FROM provider_unavailability
             WHERE provider_id = ?
             ORDER BY start_datetime ASC, id ASC"
        );
        $stmt->execute([(int) $providerId]);

        return array_map('formatUnavailabilityRow', $stmt->fetchAll());
    } catch (PDOException $e) {
        error_log("Unavailability retrieval failed: " . $e->getMessage());
        return false;
    }
}

/**
 * Retrieve a single unavailability period by ID.
 */
function getUnavailabilityById($unavailabilityId) {
    try {
        $cnx = getCnx();
        $stmt = $cnx->prepare(
            "SELECT id, provider_id, start_datetime, end_datetime, reason, created_at
             FROM provider_unavailability
             WHERE id = ?
             LIMIT 1"
        );
        $stmt->execute([(int) $unavailabilityId]);
        $row = $stmt->fetch();
        return $row ? formatUnavailabilityRow($row) : null;
    } catch (PDOException $e) {
        error_log("Unavailability lookup failed: " . $e->getMessage());
        return false;
    }
}

/**
 * Create an unavailability period inside a transaction.
 * Locks the provider's `users` row first, rejects overlapping unavailability
 * blocks, and rejects periods that conflict with existing active appointments.
 */
function createUnavailability($providerId, string $startDatetime, string $endDatetime, ?string $reason = null): array {
    $providerId = (int) $providerId;
    $cnx = null;

    try {
        $cnx = getCnx();
        $cnx->beginTransaction();

        $lockUser = $cnx->prepare("SELECT id FROM users WHERE id = ? FOR UPDATE");
        $lockUser->execute([$providerId]);
        if (!$lockUser->fetch()) {
            $cnx->rollBack();
            return ['ok' => false, 'code' => 404, 'message' => 'Provider account not found.'];
        }

        // Reject overlapping unavailability periods (adjacent intervals allowed).
        $overlapStmt = $cnx->prepare(
            "SELECT id
             FROM provider_unavailability
             WHERE provider_id = ?
               AND start_datetime < ?
               AND end_datetime > ?
             LIMIT 1
             FOR UPDATE"
        );
        $overlapStmt->execute([$providerId, $endDatetime, $startDatetime]);
        if ($overlapStmt->fetch()) {
            $cnx->rollBack();
            return ['ok' => false, 'code' => 409, 'message' => 'This unavailability period overlaps an existing unavailability block.'];
        }

        // Reject periods overlapping an existing pending or confirmed appointment.
        $apptConflictStmt = $cnx->prepare(
            "SELECT a.appointments_id
             FROM appointments a
             JOIN services s ON s.id = a.service_id
             WHERE s.provider_id = ?
               AND a.status IN ('pending', 'confirmed')
               AND a.appointment_datetime >= ?
               AND a.appointment_datetime < ?
             LIMIT 1
             FOR UPDATE"
        );
        $apptConflictStmt->execute([$providerId, $startDatetime, $endDatetime]);
        if ($apptConflictStmt->fetch()) {
            $cnx->rollBack();
            return ['ok' => false, 'code' => 409, 'message' => 'This unavailability period conflicts with an existing active appointment.'];
        }

        $insStmt = $cnx->prepare(
            "INSERT INTO provider_unavailability (provider_id, start_datetime, end_datetime, reason)
             VALUES (?, ?, ?, ?)"
        );
        $insStmt->execute([$providerId, $startDatetime, $endDatetime, $reason]);

        $newId = (int) $cnx->lastInsertId();
        $cnx->commit();

        $record = getUnavailabilityById($newId);
        if (!$record) {
            return ['ok' => false, 'code' => 500, 'message' => 'Unavailability was created but could not be loaded.'];
        }

        return ['ok' => true, 'code' => 201, 'unavailability' => $record];
    } catch (PDOException $e) {
        if ($cnx && $cnx->inTransaction()) {
            $cnx->rollBack();
        }
        error_log("Unavailability creation failed: " . $e->getMessage());
        return ['ok' => false, 'code' => 500, 'message' => 'Could not create unavailability period.'];
    }
}

/**
 * Update an existing unavailability period owned by the provider.
 */
function updateUnavailability($unavailabilityId, $providerId, string $startDatetime, string $endDatetime, ?string $reason = null): array {
    $unavailabilityId = (int) $unavailabilityId;
    $providerId = (int) $providerId;
    $cnx = null;

    try {
        $cnx = getCnx();
        $cnx->beginTransaction();

        $lockUser = $cnx->prepare("SELECT id FROM users WHERE id = ? FOR UPDATE");
        $lockUser->execute([$providerId]);
        if (!$lockUser->fetch()) {
            $cnx->rollBack();
            return ['ok' => false, 'code' => 404, 'message' => 'Provider account not found.'];
        }

        $existingStmt = $cnx->prepare(
            "SELECT id, provider_id
             FROM provider_unavailability
             WHERE id = ?
             LIMIT 1
             FOR UPDATE"
        );
        $existingStmt->execute([$unavailabilityId]);
        $existing = $existingStmt->fetch();

        if (!$existing) {
            $cnx->rollBack();
            return ['ok' => false, 'code' => 404, 'message' => 'Unavailability period not found.'];
        }

        if ((int) $existing['provider_id'] !== $providerId) {
            $cnx->rollBack();
            return ['ok' => false, 'code' => 403, 'message' => 'You are not authorized to modify this unavailability period.'];
        }

        $overlapStmt = $cnx->prepare(
            "SELECT id
             FROM provider_unavailability
             WHERE provider_id = ?
               AND id <> ?
               AND start_datetime < ?
               AND end_datetime > ?
             LIMIT 1
             FOR UPDATE"
        );
        $overlapStmt->execute([$providerId, $unavailabilityId, $endDatetime, $startDatetime]);
        if ($overlapStmt->fetch()) {
            $cnx->rollBack();
            return ['ok' => false, 'code' => 409, 'message' => 'This unavailability period overlaps an existing unavailability block.'];
        }

        $apptConflictStmt = $cnx->prepare(
            "SELECT a.appointments_id
             FROM appointments a
             JOIN services s ON s.id = a.service_id
             WHERE s.provider_id = ?
               AND a.status IN ('pending', 'confirmed')
               AND a.appointment_datetime >= ?
               AND a.appointment_datetime < ?
             LIMIT 1
             FOR UPDATE"
        );
        $apptConflictStmt->execute([$providerId, $startDatetime, $endDatetime]);
        if ($apptConflictStmt->fetch()) {
            $cnx->rollBack();
            return ['ok' => false, 'code' => 409, 'message' => 'This unavailability period conflicts with an existing active appointment.'];
        }

        $updStmt = $cnx->prepare(
            "UPDATE provider_unavailability
             SET start_datetime = ?,
                 end_datetime = ?,
                 reason = ?
             WHERE id = ? AND provider_id = ?"
        );
        $updStmt->execute([$startDatetime, $endDatetime, $reason, $unavailabilityId, $providerId]);

        $cnx->commit();

        $record = getUnavailabilityById($unavailabilityId);
        if (!$record) {
            return ['ok' => false, 'code' => 500, 'message' => 'Unavailability updated but could not be loaded.'];
        }

        return ['ok' => true, 'code' => 200, 'unavailability' => $record];
    } catch (PDOException $e) {
        if ($cnx && $cnx->inTransaction()) {
            $cnx->rollBack();
        }
        error_log("Unavailability update failed: " . $e->getMessage());
        return ['ok' => false, 'code' => 500, 'message' => 'Could not update unavailability period.'];
    }
}

/**
 * Delete an unavailability period owned by the provider.
 */
function deleteUnavailability($unavailabilityId, $providerId): array {
    $unavailabilityId = (int) $unavailabilityId;
    $providerId = (int) $providerId;
    $cnx = null;

    try {
        $cnx = getCnx();
        $cnx->beginTransaction();

        $lockUser = $cnx->prepare("SELECT id FROM users WHERE id = ? FOR UPDATE");
        $lockUser->execute([$providerId]);
        if (!$lockUser->fetch()) {
            $cnx->rollBack();
            return ['ok' => false, 'code' => 404, 'message' => 'Provider account not found.'];
        }

        $existingStmt = $cnx->prepare(
            "SELECT id, provider_id
             FROM provider_unavailability
             WHERE id = ?
             LIMIT 1
             FOR UPDATE"
        );
        $existingStmt->execute([$unavailabilityId]);
        $existing = $existingStmt->fetch();

        if (!$existing) {
            $cnx->rollBack();
            return ['ok' => false, 'code' => 404, 'message' => 'Unavailability period not found.'];
        }

        if ((int) $existing['provider_id'] !== $providerId) {
            $cnx->rollBack();
            return ['ok' => false, 'code' => 403, 'message' => 'You are not authorized to delete this unavailability period.'];
        }

        $delStmt = $cnx->prepare(
            "DELETE FROM provider_unavailability WHERE id = ? AND provider_id = ?"
        );
        $delStmt->execute([$unavailabilityId, $providerId]);

        $cnx->commit();

        return ['ok' => true, 'code' => 200];
    } catch (PDOException $e) {
        if ($cnx && $cnx->inTransaction()) {
            $cnx->rollBack();
        }
        error_log("Unavailability deletion failed: " . $e->getMessage());
        return ['ok' => false, 'code' => 500, 'message' => 'Could not delete unavailability period.'];
    }
}

/**
 * Verify that a provider is available for a booking at `$appointmentDatetime`.
 *
 * Must be called inside an open PDO transaction that already holds
 * `SELECT id FROM users WHERE id = ? FOR UPDATE` on `$providerId`.
 * Uses half-open intervals `[start_time, end_time)` and `[start_datetime, end_datetime)`.
 */
function checkProviderAvailabilityForBooking(PDO $cnx, int $providerId, string $appointmentDatetime): array {
    $dt = DateTime::createFromFormat('!Y-m-d H:i:s', $appointmentDatetime);
    if (!$dt || $dt->format('Y-m-d H:i:s') !== $appointmentDatetime) {
        return ['ok' => false, 'code' => 400, 'message' => 'Invalid appointment date and time.'];
    }

    $dayOfWeek = (int) $dt->format('w'); // 0 = Sunday .. 6 = Saturday
    $timeOfDay = $dt->format('H:i:s');

    $availStmt = $cnx->prepare(
        "SELECT id
         FROM provider_availability
         WHERE provider_id = ?
           AND day_of_week = ?
           AND is_active = 1
           AND start_time <= ?
           AND ? < end_time
         LIMIT 1
         FOR UPDATE"
    );
    $availStmt->execute([$providerId, $dayOfWeek, $timeOfDay, $timeOfDay]);
    if (!$availStmt->fetch()) {
        return ['ok' => false, 'code' => 400, 'message' => 'The provider is not available at the requested day and time.'];
    }

    $unavailStmt = $cnx->prepare(
        "SELECT id
         FROM provider_unavailability
         WHERE provider_id = ?
           AND start_datetime <= ?
           AND ? < end_datetime
         LIMIT 1
         FOR UPDATE"
    );
    $unavailStmt->execute([$providerId, $appointmentDatetime, $appointmentDatetime]);
    if ($unavailStmt->fetch()) {
        return ['ok' => false, 'code' => 409, 'message' => 'The provider is unavailable during the requested time.'];
    }

    return ['ok' => true];
}

?>
