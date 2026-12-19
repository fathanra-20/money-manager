import { afterEach, describe, expect, it, vi } from "vitest";
import type { User } from "@supabase/supabase-js";
import {
  AuthRequiredError,
  computeAccountSummaries,
  createFinanceAccount,
  createFinanceCategory,
  createFinanceTransaction,
  deleteFinanceAccount,
  deleteFinanceCategory,
  deleteFinanceTransaction,
  filterTransactions,
  updateFinanceAccount,
  updateFinanceCategory,
  updateFinanceTransaction,
  type DashboardTransaction,
} from "../financeService";
import type { LocalAccount } from "../localStore";
import { supabase } from "../supabase";

function makeUser(): User {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    app_metadata: {},
    user_metadata: {},
    aud: "authenticated",
    created_at: "2026-12-19T00:00:00Z",
    email: "tester@example.com",
    email_confirmed_at: "2026-12-19T01:00:00Z",
  };
}

function mockVerifiedSession() {
  vi.spyOn(supabase.auth, "getSession").mockResolvedValue({
    data: {
      session: {
        access_token: "token",
        refresh_token: "refresh",
        expires_in: 3600,
        token_type: "bearer",
        user: makeUser(),
      },
    },
    error: null,
  });
}

const sampleAccounts: LocalAccount[] = [
  {
    id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    user_id: "11111111-1111-4111-8111-111111111111",
    name: "Dompet Tunai",
    type: "cash",
    opening_balance: 500_000,
    currency: "IDR",
    sync_version: 1,
    deleted_at: null,
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
  },
  {
    id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    user_id: "11111111-1111-4111-8111-111111111111",
    name: "BCA Utama",
    type: "bank",
    opening_balance: 2_000_000,
    currency: "IDR",
    sync_version: 1,
    deleted_at: null,
    created_at: "2026-12-02T00:00:00Z",
    updated_at: "2026-12-02T00:00:00Z",
  },
];

const sampleTransactions: DashboardTransaction[] = [
  {
    id: "tx-1",
    accountId: sampleAccounts[1].id,
    accountName: "BCA Utama",
    categoryId: "cat-income",
    category: "Gaji",
    categoryColor: "#2f8e69",
    name: "Gaji Bulanan",
    date: "2026-12-10",
    amount: 5_000_000,
    type: "income",
    notes: "Bonus akhir tahun",
    syncVersion: 1,
    icon: "G",
  },
  {
    id: "tx-2",
    accountId: sampleAccounts[0].id,
    accountName: "Dompet Tunai",
    categoryId: "cat-food",
    category: "Makan & Minum",
    categoryColor: "#d8684c",
    name: "Ngopi Sore",
    date: "2026-12-18",
    amount: 75_000,
    type: "expense",
    notes: "Kopi susu",
    syncVersion: 1,
    icon: "K",
  },
  {
    id: "tx-3",
    accountId: sampleAccounts[0].id,
    accountName: "Dompet Tunai",
    categoryId: null,
    category: "Tanpa kategori",
    categoryColor: null,
    name: "Keperluan Rumah",
    date: "2026-10-01",
    amount: 120_000,
    type: "expense",
    notes: "Lain-lain",
    syncVersion: 1,
    icon: "L",
  },
];

describe("computeAccountSummaries", () => {
  it("computes balances from opening balance plus income minus expense per account", () => {
    const { summaries, totalBalance } = computeAccountSummaries(
      sampleAccounts,
      sampleTransactions,
    );

    expect(summaries[0].currentBalance).toBe(500_000 - 75_000 - 120_000);
    expect(summaries[0].transactionCount).toBe(2);
    expect(summaries[1].currentBalance).toBe(2_000_000 + 5_000_000);
    expect(summaries[1].transactionCount).toBe(1);
    expect(totalBalance).toBe(7_305_000);
  });
});

describe("filterTransactions", () => {
  const fixedNow = new Date("2026-12-19T12:00:00Z");

  it("filters by search query across name, category, account, and notes", () => {
    const result = filterTransactions(
      sampleTransactions,
      {
        query: "kopi",
        kind: "all",
        accountId: "all",
        categoryId: "all",
        period: "all",
      },
      fixedNow,
    );
    expect(result.map((item) => item.id)).toEqual(["tx-2"]);
  });

  it("filters by kind, account, uncategorized, and period/date range", () => {
    expect(
      filterTransactions(
        sampleTransactions,
        {
          query: "",
          kind: "expense",
          accountId: sampleAccounts[0].id,
          categoryId: "uncategorized",
          period: "all",
        },
        fixedNow,
      ).map((item) => item.id),
    ).toEqual(["tx-3"]);

    expect(
      filterTransactions(
        sampleTransactions,
        {
          query: "",
          kind: "all",
          accountId: "all",
          categoryId: "all",
          period: "this_month",
        },
        fixedNow,
      ).map((item) => item.id),
    ).toEqual(["tx-1", "tx-2"]);

    expect(
      filterTransactions(
        sampleTransactions,
        {
          query: "",
          kind: "all",
          accountId: "all",
          categoryId: "all",
          period: "custom",
          dateFrom: "2026-12-15",
          dateTo: "2026-12-19",
        },
        fixedNow,
      ).map((item) => item.id),
    ).toEqual(["tx-2"]);
  });
});

describe("financeService CRUD guards", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("rejects all write actions when unauthenticated", async () => {
    vi.spyOn(supabase.auth, "getSession").mockResolvedValue({
      data: { session: null },
      error: null,
    });
    const fromSpy = vi.spyOn(supabase, "from");

    await expect(
      createFinanceAccount({ name: "BCA", type: "bank", openingBalance: 0 }),
    ).rejects.toBeInstanceOf(AuthRequiredError);
    await expect(
      updateFinanceAccount(sampleAccounts[0].id, {
        name: "BCA",
        type: "bank",
        openingBalance: 0,
      }),
    ).rejects.toBeInstanceOf(AuthRequiredError);
    await expect(deleteFinanceAccount(sampleAccounts[0].id)).rejects.toBeInstanceOf(
      AuthRequiredError,
    );
    await expect(
      createFinanceCategory({ name: "Obat", kind: "expense", color: "#3158d4" }),
    ).rejects.toBeInstanceOf(AuthRequiredError);
    await expect(
      updateFinanceCategory("cat-1", {
        name: "Obat",
        kind: "expense",
        color: "#3158d4",
      }),
    ).rejects.toBeInstanceOf(AuthRequiredError);
    await expect(deleteFinanceCategory("cat-1")).rejects.toBeInstanceOf(
      AuthRequiredError,
    );
    await expect(
      createFinanceTransaction({
        name: "Kopi",
        amount: 20000,
        kind: "expense",
        accountId: sampleAccounts[0].id,
        categoryId: null,
        transactionDate: "2026-12-19",
        notes: null,
      }),
    ).rejects.toBeInstanceOf(AuthRequiredError);
    await expect(
      updateFinanceTransaction("tx-1", {
        name: "Kopi",
        amount: 20000,
        kind: "expense",
        accountId: sampleAccounts[0].id,
        categoryId: null,
        transactionDate: "2026-12-19",
        notes: null,
      }),
    ).rejects.toBeInstanceOf(AuthRequiredError);
    await expect(deleteFinanceTransaction("tx-1")).rejects.toBeInstanceOf(
      AuthRequiredError,
    );

    expect(fromSpy).not.toHaveBeenCalled();
  });

  it("prevents deleting the last active account or an account with active transactions", async () => {
    mockVerifiedSession();
    const fromMock = vi.spyOn(supabase, "from");

    // Case 1: Only 1 active account remains.
    fromMock.mockImplementationOnce(() => {
      const chain = {
        select: () => chain,
        eq: () => chain,
        is: async () => ({
          data: [{ id: sampleAccounts[0].id, sync_version: 1 }],
          error: null,
        }),
      };
      return chain as never;
    });

    await expect(deleteFinanceAccount(sampleAccounts[0].id)).rejects.toThrow(
      /Minimal satu dompet aktif/,
    );

    // Case 2: 2 accounts exist, but target still has 1 active transaction.
    fromMock
      .mockImplementationOnce(() => {
        const chain = {
          select: () => chain,
          eq: () => chain,
          is: async () => ({
            data: [
              { id: sampleAccounts[0].id, sync_version: 1 },
              { id: sampleAccounts[1].id, sync_version: 1 },
            ],
            error: null,
          }),
        };
        return chain as never;
      })
      .mockImplementationOnce(() => {
        const chain = {
          select: () => chain,
          eq: () => chain,
          is: async () => ({ count: 1, error: null }),
        };
        return chain as never;
      })
      .mockImplementationOnce(() => {
        const chain = {
          select: () => chain,
          eq: () => chain,
          is: () => chain,
          like: async () => ({ count: 0, error: null }),
        };
        return chain as never;
      });

    await expect(deleteFinanceAccount(sampleAccounts[0].id)).rejects.toThrow(
      /masih memiliki transaksi aktif/,
    );
  });

  it("soft-deletes transactions and categories with incremented sync_version", async () => {
    mockVerifiedSession();
    const updates: Array<{ table: string; payload: Record<string, unknown> }> =
      [];

    vi.spyOn(supabase, "from").mockImplementation((table: string) => {
      const chain = {
        select: () => chain,
        eq: () => chain,
        is: () => chain,
        maybeSingle: async () => ({ data: { sync_version: 3 }, error: null }),
        update: (payload: Record<string, unknown>) => {
          updates.push({ table, payload });
          const updateChain = {
            eq: () => updateChain,
            then: (resolve: (val: unknown) => unknown) =>
              resolve({ error: null }),
          };
          return updateChain;
        },
      };
      return chain as never;
    });

    await deleteFinanceTransaction("tx-1");
    await deleteFinanceCategory("cat-1");

    expect(updates).toHaveLength(2);
    expect(updates[0].table).toBe("transactions");
    expect(updates[0].payload.sync_version).toBe(4);
    expect(typeof updates[0].payload.deleted_at).toBe("string");

    expect(updates[1].table).toBe("categories");
    expect(updates[1].payload.sync_version).toBe(4);
    expect(typeof updates[1].payload.deleted_at).toBe("string");
  });
});
