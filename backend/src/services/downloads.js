const { randomUUID, timingSafeEqual } = require('node:crypto');
const { transaction } = require('../config/database');
const { deleteFinishedFiles } = require('./cleanup');

// Lock file
async function lockAuthorizedFile(connection, fileId, tokenHash) {
  const [rows] = await connection.execute(
    `SELECT auth_token_hash, max_downloads, consumed_downloads FROM bytesafe_files
     WHERE file_id = ? AND status = 'active' AND expires_at > UTC_TIMESTAMP(3)
     FOR UPDATE`,
    [fileId]
  );
  const file = rows[0];
  if (!file || !timingSafeEqual(file.auth_token_hash, tokenHash)) return null;
  return file;
}

// Reserve slot
async function reserveDownload(pool, fileId, tokenHash) {
  return transaction(pool, async connection => {
    const file = await lockAuthorizedFile(connection, fileId, tokenHash);
    if (!file) return null;

    const [rows] = await connection.execute(
      `SELECT COUNT(*) AS held FROM bytesafe_reservations
       WHERE file_id = ? AND status = 'reserved' AND expires_at > UTC_TIMESTAMP(3)`,
      [fileId]
    );
    if (file.consumed_downloads + rows[0].held >= file.max_downloads) return null;

    const reservationId = randomUUID();
    const [result] = await connection.execute(
      `INSERT INTO bytesafe_reservations
         (reservation_id, file_id, status, created_at, expires_at)
       SELECT ?, file_id, 'reserved', UTC_TIMESTAMP(3),
              LEAST(expires_at, UTC_TIMESTAMP(3) + INTERVAL 60 SECOND)
       FROM bytesafe_files WHERE file_id = ? AND expires_at > UTC_TIMESTAMP(3)`,
      [reservationId, fileId]
    );
    return result.affectedRows ? reservationId : null;
  });
}

// Start transfer
async function startDownload(pool, fileId, reservationId, tokenHash, isDisconnected) {
  return transaction(pool, async connection => {
    const file = await lockAuthorizedFile(connection, fileId, tokenHash);
    if (!file) return null;

    const [rows] = await connection.execute(
      `SELECT f.encrypted_package FROM bytesafe_files f
       JOIN bytesafe_reservations r ON f.file_id = r.file_id
       WHERE f.file_id = ? AND r.reservation_id = ?
         AND r.status = 'reserved' AND r.expires_at > UTC_TIMESTAMP(3)`,
      [fileId, reservationId]
    );
    if (!rows.length || isDisconnected()) return null;

    const nextStatus = file.consumed_downloads + 1 === file.max_downloads ? 'exhausted' : 'active';
    const [result] = await connection.execute(
      `UPDATE bytesafe_reservations r JOIN bytesafe_files f ON f.file_id = r.file_id
       SET r.status = 'streaming', r.started_at = UTC_TIMESTAMP(3),
           r.expires_at = UTC_TIMESTAMP(3) + INTERVAL 10 MINUTE,
           f.status = ?,
           f.consumed_downloads = f.consumed_downloads + 1
       WHERE r.reservation_id = ? AND r.file_id = ? AND r.status = 'reserved'
         AND r.expires_at > UTC_TIMESTAMP(3) AND f.expires_at > UTC_TIMESTAMP(3)
         AND f.consumed_downloads < f.max_downloads`,
      [nextStatus, reservationId, fileId]
    );
    return result.affectedRows ? rows[0].encrypted_package : null;
  });
}

// Finish transfer
async function finishDownload(pool, fileId, reservationId, completed) {
  await pool.execute(
    `UPDATE bytesafe_reservations SET status = ?, completed_at = UTC_TIMESTAMP(3)
     WHERE reservation_id = ? AND file_id = ? AND status = 'streaming'`,
    [completed ? 'completed' : 'cancelled', reservationId, fileId]
  );
  await deleteFinishedFiles(pool, fileId);
}

module.exports = { reserveDownload, startDownload, finishDownload };
