import type { User } from "@supabase/supabase-js";
import { supabase } from "./supabase";
import { isUserEmailVerified } from "./userProfile";
import {
  createLocalTransaction,
  ensureLocalDefaultAccount,
  isNativeApp,
  listLocalAccounts,
  listLocalTransactions,
  syncPendingMutations,
  type LocalAccount,
  type LocalTransaction,
} from "./localStore";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class AuthRequiredError extends Error {
  constructor(
    message = "Sesi autentikasi tidak valid atau email belum diverifikasi.",
  ) {
    super(message);
    this.name = "AuthRequiredError";
  }
}

export type DashboardTransaction = {
  id: string;
  accountId: string;
  name: string;
  category: string;
  date: string;
  amount: number;
  type: "income" | "expense";
  icon: string;
};

export type DashboardFinanceSnapshot = {
  accounts: LocalAccount[];
  transactions: DashboardTransaction[];
  defaultAccountId: string;
  openingBalanceTotal: number;
  syncStateLabel: string;
};

export type AddTransactionRequest = {
  name: string;
  amount: number;
  kind: "income" | "expense";
  categoryLabel: string;
  accountId?: string;
};

export async function requireVerifiedSessionUser(): Promise<User> {
  const { data, error } = await supabase.auth.getSession();
  if (error || !data.session?.user || !isUserEmailVerified(data.session.user)) {
    throw new AuthRequiredError();
  }
  return data.session.user;
}

function buildIcon(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    return `${words[0][0]}${words[1][0]}`.toUpperCase();
  }
  return (name.trim().charAt(0) || "T").toUpperCase();
}

function mapTransactionToDashboard(
  row: LocalTransaction,
): DashboardTransaction {
  return {
    id: row.id,
    accountId: row.account_id,
    name: row.name,
    category: row.notes?.trim() || "Tanpa kategori",
    date: row.transaction_date,
    amount: Number(row.amount),
    type: row.kind === "income" ? "income" : "expense",
    icon: buildIcon(row.name),
  };
}

async function ensureRemoteDefaultAccount(
  userId: string,
): Promise<LocalAccount[]> {
  const listResult = await supabase
    .from("accounts")
    .select(
      "id, user_id, name, type, opening_balance, currency, sync_version, deleted_at, created_at, updated_at",
    )
    .eq("user_id", userId)
    .is("deleted_at", null)
    .order("created_at", { ascending: true });

  if (listResult.error) throw listResult.error;
  if (listResult.data && listResult.data.length > 0) {
    return listResult.data as LocalAccount[];
  }

  const created = {
    id: crypto.randomUUID(),
    user_id: userId,
    name: "Dompet Tunai",
    type: "cash" as const,
    opening_balance: 0,
    currency: "IDR",
  };

  const insertResult = await supabase
    .from("accounts")
    .insert(created)
    .select(
      "id, user_id, name, type, opening_balance, currency, sync_version, deleted_at, created_at, updated_at",
    )
    .single();

  if (insertResult.error) throw insertResult.error;
  return [insertResult.data as LocalAccount];
}

export async function loadDashboardFinanceData(): Promise<DashboardFinanceSnapshot> {
  const user = await requireVerifiedSessionUser();

  if (isNativeApp()) {
    let online = true;
    try {
      await syncPendingMutations(user.id);
    } catch {
      online = false;
    }

    const beforeAccounts = await listLocalAccounts(user.id);
    const defaultAccount = await ensureLocalDefaultAccount(user.id);
    const createdDefaultAccount = beforeAccounts.length === 0;

    if (createdDefaultAccount && online) {
      try {
        await syncPendingMutations(user.id);
      } catch {
        online = false;
      }
    }

    const accounts = await listLocalAccounts(user.id);
    const transactions = await listLocalTransactions(user.id);

    return {
      accounts,
      transactions: transactions.map(mapTransactionToDashboard),
      defaultAccountId: defaultAccount.id,
      openingBalanceTotal: accounts.reduce(
        (sum, account) => sum + Number(account.opening_balance || 0),
        0,
      ),
      syncStateLabel: online ? "Tersinkron" : "Luring",
    };
  }

  const accounts = await ensureRemoteDefaultAccount(user.id);
  const txResult = await supabase
    .from("transactions")
    .select(
      "id, user_id, account_id, category_id, name, amount, kind, transaction_date, notes, sync_version, deleted_at, conflict_state, created_at, updated_at",
    )
    .eq("user_id", user.id)
    .is("deleted_at", null)
    .order("transaction_date", { ascending: false })
    .order("created_at", { ascending: false });

  if (txResult.error) throw txResult.error;

  return {
    accounts,
    transactions: ((txResult.data ?? []) as LocalTransaction[]).map(
      mapTransactionToDashboard,
    ),
    defaultAccountId: accounts[0].id,
    openingBalanceTotal: accounts.reduce(
      (sum, account) => sum + Number(account.opening_balance || 0),
      0,
    ),
    syncStateLabel: "Tersinkron",
  };
}

export async function addAuthenticatedTransaction(
  request: AddTransactionRequest,
): Promise<{ transaction: DashboardTransaction; syncStateLabel: string }> {
  const user = await requireVerifiedSessionUser();
  const transactionDate = new Date().toISOString().slice(0, 10);

  if (isNativeApp()) {
    const resolvedAccountId =
      request.accountId && UUID_REGEX.test(request.accountId)
        ? request.accountId
        : (await ensureLocalDefaultAccount(user.id)).id;

    const created = await createLocalTransaction(user.id, {
      accountId: resolvedAccountId,
      categoryId: null,
      name: request.name.trim(),
      amount: request.amount,
      kind: request.kind,
      transactionDate,
      notes: request.categoryLabel.trim() || null,
    });

    let syncStateLabel = "Tersimpan lokal";
    try {
      const synced = await syncPendingMutations(user.id);
      syncStateLabel = synced > 0 ? "Tersinkron" : "Menunggu sinkron";
    } catch {
      syncStateLabel = "Luring";
    }

    return {
      transaction: mapTransactionToDashboard(created),
      syncStateLabel,
    };
  }

  let resolvedAccountId = request.accountId;
  if (!resolvedAccountId || !UUID_REGEX.test(resolvedAccountId)) {
    const accounts = await ensureRemoteDefaultAccount(user.id);
    resolvedAccountId = accounts[0].id;
  }

  const insertResult = await supabase
    .from("transactions")
    .insert({
      user_id: user.id,
      account_id: resolvedAccountId,
      category_id: null,
      name: request.name.trim(),
      amount: request.amount,
      kind: request.kind,
      transaction_date: transactionDate,
      notes: request.categoryLabel.trim() || null,
    })
    .select(
      "id, user_id, account_id, category_id, name, amount, kind, transaction_date, notes, sync_version, deleted_at, conflict_state, created_at, updated_at",
    )
    .single();

  if (insertResult.error) throw insertResult.error;

  return {
    transaction: mapTransactionToDashboard(insertResult.data as LocalTransaction),
    syncStateLabel: "Tersinkron",
  };
}
