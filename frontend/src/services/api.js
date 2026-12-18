const API_BASE = import.meta.env.VITE_API_BASE_URL || '/api';

export async function api(path, options = {}) {
  const response = await fetch(`${API_BASE}${path}`, {
    credentials: 'include',
    ...options,
    headers: { Accept: 'application/json', ...options.headers }
  });
  const payload = await response.text();
  let data = {};
  if (payload) {
    try { data = JSON.parse(payload); }
    catch { data = { error: payload }; }
  }
  if (!response.ok) throw new Error(data.error || 'The request could not be completed.');
  return data;
}
