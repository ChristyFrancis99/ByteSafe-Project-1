// Delete files
async function deleteFinishedFiles(pool, fileId = null) {
  await pool.execute(
    `UPDATE bytesafe_files f SET status = 'delete_pending'
     WHERE (? IS NULL OR f.file_id = ?)
       AND (f.status = 'exhausted' OR f.expires_at <= UTC_TIMESTAMP(3))
       AND NOT EXISTS (
         SELECT 1 FROM bytesafe_reservations r
         WHERE r.file_id = f.file_id AND r.status = 'streaming'
           AND r.expires_at > UTC_TIMESTAMP(3)
       )`,
    [fileId, fileId]
  );
  await pool.execute(
    `DELETE FROM bytesafe_files
     WHERE status = 'delete_pending' AND (? IS NULL OR file_id = ?)`,
    [fileId, fileId]
  );
}

// Release reservations
async function sweep(pool) {
  await pool.query(
    `UPDATE bytesafe_reservations SET status = 'expired'
     WHERE status IN ('reserved', 'streaming') AND expires_at <= UTC_TIMESTAMP(3)`
  );
  await deleteFinishedFiles(pool);
}

module.exports = { deleteFinishedFiles, sweep };
