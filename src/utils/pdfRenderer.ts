import { jsPDF } from 'jspdf';
import type {
  FontSizeToken,
  InlineNode,
  InlineStyle,
  LatexBlock,
  ParsedLatexDocument,
  TitleFormatSpec,
} from './latexParser';
import type { PaperFile } from '../types';
import { preprocessMathLatex } from './latexMacros';
import { parseTikzPicture } from './tikzRenderer';

function findAssetForSrc(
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

export interface PaperDimensions {
  id: 'a4' | 'letter' | 'legal' | 'a5' | 'b5';
  label: string;
  widthMm: number;
  heightMm: number;
  widthPx: number;
  heightPx: number;
}

const MM_TO_PX = 96 / 25.4;
const PX_TO_MM = 25.4 / 96;
const PT_TO_PX = 96 / 72.27;

export const FONT_SIZE_MULT: Record<FontSizeToken, number> = {
  tiny: 0.58,
  scriptsize: 0.7,
  footnotesize: 0.8,
  small: 0.9,
  normalsize: 1.0,
  large: 1.18,
  Large: 1.4,
  LARGE: 1.68,
  huge: 2.0,
  Huge: 2.35,
};

const BASE_PAPER_MM: Record<'a4' | 'letter' | 'legal' | 'a5' | 'b5', { label: string; w: number; h: number }> = {
  a4: { label: 'A4', w: 210, h: 297 },
  letter: { label: 'Letter', w: 215.9, h: 279.4 },
  legal: { label: 'Legal', w: 215.9, h: 355.6 },
  a5: { label: 'A5', w: 148, h: 210 },
  b5: { label: 'B5', w: 176, h: 250 },
};

export function resolvePaperDimensions(
  paperSize: 'a4' | 'letter' | 'legal' | 'a5' | 'b5',
  landscape = false
): PaperDimensions {
  const base = BASE_PAPER_MM[paperSize] ?? BASE_PAPER_MM.a4;
  const widthMm = landscape ? base.h : base.w;
  const heightMm = landscape ? base.w : base.h;
  return {
    id: paperSize,
    label: base.label,
    widthMm,
    heightMm,
    widthPx: Math.round(widthMm * MM_TO_PX),
    heightPx: Math.round(heightMm * MM_TO_PX),
  };
}

export function ptToCssPx(pt: number): number {
  return pt * PT_TO_PX;
}

export function cssLengthToMm(cssLen: string | undefined, fallbackMm: number): number {
  if (!cssLen) return fallbackMm;
  const m = cssLen.trim().match(/^(-?\d+(?:\.\d+)?)(px|mm|cm|in|pt)$/);
  if (!m) return fallbackMm;
  const val = parseFloat(m[1]);
  if (Number.isNaN(val)) return fallbackMm;
  switch (m[2]) {
    case 'px': return val * PX_TO_MM;
    case 'mm': return val;
    case 'cm': return val * 10;
    case 'in': return val * 25.4;
    case 'pt': return val * (25.4 / 72.27);
    default: return fallbackMm;
  }
}

export function hexToRgbTuple(hex: string | undefined): [number, number, number] {
  if (!hex) return [24, 29, 46];
  const cleaned = hex.replace(/^#/, '').trim();
  if (cleaned.length === 3) {
    const r = parseInt(cleaned[0] + cleaned[0], 16);
    const g = parseInt(cleaned[1] + cleaned[1], 16);
    const b = parseInt(cleaned[2] + cleaned[2], 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) return [r, g, b];
  }
  if (cleaned.length === 6) {
    const r = parseInt(cleaned.slice(0, 2), 16);
    const g = parseInt(cleaned.slice(2, 4), 16);
    const b = parseInt(cleaned.slice(4, 6), 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) return [r, g, b];
  }
  return [24, 29, 46];
}

/**
 * Checks whether all characters in a string render cleanly in jsPDF's built-in WinAnsi fonts.
 */
export function isWinAnsiSafe(text: string): boolean {
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code <= 0x7e || code === 0x0a || code === 0x09 || code === 0x00a0) continue;
    // Standard Latin-1 supplement printable characters
    if (code >= 0x00a1 && code <= 0x00ff) continue;
    // Common WinAnsi typography
    if (
      code === 0x2013 || // –
      code === 0x2014 || // —
      code === 0x2018 || // ‘
      code === 0x2019 || // ’
      code === 0x201c || // “
      code === 0x201d || // ”
      code === 0x2022 || // •
      code === 0x2026 || // …
      code === 0x2020 || // †
      code === 0x2021 || // ‡
      code === 0x20ac || // €
      code === 0x2122 || // ™
      code === 0x2009 || // thin space
      code === 0x2005
    ) {
      continue;
    }
    return false;
  }
  return true;
}

const MATH_SYMBOLS: [RegExp, string][] = [
  [/\\hbar\b/g, 'ℏ'],
  [/\\partial\b/g, '∂'],
  [/\\nabla\b/g, '∇'],
  [/\\infty\b/g, '∞'],
  [/\\sum\b/g, '∑'],
  [/\\prod\b/g, '∏'],
  [/\\int\b/g, '∫'],
  [/\\oint\b/g, '∮'],
  [/\\pm\b/g, '±'],
  [/\\mp\b/g, '∓'],
  [/\\times\b/g, '×'],
  [/\\cdot\b/g, '·'],
  [/\\div\b/g, '÷'],
  [/\\leq\b|\\le\b/g, '≤'],
  [/\\geq\b|\\ge\b/g, '≥'],
  [/\\neq\b|\\ne\b/g, '≠'],
  [/\\approx\b/g, '≈'],
  [/\\equiv\b/g, '≡'],
  [/\\propto\b/g, '∝'],
  [/\\sim\b/g, '∼'],
  [/\\in\b/g, '∈'],
  [/\\notin\b/g, '∉'],
  [/\\subset\b/g, '⊂'],
  [/\\subseteq\b/g, '⊆'],
  [/\\cup\b/g, '∪'],
  [/\\cap\b/g, '∩'],
  [/\\forall\b/g, '∀'],
  [/\\exists\b/g, '∃'],
  [/\\to\b|\\rightarrow\b/g, '→'],
  [/\\leftarrow\b/g, '←'],
  [/\\leftrightarrow\b/g, '↔'],
  [/\\Rightarrow\b/g, '⇒'],
  [/\\Leftarrow\b/g, '⇐'],
  [/\\Leftrightarrow\b/g, '⇔'],
  [/\\mapsto\b/g, '↦'],
  [/\\langle\b/g, '⟨'],
  [/\\rangle\b/g, '⟩'],
  [/\\middle\|/g, '|'],
  [/\\\|/g, '‖'],
  [/\\dots\b|\\ldots\b|\\cdots\b/g, '…'],
  [/\\top\b/g, 'ᵀ'],
  [/\\perp\b/g, '⊥'],
  [/\\dagger\b/g, '†'],
  [/\\circ\b/g, '∘'],
  [/\\otimes\b/g, '⊗'],
  [/\\oplus\b/g, '⊕'],
  [/\\mathbb\{R\}/g, 'ℝ'],
  [/\\mathbb\{C\}/g, 'ℂ'],
  [/\\mathbb\{N\}/g, 'ℕ'],
  [/\\mathbb\{Z\}/g, 'ℤ'],
  [/\\mathbb\{Q\}/g, 'ℚ'],
  [/\\mathbb\{E\}/g, '𝔼'],
  [/\\mathbb\{P\}/g, 'ℙ'],
  [/\\mathcal\{O\}/g, '𝒪'],
  [/\\mathcal\{H\}/g, 'ℋ'],
  [/\\mathcal\{L\}/g, 'ℒ'],
  [/\\mathcal\{S\}/g, '𝒮'],
  [/\\alpha\b/g, 'α'],
  [/\\beta\b/g, 'β'],
  [/\\gamma\b/g, 'γ'],
  [/\\delta\b/g, 'δ'],
  [/\\epsilon\b|\\varepsilon\b/g, 'ε'],
  [/\\zeta\b/g, 'ζ'],
  [/\\eta\b/g, 'η'],
  [/\\theta\b|\\vartheta\b/g, 'θ'],
  [/\\iota\b/g, 'ι'],
  [/\\kappa\b/g, 'κ'],
  [/\\lambda\b/g, 'λ'],
  [/\\mu\b/g, 'μ'],
  [/\\nu\b/g, 'ν'],
  [/\\xi\b/g, 'ξ'],
  [/\\pi\b/g, 'π'],
  [/\\rho\b|\\varrho\b/g, 'ρ'],
  [/\\sigma\b|\\varsigma\b/g, 'σ'],
  [/\\tau\b/g, 'τ'],
  [/\\upsilon\b/g, 'υ'],
  [/\\phi\b|\\varphi\b/g, 'φ'],
  [/\\chi\b/g, 'χ'],
  [/\\psi\b/g, 'ψ'],
  [/\\omega\b/g, 'ω'],
  [/\\Gamma\b/g, 'Γ'],
  [/\\Delta\b/g, 'Δ'],
  [/\\Theta\b/g, 'Θ'],
  [/\\Lambda\b/g, 'Λ'],
  [/\\Xi\b/g, 'Ξ'],
  [/\\Pi\b/g, 'Π'],
  [/\\Sigma\b/g, 'Σ'],
  [/\\Phi\b/g, 'Φ'],
  [/\\Psi\b/g, 'Ψ'],
  [/\\Omega\b/g, 'Ω'],
  [/\\ell\b/g, 'ℓ'],
  [/\\Re\b/g, 'ℜ'],
  [/\\Im\b/g, 'ℑ'],
  [/\\laplacian\b/g, '∇²'],
];

const SUP_MAP: Record<string, string> = {
  '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴',
  '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹',
  '+': '⁺', '-': '⁻', '=': '⁼', '(': '⁽', ')': '⁾', 'n': 'ⁿ', 'i': 'ⁱ',
};
const SUB_MAP: Record<string, string> = {
  '0': '₀', '1': '₁', '2': '₂', '3': '₃', '4': '₄',
  '5': '₅', '6': '₆', '7': '₇', '8': '₈', '9': '₉',
  '+': '₊', '-': '₋', '=': '₌', '(': '₍', ')': '₎',
};

function readBalancedSimple(text: string, idx: number): { value: string; end: number } | null {
  let i = idx;
  while (i < text.length && /\s/.test(text[i])) i++;
  if (text[i] !== '{') return null;
  let depth = 0;
  const start = i + 1;
  while (i < text.length) {
    if (text[i] === '\\' && i + 1 < text.length) {
      i += 2;
      continue;
    }
    if (text[i] === '{') depth++;
    else if (text[i] === '}') {
      depth--;
      if (depth === 0) return { value: text.slice(start, i), end: i + 1 };
    }
    i++;
  }
  return null;
}

/**
 * Converts LaTeX math (including `physics` and `bm` commands) into crisp Unicode
 * mathematical text for clean rendering in PDFs and plain text exports.
 */
export function latexMathToPrettyText(raw: string): string {
  let s = preprocessMathLatex(raw);

  // Convert \ket, \bra, \abs, \norm, \ev, \expval, \comm, \acomm
  const replaceOneArg = (input: string, cmd: string, fn: (a: string) => string): string => {
    const token = `\\${cmd}`;
    let out = '';
    let i = 0;
    while (i < input.length) {
      const idx = input.indexOf(token, i);
      if (idx === -1) {
        out += input.slice(i);
        break;
      }
      const nextCh = input[idx + token.length] ?? '';
      if (/[a-zA-Z]/.test(nextCh)) {
        out += input.slice(i, idx + token.length);
        i = idx + token.length;
        continue;
      }
      const arg = readBalancedSimple(input, idx + token.length);
      if (!arg) {
        out += input.slice(i, idx + token.length);
        i = idx + token.length;
        continue;
      }
      out += input.slice(i, idx) + fn(latexMathToPrettyText(arg.value));
      i = arg.end;
    }
    return out;
  };

  s = replaceOneArg(s, 'ket', (a) => `|${a}⟩`);
  s = replaceOneArg(s, 'bra', (a) => `⟨${a}|`);
  s = replaceOneArg(s, 'abs', (a) => `|${a}|`);
  s = replaceOneArg(s, 'norm', (a) => `‖${a}‖`);
  s = replaceOneArg(s, 'ev', (a) => `⟨${a}⟩`);
  s = replaceOneArg(s, 'expval', (a) => `⟨${a}⟩`);
  s = replaceOneArg(s, 'sqrt', (a) => `√(${a})`);
  s = replaceOneArg(s, 'bar', (a) => `${a}̄`);
  s = replaceOneArg(s, 'hat', (a) => `${a}̂`);
  s = replaceOneArg(s, 'vec', (a) => `${a}⃗`);
  s = replaceOneArg(s, 'bm', (a) => a);
  s = replaceOneArg(s, 'boldsymbol', (a) => a);
  s = replaceOneArg(s, 'mathbf', (a) => a);
  s = replaceOneArg(s, 'mathrm', (a) => a);
  s = replaceOneArg(s, 'text', (a) => a);
  s = replaceOneArg(s, 'operatorname', (a) => a);
  s = replaceOneArg(s, 'mathcal', (a) => a);

  // Convert \frac{a}{b} -> (a)/(b) cleanly
  let guard = 0;
  while (s.includes('\\frac') && guard++ < 20) {
    const idx = s.indexOf('\\frac');
    const a = readBalancedSimple(s, idx + 5);
    const b = a ? readBalancedSimple(s, a.end) : null;
    if (!a || !b) break;
    const num = latexMathToPrettyText(a.value).trim();
    const den = latexMathToPrettyText(b.value).trim();
    const numWrap = num.length > 3 && /[+\-\s]/.test(num) ? `(${num})` : num;
    const denWrap = den.length > 3 && /[+\-\s]/.test(den) ? `(${den})` : den;
    s = s.slice(0, idx) + `${numWrap}/${denWrap}` + s.slice(b.end);
  }

  // Strip sizing & alignment directives
  s = s
    .replace(/\\left\b|\\right\b|\\big\b|\\Big\b|\\bigg\b|\\Bigg\b/g, '')
    .replace(/\\begin\{aligned\}|\\end\{aligned\}/g, '')
    .replace(/\\,|\\;|\\:|\\!/g, '')
    .replace(/\\quad|\\qquad/g, '  ')
    .replace(/&=/g, ' = ')
    .replace(/\\\\/g, '\n');

  for (const [re, sym] of MATH_SYMBOLS) {
    s = s.replace(re, sym);
  }

  // Convert simple ^x and _x to Unicode superscripts/subscripts where available
  s = s.replace(/\^\{([0-9+\-=()ni]+)\}/g, (_, g: string) =>
    g.split('').map((c) => SUP_MAP[c] ?? c).join('')
  );
  s = s.replace(/\^([0-9ni])/g, (_, c: string) => SUP_MAP[c] ?? `^${c}`);
  s = s.replace(/_\{([0-9+\-=()]+)\}/g, (_, g: string) =>
    g.split('').map((c) => SUB_MAP[c] ?? c).join('')
  );
  s = s.replace(/_([0-9])/g, (_, c: string) => SUB_MAP[c] ?? `_${c}`);

  return s
    .replace(/[{}]/g, '')
    .replace(/\s+/g, (m) => (m.includes('\n') ? '\n' : ' '))
    .trim();
}

export interface StyledRun {
  kind: 'text' | 'math' | 'linebreak' | 'rule' | 'vspace' | 'hspace';
  text?: string;
  sizePt: number;
  bold: boolean;
  italic: boolean;
  family: 'times' | 'helvetica' | 'courier';
  color: [number, number, number];
  bgColor?: [number, number, number];
  underline: boolean;
  strikethrough: boolean;
  smallCaps: boolean;
  isSuper?: boolean;
  isSub?: boolean;
  spaceMm?: number;
  widthCss?: string;
  heightCss?: string;
  href?: string;
}

interface RunContext {
  sizePt: number;
  bold: boolean;
  italic: boolean;
  family: 'times' | 'helvetica' | 'courier';
  color: [number, number, number];
  bgColor?: [number, number, number];
  underline: boolean;
  strikethrough: boolean;
  smallCaps: boolean;
  uppercase: boolean;
  lowercase: boolean;
  isSuper: boolean;
  isSub: boolean;
}

function applyStylePatch(base: RunContext, style: InlineStyle, basePt: number): RunContext {
  const next: RunContext = { ...base };
  if (style.size) next.sizePt = basePt * FONT_SIZE_MULT[style.size];
  if (style.weight === 'bold') next.bold = true;
  if (style.weight === 'normal') next.bold = false;
  if (style.italic === true || style.slant === true) next.italic = true;
  if (style.italic === false && !style.slant) next.italic = false;
  if (style.family === 'serif') next.family = 'times';
  if (style.family === 'sans') next.family = 'helvetica';
  if (style.family === 'mono') next.family = 'courier';
  if (style.color) next.color = hexToRgbTuple(style.color);
  if (style.bgColor) next.bgColor = hexToRgbTuple(style.bgColor);
  if (style.underline !== undefined) next.underline = style.underline;
  if (style.strikethrough !== undefined) next.strikethrough = style.strikethrough;
  if (style.smallCaps !== undefined) next.smallCaps = style.smallCaps;
  if (style.uppercase !== undefined) next.uppercase = style.uppercase;
  if (style.lowercase !== undefined) next.lowercase = style.lowercase;
  return next;
}

/**
 * Flattens nested `InlineNode[]` into flat styled PDF runs preserving all formatting.
 */
export function flattenInlineRuns(
  nodes: InlineNode[],
  citeMap: Record<string, number>,
  refMap: Record<string, string>,
  linkColorHex: string,
  basePt: number,
  initial: Partial<RunContext> = {}
): StyledRun[] {
  const runs: StyledRun[] = [];
  const startCtx: RunContext = {
    sizePt: initial.sizePt ?? basePt,
    bold: initial.bold ?? false,
    italic: initial.italic ?? false,
    family: initial.family ?? 'times',
    color: initial.color ?? [24, 29, 46],
    bgColor: initial.bgColor,
    underline: initial.underline ?? false,
    strikethrough: initial.strikethrough ?? false,
    smallCaps: initial.smallCaps ?? false,
    uppercase: initial.uppercase ?? false,
    lowercase: initial.lowercase ?? false,
    isSuper: initial.isSuper ?? false,
    isSub: initial.isSub ?? false,
  };
  const linkColor = hexToRgbTuple(linkColorHex);

  const transformText = (val: string, ctx: RunContext): string => {
    let out = val.replace(/\u2009|\u2005/g, ' ');
    if (ctx.uppercase) out = out.toUpperCase();
    else if (ctx.lowercase) out = out.toLowerCase();
    else if (ctx.smallCaps) out = out.toUpperCase();
    return out;
  };

  const makeRun = (kind: StyledRun['kind'], ctx: RunContext, extra: Partial<StyledRun> = {}): StyledRun => ({
    kind,
    sizePt: ctx.smallCaps ? ctx.sizePt * 0.8 : ctx.sizePt,
    bold: ctx.bold,
    italic: ctx.italic,
    family: ctx.family,
    color: ctx.color,
    bgColor: ctx.bgColor,
    underline: ctx.underline,
    strikethrough: ctx.strikethrough,
    smallCaps: ctx.smallCaps,
    isSuper: ctx.isSuper,
    isSub: ctx.isSub,
    ...extra,
  });

  const walk = (list: InlineNode[], ctx: RunContext) => {
    for (const node of list) {
      switch (node.type) {
        case 'text':
          runs.push(makeRun('text', ctx, { text: transformText(node.value, ctx) }));
          break;
        case 'bold':
          walk(node.children, { ...ctx, bold: true });
          break;
        case 'italic':
          walk(node.children, { ...ctx, italic: true });
          break;
        case 'underline':
          walk(node.children, { ...ctx, underline: true });
          break;
        case 'styled':
          walk(node.children, applyStylePatch(ctx, node.style, basePt));
          break;
        case 'code':
          runs.push(
            makeRun('text', { ...ctx, family: 'courier', sizePt: ctx.sizePt * 0.88, bgColor: [242, 244, 248] }, { text: node.value })
          );
          break;
        case 'math':
          runs.push(makeRun('math', ctx, { text: latexMathToPrettyText(node.value) }));
          break;
        case 'cite':
          runs.push(makeRun('text', { ...ctx, color: linkColor }, { text: `[${node.keys.map((k) => citeMap[k] ?? '?').join(', ')}]` }));
          break;
        case 'ref': {
          const val = refMap[node.key] ?? '?';
          runs.push(makeRun('text', { ...ctx, color: linkColor }, { text: node.isEq ? `(${val})` : val }));
          break;
        }
        case 'footnote':
          runs.push(makeRun('text', { ...ctx, isSuper: true, sizePt: ctx.sizePt * 0.72 }, { text: '[*]' }));
          break;
        case 'url':
          runs.push(makeRun('text', { ...ctx, color: linkColor, underline: true }, { text: node.label, href: node.href }));
          break;
        case 'superscript':
          walk(node.children, { ...ctx, isSuper: true, sizePt: ctx.sizePt * 0.72 });
          break;
        case 'subscript':
          walk(node.children, { ...ctx, isSub: true, sizePt: ctx.sizePt * 0.72 });
          break;
        case 'linebreak':
          runs.push(makeRun('linebreak', ctx, { spaceMm: node.space ? cssLengthToMm(node.space, 0) : 0 }));
          break;
        case 'rule':
          runs.push(makeRun('rule', ctx, { widthCss: node.width, heightCss: node.height }));
          break;
        case 'vspace':
          runs.push(makeRun('vspace', ctx, { spaceMm: cssLengthToMm(node.size, 2) }));
          break;
        case 'hspace':
          runs.push(makeRun('hspace', ctx, { spaceMm: cssLengthToMm(node.size, 2) }));
          break;
        case 'hfill':
          runs.push(makeRun('hspace', ctx, { spaceMm: 6 }));
          break;
      }
    }
  };

  walk(nodes, startCtx);
  return runs;
}

/**
 * Renders a Unicode math string to a high-DPI PNG data URL using Canvas 2D
 * so Greek/math symbols (ℏ, ∂, ψ, ⟨, ⟩, ∇, etc.) never suffer WinAnsi mojibake in jsPDF.
 */
function renderUnicodeMathImage(
  text: string,
  sizePt: number,
  color: [number, number, number],
  italic = true,
  bold = false
): { dataUrl: string; widthMm: number; heightMm: number } | null {
  if (typeof document === 'undefined') return null;
  const lines = text.split('\n');
  const dpr = 4;
  const pxSize = ptToCssPx(sizePt);
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const fontStyle = `${italic ? 'italic ' : ''}${bold ? 'bold ' : ''}${pxSize}px "Source Serif 4", "KaTeX_Main", "Times New Roman", Georgia, serif`;
  ctx.font = fontStyle;

  let maxW = 10;
  for (const ln of lines) {
    maxW = Math.max(maxW, ctx.measureText(ln).width);
  }
  const lineH = pxSize * 1.38;
  const padX = 4;
  const padY = 4;
  const logicalW = maxW + padX * 2;
  const logicalH = lines.length * lineH + padY * 2;

  canvas.width = Math.ceil(logicalW * dpr);
  canvas.height = Math.ceil(logicalH * dpr);
  ctx.scale(dpr, dpr);
  ctx.font = fontStyle;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.fillStyle = `rgb(${color[0]}, ${color[1]}, ${color[2]})`;

  lines.forEach((ln, idx) => {
    ctx.fillText(ln, logicalW / 2, padY + idx * lineH + lineH / 2);
  });

  return {
    dataUrl: canvas.toDataURL('image/png'),
    widthMm: logicalW * PX_TO_MM,
    heightMm: logicalH * PX_TO_MM,
  };
}

function getFontStyle(bold: boolean, italic: boolean): 'normal' | 'bold' | 'italic' | 'bolditalic' {
  if (bold && italic) return 'bolditalic';
  if (bold) return 'bold';
  if (italic) return 'italic';
  return 'normal';
}

function drawVectorTikz(
  doc: jsPDF,
  code: string,
  customColors: Record<string, string>,
  centerX: number,
  topY: number,
  maxWidthMm: number
): number {
  const diagram = parseTikzPicture(code, customColors);
  if (diagram.nodes.length === 0 && diagram.paths.length === 0) {
    doc.setDrawColor(195, 200, 218);
    doc.setFillColor(246, 247, 252);
    doc.rect(centerX - 50, topY, 100, 14, 'FD');
    doc.setFont('times', 'italic');
    doc.setFontSize(9);
    doc.setTextColor(85, 92, 114);
    doc.text('[TikZ Diagram — compile in Overleaf / TeX Live for full script]', centerX, topY + 8, { align: 'center' });
    return 18;
  }

  const vbParts = diagram.viewBox.split(/\s+/).map(parseFloat);
  const vbX = vbParts[0] ?? 0;
  const vbY = vbParts[1] ?? 0;
  const vbW = Math.max(10, vbParts[2] ?? diagram.width);
  const vbH = Math.max(10, vbParts[3] ?? diagram.height);

  const naturalW = vbW * PX_TO_MM * 0.92;
  const scale = naturalW > maxWidthMm ? maxWidthMm / naturalW : 1;
  const pxToMm = PX_TO_MM * 0.92 * scale;
  const drawW = vbW * pxToMm;
  const drawH = vbH * pxToMm;
  const originX = centerX - drawW / 2;

  const mapX = (x: number) => originX + (x - vbX) * pxToMm;
  const mapY = (y: number) => topY + (y - vbY) * pxToMm;

  // Draw paths & arrows first (vector!)
  for (const p of diagram.paths) {
    const pts = [...p.d.matchAll(/([ML])\s*([+-]?\d+(?:\.\d+)?)\s+([+-]?\d+(?:\.\d+)?)/g)].map((m) => ({
      x: mapX(parseFloat(m[2])),
      y: mapY(parseFloat(m[3])),
    }));
    if (pts.length < 2) continue;
    const strokeRgb = hexToRgbTuple(p.stroke === 'none' ? undefined : p.stroke);
    doc.setDrawColor(strokeRgb[0], strokeRgb[1], strokeRgb[2]);
    doc.setLineWidth(Math.max(0.22, p.strokeWidth * 0.24 * scale));
    if (p.dashed) doc.setLineDashPattern([1.6, 1.1], 0);
    else if (p.dotted) doc.setLineDashPattern([0.5, 0.9], 0);
    else doc.setLineDashPattern([], 0);

    for (let i = 1; i < pts.length; i++) {
      doc.line(pts[i - 1].x, pts[i - 1].y, pts[i].x, pts[i].y);
    }
    doc.setLineDashPattern([], 0);

    const drawArrowhead = (from: { x: number; y: number }, to: { x: number; y: number }) => {
      const dx = to.x - from.x;
      const dy = to.y - from.y;
      const len = Math.hypot(dx, dy);
      if (len < 0.01) return;
      const ux = dx / len;
      const uy = dy / len;
      const ah = 2.0 * Math.max(0.7, scale);
      const aw = 1.0 * Math.max(0.7, scale);
      const bx = to.x - ux * ah;
      const by = to.y - uy * ah;
      doc.setFillColor(strokeRgb[0], strokeRgb[1], strokeRgb[2]);
      doc.triangle(
        to.x,
        to.y,
        bx - uy * aw,
        by + ux * aw,
        bx + uy * aw,
        by - ux * aw,
        'F'
      );
    };

    if (p.arrowEnd) drawArrowhead(pts[pts.length - 2], pts[pts.length - 1]);
    if (p.arrowStart) drawArrowhead(pts[1], pts[0]);

    if (p.edgeLabel) {
      doc.setFont('times', 'normal');
      doc.setFontSize(Math.max(7, 8.5 * scale));
      doc.setTextColor(31, 41, 55);
      doc.text(p.edgeLabel.text, mapX(p.edgeLabel.x), mapY(p.edgeLabel.y), { align: 'center' });
    }
  }

  // Draw nodes (vector shapes + centered labels)
  for (const n of diagram.nodes) {
    const cx = mapX(n.x);
    const cy = mapY(n.y);
    const nw = n.width * pxToMm;
    const nh = n.height * pxToMm;
    const hasFill = n.fill && n.fill !== 'none';
    const hasStroke = n.stroke && n.stroke !== 'none';
    const style = hasFill && hasStroke ? 'FD' : hasFill ? 'F' : hasStroke ? 'S' : '';

    if (hasFill) {
      const f = hexToRgbTuple(n.fill);
      doc.setFillColor(f[0], f[1], f[2]);
    }
    if (hasStroke) {
      const s = hexToRgbTuple(n.stroke);
      doc.setDrawColor(s[0], s[1], s[2]);
      doc.setLineWidth(Math.max(0.22, n.strokeWidth * 0.24 * scale));
    }
    if (n.dashed) doc.setLineDashPattern([1.4, 0.9], 0);
    else if (n.dotted) doc.setLineDashPattern([0.5, 0.8], 0);
    else doc.setLineDashPattern([], 0);

    if (style) {
      if (n.shape === 'rect') {
        if (n.rounded) {
          doc.roundedRect(cx - nw / 2, cy - nh / 2, nw, nh, 1.5 * scale, 1.5 * scale, style);
        } else {
          doc.rect(cx - nw / 2, cy - nh / 2, nw, nh, style);
        }
      } else if (n.shape === 'circle') {
        doc.circle(cx, cy, nw / 2, style);
      } else if (n.shape === 'ellipse') {
        doc.ellipse(cx, cy, nw / 2, nh / 2, style);
      } else if (n.shape === 'diamond') {
        doc.lines(
          [
            [nw / 2, nh / 2],
            [-nw / 2, nh / 2],
            [-nw / 2, -nh / 2],
            [nw / 2, -nh / 2],
          ],
          cx,
          cy - nh / 2,
          [1, 1],
          style,
          true
        );
      }
    }
    doc.setLineDashPattern([], 0);

    if (n.label) {
      const tc = hexToRgbTuple(n.textColor);
      doc.setFont('times', 'normal');
      doc.setFontSize(Math.max(7.2, 9.2 * scale));
      doc.setTextColor(tc[0], tc[1], tc[2]);
      doc.text(n.label, cx, cy, { align: 'center', baseline: 'middle' });
    }
  }

  return drawH + 2;
}

/**
 * Generates and downloads a richly formatted, selectable vector PDF matching the live preview's
 * exact paper size, margins, fonts, sizes, bold/italic/smallCaps, colors, rules, spacing,
 * titlesec alignments, tables, lists, citations, Unicode math, and vector TikZ diagrams.
 */
export function renderRichPdf(
  parsed: ParsedLatexDocument,
  filename: string,
  assets?: Record<string, PaperFile>
): void {
  const { settings } = parsed;
  const dims = resolvePaperDimensions(settings.paperSize, settings.landscape);
  const doc = new jsPDF({
    orientation: settings.landscape ? 'landscape' : 'portrait',
    unit: 'mm',
    format: dims.id === 'a4' || dims.id === 'letter' || dims.id === 'legal' || dims.id === 'a5' ? dims.id : [dims.widthMm, dims.heightMm],
  });

  const marginTop = cssLengthToMm(settings.margins.top, 20);
  const marginBottom = cssLengthToMm(settings.margins.bottom, 20);
  const marginLeft = cssLengthToMm(settings.margins.left, 20);
  const marginRight = cssLengthToMm(settings.margins.right, 20);
  const basePt = settings.baseFontSizePt || 11;
  const linkColor = settings.linkColor || '#4C3194';

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const contentWidth = pageWidth - marginLeft - marginRight;
  let y = marginTop;

  const ensureSpace = (neededMm: number) => {
    if (y + neededMm > pageHeight - marginBottom) {
      doc.addPage();
      y = marginTop;
    }
  };

  interface TokenPiece {
    kind: 'text' | 'math-img' | 'hspace';
    text?: string;
    run: StyledRun;
    widthMm: number;
    heightMm?: number;
    imgUrl?: string;
  }

  const measureRunText = (run: StyledRun, text: string): number => {
    doc.setFont(run.family, getFontStyle(run.bold, run.italic));
    doc.setFontSize(run.sizePt);
    return doc.getTextWidth(text);
  };

  const renderInlineRuns = (
    runs: StyledRun[],
    align: 'left' | 'center' | 'right' | 'justify',
    xLeft: number,
    availWidth: number
  ) => {
    // Split runs into visual lines separated by linebreak/rule/vspace
    const lines: (TokenPiece[] | { rule: StyledRun } | { vspaceMm: number })[] = [];
    let currentLine: TokenPiece[] = [];

    const flushLine = () => {
      // Trim trailing whitespace on line
      while (currentLine.length > 0 && currentLine[currentLine.length - 1].kind === 'text' && !(currentLine[currentLine.length - 1].text ?? '').trim()) {
        currentLine.pop();
      }
      // Trim leading whitespace on line
      while (currentLine.length > 0 && currentLine[0].kind === 'text' && !(currentLine[0].text ?? '').trim()) {
        currentLine.shift();
      }
      lines.push(currentLine);
      currentLine = [];
    };

    const pushTokenized = (run: StyledRun, text: string) => {
      const normalized = text.replace(/\s+/g, ' ');
      const words = normalized.split(/( +)/).filter(Boolean);
      for (const word of words) {
        if (currentLine.length === 0 && /^ +$/.test(word)) continue;
        const wMm = measureRunText(run, word);
        const curWidth = currentLine.reduce((acc, p) => acc + p.widthMm, 0);
        if (currentLine.length > 0 && curWidth + wMm > availWidth && !/^ +$/.test(word)) {
          flushLine();
        }
        currentLine.push({ kind: 'text', text: word, run, widthMm: wMm });
      }
    };

    for (const run of runs) {
      if (run.kind === 'linebreak') {
        flushLine();
        if (run.spaceMm && run.spaceMm > 0) {
          lines.push({ vspaceMm: run.spaceMm });
        }
        continue;
      }
      if (run.kind === 'rule') {
        if (currentLine.length > 0) flushLine();
        lines.push({ rule: run });
        continue;
      }
      if (run.kind === 'vspace') {
        if (currentLine.length > 0) flushLine();
        lines.push({ vspaceMm: run.spaceMm ?? 3 });
        continue;
      }
      if (run.kind === 'hspace') {
        currentLine.push({ kind: 'hspace', run, widthMm: run.spaceMm ?? 3 });
        continue;
      }
      if (run.kind === 'math') {
        const txt = run.text ?? '';
        if (!txt) continue;
        if (!isWinAnsiSafe(txt)) {
          const img = renderUnicodeMathImage(txt, run.sizePt, run.color, true, run.bold);
          if (img) {
            const curWidth = currentLine.reduce((acc, p) => acc + p.widthMm, 0);
            if (currentLine.length > 0 && curWidth + img.widthMm > availWidth) {
              flushLine();
            }
            currentLine.push({
              kind: 'math-img',
              run,
              widthMm: img.widthMm,
              heightMm: img.heightMm,
              imgUrl: img.dataUrl,
            });
            continue;
          }
        }
        pushTokenized({ ...run, italic: true }, txt);
        continue;
      }
      if (run.text) {
        if (!isWinAnsiSafe(run.text)) {
          const img = renderUnicodeMathImage(run.text, run.sizePt, run.color, run.italic, run.bold);
          if (img) {
            currentLine.push({
              kind: 'math-img',
              run,
              widthMm: img.widthMm,
              heightMm: img.heightMm,
              imgUrl: img.dataUrl,
            });
            continue;
          }
        }
        pushTokenized(run, run.text);
      }
    }

    if (currentLine.length > 0) flushLine();

    for (let li = 0; li < lines.length; li++) {
      const entry = lines[li];
      if (!Array.isArray(entry)) {
        if ('vspaceMm' in entry) {
          y += entry.vspaceMm;
          continue;
        }
        if ('rule' in entry) {
          const r = entry.rule;
          let ruleW = availWidth * 0.25;
          if (r.widthCss?.endsWith('%')) {
            ruleW = contentWidth * (parseFloat(r.widthCss) / 100);
          } else if (r.widthCss) {
            ruleW = Math.min(availWidth, cssLengthToMm(r.widthCss, availWidth * 0.25));
          }
          const ruleH = Math.max(0.2, cssLengthToMm(r.heightCss, 0.22));
          ensureSpace(ruleH + 3);
          const rx =
            align === 'center'
              ? xLeft + (availWidth - ruleW) / 2
              : align === 'right'
              ? xLeft + availWidth - ruleW
              : xLeft;
          doc.setFillColor(26, 31, 51);
          doc.rect(rx, y - ruleH * 0.5 + 1.2, ruleW, ruleH, 'F');
          y += Math.max(3, ruleH + 2.5);
          continue;
        }
      }

      if (entry.length === 0) {
        y += basePt * 0.35;
        continue;
      }

      const maxPt = Math.max(...entry.map((p) => p.run.sizePt), basePt * 0.8);
      const lineHeightMm = maxPt * (maxPt >= 20 ? 0.42 : 0.5);
      ensureSpace(lineHeightMm + 1);
      const lineW = entry.reduce((acc, p) => acc + p.widthMm, 0);

      let cursorX =
        align === 'center'
          ? xLeft + (availWidth - lineW) / 2
          : align === 'right'
          ? xLeft + availWidth - lineW
          : xLeft;
      const baselineY = y + maxPt * 0.33;

      for (const piece of entry) {
        const r = piece.run;
        if (piece.kind === 'hspace') {
          cursorX += piece.widthMm;
          continue;
        }
        if (piece.kind === 'math-img' && piece.imgUrl && piece.heightMm) {
          doc.addImage(piece.imgUrl, 'PNG', cursorX, baselineY - piece.heightMm * 0.68, piece.widthMm, piece.heightMm);
          cursorX += piece.widthMm;
          continue;
        }
        const txt = piece.text ?? '';
        const yOffset = r.isSuper ? -r.sizePt * 0.14 : r.isSub ? r.sizePt * 0.12 : 0;

        if (r.bgColor) {
          doc.setFillColor(r.bgColor[0], r.bgColor[1], r.bgColor[2]);
          doc.rect(cursorX - 0.3, baselineY + yOffset - r.sizePt * 0.32, piece.widthMm + 0.6, r.sizePt * 0.44, 'F');
        }

        doc.setFont(r.family, getFontStyle(r.bold, r.italic));
        doc.setFontSize(r.sizePt);
        doc.setTextColor(r.color[0], r.color[1], r.color[2]);
        doc.text(txt, cursorX, baselineY + yOffset);

        if (r.underline) {
          doc.setDrawColor(r.color[0], r.color[1], r.color[2]);
          doc.setLineWidth(0.18);
          doc.line(cursorX, baselineY + yOffset + 0.6, cursorX + piece.widthMm, baselineY + yOffset + 0.6);
        }
        if (r.strikethrough) {
          doc.setDrawColor(r.color[0], r.color[1], r.color[2]);
          doc.setLineWidth(0.18);
          doc.line(cursorX, baselineY + yOffset - r.sizePt * 0.11, cursorX + piece.widthMm, baselineY + yOffset - r.sizePt * 0.11);
        }
        cursorX += piece.widthMm;
      }
      y += lineHeightMm;
    }
  };

  const renderHeading = (
    block: Extract<LatexBlock, { type: 'heading' }>,
    xLeft: number,
    availWidth: number,
    parentAlign?: 'left' | 'center' | 'right'
  ) => {
    const key = block.level === 1 ? 'section' : block.level === 2 ? 'subsection' : block.level === 3 ? 'subsubsection' : 'paragraph';
    const spec: TitleFormatSpec | undefined = settings.titleFormats[key];
    const defaultMult = block.level === 1 ? 1.28 : block.level === 2 ? 1.08 : 0.98;
    const sizePt = spec?.size ? basePt * FONT_SIZE_MULT[spec.size] : basePt * defaultMult;
    const align = spec?.align ?? parentAlign ?? 'left';
    const color = spec?.color ? hexToRgbTuple(spec.color) : [17, 21, 36] as [number, number, number];
    const sepMm = spec?.labelSep ? cssLengthToMm(spec.labelSep, 4) : 3.5;

    ensureSpace(sizePt * 0.8 + 6);
    y += block.level === 1 ? 5.5 : 3.5;

    const runs = flattenInlineRuns(block.title, parsed.citeMap, parsed.refMap, linkColor, basePt, {
      sizePt,
      bold: spec?.bold ?? true,
      italic: spec?.italic ?? false,
      smallCaps: spec?.smallCaps ?? false,
      uppercase: spec?.uppercase ?? false,
      color,
    });
    if (block.number) {
      runs.unshift(
        {
          kind: 'text',
          text: block.number,
          sizePt,
          bold: spec?.bold ?? true,
          italic: spec?.italic ?? false,
          family: 'times',
          color,
          underline: false,
          strikethrough: false,
          smallCaps: false,
        },
        {
          kind: 'hspace',
          sizePt,
          bold: false,
          italic: false,
          family: 'times',
          color,
          underline: false,
          strikethrough: false,
          smallCaps: false,
          spaceMm: sepMm,
        }
      );
    }

    renderInlineRuns(runs, align, xLeft, availWidth);
    y += 1.8;
  };

  const renderBlockList = (
    blocks: LatexBlock[],
    xLeft: number,
    availWidth: number,
    parentAlign?: 'left' | 'center' | 'right'
  ) => {
    const defaultAlign = parentAlign ?? (settings.raggedRight ? 'left' : 'left');
    for (const block of blocks) {
      switch (block.type) {
        case 'maketitle': {
          ensureSpace(28);
          if (settings.preprint) {
            doc.setFont('courier', 'normal');
            doc.setFontSize(8.5);
            doc.setTextColor(95, 103, 130);
            doc.text(settings.preprint, xLeft + availWidth, y, { align: 'right' });
            y += 5;
          }
          renderInlineRuns(
            flattenInlineRuns([{ type: 'text', value: parsed.title }], parsed.citeMap, parsed.refMap, linkColor, basePt, {
              sizePt: basePt * 1.82,
              bold: true,
              color: [17, 21, 36],
            }),
            'center',
            xLeft,
            availWidth
          );
          y += 2;
          if (parsed.authors.length > 0) {
            renderInlineRuns(
              flattenInlineRuns([{ type: 'text', value: parsed.authors.join('   ·   ') }], parsed.citeMap, parsed.refMap, linkColor, basePt, {
                sizePt: basePt * 1.03,
                color: [34, 40, 60],
              }),
              'center',
              xLeft,
              availWidth
            );
          }
          for (const aff of settings.affiliations) {
            renderInlineRuns(
              flattenInlineRuns([{ type: 'text', value: aff }], parsed.citeMap, parsed.refMap, linkColor, basePt, {
                sizePt: basePt * 0.86,
                italic: true,
                color: [78, 86, 112],
              }),
              'center',
              xLeft,
              availWidth
            );
          }
          if (settings.emails.length > 0) {
            renderInlineRuns(
              flattenInlineRuns([{ type: 'text', value: settings.emails.join(' · ') }], parsed.citeMap, parsed.refMap, linkColor, basePt, {
                sizePt: basePt * 0.82,
                color: hexToRgbTuple(linkColor),
              }),
              'center',
              xLeft,
              availWidth
            );
          }
          if (parsed.date) {
            renderInlineRuns(
              flattenInlineRuns([{ type: 'text', value: parsed.date }], parsed.citeMap, parsed.refMap, linkColor, basePt, {
                sizePt: basePt * 0.9,
                color: [92, 100, 126],
              }),
              'center',
              xLeft,
              availWidth
            );
          }
          y += 3;
          doc.setDrawColor(227, 230, 240);
          doc.setLineWidth(0.3);
          doc.line(xLeft, y, xLeft + availWidth, y);
          y += 6;
          break;
        }

        case 'tableofcontents':
          break;

        case 'newpage':
          if (y > marginTop + 1) {
            doc.addPage();
            y = marginTop;
          }
          break;

        case 'vspace':
          y += cssLengthToMm(block.size, 3);
          break;

        case 'hrule':
          ensureSpace(6);
          doc.setDrawColor(203, 208, 224);
          doc.setLineWidth(0.3);
          doc.line(xLeft, y + 1, xLeft + availWidth, y + 1);
          y += 4.5;
          break;

        case 'rule': {
          const ruleW = block.width.endsWith('%')
            ? contentWidth * (parseFloat(block.width) / 100)
            : Math.min(availWidth, cssLengthToMm(block.width, availWidth * 0.25));
          const ruleH = Math.max(0.2, cssLengthToMm(block.height, 0.22));
          ensureSpace(ruleH + 4);
          const rx =
            defaultAlign === 'center'
              ? xLeft + (availWidth - ruleW) / 2
              : defaultAlign === 'right'
              ? xLeft + availWidth - ruleW
              : xLeft;
          doc.setFillColor(26, 31, 51);
          doc.rect(rx, y + 1, ruleW, ruleH, 'F');
          y += ruleH + 4;
          break;
        }

        case 'aligned':
          renderBlockList(block.blocks, xLeft, availWidth, block.align);
          break;

        case 'adjustwidth': {
          const lMm = cssLengthToMm(block.left, 8);
          const rMm = cssLengthToMm(block.right, 8);
          renderBlockList(block.blocks, xLeft + lMm, Math.max(40, availWidth - lMm - rMm), parentAlign);
          break;
        }

        case 'minipage':
          renderBlockList(block.blocks, xLeft, availWidth, parentAlign);
          break;

        case 'multicols':
          renderBlockList(block.blocks, xLeft, availWidth, parentAlign);
          break;

        case 'abstract': {
          ensureSpace(16);
          renderInlineRuns(
            flattenInlineRuns([{ type: 'text', value: 'Abstract' }], parsed.citeMap, parsed.refMap, linkColor, basePt, {
              sizePt: basePt * 0.94,
              bold: true,
            }),
            'center',
            xLeft,
            availWidth
          );
          y += 1;
          const absPad = Math.min(12, availWidth * 0.06);
          for (const p of block.paragraphs) {
            renderInlineRuns(
              flattenInlineRuns(p, parsed.citeMap, parsed.refMap, linkColor, basePt, {
                sizePt: basePt * 0.92,
                color: [34, 39, 58],
              }),
              'left',
              xLeft + absPad,
              availWidth - absPad * 2
            );
            y += 2;
          }
          y += 4;
          break;
        }

        case 'heading':
          renderHeading(block, xLeft, availWidth, parentAlign);
          break;

        case 'paragraph':
          renderInlineRuns(
            flattenInlineRuns(block.children, parsed.citeMap, parsed.refMap, linkColor, basePt),
            block.align ?? defaultAlign,
            xLeft,
            availWidth
          );
          y += 2.6;
          break;

        case 'math': {
          const pretty = latexMathToPrettyText(block.latex);
          const img = renderUnicodeMathImage(pretty, basePt * 1.04, [24, 29, 46], true, false);
          if (img) {
            const maxEqW = availWidth - (block.numbered ? 16 : 4);
            const scale = img.widthMm > maxEqW ? maxEqW / img.widthMm : 1;
            const dw = img.widthMm * scale;
            const dh = img.heightMm * scale;
            ensureSpace(dh + 6);
            y += 2;
            doc.addImage(img.dataUrl, 'PNG', xLeft + (availWidth - dw) / 2, y, dw, dh);
            if (block.numbered && block.number !== undefined) {
              doc.setFont('times', 'normal');
              doc.setFontSize(basePt * 0.92);
              doc.setTextColor(59, 66, 91);
              doc.text(`(${block.number})`, xLeft + availWidth, y + dh / 2 + 1.2, { align: 'right' });
            }
            y += dh + 4;
          } else {
            ensureSpace(10);
            doc.setFont('courier', 'normal');
            doc.setFontSize(basePt * 0.88);
            doc.setTextColor(28, 34, 52);
            const lines = doc.splitTextToSize(pretty, availWidth - 20) as string[];
            for (const ln of lines) {
              ensureSpace(5);
              doc.text(ln, xLeft + availWidth / 2, y + 3, { align: 'center' });
              y += 4.8;
            }
            y += 2;
          }
          break;
        }

        case 'list': {
          block.items.forEach((item, idx) => {
            const marker = block.description ? '' : block.ordered ? `${idx + 1}. ` : '• ';
            const runs: StyledRun[] = [];
            if (marker) {
              runs.push({
                kind: 'text',
                text: marker,
                sizePt: basePt * 0.98,
                bold: false,
                italic: false,
                family: 'times',
                color: [24, 29, 46],
                underline: false,
                strikethrough: false,
                smallCaps: false,
              });
            }
            if (block.labels?.[idx] && block.labels[idx].length > 0) {
              runs.push(...flattenInlineRuns(block.labels[idx], parsed.citeMap, parsed.refMap, linkColor, basePt, { bold: true }));
              runs.push({
                kind: 'text',
                text: ' ',
                sizePt: basePt,
                bold: false,
                italic: false,
                family: 'times',
                color: [24, 29, 46],
                underline: false,
                strikethrough: false,
                smallCaps: false,
              });
            }
            runs.push(...flattenInlineRuns(item, parsed.citeMap, parsed.refMap, linkColor, basePt, { sizePt: basePt * 0.98 }));
            renderInlineRuns(runs, 'left', xLeft + 6, availWidth - 6);
            y += 1.2;
          });
          y += 2.2;
          break;
        }

        case 'table': {
          ensureSpace(22);
          if (block.caption) {
            const capRuns: StyledRun[] = [
              {
                kind: 'text',
                text: `Table ${block.number ?? ''}: `,
                sizePt: basePt * 0.9,
                bold: true,
                italic: false,
                family: 'times',
                color: [40, 47, 69],
                underline: false,
                strikethrough: false,
                smallCaps: false,
              },
              ...flattenInlineRuns(block.caption, parsed.citeMap, parsed.refMap, linkColor, basePt, {
                sizePt: basePt * 0.9,
                color: [40, 47, 69],
              }),
            ];
            renderInlineRuns(capRuns, 'center', xLeft, availWidth);
            y += 1.8;
          }
          const colCount = Math.max(...block.rows.map((r) => r.length), 1);
          const colW = availWidth / colCount;
          block.rows.forEach((row, rIdx) => {
            ensureSpace(7);
            if (rIdx === 0) {
              doc.setDrawColor(27, 32, 51);
              doc.setLineWidth(0.42);
              doc.line(xLeft, y, xLeft + availWidth, y);
              y += 1.2;
            }
            let maxCellH = 5.5;
            row.forEach((cell, cIdx) => {
              const runs = flattenInlineRuns(cell, parsed.citeMap, parsed.refMap, linkColor, basePt, {
                sizePt: basePt * 0.9,
                bold: rIdx === 0,
              });
              const plain = runs.map((r) => r.text ?? '').join('');
              const colAlign = (block.align[cIdx] as 'left' | 'center' | 'right') ?? 'left';
              doc.setFont('times', rIdx === 0 ? 'bold' : 'normal');
              doc.setFontSize(basePt * 0.9);
              doc.setTextColor(24, 29, 46);
              const tx =
                colAlign === 'center'
                  ? xLeft + cIdx * colW + colW / 2
                  : colAlign === 'right'
                  ? xLeft + (cIdx + 1) * colW - 2
                  : xLeft + cIdx * colW + 2;
              doc.text(plain, tx, y + 3.5, { align: colAlign });
              maxCellH = Math.max(maxCellH, 5.6);
            });
            y += maxCellH;
            if (rIdx === 0 || rIdx === block.rows.length - 1) {
              doc.setDrawColor(rIdx === 0 ? 90 : 27, rIdx === 0 ? 98 : 32, rIdx === 0 ? 125 : 51);
              doc.setLineWidth(rIdx === 0 ? 0.22 : 0.42);
              doc.line(xLeft, y, xLeft + availWidth, y);
              y += 1;
            }
          });
          y += 4;
          break;
        }

        case 'figure': {
          const asset = findAssetForSrc(assets, block.src);
          let embedded = false;
          if (asset && asset.language === 'image') {
            const match = asset.content.match(/^data:image\/(png|jpe?g|webp);base64,/i);
            if (match) {
              const fmt = match[1].toLowerCase() === 'png' ? 'PNG' : match[1].toLowerCase() === 'webp' ? 'WEBP' : 'JPEG';
              try {
                const props = doc.getImageProperties(asset.content);
                if (props.width > 0 && props.height > 0) {
                  const maxW = availWidth * 0.85;
                  const maxH = Math.min(pageHeight - marginTop - marginBottom - 20, 120);
                  let drawW = maxW;
                  let drawH = (props.height / props.width) * drawW;
                  if (drawH > maxH) {
                    drawH = maxH;
                    drawW = (props.width / props.height) * drawH;
                  }
                  ensureSpace(drawH + 14);
                  doc.addImage(asset.content, fmt, xLeft + (availWidth - drawW) / 2, y, drawW, drawH);
                  y += drawH + 3;
                  embedded = true;
                }
              } catch {
                // Fall back to placeholder box if jsPDF cannot decode the image
              }
            }
          }
          if (!embedded) {
            ensureSpace(28);
            doc.setDrawColor(193, 199, 220);
            doc.setFillColor(247, 248, 252);
            doc.setLineDashPattern([1.5, 1.2], 0);
            doc.rect(xLeft + availWidth * 0.08, y, availWidth * 0.84, 20, 'FD');
            doc.setLineDashPattern([], 0);
            doc.setFont('courier', 'normal');
            doc.setFontSize(8.5);
            doc.setTextColor(71, 79, 107);
            doc.text(block.src || 'figure.pdf', xLeft + availWidth / 2, y + 9, { align: 'center' });
            doc.setFont('times', 'italic');
            doc.setFontSize(8);
            doc.setTextColor(112, 120, 150);
            doc.text(
              asset
                ? 'Attached graphic format cannot be embedded inline — download from Files'
                : 'External graphic asset slot — attach during final LaTeX build',
              xLeft + availWidth / 2,
              y + 14.5,
              { align: 'center' }
            );
            y += 23;
          }
          if (block.caption) {
            renderInlineRuns(
              [
                {
                  kind: 'text',
                  text: `Figure ${block.number ?? ''}: `,
                  sizePt: basePt * 0.9,
                  bold: true,
                  italic: false,
                  family: 'times',
                  color: [40, 47, 69],
                  underline: false,
                  strikethrough: false,
                  smallCaps: false,
                },
                ...flattenInlineRuns(block.caption, parsed.citeMap, parsed.refMap, linkColor, basePt, {
                  sizePt: basePt * 0.9,
                  color: [40, 47, 69],
                }),
              ],
              'center',
              xLeft,
              availWidth
            );
            y += 2;
          }
          break;
        }

        case 'tikz': {
          ensureSpace(34);
          y += 2;
          const usedH = drawVectorTikz(doc, block.code, settings.colors, xLeft + availWidth / 2, y, availWidth * 0.94);
          y += usedH + 2;
          if (block.caption) {
            renderInlineRuns(
              [
                {
                  kind: 'text',
                  text: `Figure ${block.number ?? ''}: `,
                  sizePt: basePt * 0.9,
                  bold: true,
                  italic: false,
                  family: 'times',
                  color: [40, 47, 69],
                  underline: false,
                  strikethrough: false,
                  smallCaps: false,
                },
                ...flattenInlineRuns(block.caption, parsed.citeMap, parsed.refMap, linkColor, basePt, {
                  sizePt: basePt * 0.9,
                  color: [40, 47, 69],
                }),
              ],
              'center',
              xLeft,
              availWidth
            );
            y += 2;
          }
          break;
        }

        case 'theorem': {
          ensureSpace(14);
          const isProof = block.kind === 'Proof';
          block.paragraphs.forEach((p, pIdx) => {
            const runs: StyledRun[] = [];
            if (pIdx === 0) {
              runs.push({
                kind: 'text',
                text: `${block.kind}${block.number ? ` ${block.number}` : ''}${block.title ? ` (${block.title})` : ''}. `,
                sizePt: basePt * 0.98,
                bold: true,
                italic: false,
                family: 'times',
                color: [24, 29, 46],
                underline: false,
                strikethrough: false,
                smallCaps: false,
              });
            }
            runs.push(...flattenInlineRuns(p, parsed.citeMap, parsed.refMap, linkColor, basePt, { sizePt: basePt * 0.98, italic: !isProof }));
            renderInlineRuns(runs, 'left', xLeft, availWidth);
            y += 1.8;
          });
          y += 2;
          break;
        }

        case 'quote': {
          const qPad = Math.min(10, availWidth * 0.08);
          for (const p of block.paragraphs) {
            renderInlineRuns(
              flattenInlineRuns(p, parsed.citeMap, parsed.refMap, linkColor, basePt, {
                sizePt: basePt * 0.96,
                italic: true,
                color: [53, 60, 84],
              }),
              'left',
              xLeft + qPad,
              availWidth - qPad * 2
            );
            y += 1.6;
          }
          y += 2;
          break;
        }

        case 'verbatim': {
          const codeLines = block.code.split('\n');
          const boxH = codeLines.length * 4.2 + 5;
          ensureSpace(Math.min(boxH, 40));
          doc.setFillColor(244, 245, 250);
          doc.setDrawColor(221, 225, 238);
          doc.rect(xLeft, y, availWidth, boxH, 'FD');
          doc.setFont('courier', 'normal');
          doc.setFontSize(8.5);
          doc.setTextColor(31, 37, 58);
          let cy = y + 4.5;
          for (const ln of codeLines) {
            doc.text(ln, xLeft + 3, cy);
            cy += 4.2;
          }
          y += boxH + 3.5;
          break;
        }

        case 'bibliography': {
          if (block.items.length === 0) break;
          ensureSpace(16);
          y += 4;
          doc.setDrawColor(227, 230, 240);
          doc.setLineWidth(0.3);
          doc.line(xLeft, y, xLeft + availWidth, y);
          y += 5;
          renderInlineRuns(
            flattenInlineRuns([{ type: 'text', value: 'References' }], parsed.citeMap, parsed.refMap, linkColor, basePt, {
              sizePt: basePt * 1.2,
              bold: true,
            }),
            'left',
            xLeft,
            availWidth
          );
          y += 2;
          for (const item of block.items) {
            renderInlineRuns(
              [
                {
                  kind: 'text',
                  text: `[${item.index}]  `,
                  sizePt: basePt * 0.92,
                  bold: false,
                  italic: false,
                  family: 'times',
                  color: [79, 85, 112],
                  underline: false,
                  strikethrough: false,
                  smallCaps: false,
                },
                ...flattenInlineRuns(item.content, parsed.citeMap, parsed.refMap, linkColor, basePt, {
                  sizePt: basePt * 0.92,
                  color: [38, 44, 66],
                }),
              ],
              'left',
              xLeft,
              availWidth
            );
            y += 1.6;
          }
          break;
        }
      }
    }
  };

  renderBlockList(parsed.blocks, marginLeft, contentWidth);

  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setFont('times', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(110, 116, 136);
    doc.text(`${p}`, pageWidth / 2, pageHeight - Math.max(8, marginBottom * 0.48), { align: 'center' });
  }

  doc.save(filename);
}
