export interface PaperFile {
  id: string;
  name: string;
  content: string;
  language: 'latex' | 'bib' | 'text' | 'image' | 'binary';
  encoding?: 'utf8' | 'base64';
  mimeType?: string;
  sizeBytes?: number;
  storageKey?: string;
  assetUrl?: string;
  updatedAt: string;
}

export interface PaperProject {
  id: string;
  title: string;
  description: string;
  mainFile: string;
  files: PaperFile[];
  folders?: string[];
  createdAt: string;
  updatedAt: string;
  storageKey?: string;
  blobUrl?: string;
}

export interface PaperSummary {
  id: string;
  title: string;
  description: string;
  mainFile: string;
  fileCount: number;
  wordCount: number;
  createdAt: string;
  updatedAt: string;
  blobUrl?: string;
}

export interface StorageStatus {
  mode: 'vercel-blob' | 'local';
  configured: boolean;
  label: string;
  tokenEnvVar?: string;
  authMode?: 'oidc' | 'token';
  environment?: string;
}

export interface DiagnosticItem {
  severity: 'error' | 'warning' | 'info';
  line: number;
  message: string;
  file?: string;
}

export interface OutlineItem {
  id: string;
  level: 1 | 2 | 3;
  number: string;
  title: string;
  line: number;
}

export interface DocumentStats {
  words: number;
  characters: number;
  lines: number;
  sections: number;
  equations: number;
  citations: number;
  figures: number;
  tables: number;
}
