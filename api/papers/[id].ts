import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  deletePaper,
  getPaperById,
  getStorageStatus,
  isValidPaperId,
  savePaper,
  validatePaperInput,
} from '../../server/blobStorage.ts';

function sendJson(res: ServerResponse, status: number, payload: unknown) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(payload));
}

async function readJsonBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > 4.2 * 1024 * 1024) {
      throw new Error('PAYLOAD_TOO_LARGE');
    }
    chunks.push(buf);
  }
  const text = Buffer.concat(chunks).toString('utf8');
  return text ? JSON.parse(text) : {};
}

function extractId(req: IncomingMessage & { query?: Record<string, string | string[]> }): string {
  const q = req.query?.id;
  if (typeof q === 'string') return q;
  if (Array.isArray(q) && q[0]) return q[0];
  const url = new URL(req.url ?? '/', 'http://localhost');
  const segments = url.pathname.split('/').filter(Boolean);
  return segments[segments.length - 1] ?? '';
}

export default async function handler(req: IncomingMessage & { query?: Record<string, string | string[]> }, res: ServerResponse) {
  const id = extractId(req);
  if (!isValidPaperId(id)) {
    sendJson(res, 400, { error: 'Invalid paper ID.' });
    return;
  }

  if (req.method === 'GET') {
    try {
      const paper = await getPaperById(id);
      if (!paper) {
        sendJson(res, 404, { error: 'Paper not found.' });
        return;
      }
      sendJson(res, 200, { paper });
    } catch (err) {
      console.error('GET /api/papers/[id] failed:', err instanceof Error ? err.message : err);
      sendJson(res, 500, { error: 'Unable to load the requested paper.' });
    }
    return;
  }

  if (req.method === 'PUT') {
    try {
      const body = await readJsonBody(req);
      const validation = validatePaperInput({ ...(body as Record<string, unknown>), id });
      if (!validation.ok) {
        sendJson(res, 400, { error: validation.error });
        return;
      }
      const saved = await savePaper(validation.data);
      sendJson(res, 200, { paper: saved, storage: getStorageStatus() });
    } catch (err) {
      console.error('PUT /api/papers/[id] failed:', err instanceof Error ? err.message : err);
      sendJson(res, 500, { error: 'Unable to update paper.' });
    }
    return;
  }

  if (req.method === 'DELETE') {
    try {
      const deleted = await deletePaper(id);
      if (!deleted) {
        sendJson(res, 404, { error: 'Paper not found.' });
        return;
      }
      sendJson(res, 200, { deleted: true, id });
    } catch (err) {
      console.error('DELETE /api/papers/[id] failed:', err instanceof Error ? err.message : err);
      sendJson(res, 500, { error: 'Unable to delete paper.' });
    }
    return;
  }

  sendJson(res, 405, { error: 'Method not allowed.' });
}
