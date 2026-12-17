<?php
// public/tasks.php
// The kanban board's storage.
//   GET    -> the signed-in user's own tasks
//   POST   -> create a task, or act on one ({action: update|status, ...})
//   DELETE -> remove one of the user's own tasks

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

const TASK_STATUSES = ['To do', 'In progress', 'Completed'];
const TASK_PRIORITIES = ['High', 'Medium', 'Low'];
const TASK_CATEGORIES = ['Study', 'Personal', 'Project'];

// The board and the tests speak the display values ("To do") while
// TaskController stores the lowercase ones ("pending") — the column holds
// the lowercase form and this file converts at both edges, so a task
// written by either API reads back the same way everywhere.
const STATUS_TO_DB = ['To do' => 'pending', 'In progress' => 'in_progress', 'Completed' => 'completed'];
const STATUS_TO_DISPLAY = ['pending' => 'To do', 'in_progress' => 'In progress', 'completed' => 'Completed'];
const PRIORITY_TO_DB = ['High' => 'high', 'Medium' => 'medium', 'Low' => 'low'];
const PRIORITY_TO_DISPLAY = ['high' => 'High', 'medium' => 'Medium', 'low' => 'Low'];

function statusToDb($status) {
    if (isset(STATUS_TO_DB[$status])) return STATUS_TO_DB[$status];
    $status = (string) $status;
    return in_array($status, ['pending', 'in_progress', 'completed'], true) ? $status : null;
}

function statusToDisplay($status) {
    return STATUS_TO_DISPLAY[$status] ?? $status;
}

function priorityToDb($priority) {
    if (isset(PRIORITY_TO_DB[$priority])) return PRIORITY_TO_DB[$priority];
    $priority = strtolower((string) $priority);
    return in_array($priority, ['high', 'medium', 'low'], true) ? $priority : 'medium';
}

function priorityToDisplay($priority) {
    return PRIORITY_TO_DISPLAY[$priority] ?? $priority;
}

// The board reads `deadline`; the column is called `due_date`.
function taskRow(array $r): array {
    return [
        'id' => (int) $r['id'],
        'title' => $r['title'],
        'description' => $r['description'],
        'deadline' => substr((string) $r['due_date'], 0, 10),
        'priority' => priorityToDisplay($r['priority']),
        'status' => statusToDisplay($r['status']),
        'category' => $r['category'],
        'repeat' => (bool) $r['repeat'],
    ];
}

// A first-time visitor's starter board. Deadlines are relative to the day the
// account is seeded so the columns never open pre-expired.
function starterTasks(): array {
    $on = static function (int $days): string {
        return date('Y-m-d', strtotime(($days >= 0 ? '+' : '') . $days . ' days'));
    };

    return [
        ['Finish PHP assignment', 'Complete authentication and test CRUD operations.', $on(3), 'High', 'In progress', 'Study', 0],
        ['Prepare Unix lab report', 'Add screenshots and write the final conclusion.', $on(1), 'High', 'To do', 'Study', 0],
        ['Review JavaScript chapter', 'DOM events, arrays and object methods.', $on(2), 'Medium', 'To do', 'Study', 0],
        ['Plan team presentation', 'Split slides and assign speaking parts.', $on(6), 'Medium', 'In progress', 'Project', 0],
        ['Update portfolio', 'Add the latest academic projects.', $on(9), 'Low', 'To do', 'Personal', 0],
        ['Submit database exercise', 'ER diagram and SQL queries submitted.', $on(-2), 'Medium', 'Completed', 'Study', 1],
    ];
}

/* ------------------------------------------------------------------ GET */
if ($method === 'GET') {
    try {
        $cnx = getCnx();

        // Seed exactly once, guarded by users.seeded_tasks rather than by
        // "are there any rows?" so deleting the whole board stays deleted.
        $flag = $cnx->prepare("SELECT seeded_tasks FROM users WHERE id = ? LIMIT 1");
        $flag->execute([$userId]);
        $user = $flag->fetch();

        if ($user && !(bool) $user['seeded_tasks']) {
            $ins = $cnx->prepare(
                "INSERT INTO tasks (user_id, title, description, status, priority, category, `repeat`, due_date, Date_created_Task)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, NOW())"
            );
            $cnx->beginTransaction();
            foreach (starterTasks() as $t) {
                $ins->execute([$userId, $t[0], $t[1], statusToDb($t[4]), priorityToDb($t[3]), $t[5], $t[6], $t[2]]);
            }
            $mark = $cnx->prepare("UPDATE users SET seeded_tasks = 1 WHERE id = ?");
            $mark->execute([$userId]);
            $cnx->commit();
        }

        $stmt = $cnx->prepare(
            "SELECT id, title, description, due_date, priority, status, category, `repeat`
             FROM tasks
             WHERE user_id = ?
             ORDER BY due_date ASC, id ASC
             LIMIT 500"
        );
        $stmt->execute([$userId]);

        echo json_encode([
            'success' => true,
            'tasks' => array_map('taskRow', $stmt->fetchAll()),
        ]);
        exit;
    } catch (PDOException $e) {
        if (isset($cnx) && $cnx->inTransaction()) {
            $cnx->rollBack();
        }
        error_log($e->getMessage());
        fail(500, 'Could not load your tasks.');
    }
}

/* ---------------------------------------------------------------- POST */
if ($method === 'POST') {
    $raw = file_get_contents('php://input');
    $payload = json_decode($raw, true);
    planifyRequireCsrfJson(is_array($payload) ? $payload : null);
    if (!is_array($payload)) {
        fail(400, 'Invalid request body.');
    }

    $action = trim((string) ($payload['action'] ?? 'create'));

    try {
        $cnx = getCnx();
        planifyAssertActiveAccountJson($cnx, $userId);

        /* ---- create ---- */
        if ($action === 'create') {
            $title = trim((string) ($payload['title'] ?? ''));
            $description = trim((string) ($payload['description'] ?? ''));
            $deadline = trim((string) ($payload['deadline'] ?? ''));
            $priority = (string) ($payload['priority'] ?? 'Medium');
            $status = (string) ($payload['status'] ?? 'To do');
            $category = (string) ($payload['category'] ?? 'Study');
            $repeat = !empty($payload['repeat']) ? 1 : 0;

            if ($title === '' || mb_strlen($title) > 255) {
                fail(400, 'Give your task a title (1-255 characters).');
            }
            if ($description === '' || mb_strlen($description) > 5000) {
                fail(400, 'Describe your task (1-5000 characters).');
            }
            if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $deadline)) {
                fail(400, 'Pick a due date.');
            }
            // the column holds the lowercase form (what TaskController
            // writes); unknown values fall back exactly as before
            $priority = priorityToDb($priority);
            $status = statusToDb($status) ?? 'pending';
            if (!in_array($category, TASK_CATEGORIES, true)) {
                $category = 'Study';
            }

            $stmt = $cnx->prepare(
                "INSERT INTO tasks (user_id, title, description, status, priority, category, `repeat`, due_date, Date_created_Task)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, NOW())"
            );
            $stmt->execute([$userId, $title, $description, $status, $priority, $category, $repeat, $deadline]);

            $id = (int) $cnx->lastInsertId();

            echo json_encode([
                'success' => true,
                'message' => 'Task created successfully',
                'task' => taskRow([
                    'id' => $id,
                    'title' => $title,
                    'description' => $description,
                    'due_date' => $deadline,
                    'priority' => $priority,
                    'status' => $status,
                    'category' => $category,
                    'repeat' => $repeat,
                ]),
            ]);
            exit;
        }

        /* ---- update / status ---- */
        if (in_array($action, ['update', 'status'], true)) {
            $id = (int) ($payload['id'] ?? 0);
            if ($id <= 0) {
                fail(400, 'Missing task id.');
            }

            // Ownership is checked in the same statement the write uses, so a
            // task can never be edited by someone else's session.
            $stmt = $cnx->prepare("SELECT * FROM tasks WHERE id = ? AND user_id = ? LIMIT 1");
            $stmt->execute([$id, $userId]);
            $existing = $stmt->fetch();
            if (!$existing) {
                fail(404, 'That task does not exist.');
            }

            if ($action === 'status') {
                $status = statusToDb($payload['status'] ?? '');
                if ($status === null) {
                    fail(400, 'Unknown task status.');
                }
                $stmt = $cnx->prepare("UPDATE tasks SET status = ? WHERE id = ? AND user_id = ?");
                $stmt->execute([$status, $id, $userId]);

                echo json_encode(['success' => true, 'status' => statusToDisplay($status)]);
                exit;
            }

            $title = array_key_exists('title', $payload) ? trim((string) $payload['title']) : $existing['title'];
            $description = array_key_exists('description', $payload) ? trim((string) $payload['description']) : $existing['description'];
            $deadline = array_key_exists('deadline', $payload) ? trim((string) $payload['deadline']) : substr((string) $existing['due_date'], 0, 10);
            // both edges speak the display values; the column keeps the
            // lowercase form, and an unknown value falls back as before
            $priority = priorityToDb(array_key_exists('priority', $payload) ? $payload['priority'] : $existing['priority']);
            $status = statusToDb(array_key_exists('status', $payload) ? $payload['status'] : $existing['status']) ?? 'pending';
            $category = array_key_exists('category', $payload) ? (string) $payload['category'] : $existing['category'];
            $repeat = array_key_exists('repeat', $payload) ? (!empty($payload['repeat']) ? 1 : 0) : (int) $existing['repeat'];

            if ($title === '' || mb_strlen($title) > 255) {
                fail(400, 'Give your task a title (1-255 characters).');
            }
            if ($description === '' || mb_strlen($description) > 5000) {
                fail(400, 'Describe your task (1-5000 characters).');
            }
            if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $deadline)) {
                fail(400, 'Pick a due date.');
            }
            if (!in_array($category, TASK_CATEGORIES, true)) {
                $category = 'Study';
            }

            $stmt = $cnx->prepare(
                "UPDATE tasks
                 SET title = ?, description = ?, due_date = ?, priority = ?, status = ?, category = ?, `repeat` = ?
                 WHERE id = ? AND user_id = ?"
            );
            $stmt->execute([$title, $description, $deadline, $priority, $status, $category, $repeat, $id, $userId]);

            echo json_encode([
                'success' => true,
                'message' => 'Task saved',
                'task' => taskRow([
                    'id' => $id,
                    'title' => $title,
                    'description' => $description,
                    'due_date' => $deadline,
                    'priority' => $priority,
                    'status' => $status,
                    'category' => $category,
                    'repeat' => $repeat,
                ]),
            ]);
            exit;
        }

        fail(400, 'Unknown action.');
    } catch (PDOException $e) {
        error_log($e->getMessage());
        fail(500, 'That task could not be saved.');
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
        fail(400, 'Missing task id.');
    }

    try {
        $cnx = getCnx();
        planifyAssertActiveAccountJson($cnx, $userId);
        $stmt = $cnx->prepare("DELETE FROM tasks WHERE id = ? AND user_id = ? LIMIT 1");
        $stmt->execute([$id, $userId]);

        if ($stmt->rowCount() === 0) {
            fail(404, 'That task does not exist.');
        }

        echo json_encode(['success' => true, 'message' => 'Task deleted']);
        exit;
    } catch (PDOException $e) {
        error_log($e->getMessage());
        fail(500, 'Could not delete that task.');
    }
}

http_response_code(405);
header('Allow: GET, POST, DELETE');
echo json_encode(['success' => false, 'message' => 'Method not allowed.']);
