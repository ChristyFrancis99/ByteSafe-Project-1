USE secure_file_transfer;

CREATE TABLE IF NOT EXISTS users (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  name VARCHAR(120) NOT NULL,
  username VARCHAR(80) NOT NULL,
  email VARCHAR(254) NOT NULL,
  password VARCHAR(255) NOT NULL,
  personal_key CHAR(64) NOT NULL,
  role ENUM('user','admin') NOT NULL DEFAULT 'user',
  account_status ENUM('pending','approved','rejected','deactivated','banned') NOT NULL DEFAULT 'pending',
  deactivated_until DATETIME NULL,
  upload_limit_bytes BIGINT UNSIGNED NOT NULL DEFAULT 5368709120,
  download_limit_bytes BIGINT UNSIGNED NOT NULL DEFAULT 5368709120,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_users_username (username),
  UNIQUE KEY uq_users_email (email)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS admin_settings (
  setting_key VARCHAR(64) NOT NULL PRIMARY KEY,
  setting_value VARCHAR(255) NOT NULL
) ENGINE=InnoDB;

INSERT IGNORE INTO admin_settings (setting_key, setting_value) VALUES
  ('max_file_size_bytes', '1073741824'),
  ('guest_max_file_size_bytes', '5242880'),
  ('guest_uploads_enabled', '0');

CREATE TABLE IF NOT EXISTS sessions (
  session_id VARCHAR(128) NOT NULL,
  expires BIGINT UNSIGNED NOT NULL,
  session_data MEDIUMTEXT NOT NULL,
  PRIMARY KEY (session_id),
  KEY idx_sessions_expires (expires)
) ENGINE=InnoDB;
