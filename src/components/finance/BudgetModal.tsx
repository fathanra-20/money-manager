import { useEffect, useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { LoaderCircle, X } from "lucide-react";
import {
  BUDGET_PERIOD_LABELS,
  BUDGET_PERIOD_TYPES,
  budgetFormSchema,
  type BudgetFormValues,
  type BudgetPeriodType,
} from "../../lib/financeSchemas";
import type { LocalBudget, LocalCategory } from "../../lib/localStore";

type BudgetModalProps = {
  isOpen: boolean;
  editingBudget: LocalBudget | null;
  categories: LocalCategory[];
  onClose: () => void;
  onSubmit: (values: BudgetFormValues) => Promise<void>;
};

function formatDateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function defaultStartDateForPeriod(periodType: BudgetPeriodType): string {
  const now = new Date();
  if (periodType === "monthly") {
    return formatDateKey(new Date(now.getFullYear(), now.getMonth(), 1));
  }
  if (periodType === "weekly") {
    const dayOfWeek = now.getDay();
    const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
    return formatDateKey(
      new Date(now.getFullYear(), now.getMonth(), now.getDate() + diffToMonday),
    );
  }
  if (periodType === "yearly") {
    return `${now.getFullYear()}-01-01`;
  }
  return formatDateKey(now);
}

export function BudgetModal({
  isOpen,
  editingBudget,
  categories,
  onClose,
  onSubmit,
}: BudgetModalProps) {
  const [submitError, setSubmitError] = useState<string | null>(null);

  const expenseCategories = useMemo(
    () => categories.filter((item) => item.kind === "expense"),
    [categories],
  );

  const {
    register,
    handleSubmit,
    reset,
    watch,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<BudgetFormValues>({
    resolver: zodResolver(budgetFormSchema),
    defaultValues: {
      name: "",
      categoryId: "",
      amount: undefined as unknown as number,
      periodType: "monthly",
      startsAt: defaultStartDateForPeriod("monthly"),
      endsAt: "",
    },
  });

  const periodType = watch("periodType");

  useEffect(() => {
    if (!isOpen) return;
    setSubmitError(null);
    if (editingBudget) {
      reset({
        name: editingBudget.name,
        categoryId: editingBudget.category_id ?? "",
        amount: Number(editingBudget.amount),
        periodType: editingBudget.period_type,
        startsAt: editingBudget.starts_at,
        endsAt: editingBudget.ends_at ?? "",
      });
    } else {
      reset({
        name: "",
        categoryId: "",
        amount: undefined as unknown as number,
        periodType: "monthly",
        startsAt: defaultStartDateForPeriod("monthly"),
        endsAt: "",
      });
    }
  }, [isOpen, editingBudget, reset]);

  if (!isOpen) return null;

  const handleFormSubmit = handleSubmit(async (values) => {
    setSubmitError(null);
    try {
      await onSubmit(values);
      onClose();
    } catch (error) {
      setSubmitError(
        error instanceof Error ? error.message : "Gagal menyimpan anggaran.",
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
        aria-labelledby="budget-modal-title"
      >
        <div className="modal-heading">
          <div>
            <p className="overline">Anggaran</p>
            <h2 id="budget-modal-title">
              {editingBudget ? "Ubah anggaran" : "Tambah anggaran"}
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
            <label htmlFor="budget-name">Nama anggaran</label>
            <input
              id="budget-name"
              placeholder="Contoh: Makan & Minum Bulanan"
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
            <label htmlFor="budget-category">Kategori pengeluaran</label>
            <select id="budget-category" {...register("categoryId")}>
              <option value="">Semua pengeluaran (Total)</option>
              {expenseCategories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </select>
          </div>

          <div className="form-row-two">
            <div className="form-field">
              <label htmlFor="budget-amount">Batas anggaran (IDR)</label>
              <input
                id="budget-amount"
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
              <label htmlFor="budget-period">Periode</label>
              <select
                id="budget-period"
                {...register("periodType", {
                  onChange: (event) => {
                    if (!editingBudget) {
                      setValue(
                        "startsAt",
                        defaultStartDateForPeriod(
                          event.target.value as BudgetPeriodType,
                        ),
                      );
                    }
                  },
                })}
              >
                {BUDGET_PERIOD_TYPES.map((typeKey) => (
                  <option key={typeKey} value={typeKey}>
                    {BUDGET_PERIOD_LABELS[typeKey]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="form-row-two">
            <div className="form-field">
              <label htmlFor="budget-starts-at">Tanggal mulai</label>
              <input
                id="budget-starts-at"
                type="date"
                aria-invalid={Boolean(errors.startsAt)}
                {...register("startsAt")}
              />
              {errors.startsAt && (
                <p className="auth-field-error" role="alert">
                  {errors.startsAt.message}
                </p>
              )}
            </div>

            <div className="form-field">
              <label htmlFor="budget-ends-at">
                Tanggal selesai{periodType === "custom" ? " *" : " (opsional)"}
              </label>
              <input
                id="budget-ends-at"
                type="date"
                aria-invalid={Boolean(errors.endsAt)}
                {...register("endsAt")}
              />
              {errors.endsAt && (
                <p className="auth-field-error" role="alert">
                  {errors.endsAt.message}
                </p>
              )}
            </div>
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
            ) : editingBudget ? (
              "Simpan perubahan"
            ) : (
              "Simpan anggaran"
            )}
          </button>
        </form>
      </div>
    </div>
  );
}
