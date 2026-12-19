export type AuthUrlFlowType =
  | "recovery"
  | "signup"
  | "email"
  | "magiclink"
  | "invite"
  | "email_change"
  | null;

export type InitialAuthUrlSnapshot = {
  pathname: string;
  type: AuthUrlFlowType;
  tokenHash: string | null;
  code: string | null;
  accessToken: string | null;
  error: string | null;
  errorCode: string | null;
  errorDescription: string | null;
};

const ALLOWED_TYPES = new Set([
  "recovery",
  "signup",
  "email",
  "magiclink",
  "invite",
  "email_change",
]);

function readParam(
  primary: URLSearchParams,
  secondary: URLSearchParams,
  key: string,
): string | null {
  const value = primary.get(key) ?? secondary.get(key);
  return value && value.trim().length > 0 ? value : null;
}

export function parseAuthUrlSnapshot(
  pathname: string,
  search: string,
  hash: string,
): InitialAuthUrlSnapshot {
  const searchParams = new URLSearchParams(
    search.startsWith("?") ? search.slice(1) : search,
  );
  const hashRaw = hash.startsWith("#") ? hash.slice(1) : hash;
  const hashParams = new URLSearchParams(hashRaw);

  const rawType = readParam(hashParams, searchParams, "type");
  const normalizedType =
    rawType && ALLOWED_TYPES.has(rawType) ? (rawType as AuthUrlFlowType) : null;

  return {
    pathname: pathname || "/",
    type: normalizedType,
    tokenHash: readParam(searchParams, hashParams, "token_hash"),
    code: readParam(searchParams, hashParams, "code"),
    accessToken: readParam(hashParams, searchParams, "access_token"),
    error: readParam(hashParams, searchParams, "error"),
    errorCode: readParam(hashParams, searchParams, "error_code"),
    errorDescription: readParam(hashParams, searchParams, "error_description"),
  };
}

let capturedSnapshot: InitialAuthUrlSnapshot | null = null;
let snapshotConsumed = false;

function captureOnce(): InitialAuthUrlSnapshot {
  if (capturedSnapshot) return capturedSnapshot;
  if (typeof window === "undefined") {
    capturedSnapshot = {
      pathname: "/",
      type: null,
      tokenHash: null,
      code: null,
      accessToken: null,
      error: null,
      errorCode: null,
      errorDescription: null,
    };
    return capturedSnapshot;
  }

  capturedSnapshot = parseAuthUrlSnapshot(
    window.location.pathname,
    window.location.search,
    window.location.hash,
  );
  return capturedSnapshot;
}

// Execute immediately at module load so Supabase `detectSessionInUrl` cannot strip
// hash parameters (`type=recovery`, `error_code`, etc.) before our app reads them.
captureOnce();

export function getInitialAuthSnapshot(): InitialAuthUrlSnapshot {
  return captureOnce();
}

export function consumeInitialAuthSnapshot(): InitialAuthUrlSnapshot | null {
  const snapshot = captureOnce();
  if (snapshotConsumed) return null;
  snapshotConsumed = true;
  return snapshot;
}

export function resetInitialAuthSnapshotForTests(
  snapshot: InitialAuthUrlSnapshot | null,
): void {
  capturedSnapshot = snapshot;
  snapshotConsumed = false;
}

export function stripAuthParamsFromUrl(targetPathname?: string): void {
  if (typeof window === "undefined") return;
  const cleanPath = targetPathname ?? (window.location.pathname || "/");
  window.history.replaceState({}, "", cleanPath);
}
