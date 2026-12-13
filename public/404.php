<?php
// public/404.php — the styled "page not found" card.
// Served by the dev-server router (router.php), by Apache's
// ErrorDocument 404 (.htaccess), or opened directly to see it.
require_once __DIR__ . '/../controllers/ErrorPage.php';

notFoundPage();
