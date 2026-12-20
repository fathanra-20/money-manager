import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildFullBackupJson, buildTransactionsCsv } from "../exportService";
import type { DashboardTransaction } from "../financeService";
import * as financeService from "../financeService";
import {
  executeCsvTransactionsImport,
  executeJsonBackupImport,
  parseCsvText,
  parseIndonesianAmount,
  previewCsvTransactionsImport,
  previewJsonBackupImport,
} from "../importService";
import type { LocalAccount, LocalBudget, LocalCategory } from "../localStore";
import {
  advanceRecurringDate,
  collectDueOccurrences,
  computeMonthlyRecurringEstimate,
  type RecurringRule,
} from "../recurringService";

const USER_ID = "11111111-1111-4111-8111-111111111111";
const ACCT_CASH = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ACCT_BANK = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const CAT_FOOD = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const CAT_SALARY = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";

const sampleAccounts: LocalAccount[] = [
  {
    id: ACCT_CASH,
    user_id: USER_ID,
    name: "Dompet Tunai",
    type: "cash",
    opening_balance: 500_000,
    currency: "IDR",
    sync_version: 1,
    deleted_at: null,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  },
  {
    id: ACCT_BANK,
    user_id: USER_ID,
    name: "BCA Utama",
    type: "bank",
    opening_balance: 2_000_000,
    currency: "IDR",
    sync_version: 1,
    deleted_at: null,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  },
];

const sampleCategories: LocalCategory[] = [
  {
    id: CAT_FOOD,
    user_id: USER_ID,
    name: "Makan & Minum",
    kind: "expense",
    color: "#d8684c",
    icon: null,
    sync_version: 1,
    deleted_at: null,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  },
  {
    id: CAT_SALARY,
    user_id: USER_ID,
    name: "Gaji",
    kind: "income",
    color: "#2f8e69",
    icon: null,
    sync_version: 1,
    deleted_at: null,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  },
];

const sampleTransactions: DashboardTransaction[] = [
  {
    id: "tx-existing-1",
    accountId: ACCT_CASH,
    accountName: "Dompet Tunai",
    categoryId: CAT_FOOD,
    category: "Makan & Minum",
    categoryColor: "#d8684c",
    name: "Sarapan bubur",
    date: "2026-12-10",
    amount: 25_000,
    type: "expense",
    notes: "Catatan, pagi",
    syncVersion: 1,
    icon: "SB",
  },
];

describe("recurringService", () => {
  it("advances dates accurately across daily, weekly, monthly clamping, and leap years", () => {
    expect(advanceRecurringDate("2026-12-19", "daily")).toBe("2026-12-20");
    expect(advanceRecurringDate("2026-12-19", "weekly")).toBe("2026-12-26");
    expect(advanceRecurringDate("2026-01-31", "monthly")).toBe("2026-02-28");
    expect(advanceRecurringDate("2024-01-31", "monthly")).toBe("2024-02-29");
    expect(advanceRecurringDate("2024-02-29", "yearly")).toBe("2025-02-28");
  });

  it("collects due occurrences with cap, endDate deactivation, and paused handling", () => {
    const baseRule: RecurringRule = {
      id: "r-1",
      userId: USER_ID,
      name: "Internet",
      kind: "expense",
      amount: 350_000,
      accountId: ACCT_BANK,
      toAccountId: null,
      categoryId: null,
      notes: null,
      frequency: "monthly",
      nextRunDate: "2026-10-01",
      endDate: "2026-12-01",
      isActive: true,
      lastGeneratedDate: null,
      createdAt: "2026-10-01T00:00:00Z",
      updatedAt: "2026-10-01T00:00:00Z",
    };

    const result = collectDueOccurrences(baseRule, "2026-12-20");
    expect(result.dates).toEqual(["2026-10-01", "2026-11-01", "2026-12-01"]);
    expect(result.nextRunDate).toBe("2027-01-01");
    expect(result.isActiveAfter).toBe(false);

    const capped = collectDueOccurrences(
      { ...baseRule, frequency: "daily", endDate: null, nextRunDate: "2026-12-01" },
      "2026-12-30",
      5,
    );
    expect(capped.dates).toHaveLength(5);
    expect(capped.nextRunDate).toBe("2026-12-06");
    expect(capped.isActiveAfter).toBe(true);

    const paused = collectDueOccurrences(
      { ...baseRule, isActive: false },
      "2026-12-20",
    );
    expect(paused.dates).toEqual([]);
    expect(paused.isActiveAfter).toBe(false);
  });

  it("computes monthly recurring estimate excluding transfers from income/expense", () => {
    const rules: RecurringRule[] = [
      {
        id: "r1",
        userId: USER_ID,
        name: "Gaji",
        kind: "income",
        amount: 6_000_000,
        accountId: ACCT_BANK,
        toAccountId: null,
        categoryId: CAT_SALARY,
        notes: null,
        frequency: "monthly",
        nextRunDate: "2026-12-01",
        endDate: null,
        isActive: true,
        lastGeneratedDate: null,
        createdAt: "2026-12-01T00:00:00Z",
        updatedAt: "2026-12-01T00:00:00Z",
      },
      {
        id: "r2",
        userId: USER_ID,
        name: "Asuransi",
        kind: "expense",
        amount: 1_200_000,
        accountId: ACCT_BANK,
        toAccountId: null,
        categoryId: null,
        notes: null,
        frequency: "yearly",
        nextRunDate: "2027-01-10",
        endDate: null,
        isActive: true,
        lastGeneratedDate: null,
        createdAt: "2026-12-01T00:00:00Z",
        updatedAt: "2026-12-01T00:00:00Z",
      },
      {
        id: "r3",
        userId: USER_ID,
        name: "Tabung rutin",
        kind: "transfer",
        amount: 1_000_000,
        accountId: ACCT_BANK,
        toAccountId: ACCT_CASH,
        categoryId: null,
        notes: null,
        frequency: "monthly",
        nextRunDate: "2026-12-20",
        endDate: null,
        isActive: true,
        lastGeneratedDate: null,
        createdAt: "2026-12-01T00:00:00Z",
        updatedAt: "2026-12-01T00:00:00Z",
      },
    ];

    const estimate = computeMonthlyRecurringEstimate(rules, "2026-12-20");
    expect(estimate).toEqual({
      monthlyExpense: 100_000,
      monthlyIncome: 6_000_000,
      activeCount: 3,
      dueCount: 2,
    });
  });
});

describe("importService (CSV & JSON)", () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.restoreAllMocks();
  });

  it("parses RFC 4180 CSV with UTF-8 BOM, quoted commas, and escaped quotes", () => {
    const csv =
      '\uFEFFTanggal,Nama,Catatan,Jumlah\r\n2026-12-19,"Kopi, ""Susu""","\'=SUM(A1)","Rp 35.000"\r\n';
    const matrix = parseCsvText(csv);
    expect(matrix).toEqual([
      ["Tanggal", "Nama", "Catatan", "Jumlah"],
      ["2026-12-19", 'Kopi, "Susu"', "'=SUM(A1)", "Rp 35.000"],
    ]);
    expect(parseIndonesianAmount("Rp 1.250.000")).toBe(1_250_000);
    expect(parseIndonesianAmount("0")).toBeNull();
  });

  it("round-trips buildTransactionsCsv into previewCsvTransactionsImport and detects duplicates/errors", async () => {
    const exported = buildTransactionsCsv([
      {
        ...sampleTransactions[0],
        notes: "=SUM(1,2)",
      },
    ]);

    const extraRows = [
      "2026-12-18,Pemasukan,Bonus proyek,Gaji,BCA Utama,,1500000,Proyek akhir tahun",
      "2026-12-19,Transfer,Setor tunai,,Dompet Tunai,BCA Utama,200000,Dari kasir",
      "2026-12-19,Transfer,Transfer gagal,,Dompet Tunai,Dompet Tunai,50000,Salah tujuan",
      "bukan-tanggal,Pengeluaran,Rusak,,Dompet Tunai,,10000,",
    ].join("\n");

    const preview = previewCsvTransactionsImport(`${exported}${extraRows}`, {
      accounts: sampleAccounts,
      categories: sampleCategories,
      existingTransactions: sampleTransactions,
      fallbackAccountId: ACCT_CASH,
    });

    expect(preview.ok).toBe(true);
    expect(preview.totalRows).toBe(5);
    expect(preview.duplicateCount).toBe(1);
    expect(preview.readyCount).toBe(2);
    expect(preview.invalidCount).toBe(2);

    const createTxSpy = vi
      .spyOn(financeService, "createFinanceTransaction")
      .mockResolvedValue({
        transaction: sampleTransactions[0],
        syncStateLabel: "Tersinkron",
      });

    const result = await executeCsvTransactionsImport(preview, {
      accounts: sampleAccounts,
      categories: sampleCategories,
    });

    expect(result).toEqual({ importedCount: 2, failedCount: 0 });
    expect(createTxSpy).toHaveBeenCalledTimes(2);
  });

  it("rejects malformed JSON and merges valid JSON backup with ID remapping", async () => {
    const bad = previewJsonBackupImport("{invalid", {
      accounts: [],
      categories: [],
      budgets: [],
      transactions: [],
      recurringRules: [],
    });
    expect(bad.ok).toBe(false);

    const backupBudgets: LocalBudget[] = [
      {
        id: "old-bud-1",
        user_id: USER_ID,
        category_id: "old-cat-1",
        name: "Anggaran Makan",
        amount: 1_000_000,
        period_type: "monthly",
        starts_at: "2026-12-01",
        ends_at: null,
        sync_version: 1,
        deleted_at: null,
        created_at: "2026-12-01T00:00:00Z",
        updated_at: "2026-12-01T00:00:00Z",
      },
    ];

    const backupJson = buildFullBackupJson({
      userEmail: "fathan@example.com",
      displayName: "Fathan",
      exportedAt: "2026-12-20T00:00:00.000Z",
      accounts: [
        { ...sampleAccounts[0], id: "old-acc-1", name: "Dompet Tunai" },
        { ...sampleAccounts[1], id: "old-acc-2", name: "Tabungan Baru" },
      ],
      categories: [{ ...sampleCategories[0], id: "old-cat-1", name: "Makan & Minum" }],
      budgets: backupBudgets,
      transactions: [
        {
          ...sampleTransactions[0],
          id: "old-tx-1",
          accountId: "old-acc-2",
          accountName: "Tabungan Baru",
          categoryId: "old-cat-1",
          name: "Makan malam",
          date: "2026-12-19",
          amount: 55_000,
        },
      ],
      recurringRules: [
        {
          id: "old-rec-1",
          userId: USER_ID,
          name: "Listrik",
          kind: "expense",
          amount: 400_000,
          accountId: "old-acc-2",
          toAccountId: null,
          categoryId: "old-cat-1",
          notes: null,
          frequency: "monthly",
          nextRunDate: "2027-01-01",
          endDate: null,
          isActive: true,
          lastGeneratedDate: null,
          createdAt: "2026-12-01T00:00:00Z",
          updatedAt: "2026-12-01T00:00:00Z",
        },
      ],
    });

    const preview = previewJsonBackupImport(backupJson, {
      accounts: [sampleAccounts[0]],
      categories: [sampleCategories[0]],
      budgets: [],
      transactions: [],
      recurringRules: [],
    });

    expect(preview.ok).toBe(true);
    expect(preview.counts).toEqual({
      accounts: { ready: 1, duplicate: 1 },
      categories: { ready: 0, duplicate: 1 },
      budgets: { ready: 1, duplicate: 0 },
      transactions: { ready: 1, duplicate: 0 },
      recurringRules: { ready: 1, duplicate: 0 },
    });

    const createAccSpy = vi
      .spyOn(financeService, "createFinanceAccount")
      .mockResolvedValue({
        account: { ...sampleAccounts[1], id: "new-acc-2", name: "Tabungan Baru" },
        syncStateLabel: "Tersinkron",
      });
    const createBudSpy = vi
      .spyOn(financeService, "createFinanceBudget")
      .mockResolvedValue({
        budget: { ...backupBudgets[0], id: "new-bud-1", category_id: CAT_FOOD },
        syncStateLabel: "Tersinkron",
      });
    const createTxSpy = vi
      .spyOn(financeService, "createFinanceTransaction")
      .mockResolvedValue({
        transaction: { ...sampleTransactions[0], id: "new-tx-1" },
        syncStateLabel: "Tersinkron",
      });

    const execResult = await executeJsonBackupImport(preview, {
      userId: USER_ID,
      accounts: [sampleAccounts[0]],
      categories: [sampleCategories[0]],
      budgets: [],
      transactions: [],
      recurringRules: [],
    });

    expect(execResult).toEqual({
      accountsCreated: 1,
      categoriesCreated: 0,
      budgetsCreated: 1,
      transactionsCreated: 1,
      recurringCreated: 1,
      skippedDuplicates: 2,
      failedCount: 0,
    });
    expect(createAccSpy).toHaveBeenCalledTimes(1);
    expect(createBudSpy).toHaveBeenCalledWith(
      expect.objectContaining({ categoryId: CAT_FOOD }),
    );
    expect(createTxSpy).toHaveBeenCalledWith(
      expect.objectContaining({ accountId: "new-acc-2", categoryId: CAT_FOOD }),
      expect.any(Object),
    );
  });
});
