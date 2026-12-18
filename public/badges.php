<?php
// public/badges.php
// Streak badges and collaboration badges, earned once and kept.
//   GET          -> the full catalogue with `earned` + earned_at per key
//   POST {key}   -> claim one
//
// Two classes of proof, both honest about where the data lives:
//   * server-checked keys (first task, a finished board, a shared list,
//     a posted review, a commented task) are re-derived from the tables
//     on every claim, so a claim cannot outrun reality;
//   * streak_* keys come from the focus record, which lives in this
//     browser's localStorage — the server validates the shape of the
//     claim (a monotonic, whole number of days) and trusts the record
//     the same way the Insights page does.
// user_badges is append-only: earning a badge once never revokes it.

require_once __DIR__ . '/../config/security.php';
planifyStartSession();
planifySendSecurityHeaders(false);

header('Content-Type: application/json; charset=utf-8');

require_once __DIR__ . '/../config/database.php';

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

/* every claim carries the session's CSRF token (header or body) */
if ($method !== 'GET') {
    $raw = file_get_contents('php://input');
    $payload = json_decode($raw, true);
    planifyRequireCsrfJson(is_array($payload) ? $payload : null);
}

// The catalogue: key => [label, description, minimum streak (streak_* only)].
function badgeCatalog(): array {
    return [
        'streak_3' => ['label' => 'Three-day flame', 'hint' => 'Focus three days in a row', 'streak' => 3],
        'streak_7' => ['label' => 'Week of focus', 'hint' => 'Focus seven days in a row', 'streak' => 7],
        'streak_30' => ['label' => 'Monthly discipline', 'hint' => 'Focus thirty days in a row', 'streak' => 30],
        'first_task' => ['label' => 'First step', 'hint' => 'Create your first task', 'streak' => null],
        'board_finished' => ['label' => 'Board cleared', 'hint' => 'Finish every task on your board', 'streak' => null],
        'list_shared' => ['label' => 'List maker', 'hint' => 'Start a shared list', 'streak' => null],
        'first_review' => ['label' => 'Fair judge', 'hint' => 'Review a completed meeting', 'streak' => null],
        'in_the_conversation' => ['label' => 'Team player', 'hint' => 'Comment on a task', 'streak' => null],
    ];
}

// Does the account actually satisfy a server-checked key right now?
function serverQualifies(int $uid, string $key): bool {
    $cnx = getCnx();
    switch ($key) {
        case 'first_task':
            $s = $cnx->prepare("SELECT COUNT(*) FROM tasks WHERE user_id = ?");
            $s->execute([$uid]);
            return (int) $s->fetchColumn() > 0;

        case 'board_finished':
            $s = $cnx->prepare(
                "SELECT COUNT(*) FROM tasks
                 WHERE user_id = ?
                   AND group_id IS NULL
                   AND status <> 'completed'"
            );
            $s->execute([$uid]);
            $s2 = $cnx->prepare("SELECT COUNT(*) FROM tasks WHERE user_id = ?");
            $s2->execute([$uid]);
            // finished = has at least one task and nothing private left open
            return (int) $s2->fetchColumn() > 0 && (int) $s->fetchColumn() === 0;

        case 'list_shared':
            $s = $cnx->prepare("SELECT COUNT(*) FROM task_groups WHERE owner_id = ?");
            $s->execute([$uid]);
            return (int) $s->fetchColumn() > 0;

        case 'first_review':
            $s = $cnx->prepare("SELECT COUNT(*) FROM ratings WHERE rater_id = ?");
            $s->execute([$uid]);
            return (int) $s->fetchColumn() > 0;

        case 'in_the_conversation':
            $s = $cnx->prepare("SELECT COUNT(*) FROM task_comments WHERE user_id = ?");
            $s->execute([$uid]);
            return (int) $s->fetchColumn() > 0;
    }
    return false;
}

/* ------------------------------------------------------------------ GET */
if ($method === 'GET') {
    try {
        $cnx = getCnx();
        $earned = [];
        $stmt = $cnx->prepare("SELECT badge_key, earned_at FROM user_badges WHERE user_id = ?");
        $stmt->execute([$userId]);
        foreach ($stmt->fetchAll() as $r) {
            $earned[$r['badge_key']] = $r['earned_at'];
        }

        $list = [];
        foreach (badgeCatalog() as $key => $meta) {
            $list[] = [
                'key' => $key,
                'label' => $meta['label'],
                'hint' => $meta['hint'],
                'earned' => isset($earned[$key]),
                'earnedAt' => $earned[$key] ?? null,
            ];
        }

        echo json_encode(['success' => true, 'badges' => $list]);
        exit;
    } catch (PDOException $e) {
        error_log($e->getMessage());
        fail(500, 'Could not load your badges.');
    }
}

/* ---------------------------------------------------------------- POST */
if ($method === 'POST') {
    $raw = file_get_contents('php://input');
    $payload = json_decode($raw, true);
    if (!is_array($payload)) {
        fail(400, 'Invalid request body.');
    }

    $key = trim((string) ($payload['key'] ?? ''));
    $catalog = badgeCatalog();
    if (!isset($catalog[$key])) {
        fail(400, 'Unknown badge.');
    }

    try {
        $cnx = getCnx();

        // Already earned: answer 200 with the original stamp, insert nothing.
        $stmt = $cnx->prepare("SELECT earned_at FROM user_badges WHERE user_id = ? AND badge_key = ? LIMIT 1");
        $stmt->execute([$userId, $key]);
        $have = $stmt->fetch();
        if ($have) {
            echo json_encode([
                'success' => true,
                'earned' => true,
                'already' => true,
                'earnedAt' => $have['earned_at'],
            ]);
            exit;
        }

        if ($catalog[$key]['streak'] !== null) {
            // A streak claim: whole days, at least the threshold, at most
            // a century — the focus record is local, so this is a shape
            // check, not an audit.
            $days = $payload['days'] ?? null;
            if (!is_numeric($days) || (int) $days != (float) $days) {
                fail(400, 'Send the streak in whole days.');
            }
            $days = (int) $days;
            if ($days < (int) $catalog[$key]['streak']) {
                fail(403, 'That streak has not been reached yet.');
            }
            if ($days > 36500) {
                fail(400, 'That streak is not believable.');
            }
        } else {
            // Server-checked keys are re-derived, never taken on trust.
            if (!serverQualifies($userId, $key)) {
                fail(403, 'Keep going — that badge is not earned yet.');
            }
        }

        $stmt = $cnx->prepare(
            "INSERT IGNORE INTO user_badges (user_id, badge_key) VALUES (?, ?)"
        );
        $stmt->execute([$userId, $key]);
        $fresh = $stmt->rowCount() > 0;

        $stmt = $cnx->prepare("SELECT earned_at FROM user_badges WHERE user_id = ? AND badge_key = ? LIMIT 1");
        $stmt->execute([$userId, $key]);
        $stamp = $stmt->fetchColumn();

        echo json_encode([
            'success' => true,
            'earned' => true,
            'already' => !$fresh,
            'earnedAt' => $stamp ?: date('Y-m-d H:i:s'),
            'label' => $catalog[$key]['label'],
        ]);
        exit;
    } catch (PDOException $e) {
        error_log($e->getMessage());
        fail(500, 'Could not save that badge.');
    }
}

methodNotAllowed('GET, POST');
