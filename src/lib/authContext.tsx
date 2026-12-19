import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { EmailOtpType, Session, User } from "@supabase/supabase-js";
import { supabase } from "./supabase";
import { AUTH_STORAGE_KEY, authStorage } from "./authStorage";
import {
  getEmailVerificationRedirectUrl,
  getPasswordResetRedirectUrl,
} from "./authRedirect";
import {
  isEmailNotConfirmedError,
  isTransientNetworkError,
  mapAuthErrorMessage,
} from "./authErrors";
import { isUserEmailVerified } from "./userProfile";
import { navigate } from "./router";
import {
  consumeInitialAuthSnapshot,
  stripAuthParamsFromUrl,
} from "./urlCapture";

export type AuthStatus =
  | "loading"
  | "authenticated"
  | "unverified"
  | "recovery"
  | "unauthenticated";

export type AuthNotice = {
  tone: "info" | "success" | "error";
  text: string;
};

export type SignInResult = {
  ok: boolean;
  needsVerification?: boolean;
  error?: string;
};

export type SignUpResult = {
  ok: boolean;
  requiresEmailVerification?: boolean;
  error?: string;
};

export type ActionResult = {
  ok: boolean;
  error?: string;
};

export type AuthContextValue = {
  status: AuthStatus;
  session: Session | null;
  user: User | null;
  notice: AuthNotice | null;
  pendingVerificationEmail: string | null;
  clearNotice: () => void;
  setNotice: (notice: AuthNotice | null) => void;
  signIn: (email: string, password: string) => Promise<SignInResult>;
  signUp: (input: {
    email: string;
    password: string;
    fullName?: string;
  }) => Promise<SignUpResult>;
  resendVerification: (email: string) => Promise<ActionResult>;
  checkVerificationStatus: () => Promise<ActionResult>;
  requestPasswordReset: (email: string) => Promise<ActionResult>;
  completePasswordReset: (newPassword: string) => Promise<ActionResult>;
  updateProfileName: (fullName: string) => Promise<ActionResult>;
  changePassword: (newPassword: string) => Promise<ActionResult>;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

const REFRESH_LEEWAY_SECONDS = 90;

function isNativeRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

function resolveStatusFromSession(
  session: Session | null,
  recoveryActive: boolean,
): AuthStatus {
  if (!session?.user) {
    return "unauthenticated";
  }
  if (recoveryActive) {
    return "recovery";
  }
  return isUserEmailVerified(session.user) ? "authenticated" : "unverified";
}

function isEmailOtpType(value: string | null): value is EmailOtpType {
  return (
    value === "signup" ||
    value === "invite" ||
    value === "magiclink" ||
    value === "recovery" ||
    value === "email_change" ||
    value === "email"
  );
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>("loading");
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [notice, setNotice] = useState<AuthNotice | null>(null);
  const [pendingVerificationEmail, setPendingVerificationEmail] = useState<
    string | null
  >(null);

  const recoveryModeRef = useRef(false);
  const refreshingRef = useRef(false);

  const clearNotice = useCallback(() => {
    setNotice(null);
  }, []);

  const applySession = useCallback(
    (nextSession: Session | null, options?: { recovery?: boolean }) => {
      if (typeof options?.recovery === "boolean") {
        recoveryModeRef.current = options.recovery;
      }
      setSession(nextSession);
      setUser(nextSession?.user ?? null);

      const nextStatus = resolveStatusFromSession(
        nextSession,
        recoveryModeRef.current,
      );
      if (nextStatus === "unverified" && nextSession?.user?.email) {
        setPendingVerificationEmail(nextSession.user.email);
      }
      if (nextStatus === "authenticated") {
        setPendingVerificationEmail(null);
      }
      setStatus(nextStatus);
    },
    [],
  );

  const forceExpiredSignOut = useCallback(async () => {
    recoveryModeRef.current = false;
    try {
      await supabase.auth.signOut();
    } catch {
      // Proceed to clear local state even if remote revoke fails.
    }
    try {
      await authStorage.removeItem(AUTH_STORAGE_KEY);
    } catch {
      // Ignore storage cleanup error.
    }
    setSession(null);
    setUser(null);
    setStatus("unauthenticated");
    setNotice({
      tone: "error",
      text: "Sesi Anda telah berakhir. Silakan masuk kembali.",
    });
    navigate("/login", { replace: true });
  }, []);

  useEffect(() => {
    let active = true;

    const { data: subscriptionData } = supabase.auth.onAuthStateChange(
      (event, nextSession) => {
        if (!active) return;

        if (event === "PASSWORD_RECOVERY") {
          recoveryModeRef.current = true;
          setSession(nextSession);
          setUser(nextSession?.user ?? null);
          setStatus(nextSession?.user ? "recovery" : "unauthenticated");
          navigate("/reset-password", { replace: true });
          return;
        }

        if (event === "SIGNED_OUT") {
          recoveryModeRef.current = false;
          setSession(null);
          setUser(null);
          setStatus("unauthenticated");
          navigate("/login", { replace: true });
          return;
        }

        if (
          event === "SIGNED_IN" ||
          event === "TOKEN_REFRESHED" ||
          event === "USER_UPDATED" ||
          event === "INITIAL_SESSION"
        ) {
          applySession(nextSession);
        }
      },
    );

    const bootstrap = async () => {
      const snapshot = consumeInitialAuthSnapshot();

      if (snapshot) {
        if (snapshot.error || snapshot.errorDescription) {
          const message = mapAuthErrorMessage({
            code: snapshot.errorCode ?? snapshot.error ?? undefined,
            message: snapshot.errorDescription ?? snapshot.error ?? undefined,
          });
          setNotice({ tone: "error", text: message });
          const target =
            snapshot.type === "recovery" ||
            snapshot.pathname === "/reset-password"
              ? "/forgot-password"
              : "/login";
          stripAuthParamsFromUrl(target);
          navigate(target, { replace: true });
        } else if (snapshot.tokenHash && isEmailOtpType(snapshot.type)) {
          const { error: verifyError } = await supabase.auth.verifyOtp({
            token_hash: snapshot.tokenHash,
            type: snapshot.type,
          });
          if (!active) return;

          if (verifyError) {
            setNotice({
              tone: "error",
              text: mapAuthErrorMessage(verifyError),
            });
            const target =
              snapshot.type === "recovery" ? "/forgot-password" : "/login";
            stripAuthParamsFromUrl(target);
            navigate(target, { replace: true });
          } else if (snapshot.type === "recovery") {
            recoveryModeRef.current = true;
            stripAuthParamsFromUrl("/reset-password");
            navigate("/reset-password", { replace: true });
          } else {
            stripAuthParamsFromUrl("/");
            setNotice({
              tone: "success",
              text: "Email Anda berhasil diverifikasi.",
            });
          }
        } else if (snapshot.code) {
          const { error: exchangeError } =
            await supabase.auth.exchangeCodeForSession(snapshot.code);
          if (!active) return;

          if (exchangeError) {
            setNotice({
              tone: "error",
              text: mapAuthErrorMessage(exchangeError),
            });
            stripAuthParamsFromUrl("/login");
            navigate("/login", { replace: true });
          } else if (snapshot.type === "recovery") {
            recoveryModeRef.current = true;
            stripAuthParamsFromUrl("/reset-password");
            navigate("/reset-password", { replace: true });
          } else {
            stripAuthParamsFromUrl("/");
          }
        } else if (snapshot.type === "recovery") {
          recoveryModeRef.current = true;
          stripAuthParamsFromUrl("/reset-password");
          navigate("/reset-password", { replace: true });
        }
      }

      const { data, error } = await supabase.auth.getSession();
      if (!active) return;

      if (error) {
        setNotice({ tone: "error", text: mapAuthErrorMessage(error) });
        applySession(null);
        return;
      }

      applySession(data.session);
    };

    void bootstrap();

    return () => {
      active = false;
      subscriptionData.subscription.unsubscribe();
    };
  }, [applySession]);

  // Shared session refresh lifecycle across Web and Tauri.
  useEffect(() => {
    const syncAndRefreshSession = async () => {
      if (refreshingRef.current) return;
      refreshingRef.current = true;
      try {
        await supabase.auth.startAutoRefresh();
        const { data } = await supabase.auth.getSession();
        const currentSession = data.session;
        if (!currentSession) {
          if (status === "authenticated" || status === "unverified") {
            applySession(null);
          }
          return;
        }

        const nowSeconds = Math.floor(Date.now() / 1000);
        const expiresAt = currentSession.expires_at ?? 0;
        if (expiresAt > 0 && expiresAt - nowSeconds <= REFRESH_LEEWAY_SECONDS) {
          const { data: refreshed, error: refreshError } =
            await supabase.auth.refreshSession();
          if (refreshError) {
            if (!isTransientNetworkError(refreshError)) {
              await forceExpiredSignOut();
            }
            return;
          }
          if (refreshed.session) {
            applySession(refreshed.session);
          }
        } else {
          applySession(currentSession);
        }
      } catch (error) {
        if (!isTransientNetworkError(error)) {
          await forceExpiredSignOut();
        }
      } finally {
        refreshingRef.current = false;
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        void supabase.auth.stopAutoRefresh();
      } else {
        void syncAndRefreshSession();
      }
    };

    const handleFocus = () => {
      void syncAndRefreshSession();
    };

    const handleStorage = (event: StorageEvent) => {
      if (isNativeRuntime()) return;
      if (event.key === AUTH_STORAGE_KEY || event.key === null) {
        void supabase.auth.getSession().then(({ data }) => {
          applySession(data.session);
        });
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("focus", handleFocus);
    if (!isNativeRuntime()) {
      window.addEventListener("storage", handleStorage);
    }

    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("focus", handleFocus);
      if (!isNativeRuntime()) {
        window.removeEventListener("storage", handleStorage);
      }
    };
  }, [applySession, forceExpiredSignOut, status]);

  const signIn = useCallback(
    async (email: string, password: string): Promise<SignInResult> => {
      setNotice(null);
      const cleanEmail = email.trim();
      const { data, error } = await supabase.auth.signInWithPassword({
        email: cleanEmail,
        password,
      });

      if (error) {
        if (isEmailNotConfirmedError(error)) {
          setPendingVerificationEmail(cleanEmail);
          return {
            ok: false,
            needsVerification: true,
            error: mapAuthErrorMessage(error),
          };
        }
        return { ok: false, error: mapAuthErrorMessage(error) };
      }

      if (!isUserEmailVerified(data.user)) {
        setPendingVerificationEmail(cleanEmail);
        applySession(data.session);
        return {
          ok: false,
          needsVerification: true,
          error:
            "Email Anda belum diverifikasi. Silakan buka tautan verifikasi di kotak masuk sebelum masuk.",
        };
      }

      recoveryModeRef.current = false;
      applySession(data.session, { recovery: false });
      navigate("/", { replace: true });
      return { ok: true };
    },
    [applySession],
  );

  const signUp = useCallback(
    async (input: {
      email: string;
      password: string;
      fullName?: string;
    }): Promise<SignUpResult> => {
      setNotice(null);
      const cleanEmail = input.email.trim();
      const cleanName = input.fullName?.trim();

      const { data, error } = await supabase.auth.signUp({
        email: cleanEmail,
        password: input.password,
        options: {
          emailRedirectTo: getEmailVerificationRedirectUrl(),
          data: cleanName ? { full_name: cleanName } : {},
        },
      });

      if (error) {
        return { ok: false, error: mapAuthErrorMessage(error) };
      }

      if (
        data.user &&
        Array.isArray(data.user.identities) &&
        data.user.identities.length === 0
      ) {
        return {
          ok: false,
          error:
            "Email ini sudah terdaftar. Silakan masuk atau atur ulang password Anda.",
        };
      }

      setPendingVerificationEmail(cleanEmail);
      const verified = isUserEmailVerified(data.user);

      if (data.session && !verified) {
        applySession(data.session);
      } else if (data.session && verified) {
        applySession(data.session, { recovery: false });
        navigate("/", { replace: true });
      }

      return { ok: true, requiresEmailVerification: !verified };
    },
    [applySession],
  );

  const resendVerification = useCallback(
    async (email: string): Promise<ActionResult> => {
      const cleanEmail = email.trim();
      if (!cleanEmail) {
        return { ok: false, error: "Masukkan alamat email terlebih dahulu." };
      }
      const { error } = await supabase.auth.resend({
        type: "signup",
        email: cleanEmail,
        options: {
          emailRedirectTo: getEmailVerificationRedirectUrl(),
        },
      });
      if (error) {
        return { ok: false, error: mapAuthErrorMessage(error) };
      }
      return { ok: true };
    },
    [],
  );

  const checkVerificationStatus = useCallback(async (): Promise<ActionResult> => {
    const { data: refreshed, error: refreshError } =
      await supabase.auth.refreshSession();
    if (refreshError && !isTransientNetworkError(refreshError)) {
      return { ok: false, error: mapAuthErrorMessage(refreshError) };
    }

    const { data: userData, error: userError } = await supabase.auth.getUser();
    if (userError) {
      return { ok: false, error: mapAuthErrorMessage(userError) };
    }

    if (userData.user && isUserEmailVerified(userData.user)) {
      const nextSession = refreshed.session ?? session;
      applySession(
        nextSession ? { ...nextSession, user: userData.user } : null,
        { recovery: false },
      );
      setNotice({
        tone: "success",
        text: "Email Anda sudah terverifikasi. Selamat datang di Arca.",
      });
      navigate("/", { replace: true });
      return { ok: true };
    }

    return {
      ok: false,
      error:
        "Email belum terdeteksi terverifikasi. Buka tautan dari kotak masuk lalu coba lagi.",
    };
  }, [applySession, session]);

  const requestPasswordReset = useCallback(
    async (email: string): Promise<ActionResult> => {
      const { error } = await supabase.auth.resetPasswordForEmail(
        email.trim(),
        {
          redirectTo: getPasswordResetRedirectUrl(),
        },
      );
      if (error) {
        return { ok: false, error: mapAuthErrorMessage(error) };
      }
      return { ok: true };
    },
    [],
  );

  const completePasswordReset = useCallback(
    async (newPassword: string): Promise<ActionResult> => {
      const { data, error } = await supabase.auth.updateUser({
        password: newPassword,
      });
      if (error) {
        return { ok: false, error: mapAuthErrorMessage(error) };
      }

      recoveryModeRef.current = false;
      const updatedUser = data.user;
      if (updatedUser && isUserEmailVerified(updatedUser)) {
        applySession(session ? { ...session, user: updatedUser } : null, {
          recovery: false,
        });
        setNotice({
          tone: "success",
          text: "Password berhasil diperbarui.",
        });
        navigate("/", { replace: true });
      } else {
        setNotice({
          tone: "success",
          text: "Password berhasil diperbarui. Silakan masuk dengan password baru Anda.",
        });
        navigate("/login", { replace: true });
      }
      return { ok: true };
    },
    [applySession, session],
  );

  const updateProfileName = useCallback(
    async (fullName: string): Promise<ActionResult> => {
      const { data, error } = await supabase.auth.updateUser({
        data: { full_name: fullName.trim() },
      });
      if (error) {
        return { ok: false, error: mapAuthErrorMessage(error) };
      }
      if (data.user) {
        applySession(session ? { ...session, user: data.user } : null, {
          recovery: false,
        });
      }
      return { ok: true };
    },
    [applySession, session],
  );

  const changePassword = useCallback(
    async (newPassword: string): Promise<ActionResult> => {
      const { data, error } = await supabase.auth.updateUser({
        password: newPassword,
      });
      if (error) {
        return { ok: false, error: mapAuthErrorMessage(error) };
      }
      if (data.user && session) {
        applySession({ ...session, user: data.user }, { recovery: false });
      }
      return { ok: true };
    },
    [applySession, session],
  );

  const signOut = useCallback(async (): Promise<void> => {
    recoveryModeRef.current = false;
    try {
      await supabase.auth.signOut();
    } catch {
      // Always clean local session even when offline.
    }
    try {
      await authStorage.removeItem(AUTH_STORAGE_KEY);
    } catch {
      // Ignore cleanup failures.
    }
    setSession(null);
    setUser(null);
    setPendingVerificationEmail(null);
    setStatus("unauthenticated");
    navigate("/login", { replace: true });
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      session,
      user,
      notice,
      pendingVerificationEmail,
      clearNotice,
      setNotice,
      signIn,
      signUp,
      resendVerification,
      checkVerificationStatus,
      requestPasswordReset,
      completePasswordReset,
      updateProfileName,
      changePassword,
      signOut,
    }),
    [
      status,
      session,
      user,
      notice,
      pendingVerificationEmail,
      clearNotice,
      signIn,
      signUp,
      resendVerification,
      checkVerificationStatus,
      requestPasswordReset,
      completePasswordReset,
      updateProfileName,
      changePassword,
      signOut,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth harus digunakan di dalam AuthProvider.");
  }
  return context;
}
