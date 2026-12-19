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

export const transactionFormSchema = z.object({
  kind: z.enum(["expense", "income"]),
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
  categoryId: z.string().optional(),
  transactionDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Tanggal transaksi tidak valid"),
  notes: z.string().max(240, "Catatan maksimal 240 karakter").optional(),
});

export type TransactionFormValues = z.infer<typeof transactionFormSchema>;
