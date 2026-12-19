import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Session, User } from "@supabase/supabase-js";
import App from "../../../App";
import { AuthProvider } from "../../../lib/authContext";
import { supabase } from "../../../lib/supabase";
import * as financeService from "../../../lib/financeService";
import type { LocalAccount, LocalCategory } from "../../../lib/localStore";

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

const initialAccount: LocalAccount = {
  id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  user_id: USER_ID,
  name: "Dompet Tunai",
  type: "cash",
  opening_balance: 500_000,
  currency: "IDR",
  sync_version: 1,
  deleted_at: null,
  created_at: "2026-12-01T00:00:00Z",
  updated_at: "2026-12-01T00:00:00Z",
};

const initialCategories: LocalCategory[] = [
  {
    id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
    user_id: USER_ID,
    name: "Makan & Minum",
    kind: "expense",
    color: "#d8684c",
    icon: null,
    sync_version: 1,
    deleted_at: null,
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
  },
  {
    id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
    user_id: USER_ID,
    name: "Gaji",
    kind: "income",
    color: "#2f8e69",
    icon: null,
    sync_version: 1,
    deleted_at: null,
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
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

describe("Phase 4 finance CRUD views", () => {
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
      accounts: [initialAccount],
      categories: initialCategories,
      transactions: [
        {
          id: "tx-1",
          accountId: initialAccount.id,
          accountName: initialAccount.name,
          categoryId: initialCategories[0].id,
          category: "Makan & Minum",
          categoryColor: "#d8684c",
          name: "Nasi padang",
          date: "2026-12-19",
          amount: 45_000,
          type: "expense",
          notes: "Bungkus kantor",
          syncVersion: 1,
          icon: "NP",
        },
      ],
      defaultAccountId: initialAccount.id,
      openingBalanceTotal: 500_000,
      syncStateLabel: "Tersinkron",
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("supports creating, editing, and deleting a Dompet", async () => {
    const user = userEvent.setup();
    const createAccountSpy = vi
      .spyOn(financeService, "createFinanceAccount")
      .mockResolvedValue({
        account: {
          ...initialAccount,
          id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
          name: "BCA Utama",
          type: "bank",
          opening_balance: 2_000_000,
        },
        syncStateLabel: "Tersinkron",
      });
    const updateAccountSpy = vi
      .spyOn(financeService, "updateFinanceAccount")
      .mockResolvedValue({
        account: {
          ...initialAccount,
          id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
          name: "BCA Prioritas",
          type: "bank",
          opening_balance: 3_000_000,
          sync_version: 2,
        },
        syncStateLabel: "Tersinkron",
      });
    const deleteAccountSpy = vi
      .spyOn(financeService, "deleteFinanceAccount")
      .mockResolvedValue({ syncStateLabel: "Tersinkron" });

    renderDashboard();
    await screen.findByText("Saldo tersedia");

    await user.click(screen.getByRole("button", { name: "Dompet" }));
    expect(await screen.findByText("Dompet Tunai")).toBeInTheDocument();

    // Create
    await user.click(screen.getByRole("button", { name: "Tambah dompet" }));
    await user.type(await screen.findByLabelText("Nama dompet"), "BCA Utama");
    await user.selectOptions(screen.getByLabelText("Jenis dompet"), "bank");
    const balanceInput = screen.getByLabelText("Saldo awal (IDR)");
    await user.clear(balanceInput);
    await user.type(balanceInput, "2000000");
    await user.click(screen.getByRole("button", { name: "Simpan dompet" }));

    await waitFor(() => {
      expect(createAccountSpy).toHaveBeenCalledWith({
        name: "BCA Utama",
        type: "bank",
        openingBalance: 2_000_000,
      });
    });
    expect(await screen.findByText("BCA Utama")).toBeInTheDocument();

    // Edit
    await user.click(
      screen.getByRole("button", { name: "Ubah dompet BCA Utama" }),
    );
    const editName = screen.getByLabelText("Nama dompet");
    await user.clear(editName);
    await user.type(editName, "BCA Prioritas");
    await user.click(screen.getByRole("button", { name: "Simpan perubahan" }));

    await waitFor(() => {
      expect(updateAccountSpy).toHaveBeenCalledWith(
        "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
        expect.objectContaining({ name: "BCA Prioritas" }),
      );
    });
    expect(await screen.findByText("BCA Prioritas")).toBeInTheDocument();

    // Delete
    await user.click(
      screen.getByRole("button", { name: "Hapus dompet BCA Prioritas" }),
    );
    const dialog = screen.getByRole("alertdialog");
    await user.click(within(dialog).getByRole("button", { name: "Hapus" }));

    await waitFor(() => {
      expect(deleteAccountSpy).toHaveBeenCalledWith(
        "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      );
    });
    await waitFor(() => {
      expect(screen.queryByText("BCA Prioritas")).not.toBeInTheDocument();
    });
  });

  it("supports creating, editing, and deleting a Kategori", async () => {
    const user = userEvent.setup();
    const createCategorySpy = vi
      .spyOn(financeService, "createFinanceCategory")
      .mockResolvedValue({
        category: {
          ...initialCategories[0],
          id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
          name: "Kesehatan",
          color: "#2f8e69",
        },
        syncStateLabel: "Tersinkron",
      });
    const updateCategorySpy = vi
      .spyOn(financeService, "updateFinanceCategory")
      .mockResolvedValue({
        category: {
          ...initialCategories[0],
          id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
          name: "Medis",
          color: "#2f8e69",
          sync_version: 2,
        },
        syncStateLabel: "Tersinkron",
      });
    const deleteCategorySpy = vi
      .spyOn(financeService, "deleteFinanceCategory")
      .mockResolvedValue({ syncStateLabel: "Tersinkron" });

    renderDashboard();
    await screen.findByText("Saldo tersedia");

    await user.click(screen.getByRole("button", { name: "Kategori" }));
    expect(await screen.findByText("Makan & Minum")).toBeInTheDocument();

    // Create
    await user.click(screen.getByRole("button", { name: "Tambah kategori" }));
    await user.type(
      await screen.findByLabelText("Nama kategori"),
      "Kesehatan",
    );
    await user.click(screen.getByRole("radio", { name: "Warna #2f8e69" }));
    await user.click(screen.getByRole("button", { name: "Simpan kategori" }));

    await waitFor(() => {
      expect(createCategorySpy).toHaveBeenCalledWith({
        name: "Kesehatan",
        kind: "expense",
        color: "#2f8e69",
      });
    });
    expect(await screen.findByText("Kesehatan")).toBeInTheDocument();

    // Edit
    await user.click(
      screen.getByRole("button", { name: "Ubah kategori Kesehatan" }),
    );
    const editInput = screen.getByLabelText("Nama kategori");
    await user.clear(editInput);
    await user.type(editInput, "Medis");
    await user.click(screen.getByRole("button", { name: "Simpan perubahan" }));

    await waitFor(() => {
      expect(updateCategorySpy).toHaveBeenCalled();
    });
    expect(await screen.findByText("Medis")).toBeInTheDocument();

    // Delete
    await user.click(
      screen.getByRole("button", { name: "Hapus kategori Medis" }),
    );
    await user.click(
      within(screen.getByRole("alertdialog")).getByRole("button", {
        name: "Hapus",
      }),
    );

    await waitFor(() => {
      expect(deleteCategorySpy).toHaveBeenCalledWith(
        "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
      );
    });
    await waitFor(() => {
      expect(screen.queryByText("Medis")).not.toBeInTheDocument();
    });
  });

  it("supports searching, filtering, editing, and deleting Transaksi", async () => {
    const user = userEvent.setup();
    const updateTxSpy = vi
      .spyOn(financeService, "updateFinanceTransaction")
      .mockResolvedValue({
        transaction: {
          id: "tx-1",
          accountId: initialAccount.id,
          accountName: initialAccount.name,
          categoryId: initialCategories[0].id,
          category: "Makan & Minum",
          categoryColor: "#d8684c",
          name: "Nasi padang lengkap",
          date: "2026-12-19",
          amount: 60_000,
          type: "expense",
          notes: "Bungkus kantor",
          syncVersion: 2,
          icon: "NP",
        },
        syncStateLabel: "Tersinkron",
      });
    const deleteTxSpy = vi
      .spyOn(financeService, "deleteFinanceTransaction")
      .mockResolvedValue({ syncStateLabel: "Tersinkron" });

    renderDashboard();
    await screen.findByText("Saldo tersedia");

    await user.click(screen.getByRole("button", { name: "Transaksi" }));
    expect(await screen.findByText("Nasi padang")).toBeInTheDocument();

    // Search miss & reset
    const searchInput = screen.getByLabelText("Cari transaksi");
    await user.type(searchInput, "tiket pesawat");
    expect(
      await screen.findByText(/Tidak ada transaksi yang cocok/),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Reset filter" }));
    expect(await screen.findByText("Nasi padang")).toBeInTheDocument();

    // Edit
    await user.click(
      screen.getByRole("button", { name: "Ubah transaksi Nasi padang" }),
    );
    const amountInput = await screen.findByLabelText("Jumlah (IDR)");
    await user.clear(amountInput);
    await user.type(amountInput, "60000");
    await user.click(screen.getByRole("button", { name: "Simpan perubahan" }));

    await waitFor(() => {
      expect(updateTxSpy).toHaveBeenCalledWith(
        "tx-1",
        expect.objectContaining({ amount: 60_000 }),
        expect.any(Object),
      );
    });
    expect(await screen.findByText("Nasi padang lengkap")).toBeInTheDocument();

    // Delete
    await user.click(
      screen.getByRole("button", { name: "Hapus transaksi Nasi padang lengkap" }),
    );
    await user.click(
      within(screen.getByRole("alertdialog")).getByRole("button", {
        name: "Hapus",
      }),
    );

    await waitFor(() => {
      expect(deleteTxSpy).toHaveBeenCalledWith("tx-1");
    });
    expect(
      await screen.findByText(/Belum ada transaksi tercatat/),
    ).toBeInTheDocument();
  });
});
