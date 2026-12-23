import type { DiagnosticItem, OutlineItem, PaperFile } from '../types';
import { isLatexDocFileName } from './fileTree';
import {
  buildKatexMacros,
  expandUserMacros,
  extractPreambleMacros,
  latexLengthToCss,
  resolveLatexColor,
  type MacroDef,
} from './latexMacros';
import { resolveBibliographyEntries } from './bibtexParser';

export type FontSizeToken =
  | 'tiny'
  | 'scriptsize'
  | 'footnotesize'
  | 'small'
  | 'normalsize'
  | 'large'
  | 'Large'
  | 'LARGE'
  | 'huge'
  | 'Huge';

export interface InlineStyle {
  size?: FontSizeToken;
  weight?: 'bold' | 'normal';
  italic?: boolean;
  slant?: boolean;
  smallCaps?: boolean;
  family?: 'serif' | 'sans' | 'mono';
  color?: string;
  bgColor?: string;
  borderColor?: string;
  underline?: boolean;
  strikethrough?: boolean;
  uppercase?: boolean;
  lowercase?: boolean;
}

export type InlineNode =
  | { type: 'text'; value: string }
  | { type: 'bold'; children: InlineNode[] }
  | { type: 'italic'; children: InlineNode[] }
  | { type: 'underline'; children: InlineNode[] }
  | { type: 'styled'; style: InlineStyle; children: InlineNode[] }
  | { type: 'code'; value: string }
  | { type: 'math'; value: string }
  | { type: 'cite'; keys: string[] }
  | { type: 'ref'; key: string; isEq?: boolean }
  | { type: 'footnote'; children: InlineNode[] }
  | { type: 'url'; href: string; label: string }
  | { type: 'superscript'; children: InlineNode[] }
  | { type: 'subscript'; children: InlineNode[] }
  | { type: 'linebreak'; space?: string }
  | { type: 'rule'; width: string; height: string; raise?: string }
  | { type: 'vspace'; size: string }
  | { type: 'hspace'; size: string }
  | { type: 'hfill' };

export type LatexBlock =
  | { type: 'maketitle'; line: number }
  | { type: 'tableofcontents'; line: number }
  | { type: 'abstract'; line: number; paragraphs: InlineNode[][] }
  | { type: 'heading'; level: 1 | 2 | 3 | 4; number: string; title: InlineNode[]; plainTitle: string; line: number; id: string }
  | { type: 'paragraph'; line: number; children: InlineNode[]; align?: 'left' | 'center' | 'right' }
  | { type: 'math'; line: number; latex: string; numbered: boolean; number?: number; label?: string }
  | { type: 'list'; line: number; ordered: boolean; description?: boolean; items: InlineNode[][]; labels?: InlineNode[][] }
  | { type: 'table'; line: number; caption?: InlineNode[]; label?: string; number?: number; align: string[]; rows: InlineNode[][][] }
  | { type: 'figure'; line: number; caption?: InlineNode[]; label?: string; number?: number; src?: string; widthFrac?: number }
  | { type: 'theorem'; line: number; kind: string; title?: string; number?: number; paragraphs: InlineNode[][] }
  | { type: 'quote'; line: number; paragraphs: InlineNode[][] }
  | { type: 'verbatim'; line: number; code: string }
  | { type: 'bibliography'; line: number; items: { key: string; index: number; content: InlineNode[] }[] }
  | { type: 'aligned'; line: number; align: 'left' | 'center' | 'right'; blocks: LatexBlock[] }
  | { type: 'adjustwidth'; line: number; left: string; right: string; blocks: LatexBlock[] }
  | { type: 'minipage'; line: number; width: string; blocks: LatexBlock[] }
  | { type: 'multicols'; line: number; cols: number; blocks: LatexBlock[] }
  | { type: 'rule'; line: number; width: string; height: string }
  | { type: 'vspace'; line: number; size: string }
  | { type: 'tikz'; line: number; code: string; caption?: InlineNode[]; label?: string; number?: number }
  | { type: 'newpage'; line: number }
  | { type: 'hrule'; line: number };

export interface TitleFormatSpec {
  align?: 'left' | 'center' | 'right';
  size?: FontSizeToken;
  bold?: boolean;
  italic?: boolean;
  smallCaps?: boolean;
  uppercase?: boolean;
  color?: string;
  labelSep?: string;
}

export interface DocumentSettings {
  classOptions: string[];
  baseFontSizePt: 10 | 11 | 12;
  columns: 1 | 2;
  paperSize: 'a4' | 'letter' | 'legal' | 'a5' | 'b5';
  landscape: boolean;
  margins: { top?: string; right?: string; bottom?: string; left?: string };
  raggedBottom: boolean;
  raggedRight: boolean;
  notitlepage: boolean;
  longbibliography: boolean;
  nofootinbib: boolean;
  superscriptAddress: boolean;
  titleFormats: Record<string, TitleFormatSpec>;
  affiliations: string[];
  emails: string[];
  preprint: string;
  keywords: string;
  tikzLibraries: string[];
  colors: Record<string, string>;
  katexMacros: Record<string, string>;
  customMacroNames: string[];
  linkColor: string;
}

export interface ParsedLatexDocument {
  documentClass: string;
  title: string;
  authors: string[];
  date: string;
  packages: string[];
  blocks: LatexBlock[];
  outline: OutlineItem[];
  diagnostics: DiagnosticItem[];
  citeMap: Record<string, number>;
  refMap: Record<string, string>;
  settings: DocumentSettings;
}

const FONT_SIZE_COMMANDS: FontSizeToken[] = [
  'tiny',
  'scriptsize',
  'footnotesize',
  'small',
  'normalsize',
  'large',
  'Large',
  'LARGE',
  'huge',
  'Huge',
];

const IGNORE_NO_ARG_COMMANDS = new Set([
  'centering',
  'raggedright',
  'raggedleft',
  'raggedbottom',
  'flushbottom',
  'noindent',
  'indent',
  'sloppy',
  'fussy',
  'relax',
  'protect',
  'allowdisplaybreaks',
  'onehalfspacing',
  'doublespacing',
  'singlespacing',
  'frenchspacing',
  'nonfrenchspacing',
  'maketitle',
  'nonumber',
  'notag',
  'quad', // handled in escapes when inside buffer
]);

const IGNORE_BRACED_COMMANDS = new Set([
  'label',
  'pagestyle',
  'thispagestyle',
  'usetikzlibrary',
  'geometry',
  'hypersetup',
  'tikzset',
  'pgfplotsset',
  'graphicspath',
  'floatplacement',
  'lstset',
  'linespread',
  'theoremstyle',
  'input',
  'include',
  'usepackage',
  'documentclass',
  'definecolor',
  'colorlet',
  'numberwithin',
  'setcounter',
  'addtocounter',
  'setlength',
  'addtolength',
  'titleformat',
  'titlespacing',
]);

/**
 * Strip unescaped LaTeX comments while preserving line count.
 */
export function stripComments(source: string): string {
  return source
    .split('\n')
    .map((line) => {
      let out = '';
      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '\\' && i + 1 < line.length) {
          out += ch + line[i + 1];
          i++;
          continue;
        }
        if (ch === '%') {
          break;
        }
        out += ch;
      }
      return out;
    })
    .join('\n');
}

/**
 * Reads a balanced `{ ... }` group starting at `startIndex` (which must point to `{`).
 */
export function readBracedArg(text: string, startIndex: number): { value: string; endIndex: number } | null {
  let i = startIndex;
  while (i < text.length && /\s/.test(text[i])) i++;
  if (i >= text.length || text[i] !== '{') return null;
  let depth = 0;
  const contentStart = i + 1;
  while (i < text.length) {
    const ch = text[i];
    if (ch === '\\' && i + 1 < text.length) {
      i += 2;
      continue;
    }
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) {
        return { value: text.slice(contentStart, i), endIndex: i + 1 };
      }
    }
    i++;
  }
  return null;
}

/**
 * Reads an optional `[ ... ]` group starting at `startIndex`.
 */
export function readOptionalArg(text: string, startIndex: number): { value: string; endIndex: number } | null {
  let i = startIndex;
  while (i < text.length && /\s/.test(text[i])) i++;
  if (i >= text.length || text[i] !== '[') return null;
  let depth = 0;
  const contentStart = i + 1;
  while (i < text.length) {
    const ch = text[i];
    if (ch === '\\' && i + 1 < text.length) {
      i += 2;
      continue;
    }
    if (ch === '[') depth++;
    else if (ch === ']') {
      depth--;
      if (depth === 0) {
        return { value: text.slice(contentStart, i), endIndex: i + 1 };
      }
    }
    i++;
  }
  return null;
}

function formatDateToken(raw: string): string {
  const cleaned = raw.trim();
  if (!cleaned || cleaned === '\\today') {
    return new Date().toLocaleDateString('en-US', {
      month: 'long',
      day: 'numeric',
      year: 'numeric',
    });
  }
  return cleaned.replace(/\\,/g, ' ').replace(/~/g, ' ');
}

function getLineNumber(text: string, index: number): number {
  let line = 1;
  for (let i = 0; i < index && i < text.length; i++) {
    if (text[i] === '\n') line++;
  }
  return line;
}

function toAlphaIndex(n: number): string {
  if (n <= 0) return 'A';
  let num = n;
  let out = '';
  while (num > 0) {
    num--;
    out = String.fromCharCode(65 + (num % 26)) + out;
    num = Math.floor(num / 26);
  }
  return out;
}

const ACCENT_MAP: Record<string, Record<string, string>> = {
  "'": { a: 'á', e: 'é', i: 'í', o: 'ó', u: 'ú', y: 'ý', A: 'Á', E: 'É', I: 'Í', O: 'Ó', U: 'Ú', Y: 'Ý', c: 'ć', n: 'ń', s: 'ś', z: 'ź' },
  '`': { a: 'à', e: 'è', i: 'ì', o: 'ò', u: 'ù', A: 'À', E: 'È', I: 'Ì', O: 'Ò', U: 'Ù' },
  '"': { a: 'ä', e: 'ë', i: 'ï', o: 'ö', u: 'ü', y: 'ÿ', A: 'Ä', E: 'Ë', I: 'Ï', O: 'Ö', U: 'Ü' },
  '^': { a: 'â', e: 'ê', i: 'î', o: 'ô', u: 'û', A: 'Â', E: 'Ê', I: 'Î', O: 'Ô', U: 'Û' },
  '~': { a: 'ã', n: 'ñ', o: 'õ', A: 'Ã', N: 'Ñ', O: 'Õ' },
  '=': { a: 'ā', e: 'ē', i: 'ī', o: 'ō', u: 'ū', A: 'Ā', E: 'Ē', I: 'Ī', O: 'Ō', U: 'Ū' },
  c: { c: 'ç', C: 'Ç', s: 'ş', S: 'Ş' },
  v: { c: 'č', s: 'š', z: 'ž', C: 'Č', S: 'Š', Z: 'Ž' },
  u: { a: 'ă', g: 'ğ', A: 'Ă', G: 'Ğ' },
  r: { a: 'å', A: 'Å' },
  H: { o: 'ő', u: 'ű', O: 'Ő', U: 'Ű' },
};

function decodeLatexEscapes(str: string): string {
  return str
    .replace(/\\%/g, '%')
    .replace(/\\&/g, '&')
    .replace(/\\#/g, '#')
    .replace(/\\\$/g, '$')
    .replace(/\\_/g, '_')
    .replace(/\\\{/g, '{')
    .replace(/\\\}/g, '}')
    .replace(/\\~/g, '~')
    .replace(/~/g, '\u00A0')
    .replace(/---/g, '—')
    .replace(/--/g, '–')
    .replace(/``/g, '“')
    .replace(/''/g, '”')
    .replace(/\\textquotedblleft/g, '“')
    .replace(/\\textquotedblright/g, '”')
    .replace(/\\textendash/g, '–')
    .replace(/\\textemdash/g, '—')
    .replace(/\\textbullet/g, '•')
    .replace(/\\textdegree/g, '°')
    .replace(/\\textcopyright/g, '©')
    .replace(/\\textregistered/g, '®')
    .replace(/\\texttrademark/g, '™')
    .replace(/\\textbackslash/g, '\\')
    .replace(/\\textasciitilde/g, '~')
    .replace(/\\textasciicircum/g, '^')
    .replace(/\\LaTeX(?:\{\}|\b)/g, 'LaTeX')
    .replace(/\\TeX(?:\{\}|\b)/g, 'TeX')
    .replace(/\\quad/g, '  ')
    .replace(/\\qquad/g, '    ')
    .replace(/\\,/g, '\u2009')
    .replace(/\\;/g, '\u2005')
    .replace(/\\:/g, '\u2005')
    .replace(/\\!/g, '');
}

function wrapStyled(style: InlineStyle, children: InlineNode[]): InlineNode[] {
  if (children.length === 0) return [];
  if (Object.keys(style).length === 0) return children;
  return [{ type: 'styled', style, children }];
}

function mergeStyle(base: InlineStyle, patch: InlineStyle): InlineStyle {
  return { ...base, ...patch };
}

function hasAnyStyle(style: InlineStyle): boolean {
  return Object.keys(style).length > 0;
}

export function parseInline(raw: string, customColors: Record<string, string> = {}): InlineNode[] {
  const nodes: InlineNode[] = [];
  let i = 0;
  let buffer = '';
  let activeStyle: InlineStyle = {};

  const pushNode = (node: InlineNode) => {
    if (hasAnyStyle(activeStyle) && node.type !== 'linebreak' && node.type !== 'vspace' && node.type !== 'hspace' && node.type !== 'hfill' && node.type !== 'rule') {
      nodes.push({ type: 'styled', style: { ...activeStyle }, children: [node] });
    } else {
      nodes.push(node);
    }
  };

  const flush = () => {
    if (buffer) {
      pushNode({ type: 'text', value: decodeLatexEscapes(buffer) });
      buffer = '';
    }
  };

  while (i < raw.length) {
    const ch = raw[i];

    // Scoped group { ... } — handles {\Huge \textbf{Title}}, {\color{red} text}, etc.
    if (ch === '{') {
      const grp = readBracedArg(raw, i);
      if (grp) {
        flush();
        const innerNodes = parseInline(grp.value, customColors);
        if (hasAnyStyle(activeStyle)) {
          nodes.push(...wrapStyled({ ...activeStyle }, innerNodes));
        } else {
          nodes.push(...innerNodes);
        }
        i = grp.endIndex;
        continue;
      }
      // Unclosed brace — skip rendering stray character
      i++;
      continue;
    }

    if (ch === '}') {
      i++;
      continue;
    }

    // Escaped special chars
    if (ch === '\\' && i + 1 < raw.length && ['%', '&', '#', '$', '_', '{', '}', ' '].includes(raw[i + 1])) {
      buffer += ch + raw[i + 1];
      i += 2;
      continue;
    }

    // LaTeX accents: symbol accents (\'e, \"o, \~n, \={a}) or word accents with braces (\c{c}, \v{s}, \H{o}, \r{a}, \u{a})
    if (ch === '\\' && i + 1 < raw.length && ACCENT_MAP[raw[i + 1]]) {
      const accent = raw[i + 1];
      const isLetterAccent = /[a-zA-Z]/.test(accent);
      const next = raw[i + 2];
      if (next === '{') {
        const arg = readBracedArg(raw, i + 2);
        if (arg) {
          const base = arg.value.trim();
          buffer += ACCENT_MAP[accent][base] ?? base;
          i = arg.endIndex;
          continue;
        }
      } else if (!isLetterAccent && next && /[a-zA-Z]/.test(next)) {
        buffer += ACCENT_MAP[accent][next] ?? next;
        i += 3;
        continue;
      } else if (isLetterAccent && next === ' ' && i + 3 < raw.length && /[a-zA-Z]/.test(raw[i + 3]) && !/[a-zA-Z]/.test(raw[i + 4] ?? '')) {
        buffer += ACCENT_MAP[accent][raw[i + 3]] ?? raw[i + 3];
        i += 4;
        continue;
      }
    }

    // Inline math $...$
    if (ch === '$' && raw[i + 1] !== '$') {
      const end = raw.indexOf('$', i + 1);
      if (end !== -1) {
        flush();
        pushNode({ type: 'math', value: raw.slice(i + 1, end).trim() });
        i = end + 1;
        continue;
      }
    }

    // Inline math \(...\)
    if (ch === '\\' && raw[i + 1] === '(') {
      const end = raw.indexOf('\\)', i + 2);
      if (end !== -1) {
        flush();
        pushNode({ type: 'math', value: raw.slice(i + 2, end).trim() });
        i = end + 2;
        continue;
      }
    }

    // Explicit line break \\[len] or \\*[len]
    if (ch === '\\' && raw[i + 1] === '\\') {
      flush();
      let afterBreak = i + 2;
      if (raw[afterBreak] === '*') afterBreak++;
      const opt = readOptionalArg(raw, afterBreak);
      const space = opt ? latexLengthToCss(opt.value, 'space') : undefined;
      nodes.push({ type: 'linebreak', space });
      i = opt ? opt.endIndex : afterBreak;
      continue;
    }

    // Spacing shortcuts \, \; \: \!
    if (ch === '\\' && i + 1 < raw.length && [',', ';', ':', '!'].includes(raw[i + 1])) {
      buffer += raw[i + 1] === '!' ? '' : '\u2009';
      i += 2;
      continue;
    }

    // Commands
    if (ch === '\\') {
      const cmdMatch = raw.slice(i).match(/^\\([a-zA-Z]+\*?)/);
      if (cmdMatch) {
        const cmd = cmdMatch[1];
        const baseCmd = cmd.endsWith('*') ? cmd.slice(0, -1) : cmd;
        const afterCmd = i + cmdMatch[0].length;

        // Font size switches (apply to remainder of current group!)
        if ((FONT_SIZE_COMMANDS as string[]).includes(cmd)) {
          flush();
          activeStyle = mergeStyle(activeStyle, { size: cmd as FontSizeToken });
          i = afterCmd;
          continue;
        }

        // Declaration-style font switches (apply to remainder of current group)
        if (cmd === 'bfseries' || cmd === 'bf') {
          flush();
          activeStyle = mergeStyle(activeStyle, { weight: 'bold' });
          i = afterCmd;
          continue;
        }
        if (cmd === 'mdseries') {
          flush();
          activeStyle = mergeStyle(activeStyle, { weight: 'normal' });
          i = afterCmd;
          continue;
        }
        if (cmd === 'itshape' || cmd === 'it' || cmd === 'em') {
          flush();
          activeStyle = mergeStyle(activeStyle, { italic: true });
          i = afterCmd;
          continue;
        }
        if (cmd === 'slshape' || cmd === 'sl') {
          flush();
          activeStyle = mergeStyle(activeStyle, { slant: true });
          i = afterCmd;
          continue;
        }
        if (cmd === 'scshape' || cmd === 'sc') {
          flush();
          activeStyle = mergeStyle(activeStyle, { smallCaps: true });
          i = afterCmd;
          continue;
        }
        if (cmd === 'upshape' || cmd === 'normalfont') {
          flush();
          activeStyle = mergeStyle(activeStyle, { italic: false, slant: false, smallCaps: false, weight: 'normal', family: 'serif' });
          i = afterCmd;
          continue;
        }
        if (cmd === 'sffamily' || cmd === 'sf') {
          flush();
          activeStyle = mergeStyle(activeStyle, { family: 'sans' });
          i = afterCmd;
          continue;
        }
        if (cmd === 'rmfamily' || cmd === 'rm') {
          flush();
          activeStyle = mergeStyle(activeStyle, { family: 'serif' });
          i = afterCmd;
          continue;
        }
        if (cmd === 'ttfamily' || cmd === 'tt') {
          flush();
          activeStyle = mergeStyle(activeStyle, { family: 'mono' });
          i = afterCmd;
          continue;
        }

        // \color{name} switch
        if (cmd === 'color') {
          const opt = readOptionalArg(raw, afterCmd);
          const arg = readBracedArg(raw, opt ? opt.endIndex : afterCmd);
          if (arg) {
            flush();
            activeStyle = mergeStyle(activeStyle, { color: resolveLatexColor(arg.value, customColors) });
            i = arg.endIndex;
            continue;
          }
        }

        // \textcolor{color}{text}
        if (cmd === 'textcolor') {
          const opt = readOptionalArg(raw, afterCmd);
          const colArg = readBracedArg(raw, opt ? opt.endIndex : afterCmd);
          const txtArg = colArg ? readBracedArg(raw, colArg.endIndex) : null;
          if (colArg && txtArg) {
            flush();
            const color = resolveLatexColor(colArg.value, customColors);
            pushNode({ type: 'styled', style: { color }, children: parseInline(txtArg.value, customColors) });
            i = txtArg.endIndex;
            continue;
          }
        }

        // \colorbox{bg}{text}
        if (cmd === 'colorbox') {
          const colArg = readBracedArg(raw, afterCmd);
          const txtArg = colArg ? readBracedArg(raw, colArg.endIndex) : null;
          if (colArg && txtArg) {
            flush();
            const bgColor = resolveLatexColor(colArg.value, customColors);
            pushNode({ type: 'styled', style: { bgColor }, children: parseInline(txtArg.value, customColors) });
            i = txtArg.endIndex;
            continue;
          }
        }

        // \fcolorbox{border}{bg}{text}
        if (cmd === 'fcolorbox') {
          const borderArg = readBracedArg(raw, afterCmd);
          const bgArg = borderArg ? readBracedArg(raw, borderArg.endIndex) : null;
          const txtArg = bgArg ? readBracedArg(raw, bgArg.endIndex) : null;
          if (borderArg && bgArg && txtArg) {
            flush();
            pushNode({
              type: 'styled',
              style: {
                borderColor: resolveLatexColor(borderArg.value, customColors),
                bgColor: resolveLatexColor(bgArg.value, customColors),
              },
              children: parseInline(txtArg.value, customColors),
            });
            i = txtArg.endIndex;
            continue;
          }
        }

        // Argument-form styling commands
        if (cmd === 'textbf' || cmd === 'mathbf') {
          const arg = readBracedArg(raw, afterCmd);
          if (arg) {
            flush();
            pushNode({ type: 'bold', children: parseInline(arg.value, customColors) });
            i = arg.endIndex;
            continue;
          }
        }
        if (cmd === 'textit' || cmd === 'emph') {
          const arg = readBracedArg(raw, afterCmd);
          if (arg) {
            flush();
            pushNode({ type: 'italic', children: parseInline(arg.value, customColors) });
            i = arg.endIndex;
            continue;
          }
        }
        if (cmd === 'textsl') {
          const arg = readBracedArg(raw, afterCmd);
          if (arg) {
            flush();
            pushNode({ type: 'styled', style: { slant: true }, children: parseInline(arg.value, customColors) });
            i = arg.endIndex;
            continue;
          }
        }
        if (cmd === 'textsc') {
          const arg = readBracedArg(raw, afterCmd);
          if (arg) {
            flush();
            pushNode({ type: 'styled', style: { smallCaps: true }, children: parseInline(arg.value, customColors) });
            i = arg.endIndex;
            continue;
          }
        }
        if (cmd === 'textsf') {
          const arg = readBracedArg(raw, afterCmd);
          if (arg) {
            flush();
            pushNode({ type: 'styled', style: { family: 'sans' }, children: parseInline(arg.value, customColors) });
            i = arg.endIndex;
            continue;
          }
        }
        if (cmd === 'textrm' || cmd === 'textnormal' || cmd === 'textup' || cmd === 'mbox' || cmd === 'hbox' || cmd === 'text' || cmd === 'NoCaseChange') {
          const arg = readBracedArg(raw, afterCmd);
          if (arg) {
            flush();
            const children = parseInline(arg.value, customColors);
            if (cmd === 'textup' || cmd === 'textnormal') {
              pushNode({ type: 'styled', style: { italic: false, slant: false, weight: 'normal' }, children });
            } else {
              nodes.push(...children);
            }
            i = arg.endIndex;
            continue;
          }
        }
        if (cmd === 'MakeUppercase' || cmd === 'uppercase') {
          const arg = readBracedArg(raw, afterCmd);
          if (arg) {
            flush();
            pushNode({ type: 'styled', style: { uppercase: true }, children: parseInline(arg.value, customColors) });
            i = arg.endIndex;
            continue;
          }
        }
        if (cmd === 'MakeLowercase' || cmd === 'lowercase') {
          const arg = readBracedArg(raw, afterCmd);
          if (arg) {
            flush();
            pushNode({ type: 'styled', style: { lowercase: true }, children: parseInline(arg.value, customColors) });
            i = arg.endIndex;
            continue;
          }
        }
        if (cmd === 'underline' || cmd === 'uline') {
          const arg = readBracedArg(raw, afterCmd);
          if (arg) {
            flush();
            pushNode({ type: 'underline', children: parseInline(arg.value, customColors) });
            i = arg.endIndex;
            continue;
          }
        }
        if (cmd === 'sout' || cmd === 'st') {
          const arg = readBracedArg(raw, afterCmd);
          if (arg) {
            flush();
            pushNode({ type: 'styled', style: { strikethrough: true }, children: parseInline(arg.value, customColors) });
            i = arg.endIndex;
            continue;
          }
        }
        if (cmd === 'texttt' || cmd === 'nolinkurl') {
          const arg = readBracedArg(raw, afterCmd);
          if (arg) {
            flush();
            pushNode({ type: 'code', value: arg.value });
            i = arg.endIndex;
            continue;
          }
        }
        if (cmd === 'verb') {
          const afterStar = raw[afterCmd] === '*' ? afterCmd + 1 : afterCmd;
          const delim = raw[afterStar];
          if (delim && delim !== '{') {
            const end = raw.indexOf(delim, afterStar + 1);
            if (end !== -1) {
              flush();
              pushNode({ type: 'code', value: raw.slice(afterStar + 1, end) });
              i = end + 1;
              continue;
            }
          }
          const arg = readBracedArg(raw, afterStar);
          if (arg) {
            flush();
            pushNode({ type: 'code', value: arg.value });
            i = arg.endIndex;
            continue;
          }
        }
        if (cmd === 'textsuperscript') {
          const arg = readBracedArg(raw, afterCmd);
          if (arg) {
            flush();
            pushNode({ type: 'superscript', children: parseInline(arg.value, customColors) });
            i = arg.endIndex;
            continue;
          }
        }
        if (cmd === 'textsubscript') {
          const arg = readBracedArg(raw, afterCmd);
          if (arg) {
            flush();
            pushNode({ type: 'subscript', children: parseInline(arg.value, customColors) });
            i = arg.endIndex;
            continue;
          }
        }

        // \rule[raise]{width}{height}
        if (cmd === 'rule') {
          const raiseOpt = readOptionalArg(raw, afterCmd);
          const wArg = readBracedArg(raw, raiseOpt ? raiseOpt.endIndex : afterCmd);
          const hArg = wArg ? readBracedArg(raw, wArg.endIndex) : null;
          if (wArg && hArg) {
            flush();
            nodes.push({
              type: 'rule',
              width: latexLengthToCss(wArg.value, 'width') ?? '25%',
              height: latexLengthToCss(hArg.value, 'height') ?? '1px',
              raise: raiseOpt ? latexLengthToCss(raiseOpt.value, 'space') : undefined,
            });
            i = hArg.endIndex;
            continue;
          }
        }

        // \vspace{len} / \vspace*{len}
        if (baseCmd === 'vspace') {
          const arg = readBracedArg(raw, afterCmd);
          if (arg) {
            flush();
            const size = latexLengthToCss(arg.value, 'space');
            if (size) nodes.push({ type: 'vspace', size });
            i = arg.endIndex;
            continue;
          }
        }

        // \hspace{len} / \hspace*{len}
        if (baseCmd === 'hspace') {
          const arg = readBracedArg(raw, afterCmd);
          if (arg) {
            flush();
            const size = latexLengthToCss(arg.value, 'space');
            if (size) nodes.push({ type: 'hspace', size });
            i = arg.endIndex;
            continue;
          }
        }

        if (cmd === 'hfill') {
          flush();
          nodes.push({ type: 'hfill' });
          i = afterCmd;
          continue;
        }
        if (cmd === 'smallskip' || cmd === 'medskip' || cmd === 'bigskip') {
          flush();
          nodes.push({ type: 'vspace', size: cmd === 'smallskip' ? '4px' : cmd === 'medskip' ? '8px' : '16px' });
          i = afterCmd;
          continue;
        }

        // Citations
        if (['cite', 'citep', 'citet', 'citeauthor', 'citeyear', 'onlinecite', 'textcite', 'autocite', 'parencite'].includes(baseCmd)) {
          const opt1 = readOptionalArg(raw, afterCmd);
          const opt2 = opt1 ? readOptionalArg(raw, opt1.endIndex) : null;
          const arg = readBracedArg(raw, opt2 ? opt2.endIndex : opt1 ? opt1.endIndex : afterCmd);
          if (arg) {
            flush();
            const keys = arg.value
              .split(',')
              .map((k) => k.trim())
              .filter(Boolean);
            pushNode({ type: 'cite', keys });
            i = arg.endIndex;
            continue;
          }
        }

        // Cross-references
        if (['ref', 'eqref', 'autoref', 'cref', 'Cref', 'pageref', 'nameref'].includes(baseCmd)) {
          const arg = readBracedArg(raw, afterCmd);
          if (arg) {
            flush();
            pushNode({ type: 'ref', key: arg.value.trim(), isEq: baseCmd === 'eqref' });
            i = arg.endIndex;
            continue;
          }
        }

        if (cmd === 'footnote' || cmd === 'thanks') {
          const arg = readBracedArg(raw, afterCmd);
          if (arg) {
            flush();
            nodes.push({ type: 'footnote', children: parseInline(arg.value, customColors) });
            i = arg.endIndex;
            continue;
          }
        }
        if (cmd === 'href') {
          const urlArg = readBracedArg(raw, afterCmd);
          const labelArg = urlArg ? readBracedArg(raw, urlArg.endIndex) : null;
          if (urlArg && labelArg) {
            flush();
            const href = urlArg.value.trim();
            pushNode({ type: 'url', href, label: labelArg.value.trim() });
            i = labelArg.endIndex;
            continue;
          }
        }
        if (cmd === 'url') {
          const urlArg = readBracedArg(raw, afterCmd);
          if (urlArg) {
            flush();
            const href = urlArg.value.trim();
            pushNode({ type: 'url', href, label: href });
            i = urlArg.endIndex;
            continue;
          }
        }

        // Ignored no-arg formatting declarations
        if (IGNORE_NO_ARG_COMMANDS.has(baseCmd)) {
          i = afterCmd;
          continue;
        }

        // Ignored multi-arg style/layout declarations
        if (IGNORE_BRACED_COMMANDS.has(baseCmd)) {
          let cursor = afterCmd;
          const opt = readOptionalArg(raw, cursor);
          if (opt) cursor = opt.endIndex;
          let count = 0;
          const maxArgs = baseCmd === 'definecolor' || baseCmd === 'titleformat' ? 4 : baseCmd === 'setlength' || baseCmd === 'colorlet' ? 2 : 1;
          while (count < maxArgs) {
            const nextArg = readBracedArg(raw, cursor);
            if (!nextArg) break;
            cursor = nextArg.endIndex;
            count++;
          }
          i = cursor;
          continue;
        }

        if (cmd === 'newline' || cmd === 'linebreak' || cmd === 'par') {
          flush();
          nodes.push({ type: 'linebreak' });
          i = afterCmd;
          continue;
        }

        // Typographic symbols
        if (cmd === 'LaTeX' || cmd === 'TeX') {
          buffer += cmd;
          i = afterCmd;
          continue;
        }
        if (cmd === 'dots' || cmd === 'ldots' || cmd === 'cdots') {
          buffer += '…';
          i = afterCmd;
          continue;
        }
        if (cmd === 'ae') { buffer += 'æ'; i = afterCmd; continue; }
        if (cmd === 'AE') { buffer += 'Æ'; i = afterCmd; continue; }
        if (cmd === 'oe') { buffer += 'œ'; i = afterCmd; continue; }
        if (cmd === 'OE') { buffer += 'Œ'; i = afterCmd; continue; }
        if (cmd === 'ss') { buffer += 'ß'; i = afterCmd; continue; }
        if (cmd === 'o') { buffer += 'ø'; i = afterCmd; continue; }
        if (cmd === 'O') { buffer += 'Ø'; i = afterCmd; continue; }
        if (cmd === 'aa') { buffer += 'å'; i = afterCmd; continue; }
        if (cmd === 'AA') { buffer += 'Å'; i = afterCmd; continue; }
        if (cmd === 'S') { buffer += '§'; i = afterCmd; continue; }
        if (cmd === 'P') { buffer += '¶'; i = afterCmd; continue; }
        if (cmd === 'dag') { buffer += '†'; i = afterCmd; continue; }
        if (cmd === 'ddag') { buffer += '‡'; i = afterCmd; continue; }
        if (cmd === 'pounds') { buffer += '£'; i = afterCmd; continue; }
        if (cmd === 'euro') { buffer += '€'; i = afterCmd; continue; }
        if (cmd === 'copyright') { buffer += '©'; i = afterCmd; continue; }

        // Soft fallback for unknown inline commands: preserve braced content softly
        const arg = readBracedArg(raw, afterCmd);
        if (arg) {
          flush();
          nodes.push(...parseInline(arg.value, customColors));
          i = arg.endIndex;
          continue;
        }
        i = afterCmd;
        continue;
      }
    }

    buffer += ch;
    i++;
  }

  flush();
  return nodes;
}

export function inlineToPlain(nodes: InlineNode[]): string {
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
        case 'footnote':
          return inlineToPlain(n.children);
        case 'code':
          return n.value;
        case 'math':
          return n.value;
        case 'cite':
          return `[${n.keys.join(', ')}]`;
        case 'ref':
          return n.isEq ? `(${n.key})` : n.key;
        case 'url':
          return n.label;
        case 'linebreak':
          return ' ';
        case 'rule':
          return ' — ';
        case 'vspace':
          return ' ';
        case 'hspace':
        case 'hfill':
          return ' ';
      }
    })
    .join('')
    .replace(/\s+/g, ' ')
    .trim();
}

function splitParagraphs(text: string, customColors: Record<string, string>): InlineNode[][] {
  return text
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => parseInline(p.replace(/\n/g, ' '), customColors));
}

function extractLabel(text: string): string | undefined {
  const m = text.match(/\\label\{([^}]+)\}/);
  return m ? m[1].trim() : undefined;
}

function extractCaption(text: string, customColors: Record<string, string>): InlineNode[] | undefined {
  const idx = text.indexOf('\\caption');
  if (idx === -1) return undefined;
  const opt = readOptionalArg(text, idx + 8);
  const arg = readBracedArg(text, opt ? opt.endIndex : idx + 8);
  return arg ? parseInline(arg.value, customColors) : undefined;
}

function parseTabular(envBody: string, customColors: Record<string, string>): { align: string[]; rows: InlineNode[][][] } {
  const startIdx = envBody.indexOf('\\begin{tabular}');
  if (startIdx === -1) return { align: [], rows: [] };
  const afterBegin = startIdx + '\\begin{tabular}'.length;
  const opt = readOptionalArg(envBody, afterBegin);
  const colArg = readBracedArg(envBody, opt ? opt.endIndex : afterBegin);
  if (!colArg) return { align: [], rows: [] };

  const endIdx = envBody.indexOf('\\end{tabular}', colArg.endIndex);
  const inner = endIdx !== -1 ? envBody.slice(colArg.endIndex, endIdx) : envBody.slice(colArg.endIndex);

  const align = colArg.value
    .replace(/[^lcrp]/g, '')
    .split('')
    .map((c) => (c === 'r' ? 'right' : c === 'c' ? 'center' : 'left'));

  const cleanedInner = inner
    .replace(/\\hline|\\toprule|\\midrule|\\bottomrule|\\cline\{[^}]+\}|\\cmidrule(?:\([^)]*\))?\{[^}]+\}/g, '')
    .trim();

  const rawRows = cleanedInner
    .split(/\\\\(?:\[[^\]]*\])?/)
    .map((r) => r.trim())
    .filter(Boolean);

  const rows = rawRows.map((row) =>
    row.split(/(?<!\\)&/).map((cell) => parseInline(cell.trim(), customColors))
  );

  return { align, rows };
}

function findMatchingEnvEnd(text: string, envName: string, searchStart: number): { start: number; end: number } | null {
  const escaped = envName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const openRe = new RegExp(`\\\\begin\\{${escaped}\\}`, 'g');
  const closeRe = new RegExp(`\\\\end\\{${escaped}\\}`, 'g');
  let depth = 1;
  let pos = searchStart;

  while (pos < text.length) {
    openRe.lastIndex = pos;
    closeRe.lastIndex = pos;
    const nextOpen = openRe.exec(text);
    const nextClose = closeRe.exec(text);
    if (!nextClose) return null;
    if (nextOpen && nextOpen.index < nextClose.index) {
      depth++;
      pos = openRe.lastIndex;
    } else {
      depth--;
      if (depth === 0) {
        return { start: nextClose.index, end: closeRe.lastIndex };
      }
      pos = closeRe.lastIndex;
    }
  }
  return null;
}

function parseGeometryOptions(preamble: string): {
  paperSize?: DocumentSettings['paperSize'];
  landscape?: boolean;
  margins: DocumentSettings['margins'];
} {
  const margins: DocumentSettings['margins'] = {};
  let paperSize: DocumentSettings['paperSize'] | undefined;
  let landscape = false;

  const matches = [...preamble.matchAll(/\\geometry\s*\{([^}]*)\}/g)];
  for (const m of matches) {
    const opts = m[1].split(',').map((o) => o.trim()).filter(Boolean);
    for (const opt of opts) {
      const low = opt.toLowerCase();
      if (low === 'a4paper') paperSize = 'a4';
      else if (low === 'letterpaper') paperSize = 'letter';
      else if (low === 'legalpaper') paperSize = 'legal';
      else if (low === 'a5paper') paperSize = 'a5';
      else if (low === 'b5paper') paperSize = 'b5';
      else if (low === 'landscape') landscape = true;
      else if (low === 'portrait') landscape = false;
      else if (opt.includes('=')) {
        const [rawK, rawV] = opt.split('=').map((s) => s.trim());
        const k = rawK.toLowerCase();
        const cssLen = latexLengthToCss(rawV, 'space');
        if (!cssLen) continue;
        if (k === 'margin') {
          margins.top = cssLen;
          margins.right = cssLen;
          margins.bottom = cssLen;
          margins.left = cssLen;
        } else if (k === 'hmargin') {
          margins.left = cssLen;
          margins.right = cssLen;
        } else if (k === 'vmargin') {
          margins.top = cssLen;
          margins.bottom = cssLen;
        } else if (k === 'top') margins.top = cssLen;
        else if (k === 'bottom') margins.bottom = cssLen;
        else if (k === 'left' || k === 'inner') margins.left = cssLen;
        else if (k === 'right' || k === 'outer') margins.right = cssLen;
      }
    }
  }

  return { paperSize, landscape, margins };
}

function parseTitleFormats(preamble: string, colors: Record<string, string>): Record<string, TitleFormatSpec> {
  const result: Record<string, TitleFormatSpec> = {};
  let pos = 0;
  while (true) {
    const idx = preamble.indexOf('\\titleformat', pos);
    if (idx === -1) break;
    let cursor = idx + '\\titleformat'.length;
    const cmdArg = readBracedArg(preamble, cursor);
    if (!cmdArg) {
      pos = cursor;
      continue;
    }
    cursor = cmdArg.endIndex;
    const shapeOpt = readOptionalArg(preamble, cursor);
    if (shapeOpt) cursor = shapeOpt.endIndex;
    const fmtArg = readBracedArg(preamble, cursor);
    const labelArg = fmtArg ? readBracedArg(preamble, fmtArg.endIndex) : null;
    const sepArg = labelArg ? readBracedArg(preamble, labelArg.endIndex) : null;
    const beforeArg = sepArg ? readBracedArg(preamble, sepArg.endIndex) : null;

    if (fmtArg) {
      const target = cmdArg.value.trim().replace(/^\\/, '');
      const fmt = fmtArg.value;
      const spec: TitleFormatSpec = {};
      if (/\\raggedright/.test(fmt)) spec.align = 'left';
      else if (/\\centering/.test(fmt)) spec.align = 'center';
      else if (/\\raggedleft/.test(fmt)) spec.align = 'right';

      for (const sz of FONT_SIZE_COMMANDS) {
        if (new RegExp(`\\\\${sz}\\b`).test(fmt)) {
          spec.size = sz;
        }
      }
      if (/\\bfseries/.test(fmt)) spec.bold = true;
      if (/\\mdseries/.test(fmt)) spec.bold = false;
      if (/\\itshape|\\em\b/.test(fmt)) spec.italic = true;
      if (/\\scshape/.test(fmt)) spec.smallCaps = true;
      if (/\\MakeUppercase/.test(fmt) || (beforeArg && /\\MakeUppercase/.test(beforeArg.value))) {
        spec.uppercase = true;
      }
      const colMatch = fmt.match(/\\color\{([^}]+)\}/);
      if (colMatch) spec.color = resolveLatexColor(colMatch[1], colors);
      if (sepArg) {
        const sepCss = latexLengthToCss(sepArg.value, 'space');
        if (sepCss) spec.labelSep = sepCss;
      }
      result[target] = spec;
      pos = beforeArg ? beforeArg.endIndex : sepArg ? sepArg.endIndex : labelArg ? labelArg.endIndex : fmtArg.endIndex;
      continue;
    }
    pos = cursor;
  }
  return result;
}

function parseNewTheorems(preamble: string): Record<string, string> {
  const map: Record<string, string> = {};
  const re = /\\newtheorem\*?\{([^}]+)\}(?:\[[^\]]*\])?\{([^}]+)\}/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(preamble)) !== null) {
    map[m[1].trim()] = m[2].trim();
  }
  return map;
}

function collectDiagnostics(source: string): DiagnosticItem[] {
  const items: DiagnosticItem[] = [];
  const cleaned = stripComments(source);
  const lines = cleaned.split('\n');

  const envStack: { name: string; line: number }[] = [];
  const envTokenRe = /\\(begin|end)\{([a-zA-Z*]+)\}/g;
  let insideVerbatim = false;

  for (let l = 0; l < lines.length; l++) {
    const lineText = lines[l];
    envTokenRe.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = envTokenRe.exec(lineText)) !== null) {
      const action = m[1];
      const name = m[2];
      if (insideVerbatim) {
        if (action === 'end' && (name === 'verbatim' || name === 'lstlisting' || name === 'minted')) {
          insideVerbatim = false;
          envStack.pop();
        }
        continue;
      }
      if (action === 'begin') {
        envStack.push({ name, line: l + 1 });
        if (name === 'verbatim' || name === 'lstlisting' || name === 'minted') {
          insideVerbatim = true;
        }
      } else {
        const last = envStack[envStack.length - 1];
        if (!last) {
          items.push({
            severity: 'error',
            line: l + 1,
            message: `Unexpected \\end{${name}} with no matching \\begin{${name}}.`,
          });
        } else if (last.name !== name) {
          items.push({
            severity: 'error',
            line: l + 1,
            message: `Environment mismatch: expected \\end{${last.name}} (opened line ${last.line}), found \\end{${name}}.`,
          });
          envStack.pop();
        } else {
          envStack.pop();
        }
      }
    }
  }

  for (const unclosed of envStack) {
    items.push({
      severity: 'error',
      line: unclosed.line,
      message: `Unclosed environment \\begin{${unclosed.name}}.`,
    });
  }

  // Brace balance check (skipping verbatim environments)
  let braceDepth = 0;
  let firstUnclosedBraceLine = 1;
  const verbatimStripped = cleaned.replace(/\\begin\{(verbatim|lstlisting|minted)\}[\s\S]*?\\end\{\1\}/g, (m) =>
    m.replace(/[^\n]/g, ' ')
  );
  const bLines = verbatimStripped.split('\n');
  for (let l = 0; l < bLines.length; l++) {
    const lineText = bLines[l];
    for (let i = 0; i < lineText.length; i++) {
      if (lineText[i] === '\\' && i + 1 < lineText.length) {
        i++;
        continue;
      }
      if (lineText[i] === '{') {
        if (braceDepth === 0) firstUnclosedBraceLine = l + 1;
        braceDepth++;
      } else if (lineText[i] === '}') {
        braceDepth--;
        if (braceDepth < 0) {
          items.push({
            severity: 'warning',
            line: l + 1,
            message: 'Extra closing brace "}" detected.',
          });
          braceDepth = 0;
        }
      }
    }
  }
  if (braceDepth > 0) {
    items.push({
      severity: 'warning',
      line: firstUnclosedBraceLine,
      message: `${braceDepth} unclosed opening brace${braceDepth === 1 ? '' : 's'} "{".`,
    });
  }

  if (!/\\begin\{document\}/.test(cleaned)) {
    items.push({
      severity: 'info',
      line: 1,
      message: 'Missing \\begin{document}; rendering full buffer directly.',
    });
  }

  return items;
}

export function resolveIncludes(source: string, fileMap: Record<string, string>, depth = 0, seen: Set<string> = new Set()): string {
  if (depth > 3) return stripComments(source);
  const cleaned = stripComments(source);
  return cleaned.replace(/\\(?:input|include)\{([^}]+)\}/g, (match, rawName: string) => {
    const trimmed = rawName.trim();
    const candidates = [trimmed, `${trimmed}.tex`];
    for (const key of candidates) {
      if (Object.prototype.hasOwnProperty.call(fileMap, key)) {
        if (seen.has(key)) return '';
        const nextSeen = new Set(seen);
        nextSeen.add(key);
        return resolveIncludes(fileMap[key], fileMap, depth + 1, nextSeen);
      }
    }
    return match;
  });
}

function parseAllPreambleValues(preamble: string, cmd: string): string[] {
  const values: string[] = [];
  let pos = 0;
  while (true) {
    const idx = preamble.indexOf(`\\${cmd}`, pos);
    if (idx === -1) break;
    const after = idx + cmd.length + 1;
    // Ensure command boundary
    if (after < preamble.length && /[a-zA-Z]/.test(preamble[after])) {
      pos = after;
      continue;
    }
    const opt = readOptionalArg(preamble, after);
    const arg = readBracedArg(preamble, opt ? opt.endIndex : after);
    if (arg) {
      values.push(decodeLatexEscapes(arg.value.replace(/\\\\/g, ' ').trim()));
      pos = arg.endIndex;
    } else {
      pos = after;
    }
  }
  return values;
}

export function parseLatexDocument(
  rawSource: string,
  fileMap: Record<string, string> = {}
): ParsedLatexDocument {
  const expanded = resolveIncludes(rawSource, fileMap);
  const diagnostics = collectDiagnostics(rawSource);
  const source = expanded;

  // Preamble extraction
  const docStartMatch = source.match(/\\begin\{document\}/);
  const docEndMatch = source.match(/\\end\{document\}/);
  const preamble = docStartMatch ? source.slice(0, docStartMatch.index) : '';
  const rawBody = docStartMatch
    ? source.slice(
        (docStartMatch.index ?? 0) + docStartMatch[0].length,
        docEndMatch && docEndMatch.index !== undefined ? docEndMatch.index : source.length
      )
    : source;

  const docClassMatch = preamble.match(/\\documentclass(?:\[([^\]]*)\])?\{([^}]+)\}/);
  const documentClass = docClassMatch ? docClassMatch[2].trim() : 'article';
  const classOptions = docClassMatch && docClassMatch[1]
    ? docClassMatch[1].split(',').map((o) => o.trim()).filter(Boolean)
    : [];
  const lowerOpts = classOptions.map((o) => o.toLowerCase());

  const packages: string[] = [];
  const pkgRe = /\\usepackage(?:\[[^\]]*\])?\{([^}]+)\}/g;
  let pm: RegExpExecArray | null;
  while ((pm = pkgRe.exec(preamble)) !== null) {
    pm[1]
      .split(',')
      .map((p) => p.trim())
      .filter(Boolean)
      .forEach((p) => packages.push(p));
  }

  const tikzLibraries: string[] = [];
  const tikzRe = /\\usetikzlibrary\{([^}]+)\}/g;
  let tm: RegExpExecArray | null;
  while ((tm = tikzRe.exec(preamble)) !== null) {
    tm[1]
      .split(',')
      .map((l) => l.trim())
      .filter(Boolean)
      .forEach((l) => tikzLibraries.push(l));
  }

  // Extract custom macros, math operators, and xcolor definitions
  const { macros, mathOperators, colors } = extractPreambleMacros(preamble);
  const extraMathMacros: Record<string, string> = {};
  for (const def of Object.values(macros) as MacroDef[]) {
    // Only pass simple single-line math-safe macros directly to KaTeX
    if (!def.body.includes('\\begin{center}') && !def.body.includes('\\rule') && !def.body.includes('\\section') && !def.body.includes('\\textbf') && def.defaultFirstArg === undefined) {
      extraMathMacros[`\\${def.name}`] = def.body;
    }
  }
  const katexMacros = buildKatexMacros(mathOperators, extraMathMacros);

  // Document settings from class options, geometry, titlesec, hypersetup, REVTeX
  const baseFontSizePt: 10 | 11 | 12 = lowerOpts.includes('12pt') ? 12 : lowerOpts.includes('10pt') ? 10 : 11;
  const isTwoColDefault =
    documentClass.toLowerCase() === 'ieeetran' ||
    (documentClass.toLowerCase().startsWith('revtex') && !lowerOpts.includes('onecolumn'));
  const columns: 1 | 2 = lowerOpts.includes('twocolumn')
    ? 2
    : lowerOpts.includes('onecolumn')
    ? 1
    : isTwoColDefault
    ? 2
    : 1;

  const geo = parseGeometryOptions(preamble);
  const paperSize: DocumentSettings['paperSize'] =
    geo.paperSize ??
    (lowerOpts.includes('letterpaper') ? 'letter' : lowerOpts.includes('a5paper') ? 'a5' : lowerOpts.includes('legalpaper') ? 'legal' : 'a4');
  const landscape = Boolean(geo.landscape || lowerOpts.includes('landscape'));
  const titleFormats = parseTitleFormats(preamble, colors);

  let linkColor = '#4C3194';
  const hyperMatch = preamble.match(/\\hypersetup\s*\{([^}]*)\}/);
  if (hyperMatch) {
    const lc = hyperMatch[1].match(/linkcolor\s*=\s*([a-zA-Z0-9!#]+)/);
    const uc = hyperMatch[1].match(/urlcolor\s*=\s*([a-zA-Z0-9!#]+)/);
    const chosen = lc?.[1] ?? uc?.[1];
    if (chosen) linkColor = resolveLatexColor(chosen, colors);
  }

  const affiliations = parseAllPreambleValues(preamble, 'affiliation');
  const emails = parseAllPreambleValues(preamble, 'email');
  const preprintList = parseAllPreambleValues(preamble, 'preprint');
  const keywordsList = parseAllPreambleValues(preamble, 'keywords');

  const settings: DocumentSettings = {
    classOptions,
    baseFontSizePt,
    columns,
    paperSize,
    landscape,
    margins: geo.margins,
    raggedBottom: /\\raggedbottom\b/.test(preamble),
    raggedRight: /\\raggedright\b/.test(preamble),
    notitlepage: lowerOpts.includes('notitlepage'),
    longbibliography: lowerOpts.includes('longbibliography'),
    nofootinbib: lowerOpts.includes('nofootinbib'),
    superscriptAddress: lowerOpts.includes('superscriptaddress'),
    titleFormats,
    affiliations,
    emails,
    preprint: preprintList[0] ?? '',
    keywords: keywordsList.join(', '),
    tikzLibraries,
    colors,
    katexMacros,
    customMacroNames: Object.keys(macros),
    linkColor,
  };

  // Expand user-defined preamble macros in body (e.g., \blogtitle{Title}{Subtitle})
  const bodyStartOffset = docStartMatch ? (docStartMatch.index ?? 0) + docStartMatch[0].length : 0;
  const body = expandUserMacros(rawBody, macros, (macroName, expected, got, idx) => {
    diagnostics.push({
      severity: 'error',
      line: getLineNumber(source, bodyStartOffset + idx),
      message: `Macro \\${macroName} expects ${expected} argument${expected === 1 ? '' : 's'}, found ${got} (check for unclosed "{").`,
    });
  });

  const readPreambleCommand = (cmd: string): string => {
    const idx = preamble.indexOf(`\\${cmd}`);
    if (idx === -1) return '';
    const opt = readOptionalArg(preamble, idx + cmd.length + 1);
    const arg = readBracedArg(preamble, opt ? opt.endIndex : idx + cmd.length + 1);
    return arg ? arg.value.trim() : '';
  };

  const title = decodeLatexEscapes(readPreambleCommand('title').replace(/\\\\/g, ' '));
  const authorRaw = readPreambleCommand('author');
  const authors = authorRaw
    ? authorRaw
        .split(/\\and\b|\\\\/)
        .map((a) => decodeLatexEscapes(a.replace(/\\thanks\{[^}]*\}/g, '').trim()))
        .filter(Boolean)
    : [];
  const date = formatDateToken(readPreambleCommand('date'));

  // Shared mutable parser state across recursive block parsing (for center, adjustwidth, minipage, multicols)
  const outline: OutlineItem[] = [];
  const citeMap: Record<string, number> = {};
  const refMap: Record<string, string> = {};
  let bibStyle = readPreambleCommand('bibliographystyle') || (documentClass.toLowerCase().startsWith('revtex') ? 'apsrev4-2' : 'plain');
  const preambleBibResources = parseAllPreambleValues(preamble, 'addbibresource')
    .flatMap((v) => v.split(','))
    .map((v) => v.trim())
    .filter(Boolean);
  const nociteKeys: string[] = [];
  let nociteAll = false;
  const nociteRe = /\\nocite\{([^}]+)\}/g;
  let nm: RegExpExecArray | null;
  while ((nm = nociteRe.exec(source)) !== null) {
    const raw = nm[1].trim();
    if (raw === '*') nociteAll = true;
    else {
      raw.split(',').map((k) => k.trim()).filter(Boolean).forEach((k) => nociteKeys.push(k));
    }
  }
  const pendingBibBlocks: {
    block: Extract<LatexBlock, { type: 'bibliography' }>;
    refs: string[];
    styleAtPoint: string;
    line: number;
  }[] = [];
  const customTheorems = parseNewTheorems(preamble);
  const theoremEnvNames: Record<string, string> = {
    theorem: 'Theorem',
    lemma: 'Lemma',
    definition: 'Definition',
    proposition: 'Proposition',
    corollary: 'Corollary',
    proof: 'Proof',
    remark: 'Remark',
    example: 'Example',
    ...customTheorems,
  };

  let secNum = 0;
  let subNum = 0;
  let subsubNum = 0;
  let inAppendix = false;
  let eqNum = 0;
  let figNum = 0;
  let tabNum = 0;
  let thmNum = 0;
  let globalBlockCounter = 0;

  const parseBlocksFromText = (text: string, baseLine: number): LatexBlock[] => {
    const blocks: LatexBlock[] = [];
    let i = 0;
    let paragraphBuf = '';
    let paragraphStartLine = baseLine;

    const flushParagraph = () => {
      const trimmed = paragraphBuf.trim();
      if (trimmed) {
        const paras = splitParagraphs(trimmed, colors);
        for (const p of paras) {
          if (p.length > 0) {
            blocks.push({ type: 'paragraph', line: paragraphStartLine, children: p });
          }
        }
      }
      paragraphBuf = '';
    };

    const currentLine = (offset: number) => baseLine + getLineNumber(text, offset) - 1;

    while (i < text.length) {
      const ch = text[i];

      // Blank line ends paragraph
      if (ch === '\n' && text.slice(i).match(/^\n[ \t]*\n/)) {
        flushParagraph();
        const wsMatch = text.slice(i).match(/^\n(?:[ \t]*\n)+/);
        i += wsMatch ? wsMatch[0].length : 1;
        paragraphStartLine = currentLine(i);
        continue;
      }

      // Display math $$...$$
      if (ch === '$' && text[i + 1] === '$') {
        const end = text.indexOf('$$', i + 2);
        if (end !== -1) {
          flushParagraph();
          const line = currentLine(i);
          const content = text.slice(i + 2, end).trim();
          const label = extractLabel(content);
          eqNum++;
          if (label) refMap[label] = String(eqNum);
          blocks.push({
            type: 'math',
            line,
            latex: content.replace(/\\label\{[^}]+\}/g, '').trim(),
            numbered: false,
            label,
          });
          i = end + 2;
          continue;
        }
      }

      // Display math \[...\]
      if (ch === '\\' && text[i + 1] === '[') {
        const end = text.indexOf('\\]', i + 2);
        if (end !== -1) {
          flushParagraph();
          const line = currentLine(i);
          const content = text.slice(i + 2, end).trim();
          const label = extractLabel(content);
          blocks.push({
            type: 'math',
            line,
            latex: content.replace(/\\label\{[^}]+\}/g, '').trim(),
            numbered: false,
            label,
          });
          i = end + 2;
          continue;
        }
      }

      // Block-level commands
      if (ch === '\\') {
        const cmdMatch = text.slice(i).match(/^\\([a-zA-Z]+\*?)/);
        if (cmdMatch) {
          const cmd = cmdMatch[1];
          const baseCmd = cmd.endsWith('*') ? cmd.slice(0, -1) : cmd;
          const afterCmd = i + cmdMatch[0].length;
          const line = currentLine(i);

          if (cmd === 'maketitle') {
            flushParagraph();
            blocks.push({ type: 'maketitle', line });
            i = afterCmd;
            continue;
          }
          if (cmd === 'tableofcontents') {
            flushParagraph();
            blocks.push({ type: 'tableofcontents', line });
            i = afterCmd;
            continue;
          }
          if (cmd === 'appendix') {
            inAppendix = true;
            secNum = 0;
            subNum = 0;
            subsubNum = 0;
            i = afterCmd;
            continue;
          }
          if (cmd === 'newpage' || cmd === 'clearpage' || cmd === 'cleardoublepage' || cmd === 'pagebreak') {
            flushParagraph();
            // Collapse consecutive \clearpage / \newpage calls into a single break
            if (blocks.length > 0 && blocks[blocks.length - 1].type !== 'newpage') {
              blocks.push({ type: 'newpage', line });
            }
            i = afterCmd;
            continue;
          }
          if (cmd === 'bibliographystyle') {
            const arg = readBracedArg(text, afterCmd);
            if (arg && arg.value.trim()) {
              bibStyle = arg.value.trim();
            }
            i = arg ? arg.endIndex : afterCmd;
            continue;
          }
          if (cmd === 'nocite') {
            const arg = readBracedArg(text, afterCmd);
            i = arg ? arg.endIndex : afterCmd;
            continue;
          }
          if (cmd === 'bibliography' || cmd === 'printbibliography') {
            flushParagraph();
            let refs = preambleBibResources;
            let endIdx = afterCmd;
            if (cmd === 'bibliography') {
              const arg = readBracedArg(text, afterCmd);
              if (arg) {
                refs = arg.value
                  .split(',')
                  .map((r) => r.trim())
                  .filter(Boolean);
                endIdx = arg.endIndex;
              }
            } else {
              const opt = readOptionalArg(text, afterCmd);
              if (opt) endIdx = opt.endIndex;
            }
            const placeholderBlock: Extract<LatexBlock, { type: 'bibliography' }> = {
              type: 'bibliography',
              line,
              items: [],
            };
            pendingBibBlocks.push({
              block: placeholderBlock,
              refs,
              styleAtPoint: bibStyle,
              line,
            });
            blocks.push(placeholderBlock);
            i = endIdx;
            continue;
          }
          if (cmd === 'hrule') {
            flushParagraph();
            blocks.push({ type: 'hrule', line });
            i = afterCmd;
            continue;
          }

          // Standalone \rule{width}{height} inside block context (only flush if paragraph is empty)
          if (cmd === 'rule' && !paragraphBuf.trim()) {
            const raiseOpt = readOptionalArg(text, afterCmd);
            const wArg = readBracedArg(text, raiseOpt ? raiseOpt.endIndex : afterCmd);
            const hArg = wArg ? readBracedArg(text, wArg.endIndex) : null;
            if (wArg && hArg) {
              flushParagraph();
              blocks.push({
                type: 'rule',
                line,
                width: latexLengthToCss(wArg.value, 'width') ?? '25%',
                height: latexLengthToCss(hArg.value, 'height') ?? '1px',
              });
              i = hArg.endIndex;
              continue;
            }
          }

          // Standalone \vspace / \vspace*
          if (baseCmd === 'vspace' && !paragraphBuf.trim()) {
            const arg = readBracedArg(text, afterCmd);
            if (arg) {
              const size = latexLengthToCss(arg.value, 'space');
              if (size) blocks.push({ type: 'vspace', line, size });
              i = arg.endIndex;
              continue;
            }
          }
          if ((cmd === 'smallskip' || cmd === 'medskip' || cmd === 'bigskip') && !paragraphBuf.trim()) {
            blocks.push({ type: 'vspace', line, size: cmd === 'smallskip' ? '4px' : cmd === 'medskip' ? '8px' : '16px' });
            i = afterCmd;
            continue;
          }

          // Section headings
          if (['section', 'section*', 'subsection', 'subsection*', 'subsubsection', 'subsubsection*', 'paragraph', 'paragraph*'].includes(cmd)) {
            const opt = readOptionalArg(text, afterCmd);
            const arg = readBracedArg(text, opt ? opt.endIndex : afterCmd);
            if (arg) {
              flushParagraph();
              const starred = cmd.endsWith('*');
              const titleNodes = parseInline(arg.value, colors);
              const plainTitle = inlineToPlain(titleNodes);
              const id = `sec-${globalBlockCounter++}-${line}`;
              let level: 1 | 2 | 3 | 4 = 1;
              let number = '';

              if (cmd.startsWith('section')) {
                level = 1;
                if (!starred) {
                  secNum++;
                  subNum = 0;
                  subsubNum = 0;
                  number = inAppendix ? toAlphaIndex(secNum) : `${secNum}`;
                }
              } else if (cmd.startsWith('subsection')) {
                level = 2;
                if (!starred) {
                  subNum++;
                  subsubNum = 0;
                  const major = inAppendix ? toAlphaIndex(secNum) : `${secNum}`;
                  number = `${major}.${subNum}`;
                }
              } else if (cmd.startsWith('subsubsection')) {
                level = 3;
                if (!starred) {
                  subsubNum++;
                  const major = inAppendix ? toAlphaIndex(secNum) : `${secNum}`;
                  number = `${major}.${subNum}.${subsubNum}`;
                }
              } else {
                level = 4;
              }

              blocks.push({ type: 'heading', level, number, title: titleNodes, plainTitle, line, id });
              if (level === 1 || level === 2 || level === 3) {
                outline.push({ id, level, number, title: plainTitle, line });
              }
              i = arg.endIndex;
              continue;
            }
          }

          // Environments \begin{...} ... \end{...}
          if (cmd === 'begin') {
            const envArg = readBracedArg(text, afterCmd);
            if (envArg) {
              const envName = envArg.value.trim();
              const match = findMatchingEnvEnd(text, envName, envArg.endIndex);
              if (match) {
                flushParagraph();
                const envContent = text.slice(envArg.endIndex, match.start);
                const innerLine = currentLine(envArg.endIndex);

                if (envName === 'center' || envName === 'flushleft' || envName === 'flushright' || envName === 'titlepage') {
                  const align = envName === 'flushleft' ? 'left' : envName === 'flushright' ? 'right' : 'center';
                  blocks.push({
                    type: 'aligned',
                    line,
                    align,
                    blocks: parseBlocksFromText(envContent, innerLine),
                  });
                } else if (envName === 'adjustwidth' || envName === 'adjustwidth*') {
                  const leftArg = readBracedArg(envContent, 0);
                  const rightArg = leftArg ? readBracedArg(envContent, leftArg.endIndex) : null;
                  const bodyStart = rightArg ? rightArg.endIndex : 0;
                  blocks.push({
                    type: 'adjustwidth',
                    line,
                    left: leftArg ? latexLengthToCss(leftArg.value, 'space') ?? '24px' : '24px',
                    right: rightArg ? latexLengthToCss(rightArg.value, 'space') ?? '24px' : '24px',
                    blocks: parseBlocksFromText(envContent.slice(bodyStart), innerLine),
                  });
                } else if (envName === 'minipage') {
                  const posOpt = readOptionalArg(envContent, 0);
                  const widthArg = readBracedArg(envContent, posOpt ? posOpt.endIndex : 0);
                  const bodyStart = widthArg ? widthArg.endIndex : 0;
                  blocks.push({
                    type: 'minipage',
                    line,
                    width: widthArg ? latexLengthToCss(widthArg.value, 'width') ?? '100%' : '100%',
                    blocks: parseBlocksFromText(envContent.slice(bodyStart), innerLine),
                  });
                } else if (envName === 'multicols' || envName === 'multicols*') {
                  const colsArg = readBracedArg(envContent, 0);
                  const cols = colsArg ? Math.max(1, Math.min(4, parseInt(colsArg.value.trim(), 10) || 2)) : 2;
                  const bodyStart = colsArg ? colsArg.endIndex : 0;
                  blocks.push({
                    type: 'multicols',
                    line,
                    cols,
                    blocks: parseBlocksFromText(envContent.slice(bodyStart), innerLine),
                  });
                } else if (envName === 'abstract') {
                  blocks.push({
                    type: 'abstract',
                    line,
                    paragraphs: splitParagraphs(envContent, colors),
                  });
                } else if (envName === 'acknowledgments' || envName === 'acknowledgements') {
                  const id = `sec-${globalBlockCounter++}-${line}`;
                  blocks.push({
                    type: 'heading',
                    level: 1,
                    number: '',
                    title: [{ type: 'text', value: 'Acknowledgments' }],
                    plainTitle: 'Acknowledgments',
                    line,
                    id,
                  });
                  blocks.push(...parseBlocksFromText(envContent, innerLine));
                } else if (envName === 'subequations') {
                  blocks.push(...parseBlocksFromText(envContent, innerLine));
                } else if (['equation', 'equation*', 'align', 'align*', 'alignat', 'alignat*', 'flalign', 'flalign*', 'gather', 'gather*', 'multline', 'multline*', 'eqnarray', 'eqnarray*'].includes(envName)) {
                  const numbered = !envName.endsWith('*');
                  const label = extractLabel(envContent);
                  let num: number | undefined;
                  if (numbered) {
                    eqNum++;
                    num = eqNum;
                    if (label) refMap[label] = String(num);
                  }
                  let cleanedLatex = envContent.replace(/\\label\{[^}]+\}/g, '').replace(/\\nonumber|\\notag/g, '').trim();
                  if (envName.startsWith('alignat')) {
                    const colSpec = readBracedArg(cleanedLatex, 0);
                    if (colSpec) cleanedLatex = cleanedLatex.slice(colSpec.endIndex).trim();
                  }
                  const finalLatex =
                    envName.startsWith('align') || envName.startsWith('flalign') || envName.startsWith('eqnarray')
                      ? `\\begin{aligned}\n${cleanedLatex}\n\\end{aligned}`
                      : cleanedLatex;
                  blocks.push({
                    type: 'math',
                    line,
                    latex: finalLatex,
                    numbered,
                    number: num,
                    label,
                  });
                } else if (envName === 'itemize' || envName === 'enumerate' || envName === 'description') {
                  const rawParts = envContent.split(/\\item(?=\s|\[)/).slice(1);
                  const items: InlineNode[][] = [];
                  const labels: InlineNode[][] = [];
                  for (const rawItem of rawParts) {
                    const trimmedItem = rawItem.trimStart();
                    const optLbl = readOptionalArg(trimmedItem, 0);
                    if (optLbl) {
                      labels.push(parseInline(optLbl.value, colors));
                      const bodyStr = trimmedItem.slice(optLbl.endIndex).replace(/\n/g, ' ').trim();
                      items.push(parseInline(bodyStr, colors));
                    } else {
                      labels.push([]);
                      items.push(parseInline(trimmedItem.replace(/\n/g, ' ').trim(), colors));
                    }
                  }
                  blocks.push({
                    type: 'list',
                    line,
                    ordered: envName === 'enumerate',
                    description: envName === 'description',
                    items,
                    labels: envName === 'description' || labels.some((l) => l.length > 0) ? labels : undefined,
                  });
                } else if (envName === 'table' || envName === 'table*' || envName === 'tabular') {
                  const wrapped = envName === 'tabular' ? `\\begin{tabular}${envContent}\\end{tabular}` : envContent;
                  const { align, rows } = parseTabular(wrapped, colors);
                  const caption = extractCaption(envContent, colors);
                  const label = extractLabel(envContent);
                  let num: number | undefined;
                  if (caption || envName.startsWith('table')) {
                    tabNum++;
                    num = tabNum;
                    if (label) refMap[label] = String(num);
                  }
                  blocks.push({ type: 'table', line, caption, label, number: num, align, rows });
                } else if (envName === 'figure' || envName === 'figure*') {
                  const caption = extractCaption(envContent, colors);
                  const label = extractLabel(envContent);
                  const tikzStart = envContent.indexOf('\\begin{tikzpicture}');
                  figNum++;
                  if (label) refMap[label] = String(figNum);
                  if (tikzStart !== -1) {
                    const tikzEnd = envContent.indexOf('\\end{tikzpicture}', tikzStart);
                    const tikzCode =
                      tikzEnd !== -1
                        ? envContent.slice(tikzStart + '\\begin{tikzpicture}'.length, tikzEnd)
                        : envContent.slice(tikzStart + '\\begin{tikzpicture}'.length);
                    const optEnd = readOptionalArg(tikzCode, 0);
                    blocks.push({
                      type: 'tikz',
                      line,
                      code: optEnd ? tikzCode.slice(optEnd.endIndex) : tikzCode,
                      caption,
                      label,
                      number: figNum,
                    });
                  } else {
                    const imgMatch = envContent.match(/\\includegraphics(?:\[([^\]]*)\])?\{([^}]+)\}/);
                    let widthFrac: number | undefined;
                    const imgOpts = imgMatch?.[1];
                    if (imgOpts) {
                      const rel = imgOpts.match(/width\s*=\s*([0-9]*\.?[0-9]+)\s*\\(?:text|line|column)width/i);
                      if (rel) {
                        const v = parseFloat(rel[1]);
                        if (Number.isFinite(v) && v > 0) widthFrac = Math.min(1, Math.max(0.1, v));
                      } else if (/width\s*=\s*\\(?:text|line|column)width/i.test(imgOpts)) {
                        widthFrac = 1;
                      } else {
                        const pct = imgOpts.match(/width\s*=\s*([0-9]*\.?[0-9]+)\s*%/i);
                        if (pct) {
                          const v = parseFloat(pct[1]) / 100;
                          if (Number.isFinite(v) && v > 0) widthFrac = Math.min(1, Math.max(0.1, v));
                        }
                      }
                    }
                    blocks.push({
                      type: 'figure',
                      line,
                      caption,
                      label,
                      number: figNum,
                      src: imgMatch ? imgMatch[2].trim() : undefined,
                      ...(widthFrac !== undefined ? { widthFrac } : {}),
                    });
                  }
                } else if (envName === 'tikzpicture') {
                  const opt = readOptionalArg(envContent, 0);
                  blocks.push({
                    type: 'tikz',
                    line,
                    code: opt ? envContent.slice(opt.endIndex) : envContent,
                  });
                } else if (Object.prototype.hasOwnProperty.call(theoremEnvNames, envName)) {
                  const opt = readOptionalArg(envContent, 0);
                  const bodyText = opt ? envContent.slice(opt.endIndex) : envContent;
                  const isProof = envName === 'proof';
                  let num: number | undefined;
                  if (!isProof) {
                    thmNum++;
                    num = thmNum;
                  }
                  const label = extractLabel(bodyText);
                  if (label && num) refMap[label] = String(num);
                  blocks.push({
                    type: 'theorem',
                    line,
                    kind: theoremEnvNames[envName],
                    title: opt ? decodeLatexEscapes(opt.value.trim()) : undefined,
                    number: num,
                    paragraphs: splitParagraphs(bodyText.replace(/\\label\{[^}]+\}/g, ''), colors),
                  });
                } else if (envName === 'quote' || envName === 'quotation') {
                  blocks.push({
                    type: 'quote',
                    line,
                    paragraphs: splitParagraphs(envContent, colors),
                  });
                } else if (envName === 'verbatim' || envName === 'lstlisting' || envName === 'minted') {
                  blocks.push({
                    type: 'verbatim',
                    line,
                    code: envContent.replace(/^\n/, '').replace(/\n$/, ''),
                  });
                } else if (envName === 'thebibliography') {
                  const firstArg = readBracedArg(envContent, 0);
                  const bibBody = firstArg ? envContent.slice(firstArg.endIndex) : envContent;
                  const parts = bibBody.split(/\\bibitem(?:\[[^\]]*\])?\{([^}]+)\}/);
                  const items: { key: string; index: number; content: InlineNode[] }[] = [];
                  for (let k = 1; k < parts.length; k += 2) {
                    const key = parts[k].trim();
                    const txt = (parts[k + 1] ?? '').replace(/\n/g, ' ').trim();
                    const index = items.length + 1;
                    citeMap[key] = index;
                    items.push({ key, index, content: parseInline(txt, colors) });
                  }
                  blocks.push({ type: 'bibliography', line, items });
                } else if (envName === 'document' || envName === 'frame' || envName === 'letter') {
                  blocks.push(...parseBlocksFromText(envContent, innerLine));
                }

                i = match.end;
                continue;
              }
            }
          }

          // Ignore standalone preamble-like commands inside body
          if (IGNORE_BRACED_COMMANDS.has(baseCmd)) {
            let cursor = afterCmd;
            const opt = readOptionalArg(text, cursor);
            if (opt) cursor = opt.endIndex;
            const arg = readBracedArg(text, cursor);
            if (cmd === 'label' && arg) {
              refMap[arg.value.trim()] = inAppendix ? toAlphaIndex(secNum || 1) : String(secNum || 1);
            }
            i = arg ? arg.endIndex : cursor;
            continue;
          }
          if (IGNORE_NO_ARG_COMMANDS.has(baseCmd)) {
            i = afterCmd;
            continue;
          }
        }
      }

      if (!paragraphBuf) {
        paragraphStartLine = currentLine(i);
      }
      paragraphBuf += ch;
      i++;
    }

    flushParagraph();
    return blocks;
  };

  const blocks = parseBlocksFromText(body, getLineNumber(source, bodyStartOffset));

  // Trim trailing standalone \clearpage / \newpage blocks so PDFs never end with blank pages
  while (blocks.length > 0 && blocks[blocks.length - 1].type === 'newpage') {
    blocks.pop();
  }

  // Collect citations in document reading order (for unsrt, ieeetr, revtex, etc.)
  const citedOrder: string[] = [];
  const citedSet = new Set<string>();
  const collectCitedInline = (nodes: InlineNode[]) => {
    for (const n of nodes) {
      if (n.type === 'cite') {
        for (const key of n.keys) {
          if (!citedSet.has(key)) {
            citedSet.add(key);
            citedOrder.push(key);
          }
        }
      } else if ('children' in n) {
        collectCitedInline(n.children);
      }
    }
  };
  const collectCitedBlocks = (list: LatexBlock[]) => {
    for (const block of list) {
      if (block.type === 'paragraph') collectCitedInline(block.children);
      if (block.type === 'abstract' || block.type === 'theorem' || block.type === 'quote') {
        block.paragraphs.forEach(collectCitedInline);
      }
      if (block.type === 'list') {
        block.items.forEach(collectCitedInline);
      }
      if (block.type === 'table') {
        if (block.caption) collectCitedInline(block.caption);
        block.rows.forEach((row) => row.forEach(collectCitedInline));
      }
      if ((block.type === 'figure' || block.type === 'tikz') && block.caption) {
        collectCitedInline(block.caption);
      }
      if (block.type === 'aligned' || block.type === 'adjustwidth' || block.type === 'minipage' || block.type === 'multicols') {
        collectCitedBlocks(block.blocks);
      }
    }
  };
  collectCitedBlocks(blocks);
  for (const nk of nociteKeys) {
    if (!citedSet.has(nk)) {
      citedSet.add(nk);
      citedOrder.push(nk);
    }
  }

  // Resolve \bibliography{...} and \printbibliography blocks against project .bib files
  for (const pending of pendingBibBlocks) {
    const resolved = resolveBibliographyEntries(
      pending.refs,
      fileMap,
      citedOrder,
      pending.styleAtPoint,
      nociteAll,
      settings.longbibliography
    );
    for (const missing of resolved.missingFiles) {
      diagnostics.push({
        severity: 'warning',
        line: pending.line,
        message: `Bibliography file "${missing}" was not found in project files.`,
      });
    }
    const items: { key: string; index: number; content: InlineNode[] }[] = [];
    for (const entry of resolved.entries) {
      const existingIdx = citeMap[entry.key];
      const index = existingIdx ?? Object.keys(citeMap).length + 1;
      citeMap[entry.key] = index;
      items.push({
        key: entry.key,
        index,
        content: parseInline(entry.latex, colors),
      });
    }
    pending.block.items = items;
  }

  // Recursively validate citations & cross-references
  const checkInlineRefs = (nodes: InlineNode[], line: number) => {
    for (const n of nodes) {
      if (n.type === 'cite') {
        for (const key of n.keys) {
          if (!Object.prototype.hasOwnProperty.call(citeMap, key)) {
            const hasBib = Object.values(fileMap).some((content) => content.includes(key));
            if (hasBib) {
              citeMap[key] = Object.keys(citeMap).length + 1;
            } else {
              diagnostics.push({
                severity: 'warning',
                line,
                message: `Citation "${key}" is not defined in bibliography.`,
              });
            }
          }
        }
      } else if (n.type === 'ref') {
        if (!Object.prototype.hasOwnProperty.call(refMap, n.key)) {
          diagnostics.push({
            severity: 'warning',
            line,
            message: `Reference "${n.key}" has no matching \\label.`,
          });
        }
      } else if ('children' in n) {
        checkInlineRefs(n.children, line);
      }
    }
  };

  const checkBlocks = (list: LatexBlock[]) => {
    for (const block of list) {
      if (block.type === 'paragraph') checkInlineRefs(block.children, block.line);
      if (block.type === 'abstract' || block.type === 'theorem' || block.type === 'quote') {
        block.paragraphs.forEach((p) => checkInlineRefs(p, block.line));
      }
      if (block.type === 'list') {
        block.items.forEach((item) => checkInlineRefs(item, block.line));
      }
      if (block.type === 'aligned' || block.type === 'adjustwidth' || block.type === 'minipage' || block.type === 'multicols') {
        checkBlocks(block.blocks);
      }
    }
  };
  checkBlocks(blocks);

  return {
    documentClass,
    title: title || 'Untitled Document',
    authors,
    date,
    packages,
    blocks,
    outline,
    diagnostics,
    citeMap,
    refMap,
    settings,
  };
}

export function isStandaloneLatexContent(source: string): boolean {
  if (!source) return false;
  const stripped = stripComments(source);
  return (
    /\\documentclass\s*(?:\[[^\]]*\])?\s*\{/.test(stripped) ||
    /\\begin\s*\{\s*document\s*\}/.test(stripped)
  );
}

function fileIncludesTarget(source: string, targetName: string): boolean {
  const stripped = stripComments(source);
  const targetNorm = targetName.trim().replace(/^\.\//, '').replace(/\\/g, '/').toLowerCase();
  const targetNoExt = targetNorm.replace(/\.(?:tex|ltx)$/i, '');
  const base = targetNorm.split('/').pop() ?? targetNorm;
  const baseNoExt = base.replace(/\.(?:tex|ltx)$/i, '');
  const re = /\\(?:input|include)\s*\{([^}]+)\}/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(stripped)) !== null) {
    const ref = m[1].trim().replace(/^\.\//, '').replace(/\\/g, '/').toLowerCase();
    const refNoExt = ref.replace(/\.(?:tex|ltx)$/i, '');
    if (
      ref === targetNorm ||
      refNoExt === targetNoExt ||
      ref === base ||
      refNoExt === baseNoExt
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Picks which .tex file the live preview should compile:
 * - Always compiles the starred main file when active.
 * - Compiles any other standalone .tex/.ltx file (containing \documentclass or \begin{document})
 *   directly when opened in the editor.
 * - Keeps compiling the previous standalone file when viewing non-LaTeX assets (.bib, images)
 *   or fragments that it \input{}/\include{}s; otherwise falls back to mainFile.
 */
export function resolveCompileTarget(
  files: PaperFile[],
  mainFileName: string,
  activeFile: PaperFile | undefined,
  lastTargetId?: string
): PaperFile | undefined {
  if (files.length === 0) return undefined;
  const mainFile = files.find((f) => f.name === mainFileName) ?? files[0];
  if (!activeFile) return mainFile;

  if (activeFile.name === mainFile.name) return mainFile;

  if (isLatexDocFileName(activeFile.name) && isStandaloneLatexContent(activeFile.content)) {
    return activeFile;
  }

  if (lastTargetId) {
    const lastTarget = files.find((f) => f.id === lastTargetId);
    if (
      lastTarget &&
      isLatexDocFileName(lastTarget.name) &&
      isStandaloneLatexContent(lastTarget.content) &&
      (!isLatexDocFileName(activeFile.name) || fileIncludesTarget(lastTarget.content, activeFile.name))
    ) {
      return lastTarget;
    }
  }

  return mainFile;
}
