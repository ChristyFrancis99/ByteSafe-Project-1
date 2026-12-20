const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { createRequire } = require('node:module');

test('React login and signup pages render the original fields, constraints, and navigation', async () => {
  const frontend = path.join(__dirname, '..', '..', 'frontend');
  const fromFrontend = createRequire(path.join(frontend, 'package.json'));
  const vite = await import(pathToFileURL(fromFrontend.resolve('vite')));
  const React = fromFrontend('react');
  const { renderToString } = fromFrontend('react-dom/server');
  const { MemoryRouter } = fromFrontend('react-router-dom');
  const server = await vite.createServer({ root: frontend, configFile: path.join(frontend, 'vite.config.js'), server: { middlewareMode: true } });

  try {
    const { default: Login } = await server.ssrLoadModule('/src/pages/Login.jsx');
    const { default: Signup } = await server.ssrLoadModule('/src/pages/Signup.jsx');
    const render = (Component, location) => renderToString(
      React.createElement(MemoryRouter, { initialEntries: [location] }, React.createElement(Component))
    );
    const login = render(Login, '/login');
    const signup = render(Signup, '/signup');

    assert.match(login, /Welcome Back/);
    assert.match(login, /Log in to continue sharing files\./);
    assert.match(login, /id="identifier"[^>]*maxLength="254"[^>]*required="" name="identifier"/);
    assert.match(login, /id="password"[^>]*autoComplete="current-password"[^>]*required="" name="password"/);
    assert.match(login, /name="_csrf"/);
    assert.match(login, /href="\/signup"[^>]*>Sign up<\/a>/);
    assert.match(login, /href="\/"[^>]*>Back to Home<\/a>/);

    assert.match(signup, /Create Your Account/);
    assert.match(signup, /id="name"[^>]*maxLength="120"[^>]*required="" name="name"/);
    assert.match(signup, /id="username"[^>]*minLength="3"[^>]*maxLength="30"[^>]*pattern="\[A-Za-z0-9\._-\]\+"[^>]*required="" name="username"/);
    assert.match(signup, /Use 3–30 letters, numbers, dots, underscores or hyphens\./);
    assert.match(signup, /id="email" type="email"[^>]*maxLength="254"[^>]*required="" name="email"/);
    assert.match(signup, /id="password"[^>]*minLength="8"[^>]*maxLength="72"[^>]*autoComplete="new-password"[^>]*required="" name="password"/);
    assert.match(signup, /Passwords are limited to 72 UTF-8 bytes\./);
    assert.match(signup, /href="\/login"[^>]*>Log in<\/a>/);
    assert.match(signup, /href="\/"[^>]*>Back to Home<\/a>/);
  } finally {
    await server.close();
  }
});
