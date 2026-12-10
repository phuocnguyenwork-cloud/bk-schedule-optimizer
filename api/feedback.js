import { randomUUID } from 'node:crypto';
import { put } from '@vercel/blob';

const MAX_FEATURE_LENGTH = 120;
const MAX_CONTENT_LENGTH = 3000;
const MAX_BODY_BYTES = 12_000;

function sendJson(res, status, body) {
  res.status(status).setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

function isSameOrigin(req) {
  const origin = req.headers.origin;
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  if (!origin || !host) return false;
  try {
    return new URL(origin).host.toLowerCase() === host;
  } catch (_) {
    return false;
  }
}

function parseBody(body) {
  if (body && typeof body === 'object' && !Buffer.isBuffer(body)) return body;
  const text = Buffer.isBuffer(body) ? body.toString('utf8') : String(body || '');
  return JSON.parse(text);
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return sendJson(res, 405, { message: 'Method not allowed.' });
  }

  if (!isSameOrigin(req)) {
    return sendJson(res, 403, { message: 'Request origin is not allowed.' });
  }

  if (!String(req.headers['content-type'] || '').toLowerCase().includes('application/json')) {
    return sendJson(res, 415, { message: 'Content-Type must be application/json.' });
  }

  const contentLength = Number(req.headers['content-length'] || 0);
  if (contentLength > MAX_BODY_BYTES) {
    return sendJson(res, 413, { message: 'Feedback is too long.' });
  }

  if (!process.env.BLOB_STORE_ID && !process.env.BLOB_READ_WRITE_TOKEN) {
    return sendJson(res, 503, { error: 'feedback_storage_unconfigured' });
  }

  let payload;
  try {
    payload = parseBody(req.body);
  } catch (_) {
    return sendJson(res, 400, { message: 'Invalid JSON body.' });
  }

  // Honeypot: silently accept automated submissions without storing them.
  if (String(payload.company || '').trim()) {
    return sendJson(res, 200, { ok: true });
  }

  const feature = String(payload.feature || '').trim();
  const content = String(payload.content || '').trim();
  if (feature.length > MAX_FEATURE_LENGTH || content.length > MAX_CONTENT_LENGTH) {
    return sendJson(res, 400, { message: 'Feedback exceeds the allowed length.' });
  }
  if (!content) {
    return sendJson(res, 400, { message: 'Feedback content is required.' });
  }

  const id = randomUUID();
  const createdAt = new Date().toISOString();
  const record = { id, createdAt, feature, content };
  const pathname = `feedback/${createdAt.slice(0, 10)}/${id}.json`;

  try {
    await put(pathname, JSON.stringify(record, null, 2), {
      access: 'private',
      contentType: 'application/json; charset=utf-8',
      addRandomSuffix: false,
    });
    return sendJson(res, 201, { ok: true });
  } catch (error) {
    console.error('[feedback] Failed to save feedback:', error && error.message);
    return sendJson(res, 500, { message: 'Chưa lưu được góp ý. Vui lòng thử lại sau.' });
  }
}
