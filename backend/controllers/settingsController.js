const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const bcrypt = require('bcrypt');
const db = require('../../database/connection');
const {
  hasOnlyFields,
  validateProfileUpdate,
  validatePasswordChange,
  validateTeamInvite
} = require('../../security/validation');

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
    console.error('Could not read team registry:', error.code || error.name || 'UnexpectedError');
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

exports.getSettings = (req, res) => res.set('Cache-Control', 'private, no-store').json({
  user: { id: req.session.user.id, name: req.session.user.name, username: req.session.user.username, email: req.session.user.email },
  csrfToken: res.locals.csrfToken,
  teamMembers: getTeamMembers(req.session.user),
  message: typeof req.query.message === 'string' ? req.query.message : null,
  error: typeof req.query.error === 'string' ? req.query.error : null
});

exports.updateSettings = async (req, res, next) => {
  const apiResponse = (status, data) => res.status(status).json(data);
  const isApi = typeof req.path === 'string' && req.path.startsWith('/api/');
  try {
    if (!hasOnlyFields(req.body, SETTINGS_FIELDS)) {
      return apiResponse(400, { error: 'The submitted form contains unexpected fields.' });
    }

    const user = req.session.user;
    const profileValidation = validateProfileUpdate(req.body);
    if (profileValidation.error) {
      return apiResponse(400, { error: profileValidation.error });
    }

    const wantsPasswordChange = Boolean(
      req.body.current_password || req.body.new_password || req.body.confirm_password
    );

    let hashedNewPassword = null;
    if (wantsPasswordChange) {
      const passwordValidation = validatePasswordChange(req.body);
      if (passwordValidation.error) {
        return apiResponse(400, { error: passwordValidation.error });
      }

      const [rows] = await db.execute('SELECT password FROM users WHERE id = ? LIMIT 1', [user.id]);
      const account = rows[0];
      const matches = account ? await bcrypt.compare(passwordValidation.value.currentPassword, account.password) : false;
      if (!matches) {
        return apiResponse(401, { error: 'Current password is incorrect.' });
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
      return apiResponse(200, { message: notice, user: req.session.user });
    });
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') {
      return apiResponse(409, { error: 'That username or email address is already in use.' });
    }
    return next(error);
  }
};

exports.inviteTeamMember = (req, res) => {
  const isApi = typeof req.path === 'string' && req.path.startsWith('/api/');
  if (!hasOnlyFields(req.body, SETTINGS_FIELDS)) {
    return res.status(400).json({ error: 'Invalid form submission.' });
  }

  const user = req.session.user;
  const validation = validateTeamInvite(req.body);
  if (validation.error) {
    return res.status(400).json({ error: validation.error });
  }

  const { email, role } = validation.value;
  const currentMembers = getTeamMembers(user);
  if (currentMembers.some((member) => member.email.toLowerCase() === email)) {
    return res.status(409).json({ error: 'That person is already in your team.' });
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

  return res.status(201).json({ message: `Invited ${email} as ${role}.`, teamMembers: getTeamMembers(user) });
};

exports.removeTeamMember = (req, res) => {
  const isApi = typeof req.path === 'string' && req.path.startsWith('/api/');
  if (!hasOnlyFields(req.body, [...SETTINGS_FIELDS, 'member_id'])) {
    return res.status(400).json({ error: 'Invalid form submission.' });
  }

  const memberId = typeof req.body.member_id === 'string' ? req.body.member_id : '';
  const teams = readTeams();
  const key = String(req.session.user.id);
  const list = Array.isArray(teams[key]) ? teams[key] : [];
  const nextList = list.filter((member) => member.id !== memberId);
  teams[key] = nextList;
  writeTeams(teams);

  return res.json({ message: 'Team member removed.', teamMembers: getTeamMembers(req.session.user) });
};
