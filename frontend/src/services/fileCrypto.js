import { argon2id } from 'hash-wasm';

const utf8 = new TextEncoder();
const prefix = utf8.encode('BSF1');
const profile = { version: 19, memoryKiB: 65536, iterations: 3, parallelism: 1, outputBytes: 32 };
export const maxBytes = 50 * 1024 * 1024;

// Base64URL
export function encode(bytes) {
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

export function decode(value, size) {
  if (typeof value !== 'string' || value.length !== Math.ceil(size * 8 / 6) || !/^[A-Za-z0-9_-]+$/.test(value)) {
    throw new Error('Incomplete sharing data.');
  }
  const raw = atob(value.replaceAll('-', '+').replaceAll('_', '/'));
  const bytes = Uint8Array.from(raw, c => c.charCodeAt(0));
  if (encode(bytes) !== value) throw new Error('Invalid sharing data.');
  return bytes;
}

// Check version
export function readSalt(metadata) {
  if (metadata.cryptoVersion !== 1 || metadata.packageVersion !== 1 ||
      Object.entries(profile).some(([key, value]) => metadata.argon2id?.[key] !== value)) {
    throw new Error('This file uses an unsupported encryption format.');
  }
  return decode(metadata.salt, 16);
}

// File fingerprint
async function checksum(bytes) {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(hash, byte => byte.toString(16).padStart(2, '0')).join('');
}

// HKDF-SHA256
async function derive(bytes, purpose) {
  const key = await crypto.subtle.importKey('raw', bytes, 'HKDF', false, ['deriveBits']);
  const options = { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(), info: utf8.encode(purpose) };
  return new Uint8Array(await crypto.subtle.deriveBits(options, key, 256));
}

// Download authorization
export async function accessToken(secret) {
  return encode(await derive(secret, 'bytesafe-download-auth-v1'));
}

// Encryption key
async function fileKey(password, secret, salt) {
  const passwordKey = await argon2id({
    password, salt, memorySize: profile.memoryKiB, iterations: profile.iterations,
    parallelism: profile.parallelism, hashLength: profile.outputBytes, outputType: 'binary'
  });
  const material = new Uint8Array([...passwordKey, ...secret]);
  const bytes = await derive(material, 'bytesafe-file-encryption-v1');
  return crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

// BSF1 encryption
export async function sealFile(file, password) {
  const sizeError = 'Choose a smaller file. The encrypted upload must fit within 50 MiB.';
  if (file.size > maxBytes) throw new Error(sizeError);
  const bytes = await file.arrayBuffer();
  const dot = file.name.lastIndexOf('.');
  const metadata = utf8.encode(JSON.stringify({
    name: file.name,
    extension: dot > 0 ? file.name.slice(dot + 1) : '',
    mimeType: file.type || 'application/octet-stream',
    sha256: await checksum(bytes)
  }));
  const length = new DataView(new ArrayBuffer(4));
  length.setUint32(0, metadata.byteLength);
  const payload = new Blob([length, metadata, bytes]);
  if (payload.size + 32 > maxBytes) throw new Error(sizeError);

  const secret = crypto.getRandomValues(new Uint8Array(32));
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await fileKey(password, secret, salt);
  const params = { name: 'AES-GCM', iv, additionalData: prefix, tagLength: 128 };
  const ciphertext = await crypto.subtle.encrypt(params, key, await payload.arrayBuffer());
  return { envelope: new Blob([prefix, iv, ciphertext]), secret, salt: encode(salt) };
}

// Authenticated decryption
export async function openFile(envelope, password, secret, salt) {
  const encrypted = new Uint8Array(envelope);
  if (encrypted.length <= 32 || encrypted.length > maxBytes || !prefix.every((b, i) => encrypted[i] === b)) {
    throw new Error('Invalid file package.');
  }
  const key = await fileKey(password, secret, salt);
  const params = { name: 'AES-GCM', iv: encrypted.subarray(4, 16), additionalData: prefix, tagLength: 128 };
  const plain = await crypto.subtle.decrypt(params, key, encrypted.subarray(16));
  const length = new DataView(plain).getUint32(0);
  if (length > 65536 || length + 4 > plain.byteLength) throw new Error('Invalid file metadata.');
  const info = JSON.parse(new TextDecoder().decode(new Uint8Array(plain, 4, length)));
  const contents = new Uint8Array(plain, 4 + length);
  if (typeof info.name !== 'string' || !info.name || await checksum(contents) !== info.sha256) {
    throw new Error('File verification failed.');
  }
  const name = info.name.replace(/[/\\\x00-\x1f\u202a-\u202e\u2066-\u2069]/g, '_');
  return { name, blob: new Blob([contents], { type: 'application/octet-stream' }) };
}
