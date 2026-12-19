import { invoke } from "@tauri-apps/api/core";
import { supabase } from "./supabase";

export type LocalTransaction = {
  id: string;
  user_id: string;
  account_id: string;
  category_id: string | null;
  name: string;
  amount: number;
  kind: string;
  transaction_date: string;
  notes: string | null;
  sync_version: number;
  deleted_at: string | null;
  conflict_state: "none" | "pending" | "resolved";
  created_at: string;
  updated_at: string;
};

export type CreateTransactionInput = {
  accountId: string;
  categoryId: string | null;
  name: string;
  amount: number;
  kind: "income" | "expense";
  transactionDate: string;
  notes: string | null;
};

export type SyncStatus = {
  pending: number;
  conflicts: number;
};

export type SyncOutboxItem = {
  id: string;
  entity_type: string;
  entity_id: string;
  operation: string;
  payload: string;
  attempts: number;
  last_error: string | null;
  created_at: string;
};

export function isNativeApp(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export async function pingLocalStore(): Promise<string | null> {
  if (!isNativeApp()) return null;
  return invoke<string>("ping");
}

export async function createLocalTransaction(
  input: CreateTransactionInput,
): Promise<LocalTransaction> {
  return invoke<LocalTransaction>("create_transaction", {
    input: {
      account_id: input.accountId,
      category_id: input.categoryId,
      name: input.name,
      amount: input.amount,
      kind: input.kind,
      transaction_date: input.transactionDate,
      notes: input.notes,
    },
  });
}

export async function listLocalTransactions(): Promise<LocalTransaction[]> {
  return invoke<LocalTransaction[]>("list_transactions");
}

export async function getLocalSyncStatus(): Promise<SyncStatus | null> {
  if (!isNativeApp()) return null;
  return invoke<SyncStatus>("get_sync_status");
}

function payloadToRemote(payload: LocalTransaction) {
  return {
    id: payload.id,
    account_id: payload.account_id,
    category_id: payload.category_id,
    name: payload.name,
    amount: payload.amount,
    kind: payload.kind,
    transaction_date: payload.transaction_date,
    notes: payload.notes,
    sync_version: payload.sync_version,
    deleted_at: payload.deleted_at,
    conflict_state: payload.conflict_state,
    updated_at: payload.updated_at,
  };
}

export async function syncPendingMutations(): Promise<number> {
  if (!isNativeApp()) return 0;

  const sessionResult = await supabase.auth.getSession();
  const session = sessionResult.data.session;
  if (!session) return 0;

  const items = await invoke<SyncOutboxItem[]>("list_pending_sync");
  let synced = 0;

  for (const item of items) {
    try {
      if (item.entity_type === "transaction" && item.operation === "upsert") {
        const payload = JSON.parse(item.payload) as LocalTransaction;
        const remoteResult = await supabase
          .from("transactions")
          .select("id, sync_version, updated_at")
          .eq("id", payload.id)
          .maybeSingle();

        if (remoteResult.error) throw remoteResult.error;

        if (
          remoteResult.data &&
          remoteResult.data.sync_version > payload.sync_version
        ) {
          await supabase.from("sync_conflicts").insert({
            user_id: session.user.id,
            entity_type: "transaction",
            entity_id: payload.id,
            local_payload: payload,
            remote_payload: remoteResult.data,
          });
          await invoke("record_sync_error", {
            outboxId: item.id,
            error: "Konflik sinkronisasi: data remote lebih baru",
          });
          continue;
        }

        const writeResult = await supabase
          .from("transactions")
          .upsert(
            {
              ...payloadToRemote(payload),
              user_id: session.user.id,
            },
            { onConflict: "id" },
          );

        if (writeResult.error) throw writeResult.error;
      } else {
        continue;
      }

      await invoke("complete_sync_item", { outboxId: item.id });
      synced += 1;
    } catch (error) {
      await invoke("record_sync_error", {
        outboxId: item.id,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  return synced;
}
