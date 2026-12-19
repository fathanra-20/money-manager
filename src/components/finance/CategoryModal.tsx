import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Check, LoaderCircle, X } from "lucide-react";
import {
  CATEGORY_COLOR_PALETTE,
  categoryFormSchema,
  type CategoryFormValues,
} from "../../lib/financeSchemas";
import type { LocalCategory } from "../../lib/localStore";

type CategoryModalProps = {
  isOpen: boolean;
  editingCategory: LocalCategory | null;
  defaultKind?: "expense" | "income";
  onClose: () => void;
  onSubmit: (values: CategoryFormValues) => Promise<void>;
};

export function CategoryModal({
  isOpen,
  editingCategory,
  defaultKind = "expense",
  onClose,
  onSubmit,
}: CategoryModalProps) {
  const [submitError, setSubmitError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    watch,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<CategoryFormValues>({
    resolver: zodResolver(categoryFormSchema),
    defaultValues: {
      name: "",
      kind: defaultKind,
      color: CATEGORY_COLOR_PALETTE[0],
    },
  });

  const selectedColor = watch("color");

  useEffect(() => {
    if (!isOpen) return;
    setSubmitError(null);
    if (editingCategory) {
      reset({
        name: editingCategory.name,
        kind: editingCategory.kind,
        color: editingCategory.color || CATEGORY_COLOR_PALETTE[0],
      });
    } else {
      reset({
        name: "",
        kind: defaultKind,
        color:
          defaultKind === "income"
            ? "#2f8e69"
            : CATEGORY_COLOR_PALETTE[2],
      });
    }
  }, [isOpen, editingCategory, defaultKind, reset]);

  if (!isOpen) return null;

  const handleFormSubmit = handleSubmit(async (values) => {
    setSubmitError(null);
    try {
      await onSubmit(values);
      onClose();
    } catch (error) {
      setSubmitError(
        error instanceof Error ? error.message : "Gagal menyimpan kategori.",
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
        aria-labelledby="category-modal-title"
      >
        <div className="modal-heading">
          <div>
            <p className="overline">Kategori</p>
            <h2 id="category-modal-title">
              {editingCategory ? "Ubah kategori" : "Tambah kategori"}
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

          <fieldset className="type-picker">
            <label>
              <input type="radio" value="expense" {...register("kind")} />
              <span>Pengeluaran</span>
            </label>
            <label>
              <input type="radio" value="income" {...register("kind")} />
              <span>Pemasukan</span>
            </label>
          </fieldset>

          <div className="form-field">
            <label htmlFor="category-name">Nama kategori</label>
            <input
              id="category-name"
              placeholder="Contoh: Kesehatan"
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
            <span>Warna kategori</span>
            <div className="color-picker-grid" role="radiogroup" aria-label="Pilih warna kategori">
              {CATEGORY_COLOR_PALETTE.map((hex) => {
                const isSelected =
                  selectedColor?.toLowerCase() === hex.toLowerCase();
                return (
                  <button
                    key={hex}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    aria-label={`Warna ${hex}`}
                    className={
                      isSelected
                        ? "color-swatch color-swatch--active"
                        : "color-swatch"
                    }
                    style={{ backgroundColor: hex }}
                    onClick={() =>
                      setValue("color", hex, { shouldValidate: true })
                    }
                  >
                    {isSelected && <Check size={14} color="#fff" strokeWidth={2.5} />}
                  </button>
                );
              })}
            </div>
            {errors.color && (
              <p className="auth-field-error" role="alert">
                {errors.color.message}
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
            ) : editingCategory ? (
              "Simpan perubahan"
            ) : (
              "Simpan kategori"
            )}
          </button>
        </form>
      </div>
    </div>
  );
}
