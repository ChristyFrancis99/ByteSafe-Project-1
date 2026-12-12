const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const bcrypt = require('bcrypt');
const db = require('../config/database');
const {
  hasOnlyFields,
  validateProfileUpdate,
  validatePasswordChange,
  validateTeamInvite
} = require('../utils/validation');

const uploadDirectory = path.join(__dirname, '../uploads');
const teamsPath = path.join(uploadDirectory, 'teams.json');

const SETTINGS_FIELDS = [
  '_csrf',
  'name',
  'username',
  'email',
  'invite_email',
  'invite_role',
  'current_password',
  'new_password',
  'confirm_password'
];

function readTeams() {
  try {
    const data = JSON.parse(fs.readFileSync(teamsPath, 'utf8'));
    return data && typeof data === 'object' && !Array.isArray(data) ? data : {};
  } catch (error) {
    if (error.code === 'ENOENT') return {};
    console.error('Could not read team registry:', error.message);
    return {};
  }
}

function writeTeams(teams) {
  fs.mkdirSync(uploadDirectory, { recursive: true });
  const tempPath = `${teamsPath}.tmp`;
  fs.writeFileSync(tempPath, JSON.stringify(teams, null, 2), 'utf8');
  fs.renameSync(tempPath, teamsPath);
}

function getTeamMembers(user) {
  const saved = readTeams()[String(user.id)];
  const guests = Array.isArray(saved) ? saved : [];
  return [
    {
      id: 'owner',
      name: user.name || user.username,
      email: user.email || '',
      role: 'Owner',
      isOwner: true
    },
    ...guests
  ];
}

function renderSettingsView(res, user, { status = 200, message = null, error = null, formValues = null } = {}) {
  return res.status(status).render('settings', {
    activePage: 'settings',
    teamMembers: getTeamMembers(user),
    message,
    error,
    formValues: formValues || {
      name: user.name || '',
      username: user.username || '',
      email: user.email || ''
    }
  });
}

exports.renderSettings = (req, res) => {
  return renderSettingsView(res, req.session.user, {
    message: typeof req.query.message === 'string' ? req.query.message : null,
    error: typeof req.query.error === 'string' ? req.query.error : null
  });
};

exports.updateSettings = async (req, res, next) => {
  try {
    if (!hasOnlyFields(req.body, SETTINGS_FIELDS)) {
      return renderSettingsView(res, req.session.user, {
        status: 400,
        error: 'The submitted form contains unexpected fields.'
      });
    }

    const user = req.session.user;
    const profileValidation = validateProfileUpdate(req.body);
    const submittedForm = {
      name: typeof req.body.name === 'string' ? req.body.name : user.name || '',
      username: typeof req.body.username === 'string' ? req.body.username : user.username || '',
      email: typeof req.body.email === 'string' ? req.body.email : user.email || ''
    };

    if (profileValidation.error) {
      return renderSettingsView(res, user, {
        status: 400,
        error: profileValidation.error,
        formValues: submittedForm
      });
    }

    const wantsPasswordChange = Boolean(
      req.body.current_password || req.body.new_password || req.body.confirm_password
    );

    let hashedNewPassword = null;
    if (wantsPasswordChange) {
      const passwordValidation = validatePasswordChange(req.body);
      if (passwordValidation.error) {
        return renderSettingsView(res, user, {
          status: 400,
          error: passwordValidation.error,
          formValues: submittedForm
        });
      }

      const [rows] = await db.execute('SELECT password FROM users WHERE id = ? LIMIT 1', [user.id]);
      const account = rows[0];
      const matches = account ? await bcrypt.compare(passwordValidation.value.currentPassword, account.password) : false;
      if (!matches) {
        return renderSettingsView(res, user, {
          status: 401,
          error: 'Current password is incorrect.',
          formValues: submittedForm
        });
      }
      hashedNewPassword = await bcrypt.hash(passwordValidation.value.newPassword, 12);
    }

    const { name, username, email } = profileValidation.value;
    if (hashedNewPassword) {
      await db.execute(
        'UPDATE users SET name = ?, username = ?, email = ?, password = ? WHERE id = ?',
        [name, username, email, hashedNewPassword, user.id]
      );
    } else {
      await db.execute(
        'UPDATE users SET name = ?, username = ?, email = ? WHERE id = ?',
        [name, username, email, user.id]
      );
    }

    req.session.user = { ...user, name, username, email };
    return req.session.save((saveError) => {
      if (saveError) return next(saveError);
      const notice = wantsPasswordChange ? 'Profile and password updated.' : 'Settings saved.';
      return res.redirect('/dashboard/settings?message=' + encodeURIComponent(notice));
    });
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') {
      return renderSettingsView(res, req.session.user, {
        status: 409,
        error: 'That username or email address is already in use.'
      });
    }
    return next(error);
  }
};

exports.inviteTeamMember = (req, res) => {
  if (!hasOnlyFields(req.body, SETTINGS_FIELDS)) {
    return res.redirect('/dashboard/settings?error=' + encodeURIComponent('Invalid form submission.'));
  }

  const user = req.session.user;
  const validation = validateTeamInvite(req.body);
  if (validation.error) {
    return res.redirect('/dashboard/settings?error=' + encodeURIComponent(validation.error));
  }

  const { email, role } = validation.value;
  const currentMembers = getTeamMembers(user);
  if (currentMembers.some((member) => member.email.toLowerCase() === email)) {
    return res.redirect('/dashboard/settings?error=' + encodeURIComponent('That person is already in your team.'));
  }

  const rawName = email.split('@')[0].replace(/[._-]+/g, ' ').trim();
  const displayName = rawName.replace(/\b\w/g, (ch) => ch.toUpperCase()) || 'Team Member';

  const teams = readTeams();
  const key = String(user.id);
  const list = Array.isArray(teams[key]) ? teams[key] : [];
  list.push({
    id: crypto.randomBytes(8).toString('hex'),
    name: displayName,
    email,
    role,
    isOwner: false
  });
  teams[key] = list;
  writeTeams(teams);

  return res.redirect('/dashboard/settings?message=' + encodeURIComponent(`Invited ${email} as ${role}.`));
};

exports.removeTeamMember = (req, res) => {
  if (!hasOnlyFields(req.body, [...SETTINGS_FIELDS, 'member_id'])) {
    return res.redirect('/dashboard/settings?error=' + encodeURIComponent('Invalid form submission.'));
  }

  const memberId = typeof req.body.member_id === 'string' ? req.body.member_id : '';
  const teams = readTeams();
  const key = String(req.session.user.id);
  const list = Array.isArray(teams[key]) ? teams[key] : [];
  const nextList = list.filter((member) => member.id !== memberId);
  teams[key] = nextList;
  writeTeams(teams);

  return res.redirect('/dashboard/settings?message=' + encodeURIComponent('Team member removed.'));
};
