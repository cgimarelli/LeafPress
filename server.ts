import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import {
  deleteAssetBuffer,
  deletePaper,
  getAssetBuffer,
  getPaperById,
  getStorageStatus,
  isValidAssetKey,
  isValidPaperId,
  listPapers,
  saveAssetBuffer,
  savePaper,
  validatePaperInput,
} from './server/blobStorage.ts';

const PORT = Number(process.env.PORT) || 3000;
const app = express();

app.use('/api/assets', express.raw({ type: '*/*', limit: '4mb' }));
app.use(express.json({ limit: '4mb' }));

// Disable caching for API responses so saved paper state is always fresh
app.use('/api', (_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  next();
});

app.get('/api/storage-status', (_req, res) => {
  res.json(getStorageStatus());
});

app.get('/api/assets', async (req, res) => {
  const key = typeof req.query.key === 'string' ? req.query.key : '';
  if (!isValidAssetKey(key)) {
    res.status(400).json({ error: 'Invalid asset key.' });
    return;
  }
  try {
    const asset = await getAssetBuffer(key);
    if (!asset) {
      res.status(404).json({ error: 'Asset not found.' });
      return;
    }
    const lowerMime = asset.mimeType.toLowerCase();
    const isHtmlLike =
      lowerMime.includes('html') ||
      lowerMime.includes('javascript') ||
      (lowerMime.includes('xml') && !lowerMime.includes('svg'));
    res.setHeader('Content-Type', asset.mimeType || 'application/octet-stream');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', 'sandbox');
    res.setHeader('Cache-Control', 'private, max-age=300');
    if (isHtmlLike) {
      res.setHeader('Content-Disposition', 'attachment');
    }
    res.status(200).send(asset.data);
  } catch (err) {
    console.error('Failed to load asset:', err);
    res.status(500).json({ error: 'Unable to load asset.' });
  }
});

app.post('/api/assets', async (req, res) => {
  const paperId = typeof req.query.paperId === 'string' ? req.query.paperId : '';
  const fileId = typeof req.query.fileId === 'string' ? req.query.fileId : '';
  const name = typeof req.query.name === 'string' ? req.query.name : '';
  const rawCt = typeof req.headers['content-type'] === 'string' ? req.headers['content-type'] : '';
  const mimeType = (rawCt.split(';')[0] || (typeof req.query.mimeType === 'string' ? req.query.mimeType : '') || 'application/octet-stream').trim();

  if (!isValidPaperId(paperId) || !isValidPaperId(fileId) || !name.trim()) {
    res.status(400).json({ error: 'Missing or invalid paperId, fileId, or filename.' });
    return;
  }

  const data = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
  try {
    const saved = await saveAssetBuffer({
      paperId,
      fileId,
      filename: name,
      mimeType,
      data,
    });
    res.status(201).json({ asset: saved });
  } catch (err) {
    const code = err instanceof Error ? err.message : '';
    if (code === 'PAYLOAD_TOO_LARGE') {
      res.status(413).json({ error: 'Asset exceeds the 4 MB per-file upload limit.' });
      return;
    }
    if (code === 'EMPTY_ASSET' || code.startsWith('INVALID_')) {
      res.status(400).json({ error: 'Invalid asset payload.' });
      return;
    }
    console.error('Failed to store asset:', err);
    res.status(500).json({ error: 'Unable to store asset.' });
  }
});

app.delete('/api/assets', async (req, res) => {
  const key = typeof req.query.key === 'string' ? req.query.key : '';
  if (!isValidAssetKey(key)) {
    res.status(400).json({ error: 'Invalid asset key.' });
    return;
  }
  try {
    const deleted = await deleteAssetBuffer(key);
    res.json({ deleted, key });
  } catch (err) {
    console.error('Failed to delete asset:', err);
    res.status(500).json({ error: 'Unable to delete asset.' });
  }
});

app.get('/api/papers', async (_req, res) => {
  try {
    const papers = await listPapers();
    res.json({ papers, storage: getStorageStatus() });
  } catch (err) {
    console.error('Failed to list papers:', err);
    res.status(500).json({ error: 'Unable to load saved papers.' });
  }
});

app.get('/api/papers/:id', async (req, res) => {
  const { id } = req.params;
  if (!isValidPaperId(id)) {
    res.status(400).json({ error: 'Invalid paper ID.' });
    return;
  }
  try {
    const paper = await getPaperById(id);
    if (!paper) {
      res.status(404).json({ error: 'Paper not found.' });
      return;
    }
    res.json({ paper });
  } catch (err) {
    console.error('Failed to load paper:', err);
    res.status(500).json({ error: 'Unable to load the requested paper.' });
  }
});

app.post('/api/papers', async (req, res) => {
  const validation = validatePaperInput(req.body);
  if (!validation.ok) {
    res.status(400).json({ error: validation.error });
    return;
  }
  try {
    const saved = await savePaper(validation.data);
    res.status(201).json({ paper: saved, storage: getStorageStatus() });
  } catch (err) {
    console.error('Failed to save paper:', err);
    res.status(500).json({ error: 'Unable to save paper to storage.' });
  }
});

app.put('/api/papers/:id', async (req, res) => {
  const { id } = req.params;
  if (!isValidPaperId(id)) {
    res.status(400).json({ error: 'Invalid paper ID.' });
    return;
  }
  const validation = validatePaperInput({ ...(req.body ?? {}), id });
  if (!validation.ok) {
    res.status(400).json({ error: validation.error });
    return;
  }
  try {
    const saved = await savePaper(validation.data);
    res.json({ paper: saved, storage: getStorageStatus() });
  } catch (err) {
    console.error('Failed to update paper:', err);
    res.status(500).json({ error: 'Unable to update paper in storage.' });
  }
});

app.delete('/api/papers/:id', async (req, res) => {
  const { id } = req.params;
  if (!isValidPaperId(id)) {
    res.status(400).json({ error: 'Invalid paper ID.' });
    return;
  }
  try {
    const deleted = await deletePaper(id);
    if (!deleted) {
      res.status(404).json({ error: 'Paper not found.' });
      return;
    }
    res.json({ deleted: true, id });
  } catch (err) {
    console.error('Failed to delete paper:', err);
    res.status(500).json({ error: 'Unable to delete paper from storage.' });
  }
});

async function startServer() {
  const distPath = path.resolve(process.cwd(), 'dist');
  const isProd = process.env.NODE_ENV === 'production' && fs.existsSync(distPath);

  if (isProd) {
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ error: 'API route not found.' });
        return;
      }
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`LeafPress server running on http://localhost:${PORT} (${getStorageStatus().mode})`);
  });
}

startServer().catch((err) => {
  console.error('Server failed to start:', err);
  process.exit(1);
});
