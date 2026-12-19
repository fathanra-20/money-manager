import { invoke } from "@tauri-apps/api/core";
import type { SupportedStorage } from "@supabase/supabase-js";

export const AUTH_STORAGE_KEY = "arca-supabase-auth";

const memoryFallback = new Map<string, string>();
let nativeScrubCompleted = false;

function isNativeRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export function scrubPlaintextWebviewTokens(): void {
  if (typeof window === "undefined") return;
  try {
    const storage = window.localStorage;
    if (!storage) return;
    storage.removeItem(AUTH_STORAGE_KEY);
    const keysToDelete: string[] = [];
    for (let index = 0; index < storage.length; index += 1) {
      const key = storage.key(index);
      if (!key) continue;
      if (
        key.startsWith(AUTH_STORAGE_KEY) ||
        /^sb-.*-auth-token/.test(key)
      ) {
        keysToDelete.push(key);
      }
    }
    for (const key of keysToDelete) {
      storage.removeItem(key);
    }
  } catch {
    // Ignore restricted WebView storage errors during cleanup.
  }
}

export function createAuthStorage(
  options: { isNative?: () => boolean } = {},
): SupportedStorage {
  const checkNative = options.isNative ?? isNativeRuntime;

  const ensureNativeScrub = () => {
    if (!nativeScrubCompleted && checkNative()) {
      nativeScrubCompleted = true;
      scrubPlaintextWebviewTokens();
    }
  };

  return {
    async getItem(key: string): Promise<string | null> {
      if (checkNative()) {
        ensureNativeScrub();
        const result = await invoke<string | null>("auth_get_session_item", {
          key,
        });
        return result ?? null;
      }

      try {
        return window.localStorage.getItem(key);
      } catch {
        return memoryFallback.get(key) ?? null;
      }
    },

    async setItem(key: string, value: string): Promise<void> {
      if (checkNative()) {
        ensureNativeScrub();
        await invoke("auth_set_session_item", { key, value });
        return;
      }

      try {
        window.localStorage.setItem(key, value);
      } catch {
        memoryFallback.set(key, value);
      }
    },

    async removeItem(key: string): Promise<void> {
      if (checkNative()) {
        ensureNativeScrub();
        await invoke("auth_remove_session_item", { key });
        return;
      }

      try {
        window.localStorage.removeItem(key);
      } catch {
        memoryFallback.delete(key);
      }
    },
  };
}

export function resetAuthStorageScrubForTests(): void {
  nativeScrubCompleted = false;
  memoryFallback.clear();
}

export const authStorage = createAuthStorage();
