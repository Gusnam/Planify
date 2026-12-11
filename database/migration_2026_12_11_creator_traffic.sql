-- Planify migration — creator identities + in-app traffic log (2026-12-11)
--
-- 1. M3 takes the reserved username (the row was created as mthree_x).
-- 2. Gusnam moves to the reserved creator e-mail.
-- 3. Paramos joins with the reserved username + e-mail.
-- 4. Every creator gets their own unique password (bcrypt hashes).
-- 5. traffic_log records page visits for the creator dashboard.

UPDATE users SET username = 'm3' WHERE username = 'mthree_x';

UPDATE users SET email = 'gusnam@planify.app' WHERE username = 'gusnam';

INSERT INTO users (first_name, last_name, username, email, password_hash, registration_type, role)
SELECT 'Paramos', 'Creator', 'paramos', 'paramos@planify.app',
       '$2y$10$AMRzULc87KYLlrcPM10ZSeL44k4mQWBBxj7P8l73t.2bug3qAoQjq',
       'normal', 'Creator'
WHERE NOT EXISTS (SELECT 1 FROM users WHERE username = 'paramos' OR email = 'paramos@planify.app');

UPDATE users SET password_hash = '$2y$10$nc4qSTBlMiBNNf8BVVNd6.euuoUH2mFwq/EPE1ZteUMbii6DzMSm6' WHERE username = 'gusnam';
UPDATE users SET password_hash = '$2y$10$lEreQpOkpgd1VgL07PZvxOoV..gatmGE3TPgRIWgtYWxpnKaSstyK' WHERE username = 'm3';
UPDATE users SET password_hash = '$2y$10$AMRzULc87KYLlrcPM10ZSeL44k4mQWBBxj7P8l73t.2bug3qAoQjq' WHERE username = 'paramos';

CREATE TABLE IF NOT EXISTS traffic_log (
    id INT(11) NOT NULL AUTO_INCREMENT,
    path VARCHAR(191) NOT NULL,
    user_id INT(11) NULL,
    role VARCHAR(50) NULL,
    visitor VARCHAR(64) NOT NULL,
    created_at DATETIME NOT NULL,

    PRIMARY KEY (id),
    KEY idx_traffic_created (created_at),
    KEY idx_traffic_visitor (visitor, created_at),
    KEY idx_traffic_path (path)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
