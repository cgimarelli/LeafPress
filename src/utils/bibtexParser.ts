export interface BibEntry {
  type: string;
  key: string;
  fields: Record<string, string>;
}

export interface LookupBibResult {
  name: string;
  content: string;
}

/**
 * Looks up a `.bib` file in `fileMap`, matching exact name, with `.bib` appended,
 * basename-only (ignoring subdirectory prefix), and case-insensitively.
 */
export function lookupBibFile(
  fileMap: Record<string, string>,
  rawRef: string
): LookupBibResult | null {
  const trimmed = rawRef.trim();
  if (!trimmed) return null;

  const baseName = trimmed.split('/').pop() ?? trimmed;
  const withExt = trimmed.toLowerCase().endsWith('.bib') ? trimmed : `${trimmed}.bib`;
  const withoutExt = trimmed.toLowerCase().endsWith('.bib') ? trimmed.slice(0, -4) : trimmed;
  const baseWithExt = baseName.toLowerCase().endsWith('.bib') ? baseName : `${baseName}.bib`;
  const baseWithoutExt = baseName.toLowerCase().endsWith('.bib') ? baseName.slice(0, -4) : baseName;

  const exactCandidates = [trimmed, withExt, withoutExt, baseName, baseWithExt, baseWithoutExt];
  for (const key of exactCandidates) {
    if (Object.prototype.hasOwnProperty.call(fileMap, key)) {
      return { name: key, content: fileMap[key] };
    }
  }

  // Case-insensitive lookup across all keys in fileMap
  const lowerTargets = new Set(exactCandidates.map((c) => c.toLowerCase()));
  for (const [k, content] of Object.entries(fileMap)) {
    const kLower = k.toLowerCase();
    const kBase = kLower.split('/').pop() ?? kLower;
    if (lowerTargets.has(kLower) || lowerTargets.has(kBase)) {
      return { name: k, content };
    }
  }

  return null;
}

function readBibBalancedBraces(input: string, startIdx: number): { value: string; end: number } | null {
  if (input[startIdx] !== '{') return null;
  let depth = 0;
  let i = startIdx;
  while (i < input.length) {
    const ch = input[i];
    if (ch === '\\' && i + 1 < input.length) {
      i += 2;
      continue;
    }
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) {
        return { value: input.slice(startIdx + 1, i), end: i + 1 };
      }
    }
    i++;
  }
  return null;
}

function readBibQuoted(input: string, startIdx: number): { value: string; end: number } | null {
  if (input[startIdx] !== '"') return null;
  let depth = 0;
  let i = startIdx + 1;
  while (i < input.length) {
    const ch = input[i];
    if (ch === '\\' && i + 1 < input.length) {
      i += 2;
      continue;
    }
    if (ch === '{') depth++;
    else if (ch === '}') depth = Math.max(0, depth - 1);
    else if (ch === '"' && depth === 0) {
      return { value: input.slice(startIdx + 1, i), end: i + 1 };
    }
    i++;
  }
  return null;
}

const MONTH_NAMES: Record<string, string> = {
  jan: 'January',
  feb: 'February',
  mar: 'March',
  apr: 'April',
  may: 'May',
  jun: 'June',
  jul: 'July',
  aug: 'August',
  sep: 'September',
  oct: 'October',
  nov: 'November',
  dec: 'December',
};

function readBibFieldValue(
  input: string,
  startIdx: number,
  strings: Record<string, string>
): { value: string; end: number } {
  let i = startIdx;
  const parts: string[] = [];

  while (i < input.length) {
    while (i < input.length && /\s/.test(input[i])) i++;
    if (i >= input.length) break;

    const ch = input[i];
    if (ch === '{') {
      const braced = readBibBalancedBraces(input, i);
      if (!braced) break;
      parts.push(braced.value);
      i = braced.end;
    } else if (ch === '"') {
      const quoted = readBibQuoted(input, i);
      if (!quoted) break;
      parts.push(quoted.value);
      i = quoted.end;
    } else {
      const start = i;
      while (i < input.length && !/[\s,#})]/.test(input[i])) i++;
      const token = input.slice(start, i).trim();
      const lower = token.toLowerCase();
      if (strings[lower] !== undefined) parts.push(strings[lower]);
      else if (MONTH_NAMES[lower]) parts.push(MONTH_NAMES[lower]);
      else if (token) parts.push(token);
    }

    while (i < input.length && /\s/.test(input[i])) i++;
    if (input[i] === '#') {
      i++;
      continue;
    }
    break;
  }

  return { value: parts.join('').replace(/\s+/g, ' ').trim(), end: i };
}

/**
 * Strips single-brace capitalization guards (e.g. `{DNA}` -> `DNA`) while keeping
 * real LaTeX commands intact for `parseInline`.
 */
function unwrapBibBraces(val: string): string {
  let out = '';
  let i = 0;
  while (i < val.length) {
    if (val[i] === '\\' && i + 1 < val.length) {
      // Copy command and leave its braced arg intact
      out += val[i] + val[i + 1];
      i += 2;
      continue;
    }
    if (val[i] === '{') {
      const inner = readBibBalancedBraces(val, i);
      if (inner && !inner.value.trimStart().startsWith('\\')) {
        out += unwrapBibBraces(inner.value);
        i = inner.end;
        continue;
      }
    }
    out += val[i];
    i++;
  }
  return out.replace(/--+/g, '–').replace(/\s+/g, ' ').trim();
}

/**
 * Parses a BibTeX `.bib` file into structured entries.
 * Supports `@article`, `@book`, `@inproceedings`, `@misc`, `@string`, nested braces,
 * quoted values, string concatenation (`#`), and ignores `%` comments outside entries.
 */
export function parseBibtex(raw: string): BibEntry[] {
  const entries: BibEntry[] = [];
  const strings: Record<string, string> = {};
  let i = 0;

  while (i < raw.length) {
    const ch = raw[i];
    if (ch === '%') {
      while (i < raw.length && raw[i] !== '\n') i++;
      continue;
    }
    if (ch !== '@') {
      i++;
      continue;
    }

    i++; // skip '@'
    const typeStart = i;
    while (i < raw.length && /[a-zA-Z0-9_-]/.test(raw[i])) i++;
    const type = raw.slice(typeStart, i).trim().toLowerCase();
    while (i < raw.length && /\s/.test(raw[i])) i++;

    const opener = raw[i];
    if (!type || (opener !== '{' && opener !== '(')) {
      continue;
    }
    const closer = opener === '{' ? '}' : ')';

    // Find matching closer taking nested braces & quotes into account
    let bodyEnd = i + 1;
    let depth = 1;
    let inQuote = false;
    while (bodyEnd < raw.length && depth > 0) {
      const c = raw[bodyEnd];
      if (c === '\\' && bodyEnd + 1 < raw.length) {
        bodyEnd += 2;
        continue;
      }
      if (c === '"' && depth === 1) {
        inQuote = !inQuote;
      } else if (!inQuote) {
        if (c === '{' || (opener === '(' && c === '(')) depth++;
        else if (c === '}' || (opener === '(' && c === ')')) depth--;
      }
      bodyEnd++;
    }

    const body = raw.slice(i + 1, Math.max(i + 1, bodyEnd - 1));
    i = bodyEnd;

    if (type === 'comment' || type === 'preamble') {
      continue;
    }

    if (type === 'string') {
      const eqIdx = body.indexOf('=');
      if (eqIdx !== -1) {
        const k = body.slice(0, eqIdx).trim().toLowerCase();
        const v = readBibFieldValue(body, eqIdx + 1, strings);
        if (k) strings[k] = v.value;
      }
      continue;
    }

    // Parse entry key up to first comma
    const commaIdx = body.indexOf(',');
    if (commaIdx === -1) continue;
    const key = body.slice(0, commaIdx).trim();
    if (!key) continue;

    const fields: Record<string, string> = {};
    let p = commaIdx + 1;
    while (p < body.length) {
      while (p < body.length && /[\s,]/.test(body[p])) p++;
      if (p >= body.length) break;
      const nameStart = p;
      while (p < body.length && /[a-zA-Z0-9_:-]/.test(body[p])) p++;
      const fieldName = body.slice(nameStart, p).trim().toLowerCase();
      while (p < body.length && /\s/.test(body[p])) p++;
      if (!fieldName || body[p] !== '=') {
        // Advance to next comma to recover cleanly
        const nextComma = body.indexOf(',', p);
        if (nextComma === -1) break;
        p = nextComma + 1;
        continue;
      }
      p++; // skip '='
      const val = readBibFieldValue(body, p, strings);
      fields[fieldName] = val.value;
      p = val.end;
    }

    entries.push({ type, key, fields });
  }

  return entries;
}

function formatAuthors(rawAuthors: string): string {
  const cleaned = unwrapBibBraces(rawAuthors);
  const parts = cleaned
    .split(/\s+and\s+/i)
    .map((p) => {
      const t = p.trim();
      if (t.toLowerCase() === 'others') return 'et al.';
      if (t.includes(',')) {
        const [last, first] = t.split(',').map((s) => s.trim());
        return first ? `${first} ${last}` : last;
      }
      return t;
    })
    .filter(Boolean);

  if (parts.length === 0) return '';
  if (parts.length === 1) return parts[0];
  if (parts.length === 2) return `${parts[0]} and ${parts[1]}`;
  return `${parts.slice(0, -1).join(', ')}, and ${parts[parts.length - 1]}`;
}

function extractLastName(rawAuthors: string): string {
  const first = rawAuthors.split(/\s+and\s+/i)[0]?.trim() ?? '';
  if (!first) return '';
  if (first.includes(',')) return first.split(',')[0].trim().toLowerCase();
  const tokens = first.split(/\s+/);
  return (tokens[tokens.length - 1] ?? '').toLowerCase();
}

/**
 * Formats a parsed `BibEntry` into clean LaTeX inline markup suitable for `parseInline`.
 */
export function formatBibEntryToLatex(
  entry: BibEntry,
  style: string,
  longbibliography = false
): string {
  const f = entry.fields;
  const lowerStyle = style.toLowerCase();
  const isRevtexShort =
    (lowerStyle.startsWith('apsrev') || lowerStyle.startsWith('revtex')) && !longbibliography;

  const segments: string[] = [];

  const authorStr = f.author ? formatAuthors(f.author) : f.editor ? `${formatAuthors(f.editor)} (ed.)` : '';
  if (authorStr) {
    segments.push(authorStr.endsWith('.') ? authorStr : `${authorStr},`);
  }

  const title = f.title ? unwrapBibBraces(f.title) : '';
  if (title && !isRevtexShort) {
    if (entry.type === 'book' || entry.type === 'phdthesis' || entry.type === 'mastersthesis') {
      segments.push(`\\textit{${title}},`);
    } else {
      segments.push(`\`\`${title},''`);
    }
  }

  const journal = f.journal || f.journaltitle ? unwrapBibBraces(f.journal || f.journaltitle) : '';
  const booktitle = f.booktitle ? unwrapBibBraces(f.booktitle) : '';

  if (journal) {
    let venue = `\\textit{${journal}}`;
    if (f.volume) venue += ` \\textbf{${unwrapBibBraces(f.volume)}}`;
    if (f.number) venue += `(${unwrapBibBraces(f.number)})`;
    if (f.pages) venue += `, ${unwrapBibBraces(f.pages)}`;
    segments.push(`${venue},`);
  } else if (booktitle) {
    let venue = `in \\textit{${booktitle}}`;
    if (f.editor && f.author) venue += `, edited by ${formatAuthors(f.editor)}`;
    if (f.pages) venue += `, pp. ${unwrapBibBraces(f.pages)}`;
    segments.push(`${venue},`);
  } else if (entry.type === 'phdthesis') {
    segments.push(`Ph.D. thesis${f.school ? `, ${unwrapBibBraces(f.school)}` : ''},`);
  } else if (entry.type === 'mastersthesis') {
    segments.push(`Master's thesis${f.school ? `, ${unwrapBibBraces(f.school)}` : ''},`);
  } else if (entry.type === 'techreport') {
    segments.push(
      `Tech. Rep.${f.number ? ` ${unwrapBibBraces(f.number)}` : ''}${f.institution ? `, ${unwrapBibBraces(f.institution)}` : ''},`
    );
  } else if (f.publisher) {
    segments.push(`${unwrapBibBraces(f.publisher)},`);
  } else if (f.howpublished) {
    segments.push(`${unwrapBibBraces(f.howpublished)},`);
  }

  if (f.year || f.date) {
    const yr = unwrapBibBraces(f.year || f.date);
    const mo = f.month ? `${unwrapBibBraces(f.month)} ` : '';
    segments.push(`(${mo}${yr}).`);
  }

  if (f.eprint) {
    const ep = unwrapBibBraces(f.eprint);
    const prefix = f.archiveprefix ? `${unwrapBibBraces(f.archiveprefix)}:` : 'arXiv:';
    segments.push(`${prefix}${ep}.`);
  }

  if (f.doi) {
    const doi = unwrapBibBraces(f.doi).replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '');
    segments.push(`\\href{https://doi.org/${doi}}{doi:${doi}}.`);
  } else if (f.url) {
    const url = f.url.trim();
    segments.push(`\\url{${url}}.`);
  }

  if (f.note) {
    const note = unwrapBibBraces(f.note);
    segments.push(note.endsWith('.') ? note : `${note}.`);
  }

  let out = segments.join(' ').replace(/,\s*\(/g, ' (').replace(/\.\s*\./g, '.').trim();
  if (out.endsWith(',')) out = `${out.slice(0, -1)}.`;
  if (!out && f.title) out = unwrapBibBraces(f.title);
  if (!out) out = entry.key;
  return out;
}

export interface ResolvedBibliography {
  entries: { key: string; latex: string }[];
  missingFiles: string[];
}

/**
 * Resolves bibliography entries from `.bib` files referenced via `\bibliography{...}` or
 * `\addbibresource{...}`, ordered according to the chosen BibTeX style.
 */
export function resolveBibliographyEntries(
  bibRefs: string[],
  fileMap: Record<string, string>,
  citedOrder: string[],
  style: string,
  includeAll: boolean,
  longbibliography = false
): ResolvedBibliography {
  const missingFiles: string[] = [];
  const allEntries: BibEntry[] = [];
  const seenKeys = new Set<string>();

  for (const rawRef of bibRefs) {
    const ref = rawRef.trim();
    if (!ref) continue;
    const found = lookupBibFile(fileMap, ref);
    if (!found) {
      missingFiles.push(ref.toLowerCase().endsWith('.bib') ? ref : `${ref}.bib`);
      continue;
    }
    const parsed = parseBibtex(found.content);
    for (const entry of parsed) {
      if (!seenKeys.has(entry.key)) {
        seenKeys.add(entry.key);
        allEntries.push(entry);
      }
    }
  }

  const byKey = new Map<string, BibEntry>();
  for (const e of allEntries) byKey.set(e.key, e);

  const lowerStyle = style.toLowerCase();
  const isOrderStyle =
    lowerStyle === 'unsrt' ||
    lowerStyle === 'ieeetr' ||
    lowerStyle === 'ieee' ||
    lowerStyle.startsWith('apsrev') ||
    lowerStyle.startsWith('revtex');

  let ordered: BibEntry[] = [];
  const added = new Set<string>();

  if (citedOrder.length > 0) {
    for (const ck of citedOrder) {
      const e = byKey.get(ck);
      if (e && !added.has(e.key)) {
        ordered.push(e);
        added.add(e.key);
      }
    }
    if (includeAll) {
      for (const e of allEntries) {
        if (!added.has(e.key)) {
          ordered.push(e);
          added.add(e.key);
        }
      }
    }
    if (!isOrderStyle) {
      ordered.sort((a, b) => {
        const la = extractLastName(a.fields.author || a.fields.editor || a.key);
        const lb = extractLastName(b.fields.author || b.fields.editor || b.key);
        if (la !== lb) return la.localeCompare(lb);
        return (a.fields.year || '').localeCompare(b.fields.year || '');
      });
    }
  } else {
    // No \cite{} keys found yet — display all entries from the .bib file so it's never silently blank
    ordered = [...allEntries];
    if (!isOrderStyle) {
      ordered.sort((a, b) => {
        const la = extractLastName(a.fields.author || a.fields.editor || a.key);
        const lb = extractLastName(b.fields.author || b.fields.editor || b.key);
        if (la !== lb) return la.localeCompare(lb);
        return (a.fields.year || '').localeCompare(b.fields.year || '');
      });
    }
  }

  return {
    entries: ordered.map((e) => ({
      key: e.key,
      latex: formatBibEntryToLatex(e, style, longbibliography),
    })),
    missingFiles,
  };
}
