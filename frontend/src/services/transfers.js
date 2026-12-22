import { accessToken, decode, encode, readSalt, sealFile } from './fileCrypto.js';

const fileIdPattern = /^\/download\/([a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12})$/;

// Same-origin requests
async function request(path, options = {}) {
  if (!globalThis.crypto?.subtle) throw new Error('Use HTTPS to open ByteSafe in a supported browser.');
  const response = await fetch('/api/files' + path, {
    ...options, mode: 'same-origin', redirect: 'error', credentials: 'omit', cache: 'no-store'
  });
  if (response.status === 404) throw new Error('File unavailable. Check the link, expiry and download limit.');
  if (response.status === 413) throw new Error('The encrypted upload exceeds 50 MiB.');
  if (response.status === 429) throw new Error('Too many requests. Try again in a minute.');
  if (!response.ok) throw new Error('Transfer failed. Please try again.');
  return response;
}

// Create link
export async function createShare(file, passcode, limit, expiry, setProgress) {
  if (!globalThis.crypto?.subtle) throw new Error('Open ByteSafe over HTTPS to encrypt files.');
  setProgress('Encrypting…');
  const { envelope, secret, salt } = await sealFile(file, passcode);
  setProgress('Uploading…');
  const response = await request('', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/octet-stream',
      Authorization: 'Bearer ' + await accessToken(secret),
      'X-Bytesafe-Salt': salt,
      'X-Download-Limit': limit,
      'X-Expires-In': expiry
    },
    body: envelope
  });
  const { fileId } = await response.json();
  const path = '/download/' + fileId;
  if (!fileIdPattern.test(path)) throw new Error('Invalid file ID.');
  return location.origin + path + '#' + encode(secret);
}

// Check availability
export async function readShare(link) {
  const url = URL.canParse(link) && new URL(link);
  const match = url && fileIdPattern.exec(url.pathname);
  if (!match || url.origin !== location.origin || url.search || url.username || url.password || !url.hash) {
    throw new Error('Paste the complete link from this ByteSafe site, including the part after #.');
  }
  const secret = decode(url.hash.slice(1), 32);
  const path = '/' + match[1];
  const metadata = await (await request(path)).json();
  if (!metadata.available) throw new Error('All downloads are reserved. Try again in a minute.');
  return { path, secret, salt: readSalt(metadata), expiresAt: metadata.expiresAt };
}

// Reserve once
export async function downloadPackage({ path, secret }) {
  const headers = { Authorization: 'Bearer ' + await accessToken(secret) };
  const reservation = await request(path + '/reservations', { method: 'POST', headers });
  headers['X-Reservation-Id'] = (await reservation.json()).reservationId;
  const response = await request(path + '/download', { method: 'POST', headers });
  return response.arrayBuffer();
}
