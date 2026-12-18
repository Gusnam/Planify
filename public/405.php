<?php
// public/405.php — the styled "method not allowed" card.
// Served by Apache's ErrorDocument 405 (.htaccess); the app's own
// endpoints hand it out through methodNotAllowed() when a browser
// navigation arrives with the wrong method.
require_once __DIR__ . '/../controllers/ErrorPage.php';

notAllowedPage();
