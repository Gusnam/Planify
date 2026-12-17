<?php

/* The shared error-card renderer: getCnx() needs it for the connection
   card, and every endpoint that reaches this bootstrap inherits
   methodNotAllowed() / notFoundPage() with it. */
require_once __DIR__ . '/../controllers/ErrorPage.php';

/**
 * Load optional key=value pairs from a local .env file without overriding
 * already-defined process/web-server environment variables.
 */
function planifyLoadEnv(): void {
    static $loaded = false;
    if ($loaded) {
        return;
    }
    $loaded = true;

    $envPath = dirname(__DIR__) . '/.env';
    if (!is_file($envPath) || !is_readable($envPath)) {
        return;
    }

    $lines = file($envPath, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES);
    if (!is_array($lines)) {
        return;
    }

    foreach ($lines as $line) {
        $trimmed = trim($line);
        if ($trimmed === '' || $trimmed[0] === '#') {
            continue;
        }
        $pos = strpos($trimmed, '=');
        if ($pos === false) {
            continue;
        }
        $key = trim(substr($trimmed, 0, $pos));
        if ($key === '' || preg_match('/^[A-Za-z_][A-Za-z0-9_]*$/', $key) !== 1) {
            continue;
        }
        $val = trim(substr($trimmed, $pos + 1));
        if (strlen($val) >= 2 && (
            ($val[0] === '"' && $val[strlen($val) - 1] === '"') ||
            ($val[0] === "'" && $val[strlen($val) - 1] === "'")
        )) {
            $val = substr($val, 1, -1);
        }

        if (getenv($key) === false && !array_key_exists($key, $_ENV) && !array_key_exists($key, $_SERVER)) {
            putenv("$key=$val");
            $_ENV[$key] = $val;
        }
    }
}

/**
 * Read an environment variable from getenv(), $_ENV, or $_SERVER.
 */
function planifyEnv(string $key, ?string $default = null): ?string {
    $value = getenv($key);
    if ($value !== false) {
        return $value;
    }
    if (array_key_exists($key, $_ENV)) {
        return (string) $_ENV[$key];
    }
    if (array_key_exists($key, $_SERVER) && is_scalar($_SERVER[$key])) {
        return (string) $_SERVER[$key];
    }
    return $default;
}

function getCnx() {
    planifyLoadEnv();

    $appEnv = strtolower(trim((string) planifyEnv('APP_ENV', 'development')));
    $isProd = ($appEnv === 'production' || $appEnv === 'prod');

    $host = planifyEnv('DB_HOST');
    $port = planifyEnv('DB_PORT', '3306');
    $name = planifyEnv('DB_NAME');
    $user = planifyEnv('DB_USER');
    $pass = planifyEnv('DB_PASS');
    $charset = planifyEnv('DB_CHARSET', 'utf8mb4');

    if ($isProd) {
        if ($host === null || $host === '' || $name === null || $name === '' || $user === null || $user === '' || $pass === null) {
            error_log('Database configuration error: DB_HOST, DB_NAME, DB_USER, and DB_PASS must be set in production.');
            throw new RuntimeException('Database configuration is incomplete.');
        }
    } else {
        // Local development defaults (e.g., XAMPP) when .env / env vars are not set.
        if ($host === null || $host === '') {
            $host = 'localhost';
        }
        if ($name === null || $name === '') {
            $name = 'planify';
        }
        if ($user === null || $user === '') {
            $user = 'root';
        }
        if ($pass === null) {
            $pass = '';
        }
    }

    if ($charset === null || preg_match('/^[a-zA-Z0-9_]+$/', $charset) !== 1) {
        $charset = 'utf8mb4';
    }
    $portPart = ($port !== null && preg_match('/^\d+$/', $port) === 1) ? ";port={$port}" : '';

    try {
        $cnx = new PDO(
            "mysql:host={$host}{$portPart};dbname={$name};charset={$charset}",
            $user,
            $pass,
            [
                PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
                PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
                PDO::ATTR_EMULATE_PREPARES => false,
            ]
        );

        return $cnx;
    } catch (PDOException $e) {
        error_log("Database connection failed: " . $e->getMessage());
        /* Never a raw stack trace: the browser lands on the connection
           card, the app's fetches get JSON — both keep the 503. */
        connectionLostResponse();
    }
}
