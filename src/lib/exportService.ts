import { invoke } from "@tauri-apps/api/core";
import { isNativeApp } from "./localStore";
import type { DashboardTransaction } from "./financeService";
import type {
  LocalAccount,
  LocalBudget,
  LocalCategory,
} from "./localStore";
import type { RecurringRule } from "./recurringService";

export function escapeCsvCell(
  value: string | number | null | undefined,
): string {
  if (value === null || value === undefined) return "";
  let text = String(value);
  // Neutralize spreadsheet formula injection characters (=, +, -, @, tab, CR).
  if (/^[=+\-@\t\r]/.test(text)) {
    text = `'${text}`;
  }
  if (/[",\n\r]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export function buildTransactionsCsv(
  transactions: DashboardTransaction[],
): string {
  const header =
    "Tanggal,Jenis,Nama,Kategori,Dompet Asal,Dompet Tujuan,Jumlah (IDR),Catatan";

  const rows = transactions.map((tx) => {
    const kindLabel =
      tx.type === "income"
        ? "Pemasukan"
        : tx.type === "transfer"
          ? "Transfer"
          : "Pengeluaran";
    return [
      escapeCsvCell(tx.date),
      escapeCsvCell(kindLabel),
      escapeCsvCell(tx.name),
      escapeCsvCell(tx.category),
      escapeCsvCell(tx.accountName),
      escapeCsvCell(tx.type === "transfer" ? (tx.toAccountName ?? "") : ""),
      escapeCsvCell(tx.amount),
      escapeCsvCell(tx.notes ?? ""),
    ].join(",");
  });

  // Prepend UTF-8 BOM so Microsoft Excel parses Indonesian characters cleanly.
  return `\uFEFF${[header, ...rows].join("\n")}\n`;
}

export function buildFullBackupJson(input: {
  userEmail: string;
  displayName: string;
  exportedAt?: string;
  accounts: LocalAccount[];
  categories: LocalCategory[];
  budgets: LocalBudget[];
  transactions: DashboardTransaction[];
  recurringRules?: RecurringRule[];
}): string {
  const exportedAt = input.exportedAt ?? new Date().toISOString();
  const payload: Record<string, unknown> = {
    schemaVersion: 1,
    app: "Arca Money Manager",
    exportedAt,
    profile: {
      email: input.userEmail,
      displayName: input.displayName,
    },
    counts: {
      accounts: input.accounts.length,
      categories: input.categories.length,
      budgets: input.budgets.length,
      transactions: input.transactions.length,
    },
    accounts: input.accounts,
    categories: input.categories,
    budgets: input.budgets,
    transactions: input.transactions,
  };

  if (input.recurringRules !== undefined) {
    payload.recurringRules = input.recurringRules;
  }

  return `${JSON.stringify(payload, null, 2)}\n`;
}

export async function saveExportFile(
  fileName: string,
  mimeType: string,
  contents: string,
): Promise<{ mode: "native" | "web"; fileName: string; savedPath?: string }> {
  if (isNativeApp()) {
    const savedPath = await invoke<string>("export_file", {
      fileName,
      contents,
    });
    return { mode: "native", fileName, savedPath };
  }

  const blob = new Blob([contents], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);

  return { mode: "web", fileName };
}
