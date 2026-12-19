import type { SupabaseClient } from "@supabase/supabase-js";

export const FINANCE_REALTIME_TABLES = [
  "accounts",
  "categories",
  "transactions",
  "budgets",
] as const;

export type FinanceRealtimeTable = (typeof FINANCE_REALTIME_TABLES)[number];

export type RealtimeStatus = "disabled" | "connecting" | "live" | "offline";

export type FinanceRealtimeEvent = {
  table: FinanceRealtimeTable;
  eventType: string;
  recordId: string | null;
};

export type FinanceRealtimeHandlers = {
  onChange: (event: FinanceRealtimeEvent) => void;
  onStatus?: (status: RealtimeStatus) => void;
};

type RealtimeClient = Pick<SupabaseClient, "channel" | "removeChannel">;

type LoosePostgresPayload = {
  eventType?: string;
  new?: Record<string, unknown>;
  old?: Record<string, unknown>;
};

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Subscribes to row-level changes on every finance table for one user.
 * RLS on the server guarantees that only rows owned by the authenticated user
 * are delivered; the explicit `user_id` filter keeps the channel narrow.
 */
export function subscribeFinanceRealtime(
  client: RealtimeClient,
  userId: string,
  handlers: FinanceRealtimeHandlers,
  options?: { enableInTest?: boolean },
): () => void {
  if (import.meta.env.MODE === "test" && !options?.enableInTest) {
    handlers.onStatus?.("disabled");
    return () => {};
  }
  if (!UUID_REGEX.test(userId)) {
    handlers.onStatus?.("disabled");
    return () => {};
  }

  let active = true;
  handlers.onStatus?.("connecting");

  const channel = client.channel(`arca-finance-${userId}`);

  for (const table of FINANCE_REALTIME_TABLES) {
    channel.on(
      "postgres_changes",
      {
        event: "*",
        schema: "public",
        table,
        filter: `user_id=eq.${userId}`,
      },
      (payload) => {
        if (!active) return;
        const loose = payload as unknown as LoosePostgresPayload;
        const record =
          loose.new && Object.keys(loose.new).length > 0 ? loose.new : loose.old;
        const recordId =
          record && typeof record.id === "string" ? record.id : null;
        handlers.onChange({
          table,
          eventType: String(loose.eventType ?? "UNKNOWN"),
          recordId,
        });
      },
    );
  }

  channel.subscribe((status) => {
    if (!active) return;
    const normalized = String(status);
    if (normalized === "SUBSCRIBED") {
      handlers.onStatus?.("live");
    } else if (
      normalized === "CHANNEL_ERROR" ||
      normalized === "TIMED_OUT" ||
      normalized === "CLOSED"
    ) {
      handlers.onStatus?.("offline");
    }
  });

  return () => {
    active = false;
    void client.removeChannel(channel);
  };
}
