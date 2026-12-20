USE secure_file_transfer;

-- Run once on databases that already have the admin account_status column.
ALTER TABLE users
  MODIFY COLUMN account_status ENUM('pending','approved','rejected','deactivated','banned')
  NOT NULL DEFAULT 'approved';
