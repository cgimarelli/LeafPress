import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import {
  deletePaper,
  getPaperById,
  getStorageStatus,
  isValidPaperId,
  listPapers,
  savePaper,
  validatePaperInput,
} from './server/blobStorage.ts';

const PORT = Number(process.env.PORT) || 3000;
const app = express();

app.use(express.json({ limit: '2mb' }));

// Disable caching for API responses so saved paper state is always fresh
app.use('/api', (_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  next();
});

app.get('/api/storage-status', (_req, res) => {
  res.json(getStorageStatus());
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
