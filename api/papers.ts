import type { IncomingMessage, ServerResponse } from 'node:http';
import { getStorageStatus, listPapers, savePaper, validatePaperInput } from '../server/blobStorage.ts';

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

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  if (req.method === 'GET') {
    try {
      const papers = await listPapers();
      sendJson(res, 200, { papers, storage: getStorageStatus() });
    } catch (err) {
      console.error('GET /api/papers failed:', err instanceof Error ? err.message : err);
      sendJson(res, 500, { error: 'Unable to load saved papers.' });
    }
    return;
  }

  if (req.method === 'POST') {
    try {
      const body = await readJsonBody(req);
      const validation = validatePaperInput(body);
      if (!validation.ok) {
        sendJson(res, 400, { error: validation.error });
        return;
      }
      const saved = await savePaper(validation.data);
      sendJson(res, 201, { paper: saved, storage: getStorageStatus() });
    } catch (err) {
      if ((err as Error).message === 'PAYLOAD_TOO_LARGE') {
        sendJson(res, 413, { error: 'Payload exceeds 2 MB limit.' });
        return;
      }
      console.error('POST /api/papers failed:', err instanceof Error ? err.message : err);
      sendJson(res, 500, { error: 'Unable to save paper to storage.' });
    }
    return;
  }

  sendJson(res, 405, { error: 'Method not allowed.' });
}
