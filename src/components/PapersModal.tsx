import React, { useMemo, useState } from 'react';
import { Copy, FilePlus2, FolderOpen, Search, Trash2, X } from 'lucide-react';
import { PAPER_TEMPLATES, type PaperTemplate } from '../data/templates';
import type { PaperSummary, StorageStatus } from '../types';

interface PapersModalProps {
  initialTab: 'papers' | 'templates';
  papers: PaperSummary[];
  activePaperId: string;
  loading: boolean;
  storageStatus: StorageStatus;
  onClose: () => void;
  onOpenPaper: (id: string) => void;
  onCreateFromTemplate: (template: PaperTemplate, title: string) => string | null;
  onDeletePaper: (id: string) => void;
  onDuplicatePaper: (id: string) => void;
}

function formatDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  } catch {
    return iso;
  }
}

export function PapersModal({
  initialTab,
  papers,
  activePaperId,
  loading,
  storageStatus,
  onClose,
  onOpenPaper,
  onCreateFromTemplate,
  onDeletePaper,
  onDuplicatePaper,
}: PapersModalProps) {
  const [tab, setTab] = useState<'papers' | 'templates'>(initialTab);
  const [search, setSearch] = useState('');
  const [newTitle, setNewTitle] = useState('');
  const [selectedTemplateId, setSelectedTemplateId] = useState(PAPER_TEMPLATES[0].id);
  const [titleError, setTitleError] = useState<string | null>(null);

  const filteredPapers = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return papers;
    return papers.filter(
      (p) =>
        p.title.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q)
    );
  }, [papers, search]);

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newTitle.trim();
    if (!trimmed) {
      setTitleError('Enter a paper title to create a new project.');
      return;
    }
    const tpl = PAPER_TEMPLATES.find((t) => t.id === selectedTemplateId) ?? PAPER_TEMPLATES[0];
    const err = onCreateFromTemplate(tpl, trimmed);
    if (err) {
      setTitleError(err);
      return;
    }
    setNewTitle('');
    setTitleError(null);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#121A16]/50 backdrop-blur-[1px] flex items-center justify-center p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="papers-modal-title"
        className="w-full max-w-3xl max-h-[85vh] bg-white rounded-lg border border-[#D4DAD6] shadow-xl flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-[#E3E7E4] flex items-center justify-between gap-4">
          <div>
            <h2 id="papers-modal-title" className="text-lg font-semibold text-[#17211C]">
              Papers &amp; Templates
            </h2>
            <p className="text-xs text-[#5E6F67] mt-0.5">
              Stored in {storageStatus.mode === 'vercel-blob' ? 'Vercel Blob' : 'local workspace storage'}
              {' · '}
              <span className="tabular-nums">
                {papers.length} {papers.length === 1 ? 'saved paper' : 'saved papers'}
              </span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close papers dialog"
            className="p-2 text-[#5E6F67] hover:text-[#17211C] hover:bg-[#F2F4F3] rounded-md cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Segmented Tab Switcher */}
        <div className="px-6 pt-3 pb-2 border-b border-[#E8ECE9] flex items-center justify-between gap-4 flex-wrap">
          <div role="tablist" aria-label="Library view" className="inline-flex items-center gap-1 p-1 bg-[#F1F4F2] rounded-md">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'papers'}
              onClick={() => setTab('papers')}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                tab === 'papers'
                  ? 'bg-white text-[#17211C] shadow-xs'
                  : 'text-[#4F6058] hover:text-[#17211C]'
              }`}
            >
              Saved Papers
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'templates'}
              onClick={() => setTab('templates')}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                tab === 'templates'
                  ? 'bg-white text-[#17211C] shadow-xs'
                  : 'text-[#4F6058] hover:text-[#17211C]'
              }`}
            >
              Templates
            </button>
          </div>

          {tab === 'papers' && (
            <div className="relative flex-1 max-w-xs min-w-[180px]">
              <Search className="w-3.5 h-3.5 text-[#75857D] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
              <input
                type="search"
                aria-label="Filter saved papers"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search papers..."
                className="w-full pl-8 pr-3 py-1.5 text-xs bg-[#F6F7FB] border border-[#D4D8E6] rounded-md focus:outline-none focus:border-[#5B3BA8]"
              />
            </div>
          )}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto ide-scroll p-6">
          {tab === 'papers' ? (
            <div className="space-y-6">
              {/* Quick Create Row */}
              <form onSubmit={handleCreateSubmit} className="pb-5 border-b border-[#E8ECE9]">
                <label htmlFor="new-paper-title" className="block text-xs font-semibold text-[#2E3B35] mb-2">
                  Create a new paper
                </label>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    id="new-paper-title"
                    type="text"
                    value={newTitle}
                    onChange={(e) => {
                      setNewTitle(e.target.value);
                      if (titleError) setTitleError(null);
                    }}
                    placeholder="Paper title (e.g., Neural ODE Stability Analysis)"
                    className="flex-1 px-3 py-2 text-xs bg-[#F6F7FB] border border-[#CBD0E0] rounded-md focus:outline-none focus:border-[#5B3BA8] text-[#171A2B]"
                  />
                  <select
                    aria-label="Starter template"
                    value={selectedTemplateId}
                    onChange={(e) => setSelectedTemplateId(e.target.value)}
                    className="px-3 py-2 text-xs bg-[#F6F7FB] border border-[#CBD0E0] rounded-md focus:outline-none focus:border-[#5B3BA8] text-[#171A2B]"
                  >
                    {PAPER_TEMPLATES.map((tpl) => (
                      <option key={tpl.id} value={tpl.id}>
                        {tpl.name}
                      </option>
                    ))}
                  </select>
                  <button
                    type="submit"
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#5B3BA8] hover:bg-[#4A2E8C] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <FilePlus2 className="w-3.5 h-3.5" aria-hidden="true" />
                    New Paper
                  </button>
                </div>
                {titleError && (
                  <p role="alert" className="mt-1.5 text-xs text-[#B91C1C]">
                    {titleError}
                  </p>
                )}
              </form>

              {/* Saved Papers List */}
              {loading ? (
                <div className="space-y-3" aria-label="Loading saved papers">
                  {[1, 2, 3].map((k) => (
                    <div key={k} className="h-16 rounded-md bg-[#F2F4F3] animate-pulse" />
                  ))}
                </div>
              ) : filteredPapers.length === 0 ? (
                <div className="py-10 text-center">
                  <FolderOpen className="w-7 h-7 text-[#86968E] mx-auto mb-2" aria-hidden="true" />
                  <p className="text-sm font-medium text-[#2E3B35]">
                    {search.trim() ? 'No matching papers found.' : 'No papers saved yet.'}
                  </p>
                  <p className="text-xs text-[#64756D] mt-1">
                    {search.trim()
                      ? 'Try a different search phrase or clear the filter.'
                      : 'Click Save in the editor toolbar or create a new paper above.'}
                  </p>
                </div>
              ) : (
                <ul className="divide-y divide-[#E8ECE9]">
                  {filteredPapers.map((paper) => {
                    const isCurrent = paper.id === activePaperId;
                    return (
                      <li
                        key={paper.id}
                        className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <div className="flex items-baseline gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                onOpenPaper(paper.id);
                                onClose();
                              }}
                              className="text-sm font-semibold text-[#171A2B] hover:text-[#5B3BA8] truncate text-left cursor-pointer"
                            >
                              {paper.title}
                            </button>
                            {isCurrent && (
                              <span className="text-[11px] font-medium text-[#5B3BA8] shrink-0">
                                Current
                              </span>
                            )}
                          </div>
                          <p className="mt-1 text-xs text-[#5E6F67] tabular-nums">
                            {paper.wordCount} words
                            <span className="mx-1.5" aria-hidden="true">·</span>
                            {paper.fileCount} {paper.fileCount === 1 ? 'file' : 'files'}
                            <span className="mx-1.5" aria-hidden="true">·</span>
                            Updated {formatDate(paper.updatedAt)}
                          </p>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              onOpenPaper(paper.id);
                              onClose();
                            }}
                            className="px-3 py-1.5 text-xs font-medium text-[#17211C] bg-[#F1F4F2] hover:bg-[#E4EAE6] rounded transition-colors cursor-pointer"
                          >
                            Open
                          </button>
                          <button
                            type="button"
                            onClick={() => onDuplicatePaper(paper.id)}
                            aria-label={`Duplicate ${paper.title}`}
                            title="Duplicate"
                            className="p-1.5 text-[#5E6F67] hover:text-[#17211C] hover:bg-[#F1F4F2] rounded cursor-pointer"
                          >
                            <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeletePaper(paper.id)}
                            aria-label={`Delete ${paper.title}`}
                            title="Delete"
                            className="p-1.5 text-[#5E6F67] hover:text-[#B91C1C] hover:bg-[#FEF2F2] rounded cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {PAPER_TEMPLATES.map((tpl) => (
                <div
                  key={tpl.id}
                  className="p-4 border border-[#DCE0EC] rounded-md flex flex-col justify-between gap-4 hover:border-[#5B3BA8]/50 transition-colors"
                >
                  <div>
                    <p className="text-[11px] font-medium text-[#5E6480]">
                      {tpl.category}
                      <span className="mx-1.5" aria-hidden="true">·</span>
                      {tpl.files.length} {tpl.files.length === 1 ? 'file' : 'files'}
                    </p>
                    <h3 className="mt-1 text-sm font-semibold text-[#171A2B]">
                      {tpl.name}
                    </h3>
                    <p className="mt-1.5 text-xs text-[#4F5570] leading-relaxed">
                      {tpl.description}
                    </p>
                  </div>
                  <div className="flex items-center justify-end">
                    <button
                      type="button"
                      onClick={() => {
                        onCreateFromTemplate(tpl, tpl.name);
                        onClose();
                      }}
                      className="px-3 py-1.5 text-xs font-semibold text-white bg-[#5B3BA8] hover:bg-[#4A2E8C] rounded transition-colors cursor-pointer"
                    >
                      Use template
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
