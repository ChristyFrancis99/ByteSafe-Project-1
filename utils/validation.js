const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const USERNAME_PATTERN = /^[A-Za-z0-9._-]{3,30}$/;

function hasOnlyFields(body, allowed) {
  return body && typeof body === 'object' && !Array.isArray(body)
    && Object.keys(body).every((key) => allowed.includes(key));
}

function validateSignup(input) {
  if (!hasOnlyFields(input, ['name', 'username', 'email', 'password', '_csrf'])) {
    return { error: 'The submitted form contains unexpected fields.' };
  }
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  const username = typeof input.username === 'string' ? input.username.trim() : '';
  const email = typeof input.email === 'string' ? input.email.trim().toLowerCase() : '';
  const password = typeof input.password === 'string' ? input.password : '';

  if (!name || [...name].length > 120 || /[\u0000-\u001f\u007f]/.test(name)) {
    return { error: 'Enter a name of 1 to 120 characters.' };
  }
  if (!USERNAME_PATTERN.test(username)) {
    return { error: 'Username must be 3 to 30 characters and use letters, numbers, dots, underscores, or hyphens.' };
  }
  if (email.length > 254 || !EMAIL_PATTERN.test(email)) {
    return { error: 'Enter a valid email address.' };
  }
  if ([...password].length < 12 || Buffer.byteLength(password, 'utf8') > 72) {
    return { error: 'Password must be at least 12 characters and no more than 72 UTF-8 bytes.' };
  }
  return { value: { name, username, email, password } };
}

function validateLogin(input) {
  if (!hasOnlyFields(input, ['identifier', 'password', '_csrf'])) {
    return { error: 'The submitted form contains unexpected fields.' };
  }
  const identifier = typeof input.identifier === 'string' ? input.identifier.trim() : '';
  const password = typeof input.password === 'string' ? input.password : '';
  if (!identifier || identifier.length > 254 || !password || Buffer.byteLength(password, 'utf8') > 72) {
    return { error: 'Enter your email address or username and password.' };
  }
  return { value: { identifier, password } };
}

function validateProfileUpdate(input) {
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  const username = typeof input.username === 'string' ? input.username.trim() : '';
  const email = typeof input.email === 'string' ? input.email.trim().toLowerCase() : '';

  if (!name || [...name].length > 120 || /[\u0000-\u001f\u007f]/.test(name)) {
    return { error: 'Enter a name of 1 to 120 characters.' };
  }
  if (!USERNAME_PATTERN.test(username)) {
    return { error: 'Username must be 3 to 30 characters and use letters, numbers, dots, underscores, or hyphens.' };
  }
  if (email.length > 254 || !EMAIL_PATTERN.test(email)) {
    return { error: 'Enter a valid email address.' };
  }
  return { value: { name, username, email } };
}

function validatePasswordChange(input) {
  const currentPassword = typeof input.current_password === 'string' ? input.current_password : '';
  const newPassword = typeof input.new_password === 'string' ? input.new_password : '';
  const confirmPassword = typeof input.confirm_password === 'string' ? input.confirm_password : '';

  if (!currentPassword || !newPassword || !confirmPassword) {
    return { error: 'Enter your current password, new password, and confirmation.' };
  }
  if ([...newPassword].length <= 8 || Buffer.byteLength(newPassword, 'utf8') > 72) {
    return { error: 'Your new password must be more than 8 characters and no more than 72 UTF-8 bytes.' };
  }
  if (newPassword !== confirmPassword) {
    return { error: 'New password and confirmation do not match.' };
  }
  return { value: { currentPassword, newPassword } };
}

function validateTeamInvite(input) {
  const email = typeof input.invite_email === 'string' ? input.invite_email.trim().toLowerCase() : '';
  const allowedRoles = ['Admin', 'Editor', 'Viewer'];
  const role = allowedRoles.includes(input.invite_role) ? input.invite_role : 'Editor';

  if (!email || email.length > 254 || !EMAIL_PATTERN.test(email)) {
    return { error: 'Enter a valid email address to invite a team member.' };
  }
  return { value: { email, role } };
}

module.exports = {
  hasOnlyFields,
  validateSignup,
  validateLogin,
  validateProfileUpdate,
  validatePasswordChange,
  validateTeamInvite
};
