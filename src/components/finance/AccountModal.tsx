import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { LoaderCircle, X } from "lucide-react";
import {
  ACCOUNT_TYPES,
  ACCOUNT_TYPE_LABELS,
  accountFormSchema,
  type AccountFormValues,
} from "../../lib/financeSchemas";
import type { LocalAccount } from "../../lib/localStore";

type AccountModalProps = {
  isOpen: boolean;
  editingAccount: LocalAccount | null;
  onClose: () => void;
  onSubmit: (values: AccountFormValues) => Promise<void>;
};

export function AccountModal({
  isOpen,
  editingAccount,
  onClose,
  onSubmit,
}: AccountModalProps) {
  const [submitError, setSubmitError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<AccountFormValues>({
    resolver: zodResolver(accountFormSchema),
    defaultValues: {
      name: "",
      type: "cash",
      openingBalance: 0,
    },
  });

  useEffect(() => {
    if (!isOpen) return;
    setSubmitError(null);
    if (editingAccount) {
      reset({
        name: editingAccount.name,
        type: editingAccount.type,
        openingBalance: Number(editingAccount.opening_balance || 0),
      });
    } else {
      reset({
        name: "",
        type: "bank",
        openingBalance: 0,
      });
    }
  }, [isOpen, editingAccount, reset]);

  if (!isOpen) return null;

  const handleFormSubmit = handleSubmit(async (values) => {
    setSubmitError(null);
    try {
      await onSubmit(values);
      onClose();
    } catch (error) {
      setSubmitError(
        error instanceof Error ? error.message : "Gagal menyimpan dompet.",
      );
    }
  });

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !isSubmitting) onClose();
      }}
    >
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="account-modal-title"
      >
        <div className="modal-heading">
          <div>
            <p className="overline">Dompet</p>
            <h2 id="account-modal-title">
              {editingAccount ? "Ubah dompet" : "Tambah dompet"}
            </h2>
          </div>
          <button
            className="icon-button"
            type="button"
            aria-label="Tutup"
            disabled={isSubmitting}
            onClick={onClose}
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={(event) => void handleFormSubmit(event)} noValidate>
          {submitError && (
            <div className="auth-alert auth-alert--error" role="alert">
              <span>{submitError}</span>
            </div>
          )}

          <div className="form-field">
            <label htmlFor="account-name">Nama dompet</label>
            <input
              id="account-name"
              placeholder="Contoh: BCA Utama"
              aria-invalid={Boolean(errors.name)}
              {...register("name")}
            />
            {errors.name && (
              <p className="auth-field-error" role="alert">
                {errors.name.message}
              </p>
            )}
          </div>

          <div className="form-field">
            <label htmlFor="account-type">Jenis dompet</label>
            <select id="account-type" {...register("type")}>
              {ACCOUNT_TYPES.map((typeKey) => (
                <option key={typeKey} value={typeKey}>
                  {ACCOUNT_TYPE_LABELS[typeKey]}
                </option>
              ))}
            </select>
            {errors.type && (
              <p className="auth-field-error" role="alert">
                {errors.type.message}
              </p>
            )}
          </div>

          <div className="form-field">
            <label htmlFor="account-opening-balance">Saldo awal (IDR)</label>
            <input
              id="account-opening-balance"
              type="number"
              min="0"
              step="1"
              aria-invalid={Boolean(errors.openingBalance)}
              {...register("openingBalance", { valueAsNumber: true })}
            />
            {errors.openingBalance && (
              <p className="auth-field-error" role="alert">
                {errors.openingBalance.message}
              </p>
            )}
          </div>

          <button
            className="submit-button"
            type="submit"
            disabled={isSubmitting}
          >
            {isSubmitting ? (
              <>
                <LoaderCircle size={15} className="spin" aria-hidden="true" />
                <span>Menyimpan...</span>
              </>
            ) : editingAccount ? (
              "Simpan perubahan"
            ) : (
              "Simpan dompet"
            )}
          </button>
        </form>
      </div>
    </div>
  );
}
