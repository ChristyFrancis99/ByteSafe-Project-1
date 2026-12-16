const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function validateRegistry(shares) {
  if (!isRecord(shares) || !Object.values(shares).every(isRecord)) {
    throw new TypeError('Expected a registry of share records.');
  }
}

function createShareStore(registryPath) {
  const target = path.resolve(registryPath);

  function readShares() {
    let data;
    try {
      data = fs.readFileSync(target, 'utf8');
    } catch (error) {
      if (error.code === 'ENOENT' && !fs.lstatSync(target, { throwIfNoEntry: false })) return {};
      throw new Error('Could not read the share registry.', { cause: error });
    }

    try {
      const shares = JSON.parse(data);
      validateRegistry(shares);
      return shares;
    } catch (error) {
      throw new Error('Invalid share registry.', { cause: error });
    }
  }

  function replaceRegistry(shares) {
    validateRegistry(shares);
    const data = JSON.stringify(shares, null, 2);
    const temporaryPath = `${target}.${crypto.randomUUID()}.tmp`;
    // Only clean up a temporary file we successfully created ourselves.
    const fd = fs.openSync(temporaryPath, 'wx', 0o600);
    try {
      try {
        fs.writeFileSync(fd, data, 'utf8');
      } finally {
        fs.closeSync(fd);
      }
      fs.renameSync(temporaryPath, target);
    } catch (error) {
      try {
        fs.unlinkSync(temporaryPath);
      } catch (cleanupError) {
        if (cleanupError.code !== 'ENOENT') console.error('Could not remove temporary share registry.');
      }
      throw error;
    }
  }

  // Keep the entire read/modify/replace synchronous. There is no cross-process lock.
  // A callback returns true to commit or false to leave the file untouched.
  function updateShares(change) {
    const shares = readShares();
    const changed = change(shares);
    if (typeof changed !== 'boolean') throw new TypeError('Expected a synchronous boolean update result.');
    if (changed) replaceRegistry(shares);
  }

  return { readShares, updateShares };
}

module.exports = { createShareStore };
