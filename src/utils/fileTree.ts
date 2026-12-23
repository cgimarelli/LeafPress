import type { PaperFile } from '../types';

export function getFileDir(path: string): string {
  const idx = path.lastIndexOf('/');
  return idx === -1 ? '' : path.slice(0, idx);
}

export function getFileBaseName(path: string): string {
  const idx = path.lastIndexOf('/');
  return idx === -1 ? path : path.slice(idx + 1);
}

export function joinFilePath(dir: string, baseName: string): string {
  const cleanDir = normalizeFolderPath(dir);
  const cleanBase = baseName.trim().replace(/^\/+|\/+$/g, '');
  return cleanDir ? `${cleanDir}/${cleanBase}` : cleanBase;
}

export function normalizeFolderPath(raw: string): string {
  return raw
    .trim()
    .replace(/\\/g, '/')
    .replace(/\/+/g, '/')
    .replace(/^\/+|\/+$/g, '');
}

export function validateFolderName(raw: string): { path: string; error: string | null } {
  const cleaned = normalizeFolderPath(raw);
  if (!cleaned) return { path: '', error: 'Folder name is required.' };
  if (cleaned.includes('..')) return { path: '', error: 'Folder name cannot contain "..".' };
  const parts = cleaned.split('/');
  for (const part of parts) {
    if (!part || !/^[a-zA-Z0-9._ -]+$/.test(part)) {
      return {
        path: '',
        error: 'Only letters, numbers, spaces, dots, hyphens, and underscores are allowed.',
      };
    }
  }
  return { path: cleaned, error: null };
}

export function validateBaseFileName(raw: string): { name: string; error: string | null } {
  const trimmed = raw.trim();
  if (!trimmed) return { name: '', error: 'File name is required.' };
  if (trimmed.includes('/') || trimmed.includes('\\') || trimmed.includes('..')) {
    return { name: '', error: 'Use a simple file name without slashes.' };
  }
  if (!/^[a-zA-Z0-9._ -]+$/.test(trimmed)) {
    return {
      name: '',
      error: 'Only letters, numbers, spaces, dots, hyphens, and underscores are allowed.',
    };
  }
  return { name: trimmed, error: null };
}

/**
 * Returns all unique folder paths (including parent folders) from explicit `folders`
 * and implicit directories in `files[].name`, sorted alphabetically.
 */
export function collectAllFolders(files: PaperFile[], explicitFolders: string[] = []): string[] {
  const set = new Set<string>();
  const addWithParents = (folder: string) => {
    const norm = normalizeFolderPath(folder);
    if (!norm) return;
    const parts = norm.split('/');
    let cur = '';
    for (const part of parts) {
      cur = cur ? `${cur}/${part}` : part;
      set.add(cur);
    }
  };
  explicitFolders.forEach(addWithParents);
  files.forEach((f) => {
    const dir = getFileDir(f.name);
    if (dir) addWithParents(dir);
  });
  return Array.from(set).sort((a, b) => a.localeCompare(b));
}

const IMAGE_EXTENSIONS = new Set([
  'png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'avif', 'ico', 'tif', 'tiff',
]);
const TEXT_EXTENSIONS = new Set([
  'txt', 'md', 'markdown', 'csv', 'tsv', 'json', 'xml', 'yaml', 'yml',
  'dat', 'r', 'py', 'sh', 'css', 'html', 'htm', 'js', 'ts', 'tsx', 'jsx',
]);
const LATEX_EXTENSIONS = new Set([
  'tex', 'sty', 'cls', 'bst', 'def', 'cfg', 'ltx', 'dtx', 'ins',
  'bbl', 'aux', 'log', 'toc', 'out', 'lof', 'lot', 'idx', 'ind', 'ilg', 'synctex',
]);

export function getFileExtension(name: string): string {
  const base = getFileBaseName(name);
  const idx = base.lastIndexOf('.');
  return idx === -1 ? '' : base.slice(idx + 1).toLowerCase();
}

export function inferLanguageFromName(name: string, mimeType?: string): PaperFile['language'] {
  const ext = getFileExtension(name);
  const mime = (mimeType || '').toLowerCase();
  if (ext === 'bib' || mime.includes('bibtex')) return 'bib';
  if (IMAGE_EXTENSIONS.has(ext) || mime.startsWith('image/')) return 'image';
  if (LATEX_EXTENSIONS.has(ext)) return 'latex';
  if (TEXT_EXTENSIONS.has(ext) || (mime.startsWith('text/') && !mime.includes('html'))) return 'text';
  if (!ext && mime.startsWith('text/')) return 'text';
  return 'binary';
}

export function isImageFile(file: Pick<PaperFile, 'language' | 'name' | 'mimeType'>): boolean {
  return file.language === 'image';
}

export function isBinaryFile(file: Pick<PaperFile, 'language' | 'encoding'>): boolean {
  return file.language === 'image' || file.language === 'binary' || file.encoding === 'base64';
}

export function isLatexDocFileName(name: string): boolean {
  const ext = getFileExtension(name);
  return ext === 'tex' || ext === 'ltx';
}

export function isSafeImageDataUrl(value: string): boolean {
  return /^data:image\/(?:png|jpe?g|gif|webp|svg\+xml|bmp|avif|x-icon|vnd\.microsoft\.icon|tiff);base64,[A-Za-z0-9+/=\s]+$/i.test(
    value
  );
}

export function isSafePdfDataUrl(value: string): boolean {
  return /^data:application\/pdf;base64,[A-Za-z0-9+/=\s]+$/i.test(value);
}

export function isSafeAssetUrl(value: string | undefined): value is string {
  if (!value || !value.startsWith('/api/assets?key=')) return false;
  try {
    const parsed = new URL(value, 'http://localhost');
    const key = (parsed.searchParams.get('key') ?? '').trim();
    if (!key.startsWith('leafpress/papers/') || key.length > 260) return false;
    if (
      key.includes('..') ||
      key.includes('\\') ||
      key.includes('\0') ||
      key.includes('//') ||
      key.endsWith('/')
    ) {
      return false;
    }
    const parts = key.split('/');
    return (
      parts.length === 5 &&
      parts[0] === 'leafpress' &&
      parts[1] === 'papers' &&
      /^[a-zA-Z0-9_-]{1,64}$/.test(parts[2]) &&
      parts[3] === 'assets' &&
      /^[a-zA-Z0-9._-]+$/.test(parts[4])
    );
  } catch {
    return false;
  }
}

export function getFileRenderUrl(
  file: Pick<PaperFile, 'language' | 'content' | 'assetUrl' | 'mimeType' | 'name'>
): string | null {
  if (isSafeAssetUrl(file.assetUrl)) {
    return file.assetUrl;
  }
  if (file.language === 'image' && isSafeImageDataUrl(file.content)) {
    return file.content;
  }
  const isPdf =
    file.language === 'binary' &&
    (file.mimeType === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf'));
  if (isPdf && isSafePdfDataUrl(file.content)) {
    return file.content;
  }
  return null;
}


/**
 * Resolves a LaTeX \includegraphics target against uploaded asset files.
 * Tries exact path, case-insensitive path, extensionless path, basename,
 * and (only if no direct match exists) stripping a leading numeric prefix
 * such as "1-fig1_..." vs "fig1_...".
 */
export function resolveAssetFile(
  assets: Record<string, PaperFile> | undefined,
  src: string | undefined
): PaperFile | undefined {
  if (!assets || !src) return undefined;
  const cleaned = src.trim().replace(/^\.\//, '').replace(/\\/g, '/');
  if (!cleaned) return undefined;
  const lower = cleaned.toLowerCase();

  // 1. Exact & case-insensitive path match
  if (assets[cleaned]) return assets[cleaned];
  if (assets[lower]) return assets[lower];

  // 2. Path without extension
  const dotPath = lower.lastIndexOf('.');
  const slash = lower.lastIndexOf('/');
  if (dotPath > slash && assets[lower.slice(0, dotPath)]) {
    return assets[lower.slice(0, dotPath)];
  }

  // 3. Basename & extensionless basename match
  const base = slash !== -1 ? lower.slice(slash + 1) : lower;
  const baseDot = base.lastIndexOf('.');
  const baseStem = baseDot !== -1 ? base.slice(0, baseDot) : base;
  if (assets[base]) return assets[base];
  if (assets[baseStem]) return assets[baseStem];

  // 4. Leading numeric prefix fallback (e.g. "Figures/1-fig1_plot.png" <-> "Figures/fig1_plot.png")
  const strippedBase = base.replace(/^\d+[-_]+/, '');
  const strippedStem = baseStem.replace(/^\d+[-_]+/, '');
  if (strippedBase && strippedBase !== base) {
    if (assets[strippedBase]) return assets[strippedBase];
    if (strippedStem && assets[strippedStem]) return assets[strippedStem];
  }
  const seen = new Set<string>();
  const matches: PaperFile[] = [];
  for (const file of Object.values(assets)) {
    if (seen.has(file.id)) continue;
    seen.add(file.id);
    const fBase = getFileBaseName(file.name).toLowerCase();
    const fDot = fBase.lastIndexOf('.');
    const fStem = fDot !== -1 ? fBase.slice(0, fDot) : fBase;
    const fStrippedBase = fBase.replace(/^\d+[-_]+/, '');
    const fStrippedStem = fStem.replace(/^\d+[-_]+/, '');
    if (
      (strippedBase && fStrippedBase === strippedBase) ||
      (strippedStem && fStrippedStem === strippedStem)
    ) {
      matches.push(file);
    }
  }
  if (matches.length === 1) return matches[0];

  return undefined;
}

/**
 * Extracts fractional width (0.1..1.0) from \includegraphics[...] options
 * like "width=0.96\textwidth", "width=0.8\linewidth", or "width=85%".
 */
export function parseIncludeGraphicsWidthFraction(options: string | undefined): number | undefined {
  if (!options) return undefined;
  const relMatch = options.match(/width\s*=\s*([0-9]*\.?[0-9]+)\s*\\(?:text|line|column)width/i);
  if (relMatch) {
    const val = parseFloat(relMatch[1]);
    if (Number.isFinite(val) && val > 0) return Math.min(1, Math.max(0.1, val));
  }
  if (/width\s*=\s*\\(?:text|line|column)width/i.test(options)) {
    return 1;
  }
  const pctMatch = options.match(/width\s*=\s*([0-9]*\.?[0-9]+)\s*%/i);
  if (pctMatch) {
    const val = parseFloat(pctMatch[1]) / 100;
    if (Number.isFinite(val) && val > 0) return Math.min(1, Math.max(0.1, val));
  }
  return undefined;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function dataUrlToBlob(dataUrl: string, fallbackMime = 'application/octet-stream'): Blob {
  const match = dataUrl.match(/^data:([^;,]+)?(?:;base64)?,(.*)$/);
  if (!match) return new Blob([], { type: fallbackMime });
  const mime = match[1] || fallbackMime;
  const b64 = match[2] || '';
  const binary = atob(b64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

/**
 * Moves one or more files (by id) into `targetFolder` ('' for root), preserving their
 * relative order and basenames, and preventing name collisions with non-moved files.
 */
export function moveFilesToFolder(
  files: PaperFile[],
  fileIds: string[],
  targetFolder: string,
  mainFile: string
): { files: PaperFile[]; mainFile: string; movedCount: number; skippedNames: string[] } {
  const idSet = new Set(fileIds);
  const normDir = normalizeFolderPath(targetFolder);
  const existingNames = new Set(
    files.filter((f) => !idSet.has(f.id)).map((f) => f.name.toLowerCase())
  );

  let movedCount = 0;
  const skippedNames: string[] = [];
  let nextMain = mainFile;

  const nextFiles = files.map((f) => {
    if (!idSet.has(f.id)) return f;
    const base = getFileBaseName(f.name);
    const dest = joinFilePath(normDir, base);
    if (dest === f.name) {
      existingNames.add(f.name.toLowerCase());
      return f;
    }
    if (existingNames.has(dest.toLowerCase())) {
      skippedNames.push(base);
      existingNames.add(f.name.toLowerCase());
      return f;
    }
    existingNames.add(dest.toLowerCase());
    movedCount++;
    if (f.name === mainFile) nextMain = dest;
    return { ...f, name: dest, updatedAt: new Date().toISOString() };
  });

  return { files: nextFiles, mainFile: nextMain, movedCount, skippedNames };
}

/**
 * Moves dragged files into the same folder as `targetFileId` and places them
 * immediately before or after `targetFileId` while keeping their relative order.
 */
export function reorderAndMoveFiles(
  files: PaperFile[],
  draggedIds: string[],
  targetFileId: string,
  position: 'before' | 'after',
  mainFile: string
): { files: PaperFile[]; mainFile: string; skippedNames: string[] } {
  const target = files.find((f) => f.id === targetFileId);
  if (!target) return { files, mainFile, skippedNames: [] };

  const idSet = new Set(draggedIds);
  if (idSet.size === 0 || (idSet.size === 1 && idSet.has(targetFileId))) {
    return { files, mainFile, skippedNames: [] };
  }

  const targetDir = getFileDir(target.name);
  const moved = moveFilesToFolder(files, draggedIds, targetDir, mainFile);

  const draggedItems = moved.files.filter((f) => idSet.has(f.id));
  const remaining = moved.files.filter((f) => !idSet.has(f.id));
  const targetIdx = remaining.findIndex((f) => f.id === targetFileId);
  if (targetIdx === -1) {
    return { files: moved.files, mainFile: moved.mainFile, skippedNames: moved.skippedNames };
  }

  const insertAt = position === 'before' ? targetIdx : targetIdx + 1;
  const reordered = [
    ...remaining.slice(0, insertAt),
    ...draggedItems,
    ...remaining.slice(insertAt),
  ];

  return { files: reordered, mainFile: moved.mainFile, skippedNames: moved.skippedNames };
}

/**
 * Renames a folder prefix across all files inside it and explicit folder entries.
 */
export function renameFolderPath(
  files: PaperFile[],
  folders: string[],
  oldFolder: string,
  newFolder: string,
  mainFile: string
): { files: PaperFile[]; folders: string[]; mainFile: string; error: string | null } {
  const oldNorm = normalizeFolderPath(oldFolder);
  const { path: newNorm, error } = validateFolderName(newFolder);
  if (error) return { files, folders, mainFile, error };
  if (newNorm === oldNorm) return { files, folders, mainFile, error: null };

  const existingFolders = collectAllFolders(files, folders);
  if (
    existingFolders.some((f) => f.toLowerCase() === newNorm.toLowerCase() && f !== oldNorm)
  ) {
    return { files, folders, mainFile, error: `Folder "${newNorm}" already exists.` };
  }

  const remap = (p: string) => {
    if (p === oldNorm) return newNorm;
    if (p.startsWith(`${oldNorm}/`)) return `${newNorm}/${p.slice(oldNorm.length + 1)}`;
    return p;
  };

  let nextMain = mainFile;
  const nextFiles = files.map((f) => {
    const dir = getFileDir(f.name);
    if (dir === oldNorm || dir.startsWith(`${oldNorm}/`)) {
      const nextName = `${remap(dir)}/${getFileBaseName(f.name)}`;
      if (f.name === mainFile) nextMain = nextName;
      return { ...f, name: nextName, updatedAt: new Date().toISOString() };
    }
    return f;
  });
  const nextFolders = Array.from(new Set(folders.map(remap)));

  return { files: nextFiles, folders: nextFolders, mainFile: nextMain, error: null };
}
