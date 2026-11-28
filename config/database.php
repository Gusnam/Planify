<?php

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
        throw $e;
    }
}
