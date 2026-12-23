import { useState } from 'react';
import { Check, Copy, Download, File as FileIcon, FileText, Image as ImageIcon } from 'lucide-react';
import type { PaperFile } from '../types';
import {
  formatBytes,
  getFileBaseName,
  getFileRenderUrl,
} from '../utils/fileTree';

interface AssetViewerProps {
  file: PaperFile;
  onDownload: (id: string) => void;
  onCopySnippet?: (snippet: string) => void;
}

export function AssetViewer({ file, onDownload, onCopySnippet }: AssetViewerProps) {
  const [dimensions, setDimensions] = useState<{ w: number; h: number } | null>(null);
  const [copied, setCopied] = useState(false);

  const renderUrl = getFileRenderUrl(file);
  const isImg = file.language === 'image' && Boolean(renderUrl);
  const isPdf =
    file.language === 'binary' &&
    (file.mimeType === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) &&
    Boolean(renderUrl);

  const baseName = getFileBaseName(file.name);
  const approxBytes =
    file.sizeBytes ??
    (file.content.startsWith('data:')
      ? Math.floor(((file.content.split(',')[1] || '').length * 3) / 4)
      : 0);
  const snippet = `\\begin{figure}[h]\n  \\centering\n  \\includegraphics[width=0.8\\linewidth]{${file.name}}\n  \\caption{Caption for ${baseName}.}\n\\end{figure}`;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(snippet);
      setCopied(true);
      onCopySnippet?.('Copied \\includegraphics snippet');
      setTimeout(() => setCopied(false), 1800);
    } catch {
      onCopySnippet?.('Unable to copy to clipboard');
    }
  };

  return (
    <div className="h-full flex flex-col bg-[#F5F6FA]">
      {/* Dark navy/violet toolbar matching LatexCodeEditor */}
      <div className="px-3 py-2 flex items-center justify-between gap-3 bg-[#1B213E] border-b border-[#2A3256] text-[#E4E7F8]">
        <div className="flex items-center gap-2 min-w-0">
          {file.language === 'image' ? (
            <ImageIcon className="w-3.5 h-3.5 text-[#B8A4F8] shrink-0" aria-hidden="true" />
          ) : isPdf ? (
            <FileText className="w-3.5 h-3.5 text-[#FCA5A5] shrink-0" aria-hidden="true" />
          ) : (
            <FileIcon className="w-3.5 h-3.5 text-[#A7AED0] shrink-0" aria-hidden="true" />
          )}
          <span className="text-xs font-medium truncate">{file.name}</span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {(file.language === 'image' || isPdf) && (
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-[#EAE6FF] bg-[#2D2357] hover:bg-[#5B3BA8] border border-[#5B3BA8]/70 rounded transition-colors cursor-pointer"
              title="Copy LaTeX figure snippet"
            >
              {copied ? (
                <Check className="w-3 h-3" aria-hidden="true" />
              ) : (
                <Copy className="w-3 h-3" aria-hidden="true" />
              )}
              {copied ? 'Copied' : 'Copy \\includegraphics'}
            </button>
          )}
          <button
            type="button"
            onClick={() => onDownload(file.id)}
            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-[#CBD0EB] hover:text-white hover:bg-white/10 rounded transition-colors cursor-pointer"
          >
            <Download className="w-3 h-3" aria-hidden="true" />
            Download
          </button>
        </div>
      </div>

      {/* Preview body */}
      <div className="flex-1 overflow-auto p-6 flex items-center justify-center">
        {isImg ? (
          <div className="max-w-full flex flex-col items-center gap-4">
            <div className="p-3 bg-white border border-[#D4D8EA] rounded-md shadow-sm max-w-full">
              <img
                src={renderUrl!}
                alt={baseName}
                onLoad={(e) => {
                  const img = e.currentTarget;
                  if (img.naturalWidth && img.naturalHeight) {
                    setDimensions({ w: img.naturalWidth, h: img.naturalHeight });
                  }
                }}
                className="max-w-full max-h-[62vh] object-contain block mx-auto"
              />
            </div>
            <div className="text-xs text-[#4C5470] flex flex-wrap items-center justify-center gap-3">
              <span className="font-code">{file.mimeType || 'image'}</span>
              {dimensions && (
                <span className="tabular-nums">
                  {dimensions.w} &times; {dimensions.h} px
                </span>
              )}
              <span className="tabular-nums">{formatBytes(approxBytes)}</span>
            </div>
          </div>
        ) : isPdf ? (
          <div className="w-full h-full flex flex-col gap-2">
            <object
              data={renderUrl!}
              type="application/pdf"
              aria-label={`PDF preview for ${baseName}`}
              className="w-full flex-1 min-h-[420px] rounded border border-[#D4D8EA] bg-white"
            >
              <div className="h-full flex flex-col items-center justify-center gap-3 p-8 text-center">
                <FileText className="w-10 h-10 text-[#6A7391]" aria-hidden="true" />
                <p className="text-sm font-medium text-[#1D2338]">{baseName}</p>
                <p className="text-xs text-[#59617D]">
                  Inline PDF preview is unavailable in this browser.
                </p>
                <button
                  type="button"
                  onClick={() => onDownload(file.id)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#5B3BA8] hover:bg-[#4A2E8C] rounded-md cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  Download PDF
                </button>
              </div>
            </object>
          </div>
        ) : (
          <div className="max-w-md w-full bg-white border border-[#D4D8EA] rounded-lg shadow-sm p-8 text-center space-y-3">
            <FileIcon className="w-10 h-10 text-[#5B3BA8] mx-auto" aria-hidden="true" />
            <p className="text-sm font-semibold text-[#1D2338] break-all">{baseName}</p>
            <p className="text-xs text-[#59617D]">
              {file.mimeType || 'Binary file'} &middot; {formatBytes(approxBytes)}
            </p>
            <p className="text-xs text-[#6A7391] leading-relaxed">
              This file is stored safely with your paper snapshot and included when you save or download it.
            </p>
            <div className="pt-2">
              <button
                type="button"
                onClick={() => onDownload(file.id)}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#5B3BA8] hover:bg-[#4A2E8C] rounded-md cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                Download file
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Footer status bar matching editor height */}
      <div className="px-3 py-1.5 bg-[#101426] border-t border-[#252C4C] text-[11px] text-[#989FC2] flex items-center justify-between">
        <span>{file.language === 'image' ? 'Image asset' : 'Binary attachment'}</span>
        <span className="tabular-nums">{formatBytes(approxBytes)}</span>
      </div>
    </div>
  );
}
