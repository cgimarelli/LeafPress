import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  deleteAssetBuffer,
  getAssetBuffer,
  isValidAssetKey,
  isValidPaperId,
  saveAssetBuffer,
} from '../server/blobStorage.ts';

const MAX_RAW_BYTES = Math.floor(4.0 * 1024 * 1024);

export const config = {
  api: {
    bodyParser: false,
  },
};

function sendJson(res: ServerResponse, status: number, payload: unknown) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(payload));
}

async function readRawBody(req: IncomingMessage & { body?: unknown }): Promise<Buffer> {
  if (Buffer.isBuffer(req.body)) {
    if (req.body.length > MAX_RAW_BYTES) throw new Error('PAYLOAD_TOO_LARGE');
    return req.body;
  }
  if (req.body instanceof Uint8Array) {
    if (req.body.byteLength > MAX_RAW_BYTES) throw new Error('PAYLOAD_TOO_LARGE');
    return Buffer.from(req.body);
  }
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > MAX_RAW_BYTES) {
      throw new Error('PAYLOAD_TOO_LARGE');
    }
    chunks.push(buf);
  }
  return Buffer.concat(chunks);
}

function getQuery(req: IncomingMessage): URLSearchParams {
  const url = new URL(req.url ?? '/', 'http://localhost');
  return url.searchParams;
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  const params = getQuery(req);

  if (req.method === 'GET') {
    const key = params.get('key') ?? '';
    if (!isValidAssetKey(key)) {
      sendJson(res, 400, { error: 'Invalid asset key.' });
      return;
    }
    try {
      const asset = await getAssetBuffer(key);
      if (!asset) {
        sendJson(res, 404, { error: 'Asset not found.' });
        return;
      }
      const lowerMime = asset.mimeType.toLowerCase();
      const isHtmlLike =
        lowerMime.includes('html') ||
        lowerMime.includes('javascript') ||
        lowerMime.includes('xml') && !lowerMime.includes('svg');
      res.statusCode = 200;
      res.setHeader('Content-Type', asset.mimeType || 'application/octet-stream');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Security-Policy', 'sandbox');
      res.setHeader('Cache-Control', 'private, max-age=300');
      if (isHtmlLike) {
        res.setHeader('Content-Disposition', 'attachment');
      }
      res.end(asset.data);
    } catch (err) {
      console.error('GET /api/assets failed:', err instanceof Error ? err.message : err);
      sendJson(res, 500, { error: 'Unable to load asset.' });
    }
    return;
  }

  if (req.method === 'POST') {
    const paperId = params.get('paperId') ?? '';
    const fileId = params.get('fileId') ?? '';
    const name = params.get('name') ?? '';
    const mimeType = (req.headers['content-type'] as string | undefined) || params.get('mimeType') || 'application/octet-stream';

    if (!isValidPaperId(paperId) || !isValidPaperId(fileId) || !name.trim()) {
      sendJson(res, 400, { error: 'Missing or invalid paperId, fileId, or filename.' });
      return;
    }

    try {
      const data = await readRawBody(req);
      const saved = await saveAssetBuffer({
        paperId,
        fileId,
        filename: name,
        mimeType: mimeType.split(';')[0].trim(),
        data,
      });
      sendJson(res, 201, { asset: saved });
    } catch (err) {
      const code = err instanceof Error ? err.message : '';
      if (code === 'PAYLOAD_TOO_LARGE') {
        sendJson(res, 413, { error: 'Asset exceeds the 4 MB per-file upload limit.' });
        return;
      }
      if (code === 'EMPTY_ASSET' || code.startsWith('INVALID_')) {
        sendJson(res, 400, { error: 'Invalid asset payload.' });
        return;
      }
      console.error('POST /api/assets failed:', code || err);
      sendJson(res, 500, { error: 'Unable to store asset in Vercel Blob.' });
    }
    return;
  }

  if (req.method === 'DELETE') {
    const key = params.get('key') ?? '';
    if (!isValidAssetKey(key)) {
      sendJson(res, 400, { error: 'Invalid asset key.' });
      return;
    }
    try {
      const deleted = await deleteAssetBuffer(key);
      sendJson(res, 200, { deleted, key });
    } catch (err) {
      console.error('DELETE /api/assets failed:', err instanceof Error ? err.message : err);
      sendJson(res, 500, { error: 'Unable to delete asset.' });
    }
    return;
  }

  sendJson(res, 405, { error: 'Method not allowed.' });
}
