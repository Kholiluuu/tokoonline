import { X } from 'lucide-react';

export function ConfirmModal({
  open,
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  destructive = false,
  loading = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  loading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#172B45]/50 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-modal-title"
    >
      <div className="bg-[#FFFDF8] border border-[#E4DBC8] rounded-md max-w-md w-full p-6 shadow-xl">
        <div className="flex items-start justify-between gap-4">
          <h3
            id="confirm-modal-title"
            className="font-display text-xl font-semibold text-[#172B45] tracking-tight"
          >
            {title}
          </h3>
          <button
            type="button"
            onClick={onCancel}
            className="text-[#64615B] hover:text-[#172B45] transition-colors"
            aria-label="Close dialog"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        <p className="mt-3 text-sm text-[#64615B] leading-relaxed">{description}</p>
        <div className="mt-6 flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onCancel}
            disabled={loading}
            className="px-4 py-2 text-sm font-medium text-[#292929] border border-[#E4DBC8] rounded hover:bg-[#F5EBD7]/60 transition-colors disabled:opacity-50"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={loading}
            className={`px-4 py-2 text-sm font-medium text-[#FFFDF8] rounded transition-colors disabled:opacity-50 ${
              destructive
                ? 'bg-[#A83232] hover:bg-[#8C2828]'
                : 'bg-[#172B45] hover:bg-[#213B5E]'
            }`}
          >
            {loading ? 'Processing...' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
