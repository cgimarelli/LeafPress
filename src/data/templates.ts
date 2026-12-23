import type { PaperFile, PaperProject } from '../types';

export interface PaperTemplate {
  id: string;
  name: string;
  category: string;
  description: string;
  mainFile: string;
  files: Omit<PaperFile, 'id' | 'updatedAt'>[];
}

export const DEFAULT_RESEARCH_TEX = `\\documentclass[11pt,a4paper]{article}
\\usepackage{amsmath,amssymb}
\\usepackage{graphicx}
\\usepackage{booktabs}

\\title{Adaptive Sparse Attention for Long-Context Scientific Synthesis}
\\author{Elena Rostova \\and Marcus Lindqvist \\and Priya Nair}
\\date{December 2026}

\\begin{document}

\\maketitle

\\begin{abstract}
Long-context scientific literature synthesis requires models that can attend coherently across tens of thousands of tokens without quadratic memory collapse. In this paper, we introduce \\textbf{Windowed Spectral Routing (WSR)}, a sparse attention formulation that allocates dynamic key-value budgets using low-frequency salience estimates. Across three multi-document reasoning benchmarks, WSR reduces peak memory by \\textbf{61.4\\%} while preserving \\textbf{99.2\\%} of dense attention citation fidelity.
\\end{abstract}

\\tableofcontents

\\section{Introduction}
Modern research workflows routinely span dense technical corpora, mathematical proofs, and multi-table appendices. Standard scaled dot-product attention evaluates every token pair across a context of length $N$, incurring $O(N^2 d)$ compute and memory overhead.

Prior sparse architectures either enforce rigid local windows or rely on static global tokens that miss emergent cross-section citations \\cite{vaswani2017,beltagy2020}. We hypothesize that scientific documents exhibit hierarchical salience structure that can be exploited directly within each attention head.

\\section{Method Formulation}
Let $Q, K, V \\in \\mathbb{R}^{N \\times d}$ denote query, key, and value projections. Rather than materializing the full similarity matrix, we partition the sequence into overlapping blocks of size $B = 256$ and compute a spectral summary vector $\\bar{k}_m$ for each block $m$.

\\begin{equation}
\\mathrm{Attention}_{\\mathrm{WSR}}(Q, K, V) = \\mathrm{softmax}\\!\\left(\\frac{Q K_{\\mathcal{S}(i)}^\\top}{\\sqrt{d}} + M_{\\mathrm{local}}\\right) V_{\\mathcal{S}(i)}
\\label{eq:wsr}
\\end{equation}

Here, $\\mathcal{S}(i)$ indexes the top-$r$ salient blocks selected for query position $i$ together with its immediate causal neighborhood. The local bias term $M_{\\mathrm{local}}$ prevents degenerate weight collapse during early training epochs.

\\subsection{Adaptive Budget Allocation}
The sparsity ratio $\\rho$ is adjusted per layer according to the normalized entropy of block scores:
\\begin{align}
H_\\ell &= -\\sum_{m=1}^{M} p_{\\ell, m} \\log p_{\\ell, m} \\\\
\\rho_\\ell &= \\rho_{\\min} + (\\rho_{\\max} - \\rho_{\\min}) \\cdot \\frac{H_\\ell}{\\log M}
\\end{align}

\\begin{theorem}[Approximation Bound]
If the residual tail mass outside $\\mathcal{S}(i)$ satisfies $\\epsilon_i \\leq \\delta$, then the $\\ell_2$ output error relative to dense attention is bounded by $2\\delta \\max_j \\|v_j\\|_2$.
\\end{theorem}

\\begin{itemize}
  \\item \\textbf{Block-local precision}: Captures equations, definitions, and immediate citations without compression.
  \\item \\textbf{Cross-section routing}: Recovers distant theorem statements referenced across appendices.
  \\item \\textbf{Linear scaling}: Total wall-clock latency grows proportionally to $O(N B \\log M)$.
\\end{itemize}

\\section{Empirical Results}
We evaluate WSR against dense flash attention, fixed sliding-window attention, and strided sparse baselines on 64k-token scientific corpora (see Table~\\ref{tab:results}).

\\begin{table}[h]
\\centering
\\caption{Benchmark comparison on 64k-token scientific synthesis tasks (mean over 5 seeds).}
\\label{tab:results}
\\begin{tabular}{lccc}
\\hline
Model & Citation F1 & Peak VRAM (GB) & Throughput (tok/s) \\\\
\\hline
Dense Attention & 88.4 & 74.2 & 1,180 \\\\
Sliding Window (4k) & 79.1 & 24.8 & 3,420 \\\\
Strided Sparse & 83.6 & 31.5 & 2,890 \\\\
WSR (Ours) & \\textbf{87.7} & \\textbf{28.6} & \\textbf{3,190} \\\\
\\hline
\\end{tabular}
\\end{table}

\\begin{figure}[h]
\\centering
\\includegraphics[width=0.85\\linewidth]{figures/entropy-profile.pdf}
\\caption{Layer-wise attention entropy across depth. Early layers concentrate locally, whereas middle synthesis layers route globally to abstract and theorem blocks.}
\\label{fig:entropy}
\\end{figure}

As shown in Equation~\\eqref{eq:wsr} and Figure~\\ref{fig:entropy}, dynamic entropy routing achieves near-dense citation precision at less than half the memory footprint.

\\section{Conclusion}
Windowed Spectral Routing offers a practical foundation for long-context scientific reading and drafting environments. Future work will explore hardware-fused block-sparse kernels and structured citation graphs.

\\input{appendix}

\\begin{thebibliography}{9}
\\bibitem{vaswani2017} A. Vaswani et al., \\textit{Attention Is All You Need}, NeurIPS, 2017.
\\bibitem{beltagy2020} I. Beltagy, M. E. Peters, and A. Cohan, \\textit{Longformer: The Long-Document Transformer}, arXiv:2004.05150, 2020.
\\end{thebibliography}

\\end{document}
`;

const DEFAULT_APPENDIX_TEX = `% Included from main.tex via \\input{appendix}
\\section*{Appendix A: Hyperparameter Summary}
All experiments use AdamW with $\\beta_1 = 0.9$, $\\beta_2 = 0.95$, weight decay $0.01$, and cosine learning rate decay from $3 \\times 10^{-4}$ over 40,000 warmup-adjusted steps.

\\begin{enumerate}
  \\item Context length: $N = 65{,}536$ tokens.
  \\item Block size: $B = 256$ with 32-token overlap stride.
  \\item Salience routing heads: 16 heads per synthesis layer.
\\end{enumerate}
`;

const DEFAULT_REFS_BIB = `@inproceedings{vaswani2017,
  author    = {Vaswani, Ashish and Shazeer, Noam and Parmar, Niki and Uszkoreit, Jakob},
  title     = {Attention Is All You Need},
  booktitle = {Advances in Neural Information Processing Systems (NeurIPS)},
  year      = {2017}
}

@article{beltagy2020,
  author  = {Beltagy, Iz and Peters, Matthew E. and Cohan, Arman},
  title   = {Longformer: The Long-Document Transformer},
  journal = {arXiv preprint arXiv:2004.05150},
  year    = {2020}
}
`;

export const PAPER_TEMPLATES: PaperTemplate[] = [
  {
    id: 'research-article',
    name: 'Academic Research Paper',
    category: 'Research',
    description: 'Structured scientific article with abstract, equations, theorem, table, figure, and bibliography.',
    mainFile: 'main.tex',
    files: [
      { name: 'main.tex', language: 'latex', content: DEFAULT_RESEARCH_TEX },
      { name: 'appendix.tex', language: 'latex', content: DEFAULT_APPENDIX_TEX },
      { name: 'references.bib', language: 'bib', content: DEFAULT_REFS_BIB },
    ],
  },
  {
    id: 'ieee-conference',
    name: 'IEEE Two-Column Draft',
    category: 'Conference',
    description: 'Concise engineering conference paper formatted with structured evaluation sections.',
    mainFile: 'main.tex',
    files: [
      {
        name: 'main.tex',
        language: 'latex',
        content: `\\documentclass[conference]{IEEEtran}
\\usepackage{amsmath,amssymb}

\\title{Low-Latency Telemetry Compression for Distributed Sensor Meshes}
\\author{Devon Patel \\and Hannah Cho}
\\date{2026}

\\begin{document}
\\maketitle

\\begin{abstract}
We present a lossless delta-entropy codec designed for constrained environmental sensor nodes operating over intermittent LoRaWAN links. Field deployments reduce average airtime by 48\\% with zero packet reconstruction error.
\\end{abstract}

\\section{System Architecture}
Each node maintains a sliding ring buffer of length $W = 128$. Incoming samples $x_t$ are encoded via second-order predictive residuals:
\\begin{equation}
r_t = x_t - 2x_{t-1} + x_{t-2}
\\end{equation}

\\section{Field Evaluation}
Table~\\ref{tab:mesh} summarizes median battery draw across 30 days of continuous coastal deployment.

\\begin{table}[h]
\\centering
\\caption{Power and bandwidth comparison across 24 deployed sensor nodes.}
\\label{tab:mesh}
\\begin{tabular}{lcc}
\\hline
Codec & Payload (bytes) & Battery Draw (mW) \\\\
\\hline
Raw JSON & 184 & 42.3 \\\\
Fixed CBOR & 76 & 28.9 \\\\
Predictive Delta & \\textbf{38} & \\textbf{19.4} \\\\
\\hline
\\end{tabular}
\\end{table}

\\section{Future Work}
Ongoing trials integrate adaptive sampling intervals triggered by atmospheric pressure anomalies.

\\end{document}
`,
      },
    ],
  },
  {
    id: 'lecture-notes',
    name: 'Mathematical Lecture Notes',
    category: 'Notes',
    description: 'Clean notes template with definitions, proofs, derivations, and exercise prompts.',
    mainFile: 'main.tex',
    files: [
      {
        name: 'main.tex',
        language: 'latex',
        content: `\\documentclass[12pt]{article}
\\usepackage{amsmath,amsthm}

\\title{Lecture 7: Spectral Theory of Compact Operators}
\\author{Department of Mathematics}
\\date{Fall Semester 2026}

\\begin{document}
\\maketitle

\\section{Compact Self-Adjoint Operators}
Let $\\mathcal{H}$ be a separable Hilbert space over $\\mathbb{C}$, and let $T : \\mathcal{H} \\to \\mathcal{H}$ be a bounded linear operator.

\\begin{definition}[Compactness]
An operator $T$ is compact if the image of the closed unit ball $B_1(0) \\subset \\mathcal{H}$ has compact closure in the norm topology.
\\end{definition}

\\begin{theorem}[Spectral Theorem]
If $T$ is compact and self-adjoint, then $\\mathcal{H}$ admits an orthonormal basis of eigenvectors of $T$, and the corresponding eigenvalues $\\{\\lambda_n\\}$ are real with $\\lambda_n \\to 0$.
\\end{theorem}

\\begin{proof}
We inductively construct $u_k$ maximizing $|\\langle Tu, u \\rangle|$ over the orthogonal complement $\\mathrm{span}(u_1, \\dots, u_{k-1})^\\perp$. Compactness ensures the supremum is attained in the unit sphere.
\\end{proof}

\\subsection{Rayleigh Quotient}
For any nonzero $x \\in \\mathcal{H}$, the Rayleigh quotient is defined by:
\\begin{equation}
R_T(x) = \\frac{\\langle Tx, x \\rangle}{\\|x\\|^2}
\\end{equation}

\\section{Exercises}
\\begin{enumerate}
  \\item Prove that every finite-rank bounded operator is compact.
  \\item Verify that eigenvalues of distinct magnitude correspond to orthogonal eigenspaces.
\\end{enumerate}

\\end{document}
`,
      },
    ],
  },
  {
    id: 'blank-paper',
    name: 'Blank LaTeX Document',
    category: 'Minimal',
    description: 'Clean minimal starter document ready for drafting from scratch.',
    mainFile: 'main.tex',
    files: [
      {
        name: 'main.tex',
        language: 'latex',
        content: `\\documentclass[11pt]{article}
\\usepackage{amsmath,amssymb}

\\title{Untitled Paper}
\\author{Your Name}
\\date{\\today}

\\begin{document}

\\maketitle

\\begin{abstract}
Write your concise abstract here.
\\end{abstract}

\\section{Introduction}
Begin drafting your paper. Use inline math like $E = mc^2$ or display equations:
\\begin{equation}
\\int_0^\\infty e^{-x^2}\\,dx = \\frac{\\sqrt{\\pi}}{2}
\\end{equation}

\\end{document}
`,
      },
    ],
  },
];

export function createProjectFromTemplate(template: PaperTemplate, customTitle?: string): PaperProject {
  const now = new Date().toISOString();
  const id = `paper-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  const title = customTitle?.trim() || template.name;

  const files: PaperFile[] = template.files.map((f, index) => ({
    id: `${id}-f${index + 1}`,
    name: f.name,
    content: f.content,
    language: f.language,
    updatedAt: now,
  }));

  return {
    id,
    title,
    description: template.description,
    mainFile: template.mainFile,
    files,
    createdAt: now,
    updatedAt: now,
  };
}
