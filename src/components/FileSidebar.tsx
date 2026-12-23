import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  File as FileIcon,
  FileCode2,
  FilePlus2,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  Image as ImageIcon,
  ListTree,
  MoreVertical,
  Star,
  Upload,
} from 'lucide-react';
import type { OutlineItem, PaperFile, StorageStatus } from '../types';
import {
  collectAllFolders,
  getFileBaseName,
  getFileDir,
  inferLanguageFromName,
  isLatexDocFileName,
} from '../utils/fileTree';

interface FileSidebarProps {
  files: PaperFile[];
  folders: string[];
  activeFileId: string;
  mainFile: string;
  outline: OutlineItem[];
  storageStatus: StorageStatus;
  onSelectFile: (id: string) => void;
  onCreateFile: (name: string) => string | null;
  onCreateFolder: (name: string) => string | null;
  onRenameFile: (id: string, newBaseName: string) => string | null;
  onRenameFolder: (oldPath: string, newPath: string) => string | null;
  onDeleteFiles: (ids: string[]) => void;
  onDeleteFolder: (folderPath: string) => void;
  onDownloadFile: (id: string) => void;
  onMoveFilesToFolder: (ids: string[], targetFolder: string) => void;
  onReorderAndMoveFiles: (ids: string[], targetFileId: string, position: 'before' | 'after') => void;
  onUploadFile: (
    name: string,
    content: string,
    meta?: {
      language: PaperFile['language'];
      encoding: 'utf8' | 'base64';
      mimeType: string;
      sizeBytes: number;
    }
  ) => void;
  onUploadError?: (msg: string) => void;
  onSetMainFile?: (id: string) => void;
  onJumpToSection: (item: OutlineItem) => void;
}

type OpenMenuState =
  | { kind: 'file'; id: string; top: number; left: number }
  | { kind: 'folder'; path: string; top: number; left: number }
  | null;

type DragOverState =
  | { kind: 'folder'; path: string }
  | { kind: 'file'; id: string; position: 'before' | 'after' }
  | { kind: 'root' }
  | null;

export function FileSidebar({
  files,
  folders,
  activeFileId,
  mainFile,
  outline,
  storageStatus,
  onSelectFile,
  onCreateFile,
  onCreateFolder,
  onRenameFile,
  onRenameFolder,
  onDeleteFiles,
  onDeleteFolder,
  onDownloadFile,
  onMoveFilesToFolder,
  onReorderAndMoveFiles,
  onUploadFile,
  onUploadError,
  onSetMainFile,
  onJumpToSection,
}: FileSidebarProps) {
  const [creatingMode, setCreatingMode] = useState<'file' | 'folder' | null>(null);
  const [newName, setNewName] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [outlineOpen, setOutlineOpen] = useState(true);
  const [collapsedFolders, setCollapsedFolders] = useState<Set<string>>(new Set());

  // Multi-select state
  const [selectedIds, setSelectedIds] = useState<string[]>(() => (activeFileId ? [activeFileId] : []));
  const [selectionAnchorId, setSelectionAnchorId] = useState<string | null>(activeFileId || null);

  // 3-dot popup menu state
  const [openMenu, setOpenMenu] = useState<OpenMenuState>(null);

  // Inline rename state
  const [renamingFileId, setRenamingFileId] = useState<string | null>(null);
  const [renamingFolderPath, setRenamingFolderPath] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [renameError, setRenameError] = useState<string | null>(null);

  // Drag & drop state
  const [draggingIds, setDraggingIds] = useState<string[]>([]);
  const [dragOver, setDragOver] = useState<DragOverState>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const renameInputRef = useRef<HTMLInputElement>(null);
  const listScrollRef = useRef<HTMLDivElement>(null);

  const allFolders = useMemo(() => collectAllFolders(files, folders), [files, folders]);

  // Keep selectedIds pruned when files are deleted/switched
  useEffect(() => {
    const valid = new Set(files.map((f) => f.id));
    setSelectedIds((prev) => {
      const next = prev.filter((id) => valid.has(id));
      if (next.length === 0 && activeFileId && valid.has(activeFileId)) {
        return [activeFileId];
      }
      return next.length === prev.length ? prev : next;
    });
  }, [files, activeFileId]);

  // Highlight newly activated file (e.g., uploaded or newly created)
  useEffect(() => {
    if (!activeFileId) return;
    setSelectedIds((prev) => (prev.includes(activeFileId) ? prev : [activeFileId]));
    setSelectionAnchorId(activeFileId);
  }, [activeFileId]);

  // Close popup on outside click, Escape, or scroll
  useEffect(() => {
    if (!openMenu) return;
    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (menuRef.current && menuRef.current.contains(target)) return;
      if ((e.target as HTMLElement)?.closest('[data-row-menu-trigger="true"]')) return;
      setOpenMenu(null);
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenMenu(null);
    };
    const handleScroll = () => setOpenMenu(null);
    window.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    const scroller = listScrollRef.current;
    scroller?.addEventListener('scroll', handleScroll);
    return () => {
      window.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
      scroller?.removeEventListener('scroll', handleScroll);
    };
  }, [openMenu]);

  // Focus and select stem when entering inline rename
  useEffect(() => {
    if (!renamingFileId && !renamingFolderPath) return;
    const el = renameInputRef.current;
    if (!el) return;
    el.focus();
    const dotIdx = renamingFileId ? el.value.lastIndexOf('.') : -1;
    if (dotIdx > 0) {
      el.setSelectionRange(0, dotIdx);
    } else {
      el.select();
    }
  }, [renamingFileId, renamingFolderPath]);

  // Build visible ordered file list for Shift+Click range selection
  const treeData = useMemo(() => {
    const folderChildren = new Map<string, string[]>();
    const filesByDir = new Map<string, PaperFile[]>();

    const ensureFolder = (p: string) => {
      if (!folderChildren.has(p)) folderChildren.set(p, []);
    };
    ensureFolder('');
    for (const f of allFolders) {
      ensureFolder(f);
      const parent = getFileDir(f);
      ensureFolder(parent);
      folderChildren.get(parent)!.push(f);
    }
    for (const file of files) {
      const dir = getFileDir(file.name);
      if (!filesByDir.has(dir)) filesByDir.set(dir, []);
      filesByDir.get(dir)!.push(file);
    }

    const visibleFileOrder: string[] = [];
    const walkOrder = (dir: string) => {
      const subFolders = folderChildren.get(dir) ?? [];
      for (const sf of subFolders) {
        if (!collapsedFolders.has(sf)) walkOrder(sf);
      }
      const dirFiles = filesByDir.get(dir) ?? [];
      for (const file of dirFiles) visibleFileOrder.push(file.id);
    };
    walkOrder('');

    return { folderChildren, filesByDir, visibleFileOrder };
  }, [allFolders, files, collapsedFolders]);

  const handleSubmitCreate = (e: React.FormEvent) => {
    e.preventDefault();
    const err =
      creatingMode === 'folder' ? onCreateFolder(newName) : onCreateFile(newName);
    if (err) {
      setFormError(err);
      return;
    }
    setNewName('');
    setFormError(null);
    setCreatingMode(null);
  };

  const handleUploadChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = Array.from(e.target.files ?? []);
    if (fileList.length === 0) return;

    const MAX_RAW_BINARY_BYTES = Math.floor(3.8 * 1024 * 1024);
    const MAX_RAW_TEXT_BYTES = 2 * 1024 * 1024;

    for (const file of fileList) {
      const language = inferLanguageFromName(file.name, file.type);
      const isBinary = language === 'image' || language === 'binary';
      const maxBytes = isBinary ? MAX_RAW_BINARY_BYTES : MAX_RAW_TEXT_BYTES;
      if (file.size > maxBytes) {
        onUploadError?.(
          `"${file.name}" is too large (${(file.size / (1024 * 1024)).toFixed(1)} MB). Max ${isBinary ? '3.8' : '2.0'} MB per uploaded file.`
        );
        continue;
      }

      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          onUploadFile(file.name, reader.result, {
            language,
            encoding: isBinary ? 'base64' : 'utf8',
            mimeType: file.type || (isBinary ? 'application/octet-stream' : 'text/plain'),
            sizeBytes: file.size,
          });
        }
      };
      reader.onerror = () => {
        onUploadError?.(`Could not read "${file.name}".`);
      };
      if (isBinary) {
        reader.readAsDataURL(file);
      } else {
        reader.readAsText(file);
      }
    }
    e.target.value = '';
  };

  const handleFileClick = (e: React.MouseEvent, file: PaperFile) => {
    if (renamingFileId === file.id) return;
    const isMeta = e.metaKey || e.ctrlKey;
    const isShift = e.shiftKey;

    if (isShift && selectionAnchorId) {
      const order = treeData.visibleFileOrder;
      const a = order.indexOf(selectionAnchorId);
      const b = order.indexOf(file.id);
      if (a !== -1 && b !== -1) {
        const [start, end] = a < b ? [a, b] : [b, a];
        const range = order.slice(start, end + 1);
        setSelectedIds(range);
        onSelectFile(file.id);
        return;
      }
    }

    if (isMeta) {
      setSelectedIds((prev) => {
        if (prev.includes(file.id)) {
          const next = prev.filter((id) => id !== file.id);
          return next.length === 0 ? [file.id] : next;
        }
        return [...prev, file.id];
      });
      setSelectionAnchorId(file.id);
      onSelectFile(file.id);
      return;
    }

    setSelectedIds([file.id]);
    setSelectionAnchorId(file.id);
    onSelectFile(file.id);
  };

  const openMenuAtTrigger = (
    e: React.MouseEvent<HTMLButtonElement>,
    menu: { kind: 'file'; id: string } | { kind: 'folder'; path: string }
  ) => {
    e.stopPropagation();
    const rect = e.currentTarget.getBoundingClientRect();
    const menuWidth = 176;
    const menuHeight = menu.kind === 'file' ? 164 : 88;
    const left = Math.min(window.innerWidth - menuWidth - 8, Math.max(8, rect.left));
    const top =
      rect.bottom + 4 + menuHeight > window.innerHeight
        ? Math.max(8, rect.top - menuHeight - 4)
        : rect.bottom + 4;

    if (menu.kind === 'file') {
      if (openMenu?.kind === 'file' && openMenu.id === menu.id) {
        setOpenMenu(null);
      } else {
        setOpenMenu({ kind: 'file', id: menu.id, top, left });
      }
    } else {
      if (openMenu?.kind === 'folder' && openMenu.path === menu.path) {
        setOpenMenu(null);
      } else {
        setOpenMenu({ kind: 'folder', path: menu.path, top, left });
      }
    }
  };

  const startRenameFile = (file: PaperFile) => {
    setOpenMenu(null);
    setRenamingFolderPath(null);
    setRenamingFileId(file.id);
    setRenameValue(getFileBaseName(file.name));
    setRenameError(null);
  };

  const startRenameFolder = (folderPath: string) => {
    setOpenMenu(null);
    setRenamingFileId(null);
    setRenamingFolderPath(folderPath);
    setRenameValue(folderPath);
    setRenameError(null);
  };

  const commitRenameFile = (fileId: string) => {
    const trimmed = renameValue.trim();
    const existing = files.find((f) => f.id === fileId);
    if (!existing || !trimmed || trimmed === getFileBaseName(existing.name)) {
      setRenamingFileId(null);
      setRenameError(null);
      return;
    }
    const err = onRenameFile(fileId, trimmed);
    if (err) {
      setRenameError(err);
      return;
    }
    setRenamingFileId(null);
    setRenameError(null);
  };

  const commitRenameFolder = (oldPath: string) => {
    const trimmed = renameValue.trim();
    if (!trimmed || trimmed === oldPath) {
      setRenamingFolderPath(null);
      setRenameError(null);
      return;
    }
    const err = onRenameFolder(oldPath, trimmed);
    if (err) {
      setRenameError(err);
      return;
    }
    setRenamingFolderPath(null);
    setRenameError(null);
  };

  const toggleFolder = (folderPath: string) => {
    setCollapsedFolders((prev) => {
      const next = new Set(prev);
      if (next.has(folderPath)) next.delete(folderPath);
      else next.add(folderPath);
      return next;
    });
  };

  const handleDragStartFile = (e: React.DragEvent<HTMLLIElement>, file: PaperFile) => {
    if (renamingFileId) {
      e.preventDefault();
      return;
    }
    const ids = selectedIds.includes(file.id) ? selectedIds : [file.id];
    if (!selectedIds.includes(file.id)) {
      setSelectedIds([file.id]);
      setSelectionAnchorId(file.id);
    }
    setDraggingIds(ids);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('application/x-leafpress-files', JSON.stringify(ids));
    e.dataTransfer.setData('text/plain', ids.join(','));

    if (ids.length > 1) {
      const badge = document.createElement('div');
      badge.textContent = `${ids.length} files`;
      badge.style.position = 'fixed';
      badge.style.top = '-999px';
      badge.style.left = '-999px';
      badge.style.padding = '4px 10px';
      badge.style.borderRadius = '6px';
      badge.style.background = '#5B3BA8';
      badge.style.color = '#ffffff';
      badge.style.fontSize = '12px';
      badge.style.fontWeight = '600';
      document.body.appendChild(badge);
      e.dataTransfer.setDragImage(badge, 12, 12);
      setTimeout(() => badge.remove(), 0);
    }
  };

  const readDraggedIds = (e: React.DragEvent): string[] => {
    if (draggingIds.length > 0) return draggingIds;
    try {
      const raw = e.dataTransfer.getData('application/x-leafpress-files');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed.filter((x): x is string => typeof x === 'string');
      }
    } catch {
      // Ignore malformed drag payload
    }
    return [];
  };

  const clearDrag = () => {
    setDraggingIds([]);
    setDragOver(null);
  };

  const renderFileRow = (file: PaperFile, depth: number) => {
    const isActive = file.id === activeFileId;
    const isSelected = selectedIds.includes(file.id);
    const isMain = file.name === mainFile;
    const isMenuOpen = openMenu?.kind === 'file' && openMenu.id === file.id;
    const isRenaming = renamingFileId === file.id;
    const baseName = getFileBaseName(file.name);
    const isDragging = draggingIds.includes(file.id);
    const dropBefore = dragOver?.kind === 'file' && dragOver.id === file.id && dragOver.position === 'before';
    const dropAfter = dragOver?.kind === 'file' && dragOver.id === file.id && dragOver.position === 'after';

    return (
      <li
        key={file.id}
        draggable={!isRenaming}
        onDragStart={(e) => handleDragStartFile(e, file)}
        onDragEnd={clearDrag}
        onDragOver={(e) => {
          e.preventDefault();
          e.stopPropagation();
          e.dataTransfer.dropEffect = 'move';
          const rect = e.currentTarget.getBoundingClientRect();
          const pos: 'before' | 'after' = e.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
          setDragOver({ kind: 'file', id: file.id, position: pos });
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node)) {
            setDragOver((cur) => (cur?.kind === 'file' && cur.id === file.id ? null : cur));
          }
        }}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          const ids = readDraggedIds(e);
          const rect = e.currentTarget.getBoundingClientRect();
          const pos: 'before' | 'after' = e.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
          clearDrag();
          if (ids.length > 0) {
            onReorderAndMoveFiles(ids, file.id, pos);
          }
        }}
        style={{ paddingLeft: `${depth * 12}px` }}
        className={`relative group flex items-center rounded transition-opacity ${
          isDragging ? 'opacity-45' : ''
        }`}
      >
        {dropBefore && (
          <div className="pointer-events-none absolute left-1 right-1 top-0 h-[2px] bg-[#B8A4F8] rounded-full z-10" />
        )}
        {dropAfter && (
          <div className="pointer-events-none absolute left-1 right-1 bottom-0 h-[2px] bg-[#B8A4F8] rounded-full z-10" />
        )}

        {isRenaming ? (
          <div className="flex-1 flex flex-col py-0.5 px-1">
            <input
              ref={renameInputRef}
              type="text"
              value={renameValue}
              aria-label={`Rename ${baseName}`}
              onChange={(e) => {
                setRenameValue(e.target.value);
                if (renameError) setRenameError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  commitRenameFile(file.id);
                } else if (e.key === 'Escape') {
                  setRenamingFileId(null);
                  setRenameError(null);
                }
              }}
              onBlur={() => commitRenameFile(file.id)}
              className="w-full px-2 py-1 text-xs bg-[#0F1326] border border-[#B8A4F8] rounded text-white focus:outline-none"
            />
            {renameError && (
              <span role="alert" className="text-[10.5px] text-[#FCA5A5] mt-0.5 px-1">
                {renameError}
              </span>
            )}
          </div>
        ) : (
          <>
            <button
              type="button"
              onClick={(e) => handleFileClick(e, file)}
              aria-current={isActive ? 'true' : undefined}
              data-file-name={file.name}
              data-selected={isSelected ? 'true' : 'false'}
              className={`flex-1 min-w-0 flex items-center gap-2 px-2 py-1.5 rounded text-left text-xs transition-colors cursor-pointer ${
                isSelected
                  ? isActive
                    ? 'bg-[#2D2357] text-[#F1EDFF] font-semibold ring-1 ring-inset ring-[#6E4BC4]/70'
                    : 'bg-[#261F49] text-[#EAE6FF] ring-1 ring-inset ring-[#5B3BA8]/60'
                  : 'text-[#CBD0EB] hover:bg-white/8 hover:text-white'
              }`}
            >
              {file.language === 'bib' ? (
                <FileText className="w-3.5 h-3.5 shrink-0 text-[#E5B073]" aria-hidden="true" />
              ) : file.language === 'image' ? (
                <ImageIcon className="w-3.5 h-3.5 shrink-0 text-[#7DD3FC]" aria-hidden="true" />
              ) : file.language === 'binary' ? (
                <FileIcon className="w-3.5 h-3.5 shrink-0 text-[#C4B5FD]" aria-hidden="true" />
              ) : (
                <FileCode2
                  className={`w-3.5 h-3.5 shrink-0 ${isActive || isSelected ? 'text-[#B8A4F8]' : 'text-[#8E95B8]'}`}
                  aria-hidden="true"
                />
              )}
              <span className="truncate">{baseName}</span>
              {isMain && (
                <Star
                  className="w-3 h-3 shrink-0 text-[#B8A4F8] fill-[#B8A4F8]/25 ml-auto"
                  aria-label="Main document"
                />
              )}
            </button>
            <button
              type="button"
              data-row-menu-trigger="true"
              onClick={(e) => openMenuAtTrigger(e, { kind: 'file', id: file.id })}
              aria-label={`More options for ${baseName}`}
              aria-haspopup="menu"
              aria-expanded={isMenuOpen}
              title={`Options for ${baseName}`}
              className={`shrink-0 w-6 h-6 mr-0.5 flex items-center justify-center rounded-full transition-colors cursor-pointer ${
                isMenuOpen
                  ? 'bg-[#5B3BA8] text-white ring-1 ring-[#B8A4F8] opacity-100'
                  : isActive
                  ? 'text-[#CFC0FF] hover:bg-white/12 opacity-100'
                  : 'text-[#989FC2] hover:text-white hover:bg-white/12 opacity-0 group-hover:opacity-100 focus-visible:opacity-100'
              }`}
            >
              <MoreVertical className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </>
        )}
      </li>
    );
  };

  const renderFolderTree = (parentDir: string, depth: number): React.ReactNode => {
    const subFolders = treeData.folderChildren.get(parentDir) ?? [];
    const dirFiles = treeData.filesByDir.get(parentDir) ?? [];

    return (
      <>
        {subFolders.map((folderPath) => {
          const folderName = getFileBaseName(folderPath);
          const isCollapsed = collapsedFolders.has(folderPath);
          const isDropTarget = dragOver?.kind === 'folder' && dragOver.path === folderPath;
          const isMenuOpen = openMenu?.kind === 'folder' && openMenu.path === folderPath;
          const isRenaming = renamingFolderPath === folderPath;

          return (
            <React.Fragment key={folderPath}>
              <li
                data-folder-path={folderPath}
                onDragOver={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  e.dataTransfer.dropEffect = 'move';
                  setDragOver({ kind: 'folder', path: folderPath });
                }}
                onDragLeave={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                    setDragOver((cur) => (cur?.kind === 'folder' && cur.path === folderPath ? null : cur));
                  }
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  const ids = readDraggedIds(e);
                  clearDrag();
                  if (ids.length > 0) {
                    onMoveFilesToFolder(ids, folderPath);
                    setCollapsedFolders((prev) => {
                      const next = new Set(prev);
                      next.delete(folderPath);
                      return next;
                    });
                  }
                }}
                style={{ paddingLeft: `${depth * 12}px` }}
                className={`group flex items-center rounded transition-colors ${
                  isDropTarget ? 'bg-[#2D2357] ring-1 ring-inset ring-[#B8A4F8]' : ''
                }`}
              >
                {isRenaming ? (
                  <div className="flex-1 flex flex-col py-0.5 px-1">
                    <input
                      ref={renameInputRef}
                      type="text"
                      value={renameValue}
                      aria-label={`Rename folder ${folderName}`}
                      onChange={(e) => {
                        setRenameValue(e.target.value);
                        if (renameError) setRenameError(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          commitRenameFolder(folderPath);
                        } else if (e.key === 'Escape') {
                          setRenamingFolderPath(null);
                          setRenameError(null);
                        }
                      }}
                      onBlur={() => commitRenameFolder(folderPath)}
                      className="w-full px-2 py-1 text-xs bg-[#0F1326] border border-[#B8A4F8] rounded text-white focus:outline-none"
                    />
                    {renameError && (
                      <span role="alert" className="text-[10.5px] text-[#FCA5A5] mt-0.5 px-1">
                        {renameError}
                      </span>
                    )}
                  </div>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => toggleFolder(folderPath)}
                      aria-expanded={!isCollapsed}
                      className="flex-1 min-w-0 flex items-center gap-1.5 px-1.5 py-1.5 rounded text-left text-xs font-medium text-[#D5DAF2] hover:bg-white/8 hover:text-white cursor-pointer"
                    >
                      {isCollapsed ? (
                        <ChevronRight className="w-3 h-3 shrink-0 text-[#8E95B8]" aria-hidden="true" />
                      ) : (
                        <ChevronDown className="w-3 h-3 shrink-0 text-[#8E95B8]" aria-hidden="true" />
                      )}
                      {isCollapsed ? (
                        <Folder className="w-3.5 h-3.5 shrink-0 text-[#A792EA]" aria-hidden="true" />
                      ) : (
                        <FolderOpen className="w-3.5 h-3.5 shrink-0 text-[#B8A4F8]" aria-hidden="true" />
                      )}
                      <span className="truncate">{folderName}</span>
                    </button>
                    <button
                      type="button"
                      data-row-menu-trigger="true"
                      onClick={(e) => openMenuAtTrigger(e, { kind: 'folder', path: folderPath })}
                      aria-label={`More options for folder ${folderName}`}
                      aria-haspopup="menu"
                      aria-expanded={isMenuOpen}
                      className={`shrink-0 w-6 h-6 mr-0.5 flex items-center justify-center rounded-full transition-colors cursor-pointer ${
                        isMenuOpen
                          ? 'bg-[#5B3BA8] text-white ring-1 ring-[#B8A4F8] opacity-100'
                          : 'text-[#989FC2] hover:text-white hover:bg-white/12 opacity-0 group-hover:opacity-100 focus-visible:opacity-100'
                      }`}
                    >
                      <MoreVertical className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </>
                )}
              </li>
              {!isCollapsed && renderFolderTree(folderPath, depth + 1)}
            </React.Fragment>
          );
        })}
        {dirFiles.map((file) => renderFileRow(file, depth))}
      </>
    );
  };

  // Compute menu delete target
  const activeMenuFile =
    openMenu?.kind === 'file' ? files.find((f) => f.id === openMenu.id) ?? null : null;
  const menuDeleteIds = activeMenuFile
    ? selectedIds.includes(activeMenuFile.id) && selectedIds.length > 1
      ? selectedIds
      : [activeMenuFile.id]
    : [];
  const canDeleteMenuFiles = activeMenuFile
    ? files.length - menuDeleteIds.length >= 1
    : false;

  return (
    <aside
      aria-label="Project files and outline"
      className="h-full w-full flex flex-col bg-[#141930] text-[#DDE1F5] border-r border-[#272F52] select-none"
    >
      {/* Files Header */}
      <div className="px-3 py-2.5 flex items-center justify-between border-b border-[#252C4C] bg-[#1B213E]">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-[#F0EEFF]">
          <FolderOpen className="w-3.5 h-3.5 text-[#9EA6CE]" aria-hidden="true" />
          <span>Files</span>
        </div>
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={() => {
              setCreatingMode((m) => (m === 'file' ? null : 'file'));
              setNewName('');
              setFormError(null);
            }}
            aria-label="New file"
            title="New file"
            className={`p-1.5 rounded transition-colors cursor-pointer ${
              creatingMode === 'file'
                ? 'text-white bg-[#5B3BA8]'
                : 'text-[#A7AED0] hover:text-white hover:bg-white/10'
            }`}
          >
            <FilePlus2 className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => {
              setCreatingMode((m) => (m === 'folder' ? null : 'folder'));
              setNewName('');
              setFormError(null);
            }}
            aria-label="New folder"
            title="New folder"
            className={`p-1.5 rounded transition-colors cursor-pointer ${
              creatingMode === 'folder'
                ? 'text-white bg-[#5B3BA8]'
                : 'text-[#A7AED0] hover:text-white hover:bg-white/10'
            }`}
          >
            <FolderPlus className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            aria-label="Upload file"
            title="Upload any file (images, .tex, .bib, .pdf, etc.)"
            className="p-1.5 rounded text-[#A7AED0] hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
          <input
            ref={fileInputRef}
            type="file"
            multiple
            onChange={handleUploadChange}
            className="hidden"
          />
        </div>
      </div>

      {/* Inline New File / Folder Form */}
      {creatingMode && (
        <form onSubmit={handleSubmitCreate} className="px-3 py-2.5 border-b border-[#252C4C] bg-[#0F1326]">
          <label htmlFor="new-entry-name" className="block text-[11px] font-medium text-[#C2C8E6] mb-1">
            {creatingMode === 'folder' ? 'Folder name' : 'File name'}
          </label>
          <input
            id="new-entry-name"
            type="text"
            value={newName}
            onChange={(e) => {
              setNewName(e.target.value);
              if (formError) setFormError(null);
            }}
            placeholder={creatingMode === 'folder' ? 'sections' : 'sections.tex'}
            autoFocus
            className="w-full px-2.5 py-1.5 text-xs bg-[#1B213E] border border-[#343E6B] rounded focus:outline-none focus:border-[#B8A4F8] text-white placeholder-[#7A83AB]"
          />
          {formError && (
            <p role="alert" className="mt-1 text-[11px] text-[#FCA5A5]">
              {formError}
            </p>
          )}
          <div className="mt-2 flex items-center justify-end gap-1.5">
            <button
              type="button"
              onClick={() => {
                setCreatingMode(null);
                setFormError(null);
                setNewName('');
              }}
              className="px-2 py-1 text-[11px] font-medium text-[#A7AED0] hover:text-white cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-2.5 py-1 text-[11px] font-semibold text-white bg-[#5B3BA8] hover:bg-[#6E4BC4] rounded cursor-pointer"
            >
              {creatingMode === 'folder' ? 'Add folder' : 'Add file'}
            </button>
          </div>
        </form>
      )}

      {/* File & Folder Tree */}
      <div ref={listScrollRef} className="flex-1 overflow-y-auto ide-scroll py-1.5 flex flex-col">
        <div
          data-root-drop="true"
          onDragOver={(e) => {
            if (draggingIds.length === 0) return;
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
            setDragOver({ kind: 'root' });
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node)) {
              setDragOver((cur) => (cur?.kind === 'root' ? null : cur));
            }
          }}
          onDrop={(e) => {
            e.preventDefault();
            const ids = readDraggedIds(e);
            clearDrag();
            if (ids.length > 0) {
              onMoveFilesToFolder(ids, '');
            }
          }}
          className={`px-1.5 pb-3 transition-colors rounded ${
            dragOver?.kind === 'root' ? 'bg-[#2D2357]/35 ring-1 ring-inset ring-dashed ring-[#B8A4F8]/70' : ''
          }`}
        >
          {files.length === 0 && allFolders.length === 0 ? (
            <div className="px-2 py-4 text-xs text-[#989FC2]">
              No files yet. Click the add icon above to create a LaTeX file.
            </div>
          ) : (
            <ul className="space-y-0.5">{renderFolderTree('', 0)}</ul>
          )}
        </div>

        {/* File Outline / Table of Contents */}
        <div className="mt-2 border-t border-[#252C4C]">
          <button
            type="button"
            onClick={() => setOutlineOpen((o) => !o)}
            aria-expanded={outlineOpen}
            className="w-full px-3 py-2 flex items-center justify-between text-xs font-semibold text-[#F0EEFF] hover:bg-white/6 cursor-pointer"
          >
            <span className="flex items-center gap-1.5">
              <ListTree className="w-3.5 h-3.5 text-[#9EA6CE]" aria-hidden="true" />
              Outline
            </span>
            <span className="text-[11px] font-normal tabular-nums text-[#989FC2]">
              {outline.length}
            </span>
          </button>
          {outlineOpen && (
            <div className="px-1.5 pb-3">
              {outline.length === 0 ? (
                <p className="px-2 py-1.5 text-[11px] text-[#989FC2]">
                  Add \section&#123;...&#125; headings to build your outline.
                </p>
              ) : (
                <ul className="space-y-0.5">
                  {outline.map((item) => (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() => onJumpToSection(item)}
                        style={{ paddingLeft: `${(item.level - 1) * 10 + 8}px` }}
                        className="w-full pr-2 py-1 text-left text-[11.5px] text-[#C0C6E6] hover:bg-white/8 hover:text-[#CFC0FF] rounded transition-colors flex items-baseline gap-1.5 cursor-pointer"
                      >
                        {item.number && (
                          <span className="tabular-nums text-[#8E95B8] shrink-0">
                            {item.number}
                          </span>
                        )}
                        <span className="truncate">{item.title}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Quiet bottom metadata */}
      <div className="px-3 py-2 border-t border-[#252C4C] bg-[#101426] text-[11px] text-[#989FC2] flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 truncate">
          <span className="tabular-nums shrink-0">
            {files.length} {files.length === 1 ? 'file' : 'files'}
          </span>
          <span aria-hidden="true">·</span>
          <span className="truncate">
            {storageStatus.mode === 'vercel-blob' ? 'Vercel Blob' : 'Local storage'}
          </span>
        </div>
        {selectedIds.length > 1 && (
          <button
            type="button"
            onClick={() => setSelectedIds(activeFileId ? [activeFileId] : [])}
            title="Clear multi-selection"
            className="text-[11px] font-medium text-[#B8A4F8] hover:text-white shrink-0 cursor-pointer"
          >
            {selectedIds.length} selected
          </button>
        )}
      </div>

      {/* Fixed-position 3-dot Edit Popup Menu (Rename, Download, Delete) */}
      {openMenu && (
        <div
          ref={menuRef}
          role="menu"
          style={{ top: openMenu.top, left: openMenu.left }}
          className="fixed z-50 min-w-[172px] py-1.5 bg-[#151A30] border border-[#36406C] rounded-md shadow-2xl text-[13px] text-[#EAEBF6]"
        >
          {openMenu.kind === 'file' && activeMenuFile && (
            <>
              {onSetMainFile &&
                isLatexDocFileName(activeMenuFile.name) &&
                activeMenuFile.name !== mainFile && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      onSetMainFile(activeMenuFile.id);
                      setOpenMenu(null);
                    }}
                    className="w-full px-4 py-2 text-left text-[#DDD3FF] hover:bg-[#5B3BA8]/35 hover:text-white transition-colors cursor-pointer"
                  >
                    Set as main
                  </button>
                )}
              <button
                type="button"
                role="menuitem"
                onClick={() => startRenameFile(activeMenuFile)}
                className="w-full px-4 py-2 text-left hover:bg-[#5B3BA8]/35 hover:text-white transition-colors cursor-pointer"
              >
                Rename
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  onDownloadFile(activeMenuFile.id);
                  setOpenMenu(null);
                }}
                className="w-full px-4 py-2 text-left hover:bg-[#5B3BA8]/35 hover:text-white transition-colors cursor-pointer"
              >
                Download
              </button>
              <div className="my-1 border-t border-[#293157]" role="separator" />
              <button
                type="button"
                role="menuitem"
                disabled={!canDeleteMenuFiles}
                onClick={() => {
                  if (!canDeleteMenuFiles) return;
                  onDeleteFiles(menuDeleteIds);
                  setOpenMenu(null);
                }}
                className={`w-full px-4 py-2 text-left transition-colors ${
                  canDeleteMenuFiles
                    ? 'hover:bg-[#7F1D1D]/45 hover:text-[#FECACA] cursor-pointer'
                    : 'text-[#6D7599] cursor-not-allowed'
                }`}
              >
                {menuDeleteIds.length > 1 ? `Delete (${menuDeleteIds.length})` : 'Delete'}
              </button>
            </>
          )}

          {openMenu.kind === 'folder' && (
            <>
              <button
                type="button"
                role="menuitem"
                onClick={() => startRenameFolder(openMenu.path)}
                className="w-full px-4 py-2 text-left hover:bg-[#5B3BA8]/35 hover:text-white transition-colors cursor-pointer"
              >
                Rename
              </button>
              <div className="my-1 border-t border-[#293157]" role="separator" />
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  onDeleteFolder(openMenu.path);
                  setOpenMenu(null);
                }}
                className="w-full px-4 py-2 text-left hover:bg-[#7F1D1D]/45 hover:text-[#FECACA] transition-colors cursor-pointer"
              >
                Delete
              </button>
            </>
          )}
        </div>
      )}
    </aside>
  );
}
