import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AuthChangeEvent, Session, User } from "@supabase/supabase-js";
import App from "../../../App";
import { AuthProvider } from "../../../lib/authContext";
import { supabase } from "../../../lib/supabase";
import * as financeService from "../../../lib/financeService";
import {
  parseAuthUrlSnapshot,
  resetInitialAuthSnapshotForTests,
} from "../../../lib/urlCapture";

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

function makeUser(overrides: Partial<User> = {}): User {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    app_metadata: {},
    user_metadata: {},
    aud: "authenticated",
    created_at: "2026-12-19T00:00:00Z",
    email: "pengguna@example.com",
    email_confirmed_at: "2026-12-19T01:00:00Z",
    ...overrides,
  };
}

function makeSession(
  user: User,
  expiresInSeconds = 3600,
): Session {
  return {
    access_token: "access-token",
    refresh_token: "refresh-token",
    expires_in: expiresInSeconds,
    expires_at: Math.floor(Date.now() / 1000) + expiresInSeconds,
    token_type: "bearer",
    user,
  };
}

let authStateCallback:
  | ((event: AuthChangeEvent, session: Session | null) => void)
  | null = null;

function renderApp(initialPath = "/") {
  window.history.replaceState({}, "", initialPath);
  return render(
    <AuthProvider>
      <App />
    </AuthProvider>,
  );
}

describe("Phase 3 authentication flows", () => {
  beforeEach(() => {
    authStateCallback = null;
    resetInitialAuthSnapshotForTests(null);
    window.history.replaceState({}, "", "/");

    vi.spyOn(supabase.auth, "onAuthStateChange").mockImplementation((cb) => {
      authStateCallback = cb;
      return {
        data: {
          subscription: {
            id: "sub-1",
            callback: cb,
            unsubscribe: vi.fn(),
          },
        },
      };
    });
    vi.spyOn(supabase.auth, "getSession").mockResolvedValue({
      data: { session: null },
      error: null,
    });
    vi.spyOn(supabase.auth, "startAutoRefresh").mockResolvedValue(undefined);
    vi.spyOn(supabase.auth, "stopAutoRefresh").mockResolvedValue(undefined);
    vi.spyOn(financeService, "loadDashboardFinanceData").mockResolvedValue({
      accounts: [
        {
          id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
          user_id: "11111111-1111-4111-8111-111111111111",
          name: "Dompet Tunai",
          type: "cash",
          opening_balance: 0,
          currency: "IDR",
          sync_version: 1,
          deleted_at: null,
          created_at: "2026-12-19T00:00:00Z",
          updated_at: "2026-12-19T00:00:00Z",
        },
      ],
      transactions: [],
      defaultAccountId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      openingBalanceTotal: 0,
      syncStateLabel: "Tersinkron",
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("redirects unauthenticated users away from dashboard to /login", async () => {
    renderApp("/");

    expect(
      await screen.findByRole("heading", { name: "Masuk ke Arca" }),
    ).toBeInTheDocument();
    expect(window.location.pathname).toBe("/login");
    expect(screen.queryByText("Saldo tersedia")).not.toBeInTheDocument();
  });

  it("blocks unverified session from dashboard and shows verification gate", async () => {
    const unverifiedUser = makeUser({ email_confirmed_at: undefined });
    vi.spyOn(supabase.auth, "getSession").mockResolvedValue({
      data: { session: makeSession(unverifiedUser) },
      error: null,
    });

    renderApp("/");

    expect(
      await screen.findByRole("heading", { name: "Email belum diverifikasi" }),
    ).toBeInTheDocument();
    expect(screen.queryByText("Saldo tersedia")).not.toBeInTheDocument();
  });

  it("validates registration form, calls signUp with emailRedirectTo, and supports resend", async () => {
    const user = userEvent.setup();
    const signUpSpy = vi.spyOn(supabase.auth, "signUp").mockResolvedValue({
      data: {
        user: makeUser({
          email: "baru@example.com",
          email_confirmed_at: undefined,
          identities: [{ id: "id-1" }] as User["identities"],
        }),
        session: null,
      },
      error: null,
    });
    const resendSpy = vi.spyOn(supabase.auth, "resend").mockResolvedValue({
      data: { user: null, session: null },
      error: null,
    });

    renderApp("/register");

    await screen.findByRole("heading", { name: "Buat akun Arca" });
    await user.type(screen.getByLabelText("Email"), "baru@example.com");
    await user.type(screen.getByLabelText("Password"), "pendek");
    await user.type(screen.getByLabelText("Konfirmasi password"), "berbeda1");
    await user.click(screen.getByRole("button", { name: "Daftar" }));

    expect(
      await screen.findByText("Password minimal 8 karakter"),
    ).toBeInTheDocument();
    expect(
      await screen.findByText("Konfirmasi password tidak cocok"),
    ).toBeInTheDocument();

    await user.clear(screen.getByLabelText("Password"));
    await user.type(screen.getByLabelText("Password"), "Rahasia123!");
    await user.clear(screen.getByLabelText("Konfirmasi password"));
    await user.type(screen.getByLabelText("Konfirmasi password"), "Rahasia123!");
    await user.click(screen.getByRole("button", { name: "Daftar" }));

    expect(
      await screen.findByRole("heading", { name: "Verifikasi email Anda" }),
    ).toBeInTheDocument();
    expect(signUpSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        email: "baru@example.com",
        options: expect.objectContaining({
          emailRedirectTo: expect.stringContaining("/auth/callback"),
        }),
      }),
    );

    await user.click(
      screen.getByRole("button", { name: "Kirim ulang email verifikasi" }),
    );
    await waitFor(() => {
      expect(resendSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          type: "signup",
          email: "baru@example.com",
        }),
      );
    });
  });

  it("handles email verification callback token_hash and admits verified user", async () => {
    const verifiedUser = makeUser({ email: "terverifikasi@example.com" });
    const verifySpy = vi.spyOn(supabase.auth, "verifyOtp").mockResolvedValue({
      data: { user: verifiedUser, session: makeSession(verifiedUser) },
      error: null,
    });
    vi.spyOn(supabase.auth, "getSession").mockResolvedValue({
      data: { session: makeSession(verifiedUser) },
      error: null,
    });

    resetInitialAuthSnapshotForTests(
      parseAuthUrlSnapshot("/auth/callback", "?token_hash=abc123&type=signup", ""),
    );

    renderApp("/auth/callback");

    await waitFor(() => {
      expect(verifySpy).toHaveBeenCalledWith({
        token_hash: "abc123",
        type: "signup",
      });
    });
    expect(await screen.findByText("Saldo tersedia")).toBeInTheDocument();
    expect(
      screen.getAllByText(/terverifikasi@example.com/).length,
    ).toBeGreaterThan(0);
  });

  it("shows actionable error when verification link is expired", async () => {
    resetInitialAuthSnapshotForTests(
      parseAuthUrlSnapshot(
        "/auth/callback",
        "",
        "#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired",
      ),
    );

    renderApp("/auth/callback");

    expect(
      await screen.findByText(/sudah tidak berlaku atau kedaluwarsa/i),
    ).toBeInTheDocument();
    expect(window.location.pathname).toBe("/login");
  });

  it("rejects unverified login with resend option and uses email fallback for verified users", async () => {
    const user = userEvent.setup();
    vi.spyOn(supabase.auth, "signInWithPassword")
      .mockResolvedValueOnce({
        data: { user: null, session: null },
        error: {
          name: "AuthApiError",
          message: "Email not confirmed",
          code: "email_not_confirmed",
          status: 400,
        } as never,
      })
      .mockResolvedValueOnce({
        data: {
          user: makeUser({
            email: "tanpanama@example.com",
            user_metadata: {},
          }),
          session: makeSession(
            makeUser({
              email: "tanpanama@example.com",
              user_metadata: {},
            }),
          ),
        },
        error: null,
      });

    renderApp("/login");
    await screen.findByRole("heading", { name: "Masuk ke Arca" });

    await user.type(screen.getByLabelText("Email"), "tanpanama@example.com");
    await user.type(screen.getByLabelText("Password"), "Rahasia123!");
    await user.click(screen.getByRole("button", { name: "Masuk" }));

    expect(
      await screen.findByRole("button", {
        name: "Kirim ulang email verifikasi",
      }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Masuk" }));

    expect(await screen.findByText("Saldo tersedia")).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: /tanpanama@example.com/ }),
    ).toBeInTheDocument();
  });

  it("supports forgot password request and PASSWORD_RECOVERY update flow", async () => {
    const user = userEvent.setup();
    const resetSpy = vi
      .spyOn(supabase.auth, "resetPasswordForEmail")
      .mockResolvedValue({ data: {}, error: null });
    const updateSpy = vi
      .spyOn(supabase.auth, "updateUser")
      .mockResolvedValue({
        data: { user: makeUser({ user_metadata: { full_name: "Fathan" } }) },
        error: null,
      });

    renderApp("/forgot-password");
    await screen.findByRole("heading", { name: "Reset password" });

    await user.type(screen.getByLabelText("Email"), "fathan@example.com");
    await user.click(
      screen.getByRole("button", { name: "Kirim tautan reset" }),
    );

    expect(
      await screen.findByRole("heading", { name: "Periksa email Anda" }),
    ).toBeInTheDocument();
    expect(resetSpy).toHaveBeenCalledWith("fathan@example.com", {
      redirectTo: expect.stringContaining("/reset-password"),
    });

    act(() => {
      authStateCallback?.(
        "PASSWORD_RECOVERY",
        makeSession(makeUser({ user_metadata: { full_name: "Fathan" } })),
      );
    });

    expect(
      await screen.findByRole("heading", { name: "Buat password baru" }),
    ).toBeInTheDocument();

    await user.type(screen.getByLabelText("Password baru"), "PasswordBaru99!");
    await user.type(
      screen.getByLabelText("Konfirmasi password baru"),
      "PasswordBaru99!",
    );
    await user.click(
      screen.getByRole("button", { name: "Simpan password baru" }),
    );

    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith({ password: "PasswordBaru99!" });
    });
    expect(await screen.findByText("Saldo tersedia")).toBeInTheDocument();
  });

  it("refreshes expiring session on focus and signs out on refresh failure", async () => {
    const verifiedUser = makeUser();
    const expiringSession = makeSession(verifiedUser, 30);
    const refreshedSession = makeSession(verifiedUser, 3600);

    vi.spyOn(supabase.auth, "getSession").mockResolvedValue({
      data: { session: expiringSession },
      error: null,
    });
    const refreshSpy = vi
      .spyOn(supabase.auth, "refreshSession")
      .mockResolvedValueOnce({
        data: { session: refreshedSession, user: verifiedUser },
        error: null,
      })
      .mockResolvedValueOnce({
        data: { session: null, user: null },
        error: {
          name: "AuthApiError",
          message: "Invalid Refresh Token",
          status: 401,
        } as never,
      });
    const signOutSpy = vi
      .spyOn(supabase.auth, "signOut")
      .mockResolvedValue({ error: null });

    renderApp("/");
    expect(await screen.findByText("Saldo tersedia")).toBeInTheDocument();

    await act(async () => {
      window.dispatchEvent(new Event("focus"));
    });

    await waitFor(() => {
      expect(refreshSpy).toHaveBeenCalledTimes(1);
    });

    await act(async () => {
      window.dispatchEvent(new Event("focus"));
    });

    await waitFor(() => {
      expect(refreshSpy).toHaveBeenCalledTimes(2);
      expect(signOutSpy).toHaveBeenCalled();
    });
    expect(
      await screen.findByRole("heading", { name: "Masuk ke Arca" }),
    ).toBeInTheDocument();
  });

  it("logs out cleanly when clicking Keluar", async () => {
    const user = userEvent.setup();
    const verifiedUser = makeUser({ user_metadata: { full_name: "Fathan R." } });
    vi.spyOn(supabase.auth, "getSession").mockResolvedValue({
      data: { session: makeSession(verifiedUser) },
      error: null,
    });
    const signOutSpy = vi
      .spyOn(supabase.auth, "signOut")
      .mockResolvedValue({ error: null });

    renderApp("/");
    expect(await screen.findByText("Saldo tersedia")).toBeInTheDocument();
    expect(screen.getByText("Fathan R.")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Keluar" }));

    await waitFor(() => {
      expect(signOutSpy).toHaveBeenCalled();
    });
    expect(
      await screen.findByRole("heading", { name: "Masuk ke Arca" }),
    ).toBeInTheDocument();
    expect(screen.queryByText("Saldo tersedia")).not.toBeInTheDocument();
  });
});
