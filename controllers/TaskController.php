<?php

require_once __DIR__ . '/../config/security.php';
require_once __DIR__ . '/../models/Task.php';

planifyStartSession();
planifySendSecurityHeaders(false);

header('Content-Type: application/json; charset=utf-8');

// Check authentication
if (!isset($_SESSION['user_id'])) {
    http_response_code(401);
    echo json_encode([
        'success' => false,
        'message' => 'You must log in first.'
    ]);
    exit;
}

$userId = (int) $_SESSION['user_id'];

/**
 * Validate task status and priority.
 */
function validateTaskData($title, $status, $priority, $dueDate, $category) {

    $allowedStatuses = ['pending', 'in_progress', 'completed'];
    $allowedPriorities = ['low', 'medium', 'high'];
    $allowedCategories = ['Study', 'Personal', 'Project'];

    if ($title === '' || strlen($title) > 255) {
        return 'Title is required and must not exceed 255 characters.';
    }

    if (!in_array($status, $allowedStatuses, true)) {
        return 'Invalid task status.';
    }

    if (!in_array($priority, $allowedPriorities, true)) {
        return 'Invalid task priority.';
    }

    if (!in_array($category, $allowedCategories, true)) {
        return 'Invalid task category.';
    }

    $date = DateTime::createFromFormat('!Y-m-d', $dueDate);

    if (!$date || $date->format('Y-m-d') !== $dueDate) {
        return 'Please provide a valid due date.';
    }

    return null;
}

// GET: Retrieve tasks
if ($_SERVER['REQUEST_METHOD'] === 'GET') {

    if (isset($_GET['id'])) {

        $taskId = filter_var($_GET['id'], FILTER_VALIDATE_INT);

        if (!$taskId || $taskId < 1) {
            http_response_code(400);
            echo json_encode([
                'success' => false,
                'message' => 'Invalid task ID.'
            ]);
            exit;
        }

        $task = getTaskById($taskId, $userId);

        if ($task === false) {
            http_response_code(500);
            echo json_encode([
                'success' => false,
                'message' => 'Could not retrieve task.'
            ]);
            exit;
        }

        if (!$task) {
            http_response_code(404);
            echo json_encode([
                'success' => false,
                'message' => 'Task not found.'
            ]);
            exit;
        }

        echo json_encode([
            'success' => true,
            'task' => $task
        ]);
        exit;
    }

    // a first-time account opens with the starter board, exactly like the
    // legacy endpoint does — same rows, same once-only guard
    seedStarterTasks($userId);

    $tasks = getUserTasks($userId);

    if ($tasks === false) {
        http_response_code(500);
        echo json_encode([
            'success' => false,
            'message' => 'Could not retrieve tasks.'
        ]);
        exit;
    }

    echo json_encode([
        'success' => true,
        'tasks' => $tasks
    ]);
    exit;
}

// POST: Create, update or delete
if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    planifyRequireCsrfJson();
    try {
        $actorStmt = getCnx()->prepare('SELECT id, banned FROM users WHERE id = ? LIMIT 1');
        $actorStmt->execute([$userId]);
        $actorRow = $actorStmt->fetch(PDO::FETCH_ASSOC);
        if (!$actorRow) {
            http_response_code(401);
            echo json_encode([
                'success' => false,
                'message' => 'Your account could not be verified.'
            ]);
            exit;
        }
        if (!empty($actorRow['banned'])) {
            http_response_code(403);
            echo json_encode([
                'success' => false,
                'message' => 'Your account is suspended.'
            ]);
            exit;
        }
    } catch (PDOException $e) {
        error_log('Task actor verification failed: ' . $e->getMessage());
        http_response_code(500);
        echo json_encode([
            'success' => false,
            'message' => 'Could not verify your account status.'
        ]);
        exit;
    }

    $action = $_POST['action'] ?? '';

    // CREATE TASK
    if ($action === 'create') {

        $title = trim($_POST['title'] ?? '');
        $description = trim($_POST['description'] ?? '');
        $status = $_POST['status'] ?? 'pending';
        $priority = $_POST['priority'] ?? 'medium';
        $dueDate = $_POST['due_date'] ?? '';
        $category = $_POST['category'] ?? 'Study';
        $repeat = isset($_POST['repeat']) && $_POST['repeat'] === '1' ? 1 : 0;
        // Optional shared list: only a list the account sits on may be named.
        $groupId = isset($_POST['group_id']) && $_POST['group_id'] !== ''
            ? (int) $_POST['group_id'] : null;

        $error = validateTaskData(
            $title,
            $status,
            $priority,
            $dueDate,
            $category
        );

        if ($error) {
            http_response_code(400);
            echo json_encode([
                'success' => false,
                'message' => $error
            ]);
            exit;
        }

        if ($description === '') {
            http_response_code(400);
            echo json_encode([
                'success' => false,
                'message' => 'Description is required.'
            ]);
            exit;
        }

        if ($groupId !== null && !isGroupMember($userId, $groupId)) {
            http_response_code(403);
            echo json_encode([
                'success' => false,
                'message' => 'You are not on that list.'
            ]);
            exit;
        }

        $dueDate = $dueDate . ' 00:00:00';


        $created = createTask(
            $userId,
            $title,
            $description,
            $status,
            $priority,
            $dueDate,
            $category,
            $repeat,
            $groupId
        );

        if (!$created) {
            http_response_code(500);
            echo json_encode([
                'success' => false,
                'message' => 'Task creation failed.'
            ]);
            exit;
        }

        echo json_encode([
            'success' => true,
            'message' => 'Task created successfully.',
            'id' => $created
        ]);
        exit;
    }

    // UPDATE TASK
    if ($action === 'update') {

        $taskId = filter_var(
            $_POST['id'] ?? null,
            FILTER_VALIDATE_INT
        );

        if (!$taskId || $taskId < 1) {
            http_response_code(400);
            echo json_encode([
                'success' => false,
                'message' => 'Invalid task ID.'
            ]);
            exit;
        }

        $title = trim($_POST['title'] ?? '');
        $description = trim($_POST['description'] ?? '');
        $status = $_POST['status'] ?? '';
        $priority = $_POST['priority'] ?? '';
        $dueDate = $_POST['due_date'] ?? '';
        $category = $_POST['category'] ?? 'Study';
        $repeat = isset($_POST['repeat']) && $_POST['repeat'] === '1' ? 1 : 0;

        $error = validateTaskData(
            $title,
            $status,
            $priority,
            $dueDate,
            $category
        );

        if ($error || $description === '') {
            http_response_code(400);
            echo json_encode([
                'success' => false,
                'message' => $error ?: 'Description is required.'
            ]);
            exit;
        }

        $dueDate = $dueDate . ' 00:00:00';

        $updated = updateTask(
            $taskId,
            $userId,
            $title,
            $description,
            $status,
            $priority,
            $dueDate,
            $category,
            $repeat
        );

        if (!$updated) {
            http_response_code(404);
            echo json_encode([
                'success' => false,
                'message' => 'Task not found or could not be updated.'
            ]);
            exit;
        }

        echo json_encode([
            'success' => true,
            'message' => 'Task updated successfully.'
        ]);
        exit;
    }

    // DELETE TASK
    if ($action === 'delete') {

        $taskId = filter_var(
            $_POST['id'] ?? null,
            FILTER_VALIDATE_INT
        );

        if (!$taskId || $taskId < 1) {
            http_response_code(400);
            echo json_encode([
                'success' => false,
                'message' => 'Invalid task ID.'
            ]);
            exit;
        }

        $deleted = deleteTask($taskId, $userId);

        if (!$deleted) {
            http_response_code(404);
            echo json_encode([
                'success' => false,
                'message' => 'Task not found or already deleted.'
            ]);
            exit;
        }

        echo json_encode([
            'success' => true,
            'message' => 'Task deleted successfully.'
        ]);
        exit;
    }

    http_response_code(400);
    echo json_encode([
        'success' => false,
        'message' => 'Invalid action.'
    ]);
    exit;
}

// Unsupported HTTP method
methodNotAllowed('GET, POST');

?>