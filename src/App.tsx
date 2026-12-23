import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  FolderOpen,
  PanelLeftClose,
  PanelLeftOpen,
  Save,
} from 'lucide-react';
import { AssetViewer } from './components/AssetViewer';
import { ExportModal } from './components/ExportModal';
import { FileSidebar } from './components/FileSidebar';
import { LatexCodeEditor } from './components/LatexCodeEditor';
import { PapersModal } from './components/PapersModal';
import { PdfPreview } from './components/PdfPreview';
import { StorageModal } from './components/StorageModal';
import { TopBar } from './components/TopBar';
import { createProjectFromTemplate, PAPER_TEMPLATES, type PaperTemplate } from './data/templates';
import type { OutlineItem, PaperFile, PaperProject, PaperSummary, StorageStatus } from './types';
import {
  buildAssetMap,
  buildFileMap,
  computeDocumentStats,
  triggerBlobDownload,
  triggerTextDownload,
} from './utils/exporters';
import {
  collectAllFolders,
  dataUrlToBlob,
  getFileBaseName,
  getFileDir,
  inferLanguageFromName,
  isBinaryFile,
  isSafeAssetUrl,
  joinFilePath,
  moveFilesToFolder,
  renameFolderPath,
  reorderAndMoveFiles,
  validateBaseFileName,
  validateFolderName,
} from './utils/fileTree';
import { parseLatexDocument, resolveCompileTarget } from './utils/latexParser';

const LAST_PAPER_KEY = 'leafpress:last-paper-id';

function createInitialPaper(): PaperProject {
  return createProjectFromTemplate(
    PAPER_TEMPLATES[0],
    'Adaptive Sparse Attention for Long-Context Scientific Synthesis'
  );
}

function nowTimeLabel(): string {
  return new Date().toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

async function readJsonResponse<T>(res: Response): Promise<{ data: T | null; rawText: string }> {
  const rawText = await res.text();
  if (!rawText.trim()) return { data: null, rawText: '' };
  try {
    return { data: JSON.parse(rawText) as T, rawText };
  } catch {
    return { data: null, rawText };
  }
}

async function uploadPendingAsset(
  paperId: string,
  file: PaperFile
): Promise<{ storageKey: string; assetUrl: string; sizeBytes: number; mimeType: string }> {
  const mimeType = file.mimeType || 'application/octet-stream';
  const blob = dataUrlToBlob(file.content, mimeType);
  if (blob.size === 0) {
    throw new Error(`"${file.name}" is empty and could not be uploaded.`);
  }
  const params = new URLSearchParams({
    paperId,
    fileId: file.id,
    name: file.name,
  });
  const res = await fetch(`/api/assets?${params.toString()}`, {
    method: 'POST',
    headers: { 'Content-Type': blob.type || mimeType },
    body: blob,
  });
  const { data, rawText } = await readJsonResponse<{
    asset?: { storageKey: string; assetUrl: string; sizeBytes: number; mimeType: string };
    error?: string;
  }>(res);
  if (!res.ok || !data?.asset) {
    const detail =
      data?.error ||
      (res.status === 413
        ? `"${file.name}" exceeds the 4 MB upload limit.`
        : rawText.slice(0, 140) || `HTTP ${res.status}`);
    const err = new Error(`Failed to upload "${file.name}" (${res.status}): ${detail}`) as Error & {
      status?: number;
    };
    err.status = res.status;
    throw err;
  }
  return data.asset;
}

async function uploadPendingAssetWithRetry(
  paperId: string,
  file: PaperFile
): Promise<{ storageKey: string; assetUrl: string; sizeBytes: number; mimeType: string }> {
  try {
    return await uploadPendingAsset(paperId, file);
  } catch (err) {
    const status = (err as { status?: number })?.status;
    const isTransient = status === undefined || status === 429 || status >= 502;
    if (!isTransient) throw err;
    await new Promise((r) => setTimeout(r, 800));
    return await uploadPendingAsset(paperId, file);
  }
}

export default function App() {
  const [paper, setPaper] = useState<PaperProject>(() => createInitialPaper());
  const [activeFileId, setActiveFileId] = useState<string>('');
  const [papersList, setPapersList] = useState<PaperSummary[]>([]);
  const [loadingPapers, setLoadingPapers] = useState(true);
  const [storageStatus, setStorageStatus] = useState<StorageStatus>({
    mode: 'local',
    configured: false,
    label: 'Local workspace storage',
  });
  const [checkingStorage, setCheckingStorage] = useState(false);

  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [darkEditor, setDarkEditor] = useState(false);
  const [autoCompile, setAutoCompile] = useState(true);
  const [compiling, setCompiling] = useState(false);
  const [lastCompiledAt, setLastCompiledAt] = useState<string>(() => nowTimeLabel());
  const [compiledSource, setCompiledSource] = useState<string>('');
  const [compiledFileMap, setCompiledFileMap] = useState<Record<string, string>>({});
  const [compiledTargetName, setCompiledTargetName] = useState<string>('');
  const lastCompiledTargetIdRef = useRef<string>('');

  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string>('Draft ready');
  const [saveError, setSaveError] = useState<string | null>(null);

  const [splitPercent, setSplitPercent] = useState(49);
  const draggingSplitRef = useRef(false);
  const workspaceRef = useRef<HTMLDivElement>(null);
  const paperRef = useRef<PaperProject>(paper);

  useEffect(() => {
    paperRef.current = paper;
  }, [paper]);

  const [mobilePane, setMobilePane] = useState<'files' | 'editor' | 'preview'>('editor');
  const [papersModal, setPapersModal] = useState<'papers' | 'templates' | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [storageOpen, setStorageOpen] = useState(false);
  const [jumpToLine, setJumpToLine] = useState<{ line: number; nonce: number } | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const isErrorToast = /fail|unable|error|could not|exceeds|too large/i.test(toast);
    const t = setTimeout(() => setToast(null), isErrorToast ? 8000 : 2800);
    return () => clearTimeout(t);
  }, [toast]);

  // Ensure active file is always valid
  useEffect(() => {
    if (!paper.files.some((f) => f.id === activeFileId)) {
      const main = paper.files.find((f) => f.name === paper.mainFile) ?? paper.files[0];
      if (main) setActiveFileId(main.id);
    }
  }, [paper.files, paper.mainFile, activeFileId]);

  const activeFile = useMemo(
    () => paper.files.find((f) => f.id === activeFileId) ?? paper.files[0],
    [paper.files, activeFileId]
  );

  const compileTarget = useMemo(
    () =>
      resolveCompileTarget(
        paper.files,
        paper.mainFile,
        activeFile,
        lastCompiledTargetIdRef.current || undefined
      ),
    [paper.files, paper.mainFile, activeFile]
  );

  const compileSource = compileTarget?.content ?? '';
  const compileTargetId = compileTarget?.id ?? '';
  const compileTargetName = compileTarget?.name ?? paper.mainFile;
  const isSecondaryPreview = Boolean(
    compiledTargetName && compiledTargetName !== paper.mainFile
  );

  const fileMap = useMemo(() => buildFileMap(paper.files), [paper.files]);
  const assetMap = useMemo(() => buildAssetMap(paper.files), [paper.files]);

  // Initialize compiled snapshot on first mount
  useEffect(() => {
    if (!compiledSource && compileSource) {
      setCompiledSource(compileSource);
      setCompiledFileMap(fileMap);
      setCompiledTargetName(compileTargetName);
      lastCompiledTargetIdRef.current = compileTargetId;
    }
  }, []);

  // Auto-compile: immediate when switching target .tex file, debounced while typing
  useEffect(() => {
    if (!autoCompile) return;
    if (compileTargetId && compileTargetId !== lastCompiledTargetIdRef.current) {
      lastCompiledTargetIdRef.current = compileTargetId;
      setCompiledSource(compileSource);
      setCompiledFileMap(fileMap);
      setCompiledTargetName(compileTargetName);
      setLastCompiledAt(nowTimeLabel());
      return;
    }
    const timer = setTimeout(() => {
      setCompiledSource(compileSource);
      setCompiledFileMap(fileMap);
      setCompiledTargetName(compileTargetName);
      setLastCompiledAt(nowTimeLabel());
    }, 220);
    return () => clearTimeout(timer);
  }, [autoCompile, compileTargetId, compileTargetName, compileSource, fileMap]);

  const parsed = useMemo(
    () => parseLatexDocument(compiledSource || compileSource, compiledFileMap),
    [compiledSource, compiledFileMap, compileSource]
  );

  const stats = useMemo(
    () => computeDocumentStats(compileSource, fileMap),
    [compileSource, fileMap]
  );

  const refreshPapersList = useCallback(async () => {
    setLoadingPapers(true);
    try {
      const res = await fetch('/api/papers');
      if (!res.ok) return;
      const data = (await res.json()) as { papers: PaperSummary[]; storage: StorageStatus };
      setPapersList(data.papers ?? []);
      if (data.storage) setStorageStatus(data.storage);
    } catch {
      // Keep editor usable even if network call fails momentarily
    } finally {
      setLoadingPapers(false);
    }
  }, []);

  const refreshStorageStatus = useCallback(async () => {
    setCheckingStorage(true);
    try {
      const res = await fetch('/api/storage-status', { cache: 'no-store' });
      if (!res.ok) return;
      const status = (await res.json()) as StorageStatus;
      if (status && (status.mode === 'vercel-blob' || status.mode === 'local')) {
        setStorageStatus(status);
      }
    } catch {
      // Keep current status visible on transient errors
    } finally {
      setCheckingStorage(false);
    }
  }, []);

  // Load saved papers and restore last active paper on mount
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch('/api/papers');
        if (!res.ok) return;
        const data = (await res.json()) as { papers: PaperSummary[]; storage: StorageStatus };
        if (!active) return;
        setPapersList(data.papers ?? []);
        if (data.storage) setStorageStatus(data.storage);

        const lastId = localStorage.getItem(LAST_PAPER_KEY);
        if (lastId && data.papers.some((p) => p.id === lastId)) {
          const pRes = await fetch(`/api/papers/${encodeURIComponent(lastId)}`);
          if (pRes.ok && active) {
            const { paper: loaded } = (await pRes.json()) as { paper: PaperProject };
            setPaper(loaded);
            const main = loaded.files.find((f) => f.name === loaded.mainFile) ?? loaded.files[0];
            if (main) {
              setActiveFileId(main.id);
              lastCompiledTargetIdRef.current = main.id;
              setCompiledTargetName(main.name);
              setCompiledSource(main.content);
              setCompiledFileMap(buildFileMap(loaded.files));
            }
            setDirty(false);
            setSaveMessage('Saved');
          }
        }
      } catch {
        // Offline / preview startup safety
      } finally {
        if (active) setLoadingPapers(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  // Warn before refreshing or closing the tab with unsaved work
  useEffect(() => {
    if (!dirty && !saving) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [dirty, saving]);

  const handleSavePaper = useCallback(
    async (target?: PaperProject) => {
      const sourcePaper = target ?? paperRef.current;
      if (!sourcePaper.title.trim()) {
        showToast('Enter a paper title before saving.');
        return;
      }
      setSaving(true);
      setSaveError(null);
      setSaveMessage('Saving...');
      try {
        // Upload any pending binary/image files individually so POST /api/papers stays tiny
        const pendingIndexes: number[] = [];
        sourcePaper.files.forEach((f, idx) => {
          if (isBinaryFile(f) && f.content.startsWith('data:') && !isSafeAssetUrl(f.assetUrl)) {
            pendingIndexes.push(idx);
          }
        });

        let workingFiles = [...sourcePaper.files];
        for (let i = 0; i < pendingIndexes.length; i++) {
          const idx = pendingIndexes[i];
          const pendingFile = workingFiles[idx];
          const label = `Uploading ${i + 1}/${pendingIndexes.length}...`;
          setSaveMessage(label);
          const uploaded = await uploadPendingAssetWithRetry(sourcePaper.id, pendingFile);
          workingFiles[idx] = {
            ...pendingFile,
            content: '',
            storageKey: uploaded.storageKey,
            assetUrl: uploaded.assetUrl,
            sizeBytes: uploaded.sizeBytes,
            mimeType: uploaded.mimeType,
          };
          // Persist uploaded asset references immediately in ref/state so retries don't re-upload
          const partialPaper: PaperProject = { ...sourcePaper, files: [...workingFiles] };
          if (!target) {
            paperRef.current = partialPaper;
            setPaper(partialPaper);
          }
        }

        // Strip base64 content from any binary files that already have a safe stored assetUrl
        const compactFiles = workingFiles.map((f) =>
          isBinaryFile(f) && isSafeAssetUrl(f.assetUrl) && f.content.startsWith('data:')
            ? { ...f, content: '' }
            : f
        );
        const payload: PaperProject = { ...sourcePaper, files: compactFiles };

        setSaveMessage('Saving...');
        const res = await fetch('/api/papers', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const { data, rawText } = await readJsonResponse<{
          paper?: PaperProject;
          storage?: StorageStatus;
          error?: string;
        }>(res);
        if (!res.ok || !data?.paper) {
          const detail =
            data?.error ||
            (res.status === 413
              ? 'Save payload exceeded the server limit.'
              : rawText.slice(0, 140) || `HTTP ${res.status}`);
          const errText = `Save failed (${res.status}): ${detail}`;
          setSaveError(errText);
          setSaveMessage(`Save failed (${res.status})`);
          showToast(errText);
          return;
        }
        paperRef.current = data.paper;
        setPaper(data.paper);
        if (data.storage) setStorageStatus(data.storage);
        localStorage.setItem(LAST_PAPER_KEY, data.paper.id);
        setDirty(false);
        setSaveError(null);
        setSaveMessage(data.storage?.mode === 'vercel-blob' ? 'Saved to Blob' : 'Saved');
        await refreshPapersList();
        showToast(
          pendingIndexes.length > 0
            ? `Saved "${data.paper.title}" (${pendingIndexes.length} asset${pendingIndexes.length === 1 ? '' : 's'} uploaded)`
            : `Saved "${data.paper.title}"`
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to reach storage API.';
        setSaveError(msg);
        setSaveMessage('Save failed');
        showToast(msg);
      } finally {
        setSaving(false);
      }
    },
    [refreshPapersList, showToast]
  );

  const handleManualRecompile = useCallback(() => {
    setCompiling(true);
    lastCompiledTargetIdRef.current = compileTargetId;
    setCompiledTargetName(compileTargetName);
    setCompiledSource(compileSource);
    setCompiledFileMap(fileMap);
    setLastCompiledAt(nowTimeLabel());
    setTimeout(() => setCompiling(false), 260);
  }, [compileTargetId, compileTargetName, compileSource, fileMap]);

  const handleSetMainFile = useCallback(
    (id: string) => {
      const current = paperRef.current;
      const target = current.files.find((f) => f.id === id);
      if (!target || target.name === current.mainFile) return;
      const nextPaper: PaperProject = {
        ...current,
        mainFile: target.name,
        updatedAt: new Date().toISOString(),
      };
      paperRef.current = nextPaper;
      setPaper(nextPaper);
      lastCompiledTargetIdRef.current = target.id;
      setCompiledTargetName(target.name);
      setCompiledSource(target.content);
      setCompiledFileMap(buildFileMap(nextPaper.files));
      setLastCompiledAt(nowTimeLabel());
      setDirty(true);
      setSaveMessage('Unsaved changes');
      showToast(`Set ${getFileBaseName(target.name)} as main document`);
    },
    [showToast]
  );

  const handleBackToMain = useCallback(() => {
    const main = paperRef.current.files.find((f) => f.name === paperRef.current.mainFile) ?? paperRef.current.files[0];
    if (!main) return;
    setActiveFileId(main.id);
    lastCompiledTargetIdRef.current = main.id;
    setCompiledTargetName(main.name);
    setCompiledSource(main.content);
    setCompiledFileMap(buildFileMap(paperRef.current.files));
    setLastCompiledAt(nowTimeLabel());
  }, []);

  const handleUpdateFileContent = (nextValue: string) => {
    if (!activeFile) return;
    const now = new Date().toISOString();
    setPaper((prev) => ({
      ...prev,
      updatedAt: now,
      files: prev.files.map((f) =>
        f.id === activeFile.id ? { ...f, content: nextValue, updatedAt: now } : f
      ),
    }));
    setDirty(true);
    setSaveMessage('Unsaved changes');
  };

  const handleCreateFile = (rawName: string): string | null => {
    const trimmed = rawName.trim();
    if (!trimmed) return 'File name is required.';
    const name = trimmed.includes('.') ? trimmed : `${trimmed}.tex`;
    if (name.includes('/') || name.includes('\\') || name.includes('..')) {
      return 'Use a simple filename without folders.';
    }
    if (!/^[a-zA-Z0-9._ -]+$/.test(name)) {
      return 'Only letters, numbers, spaces, dots, hyphens, and underscores are allowed.';
    }
    if (paper.files.some((f) => f.name.toLowerCase() === name.toLowerCase())) {
      return `"${name}" already exists.`;
    }
    const language: PaperFile['language'] = name.endsWith('.bib')
      ? 'bib'
      : name.endsWith('.txt')
      ? 'text'
      : 'latex';
    const newFile: PaperFile = {
      id: `file-${Date.now().toString(36)}`,
      name,
      content:
        language === 'bib'
          ? `@article{key2026,\n  author  = {Author Name},\n  title   = {Article Title},\n  journal = {Journal Name},\n  year    = {2026}\n}\n`
          : language === 'latex'
          ? `% ${name}\n\\section{New Section}\nStart writing content here.\n`
          : '',
      language,
      updatedAt: new Date().toISOString(),
    };
    setPaper((prev) => ({ ...prev, files: [...prev.files, newFile] }));
    setActiveFileId(newFile.id);
    setDirty(true);
    setSaveMessage('Unsaved changes');
    setMobilePane('editor');
    showToast(`Created ${name}`);
    return null;
  };

  const handleCreateFolder = (rawName: string): string | null => {
    const { path, error } = validateFolderName(rawName);
    if (error) return error;
    const existing = collectAllFolders(paper.files, paper.folders ?? []);
    if (existing.some((f) => f.toLowerCase() === path.toLowerCase())) {
      return `Folder "${path}" already exists.`;
    }
    setPaper((prev) => ({
      ...prev,
      folders: Array.from(new Set([...(prev.folders ?? []), path])),
      updatedAt: new Date().toISOString(),
    }));
    setDirty(true);
    setSaveMessage('Unsaved changes');
    showToast(`Created folder ${path}`);
    return null;
  };

  const handleRenameFile = (id: string, newBaseRaw: string): string | null => {
    const target = paper.files.find((f) => f.id === id);
    if (!target) return 'File not found.';
    const { name: validBase, error } = validateBaseFileName(newBaseRaw);
    if (error) return error;
    const nextPath = joinFilePath(getFileDir(target.name), validBase);
    if (nextPath === target.name) return null;
    if (
      paper.files.some((f) => f.id !== id && f.name.toLowerCase() === nextPath.toLowerCase())
    ) {
      return `"${validBase}" already exists in this folder.`;
    }
    const nextLang = isBinaryFile(target) ? target.language : inferLanguageFromName(validBase, target.mimeType);
    setPaper((prev) => ({
      ...prev,
      mainFile: prev.mainFile === target.name ? nextPath : prev.mainFile,
      files: prev.files.map((f) =>
        f.id === id ? { ...f, name: nextPath, language: nextLang, updatedAt: new Date().toISOString() } : f
      ),
      updatedAt: new Date().toISOString(),
    }));
    setDirty(true);
    setSaveMessage('Unsaved changes');
    showToast(`Renamed to ${validBase}`);
    return null;
  };

  const handleRenameFolder = (oldPath: string, newPathRaw: string): string | null => {
    const res = renameFolderPath(
      paper.files,
      paper.folders ?? [],
      oldPath,
      newPathRaw,
      paper.mainFile
    );
    if (res.error) return res.error;
    setPaper((prev) => ({
      ...prev,
      mainFile: res.mainFile,
      files: res.files,
      folders: res.folders,
      updatedAt: new Date().toISOString(),
    }));
    setDirty(true);
    setSaveMessage('Unsaved changes');
    showToast(`Renamed folder to ${newPathRaw.trim()}`);
    return null;
  };

  const handleDeleteFiles = (ids: string[]) => {
    const idSet = new Set(ids);
    const current = paperRef.current;
    const remaining = current.files.filter((f) => !idSet.has(f.id));
    if (remaining.length === 0) {
      showToast('Keep at least one file in the paper.');
      return;
    }
    const deletedFiles = current.files.filter((f) => idSet.has(f.id));
    const deletedCount = deletedFiles.length;
    const deletedNames = deletedFiles.map((f) => getFileBaseName(f.name));
    const nextMain = remaining.some((f) => f.name === current.mainFile)
      ? current.mainFile
      : remaining[0].name;
    const nextPaper: PaperProject = {
      ...current,
      mainFile: nextMain,
      files: remaining,
      updatedAt: new Date().toISOString(),
    };
    paperRef.current = nextPaper;
    setPaper(nextPaper);
    if (idSet.has(activeFileId)) {
      setActiveFileId(remaining[0].id);
    }
    // Remove explicitly deleted asset blobs so auto-recovery doesn't resurrect them on reload
    for (const f of deletedFiles) {
      if (f.storageKey && isSafeAssetUrl(f.assetUrl)) {
        void fetch(`/api/assets?key=${encodeURIComponent(f.storageKey)}`, {
          method: 'DELETE',
        }).catch(() => {});
      }
    }
    setDirty(true);
    setSaveMessage('Unsaved changes');
    showToast(deletedCount === 1 ? `Deleted ${deletedNames[0]}` : `Deleted ${deletedCount} files`);
  };

  const handleDeleteFolder = (folderPath: string) => {
    // Move any files inside the deleted folder safely back to root
    const insideIds = paper.files
      .filter((f) => {
        const dir = getFileDir(f.name);
        return dir === folderPath || dir.startsWith(`${folderPath}/`);
      })
      .map((f) => f.id);
    const moved = moveFilesToFolder(paper.files, insideIds, '', paper.mainFile);
    const nextFolders = (paper.folders ?? []).filter(
      (f) => f !== folderPath && !f.startsWith(`${folderPath}/`)
    );
    setPaper((prev) => ({
      ...prev,
      mainFile: moved.mainFile,
      files: moved.files,
      folders: nextFolders,
      updatedAt: new Date().toISOString(),
    }));
    setDirty(true);
    setSaveMessage('Unsaved changes');
    showToast(
      moved.movedCount > 0
        ? `Removed ${folderPath} (moved ${moved.movedCount} file${moved.movedCount === 1 ? '' : 's'} to root)`
        : `Deleted folder ${folderPath}`
    );
  };

  const handleDownloadFile = async (id: string) => {
    const target = paperRef.current.files.find((f) => f.id === id);
    if (!target) return;
    const baseName = getFileBaseName(target.name);
    if (isBinaryFile(target) && target.content.startsWith('data:')) {
      const blob = dataUrlToBlob(target.content, target.mimeType || 'application/octet-stream');
      triggerBlobDownload(blob, baseName);
      showToast(`Downloaded ${baseName}`);
      return;
    }
    if (isBinaryFile(target) && isSafeAssetUrl(target.assetUrl)) {
      try {
        const res = await fetch(target.assetUrl);
        if (!res.ok) {
          showToast(`Unable to download ${baseName} (${res.status}).`);
          return;
        }
        const blob = await res.blob();
        triggerBlobDownload(blob, baseName);
        showToast(`Downloaded ${baseName}`);
      } catch {
        showToast(`Unable to download ${baseName}.`);
      }
      return;
    }
    const mime = target.language === 'bib' ? 'application/x-bibtex' : target.mimeType || 'text/plain';
    triggerTextDownload(target.content, baseName, mime);
    showToast(`Downloaded ${baseName}`);
  };

  const handleMoveFilesToFolder = (ids: string[], targetFolder: string) => {
    const res = moveFilesToFolder(paper.files, ids, targetFolder, paper.mainFile);
    if (res.skippedNames.length > 0) {
      showToast(`Skipped duplicate name: ${res.skippedNames.join(', ')}`);
    }
    if (res.movedCount === 0) return;
    setPaper((prev) => ({
      ...prev,
      mainFile: res.mainFile,
      files: res.files,
      updatedAt: new Date().toISOString(),
    }));
    setDirty(true);
    setSaveMessage('Unsaved changes');
    showToast(
      targetFolder
        ? `Moved ${res.movedCount} file${res.movedCount === 1 ? '' : 's'} to ${targetFolder}`
        : `Moved ${res.movedCount} file${res.movedCount === 1 ? '' : 's'} to root`
    );
  };

  const handleReorderAndMoveFiles = (
    ids: string[],
    targetFileId: string,
    position: 'before' | 'after'
  ) => {
    const res = reorderAndMoveFiles(paper.files, ids, targetFileId, position, paper.mainFile);
    if (res.skippedNames.length > 0) {
      showToast(`Skipped duplicate name: ${res.skippedNames.join(', ')}`);
    }
    setPaper((prev) => ({
      ...prev,
      mainFile: res.mainFile,
      files: res.files,
      updatedAt: new Date().toISOString(),
    }));
    setDirty(true);
    setSaveMessage('Unsaved changes');
  };

  const handleUploadFile = (
    name: string,
    content: string,
    meta?: {
      language: PaperFile['language'];
      encoding: 'utf8' | 'base64';
      mimeType: string;
      sizeBytes: number;
    }
  ) => {
    const safeName = name.replace(/[^a-zA-Z0-9._ -]/g, '_');
    const language = meta?.language ?? inferLanguageFromName(safeName, meta?.mimeType);
    const newId = `file-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const newFile: PaperFile = {
      id: newId,
      name: safeName,
      content,
      language,
      ...(meta?.encoding ? { encoding: meta.encoding } : {}),
      ...(meta?.mimeType ? { mimeType: meta.mimeType } : {}),
      ...(meta?.sizeBytes !== undefined ? { sizeBytes: meta.sizeBytes } : {}),
      updatedAt: new Date().toISOString(),
    };
    const exists = paperRef.current.files.some(
      (f) => f.name.toLowerCase() === safeName.toLowerCase()
    );
    if (exists) {
      showToast(`A file named "${safeName}" already exists.`);
      return;
    }
    const nextPaper: PaperProject = {
      ...paperRef.current,
      files: [...paperRef.current.files, newFile],
      updatedAt: new Date().toISOString(),
    };
    paperRef.current = nextPaper;
    setPaper(nextPaper);
    setActiveFileId(newFile.id);
    setDirty(true);
    setSaveMessage('Unsaved changes');
    showToast(`Imported ${safeName}`);
  };

  const handleOpenPaper = async (id: string) => {
    try {
      const res = await fetch(`/api/papers/${encodeURIComponent(id)}`);
      if (!res.ok) {
        showToast('Could not open that paper.');
        return;
      }
      const { paper: loaded } = (await res.json()) as { paper: PaperProject };
      setPaper(loaded);
      const main = loaded.files.find((f) => f.name === loaded.mainFile) ?? loaded.files[0];
      if (main) {
        setActiveFileId(main.id);
        lastCompiledTargetIdRef.current = main.id;
        setCompiledTargetName(main.name);
        setCompiledSource(main.content);
        setCompiledFileMap(buildFileMap(loaded.files));
      }
      localStorage.setItem(LAST_PAPER_KEY, loaded.id);
      setDirty(false);
      setSaveMessage('Saved');
      setLastCompiledAt(nowTimeLabel());
      showToast(`Opened "${loaded.title}"`);
    } catch {
      showToast('Failed to load paper.');
    }
  };

  const handleCreateFromTemplate = (template: PaperTemplate, title: string): string | null => {
    const next = createProjectFromTemplate(template, title);
    paperRef.current = next;
    setPaper(next);
    const main = next.files[0];
    setActiveFileId(main.id);
    lastCompiledTargetIdRef.current = main.id;
    setCompiledTargetName(main.name);
    setCompiledSource(main.content);
    setCompiledFileMap(buildFileMap(next.files));
    setDirty(true);
    setSaveMessage('Unsaved changes');
    void handleSavePaper(next);
    return null;
  };

  const handleDuplicatePaper = async (id: string) => {
    try {
      const res = await fetch(`/api/papers/${encodeURIComponent(id)}`);
      if (!res.ok) return;
      const { paper: source } = (await res.json()) as { paper: PaperProject };
      const now = new Date().toISOString();
      const copy: PaperProject = {
        ...source,
        id: `paper-${Date.now().toString(36)}`,
        title: `${source.title} (Copy)`,
        createdAt: now,
        updatedAt: now,
      };
      await fetch('/api/papers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(copy),
      });
      await refreshPapersList();
      showToast(`Duplicated "${source.title}"`);
    } catch {
      showToast('Unable to duplicate paper.');
    }
  };

  const handleDeletePaper = async (id: string) => {
    try {
      const res = await fetch(`/api/papers/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        showToast('Could not delete paper.');
        return;
      }
      if (localStorage.getItem(LAST_PAPER_KEY) === id) {
        localStorage.removeItem(LAST_PAPER_KEY);
      }
      await refreshPapersList();
      showToast('Deleted paper from storage');
    } catch {
      showToast('Unable to delete paper.');
    }
  };

  const handleJumpToSection = (item: OutlineItem) => {
    const target =
      paper.files.find((f) => f.name === compiledTargetName) ??
      compileTarget ??
      paper.files.find((f) => f.name === paper.mainFile) ??
      paper.files[0];
    if (target) setActiveFileId(target.id);
    setJumpToLine({ line: item.line, nonce: Date.now() });
    setMobilePane('editor');
    const el = document.getElementById(item.id);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleJumpToLine = (line: number) => {
    const target =
      paper.files.find((f) => f.name === compiledTargetName) ??
      compileTarget ??
      paper.files.find((f) => f.name === paper.mainFile) ??
      paper.files[0];
    if (target) setActiveFileId(target.id);
    setJumpToLine({ line, nonce: Date.now() });
    setMobilePane('editor');
  };

  // Global Escape key closes open modals
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPapersModal(null);
        setExportOpen(false);
        setStorageOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Resizable split divider drag handlers
  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (!draggingSplitRef.current || !workspaceRef.current) return;
      const rect = workspaceRef.current.getBoundingClientRect();
      const sidebarWidth = sidebarOpen ? 236 : 0;
      const available = Math.max(rect.width - sidebarWidth, 1);
      const relativeX = e.clientX - (rect.left + sidebarWidth);
      const pct = Math.min(72, Math.max(28, (relativeX / available) * 100));
      setSplitPercent(pct);
    };
    const onUp = () => {
      draggingSplitRef.current = false;
      document.body.style.cursor = '';
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [sidebarOpen]);

  return (
    <div className="h-screen w-screen flex flex-col overflow-hidden bg-[#101426] text-[#171A2B]">
      <TopBar
        onOpenPapers={() => {
          void refreshPapersList();
          setPapersModal('papers');
        }}
        onOpenTemplates={() => setPapersModal('templates')}
        onOpenStorage={() => setStorageOpen(true)}
        onOpenExport={() => setExportOpen(true)}
      />

      {/* Secondary Workspace Bar (Document title + save + sidebar toggle) */}
      <div className="h-11 shrink-0 px-3 sm:px-4 bg-[#171C36] text-[#F0EEFF] border-b border-[#272F52] flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <button
            type="button"
            onClick={() => setSidebarOpen((v) => !v)}
            aria-label={sidebarOpen ? 'Hide file sidebar' : 'Show file sidebar'}
            aria-expanded={sidebarOpen}
            className="hidden md:inline-flex p-1.5 rounded text-[#B8BEE0] hover:text-white hover:bg-white/10 transition-colors cursor-pointer shrink-0"
          >
            {sidebarOpen ? (
              <PanelLeftClose className="w-4 h-4" aria-hidden="true" />
            ) : (
              <PanelLeftOpen className="w-4 h-4" aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              void refreshPapersList();
              setPapersModal('papers');
            }}
            aria-label="Open saved papers"
            className="md:hidden inline-flex p-1.5 rounded text-[#B8BEE0] hover:text-white hover:bg-white/10 shrink-0 cursor-pointer"
          >
            <FolderOpen className="w-4 h-4" aria-hidden="true" />
          </button>

          <label htmlFor="paper-title-input" className="sr-only">
            Paper title
          </label>
          <input
            id="paper-title-input"
            type="text"
            value={paper.title}
            onChange={(e) => {
              setPaper((prev) => ({ ...prev, title: e.target.value }));
              setDirty(true);
              setSaveMessage('Unsaved changes');
            }}
            className="flex-1 min-w-0 max-w-lg px-2 py-1 text-sm font-semibold text-white bg-transparent hover:bg-white/8 focus:bg-[#0F1326] rounded border border-transparent focus:border-[#3D4778] focus:outline-none truncate"
          />
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <span className="hidden sm:inline text-xs text-[#A7AED0] whitespace-nowrap">
            {saveError ? (
              <button
                type="button"
                onClick={() => setStorageOpen(true)}
                title={saveError}
                className="text-[#FCA5A5] hover:text-[#FECACA] underline underline-offset-2 cursor-pointer"
              >
                {saveMessage}
              </button>
            ) : (
              saveMessage
            )}
            <span className="mx-1.5" aria-hidden="true">·</span>
            <button
              type="button"
              onClick={() => setStorageOpen(true)}
              className="hover:text-[#CFC0FF] underline-offset-2 hover:underline cursor-pointer"
            >
              {storageStatus.mode === 'vercel-blob' ? 'Vercel Blob' : 'Local'}
            </button>
          </span>

          <button
            type="button"
            onClick={() => void handleSavePaper()}
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#242B4D] hover:bg-[#31285C] border border-[#3C4573] disabled:opacity-60 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {dirty || saving ? (
              <Save className="w-3.5 h-3.5 text-[#B8A4F8]" aria-hidden="true" />
            ) : (
              <Check className="w-3.5 h-3.5 text-[#B8A4F8]" aria-hidden="true" />
            )}
            {saving ? 'Saving...' : 'Save'}
          </button>
        </div>
      </div>

      {/* Mobile Pane Switcher */}
      <div className="md:hidden shrink-0 px-3 py-1.5 bg-[#101426] border-b border-[#272F52] flex items-center gap-1">
        {(['files', 'editor', 'preview'] as const).map((pane) => (
          <button
            key={pane}
            type="button"
            onClick={() => setMobilePane(pane)}
            className={`flex-1 py-1.5 text-xs font-semibold rounded capitalize transition-colors cursor-pointer ${
              mobilePane === pane
                ? 'bg-[#2D2357] text-[#F1EDFF]'
                : 'text-[#A7AED0] hover:text-white'
            }`}
          >
            {pane}
          </button>
        ))}
      </div>

      {/* Main Workspace */}
      <main ref={workspaceRef} className="flex-1 flex min-h-0 overflow-hidden">
        {/* Desktop Sidebar */}
        {sidebarOpen && (
          <div className="hidden md:block w-[236px] shrink-0 h-full">
            <FileSidebar
              files={paper.files}
              folders={paper.folders ?? []}
              activeFileId={activeFile?.id ?? ''}
              mainFile={paper.mainFile}
              outline={parsed.outline}
              storageStatus={storageStatus}
              onSelectFile={setActiveFileId}
              onCreateFile={handleCreateFile}
              onCreateFolder={handleCreateFolder}
              onRenameFile={handleRenameFile}
              onRenameFolder={handleRenameFolder}
              onDeleteFiles={handleDeleteFiles}
              onDeleteFolder={handleDeleteFolder}
              onDownloadFile={(id) => void handleDownloadFile(id)}
              onMoveFilesToFolder={handleMoveFilesToFolder}
              onReorderAndMoveFiles={handleReorderAndMoveFiles}
              onUploadFile={handleUploadFile}
              onUploadError={showToast}
              onSetMainFile={handleSetMainFile}
              onJumpToSection={handleJumpToSection}
            />
          </div>
        )}

        {/* Mobile Files View */}
        {mobilePane === 'files' && (
          <div className="md:hidden flex-1 h-full">
            <FileSidebar
              files={paper.files}
              folders={paper.folders ?? []}
              activeFileId={activeFile?.id ?? ''}
              mainFile={paper.mainFile}
              outline={parsed.outline}
              storageStatus={storageStatus}
              onSelectFile={(id) => {
                setActiveFileId(id);
                setMobilePane('editor');
              }}
              onCreateFile={handleCreateFile}
              onCreateFolder={handleCreateFolder}
              onRenameFile={handleRenameFile}
              onRenameFolder={handleRenameFolder}
              onDeleteFiles={handleDeleteFiles}
              onDeleteFolder={handleDeleteFolder}
              onDownloadFile={(id) => void handleDownloadFile(id)}
              onMoveFilesToFolder={handleMoveFilesToFolder}
              onReorderAndMoveFiles={handleReorderAndMoveFiles}
              onUploadFile={handleUploadFile}
              onUploadError={showToast}
              onSetMainFile={handleSetMainFile}
              onJumpToSection={handleJumpToSection}
            />
          </div>
        )}

        {/* Editor + Preview Split Area (Desktop) */}
        <div className="hidden md:flex flex-1 min-w-0 h-full">
          <div style={{ width: `${splitPercent}%` }} className="h-full min-w-[260px]">
            {activeFile && isBinaryFile(activeFile) ? (
              <AssetViewer
                file={activeFile}
                onDownload={(id) => void handleDownloadFile(id)}
                onCopySnippet={showToast}
              />
            ) : (
              <LatexCodeEditor
                filename={activeFile?.name ?? 'main.tex'}
                value={activeFile?.content ?? ''}
                wordCount={stats.words}
                darkEditor={darkEditor}
                jumpToLine={jumpToLine}
                onChange={handleUpdateFileContent}
                onToggleTheme={() => setDarkEditor((v) => !v)}
                onRequestSave={() => void handleSavePaper()}
                onRequestCompile={handleManualRecompile}
              />
            )}
          </div>

          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize editor and preview panes"
            onMouseDown={() => {
              draggingSplitRef.current = true;
              document.body.style.cursor = 'col-resize';
            }}
            className="w-1.5 shrink-0 bg-[#1B213E] hover:bg-[#5B3BA8] active:bg-[#6E4BC4] border-x border-[#0E1224] cursor-col-resize transition-colors"
          />

          <div className="flex-1 min-w-[280px] h-full">
            <PdfPreview
              parsed={parsed}
              assets={assetMap}
              autoCompile={autoCompile}
              compiling={compiling}
              lastCompiledAt={lastCompiledAt}
              onRecompile={handleManualRecompile}
              onToggleAutoCompile={() => setAutoCompile((v) => !v)}
              onJumpToLine={handleJumpToLine}
              previewingFileName={compiledTargetName ? getFileBaseName(compiledTargetName) : undefined}
              mainFileName={getFileBaseName(paper.mainFile)}
              onSetMainFile={
                isSecondaryPreview
                  ? () => {
                      const target = paper.files.find((f) => f.name === compiledTargetName);
                      if (target) handleSetMainFile(target.id);
                    }
                  : undefined
              }
              onBackToMain={isSecondaryPreview ? handleBackToMain : undefined}
            />
          </div>
        </div>

        {/* Mobile Editor View */}
        {mobilePane === 'editor' && (
          <div className="md:hidden flex-1 min-w-0 h-full">
            {activeFile && isBinaryFile(activeFile) ? (
              <AssetViewer
                file={activeFile}
                onDownload={(id) => void handleDownloadFile(id)}
                onCopySnippet={showToast}
              />
            ) : (
              <LatexCodeEditor
                filename={activeFile?.name ?? 'main.tex'}
                value={activeFile?.content ?? ''}
                wordCount={stats.words}
                darkEditor={darkEditor}
                jumpToLine={jumpToLine}
                onChange={handleUpdateFileContent}
                onToggleTheme={() => setDarkEditor((v) => !v)}
                onRequestSave={() => void handleSavePaper()}
                onRequestCompile={handleManualRecompile}
              />
            )}
          </div>
        )}

        {/* Mobile Preview View */}
        {mobilePane === 'preview' && (
          <div className="md:hidden flex-1 min-w-0 h-full">
            <PdfPreview
              parsed={parsed}
              assets={assetMap}
              autoCompile={autoCompile}
              compiling={compiling}
              lastCompiledAt={lastCompiledAt}
              onRecompile={handleManualRecompile}
              onToggleAutoCompile={() => setAutoCompile((v) => !v)}
              onJumpToLine={handleJumpToLine}
              previewingFileName={compiledTargetName ? getFileBaseName(compiledTargetName) : undefined}
              mainFileName={getFileBaseName(paper.mainFile)}
              onSetMainFile={
                isSecondaryPreview
                  ? () => {
                      const target = paper.files.find((f) => f.name === compiledTargetName);
                      if (target) handleSetMainFile(target.id);
                    }
                  : undefined
              }
              onBackToMain={isSecondaryPreview ? handleBackToMain : undefined}
            />
          </div>
        )}
      </main>

      {/* Modals */}
      {papersModal && (
        <PapersModal
          initialTab={papersModal}
          papers={papersList}
          activePaperId={paper.id}
          loading={loadingPapers}
          storageStatus={storageStatus}
          onClose={() => setPapersModal(null)}
          onOpenPaper={(id) => void handleOpenPaper(id)}
          onCreateFromTemplate={handleCreateFromTemplate}
          onDeletePaper={(id) => void handleDeletePaper(id)}
          onDuplicatePaper={(id) => void handleDuplicatePaper(id)}
        />
      )}

      {exportOpen && (
        <ExportModal
          paperTitle={
            isSecondaryPreview && parsed.title !== 'Untitled Document'
              ? parsed.title
              : paper.title
          }
          mainFile={compiledTargetName || paper.mainFile}
          files={paper.files}
          parsed={parsed}
          stats={stats}
          onClose={() => setExportOpen(false)}
          onNotify={showToast}
        />
      )}

      {storageOpen && (
        <StorageModal
          paper={paper}
          storageStatus={storageStatus}
          saving={saving}
          saveError={saveError}
          checkingStatus={checkingStorage}
          onRefreshStatus={refreshStorageStatus}
          onSaveNow={() => void handleSavePaper()}
          onClose={() => setStorageOpen(false)}
        />
      )}

      {/* Subtle Toast Notification */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 right-5 z-50 px-4 py-2.5 bg-[#171C36] text-white text-xs font-medium rounded-md shadow-lg border border-[#343E6B]"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
