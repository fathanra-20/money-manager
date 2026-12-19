import { useEffect, useState } from "react";

export type AppRoute =
  | "/"
  | "/login"
  | "/register"
  | "/forgot-password"
  | "/reset-password"
  | "/auth/callback";

const NAVIGATE_EVENT = "arca:navigate";

function getCurrentPath(): string {
  if (typeof window === "undefined") return "/";
  const raw = window.location.pathname || "/";
  if (raw.length > 1 && raw.endsWith("/")) {
    return raw.slice(0, -1);
  }
  return raw;
}

export function navigate(
  path: string,
  options: { replace?: boolean } = {},
): void {
  if (typeof window === "undefined") return;
  const normalized = path.startsWith("/") ? path : `/${path}`;
  if (options.replace) {
    window.history.replaceState({}, "", normalized);
  } else if (window.location.pathname !== normalized) {
    window.history.pushState({}, "", normalized);
  }
  window.dispatchEvent(new Event(NAVIGATE_EVENT));
}

export function useRoutePath(): string {
  const [path, setPath] = useState<string>(() => getCurrentPath());

  useEffect(() => {
    const sync = () => setPath(getCurrentPath());
    window.addEventListener("popstate", sync);
    window.addEventListener(NAVIGATE_EVENT, sync);
    return () => {
      window.removeEventListener("popstate", sync);
      window.removeEventListener(NAVIGATE_EVENT, sync);
    };
  }, []);

  return path;
}
