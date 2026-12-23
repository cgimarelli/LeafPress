import { Download } from 'lucide-react';

interface TopBarProps {
  onOpenPapers: () => void;
  onOpenTemplates: () => void;
  onOpenStorage: () => void;
  onOpenExport: () => void;
}

export function TopBar({
  onOpenPapers,
  onOpenTemplates,
  onOpenStorage,
  onOpenExport,
}: TopBarProps) {
  return (
    <header className="h-14 shrink-0 bg-[#101426] text-white border-b border-[#252C4C] px-4 sm:px-6 flex items-center justify-between gap-8">
      {/* Zone 1: Single brand wordmark */}
      <a
        href="#workspace"
        onClick={(e) => {
          e.preventDefault();
          onOpenPapers();
        }}
        className="text-lg font-semibold tracking-tight text-white whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#B8A4F8]"
      >
        LeafPress
      </a>

      {/* Zone 2: Concise single-line navigation links */}
      <nav aria-label="Primary" className="hidden md:flex items-center gap-6 text-sm font-medium text-[#CBD0EB]">
        <button
          type="button"
          onClick={onOpenPapers}
          className="hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer py-1 border-b border-transparent hover:border-[#B8A4F8] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#B8A4F8]"
        >
          Papers
        </button>
        <button
          type="button"
          onClick={onOpenTemplates}
          className="hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer py-1 border-b border-transparent hover:border-[#B8A4F8] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#B8A4F8]"
        >
          Templates
        </button>
        <button
          type="button"
          onClick={onOpenStorage}
          className="hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer py-1 border-b border-transparent hover:border-[#B8A4F8] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#B8A4F8]"
        >
          Storage
        </button>
      </nav>

      {/* Zone 3: Single primary action */}
      <div className="flex items-center shrink-0">
        <button
          type="button"
          onClick={onOpenExport}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#5B3BA8] hover:bg-[#6E4BC4] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#B8A4F8]"
        >
          <Download className="w-3.5 h-3.5" aria-hidden="true" />
          Download
        </button>
      </div>
    </header>
  );
}
