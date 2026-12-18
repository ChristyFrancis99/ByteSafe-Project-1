const express = require('express');
const fs = require('fs');
const path = require('path');
const db = require('../config/database');
const router = express.Router();

async function requireAdmin(req, res, next) {
  if (!req.session.user) return res.redirect('/login');
  try {
    const [rows] = await db.execute('SELECT role, account_status, deactivated_until FROM users WHERE id = ? LIMIT 1', [req.session.user.id]);
    const user = rows[0];
    if (!user || user.role !== 'admin' || user.account_status !== 'approved') return res.sendStatus(403);
    req.adminUser = user;
    next();
  } catch (error) { next(error); }
}

router.use(requireAdmin);
router.use((req, res, next) => { res.set('Cache-Control', 'private, no-store'); next(); });
router.get(['/', '/:section'], async (req, res, next) => {
  try {
    const section = ['requests', 'users', 'activity', 'settings'].includes(req.params.section) ? req.params.section : 'overview';
    const [counts] = await db.execute(`SELECT
      COUNT(*) total,
      SUM(account_status='pending') pending,
      SUM(account_status='approved')-SUM(role='admin') active,
      SUM(account_status='deactivated') deactivated FROM users`);
    const [users] = await db.execute('SELECT id,name,username,email,role,account_status,deactivated_until,created_at FROM users ORDER BY created_at DESC LIMIT 500');
    const [settings] = await db.execute('SELECT setting_key,setting_value FROM admin_settings');
    const [activity] = await db.execute('SELECT id,name,account_status,created_at FROM users ORDER BY created_at DESC LIMIT 10');
    const shares = require('../utils/shareStore').createShareStore(require('path').join(__dirname, '../uploads/shares.json')).readShares();
    const files = Object.values(shares);
    res.render('admin', { section, counts: counts[0], users, settings: Object.fromEntries(settings.map(x => [x.setting_key, x.setting_value])), files: files.length, activity, notificationItems: users.filter((user) => user.account_status === 'pending').slice(0, 5), searchQuery: typeof req.query.q === 'string' ? req.query.q.slice(0, 120) : '', csrfToken: res.locals.csrfToken });
  } catch (error) { next(error); }
});

router.post('/user/:id/:action', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id === Number(req.session.user.id)) return res.sendStatus(400);
    const { action } = req.params;
    if (action === 'approve' || action === 'activate') {
      await db.execute("UPDATE users SET account_status='approved', deactivated_until=NULL WHERE id=? AND role <> 'admin'", [id]);
    } else if (action === 'reject') {
      await db.execute("UPDATE users SET account_status='rejected', deactivated_until=NULL WHERE id=? AND role <> 'admin'", [id]);
    } else if (action === 'restrict') {
      const restriction = req.body.restriction;
      if (restriction === '1' || restriction === '7') {
        const deactivateUntil = new Date();
        deactivateUntil.setUTCDate(deactivateUntil.getUTCDate() + Number(restriction));
        const deactivatedUntilValue = deactivateUntil.toISOString().slice(0, 19).replace('T', ' ');
        await db.execute("UPDATE users SET account_status='deactivated', deactivated_until=? WHERE id=? AND role <> 'admin'", [deactivatedUntilValue, id]);
      } else if (restriction === 'until_approved') {
        await db.execute("UPDATE users SET account_status='deactivated', deactivated_until=NULL WHERE id=? AND role <> 'admin'", [id]);
      } else if (restriction === 'ban') {
        await db.execute("UPDATE users SET account_status='banned', deactivated_until=NULL WHERE id=? AND role <> 'admin'", [id]);
      } else {
        return res.sendStatus(400);
      }
      await db.execute("DELETE FROM sessions WHERE session_data LIKE ?", [`%\"id\":${id}%`]);
    } else if (action === 'delete') {
      const registry = require('../utils/shareStore').createShareStore(path.join(__dirname, '../uploads/shares.json'));
      const uploads = path.resolve(__dirname, '../uploads');
      const ownedFiles = [];
      registry.updateShares((shares) => {
        for (const [key, share] of Object.entries(shares)) {
          if (String(share.ownerId) !== String(id)) continue;
          const storedName = path.basename(String(share.storedName || ''));
          if (/^[a-f0-9]{32}$/.test(storedName)) ownedFiles.push(path.join(uploads, storedName));
          delete shares[key];
        }
        return true;
      });
      for (const filePath of ownedFiles) if (path.dirname(filePath) === uploads) fs.rmSync(filePath, { force: true });
      await db.execute('DELETE FROM users WHERE id=? AND role <> \'admin\'', [id]);
    }
    else return res.sendStatus(404);
    res.redirect('/admin/users');
  } catch (error) { next(error); }
});
router.post('/settings', async (req,res,next) => {
  try {
    const guestUploadsEnabled = req.body.guest_uploads_enabled === '1' ? '1' : '0';
    await db.execute('INSERT INTO admin_settings(setting_key,setting_value) VALUES(?,?) ON DUPLICATE KEY UPDATE setting_value=VALUES(setting_value)', ['guest_uploads_enabled', guestUploadsEnabled]);
    res.redirect('/admin/settings');
  } catch(error) { next(error); }
});
module.exports = router;
