const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { createRequire } = require('node:module');

test('React dashboard route renders its loading state and route is registered', async () => {
  const frontend = path.join(__dirname, '..', '..', 'frontend');
  const fromFrontend = createRequire(path.join(frontend, 'package.json'));
  const vite = await import(pathToFileURL(fromFrontend.resolve('vite')));
  const React = fromFrontend('react');
  const { renderToString } = fromFrontend('react-dom/server');
  const { MemoryRouter } = fromFrontend('react-router-dom');
  const server = await vite.createServer({ root: frontend, configFile: path.join(frontend, 'vite.config.js'), server: { middlewareMode: true } });
  try {
    const { default: App } = await server.ssrLoadModule('/src/App.jsx');
    const html = renderToString(React.createElement(MemoryRouter, { initialEntries: ['/dashboard'] }, React.createElement(App)));
    assert.match(html, /Loading your dashboard/);
    assert.match(html, /aria-busy="true"/);
    const { TransferPanels } = await server.ssrLoadModule('/src/pages/Dashboard.jsx');
    const transfer = renderToString(React.createElement(MemoryRouter, { initialEntries: ['/dashboard'] }, React.createElement(TransferPanels, {
      csrfToken: 'fixture-token', shares: [], search: '', showToast() {}, onCreated() {}
    })));
    assert.match(transfer, /id="upload-form"/);
    assert.match(transfer, /id="expiry-duration" name="expiryDuration"/);
    assert.match(transfer, /24 hours/);
    assert.match(transfer, /Maximum 1 GiB/);
  } finally {
    await server.close();
  }
});
