import { useEffect, useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { LoaderCircle, X } from "lucide-react";
import {
  RECURRING_FREQUENCIES,
  RECURRING_FREQUENCY_LABELS,
  recurringRuleFormSchema,
  type RecurringRuleFormValues,
} from "../../lib/financeSchemas";
import { getTodayIsoDate, type RecurringRule } from "../../lib/recurringService";
import type { LocalAccount, LocalCategory } from "../../lib/localStore";

type RecurringModalProps = {
  isOpen: boolean;
  editingRule: RecurringRule | null;
  accounts: LocalAccount[];
  categories: LocalCategory[];
  defaultAccountId?: string;
  onClose: () => void;
  onSubmit: (values: RecurringRuleFormValues) => void | Promise<void>;
};

export function RecurringModal({
  isOpen,
  editingRule,
  accounts,
  categories,
  defaultAccountId,
  onClose,
  onSubmit,
}: RecurringModalProps) {
  const [submitError, setSubmitError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    watch,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<RecurringRuleFormValues>({
    resolver: zodResolver(recurringRuleFormSchema),
    defaultValues: {
      name: "",
      kind: "expense",
      amount: 0,
      accountId: defaultAccountId ?? accounts[0]?.id ?? "",
      toAccountId: accounts[1]?.id ?? "",
      categoryId: "",
      frequency: "monthly",
      nextRunDate: getTodayIsoDate(),
      endDate: "",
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
    if (editingRule) {
      reset({
        name: editingRule.name,
        kind: editingRule.kind,
        amount: editingRule.amount,
        accountId: editingRule.accountId,
        toAccountId: editingRule.toAccountId ?? "",
        categoryId: editingRule.categoryId ?? "",
        frequency: editingRule.frequency,
        nextRunDate: editingRule.nextRunDate,
        endDate: editingRule.endDate ?? "",
        notes: editingRule.notes ?? "",
      });
    } else {
      const startAccount = defaultAccountId ?? accounts[0]?.id ?? "";
      const altAccount =
        accounts.find((account) => account.id !== startAccount)?.id ?? "";
      reset({
        name: "",
        kind: "expense",
        amount: undefined as unknown as number,
        accountId: startAccount,
        toAccountId: altAccount,
        categoryId: "",
        frequency: "monthly",
        nextRunDate: getTodayIsoDate(),
        endDate: "",
        notes: "",
      });
    }
  }, [isOpen, editingRule, defaultAccountId, accounts, reset]);

  useEffect(() => {
    if (!selectedCategoryId) return;
    const stillValid = availableCategories.some(
      (item) => item.id === selectedCategoryId,
    );
    if (!stillValid) {
      setValue("categoryId", "");
    }
  }, [availableCategories, selectedCategoryId, setValue]);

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
        error instanceof Error
          ? error.message
          : "Gagal menyimpan jadwal berulang.",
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
        aria-labelledby="recurring-modal-title"
      >
        <div className="modal-heading">
          <div>
            <p className="overline">Jadwal otomatis</p>
            <h2 id="recurring-modal-title">
              {editingRule
                ? "Ubah jadwal berulang"
                : "Tambah jadwal berulang"}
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
              Tambahkan minimal dua dompet terlebih dahulu untuk membuat jadwal
              transfer rutin.
            </div>
          )}

          <div className="form-field">
            <label htmlFor="rec-name">Nama jadwal</label>
            <input
              id="rec-name"
              placeholder="Contoh: Gaji bulanan atau Langganan internet"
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
              <label htmlFor="rec-amount">Jumlah (IDR)</label>
              <input
                id="rec-amount"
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
              <label htmlFor="rec-frequency">Frekuensi</label>
              <select id="rec-frequency" {...register("frequency")}>
                {RECURRING_FREQUENCIES.map((freq) => (
                  <option key={freq} value={freq}>
                    {RECURRING_FREQUENCY_LABELS[freq]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="form-row-two">
            <div className="form-field">
              <label htmlFor="rec-next-date">Tanggal berikutnya</label>
              <input
                id="rec-next-date"
                type="date"
                aria-invalid={Boolean(errors.nextRunDate)}
                {...register("nextRunDate")}
              />
              {errors.nextRunDate && (
                <p className="auth-field-error" role="alert">
                  {errors.nextRunDate.message}
                </p>
              )}
            </div>

            <div className="form-field">
              <label htmlFor="rec-end-date">Berakhir pada (opsional)</label>
              <input
                id="rec-end-date"
                type="date"
                aria-invalid={Boolean(errors.endDate)}
                {...register("endDate")}
              />
              {errors.endDate && (
                <p className="auth-field-error" role="alert">
                  {errors.endDate.message}
                </p>
              )}
            </div>
          </div>

          <div className="form-row-two">
            <div className="form-field">
              <label htmlFor="rec-account">
                {selectedKind === "transfer" ? "Dari dompet" : "Dompet"}
              </label>
              <select
                id="rec-account"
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
                <label htmlFor="rec-to-account">Ke dompet</label>
                <select
                  id="rec-to-account"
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
                <label htmlFor="rec-category">Kategori</label>
                <select id="rec-category" {...register("categoryId")}>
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
            <label htmlFor="rec-notes">Catatan (opsional)</label>
            <input
              id="rec-notes"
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
            ) : editingRule ? (
              "Simpan perubahan"
            ) : (
              "Simpan jadwal"
            )}
          </button>
        </form>
      </div>
    </div>
  );
}
