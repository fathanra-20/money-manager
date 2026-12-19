import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { User } from "@supabase/supabase-js";
import { invoke } from "@tauri-apps/api/core";
import {
  getUserDisplayName,
  getUserInitials,
  isUserEmailVerified,
} from "../userProfile";
import {
  getEmailVerificationRedirectUrl,
  getPasswordResetRedirectUrl,
  resolveAuthBaseOrigin,
} from "../authRedirect";
import {
  AUTH_STORAGE_KEY,
  createAuthStorage,
  resetAuthStorageScrubForTests,
} from "../authStorage";
import {
  AuthRequiredError,
  addAuthenticatedTransaction,
  loadDashboardFinanceData,
} from "../financeService";
import { supabase } from "../supabase";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(),
}));

const invokeMock = vi.mocked(invoke);

function makeUser(overrides: Partial<User> = {}): User {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    app_metadata: {},
    user_metadata: {},
    aud: "authenticated",
    created_at: "2026-12-19T00:00:00Z",
    email: "budi.santoso@example.com",
    email_confirmed_at: "2026-12-19T01:00:00Z",
    ...overrides,
  };
}

describe("userProfile helpers", () => {
  it("falls back to email when display name is missing or blank", () => {
    expect(getUserDisplayName(makeUser({ user_metadata: {} }))).toBe(
      "budi.santoso@example.com",
    );
    expect(
      getUserDisplayName(makeUser({ user_metadata: { full_name: "   " } })),
    ).toBe("budi.santoso@example.com");
  });

  it("prefers full_name when populated and computes initials cleanly", () => {
    const named = makeUser({ user_metadata: { full_name: "Fathan Ramadhan" } });
    expect(getUserDisplayName(named)).toBe("Fathan Ramadhan");
    expect(getUserInitials(named)).toBe("FR");

    const fallback = makeUser({ user_metadata: {} });
    expect(getUserInitials(fallback)).toBe("BS");
  });

  it("checks email verification state accurately", () => {
    expect(
      isUserEmailVerified(makeUser({ email_confirmed_at: undefined })),
    ).toBe(false);
    expect(isUserEmailVerified(makeUser())).toBe(true);
    expect(isUserEmailVerified(null)).toBe(false);
  });
});

describe("authRedirect helpers", () => {
  it("uses explicit VITE_AUTH_REDIRECT_URL when configured", () => {
    const origin = resolveAuthBaseOrigin({
      envUrl: "https://arca.example.com/",
      location: {
        protocol: "http:",
        hostname: "localhost",
        origin: "http://localhost:1420",
      },
      isDev: true,
    });
    expect(origin).toBe("https://arca.example.com");
    expect(
      getEmailVerificationRedirectUrl({ envUrl: "https://arca.example.com/" }),
    ).toBe("https://arca.example.com/auth/callback");
    expect(
      getPasswordResetRedirectUrl({ envUrl: "https://arca.example.com/" }),
    ).toBe("https://arca.example.com/reset-password");
  });

  it("supports local dev, production web origin, and tauri desktop fallback", () => {
    expect(
      resolveAuthBaseOrigin({
        envUrl: "",
        location: {
          protocol: "http:",
          hostname: "localhost",
          origin: "http://localhost:1420",
        },
        isDev: true,
      }),
    ).toBe("http://localhost:1420");

    expect(
      resolveAuthBaseOrigin({
        envUrl: "",
        location: {
          protocol: "https:",
          hostname: "app.arca.id",
          origin: "https://app.arca.id",
        },
        isDev: false,
      }),
    ).toBe("https://app.arca.id");

    expect(
      resolveAuthBaseOrigin({
        envUrl: "",
        location: {
          protocol: "tauri:",
          hostname: "localhost",
          origin: "tauri://localhost",
        },
        isDev: true,
      }),
    ).toBe("http://localhost:1420");

    expect(
      resolveAuthBaseOrigin({
        envUrl: "",
        location: {
          protocol: "tauri:",
          hostname: "localhost",
          origin: "tauri://localhost",
        },
        isDev: false,
      }),
    ).toBeUndefined();
  });
});

describe("authStorage adapter", () => {
  beforeEach(() => {
    window.localStorage.clear();
    invokeMock.mockReset();
    resetAuthStorageScrubForTests();
  });

  it("persists web session tokens in localStorage", async () => {
    const webStorage = createAuthStorage({ isNative: () => false });
    await webStorage.setItem(AUTH_STORAGE_KEY, '{"token":"web"}');
    expect(await webStorage.getItem(AUTH_STORAGE_KEY)).toBe('{"token":"web"}');
    await webStorage.removeItem(AUTH_STORAGE_KEY);
    expect(await webStorage.getItem(AUTH_STORAGE_KEY)).toBeNull();
    expect(invokeMock).not.toHaveBeenCalled();
  });

  it("routes native session tokens through Tauri keyring IPC and scrubs plaintext localStorage", async () => {
    window.localStorage.setItem(AUTH_STORAGE_KEY, '{"leak":true}');
    window.localStorage.setItem("sb-test-auth-token", '{"leak":true}');
    invokeMock.mockResolvedValueOnce('{"token":"keyring"}');

    const nativeStorage = createAuthStorage({ isNative: () => true });
    expect(await nativeStorage.getItem(AUTH_STORAGE_KEY)).toBe(
      '{"token":"keyring"}',
    );
    expect(window.localStorage.getItem(AUTH_STORAGE_KEY)).toBeNull();
    expect(window.localStorage.getItem("sb-test-auth-token")).toBeNull();

    await nativeStorage.setItem(AUTH_STORAGE_KEY, '{"token":"updated"}');
    await nativeStorage.removeItem(AUTH_STORAGE_KEY);

    expect(invokeMock).toHaveBeenCalledWith("auth_get_session_item", {
      key: AUTH_STORAGE_KEY,
    });
    expect(invokeMock).toHaveBeenCalledWith("auth_set_session_item", {
      key: AUTH_STORAGE_KEY,
      value: '{"token":"updated"}',
    });
    expect(invokeMock).toHaveBeenCalledWith("auth_remove_session_item", {
      key: AUTH_STORAGE_KEY,
    });
  });
});

describe("financeService auth guards", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("blocks finance data reads and mutations when unauthenticated", async () => {
    vi.spyOn(supabase.auth, "getSession").mockResolvedValue({
      data: { session: null },
      error: null,
    });
    const fromSpy = vi.spyOn(supabase, "from");

    await expect(loadDashboardFinanceData()).rejects.toBeInstanceOf(
      AuthRequiredError,
    );
    await expect(
      addAuthenticatedTransaction({
        name: "Kopi",
        amount: 25000,
        kind: "expense",
        categoryLabel: "Makan & minum",
      }),
    ).rejects.toBeInstanceOf(AuthRequiredError);
    expect(fromSpy).not.toHaveBeenCalled();
  });

  it("blocks finance actions when email is not yet verified", async () => {
    vi.spyOn(supabase.auth, "getSession").mockResolvedValue({
      data: {
        session: {
          access_token: "token",
          refresh_token: "refresh",
          expires_in: 3600,
          token_type: "bearer",
          user: makeUser({ email_confirmed_at: undefined }),
        },
      },
      error: null,
    });
    const fromSpy = vi.spyOn(supabase, "from");

    await expect(loadDashboardFinanceData()).rejects.toBeInstanceOf(
      AuthRequiredError,
    );
    await expect(
      addAuthenticatedTransaction({
        name: "Gaji",
        amount: 5000000,
        kind: "income",
        categoryLabel: "Pendapatan",
      }),
    ).rejects.toBeInstanceOf(AuthRequiredError);
    expect(fromSpy).not.toHaveBeenCalled();
  });
});
