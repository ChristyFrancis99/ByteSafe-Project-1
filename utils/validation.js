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

module.exports = { hasOnlyFields, validateSignup, validateLogin };
