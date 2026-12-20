const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { createShareStore } = require('../services/shareStore');
const { getShareStatus, isShareExpired, validateExpiryOption, createLifecycleMetadata } = require('../services/shareLifecycle');
const { hasOnlyFields } = require('../../security/validation');

const uploadDirectory = path.join(__dirname, '../uploads');
const { readShares, updateShares } = createShareStore(path.join(uploadDirectory, 'shares.json'));
const MAX_REGISTERED_DOWNLOAD_LIMIT = 10;
const MAX_HOMEPAGE_DOWNLOAD_LIMIT = 3;
const REGISTERED_UPLOAD_LIMIT_BYTES = 1024 * 1024 * 1024;
const HOMEPAGE_UPLOAD_LIMIT_BYTES = 5 * 1024 * 1024;
const INVALID_LINK = 'This link is invalid or has expired.';
const PREVIEW_TYPES = {
  '.avif': { category: 'image', contentType: 'image/avif' },
  '.gif': { category: 'image', contentType: 'image/gif' },
  '.jpeg': { category: 'image', contentType: 'image/jpeg' },
  '.jpg': { category: 'image', contentType: 'image/jpeg' },
  '.mp3': { category: 'audio', contentType: 'audio/mpeg' },
  '.mp4': { category: 'video', contentType: 'video/mp4' },
  '.ogg': { category: 'audio', contentType: 'audio/ogg' },
  '.pdf': { category: 'document', contentType: 'application/pdf' },
  '.png': { category: 'image', contentType: 'image/png' },
  '.wav': { category: 'audio', contentType: 'audio/wav' },
  '.webm': { category: 'video', contentType: 'video/webm' },
  '.webp': { category: 'image', contentType: 'image/webp' }
};
const FILE_CATEGORIES = {
  '.aac': 'audio', '.avi': 'video', '.bmp': 'image', '.csv': 'document',
  '.doc': 'document', '.docx': 'document', '.flac': 'audio', '.heic': 'image',
  '.m4a': 'audio', '.m4v': 'video', '.mkv': 'video', '.mov': 'video',
  '.ppt': 'document', '.pptx': 'document', '.rtf': 'document', '.tif': 'image',
  '.tiff': 'image', '.txt': 'document', '.wav': 'audio', '.wma': 'audio',
  '.xls': 'document', '.xlsx': 'document', '.md': 'document'
};

function formatFileSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB'];
  let size = bytes / 1024;
  let unitIndex = 0;
  while (size >= 1024 && unitIndex < units.length - 1) {
    size /= 1024;
    unitIndex += 1;
  }
  return `${size.toFixed(size < 10 ? 1 : 0)} ${units[unitIndex]}`;
}

function findShare(shares, key) {
  return Object.hasOwn(shares, key) ? shares[key] : null;
}

function isOwner(share, userId) {
  return share?.ownerId != null && String(share.ownerId) === String(userId);
}

function canDownload(status) {
  return status === 'active' || status === 'legacy-non-expiring';
}

function getOwnedShares(userId) {
  const now = Date.now();
  return Object.entries(readShares())
    .filter(([, share]) => isOwner(share, userId))
    .map(([key, share]) => {
      const storedName = path.basename(String(share.storedName || ''));
      const filePath = path.join(uploadDirectory, storedName);
      if (!storedName || !fs.existsSync(filePath)) return null;

      const extension = path.extname(String(share.originalName || '')).toLowerCase();
      const type = PREVIEW_TYPES[extension];
      const stats = fs.statSync(filePath);
      const lifecycleStatus = getShareStatus(share, now);
      return {
        key,
        name: path.basename(String(share.displayName || share.originalName || 'Shared file')),
        description: typeof share.description === 'string' ? share.description : '',
        size: stats.size,
        sizeLabel: formatFileSize(stats.size),
        createdAt: share.createdAt,
        expiryDuration: validateExpiryOption(share.expiryDuration) ? share.expiryDuration : null,
        expiresAt: lifecycleStatus === 'invalid-metadata' ? null : share.expiresAt ?? null,
        lifecycleStatus,
        isExpired: lifecycleStatus === 'expired',
        canDownload: canDownload(lifecycleStatus),
        modifiedAt: stats.mtime,
        remainingDownloads: Number(share.remainingDownloads) || 0,
        category: type ? type.category : FILE_CATEGORIES[extension] || 'other',
        previewable: Boolean(type) && lifecycleStatus !== 'expired' && lifecycleStatus !== 'invalid-metadata'
      };
    })
    .filter(Boolean)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

exports.dashboardData = (req, res) => {
  const shares = getOwnedShares(req.session.user.id);
  const requestedKey = typeof req.query.key === 'string' ? req.query.key : null;
  const createdShare = shares.find((share) => share.key === requestedKey && share.canDownload);
  res.set('Cache-Control', 'private, no-store').json({
    user: { name: req.session.user.name || req.session.user.username, username: req.session.user.username },
    csrfToken: res.locals.csrfToken,
    shareKey: createdShare?.key ?? null,
    createdShare,
    message: typeof req.query.message === 'string' ? req.query.message : null,
    shares
  });
};

exports.getShareData = (req, res) => {
  res.set('Cache-Control', 'private, no-store');
  const key = typeof req.query.key === 'string' && req.query.key.length <= 80 ? req.query.key : '';
  const share = key ? findShare(readShares(), key) : null;
  const lifecycleStatus = share && getShareStatus(share);
  if (share && !canDownload(lifecycleStatus) && lifecycleStatus !== 'limit-reached') {
    return res.status(410).json({ error: INVALID_LINK });
  }
  const storedName = share ? path.basename(String(share.storedName || '')) : '';
  const filePath = storedName ? path.join(uploadDirectory, storedName) : '';
  if (!share || !storedName || !fs.existsSync(filePath)) {
    return res.status(404).json({ status: 'unavailable', error: 'The file could not be found, or this share link is invalid.' });
  }
  const stats = fs.statSync(filePath);
  const extension = path.extname(String(share.originalName || '')).toLowerCase();
  const shareStatus = canDownload(lifecycleStatus) ? 'available' : 'limit-reached';
  return res.status(shareStatus === 'available' ? 200 : 410).json({
    status: shareStatus,
    share: {
      key, name: path.basename(String(share.displayName || share.originalName || 'Shared file')),
      fileName: path.basename(String(share.originalName || 'Shared file')),
      description: typeof share.description === 'string' ? share.description : '',
      type: extension ? extension.slice(1).toUpperCase() : 'FILE', sizeLabel: formatFileSize(stats.size),
      remainingDownloads: Number(share.remainingDownloads) || 0, expiresAt: share.expiresAt ?? null
    }, csrfToken: res.locals.csrfToken
  });
};

// Only discard the current Multer disk upload. Never use a client-supplied name
// or remove a registry, a previously shared file, or an expired share here.
function discardRejectedUpload(file) {
  if (!file) return;
  if (typeof file.path !== 'string' || path.dirname(file.path) !== uploadDirectory ||
      path.basename(file.path) !== file.filename || !/^[a-f0-9]{32}$/.test(file.filename)) {
    console.error('Rejected upload had an unexpected storage path. Cleanup skipped.');
    return;
  }
  try {
    fs.unlinkSync(file.path);
  } catch (error) {
    if (error.code !== 'ENOENT') console.error('Could not remove a rejected upload.');
  }
}

exports.uploadFile = (req, res) => {
  const isApi = typeof req.path === 'string' && req.path.startsWith('/api/');
  const uploadError = (message, status = 400) => res.status(status).json({ error: message });
  const uploadMessage = (message) => isApi
    ? res.status(400).json({ error: message })
    : res.redirect('/dashboard?message=' + encodeURIComponent(message));
  const file = req.file;
  if (!hasOnlyFields(req.body, ['_csrf', 'limit', 'name', 'description', 'expiryDuration'])) {
    discardRejectedUpload(file);
    return uploadError('The submitted form contains unexpected fields.');
  }
  const { expiryDuration } = req.body;
  const isHomepageUpload = req.uploadPolicy === 'homepage' || req.path === '/api/home/upload';
  const maximumDownloadLimit = isHomepageUpload ? MAX_HOMEPAGE_DOWNLOAD_LIMIT : MAX_REGISTERED_DOWNLOAD_LIMIT;
  const maximumFileSize = isHomepageUpload ? HOMEPAGE_UPLOAD_LIMIT_BYTES : REGISTERED_UPLOAD_LIMIT_BYTES;
  const requestedLimit = typeof req.body.limit === 'string' && /^(?:[1-9]|10)$/.test(req.body.limit)
    ? Number(req.body.limit)
    : NaN;
  const displayName = typeof req.body.name === 'string' ? req.body.name.trim() : '';
  const description = typeof req.body.description === 'string' ? req.body.description.trim() : '';

  if (!file) {
    return uploadMessage('Choose a file to upload.');
  }

  if (!Number.isSafeInteger(file.size) || file.size < 0 || file.size > maximumFileSize) {
    discardRejectedUpload(file);
    return uploadError(`Choose a file up to ${isHomepageUpload ? '5 MiB' : '1 GiB'}.`, 413);
  }

  if (!validateExpiryOption(expiryDuration)) {
    discardRejectedUpload(file);
    return uploadError('Choose a valid link expiry duration.');
  }

  if (!Number.isInteger(requestedLimit) || requestedLimit < 1 || requestedLimit > maximumDownloadLimit) {
    discardRejectedUpload(file);
    return uploadMessage(`Choose a download limit from 1 to ${maximumDownloadLimit}.`);
  }

  if (!displayName || [...displayName].length > 100 || /[\\/\u0000-\u001f\u007f]/.test(displayName)) {
    discardRejectedUpload(file);
    return uploadMessage('Enter a share name of up to 100 characters.');
  }
  if ([...description].length > 500 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(description)) {
    discardRejectedUpload(file);
    return uploadMessage('Keep the description under 500 characters.');
  }

  let key;
  try {
    key = crypto.randomBytes(24).toString('base64url');
    updateShares((shares) => {
      if (Object.hasOwn(shares, key)) throw new Error('Share key already exists.');
      shares[key] = {
        storedName: path.basename(file.filename),
        originalName: path.basename(file.originalname),
        displayName,
        description,
        downloadLimit: requestedLimit,
        remainingDownloads: requestedLimit,
        expiryDuration,
        ...createLifecycleMetadata(expiryDuration),
        ownerId: String(req.session.user.id)
      };
      return true;
    });
  } catch {
    discardRejectedUpload(file);
    console.error('Could not save share record.');
    return uploadError('The share could not be created. Please try again.', 500);
  }

  if (isApi) return res.status(201).json({ shareKey: key });
  res.redirect('/dashboard?key=' + encodeURIComponent(key));
};

exports.previewFile = (req, res, next) => {
  const key = typeof req.params.key === 'string' ? req.params.key : '';
  const share = findShare(readShares(), key);
  if (!isOwner(share, req.session.user.id)) {
    return res.sendStatus(404);
  }

  // An owner preview depends on time and ownership, never on the download quota.
  try {
    if (isShareExpired(share)) return res.sendStatus(410);
  } catch (error) {
    if (error instanceof TypeError) return res.sendStatus(410);
    throw error;
  }

  const originalName = path.basename(String(share.originalName || ''));
  const type = PREVIEW_TYPES[path.extname(originalName).toLowerCase()];
  if (!type) return res.sendStatus(415);

  const filePath = path.join(uploadDirectory, path.basename(String(share.storedName || '')));
  if (!fs.existsSync(filePath)) return res.sendStatus(404);

  res.sendFile(filePath, {
    headers: {
      'Cache-Control': 'private, no-store',
      'Content-Type': type.contentType,
      'X-Content-Type-Options': 'nosniff'
    }
  }, (error) => {
    if (error) next(error);
  });
};

exports.downloadFile = (req, res) => {
  const key = typeof req.body.secure_key === 'string' ? req.body.secure_key.trim() : '';
  const failDownload = (message, statusCode = 400) => {
    if (req.xhr) return res.status(statusCode).json({ error: message });
    return res.redirect('/?message=' + encodeURIComponent(message));
  };

  let share;
  let lifecycleStatus;
  let filePath;
  try {
    updateShares((shares) => {
      share = findShare(shares, key);
      if (!share) return false;
      // Recheck the deadline on every POST, in the same update that reserves quota.
      lifecycleStatus = getShareStatus(share);
      if (!canDownload(lifecycleStatus)) return false;

      const storedPath = path.join(uploadDirectory, path.basename(share.storedName));
      if (!fs.existsSync(storedPath)) {
        delete shares[key];
        return true;
      }

      // Commit the count before starting the transfer.
      filePath = storedPath;
      share.remainingDownloads -= 1;
      return true;
    });
  } catch {
    console.error('Could not update download count.');
    return failDownload('The download could not be started. Please try again.', 500);
  }

  if (!share) return failDownload('No file was found for that transfer ID.', 404);
  if (lifecycleStatus === 'limit-reached') return failDownload('This share has reached its download limit.', 410);
  if (!canDownload(lifecycleStatus)) return failDownload(INVALID_LINK, 410);
  if (!filePath) {
    return failDownload('The file is no longer available on this computer.', 404);
  }

  res.download(filePath, share.originalName, (error) => {
    if (!error || res.destroyed || res.writableEnded) return;
    if (res.headersSent) return res.destroy();

    // Express can prepare attachment headers before the first disk read fails.
    // Keep cache and security policy, then let JSON or the redirect set its own headers.
    for (const header of [
      'Content-Disposition', 'Content-Type', 'Content-Length', 'Content-Encoding',
      'Content-Range', 'Accept-Ranges', 'Last-Modified', 'ETag'
    ]) {
      res.removeHeader(header);
    }
    return failDownload('The file could not be sent.', 500);
  });
};
