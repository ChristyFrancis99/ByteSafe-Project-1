CREATE TABLE IF NOT EXISTS bytesafe_files (
  file_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  encrypted_package LONGBLOB NOT NULL,
  ciphertext_size INT UNSIGNED NOT NULL,
  auth_token_hash BINARY(32) NOT NULL,
  salt BINARY(16) NOT NULL,
  crypto_version TINYINT UNSIGNED NOT NULL DEFAULT 1,
  package_version TINYINT UNSIGNED NOT NULL DEFAULT 1,
  argon2_version TINYINT UNSIGNED NOT NULL DEFAULT 19,
  argon2_memory INT UNSIGNED NOT NULL DEFAULT 65536,
  argon2_iterations TINYINT UNSIGNED NOT NULL DEFAULT 3,
  argon2_parallelism TINYINT UNSIGNED NOT NULL DEFAULT 1,
  max_downloads TINYINT UNSIGNED NOT NULL,
  consumed_downloads TINYINT UNSIGNED NOT NULL DEFAULT 0,
  status ENUM('active', 'exhausted', 'delete_pending') NOT NULL DEFAULT 'active',
  created_at DATETIME(3) NOT NULL,
  expires_at DATETIME(3) NOT NULL,
  INDEX (expires_at),
  CHECK (max_downloads BETWEEN 1 AND 10),
  CHECK (consumed_downloads <= max_downloads)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS bytesafe_reservations (
  reservation_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  file_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  status ENUM('reserved', 'streaming', 'completed', 'expired', 'cancelled') NOT NULL,
  created_at DATETIME(3) NOT NULL,
  expires_at DATETIME(3) NOT NULL,
  started_at DATETIME(3),
  completed_at DATETIME(3),
  INDEX (file_id, status, expires_at),
  INDEX (status, expires_at),
  FOREIGN KEY (file_id) REFERENCES bytesafe_files(file_id) ON DELETE CASCADE
) ENGINE=InnoDB;
