import type { DocumentStats, PaperFile } from '../types';
import { renderRichPdf } from './pdfRenderer';
import {
  parseLatexDocument,
  stripComments,
  type InlineNode,
  type LatexBlock,
  type ParsedLatexDocument,
} from './latexParser';

export function sanitizeFilename(name: string, extension: string): string {
  const cleanExt = extension.replace(/^\./, '').toLowerCase();
  const base = name
    .trim()
    .replace(/\.[^/.]+$/, '')
    .replace(/[^a-zA-Z0-9-_ ]+/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .toLowerCase();
  return `${base || 'paper'}.${cleanExt}`;
}

function inlineNodesToText(
  nodes: InlineNode[],
  citeMap: Record<string, number>,
  refMap: Record<string, string>
): string {
  return nodes
    .map((n) => {
      switch (n.type) {
        case 'text':
          return n.value;
        case 'bold':
        case 'italic':
        case 'underline':
        case 'styled':
        case 'superscript':
        case 'subscript':
          return inlineNodesToText(n.children, citeMap, refMap);
        case 'footnote':
          return ` (${inlineNodesToText(n.children, citeMap, refMap)})`;
        case 'code':
          return n.value;
        case 'math':
          return n.value;
        case 'cite':
          return `[${n.keys.map((k) => citeMap[k] ?? k).join(', ')}]`;
        case 'ref': {
          const val = refMap[n.key] ?? n.key;
          return n.isEq ? `(${val})` : val;
        }
        case 'url':
          return n.label === n.href ? n.href : `${n.label} (${n.href})`;
        case 'linebreak':
          return '\n';
        case 'rule':
          return '\n--------------------\n';
        case 'vspace':
          return '\n';
        case 'hspace':
        case 'hfill':
          return ' ';
      }
    })
    .join('');
}

export function latexToPlainText(source: string, fileMap: Record<string, string> = {}): string {
  const parsed = parseLatexDocument(source, fileMap);
  const lines: string[] = [];

  const hasMaketitle = parsed.blocks.some((b) => b.type === 'maketitle');
  if (parsed.title && parsed.title !== 'Untitled Document') {
    lines.push(parsed.title.toUpperCase());
    lines.push('='.repeat(Math.min(Math.max(parsed.title.length, 12), 72)));
  }
  if (parsed.authors.length > 0) {
    lines.push(`Authors: ${parsed.authors.join(', ')}`);
  }
  if (parsed.settings.affiliations.length > 0) {
    lines.push(`Affiliations: ${parsed.settings.affiliations.join('; ')}`);
  }
  if (hasMaketitle && parsed.date) {
    lines.push(`Date: ${parsed.date}`);
  }
  if ((parsed.title && parsed.title !== 'Untitled Document') || parsed.authors.length > 0) {
    lines.push('');
  }

  const emitBlocks = (blocks: LatexBlock[]) => {
    for (const block of blocks) {
      switch (block.type) {
        case 'maketitle':
        case 'tableofcontents':
        case 'newpage':
        case 'vspace':
          break;
        case 'hrule':
        case 'rule':
          lines.push('----------------------------------------');
          lines.push('');
          break;
        case 'aligned':
        case 'adjustwidth':
        case 'minipage':
        case 'multicols':
          emitBlocks(block.blocks);
          break;
        case 'abstract':
          lines.push('ABSTRACT');
          lines.push('--------');
          for (const p of block.paragraphs) {
            lines.push(inlineNodesToText(p, parsed.citeMap, parsed.refMap));
            lines.push('');
          }
          break;
        case 'heading': {
          const prefix = block.number ? `${block.number} ` : '';
          const text = `${prefix}${block.plainTitle}`;
          lines.push(text);
          lines.push(block.level === 1 ? '-'.repeat(Math.min(text.length, 60)) : '');
          break;
        }
        case 'paragraph':
          lines.push(inlineNodesToText(block.children, parsed.citeMap, parsed.refMap));
          lines.push('');
          break;
        case 'math':
          lines.push(`    ${block.latex}${block.numbered && block.number ? `    (${block.number})` : ''}`);
          lines.push('');
          break;
        case 'list':
          block.items.forEach((item, idx) => {
            const labelText =
              block.labels?.[idx] && block.labels[idx].length > 0
                ? `${inlineNodesToText(block.labels[idx], parsed.citeMap, parsed.refMap)}: `
                : '';
            const marker = block.description ? '•' : block.ordered ? `${idx + 1}.` : '-';
            lines.push(`  ${marker} ${labelText}${inlineNodesToText(item, parsed.citeMap, parsed.refMap)}`);
          });
          lines.push('');
          break;
        case 'table':
          if (block.caption) {
            lines.push(`Table ${block.number ?? ''}: ${inlineNodesToText(block.caption, parsed.citeMap, parsed.refMap)}`);
          }
          for (const row of block.rows) {
            lines.push(
              row.map((cell) => inlineNodesToText(cell, parsed.citeMap, parsed.refMap)).join(' | ')
            );
          }
          lines.push('');
          break;
        case 'figure':
          lines.push(
            `[Figure ${block.number ?? ''}${block.src ? `: ${block.src}` : ''}]${
              block.caption ? ` ${inlineNodesToText(block.caption, parsed.citeMap, parsed.refMap)}` : ''
            }`
          );
          lines.push('');
          break;
        case 'tikz':
          lines.push(
            `[Diagram${block.number ? ` ${block.number}` : ''}]${
              block.caption ? ` ${inlineNodesToText(block.caption, parsed.citeMap, parsed.refMap)}` : ''
            }`
          );
          lines.push('');
          break;
        case 'theorem':
          lines.push(`${block.kind}${block.number ? ` ${block.number}` : ''}${block.title ? ` (${block.title})` : ''}.`);
          for (const p of block.paragraphs) {
            lines.push(inlineNodesToText(p, parsed.citeMap, parsed.refMap));
          }
          lines.push('');
          break;
        case 'quote':
          for (const p of block.paragraphs) {
            lines.push(`> ${inlineNodesToText(p, parsed.citeMap, parsed.refMap)}`);
          }
          lines.push('');
          break;
        case 'verbatim':
          lines.push(block.code);
          lines.push('');
          break;
        case 'bibliography':
          lines.push('REFERENCES');
          lines.push('----------');
          for (const item of block.items) {
            lines.push(`[${item.index}] ${inlineNodesToText(item.content, parsed.citeMap, parsed.refMap)}`);
          }
          lines.push('');
          break;
      }
    }
  };

  emitBlocks(parsed.blocks);

  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}

export function buildFileMap(files: PaperFile[]): Record<string, string> {
  const map: Record<string, string> = {};
  for (const f of files) {
    if (f.language === 'image' || f.language === 'binary' || f.encoding === 'base64') {
      continue;
    }
    map[f.name] = f.content;
    if (f.name.endsWith('.tex') || f.name.toLowerCase().endsWith('.bib')) {
      map[f.name.slice(0, -4)] = f.content;
    }
    const slash = f.name.lastIndexOf('/');
    if (slash !== -1) {
      const base = f.name.slice(slash + 1);
      if (!Object.prototype.hasOwnProperty.call(map, base)) {
        map[base] = f.content;
      }
      if (base.endsWith('.tex') || base.toLowerCase().endsWith('.bib')) {
        const stem = base.slice(0, -4);
        if (!Object.prototype.hasOwnProperty.call(map, stem)) {
          map[stem] = f.content;
        }
      }
    }
  }
  return map;
}

export function buildAssetMap(files: PaperFile[]): Record<string, PaperFile> {
  const map: Record<string, PaperFile> = {};
  for (const f of files) {
    if (f.language !== 'image' && f.language !== 'binary') continue;
    const lower = f.name.toLowerCase();
    map[f.name] = f;
    if (!Object.prototype.hasOwnProperty.call(map, lower)) map[lower] = f;

    const dotIdx = lower.lastIndexOf('.');
    if (dotIdx > lower.lastIndexOf('/')) {
      const noExt = lower.slice(0, dotIdx);
      if (!Object.prototype.hasOwnProperty.call(map, noExt)) map[noExt] = f;
    }

    const slash = f.name.lastIndexOf('/');
    if (slash !== -1) {
      const base = f.name.slice(slash + 1);
      const baseLower = base.toLowerCase();
      if (!Object.prototype.hasOwnProperty.call(map, base)) map[base] = f;
      if (!Object.prototype.hasOwnProperty.call(map, baseLower)) map[baseLower] = f;
      const baseDot = baseLower.lastIndexOf('.');
      if (baseDot !== -1) {
        const stem = baseLower.slice(0, baseDot);
        if (!Object.prototype.hasOwnProperty.call(map, stem)) map[stem] = f;
      }
    }
  }
  return map;
}

export function lookupAssetFile(
  assets: Record<string, PaperFile> | undefined,
  src: string | undefined
): PaperFile | undefined {
  if (!assets || !src) return undefined;
  const cleaned = src.trim().replace(/^\.\//, '').replace(/\\/g, '/');
  if (!cleaned) return undefined;
  const lower = cleaned.toLowerCase();
  if (assets[cleaned]) return assets[cleaned];
  if (assets[lower]) return assets[lower];
  const slash = lower.lastIndexOf('/');
  if (slash !== -1) {
    const base = lower.slice(slash + 1);
    if (assets[base]) return assets[base];
    const dot = base.lastIndexOf('.');
    if (dot !== -1 && assets[base.slice(0, dot)]) return assets[base.slice(0, dot)];
  }
  const dot = lower.lastIndexOf('.');
  if (dot !== -1 && assets[lower.slice(0, dot)]) return assets[lower.slice(0, dot)];
  return undefined;
}

function countBlocks(blocks: LatexBlock[], predicate: (b: LatexBlock) => boolean): number {
  let count = 0;
  for (const b of blocks) {
    if (predicate(b)) count++;
    if (b.type === 'aligned' || b.type === 'adjustwidth' || b.type === 'minipage' || b.type === 'multicols') {
      count += countBlocks(b.blocks, predicate);
    }
  }
  return count;
}

export function computeDocumentStats(source: string, fileMap: Record<string, string> = {}): DocumentStats {
  const cleaned = stripComments(source);
  const parsed = parseLatexDocument(source, fileMap);
  const plain = latexToPlainText(source, fileMap);
  const words = plain.split(/\s+/).filter(Boolean).length;

  return {
    words,
    characters: source.length,
    lines: source.split('\n').length,
    sections: countBlocks(parsed.blocks, (b) => b.type === 'heading' && b.level === 1),
    equations: countBlocks(parsed.blocks, (b) => b.type === 'math'),
    citations: (cleaned.match(/\\(?:cite[pt]?|onlinecite|textcite|autocite|parencite)\{/g) || []).length,
    figures: countBlocks(parsed.blocks, (b) => b.type === 'figure' || b.type === 'tikz'),
    tables: countBlocks(parsed.blocks, (b) => b.type === 'table'),
  };
}

export function buildBundledLatex(files: PaperFile[], mainFile: string): string {
  const main = files.find((f) => f.name === mainFile) ?? files[0];
  if (!main) return '';
  const extras = files.filter(
    (f) => f.name !== main.name && f.language !== 'image' && f.language !== 'binary' && f.encoding !== 'base64'
  );
  if (extras.length === 0) return main.content;

  let bundled = main.content;
  for (const extra of extras) {
    const base = extra.name.replace(/\.tex$/, '');
    const re = new RegExp(`\\\\(?:input|include)\\{(?:${base}|${extra.name})\\}`, 'g');
    if (re.test(bundled)) {
      bundled = bundled.replace(re, `\n% --- Embedded from ${extra.name} ---\n${extra.content}\n`);
    }
  }
  return bundled;
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function triggerTextDownload(content: string, filename: string, mimeType: string): void {
  const blob = new Blob([content], { type: `${mimeType};charset=utf-8` });
  triggerBlobDownload(blob, filename);
}

/**
 * Generates and downloads a richly formatted PDF matching the viewer's exact paper size,
 * geometry margins, font sizes, bold/italic/smallCaps/colors, rules, spacing, titlesec
 * headings, Unicode math, uploaded images, and native vector TikZ diagrams.
 */
export function generateAndDownloadPdf(
  parsed: ParsedLatexDocument,
  filename: string,
  assets?: Record<string, PaperFile>
): void {
  renderRichPdf(parsed, filename, assets);
}

