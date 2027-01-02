import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const MAX_FILES = 5;
export const MAX_FILE_BYTES = 10 * 1024 * 1024; // 10 MB per file
export const MAX_TOTAL_BYTES = 55 * 1024 * 1024; // 55 MB total request

export const ALLOWED_EXTENSIONS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.pdf',
  '.doc',
  '.docx',
  '.txt',
  '.csv'
]);

export const ALLOWED_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'text/plain',
  'text/csv',
  'application/csv',
  'application/octet-stream'
]);

function sanitizeFilename(rawName = 'file') {
  const base = path.basename(String(rawName || 'file')).replace(/[\r\n\0]/g, '').trim();
  const ext = path.extname(base).toLowerCase();
  const stem = path.basename(base, ext).replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64) || 'attachment';
  return {
    originalName: (base || `${stem}${ext}`).slice(0, 120),
    safeName: `${stem}${ext}`,
    ext
  };
}

function readRawBody(req, maxBytes = MAX_TOTAL_BYTES) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let settled = false;

    const onData = (chunk) => {
      if (settled) return;
      total += chunk.length;
      if (total > maxBytes) {
        settled = true;
        req.removeListener('data', onData);
        req.resume();
        const err = new Error(`Total upload exceeds ${Math.round(maxBytes / (1024 * 1024))} MB limit.`);
        err.code = 'PAYLOAD_TOO_LARGE';
        err.status = 413;
        return reject(err);
      }
      chunks.push(chunk);
    };

    const onEnd = () => {
      if (settled) return;
      settled = true;
      resolve(Buffer.concat(chunks));
    };

    const onError = (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    };

    req.on('data', onData);
    req.on('end', onEnd);
    req.on('error', onError);
  });
}

function parseContentDisposition(headerLine = '') {
  const nameMatch = headerLine.match(/\bname="([^"]*)"/i);
  const fileMatch = headerLine.match(/\bfilename="([^"]*)"/i);
  return {
    fieldName: nameMatch ? nameMatch[1] : '',
    filename: fileMatch ? fileMatch[1] : null
  };
}

function splitBufferByBoundary(bodyBuf, boundaryBuf) {
  const parts = [];
  let start = bodyBuf.indexOf(boundaryBuf);
  if (start === -1) return parts;

  while (start !== -1) {
    start += boundaryBuf.length;
    // Final closing boundary "--"
    if (bodyBuf[start] === 0x2d && bodyBuf[start + 1] === 0x2d) break;
    // Skip CRLF after boundary
    if (bodyBuf[start] === 0x0d && bodyBuf[start + 1] === 0x0a) start += 2;
    else if (bodyBuf[start] === 0x0a) start += 1;

    const next = bodyBuf.indexOf(boundaryBuf, start);
    if (next === -1) break;

    let end = next;
    if (bodyBuf[end - 2] === 0x0d && bodyBuf[end - 1] === 0x0a) end -= 2;
    else if (bodyBuf[end - 1] === 0x0a) end -= 1;

    if (end >= start) parts.push(bodyBuf.subarray(start, end));
    start = next;
  }
  return parts;
}

/**
 * Zero-dependency RFC 7578 binary-safe multipart/form-data parser.
 * Passes through JSON / URL-encoded requests untouched so existing API clients keep working seamlessly.
 */
export async function parseBriefRequest(req, { uploadDir, clientId = 'client' } = {}) {
  const contentType = String(req.get?.('content-type') || req.headers?.['content-type'] || '');
  if (!/^multipart\/form-data/i.test(contentType)) {
    return {
      ok: true,
      fields: req.body && typeof req.body === 'object' ? req.body : {},
      files: []
    };
  }

  const boundaryMatch = contentType.match(/boundary=(?:"([^"]+)"|([^;\s]+))/i);
  const boundary = boundaryMatch ? (boundaryMatch[1] || boundaryMatch[2]).trim() : '';
  if (!boundary) {
    return { ok: false, status: 400, code: 'INVALID_MULTIPART', error: 'Missing multipart form boundary.' };
  }

  let bodyBuf;
  try {
    bodyBuf = await readRawBody(req, MAX_TOTAL_BYTES);
  } catch (err) {
    return {
      ok: false,
      status: err?.status || 413,
      code: err?.code || 'PAYLOAD_TOO_LARGE',
      error: err?.message || 'Upload payload too large.'
    };
  }

  const boundaryBuf = Buffer.from(`--${boundary}`, 'latin1');
  const rawParts = splitBufferByBoundary(bodyBuf, boundaryBuf);
  const fields = {};
  const acceptedFiles = [];

  for (const part of rawParts) {
    let sepIdx = part.indexOf(Buffer.from('\r\n\r\n'));
    let sepLen = 4;
    if (sepIdx === -1) {
      sepIdx = part.indexOf(Buffer.from('\n\n'));
      sepLen = 2;
    }
    if (sepIdx === -1) continue;

    const headerStr = part.subarray(0, sepIdx).toString('utf8');
    const contentBuf = part.subarray(sepIdx + sepLen);
    const headers = {};
    for (const line of headerStr.split(/\r?\n/)) {
      const colon = line.indexOf(':');
      if (colon > 0) {
        headers[line.slice(0, colon).trim().toLowerCase()] = line.slice(colon + 1).trim();
      }
    }

    const disp = parseContentDisposition(headers['content-disposition'] || '');
    if (!disp.fieldName) continue;

    if (disp.filename === null) {
      fields[disp.fieldName] = contentBuf.toString('utf8');
      continue;
    }

    // Ignore empty file inputs submitted without choosing a file
    if (!disp.filename.trim() || contentBuf.length === 0) continue;

    if (acceptedFiles.length >= MAX_FILES) {
      return {
        ok: false,
        status: 400,
        code: 'TOO_MANY_FILES',
        error: `Maximum ${MAX_FILES} attachment files allowed per submission.`
      };
    }

    if (contentBuf.length > MAX_FILE_BYTES) {
      return {
        ok: false,
        status: 413,
        code: 'FILE_TOO_LARGE',
        error: `"${disp.filename}" exceeds the ${Math.round(MAX_FILE_BYTES / (1024 * 1024))} MB per-file limit.`
      };
    }

    const { originalName, safeName, ext } = sanitizeFilename(disp.filename);
    const mimeType = String(headers['content-type'] || 'application/octet-stream').split(';')[0].trim().toLowerCase();
    if (!ALLOWED_EXTENSIONS.has(ext)) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_FILE_TYPE',
        error: `File type "${ext || 'unknown'}" is not allowed. Accepted: PNG, JPG, WEBP, PDF, DOC, DOCX, TXT, CSV.`
      };
    }
    if (mimeType && !ALLOWED_MIMES.has(mimeType)) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_FILE_TYPE',
        error: `MIME type "${mimeType}" is not permitted for "${originalName}".`
      };
    }

    acceptedFiles.push({
      originalName,
      safeName,
      ext,
      mimeType,
      buffer: contentBuf
    });
  }

  const savedFiles = [];
  if (acceptedFiles.length > 0 && uploadDir) {
    const safeClientDir = String(clientId || 'client').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64) || 'client';
    const rootDir = path.resolve(uploadDir);
    const clientDir = path.resolve(rootDir, safeClientDir);
    fs.mkdirSync(clientDir, { recursive: true });

    const nowIso = new Date().toISOString();
    for (const f of acceptedFiles) {
      const id = `att-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
      const storedName = `${id}-${f.safeName}`;
      const fullPath = path.resolve(clientDir, storedName);
      if (!fullPath.startsWith(rootDir + path.sep)) continue;
      fs.writeFileSync(fullPath, f.buffer);
      savedFiles.push({
        id,
        originalName: f.originalName,
        storedName,
        relativePath: path.join(safeClientDir, storedName),
        mimeType: f.mimeType,
        sizeBytes: f.buffer.length,
        uploadedAt: nowIso
      });
    }
  }

  return { ok: true, fields, files: savedFiles };
}
