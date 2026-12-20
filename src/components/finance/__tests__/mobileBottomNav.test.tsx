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
    window.localStorage.removeItem("arca.theme");
    delete document.documentElement.dataset.platform;
    document.documentElement.dataset.theme = "light";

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
    delete document.documentElement.dataset.platform;
    window.localStorage.removeItem("arca.theme");
    vi.restoreAllMocks();
  });

  it("places Tambah transaksi in center navbar, borderless search left of profile, and sets Android safe-area dataset", async () => {
    const user = userEvent.setup();
    renderDashboard();

    const nav = await screen.findByRole("navigation", {
      name: "Navigasi utama",
    });
    expect(nav.className).toContain("bottom-navbar");
    expect(document.documentElement.dataset.platform).toBe("android");
    expect(screen.queryByRole("button", { name: /buka menu/i })).toBeNull();

    const navButtons = within(nav).getAllByRole("button");
    expect(navButtons.map((btn) => btn.getAttribute("aria-label") || btn.textContent?.trim())).toEqual([
      "Ringkasan",
      "Transaksi",
      "Tambah transaksi",
      "Dompet",
      "Anggaran",
    ]);

    const header = screen.getByRole("banner");
    const headerButtons = within(header).getAllByRole("button");
    expect(headerButtons).toHaveLength(2);
    expect(headerButtons[0]).toHaveAttribute("aria-label", "Cari");
    expect(headerButtons[0].className).toContain("icon-button--borderless");
    expect(headerButtons[1]).toHaveAttribute(
      "aria-label",
      "Profil dan menu lainnya",
    );
    expect(headerButtons[1].className).toContain("topbar-profile-button");
    expect(
      within(header).queryByRole("button", { name: "Tambah transaksi" }),
    ).toBeNull();
    expect(
      within(header).queryByRole("button", { name: /mode (gelap|terang)/i }),
    ).toBeNull();

    await user.click(within(nav).getByRole("button", { name: "Dompet" }));
    expect(
      await screen.findByRole("heading", { level: 1, name: "Dompet" }),
    ).toBeInTheDocument();

    await user.click(
      within(nav).getByRole("button", { name: "Tambah transaksi" }),
    );
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
  });

  it("opens profile menu with dark mode toggle and secondary routes from top-right profile button", async () => {
    const user = userEvent.setup();
    renderDashboard();

    const header = await screen.findByRole("banner");
    const profileBtn = within(header).getByRole("button", {
      name: "Profil dan menu lainnya",
    });
    await user.click(profileBtn);

    const dialog = await screen.findByRole("dialog", {
      name: "Menu profil dan lainnya",
    });
    const themeToggle = within(dialog).getByRole("button", {
      name: /Aktifkan mode (gelap|terang)/i,
    });
    const initialTheme = document.documentElement.dataset.theme;
    await user.click(themeToggle);
    expect(document.documentElement.dataset.theme).not.toBe(initialTheme);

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
    expect(
      screen.queryByRole("dialog", { name: "Menu profil dan lainnya" }),
    ).toBeNull();
  });
});
