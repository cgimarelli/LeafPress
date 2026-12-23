export interface MacroDef {
  name: string;
  argCount: number;
  defaultFirstArg?: string;
  body: string;
  isMathOnly?: boolean;
}

export interface MathOperatorDef {
  name: string;
  text: string;
  withLimits: boolean;
}

/**
 * Standard LaTeX/xcolor color table (base + common dvipsnames/svgnames).
 */
const NAMED_COLORS: Record<string, string> = {
  black: '#000000',
  white: '#ffffff',
  red: '#d92626',
  green: '#16a34a',
  blue: '#2563eb',
  cyan: '#06b6d4',
  magenta: '#c026d3',
  yellow: '#eab308',
  gray: '#6b7280',
  grey: '#6b7280',
  darkgray: '#374151',
  darkgrey: '#374151',
  lightgray: '#d1d5db',
  lightgrey: '#d1d5db',
  brown: '#92400e',
  lime: '#65a30d',
  olive: '#656d1f',
  orange: '#ea580c',
  pink: '#ec4899',
  purple: '#7e22ce',
  teal: '#0d9488',
  violet: '#5b21b6',
  navy: '#1e3a8a',
  navyblue: '#1e3a8a',
  midnightblue: '#191970',
  royalblue: '#4169e1',
  darkblue: '#00008b',
  skyblue: '#0284c7',
  cornflowerblue: '#6495ed',
  steelblue: '#4682b4',
  forestgreen: '#166534',
  darkgreen: '#006400',
  seagreen: '#2e8b57',
  crimson: '#b91c1c',
  darkred: '#8b0000',
  brickred: '#991b1b',
  maroon: '#800000',
  indigo: '#4338ca',
  slateblue: '#6a5acd',
  slategray: '#64748b',
  slategrey: '#64748b',
  charcoal: '#2d3748',
  gold: '#b45309',
  amber: '#d97706',
  coral: '#f97316',
  salmon: '#fa8072',
  plum: '#7e22ce',
  magenta4: '#8b008b',
};

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

function rgbToHex(r: number, g: number, b: number): string {
  return `#${clampByte(r).toString(16).padStart(2, '0')}${clampByte(g).toString(16).padStart(2, '0')}${clampByte(b).toString(16).padStart(2, '0')}`;
}

function hexToRgb(hex: string): [number, number, number] | null {
  const cleaned = hex.replace(/^#/, '').trim();
  if (cleaned.length === 3) {
    const r = parseInt(cleaned[0] + cleaned[0], 16);
    const g = parseInt(cleaned[1] + cleaned[1], 16);
    const b = parseInt(cleaned[2] + cleaned[2], 16);
    if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return null;
    return [r, g, b];
  }
  if (cleaned.length === 6) {
    const r = parseInt(cleaned.slice(0, 2), 16);
    const g = parseInt(cleaned.slice(2, 4), 16);
    const b = parseInt(cleaned.slice(4, 6), 16);
    if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return null;
    return [r, g, b];
  }
  return null;
}

/**
 * Parses a `\definecolor{name}{model}{spec}` into a CSS hex color string.
 */
export function parseColorDefinition(model: string, spec: string): string | null {
  const m = model.trim().toLowerCase();
  const s = spec.trim();
  if (m === 'html' || m === 'hex') {
    const rgb = hexToRgb(s);
    return rgb ? rgbToHex(rgb[0], rgb[1], rgb[2]) : null;
  }
  const parts = s.split(',').map((p) => parseFloat(p.trim()));
  if (parts.some((n) => Number.isNaN(n))) return null;

  if (m === 'rgb' && model.trim() === 'RGB' && parts.length >= 3) {
    return rgbToHex(parts[0], parts[1], parts[2]);
  }
  if (m === 'rgb' && parts.length >= 3) {
    const scale = parts[0] <= 1 && parts[1] <= 1 && parts[2] <= 1 ? 255 : 1;
    return rgbToHex(parts[0] * scale, parts[1] * scale, parts[2] * scale);
  }
  if (m === 'gray' && parts.length >= 1) {
    const v = parts[0] <= 1 ? parts[0] * 255 : parts[0];
    return rgbToHex(v, v, v);
  }
  if (m === 'cmyk' && parts.length >= 4) {
    const [c, mag, y, k] = parts;
    const r = 255 * (1 - c) * (1 - k);
    const g = 255 * (1 - mag) * (1 - k);
    const b = 255 * (1 - y) * (1 - k);
    return rgbToHex(r, g, b);
  }
  return null;
}

/**
 * Resolves an xcolor expression such as `red`, `NavyBlue`, `blue!70`, or `blue!40!black`.
 */
export function resolveLatexColor(raw: string, customColors: Record<string, string> = {}): string {
  const trimmed = raw.trim();
  if (!trimmed) return 'inherit';

  if (trimmed.startsWith('#') && hexToRgb(trimmed)) {
    return trimmed;
  }

  // Handle xcolor mixing syntax: color1!pct!color2 or color1!pct (mixed with white)
  if (trimmed.includes('!')) {
    const parts = trimmed.split('!').map((p) => p.trim());
    const c1 = resolveLatexColor(parts[0], customColors);
    const pct = parseFloat(parts[1] ?? '100');
    const c2 = parts[2] ? resolveLatexColor(parts[2], customColors) : '#ffffff';
    const rgb1 = hexToRgb(c1);
    const rgb2 = hexToRgb(c2);
    if (rgb1 && rgb2 && !Number.isNaN(pct)) {
      const t = Math.max(0, Math.min(100, pct)) / 100;
      return rgbToHex(
        rgb1[0] * t + rgb2[0] * (1 - t),
        rgb1[1] * t + rgb2[1] * (1 - t),
        rgb1[2] * t + rgb2[2] * (1 - t)
      );
    }
    return c1;
  }

  if (Object.prototype.hasOwnProperty.call(customColors, trimmed)) {
    return customColors[trimmed];
  }
  const lower = trimmed.toLowerCase();
  if (Object.prototype.hasOwnProperty.call(customColors, lower)) {
    return customColors[lower];
  }
  if (Object.prototype.hasOwnProperty.call(NAMED_COLORS, lower)) {
    return NAMED_COLORS[lower];
  }
  return '#1b211e';
}

/**
 * Converts a LaTeX length expression (e.g., `0.25\textwidth`, `.2cm`, `0.5pt`, `1in`, `12pt`)
 * to a CSS length string suitable for web preview.
 */
export function latexLengthToCss(raw: string, context: 'width' | 'height' | 'space' = 'space'): string | undefined {
  const s = raw.trim().replace(/\s+/g, '');
  if (!s) return undefined;

  const relMatch = s.match(/^([+-]?(?:\d+\.?\d*|\.\d+))?\\(textwidth|linewidth|columnwidth|paperwidth|textheight|paperheight)$/);
  if (relMatch) {
    const factor = relMatch[1] ? parseFloat(relMatch[1]) : 1;
    const pct = Math.max(0, Math.min(200, factor * 100));
    return `${pct.toFixed(2).replace(/\.00$/, '')}%`;
  }

  const absMatch = s.match(/^([+-]?(?:\d+\.?\d*|\.\d+))(pt|px|pc|in|cm|mm|em|ex|bp|sp|dd|cc)$/);
  if (!absMatch) return undefined;

  const num = parseFloat(absMatch[1]);
  const unit = absMatch[2];
  if (Number.isNaN(num)) return undefined;

  const px = (() => {
    switch (unit) {
      case 'pt': return num * (96 / 72.27);
      case 'bp': return num * (96 / 72);
      case 'px': return num;
      case 'pc': return num * 16;
      case 'in': return num * 96;
      case 'cm': return num * (96 / 2.54);
      case 'mm': return num * (96 / 25.4);
      case 'em': return num * 14.6;
      case 'ex': return num * 7.2;
      case 'sp': return num * (96 / (72.27 * 65536));
      case 'dd': return num * 1.07 * (96 / 72.27);
      case 'cc': return num * 12.84 * (96 / 72.27);
      default: return num;
    }
  })();

  if (context === 'height') {
    const clamped = Math.max(0.75, px);
    return `${clamped.toFixed(2).replace(/\.00$/, '')}px`;
  }
  if (context === 'width') {
    return `${Math.max(0, px).toFixed(2).replace(/\.00$/, '')}px`;
  }
  return `${Math.max(-48, Math.min(240, px)).toFixed(2).replace(/\.00$/, '')}px`;
}

/**
 * Balanced brace/bracket readers local to macro expansion to avoid circular imports.
 */
function readGroup(text: string, start: number, open: string, close: string): { value: string; endIndex: number } | null {
  let i = start;
  while (i < text.length && /\s/.test(text[i])) i++;
  if (i >= text.length || text[i] !== open) return null;
  let depth = 0;
  const contentStart = i + 1;
  while (i < text.length) {
    const ch = text[i];
    if (ch === '\\' && i + 1 < text.length) {
      i += 2;
      continue;
    }
    if (ch === open) depth++;
    else if (ch === close) {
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
 * Reads a mandatory LaTeX macro argument: either `{...}` or a single token (`\cmd` or char).
 */
function readMacroArg(text: string, start: number): { value: string; endIndex: number } | null {
  let i = start;
  while (i < text.length && /\s/.test(text[i])) i++;
  if (i >= text.length) return null;
  if (text[i] === '{') {
    return readGroup(text, i, '{', '}');
  }
  if (text[i] === '\\' && i + 1 < text.length) {
    const cmd = text.slice(i).match(/^\\(?:[a-zA-Z]+\*?|[^a-zA-Z])/);
    if (cmd) return { value: cmd[0], endIndex: i + cmd[0].length };
  }
  return { value: text[i], endIndex: i + 1 };
}

/**
 * Extracts `\newcommand`, `\renewcommand`, `\providecommand`, `\def`, `\let`,
 * and `\DeclareMathOperator` definitions from a LaTeX preamble.
 */
export function extractPreambleMacros(preamble: string): {
  macros: Record<string, MacroDef>;
  mathOperators: Record<string, MathOperatorDef>;
  colors: Record<string, string>;
} {
  const macros: Record<string, MacroDef> = {};
  const mathOperators: Record<string, MathOperatorDef> = {};
  const colors: Record<string, string> = {};

  let i = 0;
  while (i < preamble.length) {
    if (preamble[i] !== '\\') {
      i++;
      continue;
    }

    const cmdMatch = preamble.slice(i).match(/^\\([a-zA-Z]+\*?)/);
    if (!cmdMatch) {
      i += 1;
      continue;
    }
    const cmd = cmdMatch[1];
    let pos = i + cmdMatch[0].length;

    // \newcommand{\name}[n][default]{body}
    if (
      cmd === 'newcommand' ||
      cmd === 'newcommand*' ||
      cmd === 'renewcommand' ||
      cmd === 'renewcommand*' ||
      cmd === 'providecommand' ||
      cmd === 'providecommand*'
    ) {
      while (pos < preamble.length && /\s/.test(preamble[pos])) pos++;
      let name = '';
      if (preamble[pos] === '{') {
        const nameArg = readGroup(preamble, pos, '{', '}');
        if (nameArg) {
          name = nameArg.value.trim().replace(/^\\/, '');
          pos = nameArg.endIndex;
        }
      } else if (preamble[pos] === '\\') {
        const nm = preamble.slice(pos).match(/^\\([a-zA-Z]+)/);
        if (nm) {
          name = nm[1];
          pos += nm[0].length;
        }
      }

      if (name) {
        let argCount = 0;
        let defaultFirstArg: string | undefined;
        const optCount = readGroup(preamble, pos, '[', ']');
        if (optCount && /^\d+$/.test(optCount.value.trim())) {
          argCount = Math.min(9, Math.max(0, parseInt(optCount.value.trim(), 10)));
          pos = optCount.endIndex;
          const optDefault = readGroup(preamble, pos, '[', ']');
          if (optDefault) {
            defaultFirstArg = optDefault.value;
            pos = optDefault.endIndex;
          }
        }
        const bodyArg = readGroup(preamble, pos, '{', '}');
        if (bodyArg) {
          const isOverride = cmd.startsWith('renewcommand');
          const isProvide = cmd.startsWith('providecommand');
          if (isOverride || !isProvide || !Object.prototype.hasOwnProperty.call(macros, name)) {
            macros[name] = { name, argCount, defaultFirstArg, body: bodyArg.value };
          }
          i = bodyArg.endIndex;
          continue;
        }
      }
    }

    // \def\name#1#2{body}
    if (cmd === 'def' || cmd === 'gdef' || cmd === 'edef') {
      while (pos < preamble.length && /\s/.test(preamble[pos])) pos++;
      const nm = preamble.slice(pos).match(/^\\([a-zA-Z]+)/);
      if (nm) {
        const name = nm[1];
        pos += nm[0].length;
        const braceIdx = preamble.indexOf('{', pos);
        if (braceIdx !== -1) {
          const paramSpec = preamble.slice(pos, braceIdx);
          const paramMatches = paramSpec.match(/#[1-9]/g);
          const argCount = paramMatches ? paramMatches.length : 0;
          const bodyArg = readGroup(preamble, braceIdx, '{', '}');
          if (bodyArg) {
            macros[name] = { name, argCount, body: bodyArg.value };
            i = bodyArg.endIndex;
            continue;
          }
        }
      }
    }

    // \DeclareMathOperator{\op}{text}
    if (cmd === 'DeclareMathOperator' || cmd === 'DeclareMathOperator*') {
      const nameArg = readGroup(preamble, pos, '{', '}');
      if (nameArg) {
        const textArg = readGroup(preamble, nameArg.endIndex, '{', '}');
        if (textArg) {
          const opName = nameArg.value.trim().replace(/^\\/, '');
          mathOperators[opName] = {
            name: opName,
            text: textArg.value.trim(),
            withLimits: cmd.endsWith('*'),
          };
          i = textArg.endIndex;
          continue;
        }
      }
    }

    // \definecolor{name}{model}{spec}
    if (cmd === 'definecolor') {
      const nameArg = readGroup(preamble, pos, '{', '}');
      const modelArg = nameArg ? readGroup(preamble, nameArg.endIndex, '{', '}') : null;
      const specArg = modelArg ? readGroup(preamble, modelArg.endIndex, '{', '}') : null;
      if (nameArg && modelArg && specArg) {
        const hex = parseColorDefinition(modelArg.value, specArg.value);
        if (hex) {
          colors[nameArg.value.trim()] = hex;
          colors[nameArg.value.trim().toLowerCase()] = hex;
        }
        i = specArg.endIndex;
        continue;
      }
    }

    // \colorlet{newname}{existingexpr}
    if (cmd === 'colorlet') {
      const newArg = readGroup(preamble, pos, '{', '}');
      const oldArg = newArg ? readGroup(preamble, newArg.endIndex, '{', '}') : null;
      if (newArg && oldArg) {
        const hex = resolveLatexColor(oldArg.value, colors);
        colors[newArg.value.trim()] = hex;
        colors[newArg.value.trim().toLowerCase()] = hex;
        i = oldArg.endIndex;
        continue;
      }
    }

    i = pos;
  }

  return { macros, mathOperators, colors };
}

function substituteMacroParams(body: string, args: string[]): string {
  return body.replace(/##|#([1-9])/g, (match, numStr?: string) => {
    if (match === '##') return '#';
    if (!numStr) return match;
    const idx = parseInt(numStr, 10) - 1;
    return idx >= 0 && idx < args.length ? args[idx] : '';
  });
}

/**
 * Expands user-defined preamble macros inside a LaTeX document body.
 * Skips verbatim/lstlisting/minted environments and guards against runaway recursion.
 */
export function expandUserMacros(
  source: string,
  macros: Record<string, MacroDef>,
  onIncompleteCall?: (macroName: string, expected: number, got: number, index: number) => void
): string {
  const macroNames = Object.keys(macros);
  if (macroNames.length === 0) return source;

  const protectedEnvRe = /\\begin\{(verbatim|lstlisting|minted)\}[\s\S]*?\\end\{\1\}/g;
  const maxSteps = 4000;
  let steps = 0;

  const expandSegment = (input: string, depth: number): string => {
    if (depth > 10 || steps > maxSteps) return input;

    let out = '';
    let i = 0;
    let changed = false;

    while (i < input.length) {
      if (input[i] !== '\\') {
        out += input[i];
        i++;
        continue;
      }

      const cmdMatch = input.slice(i).match(/^\\([a-zA-Z]+)/);
      if (!cmdMatch) {
        out += input[i];
        if (i + 1 < input.length) {
          out += input[i + 1];
          i += 2;
        } else {
          i++;
        }
        continue;
      }

      const name = cmdMatch[1];
      const def = Object.prototype.hasOwnProperty.call(macros, name) ? macros[name] : undefined;

      if (!def || steps >= maxSteps) {
        out += cmdMatch[0];
        i += cmdMatch[0].length;
        continue;
      }

      let pos = i + cmdMatch[0].length;
      const args: string[] = [];
      let incomplete = false;

      if (def.defaultFirstArg !== undefined) {
        const opt = readGroup(input, pos, '[', ']');
        if (opt) {
          args.push(opt.value);
          pos = opt.endIndex;
        } else {
          args.push(def.defaultFirstArg);
        }
        for (let k = 1; k < def.argCount; k++) {
          const arg = readMacroArg(input, pos);
          if (!arg) {
            incomplete = true;
            break;
          }
          args.push(arg.value);
          pos = arg.endIndex;
        }
      } else {
        for (let k = 0; k < def.argCount; k++) {
          const arg = readMacroArg(input, pos);
          if (!arg) {
            incomplete = true;
            break;
          }
          args.push(arg.value);
          pos = arg.endIndex;
        }
      }

      if (incomplete) {
        if (onIncompleteCall && depth === 0) {
          onIncompleteCall(name, def.argCount, args.length, i);
        }
        // Leave intact so user can see diagnostics without losing content
        out += cmdMatch[0];
        i += cmdMatch[0].length;
        continue;
      }

      steps++;
      changed = true;
      const replaced = substituteMacroParams(def.body, args);
      out += expandSegment(replaced, depth + 1);
      i = pos;
    }

    return changed && depth < 1 ? expandSegment(out, depth + 1) : out;
  };

  let result = '';
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = protectedEnvRe.exec(source)) !== null) {
    result += expandSegment(source.slice(lastIndex, match.index), 0);
    result += match[0];
    lastIndex = protectedEnvRe.lastIndex;
  }
  result += expandSegment(source.slice(lastIndex), 0);
  return result;
}

/**
 * Built-in KaTeX macros covering common Overleaf packages: `bm`, `physics`, `amsmath`, `amssymb`.
 */
export function buildKatexMacros(
  mathOperators: Record<string, MathOperatorDef> = {},
  extraMacros: Record<string, string> = {}
): Record<string, string> {
  const macros: Record<string, string> = {
    '\\bm': '\\boldsymbol{#1}',
    '\\vb': '\\mathbf{#1}',
    '\\va': '\\vec{#1}',
    '\\vu': '\\hat{\\mathbf{#1}}',
    '\\dd': '\\mathrm{d}',
    '\\dv': '\\frac{\\mathrm{d}#1}{\\mathrm{d}#2}',
    '\\pdv': '\\frac{\\partial #1}{\\partial #2}',
    '\\fdv': '\\frac{\\delta #1}{\\delta #2}',
    '\\bra': '\\left\\langle #1 \\right|',
    '\\ket': '\\left| #1 \\right\\rangle',
    '\\braket': '\\left\\langle #1 \\middle| #2 \\right\\rangle',
    '\\ketbra': '\\left| #1 \\right\\rangle\\!\\left\\langle #2 \\right|',
    '\\dyad': '\\left| #1 \\right\\rangle\\!\\left\\langle #2 \\right|',
    '\\mel': '\\left\\langle #1 \\middle| #2 \\middle| #3 \\right\\rangle',
    '\\matrixel': '\\left\\langle #1 \\middle| #2 \\middle| #3 \\right\\rangle',
    '\\ev': '\\left\\langle #1 \\right\\rangle',
    '\\expval': '\\left\\langle #1 \\right\\rangle',
    '\\abs': '\\left| #1 \\right|',
    '\\norm': '\\left\\| #1 \\right\\|',
    '\\comm': '\\left[ #1, #2 \\right]',
    '\\acomm': '\\left\\{ #1, #2 \\right\\}',
    '\\pb': '\\left\\{ #1, #2 \\right\\}',
    '\\order': '\\mathcal{O}\\!\\left(#1\\right)',
    '\\grad': '\\boldsymbol{\\nabla}',
    '\\curl': '\\boldsymbol{\\nabla} \\times',
    '\\laplacian': '\\nabla^2',
    '\\Tr': '\\operatorname{Tr}',
    '\\tr': '\\operatorname{tr}',
    '\\rank': '\\operatorname{rank}',
    '\\erf': '\\operatorname{erf}',
    '\\sech': '\\operatorname{sech}',
    '\\csch': '\\operatorname{csch}',
    '\\Res': '\\operatorname{Res}',
    '\\sgn': '\\operatorname{sgn}',
    '\\diag': '\\operatorname{diag}',
    '\\supp': '\\operatorname{supp}',
    '\\Span': '\\operatorname{span}',
    '\\argmin': '\\operatorname*{arg\\,min}',
    '\\argmax': '\\operatorname*{arg\\,max}',
    '\\Var': '\\operatorname{Var}',
    '\\Cov': '\\operatorname{Cov}',
    '\\flatfrac': '{}^{#1}\\!/\\!{}_{#2}',
    '\\pqty': '\\left(#1\\right)',
    '\\bqty': '\\left[#1\\right]',
    '\\Bqty': '\\left\\{#1\\right\\}',
    '\\vqty': '\\left|#1\\right|',
    '\\pmqty': '\\begin{pmatrix}#1\\end{pmatrix}',
    '\\bmqty': '\\begin{bmatrix}#1\\end{bmatrix}',
    '\\Bmqty': '\\begin{Bmatrix}#1\\end{Bmatrix}',
    '\\vmqty': '\\begin{vmatrix}#1\\end{vmatrix}',
    '\\smqty': '\\begin{smallmatrix}#1\\end{smallmatrix}',
    '\\cross': '\\times',
    '\\cp': '\\times',
    '\\dotproduct': '\\cdot',
    '\\dp': '\\cdot',
    '\\R': '\\mathbb{R}',
    '\\C': '\\mathbb{C}',
    '\\N': '\\mathbb{N}',
    '\\Z': '\\mathbb{Z}',
    '\\Q': '\\mathbb{Q}',
    '\\E': '\\mathbb{E}',
    '\\Prob': '\\mathbb{P}',
    '\\eps': '\\varepsilon',
    ...extraMacros,
  };

  for (const op of Object.values(mathOperators)) {
    macros[`\\${op.name}`] = op.withLimits
      ? `\\operatorname*{${op.text}}`
      : `\\operatorname{${op.text}}`;
  }

  return macros;
}

/**
 * Translates variable-arity `physics` package expressions (`\dv[n]{f}{x}`, `\pdv[n]{f}{x}`,
 * `\qty(...)`, `\qty[...]`, `\qty{...}`, `\qty|...|`, `\braket{a|b}`, `\dd[n]{x}`, `\eval{f}_a^b`,
 * `\var{f}`, `\div`, `\mqty(...)`) into standard KaTeX syntax prior to rendering.
 */
export function preprocessMathLatex(raw: string): string {
  let out = '';
  let i = 0;

  while (i < raw.length) {
    if (raw[i] !== '\\') {
      out += raw[i];
      i++;
      continue;
    }

    const cmdMatch = raw.slice(i).match(/^\\([a-zA-Z]+\*?)/);
    if (!cmdMatch) {
      out += raw[i];
      if (i + 1 < raw.length) {
        out += raw[i + 1];
        i += 2;
      } else {
        i++;
      }
      continue;
    }

    const cmd = cmdMatch[1];
    let pos = i + cmdMatch[0].length;

    // \qty(...), \qty[...], \qty{...}, \qty|...|
    if (cmd === 'qty') {
      while (pos < raw.length && /\s/.test(raw[pos])) pos++;
      const delim = raw[pos];
      if (delim === '(') {
        const grp = readGroup(raw, pos, '(', ')');
        if (grp) {
          out += `\\left(${preprocessMathLatex(grp.value)}\\right)`;
          i = grp.endIndex;
          continue;
        }
      } else if (delim === '[') {
        const grp = readGroup(raw, pos, '[', ']');
        if (grp) {
          out += `\\left[${preprocessMathLatex(grp.value)}\\right]`;
          i = grp.endIndex;
          continue;
        }
      } else if (delim === '{') {
        const grp = readGroup(raw, pos, '{', '}');
        if (grp) {
          out += `\\left\\{${preprocessMathLatex(grp.value)}\\right\\}`;
          i = grp.endIndex;
          continue;
        }
      } else if (delim === '|') {
        const end = raw.indexOf('|', pos + 1);
        if (end !== -1) {
          out += `\\left|${preprocessMathLatex(raw.slice(pos + 1, end))}\\right|`;
          i = end + 1;
          continue;
        }
      }
    }

    // \mqty(...) / \mqty[...]
    if (cmd === 'mqty') {
      while (pos < raw.length && /\s/.test(raw[pos])) pos++;
      const delim = raw[pos];
      if (delim === '(') {
        const grp = readGroup(raw, pos, '(', ')');
        if (grp) {
          out += `\\begin{pmatrix}${preprocessMathLatex(grp.value)}\\end{pmatrix}`;
          i = grp.endIndex;
          continue;
        }
      } else if (delim === '[') {
        const grp = readGroup(raw, pos, '[', ']');
        if (grp) {
          out += `\\begin{bmatrix}${preprocessMathLatex(grp.value)}\\end{bmatrix}`;
          i = grp.endIndex;
          continue;
        }
      }
    }

    // \dd[n]{x} or \dd{x} or \dd x
    if (cmd === 'dd') {
      const opt = readGroup(raw, pos, '[', ']');
      if (opt) pos = opt.endIndex;
      const arg = readGroup(raw, pos, '{', '}');
      if (arg) {
        const inner = preprocessMathLatex(arg.value);
        out += opt ? `\\mathrm{d}^{${opt.value}}${inner}` : `\\mathrm{d}${inner}`;
        i = arg.endIndex;
        continue;
      }
      out += '\\mathrm{d}';
      i = pos;
      continue;
    }

    // \dv[n]{f}{x}, \dv{f}{x}, \dv{x}, \pdv[n]{f}{x}, \pdv{f}{x}{y}, \fdv[n]{f}{x}
    if (cmd === 'dv' || cmd === 'pdv' || cmd === 'fdv') {
      const dSym = cmd === 'dv' ? '\\mathrm{d}' : cmd === 'pdv' ? '\\partial ' : '\\delta ';
      const opt = readGroup(raw, pos, '[', ']');
      if (opt) pos = opt.endIndex;
      const a1 = readGroup(raw, pos, '{', '}');
      if (a1) {
        pos = a1.endIndex;
        const a2 = readGroup(raw, pos, '{', '}');
        if (a2) {
          pos = a2.endIndex;
          const a3 = cmd === 'pdv' ? readGroup(raw, pos, '{', '}') : null;
          if (a3) {
            out += `\\frac{${dSym}^2 ${preprocessMathLatex(a1.value)}}{${dSym}${preprocessMathLatex(a2.value)}\\,${dSym}${preprocessMathLatex(a3.value)}}`;
            i = a3.endIndex;
            continue;
          }
          const order = opt ? `^{${opt.value}}` : '';
          out += `\\frac{${dSym}${order} ${preprocessMathLatex(a1.value)}}{${dSym} ${preprocessMathLatex(a2.value)}${order}}`;
          i = pos;
          continue;
        }
        const order = opt ? `^{${opt.value}}` : '';
        out += `\\frac{${dSym}${order}}{${dSym} ${preprocessMathLatex(a1.value)}${order}}`;
        i = pos;
        continue;
      }
    }

    // \braket{a|b} (single arg with |) vs \braket{a}{b} (two args) vs \braket{a}
    if (cmd === 'braket' || cmd === 'ip') {
      const a1 = readGroup(raw, pos, '{', '}');
      if (a1) {
        pos = a1.endIndex;
        const a2 = readGroup(raw, pos, '{', '}');
        if (a2) {
          out += `\\left\\langle ${preprocessMathLatex(a1.value)} \\middle| ${preprocessMathLatex(a2.value)} \\right\\rangle`;
          i = a2.endIndex;
          continue;
        }
        const inner = preprocessMathLatex(a1.value).replace(/\|/g, ' \\middle| ');
        out += `\\left\\langle ${inner} \\right\\rangle`;
        i = pos;
        continue;
      }
    }

    // \eval{expr}
    if (cmd === 'eval') {
      const a1 = readGroup(raw, pos, '{', '}');
      if (a1) {
        out += `\\left. ${preprocessMathLatex(a1.value)} \\right|`;
        i = a1.endIndex;
        continue;
      }
    }

    // \var{x} -> \delta x (physics variation), only when braced
    if (cmd === 'var') {
      const a1 = readGroup(raw, pos, '{', '}');
      if (a1) {
        out += `\\delta ${preprocessMathLatex(a1.value)}`;
        i = a1.endIndex;
        continue;
      }
    }

    // \div -> \boldsymbol{\nabla}\cdot (physics divergence) when followed by letter/brace/backslash
    if (cmd === 'div') {
      const next = raw.slice(pos).trimStart()[0];
      if (next === '{' || next === '\\' || (next && /[a-zA-Z]/.test(next))) {
        out += '\\boldsymbol{\\nabla} \\cdot ';
        i = pos;
        continue;
      }
    }

    out += cmdMatch[0];
    i = pos;
  }

  return out;
}
