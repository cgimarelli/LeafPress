import { useState } from 'react';
import {
  Check,
  Copy,
  Download,
  FileCode2,
  FileText,
  FileType,
  Printer,
  X,
} from 'lucide-react';
import type { DocumentStats, PaperFile } from '../types';
import type { ParsedLatexDocument } from '../utils/latexParser';
import {
  buildAssetMap,
  buildBundledLatex,
  buildFileMap,
  generateAndDownloadPdf,
  latexToPlainText,
  sanitizeFilename,
  triggerTextDownload,
} from '../utils/exporters';
import { isSafeAssetUrl } from '../utils/fileTree';

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Failed to encode asset.'));
    };
    reader.onerror = () => reject(new Error('Failed to read asset.'));
    reader.readAsDataURL(blob);
  });
}

interface ExportModalProps {
  paperTitle: string;
  mainFile: string;
  files: PaperFile[];
  parsed: ParsedLatexDocument;
  stats: DocumentStats;
  onClose: () => void;
  onNotify: (message: string) => void;
}

export function ExportModal({
  paperTitle,
  mainFile,
  files,
  parsed,
  stats,
  onClose,
  onNotify,
}: ExportModalProps) {
  const [exportName, setExportName] = useState(
    sanitizeFilename(paperTitle, 'pdf').replace(/\.pdf$/, '')
  );
  const [bundleIncludes, setBundleIncludes] = useState(true);
  const [copied, setCopied] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);

  const mainSource =
    files.find((f) => f.name === mainFile)?.content ?? files[0]?.content ?? '';
  const fileMap = buildFileMap(files);

  const resolvedBase = exportName.trim() || 'paper';

  const handleDownloadPdf = async () => {
    setExportingPdf(true);
    try {
      const hydratedFiles = await Promise.all(
        files.map(async (f) => {
          if (
            f.language === 'image' &&
            !f.content.startsWith('data:') &&
            isSafeAssetUrl(f.assetUrl)
          ) {
            try {
              const res = await fetch(f.assetUrl);
              if (res.ok) {
                const blob = await res.blob();
                const dataUrl = await blobToDataUrl(blob);
                return { ...f, content: dataUrl };
              }
            } catch {
              // Skip failed image fetch and continue exporting the PDF
            }
          }
          return f;
        })
      );
      const resolvedAssetMap = buildAssetMap(hydratedFiles);
      const filename = sanitizeFilename(resolvedBase, 'pdf');
      generateAndDownloadPdf(parsed, filename, resolvedAssetMap);
      onNotify(`Downloaded ${filename}`);
    } finally {
      setExportingPdf(false);
    }
  };

  const handleDownloadTex = () => {
    const filename = sanitizeFilename(resolvedBase, 'tex');
    const content = bundleIncludes ? buildBundledLatex(files, mainFile) : mainSource;
    triggerTextDownload(content, filename, 'application/x-tex');
    onNotify(`Downloaded ${filename}`);
  };

  const handleDownloadTxt = () => {
    const filename = sanitizeFilename(resolvedBase, 'txt');
    const text = latexToPlainText(mainSource, fileMap);
    triggerTextDownload(text, filename, 'text/plain');
    onNotify(`Downloaded ${filename}`);
  };

  const handleCopyLatex = async () => {
    const content = bundleIncludes ? buildBundledLatex(files, mainFile) : mainSource;
    try {
      await navigator.clipboard.writeText(content);
      setCopied(true);
      onNotify('Copied LaTeX source to clipboard');
      setTimeout(() => setCopied(false), 1800);
    } catch {
      onNotify('Clipboard access was unavailable.');
    }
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
        aria-labelledby="export-modal-title"
        className="w-full max-w-xl bg-white rounded-lg border border-[#D4DAD6] shadow-xl overflow-hidden"
      >
        <div className="px-6 py-4 border-b border-[#E3E7E4] flex items-center justify-between gap-4">
          <div>
            <h2 id="export-modal-title" className="text-lg font-semibold text-[#17211C]">
              Download Paper
            </h2>
            <p className="mt-0.5 text-xs text-[#5E6F67] tabular-nums">
              {stats.words} {stats.words === 1 ? 'word' : 'words'}
              <span className="mx-1.5" aria-hidden="true">·</span>
              {stats.sections} {stats.sections === 1 ? 'section' : 'sections'}
              <span className="mx-1.5" aria-hidden="true">·</span>
              {stats.equations} {stats.equations === 1 ? 'equation' : 'equations'}
              <span className="mx-1.5" aria-hidden="true">·</span>
              {stats.citations} {stats.citations === 1 ? 'citation' : 'citations'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close download dialog"
            className="p-2 text-[#5E6F67] hover:text-[#17211C] hover:bg-[#F2F4F3] rounded-md cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          <div>
            <label htmlFor="export-filename" className="block text-xs font-semibold text-[#2E3B35] mb-1.5">
              Output filename
            </label>
            <input
              id="export-filename"
              type="text"
              value={exportName}
              onChange={(e) => setExportName(e.target.value)}
              placeholder="research-paper"
              className="w-full px-3 py-2 text-sm bg-[#F6F7FB] border border-[#CBD0E0] rounded-md focus:outline-none focus:border-[#5B3BA8] text-[#171A2B]"
            />
          </div>

          <div className="divide-y divide-[#E8ECE9] border border-[#DCE1DE] rounded-md">
            {/* PDF Download */}
            <div className="p-4 flex items-center justify-between gap-4">
              <div className="flex items-start gap-3 min-w-0">
                <FileType className="w-5 h-5 text-[#B91C1C] shrink-0 mt-0.5" aria-hidden="true" />
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-[#17211C]">PDF Document (.pdf)</p>
                  <p className="text-xs text-[#5E6F67] mt-0.5">
                    Formatted {parsed.settings.paperSize.toUpperCase()} {parsed.settings.landscape ? 'landscape' : 'portrait'} PDF preserving fonts, colors, rules, margins, math, and TikZ diagrams.
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={exportingPdf}
                onClick={() => void handleDownloadPdf()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#5B3BA8] hover:bg-[#4A2E8C] disabled:opacity-60 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                {exportingPdf ? 'Preparing PDF...' : 'Download PDF'}
              </button>
            </div>

            {/* LaTeX Download */}
            <div className="p-4 flex items-center justify-between gap-4">
              <div className="flex items-start gap-3 min-w-0">
                <FileCode2 className="w-5 h-5 text-[#5B3BA8] shrink-0 mt-0.5" aria-hidden="true" />
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-[#17211C]">LaTeX Source (.tex)</p>
                  <p className="text-xs text-[#5E6F67] mt-0.5">
                    Standard LaTeX source ready for Overleaf, TeX Live, or arXiv submission.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleDownloadTex}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#17211C] bg-[#F1F4F2] hover:bg-[#E2E8E4] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                Download .tex
              </button>
            </div>

            {/* Plain Text Download */}
            <div className="p-4 flex items-center justify-between gap-4">
              <div className="flex items-start gap-3 min-w-0">
                <FileText className="w-5 h-5 text-[#4F6058] shrink-0 mt-0.5" aria-hidden="true" />
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-[#17211C]">Plain Text (.txt)</p>
                  <p className="text-xs text-[#5E6F67] mt-0.5">
                    Clean prose with LaTeX commands removed for reading, review, or word checks.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleDownloadTxt}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#17211C] bg-[#F1F4F2] hover:bg-[#E2E8E4] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                Download .txt
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between gap-4 flex-wrap pt-1">
            <label className="inline-flex items-center gap-2 text-xs text-[#3B4A43] cursor-pointer">
              <input
                type="checkbox"
                checked={bundleIncludes}
                onChange={(e) => setBundleIncludes(e.target.checked)}
                className="rounded border-[#CBD0E0] accent-[#5B3BA8]"
              />
              Inline included \input&#123;...&#125; files in .tex export
            </label>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleCopyLatex}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#3B4058] hover:text-[#171A2B] hover:bg-[#F1F2F8] rounded cursor-pointer"
              >
                {copied ? (
                  <Check className="w-3.5 h-3.5 text-[#5B3BA8]" aria-hidden="true" />
                ) : (
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                {copied ? 'Copied' : 'Copy .tex'}
              </button>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  setTimeout(() => window.print(), 120);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#3B4A43] hover:text-[#17211C] hover:bg-[#F1F4F2] rounded cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" aria-hidden="true" />
                Print Vector PDF
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
