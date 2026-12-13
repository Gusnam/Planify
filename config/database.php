<?php

/* The shared error-card renderer: getCnx() needs it for the connection
   card, and every endpoint that reaches this bootstrap inherits
   methodNotAllowed() / notFoundPage() with it. */
require_once __DIR__ . '/../controllers/ErrorPage.php';

function getCnx() {
    try {
        $cnx = new PDO(
            "mysql:host=localhost;dbname=planify;charset=utf8mb4",
            "root",
            ""
        );

        $cnx->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
        $cnx->setAttribute(PDO::ATTR_DEFAULT_FETCH_MODE, PDO::FETCH_ASSOC);

        return $cnx;

    } catch (PDOException $e) {
        error_log("Database connection failed: " . $e->getMessage());
        /* Never a raw stack trace: the browser lands on the connection
           card, the app's fetches get JSON — both keep the 503. */
        connectionLostResponse();
    }
}
