import { useEffect, useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { LoaderCircle, X } from "lucide-react";
import {
  transactionFormSchema,
  type TransactionFormValues,
} from "../../lib/financeSchemas";
import type { LocalAccount, LocalCategory } from "../../lib/localStore";
import type { DashboardTransaction } from "../../lib/financeService";

type TransactionModalProps = {
  isOpen: boolean;
  editingTransaction: DashboardTransaction | null;
  accounts: LocalAccount[];
  categories: LocalCategory[];
  defaultAccountId?: string;
  onClose: () => void;
  onSubmit: (values: TransactionFormValues) => Promise<void>;
};

function todayDateString(): string {
  return new Date().toISOString().slice(0, 10);
}

export function TransactionModal({
  isOpen,
  editingTransaction,
  accounts,
  categories,
  defaultAccountId,
  onClose,
  onSubmit,
}: TransactionModalProps) {
  const [submitError, setSubmitError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    watch,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<TransactionFormValues>({
    resolver: zodResolver(transactionFormSchema),
    defaultValues: {
      kind: "expense",
      name: "",
      amount: 0,
      accountId: defaultAccountId ?? accounts[0]?.id ?? "",
      toAccountId: accounts[1]?.id ?? "",
      categoryId: "",
      transactionDate: todayDateString(),
      notes: "",
    },
  });

  const selectedKind = watch("kind");
  const selectedAccountId = watch("accountId");
  const selectedToAccountId = watch("toAccountId");
  const selectedCategoryId = watch("categoryId");

  const availableCategories = useMemo(
    () =>
      selectedKind === "transfer"
        ? []
        : categories.filter((item) => item.kind === selectedKind),
    [categories, selectedKind],
  );

  const destinationAccounts = useMemo(
    () => accounts.filter((account) => account.id !== selectedAccountId),
    [accounts, selectedAccountId],
  );

  useEffect(() => {
    if (!isOpen) return;
    setSubmitError(null);
    if (editingTransaction) {
      reset({
        kind: editingTransaction.type,
        name: editingTransaction.name,
        amount: editingTransaction.amount,
        accountId: editingTransaction.accountId,
        toAccountId: editingTransaction.toAccountId ?? "",
        categoryId: editingTransaction.categoryId ?? "",
        transactionDate: editingTransaction.date,
        notes: editingTransaction.notes ?? "",
      });
    } else {
      const startAccount = defaultAccountId ?? accounts[0]?.id ?? "";
      const altAccount =
        accounts.find((account) => account.id !== startAccount)?.id ?? "";
      reset({
        kind: "expense",
        name: "",
        amount: undefined as unknown as number,
        accountId: startAccount,
        toAccountId: altAccount,
        categoryId: "",
        transactionDate: todayDateString(),
        notes: "",
      });
    }
  }, [isOpen, editingTransaction, defaultAccountId, accounts, reset]);

  // Reset selected category if user switches transaction kind to an incompatible type.
  useEffect(() => {
    if (!selectedCategoryId) return;
    const stillValid = availableCategories.some(
      (item) => item.id === selectedCategoryId,
    );
    if (!stillValid) {
      setValue("categoryId", "");
    }
  }, [availableCategories, selectedCategoryId, setValue]);

  // Ensure destination account is different from source when switching to transfer.
  useEffect(() => {
    if (selectedKind !== "transfer") return;
    if (
      destinationAccounts.length > 0 &&
      (!selectedToAccountId || selectedToAccountId === selectedAccountId)
    ) {
      setValue("toAccountId", destinationAccounts[0].id);
    }
  }, [
    selectedKind,
    selectedAccountId,
    selectedToAccountId,
    destinationAccounts,
    setValue,
  ]);

  if (!isOpen) return null;

  const isTransferBlocked = selectedKind === "transfer" && accounts.length < 2;

  const handleFormSubmit = handleSubmit(async (values) => {
    setSubmitError(null);
    try {
      await onSubmit(values);
      onClose();
    } catch (error) {
      setSubmitError(
        error instanceof Error ? error.message : "Gagal menyimpan transaksi.",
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
        aria-labelledby="tx-modal-title"
      >
        <div className="modal-heading">
          <div>
            <p className="overline">Catatan transaksi</p>
            <h2 id="tx-modal-title">
              {editingTransaction ? "Ubah transaksi" : "Tambah transaksi"}
            </h2>
          </div>
          <button
            className="icon-button"
            aria-label="Tutup"
            type="button"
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

          <fieldset className="type-picker type-picker--three">
            <label>
              <input type="radio" value="expense" {...register("kind")} />
              <span>Pengeluaran</span>
            </label>
            <label>
              <input type="radio" value="income" {...register("kind")} />
              <span>Pemasukan</span>
            </label>
            <label>
              <input type="radio" value="transfer" {...register("kind")} />
              <span>Transfer</span>
            </label>
          </fieldset>

          {isTransferBlocked && (
            <div className="auth-alert auth-alert--warning" role="alert">
              Tambahkan minimal dua dompet terlebih dahulu untuk mencatat
              transfer antar-dompet.
            </div>
          )}

          <div className="form-field">
            <label htmlFor="tx-name">Nama transaksi</label>
            <input
              id="tx-name"
              placeholder={
                selectedKind === "transfer"
                  ? "Contoh: Pindah saldo ke tabungan"
                  : "Contoh: Belanja mingguan"
              }
              aria-invalid={Boolean(errors.name)}
              {...register("name")}
            />
            {errors.name && (
              <p className="auth-field-error" role="alert">
                {errors.name.message}
              </p>
            )}
          </div>

          <div className="form-row-two">
            <div className="form-field">
              <label htmlFor="tx-amount">Jumlah (IDR)</label>
              <input
                id="tx-amount"
                type="number"
                min="1"
                step="1"
                placeholder="0"
                aria-invalid={Boolean(errors.amount)}
                {...register("amount", { valueAsNumber: true })}
              />
              {errors.amount && (
                <p className="auth-field-error" role="alert">
                  {errors.amount.message}
                </p>
              )}
            </div>

            <div className="form-field">
              <label htmlFor="tx-date">Tanggal</label>
              <input
                id="tx-date"
                type="date"
                aria-invalid={Boolean(errors.transactionDate)}
                {...register("transactionDate")}
              />
              {errors.transactionDate && (
                <p className="auth-field-error" role="alert">
                  {errors.transactionDate.message}
                </p>
              )}
            </div>
          </div>

          <div className="form-row-two">
            <div className="form-field">
              <label htmlFor="tx-account">
                {selectedKind === "transfer" ? "Dari dompet" : "Dompet"}
              </label>
              <select
                id="tx-account"
                aria-invalid={Boolean(errors.accountId)}
                {...register("accountId")}
              >
                {accounts.map((account) => (
                  <option key={account.id} value={account.id}>
                    {account.name}
                  </option>
                ))}
              </select>
              {errors.accountId && (
                <p className="auth-field-error" role="alert">
                  {errors.accountId.message}
                </p>
              )}
            </div>

            {selectedKind === "transfer" ? (
              <div className="form-field">
                <label htmlFor="tx-to-account">Ke dompet</label>
                <select
                  id="tx-to-account"
                  aria-invalid={Boolean(errors.toAccountId)}
                  disabled={destinationAccounts.length === 0}
                  {...register("toAccountId")}
                >
                  {destinationAccounts.map((account) => (
                    <option key={account.id} value={account.id}>
                      {account.name}
                    </option>
                  ))}
                </select>
                {errors.toAccountId && (
                  <p className="auth-field-error" role="alert">
                    {errors.toAccountId.message}
                  </p>
                )}
              </div>
            ) : (
              <div className="form-field">
                <label htmlFor="tx-category">Kategori</label>
                <select id="tx-category" {...register("categoryId")}>
                  <option value="">Tanpa kategori</option>
                  {availableCategories.map((category) => (
                    <option key={category.id} value={category.id}>
                      {category.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div className="form-field">
            <label htmlFor="tx-notes">Catatan (opsional)</label>
            <input
              id="tx-notes"
              placeholder="Tambahkan keterangan singkat"
              aria-invalid={Boolean(errors.notes)}
              {...register("notes")}
            />
            {errors.notes && (
              <p className="auth-field-error" role="alert">
                {errors.notes.message}
              </p>
            )}
          </div>

          <button
            className="submit-button"
            type="submit"
            disabled={isSubmitting || accounts.length === 0 || isTransferBlocked}
          >
            {isSubmitting ? (
              <>
                <LoaderCircle size={15} className="spin" aria-hidden="true" />
                <span>Menyimpan...</span>
              </>
            ) : editingTransaction ? (
              "Simpan perubahan"
            ) : (
              "Simpan transaksi"
            )}
          </button>
        </form>
      </div>
    </div>
  );
}
