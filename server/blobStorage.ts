import fs from 'node:fs/promises';
import path from 'node:path';
import { del, get, head, list, put } from '@vercel/blob';
import type { PaperFile, PaperProject, PaperSummary, StorageStatus } from '../src/types.ts';

const PAPER_PREFIX = 'leafpress/papers/';
const SAFE_ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;
const MAX_FILES = 50;
const MAX_FILE_BYTES = Math.floor(2.6 * 1024 * 1024);
const MAX_ASSET_BYTES = Math.floor(4.0 * 1024 * 1024);
const DATA_DIR = path.resolve(process.cwd(), '.data');
const LOCAL_STORE_PATH = path.resolve(DATA_DIR, 'papers.json');
const LOCAL_ASSETS_DIR = path.resolve(DATA_DIR, 'assets');

// Remember whether the connected Vercel Blob store is public or private
// so uploads/reads don't waste a full round-trip (and double-upload big PNGs) each time.
let cachedBlobAccess: 'public' | 'private' | null = null;

function preferredBlobAccess(): 'public' | 'private' {
  if (process.env.BLOB_ACCESS === 'private') return 'private';
  if (process.env.BLOB_ACCESS === 'public') return 'public';
  return cachedBlobAccess ?? 'public';
}

function noteBlobUrlAccess(url: string | undefined) {
  if (!url || process.env.BLOB_ACCESS) return;
  if (url.includes('.private.blob.vercel-storage.com')) {
    cachedBlobAccess = 'private';
  } else if (url.includes('.public.blob.vercel-storage.com')) {
    cachedBlobAccess = 'public';
  }
}

export function getCachedBlobAccess(): 'public' | 'private' | null {
  return cachedBlobAccess;
}

export function resetCachedBlobAccess(): void {
  cachedBlobAccess = null;
}

function isAccessMismatchError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return /private|public|access/i.test(msg);
}

function assertConfinedDataPath(target: string): string {
  const resolved = path.resolve(target);
  if (!resolved.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Invalid storage path');
  }
  return resolved;
}

export type BlobAuthInfo =
  | { mode: 'oidc'; storeId: string; envVar: string }
  | { mode: 'token'; token: string; envVar: string };

export function getBlobStoreIdInfo(): { storeId: string; envVar: string } | null {
  const direct = process.env.BLOB_STORE_ID?.trim();
  if (direct) {
    return { storeId: direct, envVar: 'BLOB_STORE_ID' };
  }
  // Support custom Vercel Blob store prefixes (e.g. LEAFPRESS_STORE_ID)
  for (const [key, raw] of Object.entries(process.env)) {
    const val = raw?.trim();
    if (!val) continue;
    if (key.endsWith('_STORE_ID') && val.startsWith('store_')) {
      return { storeId: val, envVar: key };
    }
  }
  return null;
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

export function getBlobAuthInfo(): BlobAuthInfo | null {
  const storeInfo = getBlobStoreIdInfo();
  if (
    storeInfo &&
    (process.env.VERCEL || process.env.VERCEL_ENV || process.env.VERCEL_OIDC_TOKEN?.trim())
  ) {
    return { mode: 'oidc', storeId: storeInfo.storeId, envVar: storeInfo.envVar };
  }
  const tokenInfo = getBlobTokenInfo();
  if (tokenInfo) {
    return { mode: 'token', token: tokenInfo.token, envVar: tokenInfo.envVar };
  }
  return null;
}

function blobAuthOptions(auth: BlobAuthInfo): { token?: string; storeId?: string } {
  return auth.mode === 'oidc' ? { storeId: auth.storeId } : { token: auth.token };
}

export function getBlobToken(): string | undefined {
  return getBlobTokenInfo()?.token;
}

export function getStorageStatus(): StorageStatus {
  const auth = getBlobAuthInfo();
  const environment = process.env.VERCEL_ENV || (process.env.VERCEL ? 'vercel' : 'local');
  if (auth) {
    return {
      mode: 'vercel-blob',
      configured: true,
      label: 'Vercel Blob connected',
      tokenEnvVar: auth.envVar,
      authMode: auth.mode,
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

export function isValidAssetKey(key: string): boolean {
  if (typeof key !== 'string') return false;
  const trimmed = key.trim();
  if (!trimmed.startsWith(PAPER_PREFIX) || trimmed.length > 260) return false;
  if (
    trimmed.includes('..') ||
    trimmed.includes('\\') ||
    trimmed.includes('\0') ||
    trimmed.includes('//') ||
    trimmed.endsWith('/')
  ) {
    return false;
  }
  const parts = trimmed.split('/');
  // leafpress / papers / <paperId> / assets / <filename>
  return (
    parts.length === 5 &&
    parts[0] === 'leafpress' &&
    parts[1] === 'papers' &&
    isValidPaperId(parts[2]) &&
    parts[3] === 'assets' &&
    /^[a-zA-Z0-9._-]+$/.test(parts[4])
  );
}

export function isSafeAssetUrl(url: string): boolean {
  if (typeof url !== 'string') return false;
  if (!url.startsWith('/api/assets?key=')) return false;
  try {
    const parsed = new URL(url, 'http://localhost');
    const key = parsed.searchParams.get('key') ?? '';
    return isValidAssetKey(key);
  } catch {
    return false;
  }
}

export function buildAssetUrl(storageKey: string): string {
  return `/api/assets?key=${encodeURIComponent(storageKey)}`;
}

function estimateWordCount(paper: PaperProject): number {
  const main =
    paper.files.find((f) => f.name === paper.mainFile && f.language !== 'image' && f.language !== 'binary') ??
    paper.files.find((f) => f.language !== 'image' && f.language !== 'binary');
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
      return { ok: false, error: `File "${name}" exceeds the 2 MB upload size limit for a single snapshot.` };
    }

    const lowerName = name.toLowerCase();
    const isImgExt = /\.(png|jpe?g|gif|webp|svg|bmp|avif|ico|tiff?)$/.test(lowerName);
    const language: PaperFile['language'] =
      f.language === 'image' || isImgExt
        ? 'image'
        : f.language === 'binary'
        ? 'binary'
        : f.language === 'bib' || lowerName.endsWith('.bib')
        ? 'bib'
        : f.language === 'text' || lowerName.endsWith('.txt')
        ? 'text'
        : 'latex';

    const encoding: PaperFile['encoding'] | undefined =
      f.encoding === 'base64' ? 'base64' : f.encoding === 'utf8' ? 'utf8' : undefined;
    const mimeType =
      typeof f.mimeType === 'string' && f.mimeType.trim()
        ? f.mimeType.trim().slice(0, 120)
        : undefined;
    const sizeBytes =
      typeof f.sizeBytes === 'number' && Number.isFinite(f.sizeBytes) && f.sizeBytes >= 0
        ? Math.round(f.sizeBytes)
        : undefined;

    const storageKey =
      typeof f.storageKey === 'string' && isValidAssetKey(f.storageKey) ? f.storageKey.trim() : undefined;
    const assetUrl =
      typeof f.assetUrl === 'string' && isSafeAssetUrl(f.assetUrl)
        ? f.assetUrl.trim()
        : storageKey
        ? buildAssetUrl(storageKey)
        : undefined;

    const fileId = typeof f.id === 'string' && isValidPaperId(f.id) ? f.id : `${rawId}-f${i + 1}`;
    files.push({
      id: fileId,
      name,
      content,
      language,
      ...(encoding ? { encoding } : {}),
      ...(mimeType ? { mimeType } : {}),
      ...(sizeBytes !== undefined ? { sizeBytes } : {}),
      ...(storageKey ? { storageKey } : {}),
      ...(assetUrl ? { assetUrl } : {}),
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

async function readBlobJson(
  pathname: string,
  url: string,
  auth: BlobAuthInfo
): Promise<PaperProject | null> {
  noteBlobUrlAccess(url);
  const access = preferredBlobAccess();
  const authOpts = blobAuthOptions(auth);
  try {
    const result = await get(pathname, { access, useCache: false, ...authOpts });
    if (result && result.statusCode === 200) {
      if (!process.env.BLOB_ACCESS) cachedBlobAccess = access;
      const text = await new Response(result.stream).text();
      return JSON.parse(text) as PaperProject;
    }
  } catch (err) {
    if (!process.env.BLOB_ACCESS && isAccessMismatchError(err)) {
      const altAccess: 'public' | 'private' = access === 'private' ? 'public' : 'private';
      try {
        const result = await get(pathname, { access: altAccess, useCache: false, ...authOpts });
        if (result && result.statusCode === 200) {
          cachedBlobAccess = altAccess;
          const text = await new Response(result.stream).text();
          return JSON.parse(text) as PaperProject;
        }
      } catch {
        // Fall back to direct fetch below for public stores
      }
    }
  }
  const res = await fetch(url, { headers: { 'Cache-Control': 'no-cache' } });
  if (!res.ok) return null;
  return (await res.json()) as PaperProject;
}

export function isPaperSnapshotBlobPath(pathname: string): boolean {
  if (typeof pathname !== 'string') return false;
  if (!pathname.startsWith(PAPER_PREFIX) || !pathname.endsWith('.json')) return false;
  const rest = pathname.slice(PAPER_PREFIX.length);
  return !rest.includes('/') && isValidPaperId(rest.slice(0, -5));
}

export async function listPapers(): Promise<PaperSummary[]> {
  const auth = getBlobAuthInfo();
  if (auth) {
    const result = await list({ prefix: PAPER_PREFIX, ...blobAuthOptions(auth) });
    const summaries: PaperSummary[] = [];
    for (const blob of result.blobs) {
      // Never download or JSON.parse uploaded image/binary files under .../assets/
      if (!isPaperSnapshotBlobPath(blob.pathname)) continue;
      noteBlobUrlAccess(blob.url);
      try {
        const paper = await readBlobJson(blob.pathname, blob.url, auth);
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

export function parseAssetBlobKey(
  storageKey: string
): { paperId: string; fileId: string; filename: string } | null {
  if (!isValidAssetKey(storageKey)) return null;
  const parts = storageKey.split('/');
  const paperId = parts[2];
  const leaf = parts[4];
  // Match our generated IDs like "file-my01vfyr-r5ar-fig1_plot.png" first
  const genMatch = leaf.match(/^(file-[a-z0-9]+-[a-z0-9]+)-(.+)$/i);
  if (genMatch) {
    return { paperId, fileId: genMatch[1], filename: genMatch[2] };
  }
  const idx = leaf.indexOf('-');
  if (idx > 0 && idx < leaf.length - 1) {
    const candidateId = leaf.slice(0, idx);
    if (isValidPaperId(candidateId)) {
      return { paperId, fileId: candidateId, filename: leaf.slice(idx + 1) };
    }
  }
  return {
    paperId,
    fileId: `file-${leaf.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24) || 'asset'}`,
    filename: leaf,
  };
}

function inferAssetMeta(filename: string): { language: PaperFile['language']; mimeType: string } {
  const dot = filename.lastIndexOf('.');
  const ext = dot !== -1 ? filename.slice(dot + 1).toLowerCase() : '';
  const imageMimes: Record<string, string> = {
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    gif: 'image/gif',
    webp: 'image/webp',
    svg: 'image/svg+xml',
    bmp: 'image/bmp',
    avif: 'image/avif',
    ico: 'image/x-icon',
    tif: 'image/tiff',
    tiff: 'image/tiff',
  };
  if (imageMimes[ext]) return { language: 'image', mimeType: imageMimes[ext] };
  if (ext === 'pdf') return { language: 'binary', mimeType: 'application/pdf' };
  return { language: 'binary', mimeType: 'application/octet-stream' };
}

function findReferencedAssetFolder(
  files: PaperFile[],
  filename: string
): string | null {
  const lower = filename.toLowerCase();
  const stem = lower.replace(/\.[^.]+$/, '');
  const stripped = lower.replace(/^\d+[-_]+/, '');
  const strippedStem = stem.replace(/^\d+[-_]+/, '');

  for (const f of files) {
    if (f.language !== 'latex' || !f.content) continue;
    const matches = f.content.matchAll(/\\includegraphics(?:\[[^\]]*\])?\{([^}]+)\}/g);
    for (const m of matches) {
      const target = m[1].trim().replace(/^\.\//, '').replace(/\\/g, '/');
      const slash = target.lastIndexOf('/');
      if (slash === -1) continue;
      const dir = target.slice(0, slash);
      const base = target.slice(slash + 1).toLowerCase();
      const baseStem = base.replace(/\.[^.]+$/, '');
      const baseStripped = base.replace(/^\d+[-_]+/, '');
      const baseStrippedStem = baseStem.replace(/^\d+[-_]+/, '');
      if (
        base === lower ||
        baseStem === stem ||
        (stripped && baseStripped === stripped) ||
        (strippedStem && baseStrippedStem === strippedStem)
      ) {
        return dir;
      }
    }
  }
  return null;
}

export function reconcilePaperAssets(
  paper: PaperProject,
  assetBlobs: Array<{
    pathname: string;
    size?: number;
    uploadedAt?: string | Date;
    contentType?: string;
  }>
): PaperProject {
  if (!assetBlobs.length) return paper;

  const existingKeys = new Set(
    paper.files.map((f) => f.storageKey).filter((k): k is string => Boolean(k))
  );
  const existingNames = new Set(paper.files.map((f) => f.name.toLowerCase()));
  const existingIds = new Set(paper.files.map((f) => f.id));
  const figuresFolder =
    (paper.folders ?? []).find((fld) => fld.toLowerCase() === 'figures') ?? null;

  const recovered: PaperFile[] = [];
  for (const blob of assetBlobs) {
    if (existingKeys.has(blob.pathname)) continue;
    const parsed = parseAssetBlobKey(blob.pathname);
    if (!parsed || parsed.paperId !== paper.id) continue;

    const meta = inferAssetMeta(parsed.filename);
    const refFolder = findReferencedAssetFolder(paper.files, parsed.filename);
    const folder = refFolder ?? (meta.language === 'image' ? figuresFolder : null);
    const displayPath = folder ? `${folder}/${parsed.filename}` : parsed.filename;
    if (existingNames.has(displayPath.toLowerCase())) continue;

    const fileId = existingIds.has(parsed.fileId)
      ? `${parsed.fileId}-${recovered.length + 1}`
      : parsed.fileId;
    existingKeys.add(blob.pathname);
    existingNames.add(displayPath.toLowerCase());
    existingIds.add(fileId);

    const updatedAt =
      blob.uploadedAt instanceof Date
        ? blob.uploadedAt.toISOString()
        : typeof blob.uploadedAt === 'string'
        ? blob.uploadedAt
        : paper.updatedAt;

    recovered.push({
      id: fileId,
      name: displayPath,
      content: '',
      language: meta.language,
      encoding: 'base64',
      mimeType: blob.contentType || meta.mimeType,
      ...(typeof blob.size === 'number' && blob.size >= 0 ? { sizeBytes: blob.size } : {}),
      storageKey: blob.pathname,
      assetUrl: buildAssetUrl(blob.pathname),
      updatedAt,
    });
  }

  if (recovered.length === 0) return paper;
  recovered.sort((a, b) => a.name.localeCompare(b.name));
  return {
    ...paper,
    files: [...paper.files, ...recovered],
  };
}

export async function getPaperById(id: string): Promise<PaperProject | null> {
  if (!isValidPaperId(id)) return null;
  const auth = getBlobAuthInfo();

  if (auth) {
    const pathname = `${PAPER_PREFIX}${id}.json`;
    const authOpts = blobAuthOptions(auth);
    try {
      const meta = await head(pathname, authOpts);
      noteBlobUrlAccess(meta.url);
      const paper = await readBlobJson(pathname, meta.url, auth);
      if (!paper) return null;
      paper.blobUrl = meta.url;
      paper.storageKey = pathname;
      // Recover any asset blobs already uploaded under this paper's assets/ prefix
      try {
        const assetList = await list({ prefix: `${PAPER_PREFIX}${id}/assets/`, ...authOpts });
        if (assetList.blobs.length > 0) {
          return reconcilePaperAssets(
            paper,
            assetList.blobs.map((b) => ({
              pathname: b.pathname,
              size: b.size,
              uploadedAt: b.uploadedAt,
            }))
          );
        }
      } catch {
        // Non-fatal: still return the paper JSON even if asset listing fails
      }
      return paper;
    } catch {
      return null;
    }
  }

  const store = await readLocalStore();
  const paper = store[id] ?? null;
  if (!paper) return null;

  try {
    const localAssetsDir = assertConfinedDataPath(path.resolve(LOCAL_ASSETS_DIR, id));
    const entries = await fs.readdir(localAssetsDir);
    const localBlobs: Array<{ pathname: string; size?: number; contentType?: string; uploadedAt?: Date }> = [];
    for (const entry of entries) {
      if (entry.endsWith('.mime')) continue;
      const fullPath = assertConfinedDataPath(path.resolve(localAssetsDir, entry));
      const stat = await fs.stat(fullPath);
      if (!stat.isFile()) continue;
      let contentType: string | undefined;
      try {
        contentType = (await fs.readFile(`${fullPath}.mime`, 'utf8')).trim() || undefined;
      } catch {
        // Optional sidecar
      }
      localBlobs.push({
        pathname: `${PAPER_PREFIX}${id}/assets/${entry}`,
        size: stat.size,
        contentType,
        uploadedAt: stat.mtime,
      });
    }
    return reconcilePaperAssets(paper, localBlobs);
  } catch {
    return paper;
  }
}

export async function savePaper(paper: PaperProject): Promise<PaperProject> {
  const auth = getBlobAuthInfo();
  const now = new Date().toISOString();
  const record: PaperProject = { ...paper, updatedAt: now };

  if (auth) {
    const pathname = `${PAPER_PREFIX}${record.id}.json`;
    const authOpts = blobAuthOptions(auth);
    const access = preferredBlobAccess();
    const putOpts = {
      contentType: 'application/json',
      addRandomSuffix: false,
      allowOverwrite: true,
      ...authOpts,
    };
    const jsonPayload = JSON.stringify(record, null, 2);
    let blob;
    try {
      blob = await put(pathname, jsonPayload, { ...putOpts, access });
      if (!process.env.BLOB_ACCESS) cachedBlobAccess = access;
    } catch (err) {
      if (!process.env.BLOB_ACCESS && isAccessMismatchError(err)) {
        const altAccess: 'public' | 'private' = access === 'private' ? 'public' : 'private';
        blob = await put(pathname, jsonPayload, { ...putOpts, access: altAccess });
        cachedBlobAccess = altAccess;
      } else {
        throw err;
      }
    }
    noteBlobUrlAccess(blob.url);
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
  const auth = getBlobAuthInfo();

  if (auth) {
    const pathname = `${PAPER_PREFIX}${id}.json`;
    const authOpts = blobAuthOptions(auth);
    try {
      await del(pathname, authOpts);
      // Also remove any uploaded asset blobs belonging solely to this paper
      try {
        const assetPrefix = `${PAPER_PREFIX}${id}/assets/`;
        const assetList = await list({ prefix: assetPrefix, ...authOpts });
        if (assetList.blobs.length > 0) {
          await del(
            assetList.blobs.map((b) => b.url),
            authOpts
          );
        }
      } catch {
        // Non-fatal cleanup error; paper JSON is already removed
      }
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
  try {
    const localAssets = assertConfinedDataPath(path.resolve(LOCAL_ASSETS_DIR, id));
    await fs.rm(localAssets, { recursive: true, force: true });
  } catch {
    // Optional local asset folder cleanup
  }
  return true;
}

export interface StoredAssetResult {
  storageKey: string;
  assetUrl: string;
  blobUrl?: string;
  sizeBytes: number;
  mimeType: string;
}

function sanitizeAssetSegment(name: string): string {
  const base = path.posix.basename(name.replace(/\\/g, '/')).trim();
  const cleaned = base.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/\.+/g, '.').slice(0, 96);
  return cleaned && cleaned !== '.' && cleaned !== '..' ? cleaned : 'asset.bin';
}

export async function saveAssetBuffer(params: {
  paperId: string;
  fileId: string;
  filename: string;
  mimeType: string;
  data: Buffer;
}): Promise<StoredAssetResult> {
  const { paperId, fileId, filename, data } = params;
  if (!isValidPaperId(paperId)) {
    throw new Error('INVALID_PAPER_ID');
  }
  if (!isValidPaperId(fileId)) {
    throw new Error('INVALID_FILE_ID');
  }
  if (!Buffer.isBuffer(data) || data.length === 0) {
    throw new Error('EMPTY_ASSET');
  }
  if (data.length > MAX_ASSET_BYTES) {
    throw new Error('PAYLOAD_TOO_LARGE');
  }
  const safeBase = sanitizeAssetSegment(filename);
  const storageKey = `${PAPER_PREFIX}${paperId}/assets/${fileId}-${safeBase}`;
  if (!isValidAssetKey(storageKey)) {
    throw new Error('INVALID_ASSET_KEY');
  }
  const mimeType =
    typeof params.mimeType === 'string' && /^[a-zA-Z0-9!#$&^_.+-]+\/[a-zA-Z0-9!#$&^_.+-]+$/.test(params.mimeType.trim())
      ? params.mimeType.trim()
      : 'application/octet-stream';

  const auth = getBlobAuthInfo();
  if (auth) {
    const authOpts = blobAuthOptions(auth);
    // Probe access mode with a tiny metadata list when unknown so a 1.5MB+ image is never uploaded twice
    if (!process.env.BLOB_ACCESS && !cachedBlobAccess) {
      try {
        const sample = await list({ prefix: PAPER_PREFIX, limit: 1, ...authOpts });
        if (sample.blobs[0]?.url) noteBlobUrlAccess(sample.blobs[0].url);
      } catch {
        // Proceed with fallback retry below
      }
    }
    const access = preferredBlobAccess();
    const putOpts = {
      contentType: mimeType,
      addRandomSuffix: false,
      allowOverwrite: true,
      ...authOpts,
    };
    let blob;
    try {
      blob = await put(storageKey, data, { ...putOpts, access });
      if (!process.env.BLOB_ACCESS) cachedBlobAccess = access;
    } catch (err) {
      if (!process.env.BLOB_ACCESS && isAccessMismatchError(err)) {
        const altAccess: 'public' | 'private' = access === 'private' ? 'public' : 'private';
        blob = await put(storageKey, data, { ...putOpts, access: altAccess });
        cachedBlobAccess = altAccess;
      } else {
        throw err;
      }
    }
    noteBlobUrlAccess(blob.url);
    return {
      storageKey,
      assetUrl: buildAssetUrl(storageKey),
      blobUrl: blob.url,
      sizeBytes: data.length,
      mimeType,
    };
  }

  const localPath = assertConfinedDataPath(
    path.resolve(LOCAL_ASSETS_DIR, paperId, `${fileId}-${safeBase}`)
  );
  await fs.mkdir(path.dirname(localPath), { recursive: true });
  await fs.writeFile(localPath, data);
  await fs.writeFile(`${localPath}.mime`, mimeType, 'utf8');
  return {
    storageKey,
    assetUrl: buildAssetUrl(storageKey),
    sizeBytes: data.length,
    mimeType,
  };
}

export async function getAssetBuffer(
  storageKey: string
): Promise<{ data: Buffer; mimeType: string } | null> {
  if (!isValidAssetKey(storageKey)) return null;
  const auth = getBlobAuthInfo();
  if (auth) {
    const access = preferredBlobAccess();
    const authOpts = blobAuthOptions(auth);
    const tryGet = async (mode: 'public' | 'private') => {
      const result = await get(storageKey, { access: mode, useCache: false, ...authOpts });
      if (!result || result.statusCode !== 200) return null;
      if (!process.env.BLOB_ACCESS) cachedBlobAccess = mode;
      noteBlobUrlAccess(result.blob.url);
      const ab = await new Response(result.stream).arrayBuffer();
      return {
        data: Buffer.from(ab),
        mimeType: result.blob.contentType || 'application/octet-stream',
      };
    };
    try {
      const res = await tryGet(access);
      if (res) return res;
    } catch (err) {
      if (!process.env.BLOB_ACCESS && isAccessMismatchError(err)) {
        const altAccess: 'public' | 'private' = access === 'private' ? 'public' : 'private';
        return await tryGet(altAccess);
      }
      throw err;
    }
    return null;
  }

  const parts = storageKey.split('/');
  const paperId = parts[2];
  const filePart = parts[4];
  const localPath = assertConfinedDataPath(path.resolve(LOCAL_ASSETS_DIR, paperId, filePart));
  try {
    const data = await fs.readFile(localPath);
    let mimeType = 'application/octet-stream';
    try {
      mimeType = (await fs.readFile(`${localPath}.mime`, 'utf8')).trim() || mimeType;
    } catch {
      // Optional mime sidecar
    }
    return { data, mimeType };
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw err;
  }
}

export async function deleteAssetBuffer(storageKey: string): Promise<boolean> {
  if (!isValidAssetKey(storageKey)) return false;
  const auth = getBlobAuthInfo();
  if (auth) {
    const authOpts = blobAuthOptions(auth);
    try {
      await del(storageKey, authOpts);
      return true;
    } catch {
      return false;
    }
  }

  const parts = storageKey.split('/');
  const paperId = parts[2];
  const filePart = parts[4];
  const localPath = assertConfinedDataPath(path.resolve(LOCAL_ASSETS_DIR, paperId, filePart));
  try {
    await fs.rm(localPath, { force: true });
    await fs.rm(`${localPath}.mime`, { force: true });
    return true;
  } catch {
    return false;
  }
}

