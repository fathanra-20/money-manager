import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Session, User } from "@supabase/supabase-js";
import App from "../../App";
import { AuthProvider } from "../authContext";
import { supabase } from "../supabase";
import * as financeService from "../financeService";
import { THEME_STORAGE_KEY } from "../themeContext";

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

function mockAuthState(session: Session | null) {
  vi.spyOn(supabase.auth, "onAuthStateChange").mockReturnValue({
    data: {
      subscription: {
        id: "sub-theme",
        callback: vi.fn(),
        unsubscribe: vi.fn(),
      },
    },
  });
  if (session) {
    vi.spyOn(supabase.auth, "getSession").mockResolvedValue({
      data: { session },
      error: null,
    });
  } else {
    vi.spyOn(supabase.auth, "getSession").mockResolvedValue({
      data: { session: null },
      error: null,
    });
  }
  vi.spyOn(supabase.auth, "startAutoRefresh").mockResolvedValue(undefined);
  vi.spyOn(supabase.auth, "stopAutoRefresh").mockResolvedValue(undefined);
}

describe("Dark Mode & Theme Engine", () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.removeAttribute("data-theme");
    vi.spyOn(financeService, "loadDashboardFinanceData").mockResolvedValue({
      accounts: [],
      categories: [],
      budgets: [],
      transactions: [],
      conflicts: [],
      pendingOutboxCount: 0,
      defaultAccountId: "",
      openingBalanceTotal: 0,
      syncStateLabel: "Tersinkron",
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("toggles dark mode on the unauthenticated login page and persists preference", async () => {
    const user = userEvent.setup();
    mockAuthState(null);
    window.history.replaceState({}, "", "/login");

    render(
      <AuthProvider>
        <App />
      </AuthProvider>,
    );

    const toggle = await screen.findByRole("button", {
      name: "Aktifkan mode gelap",
    });
    expect(document.documentElement.dataset.theme).toBe("light");

    await user.click(toggle);
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe("dark");
    expect(
      screen.getByRole("button", { name: "Aktifkan mode terang" }),
    ).toBeInTheDocument();

    // Keyboard shortcut 't' switches back to light
    await user.keyboard("t");
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe("light");
  });

  it("supports topbar toggle, shortcut 't', and 3-way selector in SettingsView", async () => {
    const user = userEvent.setup();
    mockAuthState(makeSession());
    window.history.replaceState({}, "", "/");

    render(
      <AuthProvider>
        <App />
      </AuthProvider>,
    );

    await screen.findByText("Saldo tersedia");

    const toggle = screen.getByRole("button", { name: "Aktifkan mode gelap" });
    await user.click(toggle);
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe("dark");

    await user.keyboard("t");
    expect(document.documentElement.dataset.theme).toBe("light");

    // Open Settings and choose Gelap -> Ikuti sistem -> Terang
    await user.click(screen.getByRole("button", { name: "Pengaturan" }));
    const darkRadio = await screen.findByRole("radio", { name: "Gelap" });
    await user.click(darkRadio);
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe("dark");

    await user.click(screen.getByRole("radio", { name: "Ikuti sistem" }));
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe("system");

    await user.click(screen.getByRole("radio", { name: "Terang" }));
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe("light");
  });
});
