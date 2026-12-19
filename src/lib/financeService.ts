import type { User } from "@supabase/supabase-js";
import { supabase } from "./supabase";
import { isUserEmailVerified } from "./userProfile";
import {
  createLocalAccount,
  createLocalCategory,
  createLocalTransaction,
  deleteLocalAccount,
  deleteLocalCategory,
  deleteLocalTransaction,
  ensureLocalDefaultAccount,
  ensureLocalDefaultCategories,
  isNativeApp,
  listLocalAccounts,
  listLocalCategories,
  listLocalTransactions,
  syncPendingMutations,
  updateLocalAccount,
  updateLocalCategory,
  updateLocalTransaction,
  type LocalAccount,
  type LocalCategory,
  type LocalTransaction,
} from "./localStore";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const STARTER_CATEGORIES: ReadonlyArray<{
  name: string;
  kind: "income" | "expense";
  color: string;
}> = [
  { name: "Makan & Minum", kind: "expense", color: "#d8684c" },
  { name: "Transportasi", kind: "expense", color: "#3158d4" },
  { name: "Belanja", kind: "expense", color: "#d97706" },
  { name: "Tagihan & Utilitas", kind: "expense", color: "#64748b" },
  { name: "Gaji", kind: "income", color: "#2f8e69" },
  { name: "Bonus & Lainnya", kind: "income", color: "#0891b2" },
];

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
  accountName: string;
  categoryId: string | null;
  category: string;
  categoryColor: string | null;
  name: string;
  date: string;
  amount: number;
  type: "income" | "expense";
  notes: string | null;
  syncVersion: number;
  icon: string;
};

export type DashboardFinanceSnapshot = {
  accounts: LocalAccount[];
  categories?: LocalCategory[];
  transactions: DashboardTransaction[];
  defaultAccountId: string;
  openingBalanceTotal: number;
  syncStateLabel: string;
};

export type AccountSummary = LocalAccount & {
  currentBalance: number;
  incomeTotal: number;
  expenseTotal: number;
  transactionCount: number;
};

export type TransactionPeriodFilter =
  | "all"
  | "this_month"
  | "last_30_days"
  | "custom";

export type TransactionFilters = {
  query: string;
  kind: "all" | "income" | "expense";
  accountId: string;
  categoryId: string;
  period: TransactionPeriodFilter;
  dateFrom?: string;
  dateTo?: string;
};

export type SaveAccountRequest = {
  name: string;
  type: LocalAccount["type"];
  openingBalance: number;
};

export type SaveCategoryRequest = {
  name: string;
  kind: "income" | "expense";
  color: string;
};

export type SaveTransactionRequest = {
  name: string;
  amount: number;
  kind: "income" | "expense";
  accountId: string;
  categoryId: string | null;
  transactionDate: string;
  notes: string | null;
};

export type AddTransactionRequest = {
  name: string;
  amount: number;
  kind: "income" | "expense";
  categoryLabel: string;
  accountId?: string;
};

const ACCOUNT_SELECT =
  "id, user_id, name, type, opening_balance, currency, sync_version, deleted_at, created_at, updated_at";
const CATEGORY_SELECT =
  "id, user_id, name, kind, color, icon, sync_version, deleted_at, created_at, updated_at";
const TRANSACTION_SELECT =
  "id, user_id, account_id, category_id, name, amount, kind, transaction_date, notes, sync_version, deleted_at, conflict_state, created_at, updated_at";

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

export function mapTransactionToDashboard(
  row: LocalTransaction,
  accountMap?: Map<string, LocalAccount>,
  categoryMap?: Map<string, LocalCategory>,
): DashboardTransaction {
  const account = accountMap?.get(row.account_id);
  const category = row.category_id ? categoryMap?.get(row.category_id) : undefined;
  return {
    id: row.id,
    accountId: row.account_id,
    accountName: account?.name ?? "Dompet",
    categoryId: row.category_id,
    category: category?.name ?? "Tanpa kategori",
    categoryColor: category?.color ?? null,
    name: row.name,
    date: row.transaction_date,
    amount: Number(row.amount),
    type: row.kind === "income" ? "income" : "expense",
    notes: row.notes?.trim() ? row.notes.trim() : null,
    syncVersion: Number(row.sync_version ?? 1),
    icon: buildIcon(row.name),
  };
}

export function computeAccountSummaries(
  accounts: LocalAccount[],
  transactions: DashboardTransaction[],
): { summaries: AccountSummary[]; totalBalance: number } {
  const stats = new Map<
    string,
    { income: number; expense: number; count: number }
  >();

  for (const tx of transactions) {
    const entry = stats.get(tx.accountId) ?? { income: 0, expense: 0, count: 0 };
    if (tx.type === "income") {
      entry.income += tx.amount;
    } else {
      entry.expense += tx.amount;
    }
    entry.count += 1;
    stats.set(tx.accountId, entry);
  }

  const summaries: AccountSummary[] = accounts.map((account) => {
    const entry = stats.get(account.id) ?? { income: 0, expense: 0, count: 0 };
    const opening = Number(account.opening_balance || 0);
    return {
      ...account,
      incomeTotal: entry.income,
      expenseTotal: entry.expense,
      transactionCount: entry.count,
      currentBalance: opening + entry.income - entry.expense,
    };
  });

  const totalBalance = summaries.reduce(
    (sum, item) => sum + item.currentBalance,
    0,
  );

  return { summaries, totalBalance };
}

function formatDateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function filterTransactions(
  transactions: DashboardTransaction[],
  filters: TransactionFilters,
  nowDate: Date = new Date(),
): DashboardTransaction[] {
  const normalizedQuery = filters.query.trim().toLowerCase();
  const currentMonthPrefix = formatDateKey(nowDate).slice(0, 7);
  const thirtyDaysAgo = new Date(nowDate);
  thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 29);
  const thirtyDaysKey = formatDateKey(thirtyDaysAgo);
  const todayKey = formatDateKey(nowDate);

  return transactions.filter((tx) => {
    if (filters.kind !== "all" && tx.type !== filters.kind) {
      return false;
    }

    if (filters.accountId !== "all" && tx.accountId !== filters.accountId) {
      return false;
    }

    if (filters.categoryId === "uncategorized") {
      if (tx.categoryId) return false;
    } else if (
      filters.categoryId !== "all" &&
      tx.categoryId !== filters.categoryId
    ) {
      return false;
    }

    if (filters.period === "this_month") {
      if (!tx.date.startsWith(currentMonthPrefix)) return false;
    } else if (filters.period === "last_30_days") {
      if (tx.date < thirtyDaysKey || tx.date > todayKey) return false;
    } else if (filters.period === "custom") {
      if (filters.dateFrom && tx.date < filters.dateFrom) return false;
      if (filters.dateTo && tx.date > filters.dateTo) return false;
    }

    if (normalizedQuery.length > 0) {
      const haystack = [
        tx.name,
        tx.category,
        tx.accountName,
        tx.notes ?? "",
      ]
        .join(" ")
        .toLowerCase();
      if (!haystack.includes(normalizedQuery)) return false;
    }

    return true;
  });
}

async function tryNativeSync(userId: string): Promise<string> {
  try {
    const synced = await syncPendingMutations(userId);
    return synced > 0 ? "Tersinkron" : "Siap sinkron";
  } catch {
    return "Luring";
  }
}

async function ensureRemoteDefaultAccount(
  userId: string,
): Promise<LocalAccount[]> {
  const listResult = await supabase
    .from("accounts")
    .select(ACCOUNT_SELECT)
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
    .select(ACCOUNT_SELECT)
    .single();

  if (insertResult.error) throw insertResult.error;
  return [insertResult.data as LocalAccount];
}

async function ensureRemoteDefaultCategories(
  userId: string,
): Promise<LocalCategory[]> {
  // Count ALL rows (including soft-deleted) so deleted starter categories are not re-seeded.
  const countResult = await supabase
    .from("categories")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId);

  if (countResult.error) throw countResult.error;
  if ((countResult.count ?? 0) === 0) {
    const rows = STARTER_CATEGORIES.map((item) => ({
      id: crypto.randomUUID(),
      user_id: userId,
      name: item.name,
      kind: item.kind,
      color: item.color,
      icon: null,
    }));
    const insertResult = await supabase.from("categories").insert(rows);
    if (insertResult.error) throw insertResult.error;
  }

  const listResult = await supabase
    .from("categories")
    .select(CATEGORY_SELECT)
    .eq("user_id", userId)
    .is("deleted_at", null)
    .order("kind", { ascending: true })
    .order("name", { ascending: true });

  if (listResult.error) throw listResult.error;
  return (listResult.data ?? []) as LocalCategory[];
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
    const beforeCategories = await listLocalCategories(user.id);
    const defaultAccount = await ensureLocalDefaultAccount(user.id);
    await ensureLocalDefaultCategories(user.id);

    if ((beforeAccounts.length === 0 || beforeCategories.length === 0) && online) {
      try {
        await syncPendingMutations(user.id);
      } catch {
        online = false;
      }
    }

    const accounts = await listLocalAccounts(user.id);
    const categories = await listLocalCategories(user.id);
    const rawTransactions = await listLocalTransactions(user.id);

    const accountMap = new Map(accounts.map((item) => [item.id, item]));
    const categoryMap = new Map(categories.map((item) => [item.id, item]));

    return {
      accounts,
      categories,
      transactions: rawTransactions.map((row) =>
        mapTransactionToDashboard(row, accountMap, categoryMap),
      ),
      defaultAccountId: defaultAccount.id,
      openingBalanceTotal: accounts.reduce(
        (sum, account) => sum + Number(account.opening_balance || 0),
        0,
      ),
      syncStateLabel: online ? "Tersinkron" : "Luring",
    };
  }

  const [accounts, categories] = await Promise.all([
    ensureRemoteDefaultAccount(user.id),
    ensureRemoteDefaultCategories(user.id),
  ]);

  const txResult = await supabase
    .from("transactions")
    .select(TRANSACTION_SELECT)
    .eq("user_id", user.id)
    .is("deleted_at", null)
    .order("transaction_date", { ascending: false })
    .order("created_at", { ascending: false });

  if (txResult.error) throw txResult.error;

  const accountMap = new Map(accounts.map((item) => [item.id, item]));
  const categoryMap = new Map(categories.map((item) => [item.id, item]));

  return {
    accounts,
    categories,
    transactions: ((txResult.data ?? []) as LocalTransaction[]).map((row) =>
      mapTransactionToDashboard(row, accountMap, categoryMap),
    ),
    defaultAccountId: accounts[0].id,
    openingBalanceTotal: accounts.reduce(
      (sum, account) => sum + Number(account.opening_balance || 0),
      0,
    ),
    syncStateLabel: "Tersinkron",
  };
}

// --- Accounts CRUD ---

export async function createFinanceAccount(
  request: SaveAccountRequest,
): Promise<{ account: LocalAccount; syncStateLabel: string }> {
  const user = await requireVerifiedSessionUser();

  if (isNativeApp()) {
    const account = await createLocalAccount(user.id, {
      name: request.name.trim(),
      accountType: request.type,
      openingBalance: request.openingBalance,
      currency: "IDR",
    });
    const syncStateLabel = await tryNativeSync(user.id);
    return { account, syncStateLabel };
  }

  const result = await supabase
    .from("accounts")
    .insert({
      user_id: user.id,
      name: request.name.trim(),
      type: request.type,
      opening_balance: request.openingBalance,
      currency: "IDR",
    })
    .select(ACCOUNT_SELECT)
    .single();

  if (result.error) throw result.error;
  return { account: result.data as LocalAccount, syncStateLabel: "Tersinkron" };
}

export async function updateFinanceAccount(
  accountId: string,
  request: SaveAccountRequest,
): Promise<{ account: LocalAccount; syncStateLabel: string }> {
  const user = await requireVerifiedSessionUser();

  if (isNativeApp()) {
    const account = await updateLocalAccount(user.id, accountId, {
      name: request.name.trim(),
      accountType: request.type,
      openingBalance: request.openingBalance,
      currency: "IDR",
    });
    const syncStateLabel = await tryNativeSync(user.id);
    return { account, syncStateLabel };
  }

  const currentResult = await supabase
    .from("accounts")
    .select("sync_version")
    .eq("id", accountId)
    .eq("user_id", user.id)
    .is("deleted_at", null)
    .maybeSingle();

  if (currentResult.error) throw currentResult.error;
  if (!currentResult.data) {
    throw new Error("Dompet tidak ditemukan.");
  }

  const result = await supabase
    .from("accounts")
    .update({
      name: request.name.trim(),
      type: request.type,
      opening_balance: request.openingBalance,
      sync_version: Number(currentResult.data.sync_version ?? 1) + 1,
    })
    .eq("id", accountId)
    .eq("user_id", user.id)
    .select(ACCOUNT_SELECT)
    .single();

  if (result.error) throw result.error;
  return { account: result.data as LocalAccount, syncStateLabel: "Tersinkron" };
}

export async function deleteFinanceAccount(
  accountId: string,
): Promise<{ syncStateLabel: string }> {
  const user = await requireVerifiedSessionUser();

  if (isNativeApp()) {
    await deleteLocalAccount(user.id, accountId);
    const syncStateLabel = await tryNativeSync(user.id);
    return { syncStateLabel };
  }

  const activeAccountsResult = await supabase
    .from("accounts")
    .select("id, sync_version")
    .eq("user_id", user.id)
    .is("deleted_at", null);

  if (activeAccountsResult.error) throw activeAccountsResult.error;
  const activeAccounts = activeAccountsResult.data ?? [];
  const target = activeAccounts.find((item) => item.id === accountId);
  if (!target) {
    throw new Error("Dompet tidak ditemukan.");
  }
  if (activeAccounts.length <= 1) {
    throw new Error("Minimal satu dompet aktif harus tetap tersedia.");
  }

  const txCountResult = await supabase
    .from("transactions")
    .select("id", { count: "exact", head: true })
    .eq("user_id", user.id)
    .eq("account_id", accountId)
    .is("deleted_at", null);

  if (txCountResult.error) throw txCountResult.error;
  if ((txCountResult.count ?? 0) > 0) {
    throw new Error(
      "Dompet masih memiliki transaksi aktif. Pindahkan atau hapus transaksi terkait terlebih dahulu.",
    );
  }

  const deleteResult = await supabase
    .from("accounts")
    .update({
      deleted_at: new Date().toISOString(),
      sync_version: Number(target.sync_version ?? 1) + 1,
    })
    .eq("id", accountId)
    .eq("user_id", user.id);

  if (deleteResult.error) throw deleteResult.error;
  return { syncStateLabel: "Tersinkron" };
}

// --- Categories CRUD ---

export async function createFinanceCategory(
  request: SaveCategoryRequest,
): Promise<{ category: LocalCategory; syncStateLabel: string }> {
  const user = await requireVerifiedSessionUser();

  if (isNativeApp()) {
    const category = await createLocalCategory(user.id, {
      name: request.name.trim(),
      kind: request.kind,
      color: request.color,
    });
    const syncStateLabel = await tryNativeSync(user.id);
    return { category, syncStateLabel };
  }

  const result = await supabase
    .from("categories")
    .insert({
      user_id: user.id,
      name: request.name.trim(),
      kind: request.kind,
      color: request.color,
      icon: null,
    })
    .select(CATEGORY_SELECT)
    .single();

  if (result.error) throw result.error;
  return {
    category: result.data as LocalCategory,
    syncStateLabel: "Tersinkron",
  };
}

export async function updateFinanceCategory(
  categoryId: string,
  request: SaveCategoryRequest,
): Promise<{ category: LocalCategory; syncStateLabel: string }> {
  const user = await requireVerifiedSessionUser();

  if (isNativeApp()) {
    const category = await updateLocalCategory(user.id, categoryId, {
      name: request.name.trim(),
      kind: request.kind,
      color: request.color,
    });
    const syncStateLabel = await tryNativeSync(user.id);
    return { category, syncStateLabel };
  }

  const currentResult = await supabase
    .from("categories")
    .select("sync_version")
    .eq("id", categoryId)
    .eq("user_id", user.id)
    .is("deleted_at", null)
    .maybeSingle();

  if (currentResult.error) throw currentResult.error;
  if (!currentResult.data) {
    throw new Error("Kategori tidak ditemukan.");
  }

  const result = await supabase
    .from("categories")
    .update({
      name: request.name.trim(),
      kind: request.kind,
      color: request.color,
      sync_version: Number(currentResult.data.sync_version ?? 1) + 1,
    })
    .eq("id", categoryId)
    .eq("user_id", user.id)
    .select(CATEGORY_SELECT)
    .single();

  if (result.error) throw result.error;
  return {
    category: result.data as LocalCategory,
    syncStateLabel: "Tersinkron",
  };
}

export async function deleteFinanceCategory(
  categoryId: string,
): Promise<{ syncStateLabel: string }> {
  const user = await requireVerifiedSessionUser();

  if (isNativeApp()) {
    await deleteLocalCategory(user.id, categoryId);
    const syncStateLabel = await tryNativeSync(user.id);
    return { syncStateLabel };
  }

  const currentResult = await supabase
    .from("categories")
    .select("sync_version")
    .eq("id", categoryId)
    .eq("user_id", user.id)
    .is("deleted_at", null)
    .maybeSingle();

  if (currentResult.error) throw currentResult.error;
  if (!currentResult.data) {
    throw new Error("Kategori tidak ditemukan.");
  }

  const deleteResult = await supabase
    .from("categories")
    .update({
      deleted_at: new Date().toISOString(),
      sync_version: Number(currentResult.data.sync_version ?? 1) + 1,
    })
    .eq("id", categoryId)
    .eq("user_id", user.id);

  if (deleteResult.error) throw deleteResult.error;
  return { syncStateLabel: "Tersinkron" };
}

// --- Transactions CRUD ---

export async function createFinanceTransaction(
  request: SaveTransactionRequest,
  context?: { accounts?: LocalAccount[]; categories?: LocalCategory[] },
): Promise<{ transaction: DashboardTransaction; syncStateLabel: string }> {
  const user = await requireVerifiedSessionUser();
  const normalizedCategoryId =
    request.categoryId && UUID_REGEX.test(request.categoryId)
      ? request.categoryId
      : null;
  const normalizedNotes = request.notes?.trim() ? request.notes.trim() : null;

  const accountMap = context?.accounts
    ? new Map(context.accounts.map((item) => [item.id, item]))
    : undefined;
  const categoryMap = context?.categories
    ? new Map(context.categories.map((item) => [item.id, item]))
    : undefined;

  if (isNativeApp()) {
    const resolvedAccountId =
      request.accountId && UUID_REGEX.test(request.accountId)
        ? request.accountId
        : (await ensureLocalDefaultAccount(user.id)).id;

    const created = await createLocalTransaction(user.id, {
      accountId: resolvedAccountId,
      categoryId: normalizedCategoryId,
      name: request.name.trim(),
      amount: request.amount,
      kind: request.kind,
      transactionDate: request.transactionDate,
      notes: normalizedNotes,
    });

    const syncStateLabel = await tryNativeSync(user.id);
    return {
      transaction: mapTransactionToDashboard(created, accountMap, categoryMap),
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
      category_id: normalizedCategoryId,
      name: request.name.trim(),
      amount: request.amount,
      kind: request.kind,
      transaction_date: request.transactionDate,
      notes: normalizedNotes,
    })
    .select(TRANSACTION_SELECT)
    .single();

  if (insertResult.error) throw insertResult.error;
  return {
    transaction: mapTransactionToDashboard(
      insertResult.data as LocalTransaction,
      accountMap,
      categoryMap,
    ),
    syncStateLabel: "Tersinkron",
  };
}

export async function updateFinanceTransaction(
  transactionId: string,
  request: SaveTransactionRequest,
  context?: { accounts?: LocalAccount[]; categories?: LocalCategory[] },
): Promise<{ transaction: DashboardTransaction; syncStateLabel: string }> {
  const user = await requireVerifiedSessionUser();
  const normalizedCategoryId =
    request.categoryId && UUID_REGEX.test(request.categoryId)
      ? request.categoryId
      : null;
  const normalizedNotes = request.notes?.trim() ? request.notes.trim() : null;

  const accountMap = context?.accounts
    ? new Map(context.accounts.map((item) => [item.id, item]))
    : undefined;
  const categoryMap = context?.categories
    ? new Map(context.categories.map((item) => [item.id, item]))
    : undefined;

  if (isNativeApp()) {
    const updated = await updateLocalTransaction(user.id, transactionId, {
      accountId: request.accountId,
      categoryId: normalizedCategoryId,
      name: request.name.trim(),
      amount: request.amount,
      kind: request.kind,
      transactionDate: request.transactionDate,
      notes: normalizedNotes,
    });
    const syncStateLabel = await tryNativeSync(user.id);
    return {
      transaction: mapTransactionToDashboard(updated, accountMap, categoryMap),
      syncStateLabel,
    };
  }

  const currentResult = await supabase
    .from("transactions")
    .select("sync_version")
    .eq("id", transactionId)
    .eq("user_id", user.id)
    .is("deleted_at", null)
    .maybeSingle();

  if (currentResult.error) throw currentResult.error;
  if (!currentResult.data) {
    throw new Error("Transaksi tidak ditemukan.");
  }

  const updateResult = await supabase
    .from("transactions")
    .update({
      account_id: request.accountId,
      category_id: normalizedCategoryId,
      name: request.name.trim(),
      amount: request.amount,
      kind: request.kind,
      transaction_date: request.transactionDate,
      notes: normalizedNotes,
      sync_version: Number(currentResult.data.sync_version ?? 1) + 1,
    })
    .eq("id", transactionId)
    .eq("user_id", user.id)
    .select(TRANSACTION_SELECT)
    .single();

  if (updateResult.error) throw updateResult.error;
  return {
    transaction: mapTransactionToDashboard(
      updateResult.data as LocalTransaction,
      accountMap,
      categoryMap,
    ),
    syncStateLabel: "Tersinkron",
  };
}

export async function deleteFinanceTransaction(
  transactionId: string,
): Promise<{ syncStateLabel: string }> {
  const user = await requireVerifiedSessionUser();

  if (isNativeApp()) {
    await deleteLocalTransaction(user.id, transactionId);
    const syncStateLabel = await tryNativeSync(user.id);
    return { syncStateLabel };
  }

  const currentResult = await supabase
    .from("transactions")
    .select("sync_version")
    .eq("id", transactionId)
    .eq("user_id", user.id)
    .is("deleted_at", null)
    .maybeSingle();

  if (currentResult.error) throw currentResult.error;
  if (!currentResult.data) {
    throw new Error("Transaksi tidak ditemukan.");
  }

  const deleteResult = await supabase
    .from("transactions")
    .update({
      deleted_at: new Date().toISOString(),
      sync_version: Number(currentResult.data.sync_version ?? 1) + 1,
    })
    .eq("id", transactionId)
    .eq("user_id", user.id);

  if (deleteResult.error) throw deleteResult.error;
  return { syncStateLabel: "Tersinkron" };
}

export async function addAuthenticatedTransaction(
  request: AddTransactionRequest,
): Promise<{ transaction: DashboardTransaction; syncStateLabel: string }> {
  return createFinanceTransaction({
    name: request.name,
    amount: request.amount,
    kind: request.kind,
    accountId: request.accountId ?? "",
    categoryId: null,
    transactionDate: new Date().toISOString().slice(0, 10),
    notes: request.categoryLabel.trim() || null,
  });
}
