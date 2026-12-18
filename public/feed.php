<?php
// public/feed.php
// A secret per-user calendar subscription: Google/Apple/Outlook re-sync
// this URL on their own schedule. Auth is the ics_token capability in the
// query string — no session, no cookies, nothing else exposed.
//   GET ?t=<token>  -> text/calendar (.ics) of tasks + appointments
// Anything else is a plain 404 with no hint the endpoint exists.

require_once __DIR__ . '/../config/database.php';

function feedFail($code) {
    http_response_code($code);
    header('Content-Type: text/plain; charset=utf-8');
    echo 'Not found.';
    exit;
}

$token = $_GET['t'] ?? '';
if (!is_string($token) || !preg_match('/^[0-9a-f]{40}$/', $token)) {
    feedFail(404);
}

try {
    $cnx = getCnx();
    $stmt = $cnx->prepare("SELECT id, first_name FROM users WHERE ics_token = ?");
    $stmt->execute([$token]);
    $user = $stmt->fetch(PDO::FETCH_ASSOC);
} catch (PDOException $e) {
    feedFail(503);
}

if (!$user) {
    feedFail(404);
}

$userId = (int) $user['id'];
$lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Planify//Task and Appointment Management System//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:Planify — ' . $user['first_name'],
    'X-WR-TIMEZONE: Africa/Casablanca'
];

$stamp = gmdate('Ymd\THis\Z');
$icsEscape = function ($s) {
    return str_replace(['\\', ';', ',', "\r\n", "\n"], ['\\\\', '\;', '\,', '\n', '\n'], (string) $s);
};

try {
    // ---- appointments the member is part of (either side of the booking) ----
    $stmt = $cnx->prepare(
        "SELECT a.appointments_id, a.appointment_datetime, a.status,
                a.student_id, s.title,
                stu.first_name AS student_name, prov.first_name AS provider_name
           FROM appointments a
           JOIN services s ON s.id = a.service_id
           JOIN users stu ON stu.id = a.student_id
           JOIN users prov ON prov.id = s.provider_id
          WHERE (a.student_id = ? OR s.provider_id = ?)
            AND a.status IN ('pending', 'confirmed')
          ORDER BY a.appointment_datetime
          LIMIT 500"
    );
    $stmt->execute([$userId, $userId]);
    foreach ($stmt->fetchAll(PDO::FETCH_ASSOC) as $row) {
        $start = strtotime($row['appointment_datetime']);
        $end = $start + 45 * 60;
        $other = ((int) $row['student_id'] === $userId)
            ? $row['provider_name'] : $row['student_name'];
        // both sides see the same uid so re-syncs update, never duplicate
        $lines[] = 'BEGIN:VEVENT';
        $lines[] = 'UID:planify-appt-' . (int) $row['appointments_id'] . '@planify';
        $lines[] = 'DTSTAMP:' . $stamp;
        $lines[] = 'DTSTART:' . gmdate('Ymd\THis\Z', $start);
        $lines[] = 'DTEND:' . gmdate('Ymd\THis\Z', $end);
        $lines[] = 'SUMMARY:' . $icsEscape($row['title']);
        $lines[] = 'DESCRIPTION:' . $icsEscape('with ' . $other . ' · ' . $row['status']);
        $lines[] = 'END:VEVENT';
    }

    // ---- open task deadlines, as all-day events ----
    $stmt = $cnx->prepare(
        "SELECT id, title, priority, category, due_date
           FROM tasks
          WHERE user_id = ?
            AND status <> 'completed'
            AND due_date IS NOT NULL
          ORDER BY due_date
          LIMIT 500"
    );
    $stmt->execute([$userId]);
    foreach ($stmt->fetchAll(PDO::FETCH_ASSOC) as $row) {
        $due = strtotime($row['due_date']);
        $lines[] = 'BEGIN:VEVENT';
        $lines[] = 'UID:planify-task-' . (int) $row['id'] . '@planify';
        $lines[] = 'DTSTAMP:' . $stamp;
        $lines[] = 'DTSTART;VALUE=DATE:' . date('Ymd', $due);
        $lines[] = 'DTEND;VALUE=DATE:' . date('Ymd', $due + 86400);
        $lines[] = 'SUMMARY:' . $icsEscape('Task due: ' . $row['title']);
        $lines[] = 'DESCRIPTION:' . $icsEscape($row['priority'] . ' priority · ' . $row['category']);
        $lines[] = 'CATEGORIES:' . $icsEscape($row['category']);
        $lines[] = 'END:VEVENT';
    }
} catch (PDOException $e) {
    feedFail(503);
}

$lines[] = 'END:VCALENDAR';

header('Content-Type: text/calendar; charset=utf-8');
header('Content-Disposition: attachment; filename="planify.ics"');
header('Cache-Control: private, max-age=300');
echo implode("\r\n", $lines) . "\r\n";
