const { createHash, hkdfSync, randomBytes, subtle } = require('node:crypto');
const { argon2id } = require('hash-wasm');

const magic = Buffer.from('BSF1');
const profile = { version: 19, memoryKiB: 65536, iterations: 3, parallelism: 1, outputBytes: 32 };

// Authorization token
function accessToken(secret) {
  const token = hkdfSync('sha256', secret, Buffer.alloc(0), 'bytesafe-download-auth-v1', 32);
  return Buffer.from(token).toString('base64url');
}

// Encryption key
async function fileKey(password, secret, salt, params) {
  const passwordKey = await argon2id({
    password, salt, memorySize: params.memoryKiB, iterations: params.iterations,
    parallelism: params.parallelism, hashLength: params.outputBytes, outputType: 'binary'
  });
  const input = Buffer.concat([passwordKey, secret]);
  const key = hkdfSync('sha256', input, Buffer.alloc(0), 'bytesafe-file-encryption-v1', 32);
  return subtle.importKey('raw', key, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

// Seal sample
async function seal(bytes, password) {
  const secret = randomBytes(32);
  const salt = randomBytes(16);
  const nonce = randomBytes(12);
  const key = await fileKey(password, secret, salt, profile);
  const metadata = Buffer.from(JSON.stringify({
    name: 'marksheet.pdf', extension: 'pdf', mimeType: 'application/pdf',
    sha256: createHash('sha256').update(bytes).digest('hex')
  }));
  const length = Buffer.alloc(4);
  length.writeUInt32BE(metadata.length);
  const encrypted = await subtle.encrypt(
    { name: 'AES-GCM', iv: nonce, additionalData: magic, tagLength: 128 },
    key, Buffer.concat([length, metadata, bytes])
  );
  const envelope = Buffer.concat([magic, nonce, Buffer.from(encrypted)]);
  return { envelope, secret, salt: salt.toString('base64url'), token: accessToken(secret) };
}

// Open sample
async function open(envelope, password, secret, metadata) {
  const salt = Buffer.from(metadata.salt, 'base64url');
  const key = await fileKey(password, secret, salt, metadata.argon2id);
  const plaintext = Buffer.from(await subtle.decrypt({
    name: 'AES-GCM', iv: envelope.subarray(4, 16),
    additionalData: envelope.subarray(0, 4), tagLength: 128
  }, key, envelope.subarray(16)));
  const end = 4 + plaintext.readUInt32BE();
  const info = JSON.parse(plaintext.toString('utf8', 4, end));
  const bytes = plaintext.subarray(end);
  if (createHash('sha256').update(bytes).digest('hex') !== info.sha256) {
    throw new Error('Checksum mismatch');
  }
  return { info, bytes };
}

module.exports = { accessToken, seal, open, profile };
