import { z } from "zod";

export const ACCOUNT_TYPES = [
  "cash",
  "bank",
  "card",
  "investment",
  "other",
] as const;

export type AccountType = (typeof ACCOUNT_TYPES)[number];

export const ACCOUNT_TYPE_LABELS: Record<AccountType, string> = {
  cash: "Tunai",
  bank: "Rekening Bank",
  card: "Kartu",
  investment: "Investasi",
  other: "Lainnya",
};

export const BUDGET_PERIOD_TYPES = [
  "monthly",
  "weekly",
  "yearly",
  "custom",
] as const;

export type BudgetPeriodType = (typeof BUDGET_PERIOD_TYPES)[number];

export const BUDGET_PERIOD_LABELS: Record<BudgetPeriodType, string> = {
  monthly: "Bulanan",
  weekly: "Mingguan",
  yearly: "Tahunan",
  custom: "Rentang khusus",
};

export const CATEGORY_COLOR_PALETTE = [
  "#3158d4",
  "#2f8e69",
  "#d8684c",
  "#d97706",
  "#7c3aed",
  "#0891b2",
  "#64748b",
  "#be185d",
] as const;

export const accountFormSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Nama dompet wajib diisi")
    .max(60, "Nama dompet maksimal 60 karakter"),
  type: z.enum(ACCOUNT_TYPES),
  openingBalance: z
    .number({ message: "Saldo awal harus berupa angka" })
    .int("Saldo awal harus berupa bilangan bulat")
    .min(0, "Saldo awal tidak boleh negatif"),
});

export type AccountFormValues = z.infer<typeof accountFormSchema>;

export const categoryFormSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Nama kategori wajib diisi")
    .max(50, "Nama kategori maksimal 50 karakter"),
  kind: z.enum(["expense", "income"]),
  color: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/, "Pilih warna kategori yang valid"),
});

export type CategoryFormValues = z.infer<typeof categoryFormSchema>;

export const budgetFormSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, "Nama anggaran wajib diisi")
      .max(80, "Nama anggaran maksimal 80 karakter"),
    categoryId: z.string().optional(),
    amount: z
      .number({ message: "Batas anggaran harus berupa angka" })
      .int("Batas anggaran harus berupa bilangan bulat")
      .min(1, "Batas anggaran minimal Rp 1"),
    periodType: z.enum(BUDGET_PERIOD_TYPES),
    startsAt: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "Tanggal mulai tidak valid"),
    endsAt: z.string().optional(),
  })
  .superRefine((data, ctx) => {
    const trimmedEnd = data.endsAt?.trim() ?? "";
    if (data.periodType === "custom" && !trimmedEnd) {
      ctx.addIssue({
        code: "custom",
        path: ["endsAt"],
        message: "Tanggal selesai wajib diisi untuk rentang khusus",
      });
      return;
    }
    if (trimmedEnd) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmedEnd)) {
        ctx.addIssue({
          code: "custom",
          path: ["endsAt"],
          message: "Tanggal selesai tidak valid",
        });
        return;
      }
      if (trimmedEnd < data.startsAt) {
        ctx.addIssue({
          code: "custom",
          path: ["endsAt"],
          message: "Tanggal selesai tidak boleh sebelum tanggal mulai",
        });
      }
    }
  });

export type BudgetFormValues = z.infer<typeof budgetFormSchema>;

export const transactionFormSchema = z
  .object({
    kind: z.enum(["expense", "income", "transfer"]),
    name: z
      .string()
      .trim()
      .min(1, "Nama transaksi wajib diisi")
      .max(100, "Nama transaksi maksimal 100 karakter"),
    amount: z
      .number({ message: "Jumlah harus berupa angka" })
      .int("Jumlah harus berupa bilangan bulat")
      .min(1, "Jumlah minimal Rp 1"),
    accountId: z.string().min(1, "Pilih dompet"),
    toAccountId: z.string().optional(),
    categoryId: z.string().optional(),
    transactionDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "Tanggal transaksi tidak valid"),
    notes: z.string().max(240, "Catatan maksimal 240 karakter").optional(),
  })
  .superRefine((data, ctx) => {
    if (data.kind === "transfer") {
      const target = data.toAccountId?.trim() ?? "";
      if (!target) {
        ctx.addIssue({
          code: "custom",
          path: ["toAccountId"],
          message: "Pilih dompet tujuan",
        });
      } else if (target === data.accountId) {
        ctx.addIssue({
          code: "custom",
          path: ["toAccountId"],
          message: "Dompet asal dan tujuan harus berbeda",
        });
      }
    }
  });

export type TransactionFormValues = z.infer<typeof transactionFormSchema>;

export const RECURRING_FREQUENCIES = [
  "daily",
  "weekly",
  "monthly",
  "yearly",
] as const;

export type RecurringFrequency = (typeof RECURRING_FREQUENCIES)[number];

export const RECURRING_FREQUENCY_LABELS: Record<RecurringFrequency, string> = {
  daily: "Harian",
  weekly: "Mingguan",
  monthly: "Bulanan",
  yearly: "Tahunan",
};

export const recurringRuleFormSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, "Nama jadwal wajib diisi")
      .max(80, "Nama jadwal maksimal 80 karakter"),
    kind: z.enum(["expense", "income", "transfer"]),
    amount: z
      .number({ message: "Jumlah harus berupa angka" })
      .int("Jumlah harus berupa bilangan bulat")
      .min(1, "Jumlah harus lebih dari 0"),
    accountId: z.string().min(1, "Dompet wajib dipilih"),
    toAccountId: z.string().optional(),
    categoryId: z.string().optional(),
    frequency: z.enum(RECURRING_FREQUENCIES),
    nextRunDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "Tanggal jadwal tidak valid"),
    endDate: z.string().optional(),
    notes: z.string().max(240, "Catatan maksimal 240 karakter").optional(),
  })
  .superRefine((data, ctx) => {
    if (data.kind === "transfer") {
      const target = data.toAccountId?.trim() ?? "";
      if (!target) {
        ctx.addIssue({
          code: "custom",
          path: ["toAccountId"],
          message: "Pilih dompet tujuan",
        });
      } else if (target === data.accountId) {
        ctx.addIssue({
          code: "custom",
          path: ["toAccountId"],
          message: "Dompet asal dan tujuan harus berbeda",
        });
      }
    }

    const trimmedEnd = data.endDate?.trim() ?? "";
    if (trimmedEnd) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmedEnd)) {
        ctx.addIssue({
          code: "custom",
          path: ["endDate"],
          message: "Tanggal selesai tidak valid",
        });
      } else if (trimmedEnd < data.nextRunDate) {
        ctx.addIssue({
          code: "custom",
          path: ["endDate"],
          message: "Tanggal selesai tidak boleh sebelum tanggal jadwal berikutnya",
        });
      }
    }
  });

export type RecurringRuleFormValues = z.infer<typeof recurringRuleFormSchema>;
