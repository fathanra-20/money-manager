import {
  createFinanceAccount,
  createFinanceBudget,
  createFinanceCategory,
  createFinanceTransaction,
  type DashboardTransaction,
} from "./financeService";
import type {
  AccountType,
  BudgetPeriodType,
  RecurringFrequency,
  TransactionFormValues,
} from "./financeSchemas";
import {
  buildTransactionSignature,
  saveRecurringRules,
  type RecurringRule,
} from "./recurringService";
import type { LocalAccount, LocalBudget, LocalCategory } from "./localStore";

const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const VALID_ACCOUNT_TYPES = new Set<AccountType>([
  "cash",
  "bank",
  "card",
  "investment",
  "other",
]);
const VALID_BUDGET_PERIODS = new Set<BudgetPeriodType>([
  "weekly",
  "monthly",
  "yearly",
  "custom",
]);
const VALID_FREQUENCIES = new Set<RecurringFrequency>([
  "daily",
  "weekly",
  "monthly",
  "yearly",
]);

export type CsvImportRowPreview = {
  rowNumber: number;
  status: "ready" | "duplicate" | "invalid";
  reason?: string;
  values?: TransactionFormValues;
};

export type CsvImportPreview = {
  ok: boolean;
  error?: string;
  totalRows: number;
  readyCount: number;
  duplicateCount: number;
  invalidCount: number;
  rows: CsvImportRowPreview[];
};

export type CsvImportExecutionResult = {
  importedCount: number;
  failedCount: number;
};

type BackupEntityCounts = {
  ready: number;
  duplicate: number;
};

type ParsedBackupPayload = {
  accounts: Record<string, unknown>[];
  categories: Record<string, unknown>[];
  budgets: Record<string, unknown>[];
  transactions: Record<string, unknown>[];
  recurringRules: Record<string, unknown>[];
};

export type JsonBackupPreview = {
  ok: boolean;
  error?: string;
  exportedAt?: string;
  counts?: {
    accounts: BackupEntityCounts;
    categories: BackupEntityCounts;
    budgets: BackupEntityCounts;
    transactions: BackupEntityCounts;
    recurringRules: BackupEntityCounts;
  };
  readyTotal?: number;
  duplicateTotal?: number;
  parsed?: ParsedBackupPayload;
};

export type JsonBackupExecutionResult = {
  accountsCreated: number;
  categoriesCreated: number;
  budgetsCreated: number;
  transactionsCreated: number;
  recurringCreated: number;
  skippedDuplicates: number;
  failedCount: number;
};

export function parseCsvText(text: string): string[][] {
  const cleaned = text.startsWith("\uFEFF") ? text.slice(1) : text;
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;

  for (let i = 0; i < cleaned.length; i += 1) {
    const ch = cleaned[i];
    if (inQuotes) {
      if (ch === '"') {
        if (cleaned[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n") {
      row.push(cell);
      cell = "";
      if (row.some((value) => value.trim().length > 0)) {
        rows.push(row);
      }
      row = [];
    } else if (ch === "\r") {
      if (cleaned[i + 1] === "\n") {
        i += 1;
      }
      row.push(cell);
      cell = "";
      if (row.some((value) => value.trim().length > 0)) {
        rows.push(row);
      }
      row = [];
    } else {
      cell += ch;
    }
  }

  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    if (row.some((value) => value.trim().length > 0)) {
      rows.push(row);
    }
  }

  return rows;
}

export function unescapeExportedCell(value: string): string {
  // Reverse leading single-quote neutralization inserted by escapeCsvCell.
  if (/^'[=+\-@\t\r]/.test(value)) {
    return value.slice(1);
  }
  return value;
}

export function parseIndonesianAmount(raw: string): number | null {
  const trimmed = unescapeExportedCell(raw).trim();
  if (!trimmed) return null;

  let normalized = trimmed
    .replace(/rp\.?/gi, "")
    .replace(/idr/gi, "")
    .replace(/\s+/g, "");

  if (!normalized) return null;

  if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(normalized)) {
    normalized = normalized.replace(/\./g, "").replace(",", ".");
  } else if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(normalized)) {
    normalized = normalized.replace(/,/g, "");
  } else {
    normalized = normalized.replace(/,/g, ".");
  }

  const parsed = Number(normalized);
  if (!Number.isFinite(parsed) || parsed <= 0) return null;
  const rounded = Math.round(parsed);
  return rounded > 0 ? rounded : null;
}

function normalizeHeader(header: string): string {
  return unescapeExportedCell(header).trim().toLowerCase().replace(/\s+/g, " ");
}

function findColumnIndex(headers: string[], aliases: string[]): number {
  for (const alias of aliases) {
    const idx = headers.indexOf(alias);
    if (idx !== -1) return idx;
  }
  return -1;
}

function parseTransactionKind(raw: string): "expense" | "income" | "transfer" | null {
  const value = unescapeExportedCell(raw).trim().toLowerCase();
  if (!value) return "expense";
  if (value === "pemasukan" || value === "income" || value === "masuk") {
    return "income";
  }
  if (value === "pengeluaran" || value === "expense" || value === "keluar") {
    return "expense";
  }
  if (value === "transfer" || value === "pindah saldo") {
    return "transfer";
  }
  return null;
}

export function previewCsvTransactionsImport(
  csvText: string,
  context: {
    accounts: LocalAccount[];
    categories: LocalCategory[];
    existingTransactions: DashboardTransaction[];
    fallbackAccountId?: string;
  },
): CsvImportPreview {
  const matrix = parseCsvText(csvText);
  if (matrix.length < 2) {
    return {
      ok: false,
      error: "Berkas CSV kosong atau belum memiliki baris data transaksi.",
      totalRows: 0,
      readyCount: 0,
      duplicateCount: 0,
      invalidCount: 0,
      rows: [],
    };
  }

  const headers = matrix[0].map(normalizeHeader);
  const dateIdx = findColumnIndex(headers, ["tanggal", "date", "transaction_date"]);
  const kindIdx = findColumnIndex(headers, ["jenis", "type", "kind"]);
  const nameIdx = findColumnIndex(headers, ["nama", "name", "description", "deskripsi"]);
  const categoryIdx = findColumnIndex(headers, ["kategori", "category"]);
  const accountIdx = findColumnIndex(headers, [
    "dompet asal",
    "dompet",
    "account",
    "wallet",
  ]);
  const toAccountIdx = findColumnIndex(headers, [
    "dompet tujuan",
    "to_account",
    "destination",
    "tujuan",
  ]);
  const amountIdx = findColumnIndex(headers, [
    "jumlah (idr)",
    "jumlah",
    "amount",
    "nominal",
  ]);
  const notesIdx = findColumnIndex(headers, ["catatan", "notes", "note"]);

  if (dateIdx === -1 || nameIdx === -1 || amountIdx === -1) {
    return {
      ok: false,
      error:
        "Header CSV wajib memuat kolom Tanggal (date), Nama (name), dan Jumlah (amount).",
      totalRows: 0,
      readyCount: 0,
      duplicateCount: 0,
      invalidCount: 0,
      rows: [],
    };
  }

  const accountByName = new Map(
    context.accounts.map((account) => [account.name.trim().toLowerCase(), account]),
  );
  const fallbackAccount =
    context.accounts.find((account) => account.id === context.fallbackAccountId) ??
    context.accounts[0];

  const categoryByKey = new Map(
    context.categories.map((cat) => [
      `${cat.kind}:${cat.name.trim().toLowerCase()}`,
      cat,
    ]),
  );

  const signatures = new Set(
    context.existingTransactions.map((tx) =>
      buildTransactionSignature({
        date: tx.date,
        name: tx.name,
        amount: tx.amount,
        accountId: tx.accountId,
        kind: tx.type,
      }),
    ),
  );

  const rows: CsvImportRowPreview[] = [];
  let readyCount = 0;
  let duplicateCount = 0;
  let invalidCount = 0;

  for (let r = 1; r < matrix.length; r += 1) {
    const rawRow = matrix[r];
    const rowNumber = r + 1;
    const rawDate = unescapeExportedCell(rawRow[dateIdx] ?? "").trim();
    const rawName = unescapeExportedCell(rawRow[nameIdx] ?? "").trim();
    const rawAmount = rawRow[amountIdx] ?? "";
    const rawKind = kindIdx !== -1 ? (rawRow[kindIdx] ?? "") : "expense";
    const rawCategory =
      categoryIdx !== -1 ? unescapeExportedCell(rawRow[categoryIdx] ?? "").trim() : "";
    const rawAccount =
      accountIdx !== -1 ? unescapeExportedCell(rawRow[accountIdx] ?? "").trim() : "";
    const rawToAccount =
      toAccountIdx !== -1
        ? unescapeExportedCell(rawRow[toAccountIdx] ?? "").trim()
        : "";
    const rawNotes =
      notesIdx !== -1 ? unescapeExportedCell(rawRow[notesIdx] ?? "").trim() : "";

    if (!ISO_DATE_REGEX.test(rawDate)) {
      invalidCount += 1;
      rows.push({
        rowNumber,
        status: "invalid",
        reason: `Baris ${rowNumber}: tanggal "${rawDate}" tidak valid (gunakan YYYY-MM-DD).`,
      });
      continue;
    }

    if (!rawName) {
      invalidCount += 1;
      rows.push({
        rowNumber,
        status: "invalid",
        reason: `Baris ${rowNumber}: nama transaksi kosong.`,
      });
      continue;
    }

    const kind = parseTransactionKind(rawKind);
    if (!kind) {
      invalidCount += 1;
      rows.push({
        rowNumber,
        status: "invalid",
        reason: `Baris ${rowNumber}: jenis "${rawKind}" tidak dikenali.`,
      });
      continue;
    }

    const amount = parseIndonesianAmount(rawAmount);
    if (amount === null) {
      invalidCount += 1;
      rows.push({
        rowNumber,
        status: "invalid",
        reason: `Baris ${rowNumber}: nominal "${rawAmount}" tidak valid.`,
      });
      continue;
    }

    const sourceAccount =
      (rawAccount ? accountByName.get(rawAccount.toLowerCase()) : undefined) ??
      fallbackAccount;

    if (!sourceAccount) {
      invalidCount += 1;
      rows.push({
        rowNumber,
        status: "invalid",
        reason: `Baris ${rowNumber}: dompet "${rawAccount || "-"}" tidak ditemukan.`,
      });
      continue;
    }

    let toAccountId: string | undefined;
    if (kind === "transfer") {
      const destAccount = rawToAccount
        ? accountByName.get(rawToAccount.toLowerCase())
        : undefined;
      if (!destAccount) {
        invalidCount += 1;
        rows.push({
          rowNumber,
          status: "invalid",
          reason: `Baris ${rowNumber}: dompet tujuan "${rawToAccount || "-"}" tidak ditemukan.`,
        });
        continue;
      }
      if (destAccount.id === sourceAccount.id) {
        invalidCount += 1;
        rows.push({
          rowNumber,
          status: "invalid",
          reason: `Baris ${rowNumber}: dompet asal dan tujuan transfer harus berbeda.`,
        });
        continue;
      }
      toAccountId = destAccount.id;
    }

    const matchedCategory =
      kind === "transfer" || !rawCategory
        ? undefined
        : categoryByKey.get(`${kind}:${rawCategory.toLowerCase()}`);

    const signature = buildTransactionSignature({
      date: rawDate,
      name: rawName,
      amount,
      accountId: sourceAccount.id,
      kind,
    });

    if (signatures.has(signature)) {
      duplicateCount += 1;
      rows.push({
        rowNumber,
        status: "duplicate",
        reason: `Baris ${rowNumber}: transaksi serupa sudah tercatat.`,
      });
      continue;
    }

    signatures.add(signature);
    readyCount += 1;
    rows.push({
      rowNumber,
      status: "ready",
      values: {
        kind,
        name: rawName,
        amount,
        accountId: sourceAccount.id,
        toAccountId,
        categoryId: matchedCategory?.id ?? "",
        transactionDate: rawDate,
        notes: rawNotes,
      },
    });
  }

  return {
    ok: true,
    totalRows: rows.length,
    readyCount,
    duplicateCount,
    invalidCount,
    rows,
  };
}

export async function executeCsvTransactionsImport(
  preview: CsvImportPreview,
  context: {
    accounts: LocalAccount[];
    categories: LocalCategory[];
  },
): Promise<CsvImportExecutionResult> {
  let importedCount = 0;
  let failedCount = 0;

  for (const row of preview.rows) {
    if (row.status !== "ready" || !row.values) continue;
    try {
      await createFinanceTransaction(
        {
          kind: row.values.kind,
          name: row.values.name,
          amount: row.values.amount,
          accountId: row.values.accountId,
          toAccountId: row.values.toAccountId ?? null,
          categoryId: row.values.categoryId?.trim() ? row.values.categoryId : null,
          transactionDate: row.values.transactionDate,
          notes: row.values.notes?.trim() ? row.values.notes.trim() : null,
        },
        {
          accounts: context.accounts,
          categories: context.categories,
        },
      );
      importedCount += 1;
    } catch {
      failedCount += 1;
    }
  }

  return { importedCount, failedCount };
}

function asString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function asNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function accountKey(name: string, type: string): string {
  return `${name.trim().toLowerCase()}|${type.trim().toLowerCase()}`;
}

function categoryKey(name: string, kind: string): string {
  return `${name.trim().toLowerCase()}|${kind.trim().toLowerCase()}`;
}

function budgetKey(name: string, amount: number, periodType: string): string {
  return `${name.trim().toLowerCase()}|${Math.round(amount)}|${periodType}`;
}

function recurringKey(rule: {
  name: string;
  amount: number;
  frequency: string;
  kind: string;
}): string {
  return `${rule.name.trim().toLowerCase()}|${Math.round(rule.amount)}|${rule.frequency}|${rule.kind}`;
}

export function previewJsonBackupImport(
  jsonText: string,
  context: {
    accounts: LocalAccount[];
    categories: LocalCategory[];
    budgets: LocalBudget[];
    transactions: DashboardTransaction[];
    recurringRules: RecurringRule[];
  },
): JsonBackupPreview {
  let raw: unknown;
  try {
    raw = JSON.parse(jsonText);
  } catch {
    return {
      ok: false,
      error: "Berkas JSON tidak dapat dibaca. Pastikan format JSON valid.",
    };
  }

  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return {
      ok: false,
      error: "Struktur cadangan JSON Arca tidak valid.",
    };
  }

  const obj = raw as Record<string, unknown>;
  if (
    !Array.isArray(obj.accounts) ||
    !Array.isArray(obj.categories) ||
    !Array.isArray(obj.budgets) ||
    !Array.isArray(obj.transactions)
  ) {
    return {
      ok: false,
      error:
        "Cadangan JSON wajib memiliki daftar accounts, categories, budgets, dan transactions.",
    };
  }

  const accounts = obj.accounts.filter(
    (item): item is Record<string, unknown> => Boolean(item && typeof item === "object"),
  );
  const categories = obj.categories.filter(
    (item): item is Record<string, unknown> => Boolean(item && typeof item === "object"),
  );
  const budgets = obj.budgets.filter(
    (item): item is Record<string, unknown> => Boolean(item && typeof item === "object"),
  );
  const transactions = obj.transactions.filter(
    (item): item is Record<string, unknown> => Boolean(item && typeof item === "object"),
  );
  const recurringRules = Array.isArray(obj.recurringRules)
    ? obj.recurringRules.filter(
        (item): item is Record<string, unknown> =>
          Boolean(item && typeof item === "object"),
      )
    : [];

  const existingAccountKeys = new Set(
    context.accounts.map((acc) => accountKey(acc.name, acc.type)),
  );
  const existingCategoryKeys = new Set(
    context.categories.map((cat) => categoryKey(cat.name, cat.kind)),
  );
  const existingBudgetKeys = new Set(
    context.budgets.map((bud) => budgetKey(bud.name, bud.amount, bud.period_type)),
  );
  const existingAccountNameById = new Map(
    context.accounts.map((acc) => [acc.id, acc.name.trim().toLowerCase()]),
  );
  const existingTxKeys = new Set(
    context.transactions.map((tx) => {
      const accName =
        existingAccountNameById.get(tx.accountId) ??
        tx.accountName.trim().toLowerCase();
      return `${tx.date}|${tx.name.trim().toLowerCase()}|${Math.round(tx.amount)}|${accName}|${tx.type}`;
    }),
  );
  const existingRecurringKeys = new Set(
    context.recurringRules.map((rule) => recurringKey(rule)),
  );

  const backupAccountNameById = new Map<string, string>();
  for (const acc of accounts) {
    const id = asString(acc.id);
    const name = asString(acc.name);
    if (id && name) backupAccountNameById.set(id, name.toLowerCase());
  }

  let accReady = 0;
  let accDup = 0;
  for (const acc of accounts) {
    const name = asString(acc.name);
    const type = asString(acc.type) || "other";
    if (!name) continue;
    if (existingAccountKeys.has(accountKey(name, type))) accDup += 1;
    else accReady += 1;
  }

  let catReady = 0;
  let catDup = 0;
  for (const cat of categories) {
    const name = asString(cat.name);
    const kind = asString(cat.kind) || "expense";
    if (!name) continue;
    if (existingCategoryKeys.has(categoryKey(name, kind))) catDup += 1;
    else catReady += 1;
  }

  let budReady = 0;
  let budDup = 0;
  for (const bud of budgets) {
    const name = asString(bud.name);
    const amount = asNumber(bud.amount);
    const periodType = asString(bud.period_type) || "monthly";
    if (!name || amount === null || amount <= 0) continue;
    if (existingBudgetKeys.has(budgetKey(name, amount, periodType))) budDup += 1;
    else budReady += 1;
  }

  let txReady = 0;
  let txDup = 0;
  for (const tx of transactions) {
    const name = asString(tx.name);
    const date = asString(tx.date) || asString(tx.transaction_date);
    const amount = asNumber(tx.amount);
    const kind = asString(tx.type) || asString(tx.kind) || "expense";
    const accName =
      asString(tx.accountName).toLowerCase() ||
      backupAccountNameById.get(asString(tx.accountId)) ||
      "";
    if (!name || !ISO_DATE_REGEX.test(date) || amount === null || amount <= 0) {
      continue;
    }
    const key = `${date}|${name.toLowerCase()}|${Math.round(amount)}|${accName}|${kind}`;
    if (existingTxKeys.has(key)) txDup += 1;
    else txReady += 1;
  }

  let recReady = 0;
  let recDup = 0;
  for (const rule of recurringRules) {
    const name = asString(rule.name);
    const amount = asNumber(rule.amount);
    const frequency = asString(rule.frequency);
    const kind = asString(rule.kind);
    if (!name || amount === null || amount <= 0 || !frequency || !kind) continue;
    if (existingRecurringKeys.has(recurringKey({ name, amount, frequency, kind }))) {
      recDup += 1;
    } else {
      recReady += 1;
    }
  }

  const readyTotal = accReady + catReady + budReady + txReady + recReady;
  const duplicateTotal = accDup + catDup + budDup + txDup + recDup;

  return {
    ok: true,
    exportedAt: asString(obj.exportedAt) || undefined,
    counts: {
      accounts: { ready: accReady, duplicate: accDup },
      categories: { ready: catReady, duplicate: catDup },
      budgets: { ready: budReady, duplicate: budDup },
      transactions: { ready: txReady, duplicate: txDup },
      recurringRules: { ready: recReady, duplicate: recDup },
    },
    readyTotal,
    duplicateTotal,
    parsed: {
      accounts,
      categories,
      budgets,
      transactions,
      recurringRules,
    },
  };
}

export async function executeJsonBackupImport(
  preview: JsonBackupPreview,
  context: {
    userId: string;
    accounts: LocalAccount[];
    categories: LocalCategory[];
    budgets: LocalBudget[];
    transactions: DashboardTransaction[];
    recurringRules: RecurringRule[];
  },
): Promise<JsonBackupExecutionResult> {
  const parsed = preview.parsed;
  if (!preview.ok || !parsed) {
    return {
      accountsCreated: 0,
      categoriesCreated: 0,
      budgetsCreated: 0,
      transactionsCreated: 0,
      recurringCreated: 0,
      skippedDuplicates: 0,
      failedCount: 0,
    };
  }

  const allAccounts = [...context.accounts];
  const allCategories = [...context.categories];
  const allBudgets = [...context.budgets];
  const accountIdMap = new Map<string, string>();
  const categoryIdMap = new Map<string, string>();

  const existingAccountByKey = new Map(
    allAccounts.map((acc) => [accountKey(acc.name, acc.type), acc]),
  );
  const existingCategoryByKey = new Map(
    allCategories.map((cat) => [categoryKey(cat.name, cat.kind), cat]),
  );
  const existingBudgetKeys = new Set(
    allBudgets.map((bud) => budgetKey(bud.name, bud.amount, bud.period_type)),
  );
  const existingTxSignatures = new Set(
    context.transactions.map((tx) =>
      buildTransactionSignature({
        date: tx.date,
        name: tx.name,
        amount: tx.amount,
        accountId: tx.accountId,
        kind: tx.type,
      }),
    ),
  );
  const existingRecurringKeys = new Set(
    context.recurringRules.map((rule) => recurringKey(rule)),
  );

  let accountsCreated = 0;
  let categoriesCreated = 0;
  let budgetsCreated = 0;
  let transactionsCreated = 0;
  let recurringCreated = 0;
  let skippedDuplicates = 0;
  let failedCount = 0;

  // 1. Accounts
  for (const rawAcc of parsed.accounts) {
    const oldId = asString(rawAcc.id);
    const name = asString(rawAcc.name);
    const rawType = asString(rawAcc.type) as AccountType;
    const type: AccountType = VALID_ACCOUNT_TYPES.has(rawType) ? rawType : "other";
    const openingBalance = Math.max(0, Math.round(asNumber(rawAcc.opening_balance) ?? 0));
    if (!name) continue;

    const key = accountKey(name, type);
    const matched = existingAccountByKey.get(key);
    if (matched) {
      if (oldId) accountIdMap.set(oldId, matched.id);
      skippedDuplicates += 1;
      continue;
    }

    try {
      const res = await createFinanceAccount({ name, type, openingBalance });
      allAccounts.push(res.account);
      existingAccountByKey.set(key, res.account);
      if (oldId) accountIdMap.set(oldId, res.account.id);
      accountsCreated += 1;
    } catch {
      failedCount += 1;
    }
  }

  // 2. Categories
  for (const rawCat of parsed.categories) {
    const oldId = asString(rawCat.id);
    const name = asString(rawCat.name);
    const rawKind = asString(rawCat.kind);
    const kind: "expense" | "income" = rawKind === "income" ? "income" : "expense";
    const color = /^#[0-9a-fA-F]{6}$/.test(asString(rawCat.color))
      ? asString(rawCat.color)
      : "#3158d4";
    if (!name) continue;

    const key = categoryKey(name, kind);
    const matched = existingCategoryByKey.get(key);
    if (matched) {
      if (oldId) categoryIdMap.set(oldId, matched.id);
      skippedDuplicates += 1;
      continue;
    }

    try {
      const res = await createFinanceCategory({ name, kind, color });
      allCategories.push(res.category);
      existingCategoryByKey.set(key, res.category);
      if (oldId) categoryIdMap.set(oldId, res.category.id);
      categoriesCreated += 1;
    } catch {
      failedCount += 1;
    }
  }

  // 3. Budgets
  for (const rawBud of parsed.budgets) {
    const name = asString(rawBud.name);
    const amount = Math.round(asNumber(rawBud.amount) ?? 0);
    const rawPeriod = asString(rawBud.period_type) as BudgetPeriodType;
    const periodType: BudgetPeriodType = VALID_BUDGET_PERIODS.has(rawPeriod)
      ? rawPeriod
      : "monthly";
    const startsAt = asString(rawBud.starts_at);
    const endsAt = asString(rawBud.ends_at) || undefined;
    if (!name || amount <= 0 || !ISO_DATE_REGEX.test(startsAt)) continue;

    const key = budgetKey(name, amount, periodType);
    if (existingBudgetKeys.has(key)) {
      skippedDuplicates += 1;
      continue;
    }

    const oldCatId = asString(rawBud.category_id);
    const remappedCategoryId = oldCatId ? (categoryIdMap.get(oldCatId) ?? null) : null;

    try {
      const res = await createFinanceBudget({
        name,
        categoryId: remappedCategoryId,
        amount,
        periodType,
        startsAt,
        endsAt: endsAt ?? null,
      });
      allBudgets.push(res.budget);
      existingBudgetKeys.add(key);
      budgetsCreated += 1;
    } catch {
      failedCount += 1;
    }
  }

  // 4. Transactions
  const fallbackAccountId = allAccounts[0]?.id;
  for (const rawTx of parsed.transactions) {
    const name = asString(rawTx.name);
    const amount = Math.round(asNumber(rawTx.amount) ?? 0);
    const date = asString(rawTx.date) || asString(rawTx.transaction_date);
    const rawKind = asString(rawTx.type) || asString(rawTx.kind);
    const kind: "expense" | "income" | "transfer" =
      rawKind === "income" || rawKind === "transfer" ? rawKind : "expense";
    const notes = asString(rawTx.notes) || undefined;
    if (!name || amount <= 0 || !ISO_DATE_REGEX.test(date)) continue;

    const oldAccountId = asString(rawTx.accountId) || asString(rawTx.account_id);
    const resolvedAccountId =
      (oldAccountId ? accountIdMap.get(oldAccountId) : undefined) ??
      allAccounts.find(
        (acc) => acc.name.trim().toLowerCase() === asString(rawTx.accountName).toLowerCase(),
      )?.id ??
      fallbackAccountId;

    if (!resolvedAccountId) {
      failedCount += 1;
      continue;
    }

    let resolvedToAccountId: string | undefined;
    if (kind === "transfer") {
      const oldToId = asString(rawTx.toAccountId);
      resolvedToAccountId =
        (oldToId ? accountIdMap.get(oldToId) : undefined) ??
        allAccounts.find(
          (acc) =>
            acc.name.trim().toLowerCase() === asString(rawTx.toAccountName).toLowerCase(),
        )?.id;
      if (!resolvedToAccountId || resolvedToAccountId === resolvedAccountId) {
        failedCount += 1;
        continue;
      }
    }

    const oldCatId = asString(rawTx.categoryId) || asString(rawTx.category_id);
    const resolvedCategoryId =
      kind === "transfer"
        ? undefined
        : oldCatId
          ? (categoryIdMap.get(oldCatId) ?? undefined)
          : undefined;

    const signature = buildTransactionSignature({
      date,
      name,
      amount,
      accountId: resolvedAccountId,
      kind,
    });
    if (existingTxSignatures.has(signature)) {
      skippedDuplicates += 1;
      continue;
    }

    try {
      await createFinanceTransaction(
        {
          kind,
          name,
          amount,
          accountId: resolvedAccountId,
          toAccountId: resolvedToAccountId ?? null,
          categoryId: resolvedCategoryId ?? null,
          transactionDate: date,
          notes: notes ?? null,
        },
        { accounts: allAccounts, categories: allCategories },
      );
      existingTxSignatures.add(signature);
      transactionsCreated += 1;
    } catch {
      failedCount += 1;
    }
  }

  // 5. Recurring rules
  const nextRecurringRules = [...context.recurringRules];
  const now = new Date().toISOString();
  for (const rawRule of parsed.recurringRules) {
    const name = asString(rawRule.name);
    const amount = Math.round(asNumber(rawRule.amount) ?? 0);
    const rawFreq = asString(rawRule.frequency) as RecurringFrequency;
    const rawKind = asString(rawRule.kind);
    const nextRunDate = asString(rawRule.nextRunDate);
    if (
      !name ||
      amount <= 0 ||
      !VALID_FREQUENCIES.has(rawFreq) ||
      (rawKind !== "expense" && rawKind !== "income" && rawKind !== "transfer") ||
      !ISO_DATE_REGEX.test(nextRunDate)
    ) {
      continue;
    }

    const key = recurringKey({ name, amount, frequency: rawFreq, kind: rawKind });
    if (existingRecurringKeys.has(key)) {
      skippedDuplicates += 1;
      continue;
    }

    const oldAccountId = asString(rawRule.accountId);
    const resolvedAccountId =
      (oldAccountId ? accountIdMap.get(oldAccountId) : undefined) ??
      fallbackAccountId;
    if (!resolvedAccountId) {
      failedCount += 1;
      continue;
    }

    const oldToAccountId = asString(rawRule.toAccountId);
    const resolvedToAccountId =
      rawKind === "transfer" && oldToAccountId
        ? (accountIdMap.get(oldToAccountId) ?? null)
        : null;
    if (
      rawKind === "transfer" &&
      (!resolvedToAccountId || resolvedToAccountId === resolvedAccountId)
    ) {
      failedCount += 1;
      continue;
    }

    const oldCatId = asString(rawRule.categoryId);
    const resolvedCategoryId =
      rawKind === "transfer"
        ? null
        : oldCatId
          ? (categoryIdMap.get(oldCatId) ?? null)
          : null;

    const newRule: RecurringRule = {
      id:
        typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? crypto.randomUUID()
          : `rec-${Date.now()}-${recurringCreated}`,
      userId: context.userId,
      name,
      kind: rawKind,
      amount,
      accountId: resolvedAccountId,
      toAccountId: resolvedToAccountId,
      categoryId: resolvedCategoryId,
      notes: asString(rawRule.notes) || null,
      frequency: rawFreq,
      nextRunDate,
      endDate: asString(rawRule.endDate) || null,
      isActive: typeof rawRule.isActive === "boolean" ? rawRule.isActive : true,
      lastGeneratedDate: asString(rawRule.lastGeneratedDate) || null,
      createdAt: asString(rawRule.createdAt) || now,
      updatedAt: now,
    };

    nextRecurringRules.unshift(newRule);
    existingRecurringKeys.add(key);
    recurringCreated += 1;
  }

  if (recurringCreated > 0) {
    saveRecurringRules(context.userId, nextRecurringRules);
  }

  return {
    accountsCreated,
    categoriesCreated,
    budgetsCreated,
    transactionsCreated,
    recurringCreated,
    skippedDuplicates,
    failedCount,
  };
}
