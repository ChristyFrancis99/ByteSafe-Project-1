const { pipeline } = require('node:stream/promises');
const { Readable } = require('node:stream');
const { saveFile, getMetadata } = require('../models/files');
const { reserveDownload, startDownload, finishDownload } = require('../services/downloads');
const { unavailable, uuid } = require('../middleware/authorization');

const expiryHours = new Map([['1h', 1], ['24h', 24], ['7d', 168]]);
const envelopeOverhead = 4 + 12 + 16; // BSF1 overhead

// Validate upload
async function upload(req, res) {
  const saltText = req.get('X-Bytesafe-Salt') || '';
  const salt = Buffer.from(saltText, 'base64url');
  const limit = req.get('X-Download-Limit');
  const hours = expiryHours.get(req.get('X-Expires-In') ?? '24h');
  const envelope = req.body;
  if (salt.length !== 16 || salt.toString('base64url') !== saltText ||
      !/^(?:[1-9]|10)$/.test(limit) || !hours) {
    return res.status(400).json({ error: 'Invalid salt, download limit or expiry.' });
  }
  if (!Buffer.isBuffer(envelope) || envelope.length <= envelopeOverhead ||
      envelope.toString('latin1', 0, 4) !== 'BSF1') {
    return res.status(400).json({ error: 'Expected a BSF1 encrypted package.' });
  }
  const fileId = await saveFile(req.app.locals.pool, {
    envelope, ciphertextSize: envelope.length - envelopeOverhead,
    salt, tokenHash: req.tokenHash, limit: Number(limit), hours
  });
  res.status(201).json({ fileId });
}

// Public metadata
async function metadata(req, res) {
  const file = await getMetadata(req.app.locals.pool, req.params.fileId);
  if (!file) return unavailable(res);
  res.json(file);
}

// Reserve download
async function reserve(req, res) {
  const reservationId = await reserveDownload(req.app.locals.pool, req.params.fileId, req.tokenHash);
  if (!reservationId) return unavailable(res);
  res.status(201).json({ reservationId });
}

// Stream file
async function download(req, res) {
  const pool = req.app.locals.pool;
  const { fileId } = req.params;
  const reservationId = req.get('X-Reservation-Id');
  if (!uuid.test(reservationId)) return unavailable(res);

  const data = await startDownload(pool, fileId, reservationId, req.tokenHash, () => res.destroyed);
  if (!data) return unavailable(res);
  let completed = false;
  try {
    res.set('Content-Type', 'application/octet-stream');
    res.set('Content-Length', String(data.length));
    await pipeline(Readable.from([data]), res, { signal: AbortSignal.timeout(9 * 60_000) });
    completed = true;
  } finally {
    await finishDownload(pool, fileId, reservationId, completed);
  }
}

module.exports = { upload, metadata, reserve, download };
