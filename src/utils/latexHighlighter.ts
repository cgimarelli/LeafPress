export type SyntaxTokenKind = 'plain' | 'comment' | 'command' | 'env' | 'math' | 'brace' | 'opt';

export interface SyntaxToken {
  kind: SyntaxTokenKind;
  text: string;
}

/**
 * Lightweight deterministic LaTeX tokenizer for syntax-highlighted editor overlay.
 */
export function tokenizeLatexLine(line: string): SyntaxToken[] {
  const tokens: SyntaxToken[] = [];
  let i = 0;

  while (i < line.length) {
    const ch = line[i];

    // Comment % to end of line
    if (ch === '%' && (i === 0 || line[i - 1] !== '\\')) {
      tokens.push({ kind: 'comment', text: line.slice(i) });
      break;
    }

    // Inline math $...$
    if (ch === '$' && (i === 0 || line[i - 1] !== '\\')) {
      const isDouble = line[i + 1] === '$';
      const start = i;
      i += isDouble ? 2 : 1;
      while (i < line.length) {
        if (line[i] === '$' && line[i - 1] !== '\\') {
          i += isDouble && line[i + 1] === '$' ? 2 : 1;
          break;
        }
        i++;
      }
      tokens.push({ kind: 'math', text: line.slice(start, i) });
      continue;
    }

    // \begin{...} / \end{...}
    if (ch === '\\') {
      const envMatch = line.slice(i).match(/^(\\(?:begin|end))(\{)([^}]*)(\})/);
      if (envMatch) {
        tokens.push({ kind: 'command', text: envMatch[1] });
        tokens.push({ kind: 'brace', text: envMatch[2] });
        tokens.push({ kind: 'env', text: envMatch[3] });
        tokens.push({ kind: 'brace', text: envMatch[4] });
        i += envMatch[0].length;
        continue;
      }

      const cmdMatch = line.slice(i).match(/^\\(?:[a-zA-Z]+\*?|[^a-zA-Z])/);
      if (cmdMatch) {
        tokens.push({ kind: 'command', text: cmdMatch[0] });
        i += cmdMatch[0].length;
        continue;
      }
    }

    // Optional bracket arguments
    if (ch === '[') {
      const close = line.indexOf(']', i + 1);
      if (close !== -1) {
        tokens.push({ kind: 'opt', text: line.slice(i, close + 1) });
        i = close + 1;
        continue;
      }
    }

    // Braces
    if (ch === '{' || ch === '}') {
      tokens.push({ kind: 'brace', text: ch });
      i++;
      continue;
    }

    // Plain run
    const start = i;
    i++;
    while (
      i < line.length &&
      line[i] !== '%' &&
      line[i] !== '$' &&
      line[i] !== '\\' &&
      line[i] !== '{' &&
      line[i] !== '}' &&
      line[i] !== '['
    ) {
      i++;
    }
    tokens.push({ kind: 'plain', text: line.slice(start, i) });
  }

  return tokens;
}
