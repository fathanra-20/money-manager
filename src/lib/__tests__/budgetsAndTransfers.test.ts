import { describe, expect, it } from "vitest";
import {
  buildAnalyticsSnapshot,
  computeAccountSummaries,
  computeBudgetSummaries,
  decodeTransferNotes,
  encodeTransferNotes,
  type DashboardTransaction,
} from "../financeService";
import type {
  LocalAccount,
  LocalBudget,
  LocalCategory,
} from "../localStore";

const USER_ID = "11111111-1111-4111-8111-111111111111";
const ACCT_CASH = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ACCT_BANK = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const CAT_FOOD = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

const accounts: LocalAccount[] = [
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

const categories: LocalCategory[] = [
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
];

const transactions: DashboardTransaction[] = [
  {
    id: "tx-income-old",
    accountId: ACCT_BANK,
    accountName: "BCA Utama",
    categoryId: null,
    category: "Gaji",
    categoryColor: "#2f8e69",
    name: "Gaji November",
    date: "2026-11-25",
    amount: 4_000_000,
    type: "income",
    notes: null,
    syncVersion: 1,
    icon: "GN",
  },
  {
    id: "tx-food-dec",
    accountId: ACCT_CASH,
    accountName: "Dompet Tunai",
    categoryId: CAT_FOOD,
    category: "Makan & Minum",
    categoryColor: "#d8684c",
    name: "Makan siang",
    date: "2026-12-18",
    amount: 850_000,
    type: "expense",
    notes: null,
    syncVersion: 1,
    icon: "MS",
  },
  {
    id: "tx-other-dec",
    accountId: ACCT_BANK,
    accountName: "BCA Utama",
    categoryId: null,
    category: "Tanpa kategori",
    categoryColor: null,
    name: "Tagihan",
    date: "2026-12-19",
    amount: 350_000,
    type: "expense",
    notes: null,
    syncVersion: 1,
    icon: "T",
  },
  {
    id: "tx-transfer",
    accountId: ACCT_BANK,
    accountName: "BCA Utama",
    toAccountId: ACCT_CASH,
    toAccountName: "Dompet Tunai",
    categoryId: null,
    category: "Transfer antar-dompet",
    categoryColor: "#3158d4",
    name: "Tarik tunai ATM",
    date: "2026-12-19",
    amount: 500_000,
    type: "transfer",
    notes: null,
    syncVersion: 1,
    icon: "⇄",
  },
];

describe("transfer notes codec", () => {
  it("encodes and decodes destination wallet id and optional user note", () => {
    const encodedWithNote = encodeTransferNotes(ACCT_BANK, "Tabungan liburan");
    expect(encodedWithNote).toBe(`[transfer:${ACCT_BANK}] Tabungan liburan`);
    expect(decodeTransferNotes("transfer", encodedWithNote)).toEqual({
      toAccountId: ACCT_BANK,
      cleanNotes: "Tabungan liburan",
    });

    const encodedBare = encodeTransferNotes(ACCT_CASH, null);
    expect(decodeTransferNotes("transfer", encodedBare)).toEqual({
      toAccountId: ACCT_CASH,
      cleanNotes: null,
    });

    expect(decodeTransferNotes("expense", "Catatan biasa")).toEqual({
      toAccountId: null,
      cleanNotes: "Catatan biasa",
    });
  });
});

describe("computeAccountSummaries with transfers", () => {
  it("moves funds between wallets without changing consolidated balance", () => {
    const { summaries, totalBalance } = computeAccountSummaries(
      accounts,
      transactions,
    );
    const cash = summaries.find((item) => item.id === ACCT_CASH)!;
    const bank = summaries.find((item) => item.id === ACCT_BANK)!;

    expect(cash.currentBalance).toBe(500_000 - 850_000 + 500_000);
    expect(bank.currentBalance).toBe(
      2_000_000 + 4_000_000 - 350_000 - 500_000,
    );
    // Opening (2.5M) + Income (4M) - Expense (1.2M) = 5.3M (transfer nets to 0)
    expect(totalBalance).toBe(5_300_000);
  });
});

describe("computeBudgetSummaries", () => {
  const fixedNow = new Date("2026-12-19T10:00:00");

  it("calculates safe, warning, and exceeded statuses and ignores income/transfer", () => {
    const budgets: LocalBudget[] = [
      {
        id: "b-food",
        user_id: USER_ID,
        category_id: CAT_FOOD,
        name: "Makan Bulanan",
        amount: 1_000_000, // 850k spent = 85% -> warning
        period_type: "monthly",
        starts_at: "2026-12-01",
        ends_at: null,
        sync_version: 1,
        deleted_at: null,
        created_at: "2026-12-01T00:00:00Z",
        updated_at: "2026-12-01T00:00:00Z",
      },
      {
        id: "b-global",
        user_id: USER_ID,
        category_id: null,
        name: "Total Mingguan",
        amount: 1_000_000, // 850k + 350k = 1.2M spent -> exceeded (transfer ignored)
        period_type: "weekly",
        starts_at: "2026-12-14",
        ends_at: null,
        sync_version: 1,
        deleted_at: null,
        created_at: "2026-12-14T00:00:00Z",
        updated_at: "2026-12-14T00:00:00Z",
      },
      {
        id: "b-yearly",
        user_id: USER_ID,
        category_id: null,
        name: "Plafon Tahunan",
        amount: 10_000_000, // 1.2M spent = 12% -> safe
        period_type: "yearly",
        starts_at: "2026-01-01",
        ends_at: null,
        sync_version: 1,
        deleted_at: null,
        created_at: "2026-01-01T00:00:00Z",
        updated_at: "2026-01-01T00:00:00Z",
      },
    ];

    const summaries = computeBudgetSummaries(
      budgets,
      categories,
      transactions,
      fixedNow,
    );

    const food = summaries.find((item) => item.id === "b-food")!;
    expect(food.spentAmount).toBe(850_000);
    expect(food.status).toBe("warning");
    expect(food.daysRemaining).toBe(13);

    const weekly = summaries.find((item) => item.id === "b-global")!;
    expect(weekly.spentAmount).toBe(1_200_000);
    expect(weekly.remainingAmount).toBe(-200_000);
    expect(weekly.status).toBe("exceeded");
    expect(weekly.progressPercent).toBe(100);

    const yearly = summaries.find((item) => item.id === "b-yearly")!;
    expect(yearly.spentAmount).toBe(1_200_000);
    expect(yearly.status).toBe("safe");
  });
});

describe("buildAnalyticsSnapshot", () => {
  const fixedNow = new Date("2026-12-19T10:00:00");

  it("returns daily points for this_month and excludes transfers from income/expense", () => {
    const snapshot = buildAnalyticsSnapshot(
      accounts,
      transactions,
      "this_month",
      fixedNow,
    );
    expect(snapshot.points).toHaveLength(19);
    expect(snapshot.periodIncome).toBe(0);
    expect(snapshot.periodExpense).toBe(1_200_000);
    expect(snapshot.points[18].balance).toBe(5.3);
  });

  it("returns 6 and 12 monthly points with cumulative balances", () => {
    const sixMonths = buildAnalyticsSnapshot(
      accounts,
      transactions,
      "6_months",
      fixedNow,
    );
    expect(sixMonths.points).toHaveLength(6);
    expect(sixMonths.periodIncome).toBe(4_000_000);
    expect(sixMonths.periodExpense).toBe(1_200_000);
    expect(sixMonths.points[5].balance).toBe(5.3);

    const twelveMonths = buildAnalyticsSnapshot(
      accounts,
      transactions,
      "12_months",
      fixedNow,
    );
    expect(twelveMonths.points).toHaveLength(12);
    expect(twelveMonths.points[11].balance).toBe(5.3);
  });
});
