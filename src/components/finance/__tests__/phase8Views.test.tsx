import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Session, User } from "@supabase/supabase-js";
import App from "../../../App";
import { AuthProvider } from "../../../lib/authContext";
import { supabase } from "../../../lib/supabase";
import * as financeService from "../../../lib/financeService";
import {
  saveRecurringRules,
  type RecurringRule,
} from "../../../lib/recurringService";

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
const ACCT_CASH = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const ACCT_BANK = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

function makeUser(): User {
  return {
    id: USER_ID,
    app_metadata: {},
    user_metadata: { full_name: "Fathan" },
    aud: "authenticated",
    created_at: "2026-12-19T00:00:00Z",
    email: "fathan@example.com",
    email_confirmed_at: "2026-12-19T01:00:00Z",
  };
}

function makeSession(): Session {
  return {
    access_token: "token",
    refresh_token: "refresh",
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    token_type: "bearer",
    user: makeUser(),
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

describe("Phase 8 recurring transactions, CSV/JSON import, help modal, and shortcuts", () => {
  beforeEach(() => {
    window.localStorage.clear();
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
      accounts: [
        {
          id: ACCT_CASH,
          user_id: USER_ID,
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
          id: ACCT_BANK,
          user_id: USER_ID,
          name: "BCA Utama",
          type: "bank",
          opening_balance: 2_000_000,
          currency: "IDR",
          sync_version: 1,
          deleted_at: null,
          created_at: "2026-12-01T00:00:00Z",
          updated_at: "2026-12-01T00:00:00Z",
        },
      ],
      categories: [],
      budgets: [],
      transactions: [
        {
          id: "tx-existing",
          accountId: ACCT_CASH,
          accountName: "Dompet Tunai",
          categoryId: null,
          category: "Tanpa kategori",
          categoryColor: null,
          name: "Kopi pagi",
          date: "2026-12-19",
          amount: 25_000,
          type: "expense",
          notes: null,
          syncVersion: 1,
          icon: "KP",
        },
      ],
      conflicts: [],
      pendingOutboxCount: 0,
      defaultAccountId: ACCT_CASH,
      openingBalanceTotal: 2_500_000,
      syncStateLabel: "Tersinkron",
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("supports creating, posting now, pausing, and deleting a recurring schedule", async () => {
    const user = userEvent.setup();
    const createTxSpy = vi
      .spyOn(financeService, "createFinanceTransaction")
      .mockResolvedValue({
        transaction: {
          id: "tx-rec-1",
          accountId: ACCT_CASH,
          accountName: "Dompet Tunai",
          categoryId: null,
          category: "Tanpa kategori",
          categoryColor: null,
          name: "Langganan Cloud",
          date: "2026-12-20",
          amount: 150_000,
          type: "expense",
          notes: null,
          syncVersion: 1,
          icon: "LC",
        },
        syncStateLabel: "Tersinkron",
      });

    renderDashboard();
    await screen.findByText("Saldo tersedia");

    await user.click(screen.getByRole("button", { name: "Berulang" }));
    await user.click(
      await screen.findByRole("button", { name: "Tambah jadwal" }),
    );

    await user.type(
      await screen.findByLabelText("Nama jadwal"),
      "Langganan Cloud",
    );
    await user.type(screen.getByLabelText("Jumlah (IDR)"), "150000");
    await user.click(screen.getByRole("button", { name: "Simpan jadwal" }));

    expect(await screen.findByText("Langganan Cloud")).toBeInTheDocument();

    // Post immediately
    await user.click(screen.getByRole("button", { name: "Catat sekarang" }));
    await waitFor(() => {
      expect(createTxSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          name: "Langganan Cloud",
          amount: 150_000,
          kind: "expense",
        }),
        expect.any(Object),
      );
    });
    expect(await screen.findByText(/1 transaksi dicatat/)).toBeInTheDocument();

    // Pause and resume
    await user.click(screen.getByRole("button", { name: "Jeda" }));
    expect(await screen.findByText("Dijeda")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Aktifkan" }));
    const card = (await screen.findByText("Langganan Cloud")).closest(
      "article",
    )!;
    expect(within(card).getByText("Aktif")).toBeInTheDocument();

    // Delete
    await user.click(
      screen.getByRole("button", { name: "Hapus jadwal Langganan Cloud" }),
    );
    await user.click(
      within(screen.getByRole("alertdialog")).getByRole("button", {
        name: "Hapus",
      }),
    );
    await waitFor(() => {
      expect(screen.queryByText("Langganan Cloud")).not.toBeInTheDocument();
    });
  });

  it("shows due recurring banner on Ringkasan and posts due item in one click", async () => {
    const user = userEvent.setup();
    const dueRule: RecurringRule = {
      id: "rec-due-1",
      userId: USER_ID,
      name: "Sewa Kos",
      kind: "expense",
      amount: 1_200_000,
      accountId: ACCT_BANK,
      toAccountId: null,
      categoryId: null,
      notes: null,
      frequency: "monthly",
      nextRunDate: "2026-12-01",
      endDate: null,
      isActive: true,
      lastGeneratedDate: null,
      createdAt: "2026-11-01T00:00:00Z",
      updatedAt: "2026-11-01T00:00:00Z",
    };
    saveRecurringRules(USER_ID, [dueRule]);

    const createTxSpy = vi
      .spyOn(financeService, "createFinanceTransaction")
      .mockResolvedValue({
        transaction: {
          id: "tx-due-1",
          accountId: ACCT_BANK,
          accountName: "BCA Utama",
          categoryId: null,
          category: "Tanpa kategori",
          categoryColor: null,
          name: "Sewa Kos",
          date: "2026-12-01",
          amount: 1_200_000,
          type: "expense",
          notes: null,
          syncVersion: 1,
          icon: "SK",
        },
        syncStateLabel: "Tersinkron",
      });

    renderDashboard();
    await screen.findByText(/1 jadwal transaksi berulang telah jatuh tempo/);

    await user.click(screen.getByRole("button", { name: "Catat jatuh tempo" }));
    await waitFor(() => {
      expect(createTxSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          name: "Sewa Kos",
          amount: 1_200_000,
          transactionDate: "2026-12-01",
        }),
        expect.any(Object),
      );
    });
    await waitFor(() => {
      expect(
        screen.queryByText(/jadwal transaksi berulang telah jatuh tempo/),
      ).not.toBeInTheDocument();
    });
  });

  it("opens HelpModal via Bantuan button and supports keyboard shortcuts", async () => {
    const user = userEvent.setup();
    renderDashboard();
    await screen.findByText("Saldo tersedia");

    // Open via topbar Bantuan button
    await user.click(screen.getByRole("button", { name: "Bantuan" }));
    expect(
      await screen.findByRole("dialog", { name: "Bantuan & Pintasan Keyboard" }),
    ).toBeInTheDocument();
    await user.keyboard("{Escape}");
    await waitFor(() => {
      expect(
        screen.queryByRole("dialog", { name: "Bantuan & Pintasan Keyboard" }),
      ).not.toBeInTheDocument();
    });

    // Open via '?' shortcut
    await user.keyboard("?");
    expect(
      await screen.findByRole("dialog", { name: "Bantuan & Pintasan Keyboard" }),
    ).toBeInTheDocument();
    await user.keyboard("{Escape}");

    // Jump to Transaksi via '2'
    await user.keyboard("2");
    expect(
      await screen.findByLabelText("Cari transaksi"),
    ).toBeInTheDocument();

    // Shortcuts ignored while typing in search input
    const searchInput = screen.getByLabelText("Cari transaksi");
    await user.click(searchInput);
    await user.type(searchInput, "n?");
    expect(
      screen.queryByRole("dialog", { name: "Bantuan & Pintasan Keyboard" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("dialog", { name: "Tambah transaksi" }),
    ).not.toBeInTheDocument();

    // Blur and press 'n' to open transaction modal
    searchInput.blur();
    await user.keyboard("n");
    expect(
      await screen.findByRole("dialog", { name: "Tambah transaksi" }),
    ).toBeInTheDocument();
  });

  it("previews and imports valid CSV rows from SettingsView while skipping duplicates and invalid rows", async () => {
    const user = userEvent.setup();
    const createTxSpy = vi
      .spyOn(financeService, "createFinanceTransaction")
      .mockResolvedValue({
        transaction: {
          id: "tx-imported-1",
          accountId: ACCT_CASH,
          accountName: "Dompet Tunai",
          categoryId: null,
          category: "Tanpa kategori",
          categoryColor: null,
          name: "Makan siang",
          date: "2026-12-18",
          amount: 45_000,
          type: "expense",
          notes: null,
          syncVersion: 1,
          icon: "MS",
        },
        syncStateLabel: "Tersinkron",
      });

    renderDashboard();
    await screen.findByText("Saldo tersedia");

    await user.click(screen.getByRole("button", { name: "Pengaturan" }));
    const fileInput = await screen.findByLabelText("Pilih berkas CSV");

    const csvContent = [
      "Tanggal,Jenis,Nama,Kategori,Dompet Asal,Dompet Tujuan,Jumlah (IDR),Catatan",
      "2026-12-18,Pengeluaran,Makan siang,,Dompet Tunai,,45000,Warung",
      "2026-12-19,Pengeluaran,Kopi pagi,,Dompet Tunai,,25000,",
      "invalid-date,Pengeluaran,Rusak,,Dompet Tunai,,10000,",
    ].join("\n");

    const file = new File([csvContent], "riwayat.csv", { type: "text/csv" });
    await user.upload(fileInput, file);

    const preview = await screen.findByRole("region", {
      name: "Pratinjau impor CSV",
    });
    expect(within(preview).getByText("1 siap diimpor")).toBeInTheDocument();
    expect(within(preview).getByText("1 duplikat")).toBeInTheDocument();
    expect(within(preview).getByText("1 tidak valid")).toBeInTheDocument();

    await user.click(
      within(preview).getByRole("button", { name: "Jalankan impor" }),
    );

    await waitFor(() => {
      expect(createTxSpy).toHaveBeenCalledTimes(1);
    });
    expect(
      await screen.findByText(/1 transaksi ditambahkan, 1 duplikat dilewati/),
    ).toBeInTheDocument();
  });
});
