import { resolveLatexColor } from './latexMacros';

export interface TikzNodeShape {
  kind: 'node';
  id?: string;
  x: number;
  y: number;
  shape: 'rect' | 'ellipse' | 'circle' | 'diamond' | 'none';
  rounded?: boolean;
  label: string;
  stroke: string;
  fill: string;
  textColor: string;
  strokeWidth: number;
  dashed?: boolean;
  dotted?: boolean;
  width: number;
  height: number;
}

export interface TikzPathShape {
  kind: 'path';
  d: string;
  stroke: string;
  fill: string;
  strokeWidth: number;
  dashed?: boolean;
  dotted?: boolean;
  arrowStart?: boolean;
  arrowEnd?: boolean;
  edgeLabel?: { x: number; y: number; text: string };
}

export interface TikzDiagram {
  nodes: TikzNodeShape[];
  paths: TikzPathShape[];
  viewBox: string;
  width: number;
  height: number;
  hasUnsupported: boolean;
}

interface Point {
  x: number;
  y: number;
}

const SCALE = 46; // px per TikZ cm

function splitTopLevelOptions(optStr: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = '';
  for (let i = 0; i < optStr.length; i++) {
    const ch = optStr[i];
    if (ch === '{' || ch === '(' || ch === '[') depth++;
    else if (ch === '}' || ch === ')' || ch === ']') depth--;
    if (ch === ',' && depth === 0) {
      if (cur.trim()) out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

function readBalanced(text: string, start: number, open: string, close: string): { value: string; end: number } | null {
  let i = start;
  while (i < text.length && /\s/.test(text[i])) i++;
  if (text[i] !== open) return null;
  let depth = 0;
  const s = i + 1;
  while (i < text.length) {
    if (text[i] === '\\' && i + 1 < text.length) {
      i += 2;
      continue;
    }
    if (text[i] === open) depth++;
    else if (text[i] === close) {
      depth--;
      if (depth === 0) return { value: text.slice(s, i), end: i + 1 };
    }
    i++;
  }
  return null;
}

function cleanTikzLabel(raw: string): string {
  return raw
    .replace(/\\\\/g, ' ')
    .replace(/\\textbf\{([^}]*)\}/g, '$1')
    .replace(/\\textit\{([^}]*)\}/g, '$1')
    .replace(/\\emph\{([^}]*)\}/g, '$1')
    .replace(/\\small|\\footnotesize|\\scriptsize|\\large|\\Large|\\centering/g, '')
    .replace(/\$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseStyleFlags(optStr: string, customColors: Record<string, string>) {
  const opts = splitTopLevelOptions(optStr);
  let shape: TikzNodeShape['shape'] = 'none';
  let hasBorder = false;
  let rounded = false;
  let stroke = '#1f2937';
  let fill = 'none';
  let textColor = '#111827';
  let strokeWidth = 1.25;
  let dashed = false;
  let dotted = false;
  let arrowStart = false;
  let arrowEnd = false;
  let positioning: { dir: string; dist: number; refId: string } | undefined;

  for (const o of opts) {
    const low = o.toLowerCase();
    if (low === 'draw') hasBorder = true;
    else if (low.startsWith('draw=')) {
      hasBorder = true;
      stroke = resolveLatexColor(o.slice(5), customColors);
    } else if (low.startsWith('fill=')) {
      fill = resolveLatexColor(o.slice(5), customColors);
    } else if (low === 'fill') {
      fill = '#e5e7eb';
    } else if (low.startsWith('text=')) {
      textColor = resolveLatexColor(o.slice(5), customColors);
    } else if (low === 'rectangle') {
      shape = 'rect';
    } else if (low === 'circle') {
      shape = 'circle';
    } else if (low === 'ellipse') {
      shape = 'ellipse';
    } else if (low === 'diamond') {
      shape = 'diamond';
    } else if (low.startsWith('rounded corners')) {
      rounded = true;
    } else if (low === 'dashed' || low === 'densely dashed' || low === 'loosely dashed') {
      dashed = true;
    } else if (low === 'dotted' || low === 'densely dotted') {
      dotted = true;
    } else if (low === 'thin') strokeWidth = 0.9;
    else if (low === 'thick') strokeWidth = 1.8;
    else if (low === 'very thick') strokeWidth = 2.5;
    else if (low === 'ultra thick') strokeWidth = 3.2;
    else if (low === '->' || low === '-stealth' || low === '-latex' || low === '-to') {
      arrowEnd = true;
    } else if (low === '<-' || low === 'stealth-') {
      arrowStart = true;
    } else if (low === '<->' || low === 'stealth-stealth') {
      arrowStart = true;
      arrowEnd = true;
    } else if (['right', 'left', 'above', 'below', 'above right', 'above left', 'below right', 'below left'].some((d) => low.startsWith(`${d}=`))) {
      const m = o.match(/^([a-z ]+?)\s*=\s*(?:([0-9.]+)\s*(?:cm|mm|pt|em)?\s+)?of\s+([a-zA-Z0-9_:-]+)/i);
      if (m) {
        positioning = {
          dir: m[1].trim().toLowerCase(),
          dist: m[2] ? parseFloat(m[2]) : 1.6,
          refId: m[3].trim(),
        };
      }
    }
  }

  if (hasBorder && shape === 'none') {
    shape = 'rect';
  }
  if (fill !== 'none' && shape === 'none') {
    shape = 'rect';
  }

  return {
    shape,
    hasBorder,
    rounded,
    stroke: hasBorder ? stroke : 'none',
    fill,
    textColor,
    strokeWidth,
    dashed,
    dotted,
    arrowStart,
    arrowEnd,
    positioning,
  };
}

function resolveCoord(token: string, namedCoords: Map<string, Point>): Point | null {
  const clean = token.trim().replace(/\.(north|south|east|west|center|north east|north west|south east|south west)$/i, '');
  if (namedCoords.has(clean)) {
    return namedCoords.get(clean)!;
  }
  // Polar coordinate (angle:radius)
  const polar = clean.match(/^([+-]?\d+(?:\.\d+)?)\s*:\s*([+-]?\d+(?:\.\d+)?)$/);
  if (polar) {
    const rad = (parseFloat(polar[1]) * Math.PI) / 180;
    const r = parseFloat(polar[2]);
    return { x: r * Math.cos(rad), y: -r * Math.sin(rad) };
  }
  // Cartesian coordinate (x,y)
  const cart = clean.match(/^([+-]?\d*(?:\.\d+)?)\s*(?:cm|pt|mm)?\s*,\s*([+-]?\d*(?:\.\d+)?)\s*(?:cm|pt|mm)?$/);
  if (cart) {
    const x = parseFloat(cart[1]);
    const y = parseFloat(cart[2]);
    if (!Number.isNaN(x) && !Number.isNaN(y)) {
      return { x, y: -y }; // Flip Y so +y points up like TikZ
    }
  }
  return null;
}

/**
 * Parses a `\begin{tikzpicture}...\end{tikzpicture}` block into structured SVG primitives.
 */
export function parseTikzPicture(code: string, customColors: Record<string, string> = {}): TikzDiagram {
  const nodes: TikzNodeShape[] = [];
  const paths: TikzPathShape[] = [];
  const namedCoords = new Map<string, Point>();
  let hasUnsupported = false;

  // Split statements by `;` outside braces
  const statements: string[] = [];
  let depth = 0;
  let cur = '';
  for (let i = 0; i < code.length; i++) {
    const ch = code[i];
    if (ch === '{') depth++;
    else if (ch === '}') depth--;
    if (ch === ';' && depth === 0) {
      const s = cur.trim();
      if (s) statements.push(s);
      cur = '';
    } else {
      cur += ch;
    }
  }

  for (const stmt of statements) {
    if (stmt.startsWith('\\coordinate')) {
      const m = stmt.match(/\\coordinate\s*(?:\[[^\]]*\])?\s*\(([^)]+)\)\s*at\s*\(([^)]+)\)/);
      if (m) {
        const pt = resolveCoord(m[2], namedCoords);
        if (pt) namedCoords.set(m[1].trim(), pt);
      }
      continue;
    }

    if (stmt.startsWith('\\node')) {
      let pos = 5;
      const opt = readBalanced(stmt, pos, '[', ']');
      const style = parseStyleFlags(opt ? opt.value : '', customColors);
      if (opt) pos = opt.end;

      let id: string | undefined;
      const idMatch = stmt.slice(pos).match(/^\s*\(([^)]+)\)/);
      if (idMatch) {
        id = idMatch[1].trim();
        pos += idMatch[0].length;
      }

      let pt: Point = { x: nodes.length * 2.4, y: 0 };
      const atMatch = stmt.slice(pos).match(/^\s*at\s*\(([^)]+)\)/);
      const labelGrpPeek = readBalanced(stmt, pos + (atMatch ? atMatch[0].length : 0), '{', '}');
      const peekLabel = labelGrpPeek ? cleanTikzLabel(labelGrpPeek.value) : '';
      const estWidth = Math.max(style.shape === 'circle' ? 54 : 68, Math.min(200, peekLabel.length * 7.8 + 28));
      const estHeight = style.shape === 'circle' ? estWidth : style.shape === 'diamond' ? Math.max(54, estWidth * 0.62) : 38;

      if (atMatch) {
        const parsed = resolveCoord(atMatch[1], namedCoords);
        if (parsed) pt = parsed;
        pos += atMatch[0].length;
      } else if (style.positioning && namedCoords.has(style.positioning.refId)) {
        const ref = namedCoords.get(style.positioning.refId)!;
        const refNode = nodes.find((n) => n.id === style.positioning!.refId);
        const refW = (refNode?.width ?? 76) / SCALE;
        const refH = (refNode?.height ?? 38) / SCALE;
        const curW = estWidth / SCALE;
        const curH = estHeight / SCALE;
        const gap = Math.max(0.85, style.positioning.dist * 0.6);
        const dx = refW / 2 + curW / 2 + gap;
        const dy = refH / 2 + curH / 2 + gap * 0.7;
        switch (style.positioning.dir) {
          case 'right': pt = { x: ref.x + dx, y: ref.y }; break;
          case 'left': pt = { x: ref.x - dx, y: ref.y }; break;
          case 'above': pt = { x: ref.x, y: ref.y - dy }; break;
          case 'below': pt = { x: ref.x, y: ref.y + dy }; break;
          case 'above right': pt = { x: ref.x + dx, y: ref.y - dy }; break;
          case 'above left': pt = { x: ref.x - dx, y: ref.y - dy }; break;
          case 'below right': pt = { x: ref.x + dx, y: ref.y + dy }; break;
          case 'below left': pt = { x: ref.x - dx, y: ref.y + dy }; break;
        }
      }

      const labelGrp = readBalanced(stmt, pos, '{', '}');
      const label = labelGrp ? cleanTikzLabel(labelGrp.value) : '';
      if (id) namedCoords.set(id, pt);

      nodes.push({
        kind: 'node',
        id,
        x: pt.x * SCALE,
        y: pt.y * SCALE,
        shape: style.shape,
        rounded: style.rounded,
        label,
        stroke: style.stroke,
        fill: style.fill,
        textColor: style.textColor,
        strokeWidth: style.strokeWidth,
        dashed: style.dashed,
        dotted: style.dotted,
        width: estWidth,
        height: estHeight,
      });
      continue;
    }

    if (stmt.startsWith('\\draw') || stmt.startsWith('\\filldraw') || stmt.startsWith('\\fill') || stmt.startsWith('\\path')) {
      const cmdMatch = stmt.match(/^\\(filldraw|draw|fill|path)/);
      if (!cmdMatch) continue;
      const cmd = cmdMatch[1];
      let pos = cmdMatch[0].length;
      const opt = readBalanced(stmt, pos, '[', ']');
      const style = parseStyleFlags(opt ? opt.value : '', customColors);
      if (opt) pos = opt.end;

      const rest = stmt.slice(pos).trim();
      const stroke = cmd === 'fill' && !opt?.value.includes('draw') ? 'none' : style.stroke === 'none' ? '#1f2937' : style.stroke;
      const fill = (cmd === 'fill' || cmd === 'filldraw') && style.fill === 'none' ? '#e2e8f0' : style.fill;

      // Rectangle shorthand: (x1,y1) rectangle (x2,y2)
      const rectM = rest.match(/^\(([^)]+)\)\s*rectangle\s*\(([^)]+)\)/);
      if (rectM) {
        const p1 = resolveCoord(rectM[1], namedCoords);
        const p2 = resolveCoord(rectM[2], namedCoords);
        if (p1 && p2) {
          const x1 = Math.min(p1.x, p2.x) * SCALE;
          const y1 = Math.min(p1.y, p2.y) * SCALE;
          const x2 = Math.max(p1.x, p2.x) * SCALE;
          const y2 = Math.max(p1.y, p2.y) * SCALE;
          paths.push({
            kind: 'path',
            d: `M ${x1} ${y1} L ${x2} ${y1} L ${x2} ${y2} L ${x1} ${y2} Z`,
            stroke,
            fill,
            strokeWidth: style.strokeWidth,
            dashed: style.dashed,
            dotted: style.dotted,
          });
          continue;
        }
      }

      // Circle shorthand: (x,y) circle (r)
      const circM = rest.match(/^\(([^)]+)\)\s*circle\s*(?:\(\s*([0-9.]+)(?:cm|pt|mm)?\s*\)|\[\s*radius\s*=\s*([0-9.]+)(?:cm|pt|mm)?\s*\])/);
      if (circM) {
        const p = resolveCoord(circM[1], namedCoords);
        const r = parseFloat(circM[2] ?? circM[3] ?? '1') * SCALE;
        if (p && !Number.isNaN(r)) {
          paths.push({
            kind: 'path',
            d: `M ${p.x * SCALE - r} ${p.y * SCALE} A ${r} ${r} 0 1 0 ${p.x * SCALE + r} ${p.y * SCALE} A ${r} ${r} 0 1 0 ${p.x * SCALE - r} ${p.y * SCALE} Z`,
            stroke,
            fill,
            strokeWidth: style.strokeWidth,
            dashed: style.dashed,
            dotted: style.dotted,
          });
          continue;
        }
      }

      // Polyline / arrow path: (p1) -- (p2) -- ...
      const rawCoordMatches = [...rest.matchAll(/\(([^)]+)\)/g)];
      const coordEntries = rawCoordMatches
        .map((m) => {
          const cleanId = m[1].trim().replace(/\.(north|south|east|west|center|north east|north west|south east|south west)$/i, '');
          const pt = resolveCoord(m[1], namedCoords);
          return pt ? { pt, node: nodes.find((n) => n.id === cleanId) } : null;
        })
        .filter((e): e is { pt: Point; node: TikzNodeShape | undefined } => e !== null);

      const clipToNodeEdge = (node: TikzNodeShape | undefined, toward: Point, fallback: Point): Point => {
        if (!node || node.shape === 'none') return fallback;
        const cx = node.x;
        const cy = node.y;
        const dx = toward.x - cx;
        const dy = toward.y - cy;
        const len = Math.hypot(dx, dy);
        if (len < 1e-3) return { x: cx, y: cy };
        const ux = dx / len;
        const uy = dy / len;
        const hw = node.width / 2;
        const hh = node.height / 2;

        if (node.shape === 'circle') {
          return { x: cx + ux * (hw + 1), y: cy + uy * (hw + 1) };
        }
        if (node.shape === 'ellipse') {
          const t = 1 / Math.hypot(ux / hw, uy / hh);
          return { x: cx + ux * (t + 1), y: cy + uy * (t + 1) };
        }
        if (node.shape === 'diamond') {
          const t = 1 / (Math.abs(ux) / hw + Math.abs(uy) / hh);
          return { x: cx + ux * (t + 1), y: cy + uy * (t + 1) };
        }
        // Rectangle
        const tx = Math.abs(ux) > 1e-5 ? hw / Math.abs(ux) : Infinity;
        const ty = Math.abs(uy) > 1e-5 ? hh / Math.abs(uy) : Infinity;
        const t = Math.min(tx, ty);
        return { x: cx + ux * (t + 1), y: cy + uy * (t + 1) };
      };

      if (coordEntries.length >= 2) {
        const closed = /\bcycle\b/.test(rest);
        const ptsPx = coordEntries.map((e) => ({ x: e.pt.x * SCALE, y: e.pt.y * SCALE }));
        if (!closed) {
          ptsPx[0] = clipToNodeEdge(coordEntries[0].node, ptsPx[1], ptsPx[0]);
          const last = ptsPx.length - 1;
          ptsPx[last] = clipToNodeEdge(coordEntries[last].node, ptsPx[last - 1], ptsPx[last]);
        }
        const dParts = ptsPx.map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`);
        if (closed) dParts.push('Z');

        let edgeLabel: { x: number; y: number; text: string } | undefined;
        const midNode = rest.match(/node\s*(?:\[[^\]]*\])?\s*\{([^}]*)\}/);
        if (midNode) {
          const midA = ptsPx[0];
          const midB = ptsPx[ptsPx.length - 1];
          edgeLabel = {
            x: (midA.x + midB.x) / 2,
            y: (midA.y + midB.y) / 2 - 8,
            text: cleanTikzLabel(midNode[1]),
          };
        }

        paths.push({
          kind: 'path',
          d: dParts.join(' '),
          stroke,
          fill: closed ? fill : 'none',
          strokeWidth: style.strokeWidth,
          dashed: style.dashed,
          dotted: style.dotted,
          arrowStart: style.arrowStart,
          arrowEnd: style.arrowEnd,
          edgeLabel,
        });
        continue;
      }

      hasUnsupported = true;
      continue;
    }

    if (stmt.startsWith('\\')) {
      hasUnsupported = true;
    }
  }

  // Compute tight viewBox
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  for (const n of nodes) {
    minX = Math.min(minX, n.x - n.width / 2 - 14);
    maxX = Math.max(maxX, n.x + n.width / 2 + 14);
    minY = Math.min(minY, n.y - n.height / 2 - 14);
    maxY = Math.max(maxY, n.y + n.height / 2 + 14);
  }
  for (const p of paths) {
    const nums = [...p.d.matchAll(/([+-]?\d+(?:\.\d+)?)\s+([+-]?\d+(?:\.\d+)?)/g)];
    for (const m of nums) {
      const px = parseFloat(m[1]);
      const py = parseFloat(m[2]);
      minX = Math.min(minX, px - 18);
      maxX = Math.max(maxX, px + 18);
      minY = Math.min(minY, py - 18);
      maxY = Math.max(maxY, py + 18);
    }
  }

  if (!Number.isFinite(minX)) {
    return { nodes, paths, viewBox: '0 0 240 100', width: 240, height: 100, hasUnsupported: true };
  }

  const width = Math.max(120, Math.round(maxX - minX));
  const height = Math.max(70, Math.round(maxY - minY));

  return {
    nodes,
    paths,
    viewBox: `${Math.round(minX)} ${Math.round(minY)} ${width} ${height}`,
    width,
    height,
    hasUnsupported,
  };
}
