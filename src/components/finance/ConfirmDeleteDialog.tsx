import { AlertTriangle, LoaderCircle, X } from "lucide-react";

type ConfirmDeleteDialogProps = {
  isOpen: boolean;
  title: string;
  description: string;
  warning?: string;
  confirmLabel?: string;
  isDeleting: boolean;
  error: string | null;
  onCancel: () => void;
  onConfirm: () => void;
};

export function ConfirmDeleteDialog({
  isOpen,
  title,
  description,
  warning,
  confirmLabel = "Hapus",
  isDeleting,
  error,
  onCancel,
  onConfirm,
}: ConfirmDeleteDialogProps) {
  if (!isOpen) return null;

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !isDeleting) {
          onCancel();
        }
      }}
    >
      <div
        className="modal modal--compact"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-delete-title"
        aria-describedby="confirm-delete-desc"
      >
        <div className="modal-heading">
          <div className="confirm-heading">
            <span className="confirm-icon" aria-hidden="true">
              <AlertTriangle size={20} />
            </span>
            <h2 id="confirm-delete-title">{title}</h2>
          </div>
          <button
            className="icon-button"
            type="button"
            aria-label="Tutup"
            disabled={isDeleting}
            onClick={onCancel}
          >
            <X size={18} />
          </button>
        </div>

        <p className="confirm-description" id="confirm-delete-desc">
          {description}
        </p>
        {warning && <p className="confirm-warning">{warning}</p>}

        {error && (
          <div className="auth-alert auth-alert--error" role="alert">
            <span>{error}</span>
          </div>
        )}

        <div className="confirm-actions">
          <button
            type="button"
            className="auth-secondary-button"
            disabled={isDeleting}
            onClick={onCancel}
          >
            Batal
          </button>
          <button
            type="button"
            className="danger-button"
            disabled={isDeleting}
            onClick={onConfirm}
          >
            {isDeleting ? (
              <>
                <LoaderCircle size={15} className="spin" aria-hidden="true" />
                <span>Menghapus...</span>
              </>
            ) : (
              confirmLabel
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
