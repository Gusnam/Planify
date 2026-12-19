<?php
/**
 * Planify Real-Time Direct Messaging Model
 *
 * Normalized InnoDB persistence & strict server-side authorization layer for:
 *   - Canonical 1:1 conversations (`conversations`, `conversation_participants`)
 *   - Cursor-paginated messages with replies, edits, delete-for-me, delete-for-everyone
 *   - True 3-state delivery receipts (sent -> delivered -> read)
 *   - Out-of-webroot attachments (`message_attachments`)
 *   - User blocking (`user_blocks`) & sliding-window anti-spam rate limiting (`chat_rate_limits`)
 *   - Authorized booking/service context
 */

require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../config/chat.php';
require_once __DIR__ . '/../config/chat_media.php';

/**
 * Verify that migration_2026_12_19_realtime_chat.sql has been applied.
 */
function chatSchemaReady(?PDO $cnx = null): bool {
    try {
        $cnx = $cnx ?? getCnx();
        $stmt = $cnx->query(
            "SELECT COUNT(*) FROM information_schema.TABLES
             WHERE TABLE_SCHEMA = DATABASE()
               AND TABLE_NAME IN ('conversations','conversation_participants','message_attachments','message_user_deletions','user_blocks','chat_rate_limits')"
        );
        return $stmt && (int) $stmt->fetchColumn() === 6;
    } catch (PDOException $e) {
        error_log('chatSchemaReady failed: ' . $e->getMessage());
        return false;
    }
}

function chatDirectKey(int $userA, int $userB): string {
    return min($userA, $userB) . ':' . max($userA, $userB);
}

/**
 * Check whether the collaboration message_mentions table exists in the current DB.
 */
function chatMentionsTableExists(PDO $cnx): bool {
    static $cache = [];
    $key = spl_object_id($cnx);
    if (!array_key_exists($key, $cache)) {
        try {
            $stmt = $cnx->query(
                "SELECT COUNT(*) FROM information_schema.TABLES
                 WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'message_mentions'"
            );
            $cache[$key] = ($stmt && (int) $stmt->fetchColumn() === 1);
        } catch (PDOException $e) {
            $cache[$key] = false;
        }
    }
    return $cache[$key];
}

/**
 * Count unread @username mentions addressed to the user.
 */
function chatUnreadMentionCount(PDO $cnx, int $userId): int {
    if (!chatMentionsTableExists($cnx)) {
        return 0;
    }
    $stmt = $cnx->prepare(
        "SELECT COUNT(*) FROM message_mentions mm
         JOIN messages msg ON msg.id = mm.message_id
         WHERE mm.mentioned_id = ? AND mm.read_at IS NULL
           AND msg.recipient_id = ?
           AND msg.deleted_for_everyone_at IS NULL"
    );
    $stmt->execute([$userId, $userId]);
    return (int) $stmt->fetchColumn();
}

/**
 * Persist resolved @username mentions for a sent message (from collaboration feature).
 */
function chatRecordMessageMentions(PDO $cnx, int $messageId, int $senderId, string $body): void {
    if ($body === '' || !chatMentionsTableExists($cnx)) {
        return;
    }
    if (!preg_match_all('/@([A-Za-z0-9_]{5,20})/', $body, $hits)) {
        return;
    }
    $handles = array_values(array_unique($hits[1]));
    if (empty($handles)) {
        return;
    }
    $ph = implode(',', array_fill(0, count($handles), '?'));
    $find = $cnx->prepare("SELECT id FROM users WHERE username IN ({$ph}) AND id <> ? AND banned = 0");
    $find->execute(array_merge($handles, [$senderId]));
    $ins = $cnx->prepare(
        "INSERT IGNORE INTO message_mentions (message_id, mentioned_id, sender_id) VALUES (?, ?, ?)"
    );
    foreach ($find->fetchAll(PDO::FETCH_ASSOC) as $u) {
        $ins->execute([$messageId, (int) $u['id'], $senderId]);
    }
}

/**
 * Clear unread @mentions for incoming messages in a conversation once read.
 */
function chatClearConversationMentions(PDO $cnx, int $conversationId, int $userId, ?int $upToMessageId = null): void {
    if (!chatMentionsTableExists($cnx)) {
        return;
    }
    $params = [$userId, $conversationId, $userId];
    $boundSql = '';
    if ($upToMessageId !== null && $upToMessageId > 0) {
        $boundSql = 'AND msg.id <= ?';
        $params[] = $upToMessageId;
    }
    $stmt = $cnx->prepare(
        "UPDATE message_mentions mm
         JOIN messages msg ON msg.id = mm.message_id
         SET mm.read_at = NOW()
         WHERE mm.mentioned_id = ? AND mm.read_at IS NULL
           AND msg.conversation_id = ? AND msg.recipient_id = ? {$boundSql}"
    );
    $stmt->execute($params);
}

/**
 * Compute message delivery status string from timestamps.
 */
function chatDeliveryStatus(?string $deliveredAt, ?string $readAt): string {
    if ($readAt !== null && $readAt !== '') {
        return 'read';
    }
    if ($deliveredAt !== null && $deliveredAt !== '') {
        return 'delivered';
    }
    return 'sent';
}

/**
 * Check mutual blocking state between two users.
 */
function chatGetBlockState(PDO $cnx, int $userId, int $otherId): array {
    $stmt = $cnx->prepare(
        "SELECT blocker_id, blocked_id
         FROM user_blocks
         WHERE (blocker_id = ? AND blocked_id = ?)
            OR (blocker_id = ? AND blocked_id = ?)"
    );
    $stmt->execute([$userId, $otherId, $otherId, $userId]);
    $byMe = false;
    $byThem = false;
    foreach ($stmt->fetchAll(PDO::FETCH_ASSOC) as $row) {
        if ((int) $row['blocker_id'] === $userId) {
            $byMe = true;
        } else {
            $byThem = true;
        }
    }
    return [
        'blocked' => ($byMe || $byThem),
        'byMe' => $byMe,
        'byThem' => $byThem,
    ];
}

/**
 * Sliding 60-second anti-spam rate limiter per user/action.
 */
function chatCheckAndRecordRateLimit(PDO $cnx, int $userId, string $action = 'send', ?int $maxPerMin = null): array {
    $limit = $maxPerMin ?? chatRateLimitPerMinute();
    // Opportunistic cleanup of expired buckets (> 5 minutes old)
    if (random_int(1, 20) === 1) {
        $cnx->exec("DELETE FROM chat_rate_limits WHERE created_at < (NOW() - INTERVAL 5 MINUTE)");
    }

    $cntStmt = $cnx->prepare(
        "SELECT COUNT(*) FROM chat_rate_limits
         WHERE user_id = ? AND action = ? AND created_at >= (NOW() - INTERVAL 60 SECOND)"
    );
    $cntStmt->execute([$userId, $action]);
    $count = (int) $cntStmt->fetchColumn();
    if ($count >= $limit) {
        return [
            'ok' => false,
            'retryAfter' => 15,
            'message' => 'You are sending messages too quickly. Please wait a moment.',
        ];
    }

    $ins = $cnx->prepare("INSERT INTO chat_rate_limits (user_id, action, created_at) VALUES (?, ?, NOW())");
    $ins->execute([$userId, $action]);

    return ['ok' => true];
}

/**
 * Fetch participant rows for a conversation and confirm caller membership.
 */
function chatAssertParticipant(PDO $cnx, int $conversationId, int $userId): ?array {
    $stmt = $cnx->prepare(
        "SELECT cp.conversation_id, cp.user_id, cp.last_delivered_message_id, cp.last_read_message_id,
                cp.archived_at, cp.muted_at, cp.hidden_at, cp.cleared_before_message_id,
                c.conversation_type, c.direct_key, c.booking_id, c.service_id
         FROM conversation_participants cp
         JOIN conversations c ON c.id = cp.conversation_id
         WHERE cp.conversation_id = ? AND cp.user_id = ?
         LIMIT 1"
    );
    $stmt->execute([$conversationId, $userId]);
    $row = $stmt->fetch(PDO::FETCH_ASSOC);
    return $row ?: null;
}

/**
 * Return all user IDs participating in a conversation.
 */
function chatGetParticipantIds(PDO $cnx, int $conversationId): array {
    $stmt = $cnx->prepare("SELECT user_id FROM conversation_participants WHERE conversation_id = ?");
    $stmt->execute([$conversationId]);
    return array_map('intval', $stmt->fetchAll(PDO::FETCH_COLUMN));
}

/**
 * Validate optional booking/service context ensuring strict participant authorization.
 */
function chatResolveAuthorizedBookingContext(PDO $cnx, int $bookingId, int $userA, int $userB): ?array {
    if ($bookingId <= 0) {
        return null;
    }
    $stmt = $cnx->prepare(
        "SELECT a.appointments_id AS id, a.service_id, a.student_id, a.appointment_datetime, a.status,
                s.provider_id, s.title, s.price
         FROM appointments a
         JOIN services s ON s.id = a.service_id
         WHERE a.appointments_id = ?
         LIMIT 1"
    );
    $stmt->execute([$bookingId]);
    $row = $stmt->fetch(PDO::FETCH_ASSOC);
    if (!$row) {
        return null;
    }
    $p1 = (int) $row['student_id'];
    $p2 = (int) $row['provider_id'];
    $matches = ($p1 === $userA && $p2 === $userB) || ($p1 === $userB && $p2 === $userA);
    if (!$matches) {
        return null;
    }
    return [
        'id' => (int) $row['id'],
        'serviceId' => (int) $row['service_id'],
        'title' => (string) $row['title'],
        'price' => (float) $row['price'],
        'when' => (string) $row['appointment_datetime'],
        'status' => (string) $row['status'],
    ];
}

/**
 * Find or atomically create a canonical 1:1 direct conversation between two users.
 * Guarantees no duplicate 1:1 conversations even under concurrent requests.
 */
function chatGetOrCreateDirectConversation(
    PDO $cnx,
    int $userId,
    int $otherId,
    ?int $bookingId = null,
    ?int $serviceId = null
): array {
    if ($otherId <= 0 || $otherId === $userId) {
        return ['ok' => false, 'code' => 400, 'message' => 'Pick another user to start a conversation.'];
    }

    $uStmt = $cnx->prepare(
        "SELECT id, username, first_name, last_name, avatar, verified, role, banned, last_seen
         FROM users WHERE id = ? LIMIT 1"
    );
    $uStmt->execute([$otherId]);
    $target = $uStmt->fetch(PDO::FETCH_ASSOC);
    if (!$target) {
        return ['ok' => false, 'code' => 404, 'message' => 'That user does not exist.'];
    }
    if (!empty($target['banned'])) {
        return ['ok' => false, 'code' => 403, 'message' => 'That account is suspended and cannot receive messages.'];
    }

    // Authorize optional booking context strictly between these two users
    $validBookingId = null;
    $validServiceId = null;
    if ($bookingId !== null && $bookingId > 0) {
        $bCtx = chatResolveAuthorizedBookingContext($cnx, $bookingId, $userId, $otherId);
        if ($bCtx !== null) {
            $validBookingId = $bCtx['id'];
            $validServiceId = $bCtx['serviceId'];
        }
    } elseif ($serviceId !== null && $serviceId > 0) {
        $sStmt = $cnx->prepare("SELECT id, provider_id FROM services WHERE id = ? AND status = 'published' LIMIT 1");
        $sStmt->execute([$serviceId]);
        $sRow = $sStmt->fetch(PDO::FETCH_ASSOC);
        if ($sRow && ((int) $sRow['provider_id'] === $otherId || (int) $sRow['provider_id'] === $userId)) {
            $validServiceId = (int) $sRow['id'];
        }
    }

    $directKey = chatDirectKey($userId, $otherId);
    $startedTx = !$cnx->inTransaction();
    try {
        if ($startedTx) {
            $cnx->beginTransaction();
        }

        $ins = $cnx->prepare(
            "INSERT INTO conversations (conversation_type, direct_key, booking_id, service_id, created_at, updated_at)
             VALUES ('direct', ?, ?, ?, NOW(), NOW())
             ON DUPLICATE KEY UPDATE
               id = LAST_INSERT_ID(id),
               booking_id = COALESCE(VALUES(booking_id), booking_id),
               service_id = COALESCE(VALUES(service_id), service_id)"
        );
        $ins->execute([$directKey, $validBookingId, $validServiceId]);
        $convId = (int) $cnx->lastInsertId();

        $cpIns = $cnx->prepare(
            "INSERT IGNORE INTO conversation_participants (conversation_id, user_id, joined_at)
             VALUES (?, ?, NOW()), (?, ?, NOW())"
        );
        $cpIns->execute([$convId, $userId, $convId, $otherId]);

        // Un-hide for the initiator if they previously hid this conversation
        $unhide = $cnx->prepare(
            "UPDATE conversation_participants SET hidden_at = NULL WHERE conversation_id = ? AND user_id = ?"
        );
        $unhide->execute([$convId, $userId]);

        if ($startedTx) {
            $cnx->commit();
        }

        return [
            'ok' => true,
            'code' => 200,
            'conversationId' => $convId,
            'partner' => [
                'id' => (int) $target['id'],
                'username' => (string) $target['username'],
                'name' => trim((string) $target['first_name'] . ' ' . (string) $target['last_name']),
                'avatar' => $target['avatar'],
                'verified' => (bool) $target['verified'],
                'role' => (string) $target['role'],
                'lastSeen' => $target['last_seen'],
                'banned' => (bool) $target['banned'],
            ],
        ];
    } catch (PDOException $e) {
        if ($startedTx && $cnx->inTransaction()) {
            $cnx->rollBack();
        }
        error_log('chatGetOrCreateDirectConversation failed: ' . $e->getMessage());
        return ['ok' => false, 'code' => 500, 'message' => 'Could not start conversation.'];
    }
}

/**
 * Hydrate attachments for a batch of message IDs in one indexed query.
 */
function chatLoadAttachmentsForMessages(PDO $cnx, array $messageIds): array {
    if (empty($messageIds)) {
        return [];
    }
    $ids = array_values(array_unique(array_map('intval', $messageIds)));
    $placeholders = implode(',', array_fill(0, count($ids), '?'));
    $stmt = $cnx->prepare(
        "SELECT id, message_id, original_filename, mime_type, file_size, width, height
         FROM message_attachments
         WHERE message_id IN ({$placeholders})
         ORDER BY id ASC"
    );
    $stmt->execute($ids);
    $byMsg = [];
    foreach ($stmt->fetchAll(PDO::FETCH_ASSOC) as $r) {
        $mid = (int) $r['message_id'];
        $isImage = str_starts_with((string) $r['mime_type'], 'image/');
        $byMsg[$mid][] = [
            'id' => (int) $r['id'],
            'filename' => (string) $r['original_filename'],
            'mimeType' => (string) $r['mime_type'],
            'size' => (int) $r['file_size'],
            'width' => $r['width'] !== null ? (int) $r['width'] : null,
            'height' => $r['height'] !== null ? (int) $r['height'] : null,
            'kind' => $isImage ? 'image' : 'file',
            'url' => 'chat-attachment.php?id=' . (int) $r['id'],
            'downloadUrl' => 'chat-attachment.php?id=' . (int) $r['id'] . '&download=1',
        ];
    }
    return $byMsg;
}

/**
 * Hydrate reply preview snippets for a batch of reply_to_message_id values.
 */
function chatLoadReplySnippets(PDO $cnx, int $viewerId, array $replyIds): array {
    $ids = array_values(array_unique(array_filter(array_map('intval', $replyIds), static fn (int $v): bool => $v > 0)));
    if (empty($ids)) {
        return [];
    }
    $placeholders = implode(',', array_fill(0, count($ids), '?'));
    $stmt = $cnx->prepare(
        "SELECT m.id, m.sender_id, m.message_type, m.body, m.deleted_for_everyone_at,
                u.first_name, u.last_name, u.username,
                mud.user_id AS deleted_for_viewer,
                (SELECT ma.original_filename FROM message_attachments ma WHERE ma.message_id = m.id ORDER BY ma.id ASC LIMIT 1) AS att_name
         FROM messages m
         JOIN users u ON u.id = m.sender_id
         LEFT JOIN message_user_deletions mud ON mud.message_id = m.id AND mud.user_id = ?
         WHERE m.id IN ({$placeholders})"
    );
    $stmt->execute(array_merge([$viewerId], $ids));
    $map = [];
    foreach ($stmt->fetchAll(PDO::FETCH_ASSOC) as $r) {
        $deleted = ($r['deleted_for_everyone_at'] !== null || $r['deleted_for_viewer'] !== null);
        $preview = $deleted
            ? 'Message removed'
            : (trim((string) $r['body']) !== ''
                ? mb_substr(trim((string) $r['body']), 0, 120)
                : ($r['message_type'] === 'image' ? 'Photo' : ('Attachment: ' . ($r['att_name'] ?: 'File'))));
        $map[(int) $r['id']] = [
            'id' => (int) $r['id'],
            'senderId' => (int) $r['sender_id'],
            'senderName' => trim((string) $r['first_name'] . ' ' . (string) $r['last_name']) ?: (string) $r['username'],
            'mine' => ((int) $r['sender_id'] === $viewerId),
            'type' => (string) $r['message_type'],
            'preview' => $preview,
            'deleted' => $deleted,
        ];
    }
    return $map;
}

/**
 * Format a persisted message row consistently for REST responses and WebSocket broadcasts.
 */
function chatFormatMessageRow(array $r, int $viewerId, array $attachmentsByMsg, array $repliesById): array {
    $id = (int) $r['id'];
    $senderId = (int) $r['sender_id'];
    $mine = ($senderId === $viewerId);
    $deletedEveryone = ($r['deleted_for_everyone_at'] !== null);
    $replyId = $r['reply_to_message_id'] !== null ? (int) $r['reply_to_message_id'] : null;

    $createdTs = strtotime((string) $r['Date_created_Message']) ?: time();
    $canEdit = $mine
        && !$deletedEveryone
        && ((string) ($r['message_type'] ?? 'text')) === 'text'
        && (time() - $createdTs) <= CHAT_EDIT_WINDOW_SECONDS;

    return [
        'id' => $id,
        'conversationId' => (int) $r['conversation_id'],
        'senderId' => $senderId,
        'recipientId' => (int) $r['recipient_id'],
        'mine' => $mine,
        'type' => $deletedEveryone ? 'deleted' : (string) ($r['message_type'] ?? 'text'),
        'body' => $deletedEveryone ? '' : (string) $r['body'],
        'at' => (string) $r['Date_created_Message'],
        'deliveredAt' => $r['delivered_at'],
        'readAt' => $r['read_at'],
        'status' => chatDeliveryStatus($r['delivered_at'], $r['read_at']),
        'editedAt' => $r['edited_at'],
        'deletedForEveryone' => $deletedEveryone,
        'clientMsgId' => $r['client_msg_id'],
        'replyTo' => ($replyId !== null && isset($repliesById[$replyId])) ? $repliesById[$replyId] : null,
        'attachments' => $deletedEveryone ? [] : ($attachmentsByMsg[$id] ?? []),
        'canEdit' => $canEdit,
    ];
}

/**
 * Compute total unread message count across all active (non-hidden) conversations for a user.
 */
function chatTotalUnreadCount(PDO $cnx, int $userId): int {
    $stmt = $cnx->prepare(
        "SELECT COUNT(*)
         FROM messages m
         JOIN conversation_participants cp
           ON cp.conversation_id = m.conversation_id AND cp.user_id = ?
         LEFT JOIN message_user_deletions mud
           ON mud.message_id = m.id AND mud.user_id = ?
         WHERE m.recipient_id = ?
           AND m.read_at IS NULL
           AND m.deleted_for_everyone_at IS NULL
           AND m.id > cp.cleared_before_message_id
           AND cp.hidden_at IS NULL
           AND mud.message_id IS NULL"
    );
    $stmt->execute([$userId, $userId, $userId]);
    return (int) $stmt->fetchColumn();
}

/**
 * List conversations for the authenticated user (active or archived, optional search).
 */
function chatListConversations(PDO $cnx, int $userId, string $filter = 'active', string $search = ''): array {
    $filter = in_array($filter, ['active', 'archived', 'all'], true) ? $filter : 'active';
    $archiveClause = match ($filter) {
        'archived' => 'AND my_cp.archived_at IS NOT NULL',
        'all'      => '',
        default    => 'AND my_cp.archived_at IS NULL',
    };

    $params = [$userId, $userId];
    $searchClause = '';
    $search = trim($search);
    if ($search !== '') {
        $like = '%' . $search . '%';
        $searchClause = "AND (CONCAT(u.first_name, ' ', u.last_name) LIKE ? OR u.username LIKE ?)";
        $params[] = $like;
        $params[] = $like;
    }

    $sql = "SELECT c.id AS conversation_id, c.conversation_type, c.booking_id, c.service_id,
                   c.created_at, c.updated_at, c.last_message_at,
                   my_cp.archived_at, my_cp.muted_at, my_cp.hidden_at, my_cp.cleared_before_message_id,
                   my_cp.last_read_message_id,
                   u.id AS partner_id, u.username, u.first_name, u.last_name, u.avatar,
                   u.verified, u.role, u.last_seen, u.banned,
                   s.title AS service_title,
                   (SELECT COUNT(*)
                      FROM messages um
                      LEFT JOIN message_user_deletions umud ON umud.message_id = um.id AND umud.user_id = my_cp.user_id
                     WHERE um.conversation_id = c.id
                       AND um.recipient_id = my_cp.user_id
                       AND um.read_at IS NULL
                       AND um.deleted_for_everyone_at IS NULL
                       AND um.id > my_cp.cleared_before_message_id
                       AND umud.message_id IS NULL) AS unread_count,
                   (SELECT lm.id
                      FROM messages lm
                      LEFT JOIN message_user_deletions lmud ON lmud.message_id = lm.id AND lmud.user_id = my_cp.user_id
                     WHERE lm.conversation_id = c.id
                       AND lm.id > my_cp.cleared_before_message_id
                       AND lmud.message_id IS NULL
                     ORDER BY lm.id DESC
                     LIMIT 1) AS visible_last_msg_id
            FROM conversation_participants my_cp
            JOIN conversations c ON c.id = my_cp.conversation_id
            JOIN conversation_participants other_cp
              ON other_cp.conversation_id = c.id AND other_cp.user_id <> ?
            JOIN users u ON u.id = other_cp.user_id
            LEFT JOIN services s ON s.id = c.service_id
            WHERE my_cp.user_id = ?
              AND my_cp.hidden_at IS NULL
              {$archiveClause}
              {$searchClause}
            ORDER BY COALESCE(c.last_message_at, c.updated_at, c.created_at) DESC, c.id DESC
            LIMIT 100";

    $stmt = $cnx->prepare($sql);
    $stmt->execute($params);
    $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);

    // Batch-load visible last messages
    $lastIds = array_values(array_unique(array_filter(
        array_map(static fn ($r) => (int) ($r['visible_last_msg_id'] ?? 0), $rows),
        static fn (int $v): bool => $v > 0
    )));
    $lastMsgMap = [];
    if (!empty($lastIds)) {
        $ph = implode(',', array_fill(0, count($lastIds), '?'));
        $mStmt = $cnx->prepare(
            "SELECT m.id, m.sender_id, m.message_type, m.body, m.delivered_at, m.read_at,
                    m.deleted_for_everyone_at, m.Date_created_Message,
                    (SELECT ma.original_filename FROM message_attachments ma WHERE ma.message_id = m.id ORDER BY ma.id ASC LIMIT 1) AS att_name
             FROM messages m
             WHERE m.id IN ({$ph})"
        );
        $mStmt->execute($lastIds);
        foreach ($mStmt->fetchAll(PDO::FETCH_ASSOC) as $mr) {
            $lastMsgMap[(int) $mr['id']] = $mr;
        }
    }

    // Batch-load blocks involving current user
    $blkStmt = $cnx->prepare("SELECT blocker_id, blocked_id FROM user_blocks WHERE blocker_id = ? OR blocked_id = ?");
    $blkStmt->execute([$userId, $userId]);
    $blockedByMe = [];
    $blockedByThem = [];
    foreach ($blkStmt->fetchAll(PDO::FETCH_ASSOC) as $b) {
        if ((int) $b['blocker_id'] === $userId) {
            $blockedByMe[(int) $b['blocked_id']] = true;
        } else {
            $blockedByThem[(int) $b['blocker_id']] = true;
        }
    }

    $conversations = [];
    foreach ($rows as $r) {
        $partnerId = (int) $r['partner_id'];
        $lmId = (int) ($r['visible_last_msg_id'] ?? 0);
        $lm = $lmId > 0 ? ($lastMsgMap[$lmId] ?? null) : null;

        $lastPreview = '';
        $lastAt = $r['last_message_at'] ?: $r['updated_at'];
        $lastFromMe = false;
        $lastStatus = null;
        $lastType = 'text';

        if ($lm !== null) {
            $lastFromMe = ((int) $lm['sender_id'] === $userId);
            $lastAt = (string) $lm['Date_created_Message'];
            $lastType = $lm['deleted_for_everyone_at'] !== null ? 'deleted' : (string) $lm['message_type'];
            $lastStatus = $lastFromMe ? chatDeliveryStatus($lm['delivered_at'], $lm['read_at']) : null;
            if ($lm['deleted_for_everyone_at'] !== null) {
                $lastPreview = 'This message was deleted';
            } elseif (trim((string) $lm['body']) !== '') {
                $lastPreview = mb_substr(trim((string) $lm['body']), 0, 120);
            } elseif ($lm['message_type'] === 'image') {
                $lastPreview = 'Photo';
            } else {
                $lastPreview = 'Attachment: ' . ($lm['att_name'] ?: 'File');
            }
        }

        $bookingCtx = null;
        if (!empty($r['booking_id'])) {
            $bookingCtx = chatResolveAuthorizedBookingContext($cnx, (int) $r['booking_id'], $userId, $partnerId);
        }

        $conversations[] = [
            'conversationId' => (int) $r['conversation_id'],
            'userId' => $partnerId,
            'username' => (string) $r['username'],
            'name' => trim((string) $r['first_name'] . ' ' . (string) $r['last_name']) ?: (string) $r['username'],
            'avatar' => $r['avatar'],
            'verified' => (bool) $r['verified'],
            'role' => (string) $r['role'],
            'lastSeen' => $r['last_seen'],
            'banned' => (bool) $r['banned'],
            'lastMessage' => $lastPreview,
            'lastMessageType' => $lastType,
            'lastAt' => $lastAt,
            'lastFromMe' => $lastFromMe,
            'lastStatus' => $lastStatus,
            'unread' => (int) $r['unread_count'],
            'archived' => ($r['archived_at'] !== null),
            'muted' => ($r['muted_at'] !== null),
            'blockedByMe' => isset($blockedByMe[$partnerId]),
            'blockedByThem' => isset($blockedByThem[$partnerId]),
            'serviceTitle' => $r['service_title'],
            'booking' => $bookingCtx,
        ];
    }

    return $conversations;
}

/**
 * Load paginated messages for an authorized conversation using strict cursor pagination.
 */
function chatGetMessages(
    PDO $cnx,
    int $userId,
    int $conversationId,
    ?int $beforeId = null,
    ?int $afterId = null,
    int $limit = 40
): array {
    $participant = chatAssertParticipant($cnx, $conversationId, $userId);
    if ($participant === null) {
        return ['ok' => false, 'code' => 403, 'message' => 'You do not have access to this conversation.'];
    }

    $limit = max(1, min($limit, 100));
    $clearedBefore = (int) $participant['cleared_before_message_id'];

    // Fetch partner details
    $pStmt = $cnx->prepare(
        "SELECT u.id, u.username, u.first_name, u.last_name, u.avatar, u.verified, u.role, u.last_seen, u.banned
         FROM conversation_participants cp
         JOIN users u ON u.id = cp.user_id
         WHERE cp.conversation_id = ? AND cp.user_id <> ?
         LIMIT 1"
    );
    $pStmt->execute([$conversationId, $userId]);
    $partner = $pStmt->fetch(PDO::FETCH_ASSOC);
    if (!$partner) {
        return ['ok' => false, 'code' => 404, 'message' => 'Conversation partner not found.'];
    }
    $partnerId = (int) $partner['id'];
    $blockState = chatGetBlockState($cnx, $userId, $partnerId);
    $bookingCtx = !empty($participant['booking_id'])
        ? chatResolveAuthorizedBookingContext($cnx, (int) $participant['booking_id'], $userId, $partnerId)
        : null;
    $serviceTitle = null;
    if (!empty($participant['service_id'])) {
        $sStmt = $cnx->prepare("SELECT title FROM services WHERE id = ? LIMIT 1");
        $sStmt->execute([(int) $participant['service_id']]);
        $sVal = $sStmt->fetchColumn();
        if ($sVal !== false) {
            $serviceTitle = (string) $sVal;
        }
    }

    $params = [$userId, $conversationId, $clearedBefore];
    $cursorSql = '';
    $orderDir = 'DESC';
    $fetchLimit = $limit + 1;

    if ($afterId !== null && $afterId > 0) {
        $cursorSql = 'AND m.id > ?';
        $params[] = $afterId;
        $orderDir = 'ASC';
        $fetchLimit = $limit;
    } elseif ($beforeId !== null && $beforeId > 0) {
        $cursorSql = 'AND m.id < ?';
        $params[] = $beforeId;
    }

    $sql = "SELECT m.id, m.conversation_id, m.sender_id, m.recipient_id, m.message_type,
                   m.body, m.reply_to_message_id, m.client_msg_id, m.delivered_at,
                   m.read_at, m.edited_at, m.deleted_for_everyone_at, m.Date_created_Message
            FROM messages m
            LEFT JOIN message_user_deletions mud
              ON mud.message_id = m.id AND mud.user_id = ?
            WHERE m.conversation_id = ?
              AND m.id > ?
              AND mud.message_id IS NULL
              {$cursorSql}
            ORDER BY m.id {$orderDir}
            LIMIT {$fetchLimit}";

    $stmt = $cnx->prepare($sql);
    $stmt->execute($params);
    $rawRows = $stmt->fetchAll(PDO::FETCH_ASSOC);

    $hasMore = false;
    if ($orderDir === 'DESC') {
        if (count($rawRows) > $limit) {
            $hasMore = true;
            array_pop($rawRows);
        }
        $rawRows = array_reverse($rawRows);
    }

    $msgIds = array_map(static fn ($r) => (int) $r['id'], $rawRows);
    $replyIds = array_map(static fn ($r) => (int) ($r['reply_to_message_id'] ?? 0), $rawRows);
    $attachments = chatLoadAttachmentsForMessages($cnx, $msgIds);
    $replies = chatLoadReplySnippets($cnx, $userId, $replyIds);

    $messages = array_map(
        static fn ($r) => chatFormatMessageRow($r, $userId, $attachments, $replies),
        $rawRows
    );

    return [
        'ok' => true,
        'code' => 200,
        'conversation' => [
            'conversationId' => $conversationId,
            'userId' => $partnerId,
            'username' => (string) $partner['username'],
            'name' => trim((string) $partner['first_name'] . ' ' . (string) $partner['last_name']) ?: (string) $partner['username'],
            'avatar' => $partner['avatar'],
            'verified' => (bool) $partner['verified'],
            'role' => (string) $partner['role'],
            'lastSeen' => $partner['last_seen'],
            'banned' => (bool) $partner['banned'],
            'archived' => ($participant['archived_at'] !== null),
            'muted' => ($participant['muted_at'] !== null),
            'blockedByMe' => $blockState['byMe'],
            'blockedByThem' => $blockState['byThem'],
            'serviceTitle' => $serviceTitle,
            'booking' => $bookingCtx,
        ],
        'messages' => $messages,
        'hasMore' => $hasMore,
        'oldestId' => !empty($messages) ? $messages[0]['id'] : null,
        'newestId' => !empty($messages) ? $messages[count($messages) - 1]['id'] : null,
    ];
}

/**
 * Persist a new text or attachment message atomically with idempotency, rate limiting,
 * block/ban checks, reply verification, and real-time WebSocket dispatch.
 */
function chatSendMessage(
    PDO $cnx,
    int $userId,
    array $input,
    ?array $uploadedFile = null,
    ?string $localTestFile = null
): array {
    $conversationId = isset($input['conversationId']) ? (int) $input['conversationId'] : 0;
    $toUserId = isset($input['to']) ? (int) $input['to'] : 0;
    $body = trim((string) ($input['body'] ?? ''));
    $replyToId = isset($input['replyToId']) && (int) $input['replyToId'] > 0 ? (int) $input['replyToId'] : null;
    $bookingId = isset($input['bookingId']) && (int) $input['bookingId'] > 0 ? (int) $input['bookingId'] : null;
    $serviceId = isset($input['serviceId']) && (int) $input['serviceId'] > 0 ? (int) $input['serviceId'] : null;

    $rawClientId = isset($input['clientMsgId']) ? trim((string) $input['clientMsgId']) : '';
    $clientMsgId = ($rawClientId !== '' && preg_match('/^[A-Za-z0-9_-]{8,64}$/', $rawClientId) === 1)
        ? $rawClientId
        : null;

    $hasFile = ($uploadedFile !== null && !empty($uploadedFile['tmp_name'])) || ($localTestFile !== null && PHP_SAPI === 'cli');
    if ($body === '' && !$hasFile) {
        return ['ok' => false, 'code' => 400, 'message' => 'Write a message or attach a file.'];
    }
    if ($body !== '' && mb_strlen($body) > CHAT_MAX_MESSAGE_CHARS) {
        return ['ok' => false, 'code' => 400, 'message' => 'Message must be ' . CHAT_MAX_MESSAGE_CHARS . ' characters or fewer.'];
    }

    // Resolve conversation & verify authorization
    if ($conversationId > 0) {
        $part = chatAssertParticipant($cnx, $conversationId, $userId);
        if ($part === null) {
            return ['ok' => false, 'code' => 403, 'message' => 'You do not have access to this conversation.'];
        }
        $pIds = chatGetParticipantIds($cnx, $conversationId);
        $others = array_values(array_filter($pIds, static fn (int $id): bool => $id !== $userId));
        if (empty($others)) {
            return ['ok' => false, 'code' => 400, 'message' => 'Invalid conversation participants.'];
        }
        $toUserId = $others[0];
    } else {
        $convRes = chatGetOrCreateDirectConversation($cnx, $userId, $toUserId, $bookingId, $serviceId);
        if (!$convRes['ok']) {
            return $convRes;
        }
        $conversationId = $convRes['conversationId'];
    }

    // Verify recipient exists and is not banned
    $tStmt = $cnx->prepare("SELECT id, banned FROM users WHERE id = ? LIMIT 1");
    $tStmt->execute([$toUserId]);
    $target = $tStmt->fetch(PDO::FETCH_ASSOC);
    if (!$target) {
        return ['ok' => false, 'code' => 404, 'message' => 'Recipient does not exist.'];
    }
    if (!empty($target['banned'])) {
        return ['ok' => false, 'code' => 403, 'message' => 'That account is suspended.'];
    }

    // Enforce user blocks strictly on server
    $block = chatGetBlockState($cnx, $userId, $toUserId);
    if ($block['blocked']) {
        $msg = $block['byMe']
            ? 'You blocked this user. Unblock them to send messages.'
            : 'You cannot send messages to this user.';
        return ['ok' => false, 'code' => 403, 'message' => $msg];
    }

    // Idempotency check BEFORE rate limit or file storage
    if ($clientMsgId !== null) {
        $dupStmt = $cnx->prepare(
            "SELECT id, conversation_id, sender_id, recipient_id, message_type, body,
                    reply_to_message_id, client_msg_id, delivered_at, read_at, edited_at,
                    deleted_for_everyone_at, Date_created_Message
             FROM messages
             WHERE sender_id = ? AND client_msg_id = ?
             LIMIT 1"
        );
        $dupStmt->execute([$userId, $clientMsgId]);
        $existing = $dupStmt->fetch(PDO::FETCH_ASSOC);
        if ($existing) {
            $eid = (int) $existing['id'];
            $atts = chatLoadAttachmentsForMessages($cnx, [$eid]);
            $reps = chatLoadReplySnippets($cnx, $userId, [(int) ($existing['reply_to_message_id'] ?? 0)]);
            return [
                'ok' => true,
                'code' => 200,
                'deduped' => true,
                'conversationId' => (int) $existing['conversation_id'],
                'message' => chatFormatMessageRow($existing, $userId, $atts, $reps),
            ];
        }
    }

    // Sliding-window anti-spam rate limit
    $rl = chatCheckAndRecordRateLimit($cnx, $userId, 'send');
    if (!$rl['ok']) {
        return ['ok' => false, 'code' => 429, 'retryAfter' => $rl['retryAfter'], 'message' => $rl['message']];
    }

    // Validate reply_to_message_id belongs to THIS exact conversation (blocks cross-conversation probing!)
    if ($replyToId !== null) {
        $rStmt = $cnx->prepare(
            "SELECT id FROM messages WHERE id = ? AND conversation_id = ? LIMIT 1"
        );
        $rStmt->execute([$replyToId, $conversationId]);
        if (!$rStmt->fetch(PDO::FETCH_ASSOC)) {
            return ['ok' => false, 'code' => 400, 'message' => 'Cannot reply to that message.'];
        }
    }

    // Validate & store attachment if supplied
    $storedMedia = null;
    $messageType = 'text';
    if ($hasFile) {
        $storedMedia = chatMediaValidateAndStore($uploadedFile ?? [], $localTestFile);
        if (!$storedMedia['ok']) {
            return ['ok' => false, 'code' => $storedMedia['code'], 'message' => $storedMedia['message']];
        }
        $messageType = $storedMedia['kind']; // 'image' | 'file'
    }

    try {
        $cnx->beginTransaction();

        $ins = $cnx->prepare(
            "INSERT INTO messages
                (conversation_id, sender_id, recipient_id, message_type, body, reply_to_message_id, client_msg_id, delivered_at, read_at, Date_created_Message)
             VALUES (?, ?, ?, ?, ?, ?, ?, NULL, NULL, NOW())"
        );
        $ins->execute([$conversationId, $userId, $toUserId, $messageType, $body, $replyToId, $clientMsgId]);
        $msgId = (int) $cnx->lastInsertId();

        if ($storedMedia !== null) {
            $attIns = $cnx->prepare(
                "INSERT INTO message_attachments
                    (message_id, storage_path, original_filename, mime_type, file_size, width, height, created_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, NOW())"
            );
            $attIns->execute([
                $msgId,
                $storedMedia['storage_path'],
                $storedMedia['original_filename'],
                $storedMedia['mime_type'],
                $storedMedia['file_size'],
                $storedMedia['width'],
                $storedMedia['height'],
            ]);
        }

        $updConv = $cnx->prepare(
            "UPDATE conversations
             SET last_message_id = ?, last_message_at = NOW(), updated_at = NOW()
             WHERE id = ?"
        );
        $updConv->execute([$msgId, $conversationId]);

        // Un-hide for both participants so the recipient sees the new message immediately
        $unhide = $cnx->prepare(
            "UPDATE conversation_participants
             SET hidden_at = NULL
             WHERE conversation_id = ?"
        );
        $unhide->execute([$conversationId]);

        // Record resolved @username mentions if the collaboration table exists
        chatRecordMessageMentions($cnx, $msgId, $userId, $body);

        // Update sender's last_seen opportunistically
        $cnx->prepare("UPDATE users SET last_seen = NOW() WHERE id = ?")->execute([$userId]);

        $cnx->commit();
    } catch (PDOException $e) {
        if ($cnx->inTransaction()) {
            $cnx->rollBack();
        }
        if ($storedMedia !== null) {
            chatMediaSafeDelete($storedMedia['storage_path']);
        }
        // Handle race on duplicate client_msg_id cleanly
        if ((int) ($e->errorInfo[1] ?? 0) === 1062 && $clientMsgId !== null) {
            $dupStmt = $cnx->prepare(
                "SELECT id, conversation_id, sender_id, recipient_id, message_type, body,
                        reply_to_message_id, client_msg_id, delivered_at, read_at, edited_at,
                        deleted_for_everyone_at, Date_created_Message
                 FROM messages WHERE sender_id = ? AND client_msg_id = ? LIMIT 1"
            );
            $dupStmt->execute([$userId, $clientMsgId]);
            $existing = $dupStmt->fetch(PDO::FETCH_ASSOC);
            if ($existing) {
                $eid = (int) $existing['id'];
                $atts = chatLoadAttachmentsForMessages($cnx, [$eid]);
                $reps = chatLoadReplySnippets($cnx, $userId, [(int) ($existing['reply_to_message_id'] ?? 0)]);
                return [
                    'ok' => true,
                    'code' => 200,
                    'deduped' => true,
                    'conversationId' => (int) $existing['conversation_id'],
                    'message' => chatFormatMessageRow($existing, $userId, $atts, $reps),
                ];
            }
        }
        error_log('chatSendMessage failed: ' . $e->getMessage());
        return ['ok' => false, 'code' => 500, 'message' => 'Could not send your message.'];
    }

    // Re-read authoritative persisted row to build exact payloads for sender & recipient
    $rowStmt = $cnx->prepare(
        "SELECT id, conversation_id, sender_id, recipient_id, message_type, body,
                reply_to_message_id, client_msg_id, delivered_at, read_at, edited_at,
                deleted_for_everyone_at, Date_created_Message
         FROM messages WHERE id = ? LIMIT 1"
    );
    $rowStmt->execute([$msgId]);
    $row = $rowStmt->fetch(PDO::FETCH_ASSOC);

    $atts = chatLoadAttachmentsForMessages($cnx, [$msgId]);
    $repsSender = chatLoadReplySnippets($cnx, $userId, [$replyToId ?? 0]);
    $repsRecipient = chatLoadReplySnippets($cnx, $toUserId, [$replyToId ?? 0]);

    $senderMsg = chatFormatMessageRow($row, $userId, $atts, $repsSender);
    $recipientMsg = chatFormatMessageRow($row, $toUserId, $atts, $repsRecipient);

    // Fetch sender public info for instant notification/conversation preview on recipient devices
    $sInfoStmt = $cnx->prepare("SELECT id, username, first_name, last_name, avatar, verified, role FROM users WHERE id = ? LIMIT 1");
    $sInfoStmt->execute([$userId]);
    $sInfo = $sInfoStmt->fetch(PDO::FETCH_ASSOC);
    $senderPublic = $sInfo ? [
        'id' => (int) $sInfo['id'],
        'username' => (string) $sInfo['username'],
        'name' => trim((string) $sInfo['first_name'] . ' ' . (string) $sInfo['last_name']) ?: (string) $sInfo['username'],
        'avatar' => $sInfo['avatar'],
        'verified' => (bool) $sInfo['verified'],
        'role' => (string) $sInfo['role'],
    ] : null;

    // Check whether recipient muted this conversation (drives notification suppression)
    $mStmt = $cnx->prepare("SELECT muted_at FROM conversation_participants WHERE conversation_id = ? AND user_id = ? LIMIT 1");
    $mStmt->execute([$conversationId, $toUserId]);
    $mutedAt = $mStmt->fetchColumn();
    $recipientMuted = ($mutedAt !== null && $mutedAt !== false);
    $recipientTotalUnread = chatTotalUnreadCount($cnx, $toUserId);
    $recipientMentions = chatUnreadMentionCount($cnx, $toUserId);

    // Real-time fan-out to recipient's devices AND sender's other devices
    chatDispatchEvent('message:new', [$toUserId], [
        'conversationId' => $conversationId,
        'message' => $recipientMsg,
        'sender' => $senderPublic,
        'muted' => $recipientMuted,
        'totalUnread' => $recipientTotalUnread,
        'mentions' => $recipientMentions,
    ]);
    chatDispatchEvent('message:new', [$userId], [
        'conversationId' => $conversationId,
        'message' => $senderMsg,
        'sender' => $senderPublic,
        'muted' => true,
    ]);

    return [
        'ok' => true,
        'code' => 200,
        'deduped' => false,
        'conversationId' => $conversationId,
        'id' => $msgId,
        'at' => $senderMsg['at'],
        'message' => $senderMsg,
    ];
}

/**
 * Mark incoming messages as DELIVERED strictly when acknowledged by an authenticated recipient device.
 * Never downgrades already-read messages.
 */
function chatAckDelivered(PDO $cnx, int $userId, array $messageIds = [], ?int $conversationId = null): array {
    $ids = array_values(array_unique(array_filter(array_map('intval', $messageIds), static fn (int $v): bool => $v > 0)));

    if (!empty($ids)) {
        $ids = array_slice($ids, 0, 100);
        $ph = implode(',', array_fill(0, count($ids), '?'));
        $sel = $cnx->prepare(
            "SELECT m.id, m.conversation_id, m.sender_id
             FROM messages m
             JOIN conversation_participants cp ON cp.conversation_id = m.conversation_id AND cp.user_id = ?
             WHERE m.id IN ({$ph})
               AND m.recipient_id = ?
               AND m.delivered_at IS NULL"
        );
        $sel->execute(array_merge([$userId], $ids, [$userId]));
    } elseif ($conversationId !== null && $conversationId > 0) {
        if (chatAssertParticipant($cnx, $conversationId, $userId) === null) {
            return ['ok' => false, 'code' => 403, 'message' => 'Unauthorized conversation.'];
        }
        $sel = $cnx->prepare(
            "SELECT id, conversation_id, sender_id
             FROM messages
             WHERE conversation_id = ? AND recipient_id = ? AND delivered_at IS NULL
             ORDER BY id ASC LIMIT 200"
        );
        $sel->execute([$conversationId, $userId]);
    } else {
        // Reconnect bulk delivery acknowledgement for all undelivered messages addressed to this user
        $sel = $cnx->prepare(
            "SELECT m.id, m.conversation_id, m.sender_id
             FROM messages m
             JOIN conversation_participants cp ON cp.conversation_id = m.conversation_id AND cp.user_id = ?
             WHERE m.recipient_id = ? AND m.delivered_at IS NULL AND cp.hidden_at IS NULL
             ORDER BY m.id ASC LIMIT 200"
        );
        $sel->execute([$userId, $userId]);
    }

    $targets = $sel->fetchAll(PDO::FETCH_ASSOC);
    if (empty($targets)) {
        return ['ok' => true, 'code' => 200, 'deliveredCount' => 0, 'messageIds' => []];
    }

    $updateIds = array_map(static fn ($r) => (int) $r['id'], $targets);
    $ph = implode(',', array_fill(0, count($updateIds), '?'));
    $now = date('Y-m-d H:i:s');

    $upd = $cnx->prepare(
        "UPDATE messages SET delivered_at = ? WHERE id IN ({$ph}) AND recipient_id = ? AND delivered_at IS NULL"
    );
    $upd->execute(array_merge([$now], $updateIds, [$userId]));

    // Group notifications by sender + conversation
    $grouped = [];
    foreach ($targets as $t) {
        $cid = (int) $t['conversation_id'];
        $sid = (int) $t['sender_id'];
        $mid = (int) $t['id'];
        $key = $cid . ':' . $sid;
        if (!isset($grouped[$key])) {
            $grouped[$key] = ['conversationId' => $cid, 'senderId' => $sid, 'ids' => [], 'maxId' => 0];
        }
        $grouped[$key]['ids'][] = $mid;
        $grouped[$key]['maxId'] = max($grouped[$key]['maxId'], $mid);
    }

    $cpUpd = $cnx->prepare(
        "UPDATE conversation_participants
         SET last_delivered_message_id = GREATEST(last_delivered_message_id, ?)
         WHERE conversation_id = ? AND user_id = ?"
    );
    foreach ($grouped as $g) {
        $cpUpd->execute([$g['maxId'], $g['conversationId'], $userId]);
        chatDispatchEvent('receipt:delivered', [$g['senderId']], [
            'conversationId' => $g['conversationId'],
            'messageIds' => $g['ids'],
            'deliveredAt' => $now,
            'byUserId' => $userId,
        ]);
    }

    return [
        'ok' => true,
        'code' => 200,
        'deliveredCount' => count($updateIds),
        'messageIds' => $updateIds,
        'deliveredAt' => $now,
    ];
}

/**
 * Mark incoming messages in an authorized conversation as READ (also sets delivered_at if null),
 * updates sender ticks in real time, and syncs unread badges across all of the reader's devices.
 */
function chatMarkConversationRead(PDO $cnx, int $userId, int $conversationId, ?int $upToMessageId = null): array {
    $part = chatAssertParticipant($cnx, $conversationId, $userId);
    if ($part === null) {
        return ['ok' => false, 'code' => 403, 'message' => 'You do not have access to this conversation.'];
    }

    $params = [$conversationId, $userId];
    $boundSql = '';
    if ($upToMessageId !== null && $upToMessageId > 0) {
        $boundSql = 'AND id <= ?';
        $params[] = $upToMessageId;
    }

    $sel = $cnx->prepare(
        "SELECT id, sender_id FROM messages
         WHERE conversation_id = ? AND recipient_id = ? AND read_at IS NULL {$boundSql}
         ORDER BY id ASC LIMIT 500"
    );
    $sel->execute($params);
    $rows = $sel->fetchAll(PDO::FETCH_ASSOC);

    $now = date('Y-m-d H:i:s');
    $readIds = [];
    $senderIds = [];
    $maxId = 0;

    if (!empty($rows)) {
        foreach ($rows as $r) {
            $mid = (int) $r['id'];
            $readIds[] = $mid;
            $senderIds[(int) $r['sender_id']] = true;
            $maxId = max($maxId, $mid);
        }
        $ph = implode(',', array_fill(0, count($readIds), '?'));
        $upd = $cnx->prepare(
            "UPDATE messages
             SET delivered_at = COALESCE(delivered_at, ?), read_at = ?
             WHERE id IN ({$ph}) AND recipient_id = ? AND read_at IS NULL"
        );
        $upd->execute(array_merge([$now, $now], $readIds, [$userId]));

        $cpUpd = $cnx->prepare(
            "UPDATE conversation_participants
             SET last_delivered_message_id = GREATEST(last_delivered_message_id, ?),
                 last_read_message_id = GREATEST(last_read_message_id, ?)
             WHERE conversation_id = ? AND user_id = ?"
        );
        $cpUpd->execute([$maxId, $maxId, $conversationId, $userId]);
    }

    // Clear unread @mentions for this conversation even if messages were already read
    chatClearConversationMentions($cnx, $conversationId, $userId, $upToMessageId);

    $totalUnread = chatTotalUnreadCount($cnx, $userId);
    $mentionCount = chatUnreadMentionCount($cnx, $userId);

    if (!empty($readIds)) {
        foreach (array_keys($senderIds) as $sid) {
            chatDispatchEvent('receipt:read', [(int) $sid], [
                'conversationId' => $conversationId,
                'messageIds' => $readIds,
                'readAt' => $now,
                'byUserId' => $userId,
            ]);
        }
        chatDispatchEvent('unread:sync', [$userId], [
            'conversationId' => $conversationId,
            'unread' => 0,
            'totalUnread' => $totalUnread,
        ]);
    }

    return [
        'ok' => true,
        'code' => 200,
        'conversationId' => $conversationId,
        'readCount' => count($readIds),
        'messageIds' => $readIds,
        'readAt' => $now,
        'totalUnread' => $totalUnread,
        'mentions' => $mentionCount,
    ];
}

/**
 * Edit own text message within the allowed edit window (15 minutes).
 */
function chatEditMessage(PDO $cnx, int $userId, int $messageId, string $newBody): array {
    $newBody = trim($newBody);
    if ($newBody === '' || mb_strlen($newBody) > CHAT_MAX_MESSAGE_CHARS) {
        return ['ok' => false, 'code' => 400, 'message' => 'Message must be 1–' . CHAT_MAX_MESSAGE_CHARS . ' characters.'];
    }

    $stmt = $cnx->prepare(
        "SELECT id, conversation_id, sender_id, recipient_id, message_type, body,
                deleted_for_everyone_at, Date_created_Message
         FROM messages WHERE id = ? LIMIT 1"
    );
    $stmt->execute([$messageId]);
    $row = $stmt->fetch(PDO::FETCH_ASSOC);
    if (!$row) {
        return ['ok' => false, 'code' => 404, 'message' => 'Message not found.'];
    }
    if ((int) $row['sender_id'] !== $userId) {
        return ['ok' => false, 'code' => 403, 'message' => 'You can only edit your own messages.'];
    }
    if ($row['deleted_for_everyone_at'] !== null) {
        return ['ok' => false, 'code' => 400, 'message' => 'Deleted messages cannot be edited.'];
    }
    if ((string) $row['message_type'] !== 'text') {
        return ['ok' => false, 'code' => 400, 'message' => 'Only text messages can be edited.'];
    }
    $createdTs = strtotime((string) $row['Date_created_Message']) ?: 0;
    if ((time() - $createdTs) > CHAT_EDIT_WINDOW_SECONDS) {
        return ['ok' => false, 'code' => 403, 'message' => 'Messages can only be edited within 15 minutes of sending.'];
    }

    $now = date('Y-m-d H:i:s');
    $upd = $cnx->prepare("UPDATE messages SET body = ?, edited_at = ? WHERE id = ? AND sender_id = ?");
    $upd->execute([$newBody, $now, $messageId, $userId]);

    $convId = (int) $row['conversation_id'];
    $targets = chatGetParticipantIds($cnx, $convId);
    chatDispatchEvent('message:edited', $targets, [
        'conversationId' => $convId,
        'messageId' => $messageId,
        'body' => $newBody,
        'editedAt' => $now,
    ]);

    return [
        'ok' => true,
        'code' => 200,
        'messageId' => $messageId,
        'conversationId' => $convId,
        'body' => $newBody,
        'editedAt' => $now,
    ];
}

/**
 * Delete a message either for the current user only (`me`) or for everyone (`everyone`, sender only).
 */
function chatDeleteMessage(PDO $cnx, int $userId, int $messageId, string $scope = 'me'): array {
    $scope = $scope === 'everyone' ? 'everyone' : 'me';

    $stmt = $cnx->prepare(
        "SELECT id, conversation_id, sender_id, recipient_id, deleted_for_everyone_at
         FROM messages WHERE id = ? LIMIT 1"
    );
    $stmt->execute([$messageId]);
    $row = $stmt->fetch(PDO::FETCH_ASSOC);
    if (!$row) {
        return ['ok' => false, 'code' => 404, 'message' => 'Message not found.'];
    }

    $convId = (int) $row['conversation_id'];
    if (chatAssertParticipant($cnx, $convId, $userId) === null) {
        return ['ok' => false, 'code' => 403, 'message' => 'You do not have access to this message.'];
    }

    if ($scope === 'me') {
        $ins = $cnx->prepare(
            "INSERT IGNORE INTO message_user_deletions (message_id, user_id, deleted_at)
             VALUES (?, ?, NOW())"
        );
        $ins->execute([$messageId, $userId]);

        chatDispatchEvent('message:deleted_me', [$userId], [
            'conversationId' => $convId,
            'messageId' => $messageId,
            'totalUnread' => chatTotalUnreadCount($cnx, $userId),
        ]);

        return ['ok' => true, 'code' => 200, 'scope' => 'me', 'messageId' => $messageId, 'conversationId' => $convId];
    }

    // Delete for everyone — strictly sender only!
    if ((int) $row['sender_id'] !== $userId) {
        return ['ok' => false, 'code' => 403, 'message' => 'You can only delete your own messages for everyone.'];
    }

    $attStmt = $cnx->prepare("SELECT storage_path FROM message_attachments WHERE message_id = ?");
    $attStmt->execute([$messageId]);
    $storagePaths = $attStmt->fetchAll(PDO::FETCH_COLUMN);

    $now = date('Y-m-d H:i:s');
    $cnx->beginTransaction();
    try {
        $upd = $cnx->prepare(
            "UPDATE messages
             SET body = '', deleted_for_everyone_at = ?, deleted_by_user_id = ?
             WHERE id = ? AND sender_id = ?"
        );
        $upd->execute([$now, $userId, $messageId, $userId]);
        $cnx->prepare("DELETE FROM message_attachments WHERE message_id = ?")->execute([$messageId]);
        $cnx->commit();
    } catch (PDOException $e) {
        $cnx->rollBack();
        error_log('chatDeleteMessage everyone failed: ' . $e->getMessage());
        return ['ok' => false, 'code' => 500, 'message' => 'Could not delete message.'];
    }

    foreach ($storagePaths as $sp) {
        chatMediaSafeDelete((string) $sp);
    }

    $targets = chatGetParticipantIds($cnx, $convId);
    chatDispatchEvent('message:deleted_everyone', $targets, [
        'conversationId' => $convId,
        'messageId' => $messageId,
        'deletedAt' => $now,
    ]);

    return ['ok' => true, 'code' => 200, 'scope' => 'everyone', 'messageId' => $messageId, 'conversationId' => $convId];
}

/**
 * Update per-user conversation preferences (archive, mute, hide/clear for self).
 */
function chatUpdateConversationPrefs(PDO $cnx, int $userId, int $conversationId, array $prefs): array {
    if (chatAssertParticipant($cnx, $conversationId, $userId) === null) {
        return ['ok' => false, 'code' => 403, 'message' => 'You do not have access to this conversation.'];
    }

    $sets = [];
    $params = [];

    if (array_key_exists('archived', $prefs)) {
        $sets[] = $prefs['archived'] ? 'archived_at = NOW()' : 'archived_at = NULL';
    }
    if (array_key_exists('muted', $prefs)) {
        $sets[] = $prefs['muted'] ? 'muted_at = NOW()' : 'muted_at = NULL';
    }
    if (!empty($prefs['hide']) || !empty($prefs['clear'])) {
        $maxStmt = $cnx->prepare("SELECT COALESCE(MAX(id), 0) FROM messages WHERE conversation_id = ?");
        $maxStmt->execute([$conversationId]);
        $maxId = (int) $maxStmt->fetchColumn();
        $sets[] = 'cleared_before_message_id = GREATEST(cleared_before_message_id, ?)';
        $params[] = $maxId;
        if (!empty($prefs['hide'])) {
            $sets[] = 'hidden_at = NOW()';
        }
    }

    if (empty($sets)) {
        return ['ok' => false, 'code' => 400, 'message' => 'No conversation preference changes provided.'];
    }

    $params[] = $conversationId;
    $params[] = $userId;
    $sql = "UPDATE conversation_participants SET " . implode(', ', $sets) . " WHERE conversation_id = ? AND user_id = ?";
    $cnx->prepare($sql)->execute($params);

    $totalUnread = chatTotalUnreadCount($cnx, $userId);
    chatDispatchEvent('conversation:updated', [$userId], [
        'conversationId' => $conversationId,
        'totalUnread' => $totalUnread,
    ]);

    return ['ok' => true, 'code' => 200, 'conversationId' => $conversationId, 'totalUnread' => $totalUnread];
}

/**
 * Block or unblock another user from messaging.
 */
function chatSetUserBlock(PDO $cnx, int $userId, int $targetUserId, bool $block): array {
    if ($targetUserId <= 0 || $targetUserId === $userId) {
        return ['ok' => false, 'code' => 400, 'message' => 'Invalid user.'];
    }
    $chk = $cnx->prepare("SELECT id FROM users WHERE id = ? LIMIT 1");
    $chk->execute([$targetUserId]);
    if (!$chk->fetch(PDO::FETCH_ASSOC)) {
        return ['ok' => false, 'code' => 404, 'message' => 'User not found.'];
    }

    if ($block) {
        $cnx->prepare("INSERT IGNORE INTO user_blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, NOW())")
            ->execute([$userId, $targetUserId]);
    } else {
        $cnx->prepare("DELETE FROM user_blocks WHERE blocker_id = ? AND blocked_id = ?")
            ->execute([$userId, $targetUserId]);
    }

    chatDispatchEvent('block:updated', [$userId, $targetUserId], [
        'blockerId' => $userId,
        'blockedId' => $targetUserId,
        'blocked' => $block,
    ]);

    return ['ok' => true, 'code' => 200, 'blocked' => $block];
}

/**
 * Search active Planify users to start a new direct conversation (safe public fields only).
 */
function chatSearchUsers(PDO $cnx, int $userId, string $query): array {
    $q = trim($query);
    $params = [$userId, $userId, $userId];
    $where = '';
    if ($q !== '') {
        $like = '%' . $q . '%';
        $where = "AND (u.username LIKE ? OR u.first_name LIKE ? OR u.last_name LIKE ? OR CONCAT(u.first_name, ' ', u.last_name) LIKE ?)";
        $params[] = $like;
        $params[] = $like;
        $params[] = $like;
        $params[] = $like;
    }

    $stmt = $cnx->prepare(
        "SELECT u.id, u.username, u.first_name, u.last_name, u.avatar, u.verified, u.role, u.last_seen
         FROM users u
         LEFT JOIN user_blocks ub1 ON ub1.blocker_id = ? AND ub1.blocked_id = u.id
         LEFT JOIN user_blocks ub2 ON ub2.blocker_id = u.id AND ub2.blocked_id = ?
         WHERE u.id <> ?
           AND u.banned = 0
           AND ub1.blocked_id IS NULL
           AND ub2.blocker_id IS NULL
           {$where}
         ORDER BY u.verified DESC, u.last_seen DESC, u.first_name ASC
         LIMIT 20"
    );
    $stmt->execute($params);
    return array_map(static function (array $u): array {
        return [
            'id' => (int) $u['id'],
            'username' => (string) $u['username'],
            'name' => trim((string) $u['first_name'] . ' ' . (string) $u['last_name']) ?: (string) $u['username'],
            'avatar' => $u['avatar'],
            'verified' => (bool) $u['verified'],
            'role' => (string) $u['role'],
            'lastSeen' => $u['last_seen'],
        ];
    }, $stmt->fetchAll(PDO::FETCH_ASSOC));
}
