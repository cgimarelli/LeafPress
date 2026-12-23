import { Cloud, HardDrive, Save, X } from 'lucide-react';
import type { PaperProject, StorageStatus } from '../types';

interface StorageModalProps {
  paper: PaperProject;
  storageStatus: StorageStatus;
  saving: boolean;
  onSaveNow: () => void;
  onClose: () => void;
}

export function StorageModal({
  paper,
  storageStatus,
  saving,
  onSaveNow,
  onClose,
}: StorageModalProps) {
  const isBlob = storageStatus.mode === 'vercel-blob';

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
                    ? 'Papers are stored directly in your connected Vercel Blob store under leafpress/papers/.'
                    : 'No BLOB_READ_WRITE_TOKEN detected in this environment. Papers persist locally in .data/papers.json until deployed to Vercel with Blob attached.'}
                </p>
              </div>
            </div>
          </div>

          <div className="space-y-1.5 text-xs">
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
              Deploying with GitHub &amp; Vercel Blob
            </h3>
            <ol className="text-xs text-[#4F6058] space-y-1.5 list-decimal pl-4 leading-relaxed">
              <li>Push this repository to GitHub and import it into Vercel.</li>
              <li>Open your Vercel project, go to Storage, and connect a Blob store.</li>
              <li>
                Vercel automatically provides <code className="font-code text-[#17211C]">BLOB_READ_WRITE_TOKEN</code> on redeploy, switching this app to cloud storage automatically.
              </li>
            </ol>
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
