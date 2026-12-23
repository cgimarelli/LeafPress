import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bold,
  BookOpen,
  Heading2,
  Image as ImageIcon,
  Italic,
  List,
  Moon,
  Sigma,
  Sun,
  Table as TableIcon,
} from 'lucide-react';
import { tokenizeLatexLine, type SyntaxTokenKind } from '../utils/latexHighlighter';

interface LatexCodeEditorProps {
  filename: string;
  value: string;
  wordCount: number;
  darkEditor: boolean;
  jumpToLine?: { line: number; nonce: number } | null;
  onChange: (nextValue: string) => void;
  onToggleTheme: () => void;
  onRequestSave: () => void;
  onRequestCompile: () => void;
}

const TOKEN_COLOR_MAP: Record<SyntaxTokenKind, string> = {
  plain: 'var(--editor-text)',
  command: 'var(--tok-command)',
  env: 'var(--tok-env)',
  comment: 'var(--tok-comment)',
  math: 'var(--tok-math)',
  brace: 'var(--tok-brace)',
  opt: 'var(--tok-opt)',
};

export function LatexCodeEditor({
  filename,
  value,
  wordCount,
  darkEditor,
  jumpToLine,
  onChange,
  onToggleTheme,
  onRequestSave,
  onRequestCompile,
}: LatexCodeEditorProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const [cursor, setCursor] = useState({ line: 1, col: 1 });

  const lines = useMemo(() => value.split('\n'), [value]);
  const highlightedLines = useMemo(
    () => lines.map((line) => tokenizeLatexLine(line)),
    [lines]
  );

  const updateCursorPosition = () => {
    const ta = textareaRef.current;
    if (!ta) return;
    const before = ta.value.slice(0, ta.selectionStart);
    const split = before.split('\n');
    setCursor({
      line: split.length,
      col: split[split.length - 1].length + 1,
    });
  };

  // External line jump (from outline or compile log)
  useEffect(() => {
    if (!jumpToLine || !textareaRef.current || !scrollContainerRef.current) return;
    const ta = textareaRef.current;
    const sc = scrollContainerRef.current;
    const lineIdx = Math.max(0, Math.min(lines.length - 1, jumpToLine.line - 1));
    let charOffset = 0;
    for (let i = 0; i < lineIdx; i++) {
      charOffset += lines[i].length + 1;
    }
    ta.focus();
    ta.setSelectionRange(charOffset, charOffset + (lines[lineIdx]?.length ?? 0));
    const lineEl = sc.querySelector(`[data-line-row="${lineIdx + 1}"]`) as HTMLElement | null;
    if (lineEl) {
      sc.scrollTop = Math.max(0, lineEl.offsetTop - sc.clientHeight * 0.3);
    }
    setCursor({ line: lineIdx + 1, col: 1 });
  }, [jumpToLine]);

  const insertSnippet = (before: string, after = '', placeholder = '') => {
    const ta = textareaRef.current;
    if (!ta) return;
    const start = ta.selectionStart;
    const end = ta.selectionEnd;
    const selected = value.slice(start, end) || placeholder;
    const next = value.slice(0, start) + before + selected + after + value.slice(end);
    onChange(next);
    requestAnimationFrame(() => {
      ta.focus();
      const selStart = start + before.length;
      ta.setSelectionRange(selStart, selStart + selected.length);
      updateCursorPosition();
    });
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      onRequestSave();
      return;
    }
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      onRequestCompile();
      return;
    }
    if (e.key === 'Tab') {
      e.preventDefault();
      insertSnippet('  ', '', '');
    }
  };

  return (
    <section
      aria-label="LaTeX source editor"
      className={`h-full w-full flex flex-col min-w-0 ${darkEditor ? 'editor-dark' : ''}`}
      style={{ backgroundColor: 'var(--editor-bg)', color: 'var(--editor-text)' }}
    >
      {/* Formatting Toolbar */}
      <div className="h-10 shrink-0 px-2.5 flex items-center justify-between gap-2 bg-[#1B213E] text-[#DDE1F5] border-b border-[#2C345A] overflow-x-auto">
        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            onClick={() => insertSnippet('\\textbf{', '}', 'bold text')}
            aria-label="Insert bold"
            title="Bold (\textbf)"
            className="p-1.5 rounded hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
          >
            <Bold className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => insertSnippet('\\textit{', '}', 'italic text')}
            aria-label="Insert italic"
            title="Italic (\textit)"
            className="p-1.5 rounded hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
          >
            <Italic className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => insertSnippet('\n\\section{', '}\n', 'New Section')}
            aria-label="Insert section"
            title="Section heading"
            className="p-1.5 rounded hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
          >
            <Heading2 className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
          <span className="w-px h-4 mx-1 bg-[#343E6B]" aria-hidden="true" />
          <button
            type="button"
            onClick={() =>
              insertSnippet('\n\\begin{equation}\n', '\n\\end{equation}\n', 'E = mc^2')
            }
            aria-label="Insert equation"
            title="Equation block"
            className="p-1.5 rounded hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
          >
            <Sigma className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() =>
              insertSnippet(
                '\n\\begin{itemize}\n  \\item ',
                '\n\\end{itemize}\n',
                'Item text'
              )
            }
            aria-label="Insert list"
            title="Bulleted list"
            className="p-1.5 rounded hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
          >
            <List className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() =>
              insertSnippet(
                '\n\\begin{table}[h]\n\\centering\n\\caption{',
                '}\n\\begin{tabular}{lc}\n\\hline\nColumn & Value \\\\\n\\hline\nItem & 1.0 \\\\\n\\hline\n\\end{tabular}\n\\end{table}\n',
                'Table caption'
              )
            }
            aria-label="Insert table"
            title="Insert table"
            className="p-1.5 rounded hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
          >
            <TableIcon className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() =>
              insertSnippet(
                '\n\\begin{figure}[h]\n\\centering\n\\includegraphics[width=0.8\\linewidth]{',
                '}\n\\caption{Figure description.}\n\\end{figure}\n',
                'figures/diagram.pdf'
              )
            }
            aria-label="Insert figure"
            title="Insert figure"
            className="p-1.5 rounded hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
          >
            <ImageIcon className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => insertSnippet('\\cite{', '}', 'vaswani2017')}
            aria-label="Insert citation"
            title="Insert citation"
            className="p-1.5 rounded hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
          >
            <BookOpen className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span className="text-[11px] font-code text-[#A7AED0] truncate max-w-[140px]">
            {filename}
          </span>
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={darkEditor ? 'Switch editor to light theme' : 'Switch editor to dark theme'}
            title={darkEditor ? 'Light editor' : 'Dark editor'}
            className="p-1.5 rounded hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
          >
            {darkEditor ? (
              <Sun className="w-3.5 h-3.5" aria-hidden="true" />
            ) : (
              <Moon className="w-3.5 h-3.5" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {/* Scrollable Editor Body (Soft-wrap with aligned gutter column) */}
      <div
        ref={scrollContainerRef}
        className="relative flex-1 min-h-0 overflow-y-auto overflow-x-hidden ide-scroll"
      >
        <div className="relative min-h-full">
          {/* Continuous gutter backdrop strip spanning full document height */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute top-0 bottom-0 left-0 w-12 border-r"
            style={{
              backgroundColor: 'var(--editor-gutter)',
              borderColor: 'var(--editor-border)',
            }}
          />

          {/* Syntax-highlighted mirror in normal flow determines container height */}
          <pre
            aria-hidden="true"
            className="pointer-events-none m-0 pt-4 pb-20 pl-[60px] pr-5 font-code text-[12.8px] leading-[22px] whitespace-pre-wrap break-words"
          >
            {highlightedLines.map((tokens, lineIdx) => (
              <div
                key={lineIdx}
                data-line-row={lineIdx + 1}
                className="relative min-h-[22px]"
              >
                <span
                  className="absolute -left-[52px] top-0 w-[34px] text-right text-[11.5px] leading-[22px] tabular-nums select-none"
                  style={{ color: 'var(--editor-line-num)' }}
                >
                  {lineIdx + 1}
                </span>
                {tokens.length === 0 ? (
                  '\u200b'
                ) : (
                  tokens.map((tok, tokIdx) => (
                    <span key={tokIdx} style={{ color: TOKEN_COLOR_MAP[tok.kind] }}>
                      {tok.text}
                    </span>
                  ))
                )}
              </div>
            ))}
          </pre>

          {/* Transparent editable textarea layered identically over mirror */}
          <textarea
            ref={textareaRef}
            aria-label={`Edit ${filename}`}
            value={value}
            onChange={(e) => {
              onChange(e.target.value);
              updateCursorPosition();
            }}
            onClick={updateCursorPosition}
            onKeyUp={updateCursorPosition}
            onKeyDown={handleKeyDown}
            spellCheck={false}
            autoCapitalize="off"
            autoComplete="off"
            autoCorrect="off"
            className="absolute inset-0 z-10 w-full h-full resize-none bg-transparent pt-4 pb-20 pl-[60px] pr-5 font-code text-[12.8px] leading-[22px] text-transparent selection:bg-[#5B3BA8]/20 focus:outline-none overflow-hidden whitespace-pre-wrap break-words"
            style={{
              caretColor: darkEditor ? '#B8A4F8' : '#5B3BA8',
            }}
          />
        </div>
      </div>

      {/* Quiet Dark Editor Footer / Status Ruler */}
      <div className="h-7 shrink-0 px-3 flex items-center justify-between text-[11px] tabular-nums bg-[#101426] text-[#989FC2] border-t border-[#252C4C]">
        <div className="flex items-center gap-2">
          <span>
            Line {cursor.line}, Col {cursor.col}
          </span>
          <span aria-hidden="true">·</span>
          <span>{lines.length} lines</span>
        </div>
        <span>{wordCount} words</span>
      </div>
    </section>
  );
}
