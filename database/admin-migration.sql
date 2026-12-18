USE secure_file_transfer;

-- Run once against databases created before the admin panel was added.
ALTER TABLE users
  ADD COLUMN role ENUM('user','admin') NOT NULL DEFAULT 'user',
  ADD COLUMN account_status ENUM('pending','approved','rejected','deactivated','banned') NOT NULL DEFAULT 'approved',
  ADD COLUMN deactivated_until DATETIME NULL,
  ADD COLUMN upload_limit_bytes BIGINT UNSIGNED NOT NULL DEFAULT 5368709120,
  ADD COLUMN download_limit_bytes BIGINT UNSIGNED NOT NULL DEFAULT 5368709120;

-- New signups enter pending status; existing accounts remain usable.
CREATE TABLE IF NOT EXISTS admin_settings (
  setting_key VARCHAR(64) NOT NULL PRIMARY KEY,
  setting_value VARCHAR(255) NOT NULL
) ENGINE=InnoDB;
INSERT IGNORE INTO admin_settings(setting_key,setting_value) VALUES
  ('max_file_size_bytes','1073741824'),
  ('guest_max_file_size_bytes','5242880'),
  ('guest_uploads_enabled','0');

-- Bootstrap the first administrator by replacing the numeric ID below with
-- the intended account ID after reviewing it in the users table.
-- UPDATE users SET role='admin', account_status='approved' WHERE id=1;
