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

export function inferLanguageFromName(name: string): PaperFile['language'] {
  const lower = name.toLowerCase();
  if (lower.endsWith('.bib')) return 'bib';
  if (lower.endsWith('.txt')) return 'text';
  return 'latex';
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
