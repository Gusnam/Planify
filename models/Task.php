<?php

require_once __DIR__ . '/../config/database.php';

/**
 * Create a task.
 */
function createTask($userId, $title, $description, $status, $priority, $dueDate, $category, $repeat) {
    try {
        $cnx = getCnx();

        $sql = "INSERT INTO tasks
                (user_id, title, description, status, priority, due_date, category, `repeat`)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)";

        $stmt = $cnx->prepare($sql);

        $ok = $stmt->execute([
            $userId,
            $title,
            $description,
            $status,
            $priority,
            $dueDate,
            $category,
            $repeat
        ]);

        return $ok ? (int) $cnx->lastInsertId() : false;

    } catch (PDOException $e) {
        error_log("Task creation failed: " . $e->getMessage());
        return false;
    }
}

/**
 * Get all tasks belonging to one user.
 */
function getUserTasks($userId) {
    try {
        $cnx = getCnx();

        $sql = "SELECT *
                FROM tasks
                WHERE user_id = ?
                ORDER BY due_date ASC";

        $stmt = $cnx->prepare($sql);
        $stmt->execute([$userId]);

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


?>