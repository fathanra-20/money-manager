import { invoke } from "@tauri-apps/api/core";
import { supabase } from "./supabase";
import { isUserEmailVerified } from "./userProfile";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type LocalAccount = {
  id: string;
  user_id: string;
  name: string;
  type: "bank" | "cash" | "card" | "investment" | "other";
  opening_balance: number;
  currency: string;
  sync_version: number;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
};

export type UpsertAccountInput = {
  name: string;
  accountType: LocalAccount["type"];
  openingBalance: number;
  currency?: string;
};

export type LocalCategory = {
  id: string;
  user_id: string;
  name: string;
  kind: "income" | "expense";
  color: string | null;
  icon: string | null;
  sync_version: number;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
};

export type UpsertCategoryInput = {
  name: string;
  kind: "income" | "expense";
  color?: string | null;
  icon?: string | null;
};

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

export type LocalBudget = {
  id: string;
  user_id: string;
  category_id: string | null;
  name: string;
  amount: number;
  period_type: "weekly" | "monthly" | "yearly" | "custom";
  starts_at: string;
  ends_at: string | null;
  sync_version: number;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
};

export type UpsertBudgetInput = {
  categoryId: string | null;
  name: string;
  amount: number;
  periodType: LocalBudget["period_type"];
  startsAt: string;
  endsAt: string | null;
};

export type CreateTransactionInput = {
  accountId: string;
  categoryId: string | null;
  name: string;
  amount: number;
  kind: "income" | "expense" | "transfer";
  transactionDate: string;
  notes: string | null;
};

export type SyncStatus = {
  pending: number;
  conflicts: number;
};

export type SyncOutboxItem = {
  id: string;
  user_id: string;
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

export type SyncEntityType = "account" | "category" | "transaction" | "budget";

export const SYNC_ENTITY_TABLES: Record<
  SyncEntityType,
  "accounts" | "categories" | "transactions" | "budgets"
> = {
  account: "accounts",
  category: "categories",
  transaction: "transactions",
  budget: "budgets",
};

export const REMOTE_ROW_SELECTS: Record<SyncEntityType, string> = {
  account:
    "id, user_id, name, type, opening_balance, currency, sync_version, deleted_at, created_at, updated_at",
  category:
    "id, user_id, name, kind, color, icon, sync_version, deleted_at, created_at, updated_at",
  transaction:
    "id, user_id, account_id, category_id, name, amount, kind, transaction_date, notes, sync_version, deleted_at, conflict_state, created_at, updated_at",
  budget:
    "id, user_id, category_id, name, amount, period_type, starts_at, ends_at, sync_version, deleted_at, created_at, updated_at",
};

const REMOTE_UPSERT_COMMANDS: Record<
  SyncEntityType,
  { command: string; key: string }
> = {
  account: { command: "upsert_remote_accounts", key: "accounts" },
  category: { command: "upsert_remote_categories", key: "categories" },
  transaction: { command: "upsert_remote_transactions", key: "transactions" },
  budget: { command: "upsert_remote_budgets", key: "budgets" },
};

export async function applyRemoteRowsLocally(
  userId: string,
  entityType: SyncEntityType,
  rows: Array<Record<string, unknown>>,
): Promise<number> {
  if (rows.length === 0) return 0;
  const { command, key } = REMOTE_UPSERT_COMMANDS[entityType];
  return invoke<number>(command, { userId, [key]: rows });
}

export async function discardPendingSyncForEntity(
  userId: string,
  entityType: SyncEntityType,
  entityId: string,
): Promise<number> {
  return invoke<number>("discard_pending_sync_for_entity", {
    userId,
    entityType,
    entityId,
  });
}

export async function pingLocalStore(): Promise<string | null> {
  if (!isNativeApp()) return null;
  return invoke<string>("ping");
}

export async function ensureLocalDefaultAccount(
  userId: string,
): Promise<LocalAccount> {
  return invoke<LocalAccount>("ensure_default_account", { userId });
}

export async function listLocalAccounts(userId: string): Promise<LocalAccount[]> {
  return invoke<LocalAccount[]>("list_accounts", { userId });
}

export async function createLocalAccount(
  userId: string,
  input: UpsertAccountInput,
): Promise<LocalAccount> {
  return invoke<LocalAccount>("create_account", { userId, input });
}

export async function updateLocalAccount(
  userId: string,
  accountId: string,
  input: UpsertAccountInput,
): Promise<LocalAccount> {
  return invoke<LocalAccount>("update_account", { userId, accountId, input });
}

export async function deleteLocalAccount(
  userId: string,
  accountId: string,
): Promise<void> {
  return invoke<void>("delete_account", { userId, accountId });
}

export async function ensureLocalDefaultCategories(
  userId: string,
): Promise<LocalCategory[]> {
  return invoke<LocalCategory[]>("ensure_default_categories", { userId });
}

export async function listLocalCategories(
  userId: string,
): Promise<LocalCategory[]> {
  return invoke<LocalCategory[]>("list_categories", { userId });
}

export async function createLocalCategory(
  userId: string,
  input: UpsertCategoryInput,
): Promise<LocalCategory> {
  return invoke<LocalCategory>("create_category", { userId, input });
}

export async function updateLocalCategory(
  userId: string,
  categoryId: string,
  input: UpsertCategoryInput,
): Promise<LocalCategory> {
  return invoke<LocalCategory>("update_category", {
    userId,
    categoryId,
    input,
  });
}

export async function deleteLocalCategory(
  userId: string,
  categoryId: string,
): Promise<void> {
  return invoke<void>("delete_category", { userId, categoryId });
}

export async function createLocalTransaction(
  userId: string,
  input: CreateTransactionInput,
): Promise<LocalTransaction> {
  return invoke<LocalTransaction>("create_transaction", {
    userId,
    input: {
      accountId: input.accountId,
      categoryId: input.categoryId,
      name: input.name,
      amount: input.amount,
      kind: input.kind,
      transactionDate: input.transactionDate,
      notes: input.notes,
    },
  });
}

export async function updateLocalTransaction(
  userId: string,
  transactionId: string,
  input: CreateTransactionInput,
): Promise<LocalTransaction> {
  return invoke<LocalTransaction>("update_transaction", {
    userId,
    transactionId,
    input: {
      accountId: input.accountId,
      categoryId: input.categoryId,
      name: input.name,
      amount: input.amount,
      kind: input.kind,
      transactionDate: input.transactionDate,
      notes: input.notes,
    },
  });
}

export async function deleteLocalTransaction(
  userId: string,
  transactionId: string,
): Promise<void> {
  return invoke<void>("delete_transaction", { userId, transactionId });
}

export async function listLocalTransactions(
  userId: string,
): Promise<LocalTransaction[]> {
  return invoke<LocalTransaction[]>("list_transactions", { userId });
}

export async function listLocalBudgets(userId: string): Promise<LocalBudget[]> {
  return invoke<LocalBudget[]>("list_budgets", { userId });
}

export async function createLocalBudget(
  userId: string,
  input: UpsertBudgetInput,
): Promise<LocalBudget> {
  return invoke<LocalBudget>("create_budget", { userId, input });
}

export async function updateLocalBudget(
  userId: string,
  budgetId: string,
  input: UpsertBudgetInput,
): Promise<LocalBudget> {
  return invoke<LocalBudget>("update_budget", { userId, budgetId, input });
}

export async function deleteLocalBudget(
  userId: string,
  budgetId: string,
): Promise<void> {
  return invoke<void>("delete_budget", { userId, budgetId });
}

export async function getLocalSyncStatus(
  userId: string,
): Promise<SyncStatus | null> {
  if (!isNativeApp()) return null;
  return invoke<SyncStatus>("get_sync_status", { userId });
}

function accountPayloadToRemote(payload: LocalAccount, userId: string) {
  return {
    id: payload.id,
    user_id: userId,
    name: payload.name,
    type: payload.type,
    opening_balance: payload.opening_balance,
    currency: payload.currency,
    sync_version: payload.sync_version,
    deleted_at: payload.deleted_at,
    updated_at: payload.updated_at,
  };
}

function categoryPayloadToRemote(payload: LocalCategory, userId: string) {
  return {
    id: payload.id,
    user_id: userId,
    name: payload.name,
    kind: payload.kind,
    color: payload.color,
    icon: payload.icon,
    sync_version: payload.sync_version,
    deleted_at: payload.deleted_at,
    updated_at: payload.updated_at,
  };
}

function budgetPayloadToRemote(
  payload: LocalBudget,
  userId: string,
  categoryIdOverride?: string | null,
) {
  return {
    id: payload.id,
    user_id: userId,
    category_id:
      categoryIdOverride !== undefined
        ? categoryIdOverride
        : payload.category_id,
    name: payload.name,
    amount: payload.amount,
    period_type: payload.period_type,
    starts_at: payload.starts_at,
    ends_at: payload.ends_at,
    sync_version: payload.sync_version,
    deleted_at: payload.deleted_at,
    updated_at: payload.updated_at,
  };
}

function transactionPayloadToRemote(
  payload: LocalTransaction,
  userId: string,
  categoryIdOverride?: string | null,
) {
  return {
    id: payload.id,
    user_id: userId,
    account_id: payload.account_id,
    category_id:
      categoryIdOverride !== undefined
        ? categoryIdOverride
        : payload.category_id,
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

async function pullRemoteState(userId: string): Promise<void> {
  // Pull WITHOUT filtering deleted_at so remote soft-deletes propagate to SQLite.
  const accountsResult = await supabase
    .from("accounts")
    .select(
      "id, user_id, name, type, opening_balance, currency, sync_version, deleted_at, created_at, updated_at",
    )
    .eq("user_id", userId);

  if (accountsResult.error) throw accountsResult.error;
  if (accountsResult.data && accountsResult.data.length > 0) {
    await invoke("upsert_remote_accounts", {
      userId,
      accounts: accountsResult.data,
    });
  }

  const categoriesResult = await supabase
    .from("categories")
    .select(
      "id, user_id, name, kind, color, icon, sync_version, deleted_at, created_at, updated_at",
    )
    .eq("user_id", userId);

  if (categoriesResult.error) throw categoriesResult.error;
  if (categoriesResult.data && categoriesResult.data.length > 0) {
    await invoke("upsert_remote_categories", {
      userId,
      categories: categoriesResult.data,
    });
  }

  const transactionsResult = await supabase
    .from("transactions")
    .select(
      "id, user_id, account_id, category_id, name, amount, kind, transaction_date, notes, sync_version, deleted_at, conflict_state, created_at, updated_at",
    )
    .eq("user_id", userId);

  if (transactionsResult.error) throw transactionsResult.error;
  if (transactionsResult.data && transactionsResult.data.length > 0) {
    await invoke("upsert_remote_transactions", {
      userId,
      transactions: transactionsResult.data,
    });
  }

  const budgetsResult = await supabase
    .from("budgets")
    .select(
      "id, user_id, category_id, name, amount, period_type, starts_at, ends_at, sync_version, deleted_at, created_at, updated_at",
    )
    .eq("user_id", userId);

  if (budgetsResult.error) throw budgetsResult.error;
  if (budgetsResult.data && budgetsResult.data.length > 0) {
    await invoke("upsert_remote_budgets", {
      userId,
      budgets: budgetsResult.data,
    });
  }
}

async function ensureRemoteAccountExists(
  userId: string,
  accountId: string,
): Promise<boolean> {
  const remoteAccount = await supabase
    .from("accounts")
    .select("id")
    .eq("id", accountId)
    .eq("user_id", userId)
    .maybeSingle();

  if (remoteAccount.error) throw remoteAccount.error;
  if (remoteAccount.data) return true;

  const localAccounts = await listLocalAccounts(userId);
  const matching = localAccounts.find((account) => account.id === accountId);
  if (!matching) return false;

  const upsertResult = await supabase
    .from("accounts")
    .upsert(accountPayloadToRemote(matching, userId), { onConflict: "id" });

  if (upsertResult.error) throw upsertResult.error;
  return true;
}

async function resolveRemoteCategoryId(
  userId: string,
  categoryId: string | null,
): Promise<string | null> {
  if (!categoryId || !UUID_REGEX.test(categoryId)) return null;

  const remoteCategory = await supabase
    .from("categories")
    .select("id")
    .eq("id", categoryId)
    .eq("user_id", userId)
    .maybeSingle();

  if (remoteCategory.error) throw remoteCategory.error;
  if (remoteCategory.data) return categoryId;

  const localCategories = await listLocalCategories(userId);
  const matching = localCategories.find(
    (category) => category.id === categoryId,
  );
  if (!matching) return null;

  const upsertResult = await supabase
    .from("categories")
    .upsert(categoryPayloadToRemote(matching, userId), { onConflict: "id" });
  if (upsertResult.error) throw upsertResult.error;
  return categoryId;
}

async function recordSyncConflict(
  userId: string,
  entityType: SyncEntityType,
  entityId: string,
  localPayload: unknown,
  remotePayload: unknown,
): Promise<void> {
  // Keep a single pending conflict per entity so repeated sync retries don't pile up duplicates.
  const existing = await supabase
    .from("sync_conflicts")
    .select("id")
    .eq("user_id", userId)
    .eq("entity_type", entityType)
    .eq("entity_id", entityId)
    .eq("status", "pending")
    .limit(1)
    .maybeSingle();

  if (existing.error) throw existing.error;

  if (existing.data) {
    const updateResult = await supabase
      .from("sync_conflicts")
      .update({ local_payload: localPayload, remote_payload: remotePayload })
      .eq("id", existing.data.id)
      .eq("user_id", userId);
    if (updateResult.error) throw updateResult.error;
    return;
  }

  const insertResult = await supabase.from("sync_conflicts").insert({
    user_id: userId,
    entity_type: entityType,
    entity_id: entityId,
    local_payload: localPayload,
    remote_payload: remotePayload,
  });
  if (insertResult.error) throw insertResult.error;
}

async function detectRemoteConflict(
  userId: string,
  entityType: SyncEntityType,
  payload: { id: string; sync_version: number },
): Promise<boolean> {
  const remoteResult = await supabase
    .from(SYNC_ENTITY_TABLES[entityType])
    .select(REMOTE_ROW_SELECTS[entityType])
    .eq("id", payload.id)
    .eq("user_id", userId)
    .maybeSingle();

  if (remoteResult.error) throw remoteResult.error;
  const remote = remoteResult.data as unknown as {
    sync_version?: number;
  } | null;

  if (
    remote &&
    Number(remote.sync_version ?? 0) > Number(payload.sync_version ?? 0)
  ) {
    await recordSyncConflict(userId, entityType, payload.id, payload, remote);
    return true;
  }
  return false;
}

export async function syncPendingMutations(
  expectedUserId?: string,
): Promise<number> {
  if (!isNativeApp()) return 0;

  const sessionResult = await supabase.auth.getSession();
  const session = sessionResult.data.session;
  if (!session?.user || !isUserEmailVerified(session.user)) return 0;

  const userId = session.user.id;
  if (expectedUserId && userId !== expectedUserId) return 0;

  await pullRemoteState(userId);

  const items = await invoke<SyncOutboxItem[]>("list_pending_sync", { userId });
  let synced = 0;

  for (const item of items) {
    try {
      if (item.entity_type === "account" && item.operation === "upsert") {
        const payload = JSON.parse(item.payload) as LocalAccount;
        if (!UUID_REGEX.test(payload.id)) {
          await invoke("record_sync_error", {
            userId,
            outboxId: item.id,
            error: "ID rekening bukan UUID yang valid",
          });
          continue;
        }

        if (await detectRemoteConflict(userId, "account", payload)) {
          await invoke("record_sync_error", {
            userId,
            outboxId: item.id,
            error: "Konflik sinkronisasi: data dompet di server lebih baru",
          });
          continue;
        }

        const writeResult = await supabase
          .from("accounts")
          .upsert(accountPayloadToRemote(payload, userId), {
            onConflict: "id",
          });
        if (writeResult.error) throw writeResult.error;
      } else if (
        item.entity_type === "category" &&
        item.operation === "upsert"
      ) {
        const payload = JSON.parse(item.payload) as LocalCategory;
        if (!UUID_REGEX.test(payload.id)) {
          await invoke("record_sync_error", {
            userId,
            outboxId: item.id,
            error: "ID kategori bukan UUID yang valid",
          });
          continue;
        }

        if (await detectRemoteConflict(userId, "category", payload)) {
          await invoke("record_sync_error", {
            userId,
            outboxId: item.id,
            error: "Konflik sinkronisasi: data kategori di server lebih baru",
          });
          continue;
        }

        const writeResult = await supabase
          .from("categories")
          .upsert(categoryPayloadToRemote(payload, userId), {
            onConflict: "id",
          });
        if (writeResult.error) throw writeResult.error;
      } else if (
        item.entity_type === "budget" &&
        item.operation === "upsert"
      ) {
        const payload = JSON.parse(item.payload) as LocalBudget;
        if (!UUID_REGEX.test(payload.id)) {
          await invoke("record_sync_error", {
            userId,
            outboxId: item.id,
            error: "ID anggaran bukan UUID yang valid",
          });
          continue;
        }

        const remoteCategoryId = await resolveRemoteCategoryId(
          userId,
          payload.category_id,
        );

        if (await detectRemoteConflict(userId, "budget", payload)) {
          await invoke("record_sync_error", {
            userId,
            outboxId: item.id,
            error: "Konflik sinkronisasi: data anggaran remote lebih baru",
          });
          continue;
        }

        const writeResult = await supabase
          .from("budgets")
          .upsert(budgetPayloadToRemote(payload, userId, remoteCategoryId), {
            onConflict: "id",
          });
        if (writeResult.error) throw writeResult.error;
      } else if (
        item.entity_type === "transaction" &&
        item.operation === "upsert"
      ) {
        const payload = JSON.parse(item.payload) as LocalTransaction;
        if (!UUID_REGEX.test(payload.account_id)) {
          await invoke("record_sync_error", {
            userId,
            outboxId: item.id,
            error: "Relasi rekening transaksi tidak valid (bukan UUID)",
          });
          continue;
        }

        const parentReady = await ensureRemoteAccountExists(
          userId,
          payload.account_id,
        );
        if (!parentReady) {
          await invoke("record_sync_error", {
            userId,
            outboxId: item.id,
            error: "Rekening induk belum tersedia di server",
          });
          continue;
        }

        const remoteCategoryId = await resolveRemoteCategoryId(
          userId,
          payload.category_id,
        );

        if (await detectRemoteConflict(userId, "transaction", payload)) {
          await invoke("record_sync_error", {
            userId,
            outboxId: item.id,
            error: "Konflik sinkronisasi: data remote lebih baru",
          });
          continue;
        }

        const writeResult = await supabase
          .from("transactions")
          .upsert(
            transactionPayloadToRemote(payload, userId, remoteCategoryId),
            {
              onConflict: "id",
            },
          );

        if (writeResult.error) throw writeResult.error;
      } else {
        continue;
      }

      await invoke("complete_sync_item", { userId, outboxId: item.id });
      synced += 1;
    } catch (error) {
      await invoke("record_sync_error", {
        userId,
        outboxId: item.id,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  return synced;
}
