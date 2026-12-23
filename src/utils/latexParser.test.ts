import test from 'node:test';
import assert from 'node:assert/strict';
import { parseLatexDocument, stripComments, readBracedArg } from './latexParser';
import { latexToPlainText, sanitizeFilename, computeDocumentStats, buildBundledLatex } from './exporters';
import { tokenizeLatexLine } from './latexHighlighter';

test('stripComments removes unescaped comments and preserves escaped percent signs', () => {
  const input = 'Hello 50\\% done % secret comment\nNext line';
  assert.equal(stripComments(input), 'Hello 50\\% done \nNext line');
});

test('readBracedArg parses nested braces correctly', () => {
  const input = '\\textbf{outer {inner \\emph{deep}} end} trailing';
  const res = readBracedArg(input, 7);
  assert.ok(res);
  assert.equal(res.value, 'outer {inner \\emph{deep}} end');
});

test('parseLatexDocument extracts metadata, numbered sections, math, table, and outline', () => {
  const doc = `
\\documentclass{article}
\\title{Quantum Error Mitigation}
\\author{Ada Lovelace \\and Alan Turing}
\\date{December 2026}
\\begin{document}
\\maketitle
\\begin{abstract}
Short summary of \\textbf{mitigation} techniques.
\\end{abstract}
\\section{Introduction}
We cite \\cite{shor1995} and reference Table~\\ref{tab:one}.
\\begin{equation}
E = mc^2
\\label{eq:energy}
\\end{equation}
\\begin{table}
\\caption{Error rates}
\\label{tab:one}
\\begin{tabular}{lc}
Method & Rate \\\\
Base & 0.12 \\\\
\\end{tabular}
\\end{table}
\\begin{thebibliography}{9}
\\bibitem{shor1995} P. Shor, 1995.
\\end{thebibliography}
\\end{document}
`;
  const parsed = parseLatexDocument(doc);
  assert.equal(parsed.title, 'Quantum Error Mitigation');
  assert.deepEqual(parsed.authors, ['Ada Lovelace', 'Alan Turing']);
  assert.equal(parsed.outline.length, 1);
  assert.equal(parsed.outline[0].number, '1');
  assert.equal(parsed.outline[0].title, 'Introduction');
  assert.equal(parsed.citeMap.shor1995, 1);
  assert.equal(parsed.refMap['tab:one'], '1');
  assert.equal(parsed.refMap['eq:energy'], '1');
  assert.equal(parsed.diagnostics.length, 0);
});

test('parseLatexDocument detects mismatched environments', () => {
  const broken = `\\begin{document}\n\\begin{equation}\nx = 1\n\\end{align}\n\\end{document}`;
  const parsed = parseLatexDocument(broken);
  assert.ok(parsed.diagnostics.some((d) => d.severity === 'error' && d.message.includes('mismatch')));
});

test('latexToPlainText converts LaTeX structure into clean plain text', () => {
  const doc = `
\\title{Clean Paper}
\\author{Jane Doe}
\\begin{document}
\\maketitle
\\section{Overview}
Bold \\textbf{text} and math $a+b=c$.
\\end{document}
`;
  const text = latexToPlainText(doc);
  assert.match(text, /CLEAN PAPER/);
  assert.match(text, /Authors: Jane Doe/);
  assert.match(text, /1 Overview/);
  assert.match(text, /Bold text and math a\+b=c\./);
  assert.equal(text.includes('\\textbf'), false);
});

test('sanitizeFilename and computeDocumentStats work reliably', () => {
  assert.equal(sanitizeFilename('My Paper: Draft #1!.tex', 'pdf'), 'my-paper-draft-1.pdf');
  assert.equal(sanitizeFilename('   ', 'txt'), 'paper.txt');

  const sample = `\\begin{document}\n\\section{One}\nHello world \\cite{a}\n\\begin{equation}x=y\\end{equation}\n\\end{document}`;
  const stats = computeDocumentStats(sample);
  assert.equal(stats.sections, 1);
  assert.equal(stats.equations, 1);
  assert.equal(stats.citations, 1);
  assert.ok(stats.words >= 4);
});

test('buildBundledLatex embeds \\input files cleanly', () => {
  const now = new Date().toISOString();
  const bundled = buildBundledLatex(
    [
      { id: '1', name: 'main.tex', language: 'latex', updatedAt: now, content: '\\input{sec1}' },
      { id: '2', name: 'sec1.tex', language: 'latex', updatedAt: now, content: '\\section{Embedded}' },
    ],
    'main.tex'
  );
  assert.match(bundled, /\\section\{Embedded\}/);
});

test('tokenizeLatexLine highlights commands, environments, math, and comments', () => {
  const tokens = tokenizeLatexLine('\\begin{equation} $x^2$ % note');
  assert.ok(tokens.some((t) => t.kind === 'command' && t.text === '\\begin'));
  assert.ok(tokens.some((t) => t.kind === 'env' && t.text === 'equation'));
  assert.ok(tokens.some((t) => t.kind === 'math' && t.text === '$x^2$'));
  assert.ok(tokens.some((t) => t.kind === 'comment' && t.text === '% note'));
});

test('parseLatexDocument expands \\input once and ignores commented \\input directives', () => {
  const main = '\\begin{document}\n\\input{appendix}\n\\end{document}';
  const appendix = '% Included from main.tex via \\input{appendix}\n\\section*{Appendix A}\nDetails.';
  const parsed = parseLatexDocument(main, { appendix, 'appendix.tex': appendix });
  const appendixHeadings = parsed.blocks.filter(
    (b) => b.type === 'heading' && b.plainTitle === 'Appendix A'
  );
  assert.equal(appendixHeadings.length, 1);
});

test('parseLatexDocument handles user revtex4-2 preamble, geometry, titlesec, tikz, and \\blogtitle macro', () => {
  const doc = `\\documentclass[aps,prd,notitlepage,onecolumn,superscriptaddress,nofootinbib,longbibliography,11pt]{revtex4-2}

\\usepackage{amsmath}
\\usepackage{amssymb}
\\usepackage{amsthm}
\\usepackage{graphicx}
\\usepackage{hyperref}
\\usepackage{bm}
\\usepackage{physics}
\\usepackage{xcolor}
\\usepackage{geometry}
\\usepackage{tikz}
\\usepackage{changepage}
\\usetikzlibrary{shapes.geometric, arrows.meta, positioning, decorations.pathreplacing}

% --- ALIGNMENT SETTINGS ---
\\usepackage{titlesec}
\\titleformat{\\section}{\\raggedright\\large\\bfseries}{\\thesection}{1em}{}
\\titleformat{\\subsection}{\\raggedright\\normalsize\\bfseries}{\\thesubsection}{1em}{}

\\geometry{a4paper, margin=1in}
\\raggedbottom

\\newcommand{\\blogtitle}[2]{
    \\begin{center}
        {\\Huge \\textbf{#1}} \\\\[.2cm]
        {\\Large \\textit{#2}} \\\\[0.3cm]
        \\rule{0.25\\textwidth}{0.5pt} \\\\[0.1cm]
        \\textbf{C. R. Gimarelli} \\\\
        \\textit{Independent researcher}\\\\
        \\textit{January 3, 2026}
        \\vspace*{0.5cm}
    \\end{center}
}

\\begin{document}

\\blogtitle{Gauge Symmetry in Practice}{A Short Technical Note}

\\section{Introduction}
We evaluate $\\pdv{\\psi}{t}$, $\\ket{\\psi}$, $\\bm{p}$, and \\textcolor{blue}{highlighted text}.

\\begin{adjustwidth}{1cm}{1cm}
Indented commentary block.
\\end{adjustwidth}

\\end{document}`;

  const parsed = parseLatexDocument(doc);
  assert.equal(parsed.documentClass, 'revtex4-2');
  assert.equal(parsed.settings.columns, 1);
  assert.equal(parsed.settings.baseFontSizePt, 11);
  assert.equal(parsed.settings.paperSize, 'a4');
  assert.equal(parsed.settings.margins.top, '96px');
  assert.equal(parsed.settings.raggedBottom, true);
  assert.equal(parsed.settings.titleFormats.section?.align, 'left');
  assert.equal(parsed.settings.titleFormats.section?.size, 'large');
  assert.equal(parsed.settings.titleFormats.section?.bold, true);
  assert.ok(parsed.settings.tikzLibraries.includes('arrows.meta'));
  assert.ok(parsed.settings.customMacroNames.includes('blogtitle'));

  // Centered block from \blogtitle
  const centered = parsed.blocks.find((b) => b.type === 'aligned' && b.align === 'center');
  assert.ok(centered && centered.type === 'aligned');

  // Check plain text contains expanded title, subtitle, author, and zero stray braces or \rule/\vspace
  const plain = latexToPlainText(doc);
  const titleSection = plain.split('1 Introduction')[0] ?? '';
  assert.match(plain, /Gauge Symmetry in Practice/);
  assert.match(plain, /A Short Technical Note/);
  assert.match(plain, /C\. R\. Gimarelli/);
  assert.match(plain, /Independent researcher/);
  assert.match(plain, /January 3, 2026/);
  assert.equal(titleSection.includes('{'), false);
  assert.equal(titleSection.includes('}'), false);
  assert.equal(plain.includes('\\rule'), false);
  assert.equal(plain.includes('\\vspace'), false);
  assert.equal(plain.includes('\\Huge'), false);
  assert.equal(plain.includes('\\Large'), false);
  assert.equal(plain.includes('0.25'), false);

  // Verify the centered block contains a real rule node
  const firstPara = centered.blocks[0];
  assert.ok(firstPara && firstPara.type === 'paragraph');
  assert.ok(firstPara.children.some((n) => n.type === 'rule' && n.width === '25%'));
  assert.ok(firstPara.children.some((n) => n.type === 'vspace'));
  assert.ok(firstPara.children.some((n) => n.type === 'styled' && n.style.size === 'Huge'));
  assert.ok(firstPara.children.some((n) => n.type === 'styled' && n.style.size === 'Large'));

  // Check adjustwidth parsed
  assert.ok(parsed.blocks.some((b) => b.type === 'adjustwidth'));

  // Zero errors on complete document
  assert.equal(parsed.diagnostics.filter((d) => d.severity === 'error').length, 0);
});

test('parseLatexDocument reports incomplete custom macro calls gracefully', () => {
  const doc = `\\newcommand{\\blogtitle}[2]{\\begin{center}\\textbf{#1}\\end{center}}
\\begin{document}
\\blogtitle{
`;
  const parsed = parseLatexDocument(doc);
  assert.ok(parsed.diagnostics.some((d) => d.severity === 'error' && d.message.includes('\\blogtitle')));
});

test('appendix switches section numbering to letters and custom newtheorem works', async () => {
  const doc = `\\newtheorem{claim}{Claim}
\\begin{document}
\\section{Main}
\\begin{claim}[Key]
Something true.
\\end{claim}
\\appendix
\\section{Extra Proofs}
\\subsection{Details}
\\end{document}`;
  const parsed = parseLatexDocument(doc);
  assert.equal(parsed.outline[0].number, '1');
  assert.equal(parsed.outline[1].number, 'A');
  assert.equal(parsed.outline[2].number, 'A.1');
  const claim = parsed.blocks.find((b) => b.type === 'theorem');
  assert.ok(claim && claim.type === 'theorem');
  assert.equal(claim.kind, 'Claim');
  assert.equal(claim.title, 'Key');
});

test('preprocessMathLatex translates physics commands for KaTeX', async () => {
  const { preprocessMathLatex, parseColorDefinition, resolveLatexColor } = await import('./latexMacros');
  assert.equal(preprocessMathLatex('\\dv[2]{f}{x}'), '\\frac{\\mathrm{d}^{2} f}{\\mathrm{d} x^{2}}');
  assert.equal(preprocessMathLatex('\\pdv{u}{t}'), '\\frac{\\partial  u}{\\partial  t}');
  assert.equal(preprocessMathLatex('\\braket{a|b}'), '\\left\\langle a \\middle| b \\right\\rangle');
  assert.equal(preprocessMathLatex('\\qty(\\frac{1}{2})'), '\\left(\\frac{1}{2}\\right)');
  assert.equal(preprocessMathLatex('\\dd[3]{x}'), '\\mathrm{d}^{3}x');

  assert.equal(parseColorDefinition('RGB', '91, 59, 168'), '#5b3ba8');
  assert.equal(resolveLatexColor('blue!50!white'), '#92b1f5');
});

test('parseTikzPicture converts nodes, positioning, and arrows to SVG primitives', async () => {
  const { parseTikzPicture } = await import('./tikzRenderer');
  const diagram = parseTikzPicture(`
    \\node[draw, rectangle, rounded corners, fill=blue!10] (a) at (0,0) {Input};
    \\node[draw, diamond, right=of a] (b) {Check};
    \\draw[->, thick] (a) -- (b);
  `);
  assert.equal(diagram.nodes.length, 2);
  assert.equal(diagram.nodes[0].shape, 'rect');
  assert.equal(diagram.nodes[0].rounded, true);
  assert.equal(diagram.nodes[1].shape, 'diamond');
  assert.equal(diagram.paths.length, 1);
  assert.equal(diagram.paths[0].arrowEnd, true);
  // Path must start at node a's right edge, not center (0)
  const startX = parseFloat(diagram.paths[0].d.match(/^M\s+([+-]?\d+(?:\.\d+)?)/)?.[1] ?? '0');
  assert.ok(startX > diagram.nodes[0].x + diagram.nodes[0].width / 2 - 1);
});

test('resolvePaperDimensions, ptToCssPx, and cssLengthToMm match true physical sizes', async () => {
  const { resolvePaperDimensions, ptToCssPx, cssLengthToMm } = await import('./pdfRenderer');
  const a4 = resolvePaperDimensions('a4', false);
  assert.equal(a4.widthMm, 210);
  assert.equal(a4.heightMm, 297);
  assert.equal(a4.widthPx, 794);
  assert.equal(a4.heightPx, 1123);

  const a4Land = resolvePaperDimensions('a4', true);
  assert.equal(a4Land.widthPx, 1123);
  assert.equal(a4Land.heightPx, 794);

  const letter = resolvePaperDimensions('letter', false);
  assert.equal(letter.widthPx, 816);
  assert.equal(letter.heightPx, 1056);

  assert.ok(Math.abs(ptToCssPx(11) - 14.6118) < 0.05);
  assert.ok(Math.abs(cssLengthToMm('96px', 20) - 25.4) < 0.05);
  assert.ok(Math.abs(cssLengthToMm('1in', 20) - 25.4) < 0.05);
  assert.ok(Math.abs(cssLengthToMm('0.5cm', 20) - 5) < 0.05);
});

test('isWinAnsiSafe and latexMathToPrettyText handle typography and physics symbols', async () => {
  const { isWinAnsiSafe, latexMathToPrettyText } = await import('./pdfRenderer');
  assert.equal(isWinAnsiSafe('Hello, café — “quoted” text 2026.'), true);
  assert.equal(isWinAnsiSafe('iℏ ∂ψ/∂t = Hψ'), false);
  assert.equal(isWinAnsiSafe('⟨a|b⟩'), false);

  const pretty = latexMathToPrettyText('\\pdv{\\ket{\\psi}}{t}');
  assert.equal(pretty.includes('\\pdv'), false);
  assert.equal(pretty.includes('\\ket'), false);
  assert.ok(pretty.includes('∂'));
  assert.ok(pretty.includes('ψ'));
  assert.ok(pretty.includes('⟩'));
});

test('flattenInlineRuns preserves font sizes, bold, colors, rules, and vertical spacing', async () => {
  const { flattenInlineRuns } = await import('./pdfRenderer');
  const parsed = parseLatexDocument(`
\\usepackage{xcolor}
\\newcommand{\\blogtitle}[2]{
  \\begin{center}
    {\\Huge \\textbf{#1}} \\\\[.2cm]
    {\\Large \\textit{#2}} \\\\[0.3cm]
    \\rule{0.25\\textwidth}{0.5pt}
    \\vspace*{0.5cm}
  \\end{center}
}
\\begin{document}
\\blogtitle{Quantum Note}{Subtitle}
\\textcolor{violet}{Colored word}
\\end{document}
`);
  const center = parsed.blocks.find((b) => b.type === 'aligned' && b.align === 'center');
  assert.ok(center && center.type === 'aligned');
  const firstPara = center.blocks[0];
  assert.ok(firstPara && firstPara.type === 'paragraph');
  const runs = flattenInlineRuns(firstPara.children, parsed.citeMap, parsed.refMap, '#4C3194', 11);

  const hugeRun = runs.find((r) => r.kind === 'text' && r.text?.includes('Quantum Note'));
  assert.ok(hugeRun);
  assert.equal(hugeRun.bold, true);
  assert.ok(hugeRun.sizePt > 24);

  const largeRun = runs.find((r) => r.kind === 'text' && r.text?.includes('Subtitle'));
  assert.ok(largeRun);
  assert.equal(largeRun.italic, true);
  assert.ok(largeRun.sizePt > 14 && largeRun.sizePt < hugeRun.sizePt);

  assert.ok(runs.some((r) => r.kind === 'linebreak' && Math.abs((r.spaceMm ?? 0) - 2) < 0.2));
  assert.ok(runs.some((r) => r.kind === 'rule' && r.widthCss === '25%'));
  assert.ok(runs.some((r) => r.kind === 'vspace' && Math.abs((r.spaceMm ?? 0) - 5) < 0.2));

  const colorPara = parsed.blocks.find((b) => b.type === 'paragraph');
  assert.ok(colorPara && colorPara.type === 'paragraph');
  const colorRuns = flattenInlineRuns(colorPara.children, parsed.citeMap, parsed.refMap, '#4C3194', 11);
  const violetRun = colorRuns.find((r) => r.text?.includes('Colored word'));
  assert.ok(violetRun);
  assert.notDeepEqual(violetRun.color, [24, 29, 46]);
});

test('parseBibtex and \\bibliography resolve case-insensitive .bib files in unsrt order and collapse \\clearpage\\newpage', async () => {
  const { parseBibtex, lookupBibFile } = await import('./bibtexParser');
  const { buildFileMap } = await import('./exporters');

  const bibContent = `
% Comment line
@string{prd = "Phys. Rev. D"}

@article{second_ref,
  author = {Einstein, Albert and Podolsky, Boris and Rosen, Nathan},
  title = {Can {Quantum-Mechanical} Description of Physical Reality Be Considered Complete?},
  journal = {Phys. Rev.},
  volume = {47},
  pages = {777--780},
  year = {1935},
  doi = {10.1103/PhysRev.47.777}
}

@article{first_ref,
  author = {Noether, Emmy},
  title = {Invariante Variationsprobleme},
  journal = prd,
  year = {1918}
}

@misc{uncited_ref,
  author = {Dirac, P. A. M.},
  title = {Unpublished Notes},
  year = {1930}
}
`;
  const parsedEntries = parseBibtex(bibContent);
  assert.equal(parsedEntries.length, 3);
  assert.equal(parsedEntries[1].fields.journal, 'Phys. Rev. D');

  const files = [
    { id: '1', name: 'main.tex', language: 'latex' as const, updatedAt: '', content: '' },
    { id: '2', name: 'bibliography.bib', language: 'bib' as const, updatedAt: '', content: bibContent },
  ];
  const fileMap = buildFileMap(files);
  assert.ok(lookupBibFile(fileMap, 'Bibliography'));
  assert.ok(lookupBibFile(fileMap, 'Bibliography.bib'));

  const tex = `
\\documentclass[11pt,a4paper]{revtex4-2}
\\begin{document}
\\section{Intro}
First we cite \\cite{first_ref} and later \\cite{second_ref}.
\\clearpage
\\newpage
\\bibliographystyle{unsrt}
\\bibliography{Bibliography}
\\clearpage
\\newpage
\\end{document}
`;
  const doc = parseLatexDocument(tex, fileMap);
  assert.equal(doc.citeMap.first_ref, 1);
  assert.equal(doc.citeMap.second_ref, 2);
  assert.equal(doc.diagnostics.length, 0);

  // Consecutive \clearpage\newpage collapsed to 1 break, trailing \clearpage\newpage stripped
  const pageBreaks = doc.blocks.filter((b) => b.type === 'newpage');
  assert.equal(pageBreaks.length, 1);
  assert.notEqual(doc.blocks[doc.blocks.length - 1]?.type, 'newpage');

  const bibBlock = doc.blocks.find((b) => b.type === 'bibliography');
  assert.ok(bibBlock && bibBlock.type === 'bibliography');
  assert.equal(bibBlock.items.length, 2);
  assert.equal(bibBlock.items[0].key, 'first_ref');
  assert.equal(bibBlock.items[0].index, 1);
  assert.equal(bibBlock.items[1].key, 'second_ref');
  assert.equal(bibBlock.items[1].index, 2);

  // Missing .bib file reports a clear warning
  const missingDoc = parseLatexDocument(
    '\\begin{document}\\bibliography{DoesNotExist}\\end{document}',
    fileMap
  );
  assert.ok(missingDoc.diagnostics.some((d) => d.message.includes('DoesNotExist.bib')));

  // Plain text export includes resolved References
  const plain = latexToPlainText(tex, fileMap);
  assert.match(plain, /REFERENCES/);
  assert.match(plain, /Noether/);
  assert.match(plain, /Einstein/);
});

test('bibliography shows all .bib entries when document has no \\cite commands yet', () => {
  const bibContent = `@book{sakurai, author = {J. J. Sakurai}, title = {Modern Quantum Mechanics}, publisher = {Addison-Wesley}, year = {1994}}`;
  const tex = `\\begin{document}\\section{Draft}\\clearpage\\newpage\\bibliographystyle{unsrt}\\bibliography{Bibliography}\\end{document}`;
  const doc = parseLatexDocument(tex, { 'bibliography.bib': bibContent });
  const bibBlock = doc.blocks.find((b) => b.type === 'bibliography');
  assert.ok(bibBlock && bibBlock.type === 'bibliography');
  assert.equal(bibBlock.items.length, 1);
  assert.equal(bibBlock.items[0].key, 'sakurai');
});

test('fileTree helpers support folders, multi-select moves, reorder, and folder rename while preserving buildFileMap', async () => {
  const {
    collectAllFolders,
    moveFilesToFolder,
    reorderAndMoveFiles,
    renameFolderPath,
  } = await import('./fileTree');
  const { buildFileMap } = await import('./exporters');

  const baseFiles = [
    { id: 'f1', name: 'main.tex', language: 'latex' as const, updatedAt: '', content: '\\input{appendix}' },
    { id: 'f2', name: 'appendix.tex', language: 'latex' as const, updatedAt: '', content: '\\section{App}' },
    { id: 'f3', name: 'bibliography.bib', language: 'bib' as const, updatedAt: '', content: '@misc{a, title={A}}' },
  ];

  const folders = collectAllFolders(baseFiles, ['sections', 'refs/sub']);
  assert.deepEqual(folders, ['refs', 'refs/sub', 'sections']);

  // Move multiple files together into sections folder
  const moved = moveFilesToFolder(baseFiles, ['f2', 'f3'], 'sections', 'main.tex');
  assert.equal(moved.movedCount, 2);
  assert.equal(moved.files[1].name, 'sections/appendix.tex');
  assert.equal(moved.files[2].name, 'sections/bibliography.bib');

  // Reorder & move back out to root right before main.tex
  const reordered = reorderAndMoveFiles(moved.files, ['f3'], 'f1', 'before', moved.mainFile);
  assert.equal(reordered.files[0].id, 'f3');
  assert.equal(reordered.files[0].name, 'bibliography.bib');

  // Rename folder updates nested files
  const renamed = renameFolderPath(moved.files, ['sections'], 'sections', 'chapters', moved.mainFile);
  assert.equal(renamed.error, null);
  assert.equal(renamed.files[1].name, 'chapters/appendix.tex');
  assert.ok(renamed.folders.includes('chapters'));

  // buildFileMap resolves both full folder path and basename
  const fmap = buildFileMap(renamed.files);
  assert.ok(fmap['chapters/appendix.tex']);
  assert.ok(fmap['chapters/appendix']);
  assert.ok(fmap['appendix.tex']);
  assert.ok(fmap['appendix']);
  assert.ok(fmap['bibliography']);
});

test('blobStorage supports custom-prefixed Vercel Blob tokens and nested folder paths', async () => {
  const { getBlobTokenInfo, isSafeFileName, validatePaperInput } = await import('../../server/blobStorage');

  // Safe relative folder paths
  assert.equal(isSafeFileName('main.tex'), true);
  assert.equal(isSafeFileName('sections/intro.tex'), true);
  assert.equal(isSafeFileName('a/b/c.bib'), true);
  assert.equal(isSafeFileName('../etc/passwd'), false);
  assert.equal(isSafeFileName('/abs.tex'), false);
  assert.equal(isSafeFileName('dir//file.tex'), false);
  assert.equal(isSafeFileName('dir\\file.tex'), false);
  assert.equal(isSafeFileName(''), false);

  // validatePaperInput preserves valid folders and nested files, drops unsafe folders
  const validated = validatePaperInput({
    id: 'paper-folder-test',
    title: 'Folder Test Paper',
    mainFile: 'main.tex',
    folders: ['sections', 'refs', '../bad'],
    files: [
      { id: 'f1', name: 'main.tex', content: '\\input{sections/intro}', language: 'latex' },
      { id: 'f2', name: 'sections/intro.tex', content: '\\section{Intro}', language: 'latex' },
    ],
  });
  assert.equal(validated.ok, true);
  if (validated.ok) {
    assert.deepEqual(validated.data.folders, ['sections', 'refs']);
    assert.equal(validated.data.files[1].name, 'sections/intro.tex');
  }

  // Token detection picks up direct BLOB_READ_WRITE_TOKEN and custom-prefixed *_READ_WRITE_TOKEN
  const savedDirect = process.env.BLOB_READ_WRITE_TOKEN;
  const savedCustom = process.env.LEAFPRESS_READ_WRITE_TOKEN;
  const savedOther = process.env.OTHER_READ_WRITE_TOKEN;
  try {
    delete process.env.BLOB_READ_WRITE_TOKEN;
    delete process.env.LEAFPRESS_READ_WRITE_TOKEN;
    process.env.OTHER_READ_WRITE_TOKEN = 'not_a_blob_token';
    assert.equal(getBlobTokenInfo(), null);

    process.env.LEAFPRESS_READ_WRITE_TOKEN = 'vercel_blob_rw_test123';
    assert.deepEqual(getBlobTokenInfo(), {
      token: 'vercel_blob_rw_test123',
      envVar: 'LEAFPRESS_READ_WRITE_TOKEN',
    });

    process.env.BLOB_READ_WRITE_TOKEN = 'vercel_blob_rw_direct456';
    assert.deepEqual(getBlobTokenInfo(), {
      token: 'vercel_blob_rw_direct456',
      envVar: 'BLOB_READ_WRITE_TOKEN',
    });
  } finally {
    if (savedDirect === undefined) delete process.env.BLOB_READ_WRITE_TOKEN;
    else process.env.BLOB_READ_WRITE_TOKEN = savedDirect;
    if (savedCustom === undefined) delete process.env.LEAFPRESS_READ_WRITE_TOKEN;
    else process.env.LEAFPRESS_READ_WRITE_TOKEN = savedCustom;
    if (savedOther === undefined) delete process.env.OTHER_READ_WRITE_TOKEN;
    else process.env.OTHER_READ_WRITE_TOKEN = savedOther;
  }
});

test('blobStorage detects Vercel Blob v3 OIDC auth via BLOB_STORE_ID and custom *_STORE_ID', async () => {
  const { getBlobAuthInfo, getBlobStoreIdInfo } = await import('../../server/blobStorage');

  const keys = ['BLOB_STORE_ID', 'LEAFPRESS_STORE_ID', 'VERCEL', 'VERCEL_ENV', 'VERCEL_OIDC_TOKEN', 'BLOB_READ_WRITE_TOKEN'] as const;
  const saved: Partial<Record<(typeof keys)[number], string>> = {};
  for (const k of keys) {
    saved[k] = process.env[k];
    delete process.env[k];
  }

  try {
    assert.equal(getBlobStoreIdInfo(), null);
    assert.equal(getBlobAuthInfo(), null);

    // Production Vercel with BLOB_STORE_ID (no static BLOB_READ_WRITE_TOKEN)
    process.env.BLOB_STORE_ID = 'store_abc123';
    process.env.VERCEL = '1';
    process.env.VERCEL_ENV = 'production';
    assert.deepEqual(getBlobStoreIdInfo(), {
      storeId: 'store_abc123',
      envVar: 'BLOB_STORE_ID',
    });
    assert.deepEqual(getBlobAuthInfo(), {
      mode: 'oidc',
      storeId: 'store_abc123',
      envVar: 'BLOB_STORE_ID',
    });

    // Custom-prefixed store ID with local VERCEL_OIDC_TOKEN
    delete process.env.BLOB_STORE_ID;
    delete process.env.VERCEL;
    delete process.env.VERCEL_ENV;
    process.env.LEAFPRESS_STORE_ID = 'store_custom999';
    process.env.VERCEL_OIDC_TOKEN = 'oidc_test_token';
    assert.deepEqual(getBlobAuthInfo(), {
      mode: 'oidc',
      storeId: 'store_custom999',
      envVar: 'LEAFPRESS_STORE_ID',
    });

    // Falls back to legacy token when OIDC runtime is not present
    delete process.env.VERCEL_OIDC_TOKEN;
    process.env.BLOB_READ_WRITE_TOKEN = 'vercel_blob_rw_fallback';
    assert.deepEqual(getBlobAuthInfo(), {
      mode: 'token',
      token: 'vercel_blob_rw_fallback',
      envVar: 'BLOB_READ_WRITE_TOKEN',
    });
  } finally {
    for (const k of keys) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  }
});

test('all file types classify cleanly, buildAssetMap resolves \\includegraphics paths, and server preserves image metadata', async () => {
  const { inferLanguageFromName, isSafeImageDataUrl, isBinaryFile } = await import('./fileTree');
  const { buildAssetMap, buildFileMap, lookupAssetFile } = await import('./exporters');
  const { validatePaperInput } = await import('../../server/blobStorage');

  assert.equal(inferLanguageFromName('plot.png'), 'image');
  assert.equal(inferLanguageFromName('photo.JPEG'), 'image');
  assert.equal(inferLanguageFromName('diagram.svg', 'image/svg+xml'), 'image');
  assert.equal(inferLanguageFromName('refs.bib'), 'bib');
  assert.equal(inferLanguageFromName('notes.csv'), 'text');
  assert.equal(inferLanguageFromName('main.tex'), 'latex');
  assert.equal(inferLanguageFromName('appendix.pdf', 'application/pdf'), 'binary');
  assert.equal(inferLanguageFromName('archive.zip'), 'binary');

  const pngDataUrl =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
  assert.equal(isSafeImageDataUrl(pngDataUrl), true);
  assert.equal(isSafeImageDataUrl('javascript:alert(1)'), false);
  assert.equal(isSafeImageDataUrl('data:text/html;base64,PHNjcmlwdD4='), false);

  const files = [
    { id: '1', name: 'main.tex', language: 'latex' as const, updatedAt: '', content: '\\includegraphics{figures/plot}' },
    {
      id: '2',
      name: 'figures/plot.png',
      language: 'image' as const,
      encoding: 'base64' as const,
      mimeType: 'image/png',
      sizeBytes: 68,
      updatedAt: '',
      content: pngDataUrl,
    },
    {
      id: '3',
      name: 'supplement.pdf',
      language: 'binary' as const,
      encoding: 'base64' as const,
      mimeType: 'application/pdf',
      sizeBytes: 120,
      updatedAt: '',
      content: 'data:application/pdf;base64,JVBERi0xLjQK',
    },
  ];
  assert.equal(isBinaryFile(files[1]), true);
  assert.equal(isBinaryFile(files[2]), true);
  assert.equal(isBinaryFile(files[0]), false);

  // buildFileMap skips binary/image entries so LaTeX \input never reads base64
  const textMap = buildFileMap(files);
  assert.ok(textMap['main.tex']);
  assert.equal(textMap['figures/plot.png'], undefined);
  assert.equal(textMap['supplement.pdf'], undefined);

  // buildAssetMap & lookupAssetFile resolve full path, basename, and extensionless stem
  const assets = buildAssetMap(files);
  assert.equal(lookupAssetFile(assets, 'figures/plot.png')?.id, '2');
  assert.equal(lookupAssetFile(assets, 'figures/plot')?.id, '2');
  assert.equal(lookupAssetFile(assets, 'plot.png')?.id, '2');
  assert.equal(lookupAssetFile(assets, 'plot')?.id, '2');
  assert.equal(lookupAssetFile(assets, './supplement.pdf')?.id, '3');

  // Server validatePaperInput preserves image & binary fields
  const validated = validatePaperInput({
    id: 'paper-asset-test',
    title: 'Asset Paper',
    mainFile: 'main.tex',
    files,
  });
  assert.equal(validated.ok, true);
  if (validated.ok) {
    assert.equal(validated.data.files[1].language, 'image');
    assert.equal(validated.data.files[1].encoding, 'base64');
    assert.equal(validated.data.files[1].mimeType, 'image/png');
    assert.equal(validated.data.files[1].sizeBytes, 68);
    assert.equal(validated.data.files[2].language, 'binary');
    assert.equal(validated.data.files[2].encoding, 'base64');
  }
});

test('resolveAssetFile handles numeric-prefix filename differences and parser preserves \\includegraphics width', async () => {
  const { buildAssetMap, lookupAssetFile } = await import('./exporters');

  const png =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
  const files = [
    {
      id: 'fig1',
      name: 'Figures/fig1_hybrid_substrate_and_holonomy.png',
      language: 'image' as const,
      encoding: 'base64' as const,
      mimeType: 'image/png',
      updatedAt: '',
      content: png,
    },
    {
      id: 'fig2',
      name: 'Figures/2-fig2_potential.png',
      language: 'image' as const,
      encoding: 'base64' as const,
      mimeType: 'image/png',
      updatedAt: '',
      content: png,
    },
  ];
  const assets = buildAssetMap(files);
  // Matches LaTeX "1-fig1_..." to uploaded "fig1_..."
  assert.equal(
    lookupAssetFile(assets, 'Figures/1-fig1_hybrid_substrate_and_holonomy.png')?.id,
    'fig1'
  );
  // And matches LaTeX "fig2_potential.png" to uploaded "2-fig2_potential.png"
  assert.equal(lookupAssetFile(assets, 'Figures/fig2_potential.png')?.id, 'fig2');

  // Exact match always wins when both exist
  const both = buildAssetMap([
    ...files,
    {
      id: 'fig1-prefixed',
      name: 'Figures/1-fig1_hybrid_substrate_and_holonomy.png',
      language: 'image' as const,
      encoding: 'base64' as const,
      mimeType: 'image/png',
      updatedAt: '',
      content: png,
    },
  ]);
  assert.equal(
    lookupAssetFile(both, 'Figures/1-fig1_hybrid_substrate_and_holonomy.png')?.id,
    'fig1-prefixed'
  );

  // Parser extracts width=0.96\textwidth -> widthFrac: 0.96
  const doc = parseLatexDocument(`
\\begin{document}
\\begin{figure}[htbp]
\\centering
\\includegraphics[width=0.96\\textwidth]{Figures/1-fig1_hybrid_substrate_and_holonomy.png}
\\caption{Hybrid field substrate.}
\\end{figure}
\\end{document}
`);
  const fig = doc.blocks.find((b) => b.type === 'figure');
  assert.ok(fig && fig.type === 'figure');
  assert.equal(fig.src, 'Figures/1-fig1_hybrid_substrate_and_holonomy.png');
  assert.equal(fig.widthFrac, 0.96);
});

test('individual asset keys, URLs, validation, and local buffer round-trip work safely', async () => {
  const fs = await import('node:fs/promises');
  const path = await import('node:path');
  const {
    isValidAssetKey,
    isSafeAssetUrl: serverIsSafeAssetUrl,
    buildAssetUrl,
    validatePaperInput,
    saveAssetBuffer,
    getAssetBuffer,
  } = await import('../../server/blobStorage');
  const { isSafeAssetUrl: clientIsSafeAssetUrl, getFileRenderUrl } = await import('./fileTree');

  const validKey = 'leafpress/papers/paper-test-123/assets/f1-plot.png';
  assert.equal(isValidAssetKey(validKey), true);
  assert.equal(isValidAssetKey('leafpress/papers/paper-test-123/assets/../secret.txt'), false);
  assert.equal(isValidAssetKey('leafpress/papers/paper-test-123/other/f1.png'), false);
  assert.equal(isValidAssetKey('other/papers/paper-test-123/assets/f1.png'), false);
  assert.equal(isValidAssetKey('leafpress/papers/paper-test-123/assets/sub/f1.png'), false);

  const assetUrl = buildAssetUrl(validKey);
  assert.equal(serverIsSafeAssetUrl(assetUrl), true);
  assert.equal(clientIsSafeAssetUrl(assetUrl), true);
  assert.equal(clientIsSafeAssetUrl('/api/assets?key=leafpress%2Fpapers%2F..%2Fsecret'), false);
  assert.equal(clientIsSafeAssetUrl('https://evil.example/x.png'), false);

  // getFileRenderUrl prefers safe assetUrl even when content is empty
  assert.equal(
    getFileRenderUrl({
      name: 'Figures/plot.png',
      language: 'image',
      content: '',
      assetUrl,
      mimeType: 'image/png',
    }),
    assetUrl
  );

  // validatePaperInput preserves storageKey + assetUrl with empty content
  const validated = validatePaperInput({
    id: 'paper-test-123',
    title: 'External Assets Paper',
    mainFile: 'main.tex',
    files: [
      { id: 'm1', name: 'main.tex', language: 'latex', content: '\\includegraphics{Figures/plot.png}' },
      {
        id: 'f1',
        name: 'Figures/plot.png',
        language: 'image',
        encoding: 'base64',
        mimeType: 'image/png',
        sizeBytes: 68,
        content: '',
        storageKey: validKey,
        assetUrl,
      },
    ],
  });
  assert.equal(validated.ok, true);
  if (validated.ok) {
    assert.equal(validated.data.files[1].storageKey, validKey);
    assert.equal(validated.data.files[1].assetUrl, assetUrl);
    assert.equal(validated.data.files[1].content, '');
  }

  // Round-trip saveAssetBuffer -> getAssetBuffer in local mode (clean up afterwards)
  const testPaperId = `paper-ut-${Date.now().toString(36)}`;
  const sampleBytes = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13]);
  const savedKeys = ['BLOB_STORE_ID', 'BLOB_READ_WRITE_TOKEN', 'VERCEL', 'VERCEL_ENV', 'VERCEL_OIDC_TOKEN'] as const;
  const savedEnv: Partial<Record<(typeof savedKeys)[number], string>> = {};
  for (const k of savedKeys) {
    savedEnv[k] = process.env[k];
    delete process.env[k];
  }
  try {
    const stored = await saveAssetBuffer({
      paperId: testPaperId,
      fileId: 'fig1',
      filename: 'Figures/plot.png',
      mimeType: 'image/png',
      data: sampleBytes,
    });
    assert.equal(isValidAssetKey(stored.storageKey), true);
    assert.equal(stored.sizeBytes, sampleBytes.length);

    const fetched = await getAssetBuffer(stored.storageKey);
    assert.ok(fetched);
    assert.equal(fetched.mimeType, 'image/png');
    assert.deepEqual(fetched.data, sampleBytes);
  } finally {
    await fs.rm(path.resolve(process.cwd(), '.data', 'assets', testPaperId), {
      recursive: true,
      force: true,
    });
    for (const k of savedKeys) {
      if (savedEnv[k] === undefined) delete process.env[k];
      else process.env[k] = savedEnv[k];
    }
  }
});

test('isPaperSnapshotBlobPath matches only top-level paper JSON blobs and skips asset files', async () => {
  const { isPaperSnapshotBlobPath } = await import('../../server/blobStorage');
  assert.equal(isPaperSnapshotBlobPath('leafpress/papers/paper-mxzf03c9-fh799.json'), true);
  assert.equal(
    isPaperSnapshotBlobPath('leafpress/papers/paper-mxzf03c9-fh799/assets/file-123-plot.png'),
    false
  );
  assert.equal(
    isPaperSnapshotBlobPath('leafpress/papers/paper-mxzf03c9-fh799/assets/file-123-data.json'),
    false
  );
  assert.equal(isPaperSnapshotBlobPath('leafpress/papers/nested/paper.json'), false);
  assert.equal(isPaperSnapshotBlobPath('other/paper.json'), false);
});

test('parseAssetBlobKey and reconcilePaperAssets recover uploaded Blob images into Figures/ cleanly', async () => {
  const { parseAssetBlobKey, reconcilePaperAssets } = await import('../../server/blobStorage');

  const key = 'leafpress/papers/paper-mxzf03c9-fh799/assets/file-my01vfyr-r5ar-fig1_hybrid_substrate_and_holonomy.png';
  assert.deepEqual(parseAssetBlobKey(key), {
    paperId: 'paper-mxzf03c9-fh799',
    fileId: 'file-my01vfyr-r5ar',
    filename: 'fig1_hybrid_substrate_and_holonomy.png',
  });

  const paper = {
    id: 'paper-mxzf03c9-fh799',
    title: 'TLM Paper',
    description: '',
    mainFile: 'main.tex',
    folders: ['Figures', 'Scripts'],
    createdAt: '2026-12-23T00:00:00.000Z',
    updatedAt: '2026-12-23T01:00:00.000Z',
    files: [
      {
        id: 'paper-mxzf03c9-fh799-f1',
        name: 'main.tex',
        language: 'latex' as const,
        content: '\\includegraphics[width=0.96\\textwidth]{Figures/1-fig1_hybrid_substrate_and_holonomy.png}',
        updatedAt: '2026-12-23T01:00:00.000Z',
      },
    ],
  };

  const reconciled = reconcilePaperAssets(paper, [
    { pathname: key, size: 1330000, uploadedAt: '2026-12-23T11:45:00.000Z' },
  ]);
  assert.equal(reconciled.files.length, 2);
  const fig = reconciled.files[1];
  assert.equal(fig.id, 'file-my01vfyr-r5ar');
  assert.equal(fig.name, 'Figures/fig1_hybrid_substrate_and_holonomy.png');
  assert.equal(fig.language, 'image');
  assert.equal(fig.mimeType, 'image/png');
  assert.equal(fig.sizeBytes, 1330000);
  assert.equal(fig.storageKey, key);
  assert.equal(fig.content, '');

  // Calling reconcilePaperAssets again with the same blob must NOT duplicate it
  const twice = reconcilePaperAssets(reconciled, [
    { pathname: key, size: 1330000, uploadedAt: '2026-12-23T11:45:00.000Z' },
  ]);
  assert.equal(twice.files.length, 2);
});

test('isStandaloneLatexContent and resolveCompileTarget compile active standalone .tex files while keeping fragments attached to main', async () => {
  const { isStandaloneLatexContent, resolveCompileTarget } = await import('./latexParser');
  const { isLatexDocFileName } = await import('./fileTree');

  assert.equal(isLatexDocFileName('Electromagnetism.tex'), true);
  assert.equal(isLatexDocFileName('notes.ltx'), true);
  assert.equal(isLatexDocFileName('custom.sty'), false);
  assert.equal(isLatexDocFileName('Bibliography.bib'), false);
  assert.equal(isLatexDocFileName('Figures/fig1.png'), false);

  assert.equal(
    isStandaloneLatexContent('\\documentclass[aps,prd]{revtex4-2}\n\\begin{document}\nHi\n\\end{document}'),
    true
  );
  assert.equal(isStandaloneLatexContent('\\begin{document}\nHello\n\\end{document}'), true);
  assert.equal(isStandaloneLatexContent('% \\documentclass{article}\n\\section{Intro}\nText.'), false);
  assert.equal(isStandaloneLatexContent('\\section{Appendix A}\nJust a fragment.'), false);

  const files = [
    {
      id: 'main',
      name: 'TLM Main Paper v2.tex',
      language: 'latex' as const,
      content: '\\documentclass{article}\n\\begin{document}\n\\input{sections/intro}\n\\end{document}',
      updatedAt: '',
    },
    {
      id: 'frag-main',
      name: 'sections/intro.tex',
      language: 'latex' as const,
      content: '\\section{Intro}\nIncluded in main.',
      updatedAt: '',
    },
    {
      id: 'em',
      name: 'Electromagnetism and Fundamental Constants.tex',
      language: 'latex' as const,
      content: '\\documentclass[11pt]{revtex4-2}\n\\begin{document}\n\\input{em_appendix}\n\\end{document}',
      updatedAt: '',
    },
    {
      id: 'frag-em',
      name: 'em_appendix.tex',
      language: 'latex' as const,
      content: '\\section{EM Appendix}',
      updatedAt: '',
    },
    {
      id: 'bib',
      name: 'Bibliography.bib',
      language: 'bib' as const,
      content: '@article{a, title={Test}}',
      updatedAt: '',
    },
  ];

  // Active standalone secondary .tex compiles itself
  assert.equal(resolveCompileTarget(files, 'TLM Main Paper v2.tex', files[2])?.id, 'em');

  // Viewing Bibliography.bib while last target was standalone EM keeps EM compiled
  assert.equal(resolveCompileTarget(files, 'TLM Main Paper v2.tex', files[4], 'em')?.id, 'em');

  // Editing a fragment \input{} by EM keeps EM compiled
  assert.equal(resolveCompileTarget(files, 'TLM Main Paper v2.tex', files[3], 'em')?.id, 'em');

  // Editing a fragment belonging to main falls back to main
  assert.equal(resolveCompileTarget(files, 'TLM Main Paper v2.tex', files[1], 'em')?.id, 'main');

  // Clicking main explicitly switches back to main
  assert.equal(resolveCompileTarget(files, 'TLM Main Paper v2.tex', files[0], 'em')?.id, 'main');
});



