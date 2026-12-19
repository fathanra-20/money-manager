import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Session, User } from "@supabase/supabase-js";
import App from "../../../App";
import { AuthProvider } from "../../../lib/authContext";
import { supabase } from "../../../lib/supabase";
import * as financeService from "../../../lib/financeService";
import * as syncConflictService from "../../../lib/syncConflictService";
import * as exportService from "../../../lib/exportService";
import type { SyncConflictRecord } from "../../../lib/syncConflictService";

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

const sampleConflict: SyncConflictRecord = {
  id: "conf-101",
  user_id: USER_ID,
  entity_type: "transaction",
  entity_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  local_payload: {
    name: "Makan siang (lokal)",
    kind: "expense",
    transaction_date: "2026-12-19",
    amount: 45_000,
    sync_version: 2,
  },
  remote_payload: {
    name: "Makan siang (server)",
    kind: "expense",
    transaction_date: "2026-12-19",
    amount: 52_000,
    sync_version: 3,
  },
  status: "pending",
  resolution: null,
  created_at: "2026-12-19T12:00:00Z",
  resolved_at: null,
};

function makeUser(fullName = "Fathan"): User {
  return {
    id: USER_ID,
    app_metadata: {},
    user_metadata: { full_name: fullName },
    aud: "authenticated",
    created_at: "2026-12-19T00:00:00Z",
    email: "fathan@example.com",
    email_confirmed_at: "2026-12-19T01:00:00Z",
  };
}

function makeSession(user = makeUser()): Session {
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

describe("Phase 6 settings, conflict resolution, and export UI", () => {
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
      accounts: [
        {
          id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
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
      ],
      categories: [],
      budgets: [],
      transactions: [
        {
          id: "tx-1",
          accountId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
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
      conflicts: [sampleConflict],
      pendingOutboxCount: 0,
      defaultAccountId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      openingBalanceTotal: 500_000,
      syncStateLabel: "Tersinkron",
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("opens Settings via conflict banner, resolves conflict, updates profile & password, and exports CSV/JSON", async () => {
    const user = userEvent.setup();

    const updateUserSpy = vi
      .spyOn(supabase.auth, "updateUser")
      .mockResolvedValueOnce({
        data: { user: makeUser("Fathan Rafif") },
        error: null,
      })
      .mockResolvedValueOnce({
        data: { user: makeUser("Fathan Rafif") },
        error: null,
      });

    const resolveSpy = vi
      .spyOn(syncConflictService, "resolveSyncConflict")
      .mockResolvedValue(undefined);

    const saveSpy = vi
      .spyOn(exportService, "saveExportFile")
      .mockImplementation(async (fileName) => ({
        mode: "web",
        fileName,
      }));

    renderDashboard();

    // Conflict banner appears on Ringkasan
    expect(
      await screen.findByText(/Terdapat 1 konflik sinkronisasi/),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Tinjau konflik" }));

    // Side-by-side conflict details appear in SettingsView
    expect(
      await screen.findByText("Makan siang (lokal)"),
    ).toBeInTheDocument();
    expect(screen.getByText("Makan siang (server)")).toBeInTheDocument();

    // Resolve using server version and ensure next reload returns 0 conflicts
    vi.spyOn(financeService, "loadDashboardFinanceData").mockResolvedValueOnce({
      accounts: [],
      categories: [],
      budgets: [],
      transactions: [],
      conflicts: [],
      pendingOutboxCount: 0,
      defaultAccountId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      openingBalanceTotal: 0,
      syncStateLabel: "Tersinkron",
    });

    await user.click(
      screen.getByRole("button", { name: "Gunakan versi server" }),
    );
    await waitFor(() => {
      expect(resolveSpy).toHaveBeenCalledWith(sampleConflict, "remote");
    });
    expect(
      await screen.findByText(/Tidak ada konflik sinkronisasi yang tertunda/),
    ).toBeInTheDocument();

    // Update display name
    const nameInput = screen.getByLabelText("Nama tampilan");
    await user.clear(nameInput);
    await user.type(nameInput, "Fathan Rafif");
    await user.click(screen.getByRole("button", { name: "Simpan profil" }));

    await waitFor(() => {
      expect(updateUserSpy).toHaveBeenCalledWith({
        data: { full_name: "Fathan Rafif" },
      });
    });
    expect(
      await screen.findByText("Nama tampilan berhasil diperbarui."),
    ).toBeInTheDocument();
    expect(screen.getByText("Fathan Rafif")).toBeInTheDocument();

    // Update password
    await user.type(screen.getByLabelText("Password baru"), "RahasiaBaru123");
    await user.type(
      screen.getByLabelText("Konfirmasi password baru"),
      "RahasiaBaru123",
    );
    await user.click(screen.getByRole("button", { name: "Perbarui password" }));

    await waitFor(() => {
      expect(updateUserSpy).toHaveBeenCalledWith({
        password: "RahasiaBaru123",
      });
    });
    expect(
      await screen.findByText("Password akun berhasil diperbarui."),
    ).toBeInTheDocument();

    // Export CSV & JSON
    await user.click(
      screen.getByRole("button", { name: "Ekspor Transaksi (CSV)" }),
    );
    await waitFor(() => {
      expect(saveSpy).toHaveBeenCalledWith(
        expect.stringMatching(/^arca-transaksi-.*\.csv$/),
        "text/csv;charset=utf-8",
        expect.any(String),
      );
    });

    await user.click(
      screen.getByRole("button", { name: "Ekspor Cadangan Lengkap (JSON)" }),
    );
    await waitFor(() => {
      expect(saveSpy).toHaveBeenCalledWith(
        expect.stringMatching(/^arca-cadangan-.*\.json$/),
        "application/json;charset=utf-8",
        expect.any(String),
      );
    });
  });
});
