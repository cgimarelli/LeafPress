import React, { useEffect, useMemo, useRef, useState } from 'react';
import katex from 'katex';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Image as ImageIcon,
  Maximize2,
  Printer,
  RefreshCw,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { DiagnosticItem, PaperFile } from '../types';
import { lookupAssetFile } from '../utils/exporters';
import { getFileRenderUrl } from '../utils/fileTree';
import { preprocessMathLatex } from '../utils/latexMacros';
import type {
  FontSizeToken,
  InlineNode,
  InlineStyle,
  LatexBlock,
  ParsedLatexDocument,
  TitleFormatSpec,
} from '../utils/latexParser';
import { cssLengthToMm, ptToCssPx, resolvePaperDimensions } from '../utils/pdfRenderer';
import { parseTikzPicture } from '../utils/tikzRenderer';

interface PdfPreviewProps {
  parsed: ParsedLatexDocument;
  assets?: Record<string, PaperFile>;
  autoCompile: boolean;
  compiling: boolean;
  lastCompiledAt: string;
  onRecompile: () => void;
  onToggleAutoCompile: () => void;
  onJumpToLine: (line: number) => void;
  previewingFileName?: string;
  mainFileName?: string;
  onSetMainFile?: () => void;
  onBackToMain?: () => void;
}

const FONT_SIZE_EM: Record<FontSizeToken, string> = {
  tiny: '0.58em',
  scriptsize: '0.70em',
  footnotesize: '0.80em',
  small: '0.90em',
  normalsize: '1em',
  large: '1.18em',
  Large: '1.40em',
  LARGE: '1.68em',
  huge: '2.00em',
  Huge: '2.35em',
};

function safeRenderMath(latex: string, displayMode: boolean, macros: Record<string, string>): string {
  try {
    const processed = preprocessMathLatex(latex);
    return katex.renderToString(processed, {
      displayMode,
      throwOnError: false,
      strict: 'ignore',
      trust: false,
      output: 'html',
      macros,
    });
  } catch {
    return latex;
  }
}

function MathSpan({
  latex,
  display = false,
  macros,
}: {
  latex: string;
  display?: boolean;
  macros: Record<string, string>;
}) {
  const html = useMemo(() => safeRenderMath(latex, display, macros), [latex, display, macros]);
  if (display) {
    return (
      <div
        className="overflow-x-auto"
        // KaTeX runs with trust: false and emits sanitized mathematical markup only
        dangerouslySetInnerHTML={{ __html: html }}
      />
    );
  }
  return (
    <span
      // KaTeX runs with trust: false and emits sanitized mathematical markup only
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

function isSafeHref(href: string): boolean {
  try {
    const parsed = new URL(href);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' || parsed.protocol === 'mailto:';
  } catch {
    return false;
  }
}

function inlineStyleToCss(style: InlineStyle): React.CSSProperties {
  const css: React.CSSProperties = {};
  if (style.size) {
    css.fontSize = FONT_SIZE_EM[style.size];
    if (style.size === 'Huge' || style.size === 'huge' || style.size === 'LARGE') {
      css.lineHeight = 1.2;
    }
  }
  if (style.weight === 'bold') css.fontWeight = 700;
  if (style.weight === 'normal') css.fontWeight = 400;
  if (style.italic === true) css.fontStyle = 'italic';
  if (style.italic === false && !style.slant) css.fontStyle = 'normal';
  if (style.slant) css.fontStyle = 'oblique';
  if (style.smallCaps) css.fontVariant = 'small-caps';
  if (style.family === 'sans') css.fontFamily = 'var(--font-sans)';
  if (style.family === 'serif') css.fontFamily = 'var(--font-serif)';
  if (style.family === 'mono') css.fontFamily = 'var(--font-mono)';
  if (style.color) css.color = style.color;
  if (style.bgColor) {
    css.backgroundColor = style.bgColor;
    css.padding = '1px 4px';
    css.borderRadius = '2px';
  }
  if (style.borderColor) {
    css.border = `1px solid ${style.borderColor}`;
    css.padding = '1px 5px';
  }
  if (style.underline && style.strikethrough) css.textDecoration = 'underline line-through';
  else if (style.underline) css.textDecoration = 'underline';
  else if (style.strikethrough) css.textDecoration = 'line-through';
  if (style.uppercase) css.textTransform = 'uppercase';
  if (style.lowercase) css.textTransform = 'lowercase';
  return css;
}

function renderInlineNodes(
  nodes: InlineNode[],
  citeMap: Record<string, number>,
  refMap: Record<string, string>,
  macros: Record<string, string>,
  linkColor: string,
  keyPrefix: string
): React.ReactNode {
  return nodes.map((node, idx) => {
    const key = `${keyPrefix}-${idx}`;
    switch (node.type) {
      case 'text':
        return <React.Fragment key={key}>{node.value}</React.Fragment>;
      case 'bold':
        return (
          <strong key={key} className="font-semibold">
            {renderInlineNodes(node.children, citeMap, refMap, macros, linkColor, key)}
          </strong>
        );
      case 'italic':
        return (
          <em key={key} className="italic">
            {renderInlineNodes(node.children, citeMap, refMap, macros, linkColor, key)}
          </em>
        );
      case 'underline':
        return (
          <span key={key} className="underline underline-offset-2">
            {renderInlineNodes(node.children, citeMap, refMap, macros, linkColor, key)}
          </span>
        );
      case 'styled':
        return (
          <span key={key} style={inlineStyleToCss(node.style)}>
            {renderInlineNodes(node.children, citeMap, refMap, macros, linkColor, key)}
          </span>
        );
      case 'code':
        return (
          <code key={key} className="font-code text-[0.88em] bg-[#F2F4F8] px-1 rounded">
            {node.value}
          </code>
        );
      case 'math':
        return <MathSpan key={key} latex={node.value} macros={macros} />;
      case 'cite': {
        const labels = node.keys.map((k) => citeMap[k] ?? '?').join(', ');
        return (
          <span key={key} style={{ color: linkColor }}>
            [{labels}]
          </span>
        );
      }
      case 'ref': {
        const resolved = refMap[node.key] ?? '?';
        return (
          <span key={key} style={{ color: linkColor }}>
            {node.isEq ? `(${resolved})` : resolved}
          </span>
        );
      }
      case 'footnote':
        return (
          <sup key={key} className="text-[10px] text-[#555F78] ml-0.5" title="Footnote">
            [*]
          </sup>
        );
      case 'url':
        return isSafeHref(node.href) ? (
          <a
            key={key}
            href={node.href}
            target="_blank"
            rel="noopener noreferrer"
            style={{ color: linkColor }}
            className="underline underline-offset-2"
          >
            {node.label}
          </a>
        ) : (
          <span key={key}>{node.label}</span>
        );
      case 'superscript':
        return (
          <sup key={key}>
            {renderInlineNodes(node.children, citeMap, refMap, macros, linkColor, key)}
          </sup>
        );
      case 'subscript':
        return (
          <sub key={key}>
            {renderInlineNodes(node.children, citeMap, refMap, macros, linkColor, key)}
          </sub>
        );
      case 'linebreak':
        return (
          <React.Fragment key={key}>
            <br />
            {node.space && (
              <span
                aria-hidden="true"
                className="block"
                style={{ height: node.space }}
              />
            )}
          </React.Fragment>
        );
      case 'rule':
        return (
          <span
            key={key}
            aria-hidden="true"
            className="inline-block align-middle bg-[#1A1F33]"
            style={{
              width: node.width,
              height: node.height,
              verticalAlign: node.raise ? node.raise : 'middle',
            }}
          />
        );
      case 'vspace':
        return (
          <span
            key={key}
            aria-hidden="true"
            className="block"
            style={{ height: node.size }}
          />
        );
      case 'hspace':
        return (
          <span
            key={key}
            aria-hidden="true"
            className="inline-block"
            style={{ width: node.size }}
          />
        );
      case 'hfill':
        return <span key={key} className="inline-block w-8" aria-hidden="true" />;
    }
  });
}

function TikzSvgFigure({
  code,
  colors,
  diagramId,
}: {
  code: string;
  colors: Record<string, string>;
  diagramId: string;
}) {
  const diagram = useMemo(() => parseTikzPicture(code, colors), [code, colors]);

  if (diagram.nodes.length === 0 && diagram.paths.length === 0) {
    return (
      <div className="mx-auto max-w-[88%] rounded border border-dashed border-[#C5CBE0] bg-[#F6F7FB] py-6 px-5 text-center">
        <p className="text-[12.5px] font-medium text-[#2A314A]">TikZ Diagram</p>
        <p className="mt-1 text-[11.5px] text-[#66708A]">
          Contains advanced TikZ commands — rendered cleanly on full LaTeX build
        </p>
      </div>
    );
  }

  const markerIdEnd = `tikz-arrow-end-${diagramId}`;
  const markerIdStart = `tikz-arrow-start-${diagramId}`;

  return (
    <div className="flex justify-center overflow-x-auto">
      <svg
        viewBox={diagram.viewBox}
        style={{ width: '100%', maxWidth: `${Math.min(620, Math.max(220, diagram.width))}px`, height: 'auto' }}
        role="img"
        aria-label="TikZ diagram"
      >
        <defs>
          <marker id={markerIdEnd} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto">
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#1f2937" />
          </marker>
          <marker id={markerIdStart} viewBox="0 0 10 10" refX="1" refY="5" markerWidth="6" markerHeight="6" orient="auto">
            <path d="M 10 1 L 0 5 L 10 9 z" fill="#1f2937" />
          </marker>
        </defs>

        {diagram.paths.map((p, idx) => (
          <g key={`p-${idx}`}>
            <path
              d={p.d}
              stroke={p.stroke}
              fill={p.fill}
              strokeWidth={p.strokeWidth}
              strokeDasharray={p.dashed ? '6 4' : p.dotted ? '2 3' : undefined}
              markerEnd={p.arrowEnd ? `url(#${markerIdEnd})` : undefined}
              markerStart={p.arrowStart ? `url(#${markerIdStart})` : undefined}
            />
            {p.edgeLabel && (
              <text
                x={p.edgeLabel.x}
                y={p.edgeLabel.y}
                textAnchor="middle"
                fontSize="11"
                fill="#1f2937"
              >
                {p.edgeLabel.text}
              </text>
            )}
          </g>
        ))}

        {diagram.nodes.map((n, idx) => (
          <g key={`n-${idx}`}>
            {n.shape === 'rect' && (
              <rect
                x={n.x - n.width / 2}
                y={n.y - n.height / 2}
                width={n.width}
                height={n.height}
                rx={n.rounded ? 6 : 0}
                ry={n.rounded ? 6 : 0}
                fill={n.fill}
                stroke={n.stroke}
                strokeWidth={n.strokeWidth}
                strokeDasharray={n.dashed ? '5 3' : n.dotted ? '2 3' : undefined}
              />
            )}
            {n.shape === 'circle' && (
              <circle
                cx={n.x}
                cy={n.y}
                r={n.width / 2}
                fill={n.fill}
                stroke={n.stroke}
                strokeWidth={n.strokeWidth}
                strokeDasharray={n.dashed ? '5 3' : n.dotted ? '2 3' : undefined}
              />
            )}
            {n.shape === 'ellipse' && (
              <ellipse
                cx={n.x}
                cy={n.y}
                rx={n.width / 2}
                ry={n.height / 2}
                fill={n.fill}
                stroke={n.stroke}
                strokeWidth={n.strokeWidth}
                strokeDasharray={n.dashed ? '5 3' : n.dotted ? '2 3' : undefined}
              />
            )}
            {n.shape === 'diamond' && (
              <polygon
                points={`${n.x},${n.y - n.height / 2} ${n.x + n.width / 2},${n.y} ${n.x},${n.y + n.height / 2} ${n.x - n.width / 2},${n.y}`}
                fill={n.fill}
                stroke={n.stroke}
                strokeWidth={n.strokeWidth}
                strokeDasharray={n.dashed ? '5 3' : n.dotted ? '2 3' : undefined}
              />
            )}
            {n.label && (
              <text
                x={n.x}
                y={n.y}
                textAnchor="middle"
                dominantBaseline="central"
                fontSize="12"
                fill={n.textColor}
              >
                {n.label}
              </text>
            )}
          </g>
        ))}
      </svg>
    </div>
  );
}

function getHeadingCss(spec: TitleFormatSpec | undefined, defaultAlign: 'left' | 'center' | 'right'): React.CSSProperties {
  const css: React.CSSProperties = {
    textAlign: spec?.align ?? defaultAlign,
    justifyContent:
      (spec?.align ?? defaultAlign) === 'center'
        ? 'center'
        : (spec?.align ?? defaultAlign) === 'right'
        ? 'flex-end'
        : 'flex-start',
  };
  if (spec?.size) css.fontSize = FONT_SIZE_EM[spec.size];
  if (spec?.bold === true) css.fontWeight = 700;
  if (spec?.bold === false) css.fontWeight = 400;
  if (spec?.italic) css.fontStyle = 'italic';
  if (spec?.smallCaps) css.fontVariant = 'small-caps';
  if (spec?.uppercase) css.textTransform = 'uppercase';
  if (spec?.color) css.color = spec.color;
  if (spec?.labelSep) css.gap = spec.labelSep;
  return css;
}

export function PdfPreview({
  parsed,
  assets,
  autoCompile,
  compiling,
  lastCompiledAt,
  onRecompile,
  onToggleAutoCompile,
  onJumpToLine,
  previewingFileName,
  mainFileName,
  onSetMainFile,
  onBackToMain,
}: PdfPreviewProps) {
  const [zoomMode, setZoomMode] = useState<'fit' | 'manual'>('fit');
  const [manualZoom, setManualZoom] = useState(100);
  const [logsOpen, setLogsOpen] = useState(false);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const paperRef = useRef<HTMLElement | null>(null);
  const [viewportWidth, setViewportWidth] = useState(640);
  const [measuredPaperHeight, setMeasuredPaperHeight] = useState(1123);

  const errorCount = parsed.diagnostics.filter((d) => d.severity === 'error').length;
  const warningCount = parsed.diagnostics.filter((d) => d.severity === 'warning').length;
  const hasMaketitle = parsed.blocks.some((b) => b.type === 'maketitle');
  const { settings } = parsed;
  const macros = settings.katexMacros;
  const linkColor = settings.linkColor || '#4C3194';

  // Exact physical paper dimensions (96 CSS dpi) — A4 = 794×1123px, Letter = 816×1056px
  const paperDims = useMemo(
    () => resolvePaperDimensions(settings.paperSize, settings.landscape),
    [settings.paperSize, settings.landscape]
  );

  // Exact physical LaTeX font size (10pt=13.28px, 11pt=14.61px, 12pt=15.94px)
  const baseFontPx = ptToCssPx(settings.baseFontSizePt || 11);

  // Exact margins matching \geometry{...} (default ~20mm ≈ 75.6px)
  const marginTopPx = settings.margins.top ?? '76px';
  const marginRightPx = settings.margins.right ?? '76px';
  const marginBottomPx = settings.margins.bottom ?? '76px';
  const marginLeftPx = settings.margins.left ?? '76px';

  // Measure preview viewport width for responsive Fit-to-Width scaling (like Overleaf)
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const update = () => setViewportWidth(el.clientWidth);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Measure actual rendered sheet height so scaled wrapper avoids phantom scroll space
  useEffect(() => {
    const el = paperRef.current;
    if (!el) return;
    const update = () => setMeasuredPaperHeight(Math.max(paperDims.heightPx, el.scrollHeight));
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [paperDims.heightPx, parsed]);

  // Inject dynamic @page CSS so Print / Save Vector PDF matches document paper size & margins exactly
  useEffect(() => {
    const styleId = 'leafpress-print-page';
    let styleEl = document.getElementById(styleId) as HTMLStyleElement | null;
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = styleId;
      document.head.appendChild(styleEl);
    }
    const mt = cssLengthToMm(settings.margins.top, 20).toFixed(1);
    const mr = cssLengthToMm(settings.margins.right, 20).toFixed(1);
    const mb = cssLengthToMm(settings.margins.bottom, 20).toFixed(1);
    const ml = cssLengthToMm(settings.margins.left, 20).toFixed(1);
    styleEl.textContent = `@media print { @page { size: ${paperDims.widthMm}mm ${paperDims.heightMm}mm; margin: ${mt}mm ${mr}mm ${mb}mm ${ml}mm; } #printable-paper { padding: 0 !important; } }`;
  }, [paperDims.widthMm, paperDims.heightMm, settings.margins]);

  const fitScale = Math.min(1, Math.max(0.35, (viewportWidth - 40) / paperDims.widthPx));
  const scale = zoomMode === 'fit' ? fitScale : manualZoom / 100;
  const displayPercent = Math.round(scale * 100);

  const paperStyle: React.CSSProperties = {
    width: `${paperDims.widthPx}px`,
    minHeight: `${paperDims.heightPx}px`,
    fontSize: `${baseFontPx}px`,
    paddingTop: marginTopPx,
    paddingRight: marginRightPx,
    paddingBottom: marginBottomPx,
    paddingLeft: marginLeftPx,
    transform: `scale(${scale})`,
    transformOrigin: 'top left',
  };

  // Separate full-width preamble blocks (maketitle, abstract) from body blocks when twocolumn is active
  const isTwoColumn = settings.columns === 2;
  const leadingFullWidth: LatexBlock[] = [];
  const bodyBlocks: LatexBlock[] = [];

  if (isTwoColumn) {
    let seenBodyContent = false;
    for (const blk of parsed.blocks) {
      if (!seenBodyContent && (blk.type === 'maketitle' || blk.type === 'abstract')) {
        leadingFullWidth.push(blk);
      } else {
        seenBodyContent = true;
        bodyBlocks.push(blk);
      }
    }
  } else {
    bodyBlocks.push(...parsed.blocks);
  }

  const renderBlock = (
    block: LatexBlock,
    index: number,
    parentAlign?: 'left' | 'center' | 'right',
    keyPrefix = 'blk'
  ): React.ReactNode => {
    const bKey = `${keyPrefix}-${index}-${block.line}`;
    const textAlign = parentAlign ?? (settings.raggedRight ? 'left' : 'justify');

    switch (block.type) {
      case 'maketitle':
        return (
          <header key={bKey} className="text-center mb-8 pb-5 border-b border-[#E3E6F0]">
            {settings.preprint && (
              <p className="text-right text-[11px] font-code text-[#5F6782] mb-4">
                {settings.preprint}
              </p>
            )}
            <h1 className="text-[1.82em] font-bold tracking-[-0.015em] leading-tight text-[#111524] [text-wrap:balance]">
              {parsed.title}
            </h1>
            {parsed.authors.length > 0 && (
              <p className="mt-4 text-[1.03em] text-[#22283C]">
                {parsed.authors.join('   ·   ')}
              </p>
            )}
            {settings.affiliations.length > 0 && (
              <div className="mt-1.5 space-y-0.5 text-[0.86em] italic text-[#4E5670]">
                {settings.affiliations.map((aff, aIdx) => (
                  <p key={aIdx}>{aff}</p>
                ))}
              </div>
            )}
            {settings.emails.length > 0 && (
              <p className="mt-1 text-[0.82em] text-[#4C3194]">
                {settings.emails.join(' · ')}
              </p>
            )}
            {parsed.date && (
              <p className="mt-1.5 text-[0.9em] text-[#5C647E]">{parsed.date}</p>
            )}
            {settings.keywords && (
              <p className="mt-3 text-[0.82em] text-[#4E5670]">
                <strong className="font-semibold text-[#1B2033]">Keywords:</strong> {settings.keywords}
              </p>
            )}
          </header>
        );

      case 'abstract':
        return (
          <div key={bKey} className="mx-auto max-w-[88%] mb-7 text-[0.93em] leading-relaxed text-[#22273A]">
            <h2 className="text-center text-[0.92em] font-bold tracking-wide text-[#111524] mb-2">
              Abstract
            </h2>
            {block.paragraphs.map((p, pIdx) => (
              <p key={pIdx} className="mb-2 text-justify">
                {renderInlineNodes(p, parsed.citeMap, parsed.refMap, macros, linkColor, `${bKey}-abs-${pIdx}`)}
              </p>
            ))}
          </div>
        );

      case 'tableofcontents':
        if (parsed.outline.length === 0) return null;
        return (
          <nav key={bKey} aria-label="Document contents" className="mb-7 py-4 border-y border-[#E3E6F0]">
            <h2 className="text-[0.98em] font-bold text-[#111524] mb-2.5">Contents</h2>
            <ul className="space-y-1 text-[0.92em]">
              {parsed.outline.map((item) => (
                <li
                  key={item.id}
                  style={{ paddingLeft: `${(item.level - 1) * 18}px` }}
                  className="flex items-baseline justify-between gap-2"
                >
                  <a
                    href={`#${item.id}`}
                    className="text-[#1F2438] hover:text-[#4C3194] transition-colors"
                  >
                    {item.number ? `${item.number}  ` : ''}
                    {item.title}
                  </a>
                  <span className="text-[11px] text-[#7A829D] tabular-nums">
                    line {item.line}
                  </span>
                </li>
              ))}
            </ul>
          </nav>
        );

      case 'heading': {
        const key = block.level === 1 ? 'section' : block.level === 2 ? 'subsection' : block.level === 3 ? 'subsubsection' : 'paragraph';
        const fmt = settings.titleFormats[key];
        const headingCss = getHeadingCss(fmt, parentAlign ?? 'left');
        if (block.level === 1) {
          return (
            <h2
              id={block.id}
              key={bKey}
              style={headingCss}
              className="mt-7 mb-2.5 text-[1.28em] font-bold text-[#111524] flex items-baseline gap-2.5 break-after-avoid"
            >
              {block.number && <span className="tabular-nums">{block.number}</span>}
              <span>{renderInlineNodes(block.title, parsed.citeMap, parsed.refMap, macros, linkColor, bKey)}</span>
            </h2>
          );
        }
        if (block.level === 2) {
          return (
            <h3
              id={block.id}
              key={bKey}
              style={headingCss}
              className="mt-5 mb-2 text-[1.08em] font-semibold text-[#181D30] flex items-baseline gap-2 break-after-avoid"
            >
              {block.number && <span className="tabular-nums">{block.number}</span>}
              <span>{renderInlineNodes(block.title, parsed.citeMap, parsed.refMap, macros, linkColor, bKey)}</span>
            </h3>
          );
        }
        return (
          <h4
            id={block.id}
            key={bKey}
            style={headingCss}
            className="mt-4 mb-1.5 text-[0.98em] font-semibold text-[#232940] break-after-avoid"
          >
            {block.number ? `${block.number} ` : ''}
            {renderInlineNodes(block.title, parsed.citeMap, parsed.refMap, macros, linkColor, bKey)}
          </h4>
        );
      }

      case 'paragraph':
        return (
          <p
            key={bKey}
            style={{ textAlign: block.align ?? textAlign }}
            className="mb-3 text-[1em] text-[#181D2E]"
          >
            {renderInlineNodes(block.children, parsed.citeMap, parsed.refMap, macros, linkColor, bKey)}
          </p>
        );

      case 'aligned':
        return (
          <div key={bKey} style={{ textAlign: block.align }} className="my-3">
            {block.blocks.map((child, cIdx) => renderBlock(child, cIdx, block.align, `${bKey}-al`))}
          </div>
        );

      case 'adjustwidth':
        return (
          <div
            key={bKey}
            style={{ marginLeft: block.left, marginRight: block.right }}
            className="my-3"
          >
            {block.blocks.map((child, cIdx) => renderBlock(child, cIdx, parentAlign, `${bKey}-aw`))}
          </div>
        );

      case 'minipage':
        return (
          <div
            key={bKey}
            style={{ width: block.width, maxWidth: '100%' }}
            className="my-3 inline-block align-top"
          >
            {block.blocks.map((child, cIdx) => renderBlock(child, cIdx, parentAlign, `${bKey}-mp`))}
          </div>
        );

      case 'multicols':
        return (
          <div
            key={bKey}
            style={{ columnCount: block.cols, columnGap: '24px' }}
            className="my-4"
          >
            {block.blocks.map((child, cIdx) => renderBlock(child, cIdx, parentAlign, `${bKey}-mc`))}
          </div>
        );

      case 'rule':
        return (
          <div
            key={bKey}
            className={`my-2 flex ${parentAlign === 'center' ? 'justify-center' : parentAlign === 'right' ? 'justify-end' : 'justify-start'}`}
            aria-hidden="true"
          >
            <span
              className="block bg-[#1A1F33]"
              style={{ width: block.width, height: block.height }}
            />
          </div>
        );

      case 'vspace':
        return <div key={bKey} style={{ height: block.size }} aria-hidden="true" />;

      case 'math':
        return (
          <div key={bKey} className="my-4 flex items-center justify-between gap-4 break-inside-avoid">
            <div className="flex-1 min-w-0 text-center">
              <MathSpan latex={block.latex} display macros={macros} />
            </div>
            {block.numbered && block.number !== undefined && (
              <span className="text-[0.9em] text-[#3B425B] tabular-nums shrink-0">
                ({block.number})
              </span>
            )}
          </div>
        );

      case 'list': {
        if (block.description) {
          return (
            <dl key={bKey} className="my-3 space-y-1.5 text-[0.98em] text-[#181D2E]">
              {block.items.map((item, itIdx) => (
                <div key={itIdx} className="flex gap-2 items-baseline">
                  {block.labels?.[itIdx] && block.labels[itIdx].length > 0 && (
                    <dt className="font-semibold shrink-0">
                      {renderInlineNodes(block.labels[itIdx], parsed.citeMap, parsed.refMap, macros, linkColor, `${bKey}-dt-${itIdx}`)}
                    </dt>
                  )}
                  <dd className="flex-1 min-w-0">
                    {renderInlineNodes(item, parsed.citeMap, parsed.refMap, macros, linkColor, `${bKey}-dd-${itIdx}`)}
                  </dd>
                </div>
              ))}
            </dl>
          );
        }
        const Tag = block.ordered ? 'ol' : 'ul';
        return (
          <Tag
            key={bKey}
            className={`my-3 pl-6 space-y-1.5 text-[0.98em] text-[#181D2E] ${
              block.ordered ? 'list-decimal' : 'list-disc'
            }`}
          >
            {block.items.map((item, itIdx) => (
              <li key={itIdx} className="pl-1">
                {block.labels?.[itIdx] && block.labels[itIdx].length > 0 && (
                  <strong className="font-semibold mr-1.5">
                    {renderInlineNodes(block.labels[itIdx], parsed.citeMap, parsed.refMap, macros, linkColor, `${bKey}-lbl-${itIdx}`)}
                  </strong>
                )}
                {renderInlineNodes(item, parsed.citeMap, parsed.refMap, macros, linkColor, `${bKey}-li-${itIdx}`)}
              </li>
            ))}
          </Tag>
        );
      }

      case 'table':
        return (
          <figure key={bKey} className="my-5 break-inside-avoid">
            {block.caption && (
              <figcaption className="text-[0.9em] text-[#282F45] mb-2 text-center">
                <strong className="font-semibold">
                  Table {block.number ?? ''}:{' '}
                </strong>
                {renderInlineNodes(block.caption, parsed.citeMap, parsed.refMap, macros, linkColor, `${bKey}-cap`)}
              </figcaption>
            )}
            <div className="overflow-x-auto flex justify-center">
              <table className="text-[0.92em] border-t-[1.5px] border-b-[1.5px] border-[#1B2033] border-collapse">
                <tbody>
                  {block.rows.map((row, rIdx) => (
                    <tr
                      key={rIdx}
                      className={rIdx === 0 ? 'border-b border-[#5A627D] font-semibold' : ''}
                    >
                      {row.map((cell, cIdx) => (
                        <td
                          key={cIdx}
                          style={{
                            textAlign:
                              (block.align[cIdx] as 'left' | 'center' | 'right') ?? 'left',
                          }}
                          className="px-4 py-1.5 tabular-nums whitespace-nowrap"
                        >
                          {renderInlineNodes(cell, parsed.citeMap, parsed.refMap, macros, linkColor, `${bKey}-c-${rIdx}-${cIdx}`)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </figure>
        );

      case 'figure': {
        const asset = lookupAssetFile(assets, block.src);
        const imgSrc = asset && asset.language === 'image' ? getFileRenderUrl(asset) : null;
        return (
          <figure key={bKey} className="my-5 break-inside-avoid">
            {imgSrc ? (
              <img
                src={imgSrc}
                alt={block.src || `Figure ${block.number ?? ''}`}
                style={{
                  width: block.widthFrac ? `${Math.round(block.widthFrac * 100)}%` : '85%',
                  maxWidth: '100%',
                }}
                className="mx-auto max-h-[680px] object-contain block"
              />
            ) : (
              <div className="mx-auto max-w-[85%] rounded border border-dashed border-[#C1C7DC] bg-[#F7F8FC] py-7 px-6 flex flex-col items-center justify-center text-center gap-2">
                <ImageIcon className="w-7 h-7 text-[#6A7391]" aria-hidden="true" />
                <p className="text-[12.5px] font-code text-[#474F6B]">
                  {block.src || 'figure.pdf'}
                </p>
                <p className="text-[11.5px] text-[#707896]">
                  {asset
                    ? 'Preview unavailable for this file format — attached with project'
                    : 'Upload this image in the Files sidebar to preview it inline'}
                </p>
              </div>
            )}
            {block.caption && (
              <figcaption className="mt-2 mx-auto max-w-[88%] text-[0.9em] text-[#282F45] text-center">
                <strong className="font-semibold">
                  Figure {block.number ?? ''}:{' '}
                </strong>
                {renderInlineNodes(block.caption, parsed.citeMap, parsed.refMap, macros, linkColor, `${bKey}-fcap`)}
              </figcaption>
            )}
          </figure>
        );
      }

      case 'tikz':
        return (
          <figure key={bKey} className="my-5 break-inside-avoid">
            <TikzSvgFigure code={block.code} colors={settings.colors} diagramId={bKey} />
            {block.caption && (
              <figcaption className="mt-2 mx-auto max-w-[88%] text-[0.9em] text-[#282F45] text-center">
                <strong className="font-semibold">
                  Figure {block.number ?? ''}:{' '}
                </strong>
                {renderInlineNodes(block.caption, parsed.citeMap, parsed.refMap, macros, linkColor, `${bKey}-tcap`)}
              </figcaption>
            )}
          </figure>
        );

      case 'theorem':
        return (
          <div key={bKey} className="my-4 py-1.5 text-[0.98em] text-[#181D2E] break-inside-avoid">
            {block.paragraphs.map((p, pIdx) => (
              <p key={pIdx} className={block.kind === 'Proof' ? 'mb-1.5' : 'italic mb-1.5'}>
                {pIdx === 0 && (
                  <strong className="not-italic font-semibold mr-1.5">
                    {block.kind}
                    {block.number ? ` ${block.number}` : ''}
                    {block.title ? ` (${block.title})` : ''}.
                  </strong>
                )}
                {renderInlineNodes(p, parsed.citeMap, parsed.refMap, macros, linkColor, `${bKey}-th-${pIdx}`)}
                {block.kind === 'Proof' && pIdx === block.paragraphs.length - 1 && (
                  <span className="inline-block ml-2 text-[#1B2033]" aria-hidden="true">
                    □
                  </span>
                )}
              </p>
            ))}
          </div>
        );

      case 'quote':
        return (
          <blockquote key={bKey} className="my-4 px-8 italic text-[0.96em] text-[#353C54]">
            {block.paragraphs.map((p, pIdx) => (
              <p key={pIdx} className="mb-1.5">
                {renderInlineNodes(p, parsed.citeMap, parsed.refMap, macros, linkColor, `${bKey}-q-${pIdx}`)}
              </p>
            ))}
          </blockquote>
        );

      case 'verbatim':
        return (
          <pre
            key={bKey}
            className="my-4 p-3.5 bg-[#F4F5FA] border border-[#DDE1EE] rounded font-code text-[12px] overflow-x-auto text-[#1F253A]"
          >
            {block.code}
          </pre>
        );

      case 'bibliography':
        return (
          <section key={bKey} className="mt-9 pt-4 border-t border-[#E3E6F0]">
            <h2 className="text-[1.2em] font-bold text-[#111524] mb-3">References</h2>
            {block.items.length === 0 ? (
              <p className="text-[0.88em] italic text-[#6F7691]">
                No bibliography entries found. Add entries to your <code className="font-code">.bib</code> file or check the Logs panel.
              </p>
            ) : (
              <ol className="space-y-2 text-[0.92em] text-[#262C42]">
                {block.items.map((item) => (
                  <li key={item.key} className="flex items-baseline gap-3">
                    <span className="tabular-nums text-[#4F5570] shrink-0">
                      [{item.index}]
                    </span>
                    <span>
                      {renderInlineNodes(item.content, parsed.citeMap, parsed.refMap, macros, linkColor, `${bKey}-bib-${item.key}`)}
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </section>
        );

      case 'newpage':
        return (
          <div
            key={bKey}
            className="my-5 flex items-center gap-3 select-none print:break-before-page print:my-0 print:h-0 print:overflow-hidden"
            aria-hidden="true"
          >
            <div className="flex-1 border-t border-dashed border-[#CFD4E2]" />
            <span className="text-[10px] font-sans uppercase tracking-wider text-[#8C93AE]">Page break</span>
            <div className="flex-1 border-t border-dashed border-[#CFD4E2]" />
          </div>
        );

      case 'hrule':
        return <hr key={bKey} className="my-6 border-[#CBD0E0]" />;
    }
  };

  return (
    <section aria-label="Compiled PDF preview" className="h-full w-full flex flex-col min-w-0 bg-[#E3E6F0]">
      {/* Preview Toolbar */}
      <div className="h-10 shrink-0 px-3 bg-[#1B213E] text-[#DDE1F5] border-b border-[#2C345A] flex items-center justify-between gap-2 overflow-x-auto">
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onRecompile}
            className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold text-white bg-[#5B3BA8] hover:bg-[#6E4BC4] rounded transition-colors cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className={`w-3 h-3 ${compiling ? 'animate-spin' : ''}`} aria-hidden="true" />
            Recompile
          </button>

          <button
            type="button"
            onClick={onToggleAutoCompile}
            aria-pressed={autoCompile}
            className={`px-2 py-1 text-[11px] font-medium rounded border transition-colors cursor-pointer whitespace-nowrap ${
              autoCompile
                ? 'bg-[#2D2357] border-[#4C3C8C] text-[#DDD3FF]'
                : 'bg-[#101426] border-[#2E365C] text-[#B8BEE0] hover:text-white'
            }`}
          >
            Auto: {autoCompile ? 'On' : 'Off'}
          </button>

          <button
            type="button"
            onClick={() => setLogsOpen((v) => !v)}
            aria-expanded={logsOpen}
            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-[#DDE1F5] hover:text-white hover:bg-white/10 rounded transition-colors cursor-pointer whitespace-nowrap"
          >
            {errorCount > 0 || warningCount > 0 ? (
              <AlertTriangle
                className={`w-3 h-3 ${errorCount > 0 ? 'text-[#FCA5A5]' : 'text-[#FCD34D]'}`}
                aria-hidden="true"
              />
            ) : (
              <CheckCircle2 className="w-3 h-3 text-[#B8A4F8]" aria-hidden="true" />
            )}
            <span className="tabular-nums">
              {errorCount > 0
                ? `${errorCount} ${errorCount === 1 ? 'error' : 'errors'}`
                : warningCount > 0
                ? `${warningCount} ${warningCount === 1 ? 'warning' : 'warnings'}`
                : 'Logs'}
            </span>
            {logsOpen ? (
              <ChevronDown className="w-3 h-3" aria-hidden="true" />
            ) : (
              <ChevronUp className="w-3 h-3" aria-hidden="true" />
            )}
          </button>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => {
              setZoomMode('manual');
              setManualZoom(Math.max(40, Math.round(displayPercent / 10) * 10 - 10));
            }}
            aria-label="Zoom out preview"
            className="p-1.5 text-[#B8BEE0] hover:text-white hover:bg-white/10 rounded cursor-pointer"
          >
            <ZoomOut className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => setZoomMode('fit')}
            title={`Fit to width · ${paperDims.label} (${paperDims.widthMm} × ${paperDims.heightMm} mm)`}
            className={`text-[11px] tabular-nums px-1.5 py-0.5 rounded transition-colors cursor-pointer min-w-[44px] text-center ${
              zoomMode === 'fit'
                ? 'text-[#DDD3FF] bg-[#2D2357]/70'
                : 'text-[#EEF0FA] hover:bg-white/10'
            }`}
          >
            {displayPercent}%
          </button>
          <button
            type="button"
            onClick={() => {
              setZoomMode('manual');
              setManualZoom(Math.min(160, Math.round(displayPercent / 10) * 10 + 10));
            }}
            aria-label="Zoom in preview"
            className="p-1.5 text-[#B8BEE0] hover:text-white hover:bg-white/10 rounded cursor-pointer"
          >
            <ZoomIn className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => setZoomMode('fit')}
            aria-label="Fit paper to width"
            title="Fit paper to width"
            className={`p-1.5 rounded cursor-pointer ${
              zoomMode === 'fit'
                ? 'text-[#CFC0FF] bg-white/10'
                : 'text-[#B8BEE0] hover:text-white hover:bg-white/10'
            }`}
          >
            <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
          <span className="w-px h-4 mx-1 bg-[#343E6B]" aria-hidden="true" />
          <button
            type="button"
            onClick={() => window.print()}
            aria-label="Print vector PDF"
            title="Print / Save exact vector PDF"
            className="p-1.5 text-[#B8BEE0] hover:text-[#CFC0FF] hover:bg-white/10 rounded cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {previewingFileName && mainFileName && previewingFileName !== mainFileName && (
        <div
          role="status"
          className="h-7 shrink-0 px-3 bg-[#141930] border-b border-[#2C345A] flex items-center justify-between gap-2 text-[11px] text-[#CBD0EB]"
        >
          <span className="truncate min-w-0">
            Previewing{' '}
            <strong className="font-medium text-white">{previewingFileName}</strong>
          </span>
          <div className="flex items-center gap-2 shrink-0">
            {onSetMainFile && (
              <button
                type="button"
                onClick={onSetMainFile}
                className="text-[#CFC0FF] hover:text-white hover:underline underline-offset-2 cursor-pointer whitespace-nowrap"
              >
                Set as main
              </button>
            )}
            {onSetMainFile && onBackToMain && (
              <span className="text-[#59628C]" aria-hidden="true">·</span>
            )}
            {onBackToMain && (
              <button
                type="button"
                onClick={onBackToMain}
                className="text-[#A7AED0] hover:text-white hover:underline underline-offset-2 cursor-pointer whitespace-nowrap"
              >
                Back to main
              </button>
            )}
          </div>
        </div>
      )}

      {/* Scrollable Paper Viewport — True physical A4/Letter sheet scaled cleanly */}
      <div
        ref={viewportRef}
        className="flex-1 overflow-auto ide-scroll p-5 flex justify-center items-start"
      >
        <div
          id="printable-paper-shell"
          className="relative shrink-0 mb-8"
          style={{
            width: `${Math.round(paperDims.widthPx * scale)}px`,
            height: `${Math.round(measuredPaperHeight * scale)}px`,
          }}
        >
          <article
            ref={paperRef}
            id="printable-paper"
            style={paperStyle}
            className="latex-paper-sheet bg-white shadow-[0_6px_28px_rgba(16,20,38,0.14)] border border-[#D2D6E4] transition-transform duration-100"
          >
            {!hasMaketitle && parsed.title !== 'Untitled Document' && (
              <div className="text-center mb-8">
                <h1 className="text-[1.8em] font-bold tracking-tight leading-snug text-[#111524]">
                  {parsed.title}
                </h1>
              </div>
            )}

            {leadingFullWidth.map((block, index) => renderBlock(block, index, undefined, 'hdr'))}

            {isTwoColumn ? (
              <div style={{ columnCount: 2, columnGap: '28px' }}>
                {bodyBlocks.map((block, index) => renderBlock(block, index, undefined, 'col'))}
              </div>
            ) : (
              bodyBlocks.map((block, index) => renderBlock(block, index, undefined, 'blk'))
            )}

            {parsed.blocks.length === 0 && (
              <div className="py-20 text-center text-[#6A7088]">
                <p className="text-[15px]">Start typing LaTeX in the editor to see your paper typeset live.</p>
              </div>
            )}
          </article>
        </div>
      </div>

      {/* Collapsible Compile Logs Drawer */}
      {logsOpen && (
        <div className="shrink-0 max-h-44 overflow-y-auto ide-scroll bg-[#141930] text-[#DDE1F5] border-t border-[#272F52]">
          <div className="px-3 py-1.5 bg-[#101426] border-b border-[#252C4C] flex items-center justify-between text-[11px] font-semibold text-[#F0EEFF]">
            <span>Compile diagnostics</span>
            <span className="font-normal text-[#989FC2]">Updated {lastCompiledAt}</span>
          </div>
          {parsed.diagnostics.length === 0 ? (
            <p className="px-3 py-3 text-xs text-[#CFC0FF]">
              Compiled cleanly with no errors or warnings.
            </p>
          ) : (
            <ul className="divide-y divide-[#222947]">
              {parsed.diagnostics.map((item: DiagnosticItem, idx: number) => (
                <li key={idx}>
                  <button
                    type="button"
                    onClick={() => onJumpToLine(item.line)}
                    className="w-full px-3 py-2 text-left text-xs hover:bg-white/6 flex items-start gap-2.5 cursor-pointer"
                  >
                    <span
                      className={`shrink-0 font-semibold capitalize ${
                        item.severity === 'error'
                          ? 'text-[#FCA5A5]'
                          : item.severity === 'warning'
                          ? 'text-[#FCD34D]'
                          : 'text-[#A7AED0]'
                      }`}
                    >
                      {item.severity}
                    </span>
                    <span className="tabular-nums text-[#989FC2] shrink-0">
                      Line {item.line}
                    </span>
                    <span className="text-[#EEF0FA]">{item.message}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
