<?php
// public/tasks.php
// The kanban board's storage.
//   GET    -> the signed-in user's own tasks + the shared lists' tasks
//   POST   -> create a task, or act on one ({action: update|status, ...})
//   DELETE -> remove one of the user's own tasks
//
// Shared lists (study groups) are read through task_group_members: a
// member sees the list's cards and may move them between columns, but
// only the owner's session edits the fields or deletes the card.

require_once __DIR__ . '/../config/security.php';
planifyStartSession();
planifySendSecurityHeaders(false);

header('Content-Type: application/json; charset=utf-8');

require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../models/Task.php';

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
// `group`/`groupId` mark a shared list's card: `ownerId` says who controls
// it (members may change status and comment, only the owner edits/deletes).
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
        'groupId' => isset($r['group_id']) && $r['group_id'] !== null ? (int) $r['group_id'] : null,
        'group' => $r['group_name'] ?? null,
        'ownerId' => (int) ($r['user_id'] ?? 0),
        'comments' => (int) ($r['comment_count'] ?? 0),
    ];
}

// A first-time visitor's starter board lives in models/Task.php
// (starterTasks / seedStarterTasks) so both task APIs hand out the same rows.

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
                $ins->execute([$userId, $t['title'], $t['description'], $t['status'], $t['priority'], $t['category'], $t['repeat'], $t['due_date']]);
            }
            $mark = $cnx->prepare("UPDATE users SET seeded_tasks = 1 WHERE id = ?");
            $mark->execute([$userId]);
            $cnx->commit();
        }

        // Own cards plus every shared list's cards the account sits on.
        $stmt = $cnx->prepare(
            "SELECT t.id, t.title, t.description, t.due_date, t.priority, t.status,
                    t.category, `t`.`repeat`, t.user_id, t.group_id, g.name AS group_name,
                    (SELECT COUNT(*) FROM task_comments c WHERE c.task_id = t.id) AS comment_count
             FROM tasks t
             LEFT JOIN task_groups g ON g.id = t.group_id
             WHERE t.user_id = ?
                OR t.group_id IN (SELECT group_id FROM task_group_members WHERE user_id = ?)
             ORDER BY t.due_date ASC, t.id ASC
             LIMIT 500"
        );
        $stmt->execute([$userId, $userId]);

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
            $groupId = isset($payload['groupId']) && $payload['groupId'] !== '' && $payload['groupId'] !== null
                ? (int) $payload['groupId'] : null;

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

            // A card can only land on a list the account actually sits on.
            $groupName = null;
            if ($groupId !== null) {
                $stmt = $cnx->prepare(
                    "SELECT g.name FROM task_groups g
                     JOIN task_group_members m ON m.group_id = g.id
                     WHERE g.id = ? AND m.user_id = ? LIMIT 1"
                );
                $stmt->execute([$groupId, $userId]);
                $groupName = $stmt->fetchColumn();
                if ($groupName === false) {
                    fail(403, 'You are not on that list.');
                }
            }

            $stmt = $cnx->prepare(
                "INSERT INTO tasks (user_id, title, description, status, priority, category, `repeat`, due_date, group_id, Date_created_Task)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())"
            );
            $stmt->execute([$userId, $title, $description, $status, $priority, $category, $repeat, $deadline, $groupId]);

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
                    'user_id' => $userId,
                    'group_id' => $groupId,
                    'group_name' => $groupName,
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
            // task can never be edited by someone else's session. On a shared
            // list every member may move a card between columns, but only the
            // owner's write goes through for the full edit.
            $stmt = $cnx->prepare(
                "SELECT t.*, g.name AS group_name FROM tasks t
                 LEFT JOIN task_groups g ON g.id = t.group_id
                 WHERE t.id = ? AND (
                   t.user_id = ?
                   OR (t.group_id IS NOT NULL AND EXISTS (
                       SELECT 1 FROM task_group_members m
                       WHERE m.group_id = t.group_id AND m.user_id = ?
                   ))
                 ) LIMIT 1"
            );
            $stmt->execute([$id, $userId, $userId]);
            $existing = $stmt->fetch();
            if (!$existing) {
                fail(404, 'That task does not exist.');
            }
            $isOwner = (int) $existing['user_id'] === $userId;

            if ($action === 'status') {
                $status = statusToDb($payload['status'] ?? '');
                if ($status === null) {
                    fail(400, 'Unknown task status.');
                }
                $stmt = $cnx->prepare("UPDATE tasks SET status = ? WHERE id = ? AND (user_id = ? OR group_id IN (SELECT group_id FROM task_group_members WHERE user_id = ?))");
                $stmt->execute([$status, $id, $userId, $userId]);

                echo json_encode(['success' => true, 'status' => statusToDisplay($status)]);
                exit;
            }

            if (!$isOwner) {
                fail(403, 'Only the owner can edit this task.');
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
                    'user_id' => (int) $existing['user_id'],
                    'group_id' => $existing['group_id'],
                    'group_name' => $existing['group_name'],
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
        // Only the owner's session deletes; a member of the shared list
        // gets the same 404 as a stranger, so the API leaks nothing.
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

methodNotAllowed('GET, POST, DELETE');
