const test = require('node:test');
const assert = require('node:assert/strict');
const createErrorHandler = require('../middleware/errorHandler');

test('production error handler hides internal error details and logs no message', () => {
  const handler = createErrorHandler(true);
  const originalConsoleError = console.error;
  let logArgs;
  let response;
  console.error = (...args) => { logArgs = args; };
  const res = {
    status(code) { response = { status: code }; return this; },
    json(body) { response.body = body; }
  };

  try {
    handler({ code: 'ECONNREFUSED', message: 'database password leaked here' }, { path: '/api/test' }, res, assert.fail);
  } finally {
    console.error = originalConsoleError;
  }

  assert.equal(response.status, 500);
  assert.equal(response.body.error, 'Something went wrong. Please try again.');
  assert.deepEqual(logArgs, ['Request failed:', 'ECONNREFUSED']);
});
