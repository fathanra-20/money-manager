import type { User } from "@supabase/supabase-js";

export function isUserEmailVerified(user: User | null | undefined): boolean {
  if (!user) return false;
  const legacyConfirmedAt = (user as { confirmed_at?: string | null })
    .confirmed_at;
  return Boolean(user.email_confirmed_at || legacyConfirmedAt);
}

export function getCustomFullName(user: User | null | undefined): string | null {
  if (!user) return null;
  const metadata = user.user_metadata as Record<string, unknown> | undefined;
  if (!metadata) return null;

  for (const key of ["full_name", "display_name", "name"] as const) {
    const value = metadata[key];
    if (typeof value === "string" && value.trim().length > 0) {
      return value.trim();
    }
  }
  return null;
}

export function getUserDisplayName(user: User | null | undefined): string {
  const fullName = getCustomFullName(user);
  if (fullName) return fullName;
  const email = user?.email?.trim();
  return email && email.length > 0 ? email : "Pengguna";
}

export function getUserInitials(user: User | null | undefined): string {
  const fullName = getCustomFullName(user);
  const source = fullName ?? user?.email?.split("@")[0] ?? "AR";
  const parts = source
    .trim()
    .split(/[\s._-]+/)
    .filter(Boolean);

  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  if (parts.length === 1) {
    return parts[0].slice(0, 2).toUpperCase();
  }
  return "AR";
}
