const { randomUUID } = require('node:crypto');

// Store package
async function saveFile(pool, { envelope, ciphertextSize, salt, tokenHash, limit, hours }) {
  const fileId = randomUUID();
  await pool.execute(
    `INSERT INTO bytesafe_files
       (file_id, encrypted_package, ciphertext_size, auth_token_hash, salt,
        max_downloads, created_at, expires_at)
     VALUES (?, ?, ?, ?, ?, ?, UTC_TIMESTAMP(3), TIMESTAMPADD(HOUR, ?, UTC_TIMESTAMP(3)))`,
    [fileId, envelope, ciphertextSize, tokenHash, salt, limit, hours]
  );
  return fileId;
}

// Read metadata
async function getMetadata(pool, fileId) {
  const [rows] = await pool.execute(
    `SELECT crypto_version, package_version, salt, argon2_version, argon2_memory,
            argon2_iterations, argon2_parallelism, expires_at,
            max_downloads - consumed_downloads > (
              SELECT COUNT(*) FROM bytesafe_reservations r
              WHERE r.file_id = f.file_id AND r.status = 'reserved'
                AND r.expires_at > UTC_TIMESTAMP(3)
            ) AS available
     FROM bytesafe_files f
     WHERE file_id = ? AND status = 'active' AND expires_at > UTC_TIMESTAMP(3)`,
    [fileId]
  );
  const file = rows[0];
  if (!file) return null;

  return {
    available: Boolean(file.available),
    cryptoVersion: file.crypto_version,
    packageVersion: file.package_version,
    salt: file.salt.toString('base64url'),
    argon2id: {
      version: file.argon2_version,
      memoryKiB: file.argon2_memory,
      iterations: file.argon2_iterations,
      parallelism: file.argon2_parallelism,
      outputBytes: 32
    },
    expiresAt: file.expires_at
  };
}

module.exports = { saveFile, getMetadata };
