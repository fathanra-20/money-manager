import { render, screen, within } from "@testing-library/react";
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

describe("Android & mobile bottom navbar", () => {
  const originalUserAgent = navigator.userAgent;

  beforeEach(() => {
    Object.defineProperty(window.navigator, "userAgent", {
      value:
        "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
      configurable: true,
    });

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
      budgets: [],
      transactions: [],
      conflicts: [],
      pendingOutboxCount: 0,
      defaultAccountId: initialAccount.id,
      openingBalanceTotal: initialAccount.opening_balance,
      syncStateLabel: "Tersinkron",
    });
  });

  afterEach(() => {
    Object.defineProperty(window.navigator, "userAgent", {
      value: originalUserAgent,
      configurable: true,
    });
    vi.restoreAllMocks();
  });

  it("renders bottom navbar without hamburger menu on Android and switches tabs", async () => {
    const user = userEvent.setup();
    renderDashboard();

    const nav = await screen.findByRole("navigation", {
      name: "Navigasi utama",
    });
    expect(nav.className).toContain("bottom-navbar");
    expect(screen.queryByRole("button", { name: /buka menu/i })).toBeNull();

    expect(
      within(nav).getByRole("button", { name: "Ringkasan" }),
    ).toBeInTheDocument();
    expect(
      within(nav).getByRole("button", { name: "Transaksi" }),
    ).toBeInTheDocument();
    expect(
      within(nav).getByRole("button", { name: "Dompet" }),
    ).toBeInTheDocument();
    expect(
      within(nav).getByRole("button", { name: "Anggaran" }),
    ).toBeInTheDocument();
    expect(
      within(nav).getByRole("button", { name: "Lainnya" }),
    ).toBeInTheDocument();

    await user.click(within(nav).getByRole("button", { name: "Dompet" }));
    expect(
      await screen.findByRole("heading", { level: 1, name: "Dompet" }),
    ).toBeInTheDocument();
  });

  it("opens Lainnya bottom sheet with secondary menus and closes after selection", async () => {
    const user = userEvent.setup();
    renderDashboard();

    const nav = await screen.findByRole("navigation", {
      name: "Navigasi utama",
    });
    const moreBtn = within(nav).getByRole("button", { name: "Lainnya" });
    await user.click(moreBtn);

    const dialog = await screen.findByRole("dialog", { name: "Menu lainnya" });
    expect(
      within(dialog).getByRole("button", { name: /Kategori/i }),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByRole("button", { name: /Berulang/i }),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByRole("button", { name: /Pengaturan/i }),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByRole("button", { name: /Bantuan/i }),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByRole("button", { name: "Keluar" }),
    ).toBeInTheDocument();

    await user.click(within(dialog).getByRole("button", { name: /Kategori/i }));
    expect(
      await screen.findByRole("heading", { level: 1, name: "Kategori" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: "Menu lainnya" })).toBeNull();
  });
});
