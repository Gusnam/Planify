<?php

require_once __DIR__ . '/../config/database.php';

/**
 * Create a task. $groupId is optional: non-null only after the caller has
 * checked the account sits on that shared list.
 */
function createTask($userId, $title, $description, $status, $priority, $dueDate, $category, $repeat, $groupId = null) {
    try {
        $cnx = getCnx();

        $sql = "INSERT INTO tasks
                (user_id, title, description, status, priority, due_date, category, `repeat`, group_id)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)";

        $stmt = $cnx->prepare($sql);

        $ok = $stmt->execute([
            $userId,
            $title,
            $description,
            $status,
            $priority,
            $dueDate,
            $category,
            $repeat,
            $groupId
        ]);

        return $ok ? (int) $cnx->lastInsertId() : false;

    } catch (PDOException $e) {
        error_log("Task creation failed: " . $e->getMessage());
        return false;
    }
}

/**
 * Is this account a member of the shared list? (Null group id never is.)
 */
function isGroupMember($userId, $groupId) {
    if ($groupId === null) {
        return false;
    }
    try {
        $cnx = getCnx();
        $stmt = $cnx->prepare(
            "SELECT COUNT(*) FROM task_group_members WHERE group_id = ? AND user_id = ?"
        );
        $stmt->execute([(int) $groupId, (int) $userId]);
        return (int) $stmt->fetchColumn() > 0;
    } catch (PDOException $e) {
        error_log("Group membership lookup failed: " . $e->getMessage());
        return false;
    }
}

/**
 * Get all tasks belonging to one user, plus every shared list's tasks
 * the account sits on (group_id/group_name filled in for those).
 */
function getUserTasks($userId) {
    try {
        $cnx = getCnx();

        $sql = "SELECT t.*, g.name AS group_name,
                       (SELECT COUNT(*) FROM task_comments c WHERE c.task_id = t.id) AS comment_count
                FROM tasks t
                LEFT JOIN task_groups g ON g.id = t.group_id
                WHERE t.user_id = ?
                   OR t.group_id IN (SELECT group_id FROM task_group_members WHERE user_id = ?)
                ORDER BY t.due_date ASC";

        $stmt = $cnx->prepare($sql);
        $stmt->execute([$userId, $userId]);

        return $stmt->fetchAll();

    } catch (PDOException $e) {
        error_log("Task retrieval failed: " . $e->getMessage());
        return false;
    }
}

/**
 * Get one task belonging to one user.
 */
function getTaskById($taskId, $userId) {
    try {
        $cnx = getCnx();

        $sql = "SELECT *
                FROM tasks
                WHERE id = ? AND user_id = ?
                LIMIT 1";

        $stmt = $cnx->prepare($sql);
        $stmt->execute([$taskId, $userId]);

        return $stmt->fetch() ?: null;

    } catch (PDOException $e) {
        error_log("Task lookup failed: " . $e->getMessage());
        return false;
    }
}

/**
 * Update a task belonging to one user.
 */
function updateTask($taskId, $userId, $title, $description, $status, $priority, $dueDate, $category, $repeat) {
    try {
        $cnx = getCnx();

        $sql = "UPDATE tasks
                SET title = ?,
                    description = ?,
                    status = ?,
                    priority = ?,
                    due_date = ?,
                    category = ?,
                    `repeat` = ?
                WHERE id = ? AND user_id = ?";

        $stmt = $cnx->prepare($sql);

        $stmt->execute([
            $title,
            $description,
            $status,
            $priority,
            $dueDate,
            $category,
            $repeat,
            $taskId,
            $userId
        ]);

        if ($stmt->rowCount() > 0) {
            return true;
        }

        $task = getTaskById($taskId, $userId);

        return $task !== null && $task !== false;

    } catch (PDOException $e) {
        error_log("Task update failed: " . $e->getMessage());
        return false;
    }
}

/**
 * Delete a task belonging to one user.
 */
function deleteTask($taskId, $userId) {
    try {
        $cnx = getCnx();

        $sql = "DELETE FROM tasks
                WHERE id = ? AND user_id = ?";

        $stmt = $cnx->prepare($sql);
        $stmt->execute([$taskId, $userId]);

        return $stmt->rowCount() > 0;

    } catch (PDOException $e) {
        error_log("Task deletion failed: " . $e->getMessage());
        return false;
    }
}

/**
 * A first-time visitor's starter board — the same six rows (and the same
 * deadlines relative to the day the account is seeded) as the guest demo
 * in planify.js, so the columns never open pre-expired. Values are the
 * lowercase forms the tasks table stores.
 */
function starterTasks(): array {
    $on = static function (int $days): string {
        return date('Y-m-d', strtotime(($days >= 0 ? '+' : '') . $days . ' days'));
    };

    return [
        ['title' => 'Finish PHP assignment', 'description' => 'Complete authentication and test CRUD operations.', 'due_date' => $on(2), 'priority' => 'high', 'status' => 'in_progress', 'category' => 'Study', 'repeat' => 0],
        ['title' => 'Prepare Unix lab report', 'description' => 'Add screenshots and write the final conclusion.', 'due_date' => $on(1), 'priority' => 'high', 'status' => 'pending', 'category' => 'Study', 'repeat' => 0],
        ['title' => 'Review JavaScript chapter', 'description' => 'DOM events, arrays and object methods.', 'due_date' => $on(3), 'priority' => 'medium', 'status' => 'completed', 'category' => 'Study', 'repeat' => 0],
        ['title' => 'Plan team presentation', 'description' => 'Split slides and assign speaking parts.', 'due_date' => $on(4), 'priority' => 'medium', 'status' => 'in_progress', 'category' => 'Project', 'repeat' => 0],
        ['title' => 'Update portfolio', 'description' => 'Add the latest academic projects.', 'due_date' => $on(8), 'priority' => 'low', 'status' => 'pending', 'category' => 'Personal', 'repeat' => 0],
        ['title' => 'Submit database exercise', 'description' => 'ER diagram and SQL queries submitted.', 'due_date' => $on(0), 'priority' => 'medium', 'status' => 'completed', 'category' => 'Study', 'repeat' => 1],
    ];
}

/**
 * Seed the starter board exactly once, guarded by users.seeded_tasks rather
 * than by "are there any rows?" so deleting the whole board stays deleted.
 * Shared by both task APIs (public/tasks.php and controllers/TaskController.php)
 * so a first-time account always opens with the same board, whichever edge
 * the page loads through.
 */
function seedStarterTasks($userId) {
    try {
        $cnx = getCnx();

        $flag = $cnx->prepare("SELECT seeded_tasks FROM users WHERE id = ? LIMIT 1");
        $flag->execute([(int) $userId]);
        $user = $flag->fetch();

        if (!$user || (bool) $user['seeded_tasks']) {
            return;
        }

        $ins = $cnx->prepare(
            "INSERT INTO tasks (user_id, title, description, status, priority, category, `repeat`, due_date, Date_created_Task)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, NOW())"
        );

        $cnx->beginTransaction();
        foreach (starterTasks() as $t) {
            $ins->execute([(int) $userId, $t['title'], $t['description'], $t['status'], $t['priority'], $t['category'], $t['repeat'], $t['due_date']]);
        }
        $mark = $cnx->prepare("UPDATE users SET seeded_tasks = 1 WHERE id = ?");
        $mark->execute([(int) $userId]);
        $cnx->commit();

    } catch (PDOException $e) {
        if (isset($cnx) && $cnx->inTransaction()) {
            $cnx->rollBack();
        }
        error_log("Starter task seeding failed: " . $e->getMessage());
    }
}


?>