type LocationLike = Pick<Location, "protocol" | "hostname" | "origin">;

export type ResolveAuthOriginOptions = {
  envUrl?: string;
  location?: LocationLike;
  isDev?: boolean;
};

export function resolveAuthBaseOrigin(
  options: ResolveAuthOriginOptions = {},
): string | undefined {
  const rawEnv =
    options.envUrl ??
    (import.meta.env.VITE_AUTH_REDIRECT_URL as string | undefined);
  const trimmedEnv = rawEnv?.trim();

  if (trimmedEnv) {
    const normalized = trimmedEnv.replace(/\/+$/, "");
    if (normalized.startsWith("http://") || normalized.startsWith("https://")) {
      return normalized;
    }
  }

  const loc =
    options.location ??
    (typeof window !== "undefined" ? window.location : undefined);

  if (
    loc &&
    (loc.protocol === "http:" || loc.protocol === "https:") &&
    loc.hostname !== "tauri.localhost"
  ) {
    return loc.origin.replace(/\/+$/, "");
  }

  const isDev = options.isDev ?? Boolean(import.meta.env.DEV);
  if (isDev) {
    return "http://localhost:1420";
  }

  return undefined;
}

export function getEmailVerificationRedirectUrl(
  options?: ResolveAuthOriginOptions,
): string | undefined {
  const origin = resolveAuthBaseOrigin(options);
  return origin ? `${origin}/auth/callback` : undefined;
}

export function getPasswordResetRedirectUrl(
  options?: ResolveAuthOriginOptions,
): string | undefined {
  const origin = resolveAuthBaseOrigin(options);
  return origin ? `${origin}/reset-password` : undefined;
}
