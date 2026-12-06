<?php
// models/LoginAttempt.php
// Login hardening for Planify:
//   * the sign-in form is rate-limited per identity (5 failed tries / 15 min)
//     and per address (50 failed tries / 15 min, so password spraying across
//     many accounts from one machine is capped too)
//   * every failure is a row in `login_attempts`; a correct password clears
//     that identity's rows so a user who mistyped is never stuck
//   * a locked identity or address is refused BEFORE the account is looked
//     up or the hash is touched, and the refusal is not recorded — otherwise
//     anyone could keep a victim locked out forever by hammering their name
//   * an unknown account still pays for a hash comparison (LOGIN_DECOY_HASH),
//     so reply timing cannot be used to probe which names exist

require_once __DIR__ . '/../config/database.php';

/* Throttle policy. Both windows are sliding: a row stops counting the moment
   it is older than LOGIN_WINDOW_SECONDS. */
const LOGIN_WINDOW_SECONDS = 900;      // 15 minutes
const LOGIN_MAX_PER_IDENTITY = 5;      // wrong passwords per account
const LOGIN_MAX_PER_IP = 50;           // wrong passwords per address
const LOGIN_ATTEMPT_TTL_SECONDS = 86400; // rows older than a day are pruned

/* A real bcrypt hash of a string nobody signs in with. Compared against when
   no account matches, so "unknown name" and "wrong password" cost the same. */
const LOGIN_DECOY_HASH = '$2y$10$X2Fr6J9gFRuhRqZz1HbDbOwj7bCN0ocI8eVOYEgLIhm82nDaa.0Tq';

/* The key failures are counted under: trimmed and lowercased so Tester1 and
   tester1 share one bucket, and cut to the column width. */
function normalizeLoginIdentity($identity) {
    $identity = strtolower(trim((string) $identity));
    return strlen($identity) > 150 ? substr($identity, 0, 150) : $identity;
}

/* Record one rejected password. Never throws: a failure to log the attempt
   must not stop the login flow from answering 401. */
function recordLoginFailure($identity, $ip) {
    try {
        $cnx = getCnx();
        $now = date('Y-m-d H:i:s');

        $cnx->prepare('INSERT INTO login_attempts (identity, ip, attempted_at) VALUES (?, ?, ?)')
            ->execute([normalizeLoginIdentity($identity), substr((string) $ip, 0, 45), $now]);

        // Opportunistic prune: anything past the TTL is never looked at again.
        $cnx->prepare('DELETE FROM login_attempts WHERE attempted_at < ?')
            ->execute([date('Y-m-d H:i:s', time() - LOGIN_ATTEMPT_TTL_SECONDS)]);

    } catch (PDOException $e) {
        error_log($e->getMessage());
    }
}

/* A correct password empties this identity's slate. The address keeps its
   rows: resetting those on success would let anyone holding one account
   resume spraying from the same machine. */
function clearLoginFailures($identity) {
    try {
        $cnx = getCnx();
        $cnx->prepare('DELETE FROM login_attempts WHERE identity = ?')
            ->execute([normalizeLoginIdentity($identity)]);

    } catch (PDOException $e) {
        error_log($e->getMessage());
    }
}

/* How long the caller still has to wait, in seconds; 0 means "let them in".
   Both scopes are consulted and the longer wait wins. */
function loginLockoutState($identity, $ip) {
    $cutoff = date('Y-m-d H:i:s', time() - LOGIN_WINDOW_SECONDS);
    $state = ['retry' => 0, 'scope' => null];

    $retry = lockoutRetryFor('identity', normalizeLoginIdentity($identity), LOGIN_MAX_PER_IDENTITY, $cutoff);
    if ($retry > 0) {
        $state = ['retry' => $retry, 'scope' => 'identity'];
    }

    $ip = (string) $ip;
    if ($ip !== '') {
        $retry = lockoutRetryFor('ip', $ip, LOGIN_MAX_PER_IP, $cutoff);
        if ($retry > $state['retry']) {
            $state = ['retry' => $retry, 'scope' => 'ip'];
        }
    }

    return $state;
}

/* Seconds until the threshold-breaking attempt ages out of the window, or 0
   when the count is still below the threshold. The wait runs until the
   threshold-th newest attempt (OFFSET threshold-1) leaves the window — that
   is the moment the count drops below the limit. */
function lockoutRetryFor($column, $value, $threshold, $cutoff) {
    if (!in_array($column, ['identity', 'ip'], true) || $value === '') {
        return 0;
    }

    try {
        $cnx = getCnx();

        // $column is whitelisted above and $threshold is an int: not user input.
        $query = "SELECT attempted_at FROM login_attempts
                   WHERE `$column` = ? AND attempted_at >= ?
                   ORDER BY attempted_at DESC
                   LIMIT 1 OFFSET " . (int) ($threshold - 1);

        $stmt = $cnx->prepare($query);
        $stmt->execute([$value, $cutoff]);
        $row = $stmt->fetch();

        if (!$row) {
            return 0; // fewer than $threshold recent failures: not locked
        }

        // Clamp to 1 so a lock that is about to expire still reports a wait.
        return max(1, strtotime($row['attempted_at']) + LOGIN_WINDOW_SECONDS - time());

    } catch (PDOException $e) {
        error_log($e->getMessage());
        return 0; // best effort: a broken counter must not lock out the app
    }
}
