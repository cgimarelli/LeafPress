import fs from 'node:fs/promises';
import path from 'node:path';
import { del, head, list, put } from '@vercel/blob';
import type { PaperFile, PaperProject, PaperSummary, StorageStatus } from '../src/types.ts';

const PAPER_PREFIX = 'leafpress/papers/';
const SAFE_ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;
const MAX_FILES = 50;
const MAX_FILE_BYTES = 512 * 1024;
const DATA_DIR = path.resolve(process.cwd(), '.data');
const LOCAL_STORE_PATH = path.resolve(DATA_DIR, 'papers.json');

function assertConfinedDataPath(target: string): string {
  const resolved = path.resolve(target);
  if (!resolved.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Invalid storage path');
  }
  return resolved;
}

export function getBlobTokenInfo(): { token: string; envVar: string } | null {
  const direct = process.env.BLOB_READ_WRITE_TOKEN?.trim();
  if (direct) {
    return { token: direct, envVar: 'BLOB_READ_WRITE_TOKEN' };
  }
  // Support custom Vercel Blob store prefixes (e.g. LEAFPRESS_READ_WRITE_TOKEN)
  for (const [key, raw] of Object.entries(process.env)) {
    const val = raw?.trim();
    if (!val) continue;
    if (
      (key.endsWith('_READ_WRITE_TOKEN') || key.endsWith('_BLOB_TOKEN')) &&
      val.startsWith('vercel_blob_rw_')
    ) {
      return { token: val, envVar: key };
    }
  }
  return null;
}

export function getBlobToken(): string | undefined {
  return getBlobTokenInfo()?.token;
}

export function getStorageStatus(): StorageStatus {
  const info = getBlobTokenInfo();
  const environment = process.env.VERCEL_ENV || (process.env.VERCEL ? 'vercel' : 'local');
  if (info) {
    return {
      mode: 'vercel-blob',
      configured: true,
      label: 'Vercel Blob connected',
      tokenEnvVar: info.envVar,
      environment,
    };
  }
  return {
    mode: 'local',
    configured: false,
    label: 'Local workspace storage',
    environment,
  };
}

export function isValidPaperId(id: string): boolean {
  return typeof id === 'string' && SAFE_ID_RE.test(id);
}

export function isSafeFileName(name: string): boolean {
  if (typeof name !== 'string') return false;
  const trimmed = name.trim();
  if (!trimmed || trimmed.length > 180) return false;
  if (
    trimmed.startsWith('/') ||
    trimmed.endsWith('/') ||
    trimmed.includes('//') ||
    trimmed.includes('..') ||
    trimmed.includes('\\') ||
    trimmed.includes('\0')
  ) {
    return false;
  }
  return trimmed.split('/').every((seg) => seg.length > 0 && /^[a-zA-Z0-9._ -]+$/.test(seg));
}

function estimateWordCount(paper: PaperProject): number {
  const main = paper.files.find((f) => f.name === paper.mainFile) ?? paper.files[0];
  if (!main) return 0;
  return main.content
    .replace(/%.*$/gm, '')
    .replace(/\\[a-zA-Z]+\*?/g, ' ')
    .replace(/[{}$\\]/g, ' ')
    .split(/\s+/)
    .filter(Boolean).length;
}

function toSummary(paper: PaperProject): PaperSummary {
  return {
    id: paper.id,
    title: paper.title,
    description: paper.description,
    mainFile: paper.mainFile,
    fileCount: paper.files.length,
    wordCount: estimateWordCount(paper),
    createdAt: paper.createdAt,
    updatedAt: paper.updatedAt,
    blobUrl: paper.blobUrl,
  };
}

export function validatePaperInput(input: unknown): { ok: true; data: PaperProject } | { ok: false; error: string } {
  if (!input || typeof input !== 'object') {
    return { ok: false, error: 'Paper payload must be a JSON object.' };
  }
  const obj = input as Record<string, unknown>;
  const rawId = typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : `paper-${Date.now().toString(36)}`;
  if (!isValidPaperId(rawId)) {
    return { ok: false, error: 'Paper ID may only contain letters, numbers, hyphens, and underscores.' };
  }

  const title = typeof obj.title === 'string' ? obj.title.trim() : '';
  if (!title) {
    return { ok: false, error: 'Paper title is required.' };
  }
  if (title.length > 160) {
    return { ok: false, error: 'Paper title must be 160 characters or fewer.' };
  }

  const description = typeof obj.description === 'string' ? obj.description.trim().slice(0, 400) : '';

  if (!Array.isArray(obj.files) || obj.files.length === 0) {
    return { ok: false, error: 'A paper must contain at least one file.' };
  }
  if (obj.files.length > MAX_FILES) {
    return { ok: false, error: `A paper may contain at most ${MAX_FILES} files.` };
  }

  const now = new Date().toISOString();
  const seenNames = new Set<string>();
  const files: PaperFile[] = [];

  for (let i = 0; i < obj.files.length; i++) {
    const rawFile = obj.files[i];
    if (!rawFile || typeof rawFile !== 'object') {
      return { ok: false, error: `File entry #${i + 1} is invalid.` };
    }
    const f = rawFile as Record<string, unknown>;
    const name = typeof f.name === 'string' ? f.name.trim() : '';
    if (!isSafeFileName(name)) {
      return { ok: false, error: `Invalid filename "${name || `entry ${i + 1}`}".` };
    }
    if (seenNames.has(name)) {
      return { ok: false, error: `Duplicate filename "${name}".` };
    }
    seenNames.add(name);

    const content = typeof f.content === 'string' ? f.content : '';
    if (Buffer.byteLength(content, 'utf8') > MAX_FILE_BYTES) {
      return { ok: false, error: `File "${name}" exceeds the 512 KB size limit.` };
    }

    const language: PaperFile['language'] =
      f.language === 'bib' || name.endsWith('.bib')
        ? 'bib'
        : f.language === 'text' || name.endsWith('.txt')
        ? 'text'
        : 'latex';

    const fileId = typeof f.id === 'string' && isValidPaperId(f.id) ? f.id : `${rawId}-f${i + 1}`;
    files.push({
      id: fileId,
      name,
      content,
      language,
      updatedAt: typeof f.updatedAt === 'string' ? f.updatedAt : now,
    });
  }

  const rawMain = typeof obj.mainFile === 'string' ? obj.mainFile.trim() : files[0].name;
  const mainFile = seenNames.has(rawMain) ? rawMain : files[0].name;

  const folders: string[] = [];
  if (Array.isArray(obj.folders)) {
    const seenFolders = new Set<string>();
    for (const rawFolder of obj.folders) {
      if (typeof rawFolder !== 'string') continue;
      const fTrim = rawFolder.trim().replace(/^\/+|\/+$/g, '');
      if (fTrim && isSafeFileName(fTrim) && !seenFolders.has(fTrim)) {
        seenFolders.add(fTrim);
        folders.push(fTrim);
      }
    }
  }

  return {
    ok: true,
    data: {
      id: rawId,
      title,
      description,
      mainFile,
      files,
      ...(folders.length > 0 ? { folders } : {}),
      createdAt: typeof obj.createdAt === 'string' ? obj.createdAt : now,
      updatedAt: now,
    },
  };
}

async function readLocalStore(): Promise<Record<string, PaperProject>> {
  try {
    const safePath = assertConfinedDataPath(LOCAL_STORE_PATH);
    const raw = await fs.readFile(safePath, 'utf8');
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, PaperProject>;
    }
    return {};
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === 'ENOENT') return {};
    throw err;
  }
}

async function writeLocalStore(store: Record<string, PaperProject>): Promise<void> {
  const safePath = assertConfinedDataPath(LOCAL_STORE_PATH);
  await fs.mkdir(DATA_DIR, { recursive: true });
  const tempPath = assertConfinedDataPath(path.resolve(DATA_DIR, `papers.${Date.now()}.tmp`));
  await fs.writeFile(tempPath, JSON.stringify(store, null, 2), 'utf8');
  await fs.rename(tempPath, safePath);
}

export async function listPapers(): Promise<PaperSummary[]> {
  const token = getBlobToken();
  if (token) {
    const result = await list({ prefix: PAPER_PREFIX, token });
    const summaries: PaperSummary[] = [];
    for (const blob of result.blobs) {
      try {
        const res = await fetch(blob.url);
        if (!res.ok) continue;
        const paper = (await res.json()) as PaperProject;
        if (paper && isValidPaperId(paper.id)) {
          paper.blobUrl = blob.url;
          summaries.push(toSummary(paper));
        }
      } catch {
        // Skip unreadable blob entries without failing the list call
      }
    }
    return summaries.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  const store = await readLocalStore();
  return Object.values(store)
    .map(toSummary)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function getPaperById(id: string): Promise<PaperProject | null> {
  if (!isValidPaperId(id)) return null;
  const token = getBlobToken();

  if (token) {
    const pathname = `${PAPER_PREFIX}${id}.json`;
    try {
      const meta = await head(pathname, { token });
      const res = await fetch(meta.url);
      if (!res.ok) return null;
      const paper = (await res.json()) as PaperProject;
      paper.blobUrl = meta.url;
      paper.storageKey = pathname;
      return paper;
    } catch {
      return null;
    }
  }

  const store = await readLocalStore();
  return store[id] ?? null;
}

export async function savePaper(paper: PaperProject): Promise<PaperProject> {
  const token = getBlobToken();
  const now = new Date().toISOString();
  const record: PaperProject = { ...paper, updatedAt: now };

  if (token) {
    const pathname = `${PAPER_PREFIX}${record.id}.json`;
    const access = process.env.BLOB_ACCESS === 'private' ? 'private' : 'public';
    const blob = await put(pathname, JSON.stringify(record, null, 2), {
      access,
      contentType: 'application/json',
      addRandomSuffix: false,
      allowOverwrite: true,
      token,
    });
    return {
      ...record,
      storageKey: pathname,
      blobUrl: blob.url,
    };
  }

  const store = await readLocalStore();
  const existing = store[record.id];
  const saved: PaperProject = {
    ...record,
    createdAt: existing?.createdAt ?? record.createdAt ?? now,
    storageKey: `local:${record.id}`,
  };
  store[record.id] = saved;
  await writeLocalStore(store);
  return saved;
}

export async function deletePaper(id: string): Promise<boolean> {
  if (!isValidPaperId(id)) return false;
  const token = getBlobToken();

  if (token) {
    const pathname = `${PAPER_PREFIX}${id}.json`;
    try {
      await del(pathname, { token });
      return true;
    } catch {
      return false;
    }
  }

  const store = await readLocalStore();
  if (!Object.prototype.hasOwnProperty.call(store, id)) {
    return false;
  }
  delete store[id];
  await writeLocalStore(store);
  return true;
}
