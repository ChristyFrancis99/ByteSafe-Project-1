const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

const uploadDirectory = path.join(__dirname, '../uploads');
const registryPath = path.join(uploadDirectory, 'shares.json');
const MAX_DOWNLOAD_LIMIT = 10;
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

function readShares() {
  try {
    const data = JSON.parse(fs.readFileSync(registryPath, 'utf8'));
    return data && typeof data === 'object' && !Array.isArray(data) ? data : {};
  } catch (error) {
    if (error.code === 'ENOENT') return {};
    console.error('Could not read local share registry:', error.message);
    return {};
  }
}

function writeShares(shares) {
  const temporaryPath = `${registryPath}.tmp`;
  fs.writeFileSync(temporaryPath, JSON.stringify(shares, null, 2), 'utf8');
  fs.renameSync(temporaryPath, registryPath);
}

function getOwnedShares(userId) {
  return Object.entries(readShares())
    .filter(([, share]) => share && String(share.ownerId) === String(userId))
    .map(([key, share]) => {
      const storedName = path.basename(String(share.storedName || ''));
      const filePath = path.join(uploadDirectory, storedName);
      if (!storedName || !fs.existsSync(filePath)) return null;

      const extension = path.extname(String(share.originalName || '')).toLowerCase();
      const type = PREVIEW_TYPES[extension];
      const stats = fs.statSync(filePath);
      return {
        key,
        name: path.basename(String(share.originalName || 'Shared file')),
        size: stats.size,
        sizeLabel: formatFileSize(stats.size),
        createdAt: share.createdAt,
        modifiedAt: stats.mtime,
        remainingDownloads: Number(share.remainingDownloads) || 0,
        category: type ? type.category : FILE_CATEGORIES[extension] || 'other',
        previewable: Boolean(type)
      };
    })
    .filter(Boolean)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

exports.renderHome = (req, res, activePage = 'dashboard') => {
  const shares = req.session.user ? getOwnedShares(req.session.user.id) : [];
  const counts = Object.fromEntries(['image', 'video', 'audio', 'document', 'other'].map((category) => [
    category, shares.filter((share) => share.category === category).length
  ]));
  const requestedKey = typeof req.query.key === 'string' ? req.query.key : null;
  const shareKey = requestedKey && shares.some((share) => share.key === requestedKey) ? requestedKey : null;
  res.render('index', {
    activePage,
    shareKey,
    message: typeof req.query.message === 'string' ? req.query.message : null,
    shares,
    counts
  });
};

exports.renderShare = (req, res) => {
  res.set('Cache-Control', 'private, no-store');
  const key = typeof req.query.key === 'string' && req.query.key.length <= 80 ? req.query.key : '';
  const share = key ? readShares()[key] : null;
  const storedName = share ? path.basename(String(share.storedName || '')) : '';
  const filePath = storedName ? path.join(uploadDirectory, storedName) : '';
  if (!share || !storedName || !fs.existsSync(filePath)) {
    return res.status(404).render('share', { share: null, status: 'unavailable' });
  }

  const stats = fs.statSync(filePath);
  const extension = path.extname(String(share.originalName || '')).toLowerCase();
  const remainingDownloads = Number(share.remainingDownloads) || 0;
  const result = {
    key,
    name: path.basename(String(share.originalName || 'Shared file')),
    type: extension ? extension.slice(1).toUpperCase() : 'FILE',
    sizeLabel: formatFileSize(stats.size),
    remainingDownloads
  };
  const status = remainingDownloads > 0 ? 'available' : 'limit-reached';
  return res.status(status === 'available' ? 200 : 410).render('share', { share: result, status });
};

exports.renderUnavailableDashboard = (req, res, page) => {
  const content = {
    'received-files': {
      title: 'Received Files',
      description: 'This version does not keep a history of files received on this device.',
      note: 'Files you download are saved by your browser. ByteSafe does not record a recipient history.'
    },
    downloads: {
      title: 'Downloads',
      description: 'Download history and active transfer tracking are not available in this version.',
      note: 'Use a valid share link on the home page to download a file.'
    },
    settings: {
      title: 'Settings',
      description: 'Your account information is shown below. Editing account details and password changes are not available yet.',
      note: 'Sessions expire after 30 minutes of inactivity.'
    }
  }[page];
  res.render('dashboard-empty', { activePage: page, ...content });
};

exports.uploadFile = (req, res) => {
  const file = req.file;
  const requestedLimit = typeof req.body.limit === 'string' && /^[1-9]$|^10$/.test(req.body.limit)
    ? Number(req.body.limit)
    : NaN;

  if (!file) {
    return res.redirect('/dashboard?message=' + encodeURIComponent('Choose a file to upload.'));
  }

  if (!Number.isInteger(requestedLimit) || requestedLimit < 1 || requestedLimit > MAX_DOWNLOAD_LIMIT) {
    fs.unlink(file.path, () => {});
    return res.redirect('/dashboard?message=' + encodeURIComponent(`Choose a download limit from 1 to ${MAX_DOWNLOAD_LIMIT}.`));
  }

  const key = crypto.randomBytes(24).toString('base64url');
  const shares = readShares();
  shares[key] = {
    storedName: path.basename(file.filename),
    originalName: path.basename(file.originalname),
    remainingDownloads: requestedLimit,
    createdAt: new Date().toISOString(),
    ownerId: String(req.session.user.id)
  };

  try {
    writeShares(shares);
  } catch (error) {
    fs.unlink(file.path, () => {});
    console.error('Could not save share record:', error.message);
    return res.redirect('/dashboard?message=' + encodeURIComponent('The share could not be created. Please try again.'));
  }

  res.redirect('/dashboard?key=' + encodeURIComponent(key));
};

exports.previewFile = (req, res, next) => {
  const key = typeof req.params.key === 'string' ? req.params.key : '';
  const share = readShares()[key];
  if (!share || String(share.ownerId) !== String(req.session.user.id)) {
    return res.sendStatus(404);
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
  const shares = readShares();
  const share = shares[key];

  if (!share) {
    return res.redirect('/?message=' + encodeURIComponent('No file was found for that share key.'));
  }
  if (share.remainingDownloads < 1) {
    return res.redirect('/?message=' + encodeURIComponent('This share has reached its download limit.'));
  }

  const filePath = path.join(uploadDirectory, path.basename(share.storedName));
  if (!fs.existsSync(filePath)) {
    delete shares[key];
    writeShares(shares);
    return res.redirect('/?message=' + encodeURIComponent('The file is no longer available on this computer.'));
  }

  // Save the count before sending the response so later requests see the updated limit.
  share.remainingDownloads -= 1;
  try {
    writeShares(shares);
  } catch (error) {
    console.error('Could not update download count:', error.message);
    return res.redirect('/?message=' + encodeURIComponent('The download could not be started. Please try again.'));
  }

  res.download(filePath, share.originalName, (error) => {
    if (error && !res.headersSent) {
      res.redirect('/?message=' + encodeURIComponent('The file could not be sent.'));
    }
  });
};
