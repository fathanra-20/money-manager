import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Session, User } from "@supabase/supabase-js";
import App from "../../../App";
import { AuthProvider } from "../../../lib/authContext";
import { supabase } from "../../../lib/supabase";
import * as financeService from "../../../lib/financeService";
import type {
  LocalAccount,
  LocalBudget,
  LocalCategory,
} from "../../../lib/localStore";

vi.mock("recharts", () => ({
  ResponsiveContainer: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="chart-container">{children}</div>
  ),
  AreaChart: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  Area: () => null,
  Tooltip: () => null,
  XAxis: () => null,
  YAxis: () => null,
}));

const USER_ID = "11111111-1111-4111-8111-111111111111";
const ACCT_CASH = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ACCT_BANK = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const CAT_FOOD = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

const initialAccounts: LocalAccount[] = [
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

const initialCategories: LocalCategory[] = [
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

function makeSession(): Session {
  const user: User = {
    id: USER_ID,
    app_metadata: {},
    user_metadata: { full_name: "Fathan" },
    aud: "authenticated",
    created_at: "2026-12-19T00:00:00Z",
    email: "fathan@example.com",
    email_confirmed_at: "2026-12-19T01:00:00Z",
  };
  return {
    access_token: "token",
    refresh_token: "refresh",
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    token_type: "bearer",
    user,
  };
}

function renderDashboard() {
  window.history.replaceState({}, "", "/");
  return render(
    <AuthProvider>
      <App />
    </AuthProvider>,
  );
}

describe("Phase 5 budgets, transfers, and analytics views", () => {
  beforeEach(() => {
    vi.spyOn(supabase.auth, "onAuthStateChange").mockReturnValue({
      data: {
        subscription: {
          id: "sub-1",
          callback: vi.fn(),
          unsubscribe: vi.fn(),
        },
      },
    });
    vi.spyOn(supabase.auth, "getSession").mockResolvedValue({
      data: { session: makeSession() },
      error: null,
    });
    vi.spyOn(supabase.auth, "startAutoRefresh").mockResolvedValue(undefined);
    vi.spyOn(supabase.auth, "stopAutoRefresh").mockResolvedValue(undefined);

    vi.spyOn(financeService, "loadDashboardFinanceData").mockResolvedValue({
      accounts: initialAccounts,
      categories: initialCategories,
      budgets: [],
      transactions: [
        {
          id: "tx-nov",
          accountId: ACCT_BANK,
          accountName: "BCA Utama",
          categoryId: null,
          category: "Gaji",
          categoryColor: "#2f8e69",
          name: "Gaji November",
          date: "2026-11-25",
          amount: 5_000_000,
          type: "income",
          notes: null,
          syncVersion: 1,
          icon: "GN",
        },
        {
          id: "tx-dec",
          accountId: ACCT_CASH,
          accountName: "Dompet Tunai",
          categoryId: CAT_FOOD,
          category: "Makan & Minum",
          categoryColor: "#d8684c",
          name: "Makan malam",
          date: "2026-12-18",
          amount: 600_000,
          type: "expense",
          notes: null,
          syncVersion: 1,
          icon: "MM",
        },
      ],
      defaultAccountId: ACCT_CASH,
      openingBalanceTotal: 2_500_000,
      syncStateLabel: "Tersinkron",
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("supports creating, editing, and deleting a Budget with over-budget warning", async () => {
    const user = userEvent.setup();
    const createdBudget: LocalBudget = {
      id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
      user_id: USER_ID,
      category_id: CAT_FOOD,
      name: "Makan Desember",
      amount: 500_000, // less than 600k spent -> exceeded!
      period_type: "monthly",
      starts_at: "2026-12-01",
      ends_at: null,
      sync_version: 1,
      deleted_at: null,
      created_at: "2026-12-01T00:00:00Z",
      updated_at: "2026-12-01T00:00:00Z",
    };

    const createSpy = vi
      .spyOn(financeService, "createFinanceBudget")
      .mockResolvedValue({
        budget: createdBudget,
        syncStateLabel: "Tersinkron",
      });
    const updateSpy = vi
      .spyOn(financeService, "updateFinanceBudget")
      .mockResolvedValue({
        budget: {
          ...createdBudget,
          name: "Makan Harian",
          amount: 1_000_000,
          sync_version: 2,
        },
        syncStateLabel: "Tersinkron",
      });
    const deleteSpy = vi
      .spyOn(financeService, "deleteFinanceBudget")
      .mockResolvedValue({ syncStateLabel: "Tersinkron" });

    renderDashboard();
    await screen.findByText("Saldo tersedia");

    await user.click(screen.getByRole("button", { name: "Anggaran" }));
    await user.click(
      await screen.findByRole("button", { name: "Tambah anggaran" }),
    );

    await user.type(
      await screen.findByLabelText("Nama anggaran"),
      "Makan Desember",
    );
    await user.selectOptions(
      screen.getByLabelText("Kategori pengeluaran"),
      CAT_FOOD,
    );
    await user.type(screen.getByLabelText("Batas anggaran (IDR)"), "500000");
    await user.click(screen.getByRole("button", { name: "Simpan anggaran" }));

    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          name: "Makan Desember",
          categoryId: CAT_FOOD,
          amount: 500_000,
          periodType: "monthly",
        }),
      );
    });
    expect(await screen.findByText("Makan Desember")).toBeInTheDocument();
    expect(
      screen.getByText(/1 anggaran melebihi batas/),
    ).toBeInTheDocument();

    // Edit
    await user.click(
      screen.getByRole("button", { name: "Ubah anggaran Makan Desember" }),
    );
    const nameInput = screen.getByLabelText("Nama anggaran");
    await user.clear(nameInput);
    await user.type(nameInput, "Makan Harian");
    const amountInput = screen.getByLabelText("Batas anggaran (IDR)");
    await user.clear(amountInput);
    await user.type(amountInput, "1000000");
    await user.click(screen.getByRole("button", { name: "Simpan perubahan" }));

    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalled();
    });
    expect(await screen.findByText("Makan Harian")).toBeInTheDocument();
    expect(screen.getByText("60% terpakai")).toBeInTheDocument();

    // Delete
    await user.click(
      screen.getByRole("button", { name: "Hapus anggaran Makan Harian" }),
    );
    await user.click(
      within(screen.getByRole("alertdialog")).getByRole("button", {
        name: "Hapus",
      }),
    );

    await waitFor(() => {
      expect(deleteSpy).toHaveBeenCalledWith(createdBudget.id);
    });
    await waitFor(() => {
      expect(screen.queryByText("Makan Harian")).not.toBeInTheDocument();
    });
  });

  it("creates a wallet-to-wallet Transfer without altering consolidated balance", async () => {
    const user = userEvent.setup();
    const createTxSpy = vi
      .spyOn(financeService, "createFinanceTransaction")
      .mockResolvedValue({
        transaction: {
          id: "tx-transfer-1",
          accountId: ACCT_CASH,
          accountName: "Dompet Tunai",
          toAccountId: ACCT_BANK,
          toAccountName: "BCA Utama",
          categoryId: null,
          category: "Transfer antar-dompet",
          categoryColor: "#3158d4",
          name: "Setor tunai",
          date: "2026-12-19",
          amount: 200_000,
          type: "transfer",
          notes: null,
          syncVersion: 1,
          icon: "⇄",
        },
        syncStateLabel: "Tersinkron",
      });

    renderDashboard();
    await screen.findByText("Saldo tersedia");
    const balanceBefore = await screen.findByText(/Rp\s*6\.900\.000/);
    expect(balanceBefore).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Tambah transaksi" }));
    await user.click(await screen.findByRole("radio", { name: "Transfer" }));
    await user.type(screen.getByLabelText("Nama transaksi"), "Setor tunai");
    await user.type(screen.getByLabelText("Jumlah (IDR)"), "200000");
    await user.selectOptions(screen.getByLabelText("Dari dompet"), ACCT_CASH);
    await user.selectOptions(screen.getByLabelText("Ke dompet"), ACCT_BANK);
    await user.click(screen.getByRole("button", { name: "Simpan transaksi" }));

    await waitFor(() => {
      expect(createTxSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          kind: "transfer",
          accountId: ACCT_CASH,
          toAccountId: ACCT_BANK,
          amount: 200_000,
        }),
        expect.any(Object),
      );
    });

    // Consolidated balance remains Rp 6.900.000
    expect(screen.getByText(/Rp\s*6\.900\.000/)).toBeInTheDocument();
    expect(screen.getByText("Setor tunai")).toBeInTheDocument();

    // Filter by Transfer on Transaksi tab
    await user.click(screen.getByRole("button", { name: "Transaksi" }));
    await user.selectOptions(
      await screen.findByLabelText("Filter jenis transaksi"),
      "transfer",
    );
    expect(screen.getByText("Setor tunai")).toBeInTheDocument();
    expect(screen.queryByText("Makan malam")).not.toBeInTheDocument();
  });

  it("updates period income/expense metrics when switching analytics period tabs", async () => {
    const user = userEvent.setup();
    renderDashboard();
    await screen.findByText("Saldo tersedia");

    // Default: Bulan ini (only Dec tx: income 0, expense 600k)
    const incomeCard = screen.getByText("Pemasukan").closest("article")!;
    expect(within(incomeCard).getByText(/Rp\s*0/)).toBeInTheDocument();
    expect(
      (await screen.findAllByText(/Rp\s*600\.000/)).length,
    ).toBeGreaterThan(0);

    // Switch to 6 bulan (includes Nov income 5M!)
    await user.click(screen.getByRole("tab", { name: "6 bulan" }));
    expect(
      await within(incomeCard).findByText(/Rp\s*5\.000\.000/),
    ).toBeInTheDocument();
    expect(screen.getAllByText("6 bulan terakhir").length).toBeGreaterThan(0);
  });
});
