function createErrorHandler(isProduction) {
  return (err, req, res, next) => {
    if (res.headersSent) return next(err);
    if (err.code === 'EBADCSRFTOKEN') {
      return res.status(403).render('error', { error: 'Your form expired or was invalid. Please reload the page and try again.' });
    }
    // Log only a safe summary; do not serialize request/session data or connection details.
    console.error('Request failed:', err.code || err.name || 'UnexpectedError');
    const status = Number.isInteger(err.status) && err.status >= 400 && err.status < 500 ? err.status : 500;
    const message = isProduction
      ? (status === 413 ? 'The submitted file or form is too large.' : 'Something went wrong. Please try again.')
      : (status === 413 ? 'The submitted file or form is too large.' : err.message);
    return res.status(status).render('error', { error: message });
  };
}

module.exports = createErrorHandler;
