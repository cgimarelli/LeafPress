# LeafPress — Overleaf-Style LaTeX Editor

An Overleaf-inspired LaTeX editor with a multi-file workspace, syntax highlighting, live academic preview with KaTeX math rendering, Vercel Blob paper storage, and instant downloads in **PDF**, **LaTeX (`.tex`)**, and **Plain Text (`.txt`)** formats.

## Local Development

```bash
npm install
npm run dev
```

When `BLOB_READ_WRITE_TOKEN` is not set, papers are stored locally in `.data/papers.json` so you can draft, save, reload, and export immediately.

## Deploying to GitHub, Vercel & Vercel Blob

1. **Export to GitHub** and push this repository.
2. **Import into Vercel** from GitHub (`Build Command: npm run build`, `Output Directory: dist`).
3. **Create a Vercel Blob Store** inside your Vercel project (**Storage → Create Database → Blob**) and connect it to your project.
4. Vercel automatically injects `BLOB_READ_WRITE_TOKEN` into your environment variables. Redeploy once, and LeafPress automatically switches from local workspace storage to **Vercel Blob** (`leafpress/papers/<id>.json`).

## Environment Variables

See `.env.example`:

- `BLOB_READ_WRITE_TOKEN` — Server-side read/write token provided by Vercel Blob. Never prefix this variable with `VITE_`.
