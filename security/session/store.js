const session = require('express-session');
const db = require('../../database/connection');

class MySQLSessionStore extends session.Store {
  constructor() {
    super();

    // Check both connectivity and the pre-provisioned session table without changing schema.
    this.ready = db.getConnection().then(async (connection) => {
      try {
        await connection.query('SELECT session_id FROM sessions LIMIT 0');
      } finally {
        connection.release();
      }

      // Clean expired sessions every 15 minutes.
      this.cleanupTimer = setInterval(() => {
        db.execute('DELETE FROM sessions WHERE expires < ?', [Date.now()])
          .catch((error) => console.error('Session cleanup failed:', error.code || 'DatabaseError'));
      }, 15 * 60 * 1000);

      if (this.cleanupTimer.unref) this.cleanupTimer.unref();
    });
    // Keep a rejected readiness promise observable to start(), without an unhandled rejection on import.
    this.ready.catch(() => {});
  }

  get(sid, callback) {
    this.ready.then(async () => {
      const [rows] = await db.execute(
        'SELECT session_data, expires FROM sessions WHERE session_id = ? LIMIT 1', [sid]
      );
      if (!rows.length || Number(rows[0].expires) <= Date.now()) {
        if (rows.length) await db.execute('DELETE FROM sessions WHERE session_id = ?', [sid]);
        return callback(null, null);
      }
      let sessionData;
      try {
        sessionData = JSON.parse(rows[0].session_data);
      } catch {
        await db.execute('DELETE FROM sessions WHERE session_id = ?', [sid]);
        return callback(null, null);
      }
      callback(null, sessionData);
    }).catch(callback);
  }

  set(sid, sessionData, callback = () => {}) {
    const expires = sessionData.cookie && sessionData.cookie.expires
      ? new Date(sessionData.cookie.expires).getTime()
      : Date.now() + 24 * 60 * 60 * 1000;
    this.ready.then(() => db.execute(
      `INSERT INTO sessions (session_id, expires, session_data) VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE expires = VALUES(expires), session_data = VALUES(session_data)`,
      [sid, expires, JSON.stringify(sessionData)]
    )).then(() => callback(null)).catch(callback);
  }

  destroy(sid, callback = () => {}) {
    this.ready.then(() => db.execute('DELETE FROM sessions WHERE session_id = ?', [sid]))
      .then(() => callback(null)).catch(callback);
  }

  touch(sid, sessionData, callback = () => {}) {
    const expires = sessionData.cookie && sessionData.cookie.expires
      ? new Date(sessionData.cookie.expires).getTime()
      : Date.now() + 24 * 60 * 60 * 1000;
    this.ready.then(() => db.execute('UPDATE sessions SET expires = ? WHERE session_id = ?', [expires, sid]))
      .then(() => callback(null)).catch(callback);
  }

  close(callback = () => {}) {
    if (this.cleanupTimer) clearInterval(this.cleanupTimer);
    callback();
  }
}

module.exports = MySQLSessionStore;
