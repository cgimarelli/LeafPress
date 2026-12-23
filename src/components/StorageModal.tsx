import { useEffect } from 'react';
import { Cloud, HardDrive, RefreshCw, Save, X } from 'lucide-react';
import type { PaperProject, StorageStatus } from '../types';

interface StorageModalProps {
  paper: PaperProject;
  storageStatus: StorageStatus;
  saving: boolean;
  saveError?: string | null;
  checkingStatus?: boolean;
  onRefreshStatus: () => void | Promise<void>;
  onSaveNow: () => void;
  onClose: () => void;
}

export function StorageModal({
  paper,
  storageStatus,
  saving,
  saveError = null,
  checkingStatus = false,
  onRefreshStatus,
  onSaveNow,
  onClose,
}: StorageModalProps) {
  const isBlob = storageStatus.mode === 'vercel-blob';
  const environment = storageStatus.environment || 'local';
  const isVercel = environment !== 'local';

  useEffect(() => {
    void onRefreshStatus();
  }, [onRefreshStatus]);

  return (
    <div
      className="fixed inset-0 z-50 bg-[#121A16]/50 backdrop-blur-[1px] flex items-center justify-center p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="storage-modal-title"
        className="w-full max-w-lg bg-white rounded-lg border border-[#D4DAD6] shadow-xl overflow-hidden"
      >
        <div className="px-6 py-4 border-b border-[#E3E7E4] flex items-center justify-between gap-4">
          <h2 id="storage-modal-title" className="text-lg font-semibold text-[#17211C]">
            Storage &amp; Vercel Blob
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close storage dialog"
            className="p-2 text-[#5E6F67] hover:text-[#17211C] hover:bg-[#F2F4F3] rounded-md cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {saveError && (
            <div
              role="alert"
              className="p-3 rounded-md bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#991B1B] leading-relaxed break-words"
            >
              <strong className="font-semibold block mb-0.5">Last save error</strong>
              {saveError}
            </div>
          )}
          <div className="flex items-start justify-between gap-4 pb-5 border-b border-[#E8ECE9]">
            <div className="flex items-start gap-3">
              {isBlob ? (
                <Cloud className="w-5 h-5 text-[#5B3BA8] shrink-0 mt-0.5" aria-hidden="true" />
              ) : (
                <HardDrive className="w-5 h-5 text-[#4F6058] shrink-0 mt-0.5" aria-hidden="true" />
              )}
              <div>
                <p className="text-sm font-semibold text-[#17211C]">
                  {isBlob ? 'Vercel Blob Connected' : 'Local Workspace Storage Active'}
                </p>
                <p className="text-xs text-[#5E6F67] mt-1 leading-relaxed">
                  {isBlob
                    ? `Papers are stored directly in your connected Vercel Blob store under leafpress/papers/.`
                    : isVercel
                    ? `No BLOB_STORE_ID (OIDC) or BLOB_READ_WRITE_TOKEN was found in this Vercel ${environment} deployment.`
                    : 'No BLOB_STORE_ID or BLOB_READ_WRITE_TOKEN detected in this environment. Papers persist locally in .data/papers.json until deployed to Vercel with Blob attached.'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void onRefreshStatus()}
              disabled={checkingStatus}
              className="shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#3B4A43] border border-[#D4DAD6] hover:bg-[#F2F4F3] disabled:opacity-60 rounded-md cursor-pointer"
              title="Recheck storage connection status"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${checkingStatus ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              {checkingStatus ? 'Checking' : 'Recheck'}
            </button>
          </div>

          <div className="space-y-1.5 text-xs">
            <div className="flex items-center justify-between py-1">
              <span className="text-[#5E6F67]">Environment</span>
              <span className="font-code text-[#17211C]">{environment}</span>
            </div>
            {isBlob && (
              <>
                <div className="flex items-center justify-between py-1">
                  <span className="text-[#5E6F67]">Auth mode</span>
                  <span className="font-code text-[#17211C]">
                    {storageStatus.authMode === 'oidc' ? 'Vercel OIDC' : 'Read-write token'}
                  </span>
                </div>
                <div className="flex items-center justify-between py-1">
                  <span className="text-[#5E6F67]">
                    {storageStatus.authMode === 'oidc' ? 'Store ID variable' : 'Token variable'}
                  </span>
                  <span className="font-code text-[#17211C]">
                    {storageStatus.tokenEnvVar ||
                      (storageStatus.authMode === 'oidc'
                        ? 'BLOB_STORE_ID'
                        : 'BLOB_READ_WRITE_TOKEN')}
                  </span>
                </div>
              </>
            )}
            <div className="flex items-center justify-between py-1">
              <span className="text-[#5E6F67]">Active paper ID</span>
              <span className="font-code text-[#17211C]">{paper.id}</span>
            </div>
            <div className="flex items-center justify-between py-1">
              <span className="text-[#5E6F67]">Blob path</span>
              <span className="font-code text-[#17211C] truncate max-w-[260px]">
                leafpress/papers/{paper.id}.json
              </span>
            </div>
            <div className="flex items-center justify-between py-1">
              <span className="text-[#5E6F67]">Files in snapshot</span>
              <span className="tabular-nums text-[#17211C]">{paper.files.length}</span>
            </div>
          </div>

          <div className="pt-4 border-t border-[#E8ECE9]">
            <h3 className="text-xs font-semibold text-[#17211C] mb-2">
              {isBlob
                ? 'Cloud Storage Active'
                : isVercel
                ? 'Finish Connecting Vercel Blob'
                : 'Deploying with GitHub & Vercel Blob'}
            </h3>
            {isBlob ? (
              <p className="text-xs text-[#4F6058] leading-relaxed">
                Every saved snapshot writes directly to your Vercel Blob store as{' '}
                <code className="font-code text-[#17211C]">leafpress/papers/{paper.id}.json</code>.
                In the Vercel Blob dashboard, open the <strong>leafpress</strong> folder &rarr;{' '}
                <strong>papers</strong> to view saved snapshots.
              </p>
            ) : isVercel ? (
              <ol className="text-xs text-[#4F6058] space-y-1.5 list-decimal pl-4 leading-relaxed">
                <li>
                  In Vercel <strong>Storage</strong>, verify your Blob store is connected to this project and checked for <strong>Production</strong>.
                </li>
                <li>
                  In <strong>Settings &rarr; Environment Variables</strong>, confirm{' '}
                  <code className="font-code text-[#17211C]">BLOB_STORE_ID</code> (OIDC) or{' '}
                  <code className="font-code text-[#17211C]">BLOB_READ_WRITE_TOKEN</code> is scoped to <strong>Production</strong>.
                </li>
                <li>
                  Trigger a fresh <strong>Redeploy</strong> from the <strong>Deployments</strong> tab so Vercel injects the token into the new build.
                </li>
              </ol>
            ) : (
              <ol className="text-xs text-[#4F6058] space-y-1.5 list-decimal pl-4 leading-relaxed">
                <li>Push this repository to GitHub and import it into Vercel.</li>
                <li>Open your Vercel project, go to Storage, and connect a Blob store for Production.</li>
                <li>
                  Redeploy your project so Vercel injects{' '}
                  <code className="font-code text-[#17211C]">BLOB_READ_WRITE_TOKEN</code> (custom prefixes are also auto-detected).
                </li>
              </ol>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 text-xs font-medium text-[#3B4A43] hover:bg-[#F1F4F2] rounded-md cursor-pointer"
            >
              Close
            </button>
            <button
              type="button"
              onClick={onSaveNow}
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#5B3BA8] hover:bg-[#4A2E8C] disabled:opacity-60 rounded-md cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" aria-hidden="true" />
              {saving ? 'Saving...' : 'Save Snapshot Now'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
