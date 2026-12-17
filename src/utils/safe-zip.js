const fs = require('fs');
const fsp = require('fs').promises;
const path = require('path');
const { pipeline } = require('stream/promises');
const yauzl = require('yauzl');
const { assertPathInside } = require('./paths');

function normalizeZipEntryPath(fileName) {
  if (typeof fileName !== 'string' || fileName.length === 0 || fileName.includes('\0')) {
    throw new Error(`Refusing unsafe zip entry: ${fileName}`);
  }

  const normalizedName = fileName.replace(/\\/g, '/');
  if (normalizedName.startsWith('/') || /^[a-zA-Z]:(\/|$)/.test(normalizedName)) {
    throw new Error(`Refusing unsafe zip entry: ${fileName}`);
  }

  const isDirectoryHint = normalizedName.endsWith('/');
  const segments = normalizedName.split('/');
  if (isDirectoryHint) {
    segments.pop();
  }

  if (segments.length === 0) {
    throw new Error(`Refusing unsafe zip entry: ${fileName}`);
  }

  for (const segment of segments) {
    if (!segment || segment === '.' || segment === '..' || segment.includes(':')) {
      throw new Error(`Refusing unsafe zip entry: ${fileName}`);
    }
  }

  return {
    segments,
    normalized: segments.join('/'),
    isDirectoryHint,
  };
}

function normalizeAllowedRoot(root) {
  return String(root).replace(/\\/g, '/').replace(/\/+$/, '');
}

function isAllowedEntry(normalized, isDirectory, allowedRoots) {
  if (!allowedRoots || allowedRoots.length === 0) {
    return true;
  }

  return allowedRoots.some((root) => {
    const normalizedRoot = normalizeAllowedRoot(root);
    if (normalized === normalizedRoot || normalized.startsWith(`${normalizedRoot}/`)) {
      return true;
    }
    return isDirectory && normalizedRoot.startsWith(`${normalized}/`);
  });
}

function getEntryKind(entry, isDirectoryHint) {
  const unixMode = (entry.externalFileAttributes >>> 16) & 0xffff;
  const fileType = unixMode & 0o170000;

  if (fileType === 0o120000) {
    throw new Error(`Refusing zip entry with symlink: ${entry.fileName}`);
  }

  if (fileType !== 0 && fileType !== 0o100000 && fileType !== 0o040000) {
    throw new Error(`Refusing zip entry with unsupported file type: ${entry.fileName}`);
  }

  const isDirectory = isDirectoryHint || fileType === 0o040000;
  if (fileType === 0o100000 && isDirectoryHint) {
    throw new Error(`Refusing inconsistent zip entry: ${entry.fileName}`);
  }

  return { isDirectory, unixMode };
}

async function ensureSafeDestination(destinationDir) {
  const destination = path.resolve(destinationDir);
  await fsp.mkdir(destination, { recursive: true });
  const stat = await fsp.lstat(destination);
  if (stat.isSymbolicLink() || !stat.isDirectory()) {
    throw new Error(`Refusing unsafe extraction destination: ${destinationDir}`);
  }
  return destination;
}

async function ensureSafeDirectory(destination, segments) {
  let current = destination;
  for (const segment of segments) {
    current = path.join(current, segment);
    assertPathInside(destination, current, 'zip entry path');
    try {
      const stat = await fsp.lstat(current);
      if (stat.isSymbolicLink() || !stat.isDirectory()) {
        throw new Error(`Refusing unsafe zip directory: ${current}`);
      }
    } catch (error) {
      if (error.code !== 'ENOENT') {
        throw error;
      }
      await fsp.mkdir(current);
    }
  }
  return current;
}

async function extractEntry(zipfile, entry, destination, options) {
  const { segments, normalized, isDirectoryHint } = normalizeZipEntryPath(entry.fileName);
  const { isDirectory, unixMode } = getEntryKind(entry, isDirectoryHint);

  if (!isAllowedEntry(normalized, isDirectory, options.allowedRoots)) {
    throw new Error(`Refusing unexpected zip entry: ${entry.fileName}`);
  }

  if (isDirectory) {
    await ensureSafeDirectory(destination, segments);
    return;
  }

  await ensureSafeDirectory(destination, segments.slice(0, -1));
  const targetPath = assertPathInside(
    destination,
    path.join(destination, ...segments),
    'zip entry path',
  );

  try {
    const stat = await fsp.lstat(targetPath);
    if (stat.isSymbolicLink() || stat.isDirectory()) {
      throw new Error(`Refusing unsafe zip file target: ${entry.fileName}`);
    }
  } catch (error) {
    if (error.code !== 'ENOENT') {
      throw error;
    }
  }

  const readStream = await new Promise((resolve, reject) => {
    zipfile.openReadStream(entry, (error, stream) => {
      if (error) {
        reject(error);
        return;
      }
      resolve(stream);
    });
  });

  await pipeline(readStream, fs.createWriteStream(targetPath, { flags: 'w' }));

  const permissions = unixMode & 0o777;
  if (permissions) {
    await fsp.chmod(targetPath, permissions).catch(() => {});
  }
}

async function safeExtractZip(zipPath, destinationDir, options = {}) {
  const destination = await ensureSafeDestination(destinationDir);

  await new Promise((resolve, reject) => {
    yauzl.open(zipPath, { lazyEntries: true, validateEntrySizes: true }, (openError, zipfile) => {
      if (openError) {
        reject(openError);
        return;
      }

      let settled = false;
      const fail = (error) => {
        if (settled) return;
        settled = true;
        try {
          zipfile.close();
        } catch (_) {}
        reject(error);
      };

      zipfile.on('error', fail);
      zipfile.on('end', () => {
        if (settled) return;
        settled = true;
        resolve();
      });
      zipfile.on('entry', (entry) => {
        extractEntry(zipfile, entry, destination, options)
          .then(() => {
            if (!settled) {
              zipfile.readEntry();
            }
          })
          .catch(fail);
      });

      zipfile.readEntry();
    });
  });
}

module.exports = {
  safeExtractZip,
};
