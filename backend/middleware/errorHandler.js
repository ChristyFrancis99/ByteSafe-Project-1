function createErrorHandler() {
  return (err, req, res, next) => {
    if (res.headersSent) return next(err);
    if (err.code === 'EBADCSRFTOKEN') {
      if (req.path.startsWith('/api/')) {
        return res.status(403).json({ error: 'Your form expired or was invalid. Please reload the page and try again.' });
      }
      return res.status(403).json({ error: 'Your form expired or was invalid. Please reload the page and try again.' });
    }
    // Log only a safe summary; do not serialize request/session data or connection details.
    console.error('Request failed:', err.code || err.name || 'UnexpectedError');
    const status = Number.isInteger(err.status) && err.status >= 400 && err.status < 500 ? err.status : 500;
    // Unexpected errors can include paths or database details in any environment.
    const message = status === 413
      ? 'The submitted file or form is too large.'
      : 'Something went wrong. Please try again.';
    return res.status(status).json({ error: message });
  };
}

module.exports = createErrorHandler;
