<?php
// models/Reminder.php
// E-mail reminders for the Notifications panel.
//
// The page load is the scheduler: every signed-in index.php render runs
// maybeSendEmailReminders(), and email_log keeps every message to exactly
// one send — a row is inserted before the mail goes out (so two racing
// page loads cannot double-send) and deleted again if mail() fails, so a
// box with no MTA simply retries on the next visit.

require_once __DIR__ . '/../config/database.php';

const PLANIFY_MAIL_HEADERS = "From: Planify <no-reply@planify.local>\r\nContent-Type: text/plain; charset=utf-8\r\n";

/* The panel ships with booking/reminders/deadlines/news on and the weekly
   recap off; a NULL email_prefs column means "keep those defaults". */
function planifyEmailPrefs($cnx, $userId) {
    $defaults = ['booking' => true, 'reminders' => true, 'deadlines' => true, 'weekly' => false, 'news' => true];
    try {
        $stmt = $cnx->prepare("SELECT email_prefs FROM users WHERE id = ?");
        $stmt->execute([(int) $userId]);
        $raw = $stmt->fetchColumn();
    } catch (PDOException $e) {
        error_log($e->getMessage());
        return $defaults;
    }
    if (!$raw) {
        return $defaults;
    }
    $stored = json_decode($raw, true);
    if (!is_array($stored)) {
        return $defaults;
    }
    return array_merge($defaults, array_intersect_key($stored, $defaults));
}

function planifySaveEmailPrefs($cnx, $userId, array $prefs) {
    $stmt = $cnx->prepare("UPDATE users SET email_prefs = ? WHERE id = ?");
    $stmt->execute([json_encode($prefs), (int) $userId]);
}

/* Claim one send slot: INSERT IGNORE wins the race for (user, kind, ref)
   and tells the caller whether it now owns that message. */
function planifyClaimSend($cnx, $userId, $kind, $refKey) {
    $stmt = $cnx->prepare(
        "INSERT IGNORE INTO email_log (user_id, kind, ref_key, sent_at)
         VALUES (?, ?, ?, NOW())"
    );
    $stmt->execute([(int) $userId, $kind, $refKey]);
    return $stmt->rowCount() > 0;
}

function planifyReleaseSend($cnx, $userId, $kind, $refKey) {
    $stmt = $cnx->prepare(
        "DELETE FROM email_log WHERE user_id = ? AND kind = ? AND ref_key = ?"
    );
    $stmt->execute([(int) $userId, $kind, $refKey]);
}

function planifySendMail($to, $subject, $body) {
    if (!$to) {
        return false;
    }
    return (bool) @mail($to, $subject, $body, PLANIFY_MAIL_HEADERS);
}

function maybeSendEmailReminders($userId) {
    try {
        $cnx = getCnx();
        $prefs = planifyEmailPrefs($cnx, $userId);
        if (empty($prefs['reminders']) && empty($prefs['deadlines'])) {
            return;
        }

        $stmt = $cnx->prepare("SELECT first_name, email FROM users WHERE id = ?");
        $stmt->execute([(int) $userId]);
        $user = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$user || !$user['email']) {
            return;
        }

        // ---- 1. meetings starting in the next 30 minutes ----
        if (!empty($prefs['reminders'])) {
            $stmt = $cnx->prepare(
                "SELECT a.appointments_id, a.appointment_datetime, a.student_id,
                        s.provider_id, s.title,
                        stu.first_name AS student_name,
                        prov.first_name AS provider_name
                   FROM appointments a
                   JOIN services s ON s.id = a.service_id
                   JOIN users stu ON stu.id = a.student_id
                   JOIN users prov ON prov.id = s.provider_id
                  WHERE (a.student_id = ? OR s.provider_id = ?)
                    AND a.status IN ('pending', 'confirmed')
                    AND a.appointment_datetime BETWEEN NOW() AND NOW() + INTERVAL 30 MINUTE"
            );
            $stmt->execute([(int) $userId, (int) $userId]);
            foreach ($stmt->fetchAll(PDO::FETCH_ASSOC) as $row) {
                $ref = 'meeting:' . (int) $row['appointments_id'];
                if (!planifyClaimSend($cnx, $userId, 'meeting', $ref)) {
                    continue; // already sent (or being sent) for this meeting
                }
                $other = ((int) $row['student_id'] === (int) $userId)
                    ? $row['provider_name'] : $row['student_name'];
                $starts = date('D j M, H:i', strtotime($row['appointment_datetime']));
                $body = "Hi {$user['first_name']},\n\n"
                      . "Your meeting \"{$row['title']}\" with {$other} starts at {$starts}.\n\n"
                      . "— Planify";
                if (!planifySendMail($user['email'], 'Meeting in 30 minutes: ' . $row['title'], $body)) {
                    planifyReleaseSend($cnx, $userId, 'meeting', $ref);
                }
            }
        }

        // ---- 2. tasks due in the next 24 hours (one digest, one send) ----
        if (!empty($prefs['deadlines'])) {
            $stmt = $cnx->prepare(
                "SELECT id, title, due_date, priority
                   FROM tasks
                  WHERE user_id = ?
                    AND status <> 'completed'
                    AND due_date BETWEEN NOW() AND NOW() + INTERVAL 24 HOUR
                  ORDER BY due_date"
            );
            $stmt->execute([(int) $userId]);
            $due = $stmt->fetchAll(PDO::FETCH_ASSOC);
            if ($due) {
                $claimed = [];
                foreach ($due as $task) {
                    $ref = 'deadline:' . (int) $task['id'];
                    if (planifyClaimSend($cnx, $userId, 'deadline', $ref)) {
                        $claimed[] = $ref;
                    }
                }
                if ($claimed) {
                    $lines = [];
                    foreach ($due as $task) {
                        $lines[] = '  - ' . $task['title'] . ' (due ' . date('D j M, H:i', strtotime($task['due_date'])) . ')';
                    }
                    $count = count($due);
                    $body = "Hi {$user['first_name']},\n\n"
                          . ($count === 1 ? "One task is due in the next 24 hours:\n" : "{$count} tasks are due in the next 24 hours:\n")
                          . implode("\n", $lines) . "\n\n— Planify";
                    $subject = $count === 1 ? 'Due soon: ' . $due[0]['title'] : "Due soon: {$count} tasks";
                    if (!planifySendMail($user['email'], $subject, $body)) {
                        foreach ($claimed as $ref) {
                            planifyReleaseSend($cnx, $userId, 'deadline', $ref);
                        }
                    }
                }
            }
        }
    } catch (PDOException $e) {
        // the reminder pass must never break the page that triggered it
        error_log($e->getMessage());
    }
}
