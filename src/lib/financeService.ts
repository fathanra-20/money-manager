import type { User } from "@supabase/supabase-js";
import { supabase } from "./supabase";
import { isUserEmailVerified } from "./userProfile";
import {
  createLocalAccount,
  createLocalBudget,
  createLocalCategory,
  createLocalTransaction,
  deleteLocalAccount,
  deleteLocalBudget,
  deleteLocalCategory,
  deleteLocalTransaction,
  ensureLocalDefaultAccount,
  ensureLocalDefaultCategories,
  getLocalSyncStatus,
  isNativeApp,
  listLocalAccounts,
  listLocalBudgets,
  listLocalCategories,
  listLocalTransactions,
  syncPendingMutations,
  updateLocalAccount,
  updateLocalBudget,
  updateLocalCategory,
  updateLocalTransaction,
  type LocalAccount,
  type LocalBudget,
  type LocalCategory,
  type LocalTransaction,
} from "./localStore";
import {
  fetchPendingSyncConflictsForUser,
  type SyncConflictRecord,
} from "./syncConflictService";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const TRANSFER_PREFIX_REGEX =
  /^\[transfer:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\]\s*(.*)$/is;

const SHORT_MONTHS_ID = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "Mei",
  "Jun",
  "Jul",
  "Agu",
  "Sep",
  "Okt",
  "Nov",
  "Des",
] as const;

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
  toAccountId?: string | null;
  toAccountName?: string | null;
  categoryId: string | null;
  category: string;
  categoryColor: string | null;
  name: string;
  date: string;
  amount: number;
  type: "income" | "expense" | "transfer";
  notes: string | null;
  syncVersion: number;
  icon: string;
};

export type DashboardFinanceSnapshot = {
  accounts: LocalAccount[];
  categories?: LocalCategory[];
  budgets?: LocalBudget[];
  transactions: DashboardTransaction[];
  conflicts?: SyncConflictRecord[];
  pendingOutboxCount?: number;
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

export type BudgetStatus = "safe" | "warning" | "exceeded";

export type BudgetSummary = LocalBudget & {
  categoryName: string;
  categoryColor: string;
  spentAmount: number;
  remainingAmount: number;
  percentUsed: number;
  progressPercent: number;
  status: BudgetStatus;
  windowStart: string;
  windowEnd: string;
  daysRemaining: number;
};

export type AnalyticsPeriod = "this_month" | "6_months" | "12_months";

export type AnalyticsPoint = {
  label: string;
  balance: number;
  income: number;
  expense: number;
};

export type AnalyticsSnapshot = {
  points: AnalyticsPoint[];
  periodIncome: number;
  periodExpense: number;
  windowLabel: string;
};

export type TransactionPeriodFilter =
  | "all"
  | "this_month"
  | "last_30_days"
  | "custom";

export type TransactionFilters = {
  query: string;
  kind: "all" | "income" | "expense" | "transfer";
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

export type SaveBudgetRequest = {
  name: string;
  categoryId: string | null;
  amount: number;
  periodType: LocalBudget["period_type"];
  startsAt: string;
  endsAt: string | null;
};

export type SaveTransactionRequest = {
  name: string;
  amount: number;
  kind: "income" | "expense" | "transfer";
  accountId: string;
  toAccountId?: string | null;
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
const BUDGET_SELECT =
  "id, user_id, category_id, name, amount, period_type, starts_at, ends_at, sync_version, deleted_at, created_at, updated_at";
const TRANSACTION_SELECT =
  "id, user_id, account_id, category_id, name, amount, kind, transaction_date, notes, sync_version, deleted_at, conflict_state, created_at, updated_at";

export function encodeTransferNotes(
  toAccountId: string,
  notes: string | null,
): string {
  const cleanNote = notes?.trim() ?? "";
  return cleanNote
    ? `[transfer:${toAccountId}] ${cleanNote}`
    : `[transfer:${toAccountId}]`;
}

export function decodeTransferNotes(
  kind: string,
  rawNotes: string | null,
): { toAccountId: string | null; cleanNotes: string | null } {
  if (kind !== "transfer" || !rawNotes) {
    const trimmed = rawNotes?.trim() ?? "";
    return {
      toAccountId: null,
      cleanNotes: trimmed.length > 0 ? trimmed : null,
    };
  }

  const match = rawNotes.match(TRANSFER_PREFIX_REGEX);
  if (!match) {
    const trimmed = rawNotes.trim();
    return {
      toAccountId: null,
      cleanNotes: trimmed.length > 0 ? trimmed : null,
    };
  }

  const cleanNote = match[2].trim();
  return {
    toAccountId: match[1].toLowerCase(),
    cleanNotes: cleanNote.length > 0 ? cleanNote : null,
  };
}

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
  const { toAccountId, cleanNotes } = decodeTransferNotes(row.kind, row.notes);

  if (row.kind === "transfer") {
    const toAccount = toAccountId ? accountMap?.get(toAccountId) : undefined;
    return {
      id: row.id,
      accountId: row.account_id,
      accountName: account?.name ?? "Dompet asal",
      toAccountId,
      toAccountName: toAccount?.name ?? "Dompet tujuan",
      categoryId: null,
      category: "Transfer antar-dompet",
      categoryColor: "#3158d4",
      name: row.name,
      date: row.transaction_date,
      amount: Number(row.amount),
      type: "transfer",
      notes: cleanNotes,
      syncVersion: Number(row.sync_version ?? 1),
      icon: "⇄",
    };
  }

  const category = row.category_id ? categoryMap?.get(row.category_id) : undefined;
  return {
    id: row.id,
    accountId: row.account_id,
    accountName: account?.name ?? "Dompet",
    toAccountId: null,
    toAccountName: null,
    categoryId: row.category_id,
    category: category?.name ?? "Tanpa kategori",
    categoryColor: category?.color ?? null,
    name: row.name,
    date: row.transaction_date,
    amount: Number(row.amount),
    type: row.kind === "income" ? "income" : "expense",
    notes: cleanNotes,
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
    const sourceEntry = stats.get(tx.accountId) ?? {
      income: 0,
      expense: 0,
      count: 0,
    };
    if (tx.type === "income") {
      sourceEntry.income += tx.amount;
      sourceEntry.count += 1;
      stats.set(tx.accountId, sourceEntry);
    } else if (tx.type === "expense") {
      sourceEntry.expense += tx.amount;
      sourceEntry.count += 1;
      stats.set(tx.accountId, sourceEntry);
    } else {
      // Transfer moves funds out of source and into destination; net consolidated balance is unchanged.
      sourceEntry.expense += tx.amount;
      sourceEntry.count += 1;
      stats.set(tx.accountId, sourceEntry);
      if (tx.toAccountId) {
        const destEntry = stats.get(tx.toAccountId) ?? {
          income: 0,
          expense: 0,
          count: 0,
        };
        destEntry.income += tx.amount;
        destEntry.count += 1;
        stats.set(tx.toAccountId, destEntry);
      }
    }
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

function parseDateKeyUtc(dateKey: string): Date {
  const [y, m, d] = dateKey.split("-").map(Number);
  return new Date(Date.UTC(y || 2026, (m || 1) - 1, d || 1));
}

function diffDaysInclusive(fromKey: string, toKey: string): number {
  if (fromKey > toKey) return 0;
  const ms =
    parseDateKeyUtc(toKey).getTime() - parseDateKeyUtc(fromKey).getTime();
  return Math.floor(ms / 86_400_000) + 1;
}

export function resolveBudgetCycleWindow(
  budget: Pick<LocalBudget, "period_type" | "starts_at" | "ends_at">,
  nowDate: Date = new Date(),
): { windowStart: string; windowEnd: string; daysRemaining: number } {
  const todayKey = formatDateKey(nowDate);
  let cycleStart = budget.starts_at;
  let cycleEnd = budget.ends_at || budget.starts_at;

  if (budget.period_type === "monthly") {
    const year = nowDate.getFullYear();
    const month = nowDate.getMonth();
    cycleStart = formatDateKey(new Date(year, month, 1));
    cycleEnd = formatDateKey(new Date(year, month + 1, 0));
  } else if (budget.period_type === "weekly") {
    const dayOfWeek = nowDate.getDay(); // 0 = Sunday
    const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
    const monday = new Date(
      nowDate.getFullYear(),
      nowDate.getMonth(),
      nowDate.getDate() + diffToMonday,
    );
    const sunday = new Date(
      monday.getFullYear(),
      monday.getMonth(),
      monday.getDate() + 6,
    );
    cycleStart = formatDateKey(monday);
    cycleEnd = formatDateKey(sunday);
  } else if (budget.period_type === "yearly") {
    const year = nowDate.getFullYear();
    cycleStart = `${year}-01-01`;
    cycleEnd = `${year}-12-31`;
  }

  let windowStart = cycleStart;
  let windowEnd = cycleEnd;
  if (budget.period_type !== "custom") {
    if (budget.starts_at > windowStart) {
      windowStart = budget.starts_at;
    }
    if (budget.ends_at && budget.ends_at < windowEnd) {
      windowEnd = budget.ends_at;
    }
  }

  const daysRemaining =
    todayKey > windowEnd ? 0 : diffDaysInclusive(todayKey, windowEnd);

  return { windowStart, windowEnd, daysRemaining };
}

export function computeBudgetSummaries(
  budgets: LocalBudget[],
  categories: LocalCategory[],
  transactions: DashboardTransaction[],
  nowDate: Date = new Date(),
): BudgetSummary[] {
  const categoryMap = new Map(categories.map((cat) => [cat.id, cat]));

  return budgets.map((budget) => {
    const category = budget.category_id
      ? categoryMap.get(budget.category_id)
      : undefined;
    const { windowStart, windowEnd, daysRemaining } = resolveBudgetCycleWindow(
      budget,
      nowDate,
    );

    const spentAmount = transactions
      .filter((tx) => {
        if (tx.type !== "expense") return false;
        if (tx.date < windowStart || tx.date > windowEnd) return false;
        if (budget.category_id) {
          return tx.categoryId === budget.category_id;
        }
        return true;
      })
      .reduce((sum, tx) => sum + tx.amount, 0);

    const limit = Math.max(1, Number(budget.amount || 0));
    const remainingAmount = limit - spentAmount;
    const percentUsed = (spentAmount / limit) * 100;
    const progressPercent = Math.min(100, Math.max(0, percentUsed));
    const status: BudgetStatus =
      percentUsed > 100 ? "exceeded" : percentUsed >= 80 ? "warning" : "safe";

    return {
      ...budget,
      categoryName: category?.name ?? (budget.category_id ? "Kategori terhapus" : "Semua pengeluaran"),
      categoryColor: category?.color ?? "#3158d4",
      spentAmount,
      remainingAmount,
      percentUsed,
      progressPercent,
      status,
      windowStart,
      windowEnd,
      daysRemaining,
    };
  });
}

export function buildAnalyticsSnapshot(
  accounts: LocalAccount[],
  transactions: DashboardTransaction[],
  period: AnalyticsPeriod,
  nowDate: Date = new Date(),
): AnalyticsSnapshot {
  const openingTotal = accounts.reduce(
    (sum, account) => sum + Number(account.opening_balance || 0),
    0,
  );
  // Only income and expense alter consolidated net balance; transfers cancel out.
  const cashflowItems = transactions.filter(
    (tx) => tx.type === "income" || tx.type === "expense",
  );

  if (period === "this_month") {
    const year = nowDate.getFullYear();
    const month = nowDate.getMonth();
    const monthPrefix = `${year}-${String(month + 1).padStart(2, "0")}`;
    const startOfMonth = `${monthPrefix}-01`;
    const todayDay = nowDate.getDate();

    let running = openingTotal;
    for (const tx of cashflowItems) {
      if (tx.date < startOfMonth) {
        running += tx.type === "income" ? tx.amount : -tx.amount;
      }
    }

    const dailyIncome = new Map<string, number>();
    const dailyExpense = new Map<string, number>();
    let periodIncome = 0;
    let periodExpense = 0;

    for (const tx of cashflowItems) {
      if (tx.date.startsWith(monthPrefix)) {
        if (tx.type === "income") {
          periodIncome += tx.amount;
          dailyIncome.set(tx.date, (dailyIncome.get(tx.date) ?? 0) + tx.amount);
        } else {
          periodExpense += tx.amount;
          dailyExpense.set(
            tx.date,
            (dailyExpense.get(tx.date) ?? 0) + tx.amount,
          );
        }
      }
    }

    const points: AnalyticsPoint[] = [];
    for (let day = 1; day <= todayDay; day += 1) {
      const dateKey = `${monthPrefix}-${String(day).padStart(2, "0")}`;
      const inc = dailyIncome.get(dateKey) ?? 0;
      const exp = dailyExpense.get(dateKey) ?? 0;
      running += inc - exp;
      points.push({
        label: `${day} ${SHORT_MONTHS_ID[month]}`,
        balance: Number((running / 1_000_000).toFixed(2)),
        income: inc,
        expense: exp,
      });
    }

    return {
      points,
      periodIncome,
      periodExpense,
      windowLabel: "Bulan ini",
    };
  }

  const monthCount = period === "6_months" ? 6 : 12;
  const buckets: Array<{
    key: string;
    label: string;
    income: number;
    expense: number;
  }> = [];

  for (let offset = monthCount - 1; offset >= 0; offset -= 1) {
    const dt = new Date(nowDate.getFullYear(), nowDate.getMonth() - offset, 1);
    const key = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}`;
    const label =
      monthCount === 12
        ? `${SHORT_MONTHS_ID[dt.getMonth()]} ${String(dt.getFullYear()).slice(2)}`
        : SHORT_MONTHS_ID[dt.getMonth()];
    buckets.push({ key, label, income: 0, expense: 0 });
  }

  const firstMonthKey = buckets[0].key;
  const bucketMap = new Map(buckets.map((bucket) => [bucket.key, bucket]));
  let running = openingTotal;
  let periodIncome = 0;
  let periodExpense = 0;

  for (const tx of cashflowItems) {
    const txMonth = tx.date.slice(0, 7);
    if (txMonth < firstMonthKey) {
      running += tx.type === "income" ? tx.amount : -tx.amount;
      continue;
    }
    const bucket = bucketMap.get(txMonth);
    if (!bucket) continue;
    if (tx.type === "income") {
      bucket.income += tx.amount;
      periodIncome += tx.amount;
    } else {
      bucket.expense += tx.amount;
      periodExpense += tx.amount;
    }
  }

  const points: AnalyticsPoint[] = buckets.map((bucket) => {
    running += bucket.income - bucket.expense;
    return {
      label: bucket.label,
      balance: Number((running / 1_000_000).toFixed(2)),
      income: bucket.income,
      expense: bucket.expense,
    };
  });

  return {
    points,
    periodIncome,
    periodExpense,
    windowLabel: period === "6_months" ? "6 bulan terakhir" : "12 bulan terakhir",
  };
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

    if (
      filters.accountId !== "all" &&
      tx.accountId !== filters.accountId &&
      tx.toAccountId !== filters.accountId
    ) {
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
        tx.toAccountName ?? "",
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

    const [accounts, categories, budgets, rawTransactions, syncStatus] =
      await Promise.all([
        listLocalAccounts(user.id),
        listLocalCategories(user.id),
        listLocalBudgets(user.id),
        listLocalTransactions(user.id),
        getLocalSyncStatus(user.id),
      ]);

    let conflicts: SyncConflictRecord[] = [];
    if (online) {
      try {
        conflicts = await fetchPendingSyncConflictsForUser(user.id);
      } catch {
        conflicts = [];
      }
    }

    const accountMap = new Map(accounts.map((item) => [item.id, item]));
    const categoryMap = new Map(categories.map((item) => [item.id, item]));

    return {
      accounts,
      categories,
      budgets,
      conflicts,
      pendingOutboxCount: syncStatus?.pending ?? 0,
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

  const [accounts, categories, budgetsResult, txResult, conflictsResult] =
    await Promise.all([
      ensureRemoteDefaultAccount(user.id),
      ensureRemoteDefaultCategories(user.id),
      supabase
        .from("budgets")
        .select(BUDGET_SELECT)
        .eq("user_id", user.id)
        .is("deleted_at", null)
        .order("created_at", { ascending: false }),
      supabase
        .from("transactions")
        .select(TRANSACTION_SELECT)
        .eq("user_id", user.id)
        .is("deleted_at", null)
        .order("transaction_date", { ascending: false })
        .order("created_at", { ascending: false }),
      fetchPendingSyncConflictsForUser(user.id).catch(() => [] as SyncConflictRecord[]),
    ]);

  if (budgetsResult.error) throw budgetsResult.error;
  if (txResult.error) throw txResult.error;

  const accountMap = new Map(accounts.map((item) => [item.id, item]));
  const categoryMap = new Map(categories.map((item) => [item.id, item]));

  return {
    accounts,
    categories,
    budgets: (budgetsResult.data ?? []) as LocalBudget[],
    conflicts: conflictsResult,
    pendingOutboxCount: 0,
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

export async function runManualFinanceSync(): Promise<DashboardFinanceSnapshot> {
  const user = await requireVerifiedSessionUser();
  if (isNativeApp()) {
    await syncPendingMutations(user.id);
  }
  return loadDashboardFinanceData();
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

  const [txCountResult, incomingTransferResult] = await Promise.all([
    supabase
      .from("transactions")
      .select("id", { count: "exact", head: true })
      .eq("user_id", user.id)
      .eq("account_id", accountId)
      .is("deleted_at", null),
    supabase
      .from("transactions")
      .select("id", { count: "exact", head: true })
      .eq("user_id", user.id)
      .is("deleted_at", null)
      .like("notes", `[transfer:${accountId}]%`),
  ]);

  if (txCountResult.error) throw txCountResult.error;
  if (incomingTransferResult.error) throw incomingTransferResult.error;
  if ((txCountResult.count ?? 0) + (incomingTransferResult.count ?? 0) > 0) {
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

// --- Budgets CRUD ---

export async function createFinanceBudget(
  request: SaveBudgetRequest,
): Promise<{ budget: LocalBudget; syncStateLabel: string }> {
  const user = await requireVerifiedSessionUser();
  const normalizedCategoryId =
    request.categoryId && UUID_REGEX.test(request.categoryId)
      ? request.categoryId
      : null;
  const normalizedEndsAt = request.endsAt?.trim() ? request.endsAt.trim() : null;

  if (isNativeApp()) {
    const budget = await createLocalBudget(user.id, {
      name: request.name.trim(),
      categoryId: normalizedCategoryId,
      amount: request.amount,
      periodType: request.periodType,
      startsAt: request.startsAt,
      endsAt: normalizedEndsAt,
    });
    const syncStateLabel = await tryNativeSync(user.id);
    return { budget, syncStateLabel };
  }

  const result = await supabase
    .from("budgets")
    .insert({
      user_id: user.id,
      category_id: normalizedCategoryId,
      name: request.name.trim(),
      amount: request.amount,
      period_type: request.periodType,
      starts_at: request.startsAt,
      ends_at: normalizedEndsAt,
    })
    .select(BUDGET_SELECT)
    .single();

  if (result.error) throw result.error;
  return {
    budget: result.data as LocalBudget,
    syncStateLabel: "Tersinkron",
  };
}

export async function updateFinanceBudget(
  budgetId: string,
  request: SaveBudgetRequest,
): Promise<{ budget: LocalBudget; syncStateLabel: string }> {
  const user = await requireVerifiedSessionUser();
  const normalizedCategoryId =
    request.categoryId && UUID_REGEX.test(request.categoryId)
      ? request.categoryId
      : null;
  const normalizedEndsAt = request.endsAt?.trim() ? request.endsAt.trim() : null;

  if (isNativeApp()) {
    const budget = await updateLocalBudget(user.id, budgetId, {
      name: request.name.trim(),
      categoryId: normalizedCategoryId,
      amount: request.amount,
      periodType: request.periodType,
      startsAt: request.startsAt,
      endsAt: normalizedEndsAt,
    });
    const syncStateLabel = await tryNativeSync(user.id);
    return { budget, syncStateLabel };
  }

  const currentResult = await supabase
    .from("budgets")
    .select("sync_version")
    .eq("id", budgetId)
    .eq("user_id", user.id)
    .is("deleted_at", null)
    .maybeSingle();

  if (currentResult.error) throw currentResult.error;
  if (!currentResult.data) {
    throw new Error("Anggaran tidak ditemukan.");
  }

  const result = await supabase
    .from("budgets")
    .update({
      category_id: normalizedCategoryId,
      name: request.name.trim(),
      amount: request.amount,
      period_type: request.periodType,
      starts_at: request.startsAt,
      ends_at: normalizedEndsAt,
      sync_version: Number(currentResult.data.sync_version ?? 1) + 1,
    })
    .eq("id", budgetId)
    .eq("user_id", user.id)
    .select(BUDGET_SELECT)
    .single();

  if (result.error) throw result.error;
  return {
    budget: result.data as LocalBudget,
    syncStateLabel: "Tersinkron",
  };
}

export async function deleteFinanceBudget(
  budgetId: string,
): Promise<{ syncStateLabel: string }> {
  const user = await requireVerifiedSessionUser();

  if (isNativeApp()) {
    await deleteLocalBudget(user.id, budgetId);
    const syncStateLabel = await tryNativeSync(user.id);
    return { syncStateLabel };
  }

  const currentResult = await supabase
    .from("budgets")
    .select("sync_version")
    .eq("id", budgetId)
    .eq("user_id", user.id)
    .is("deleted_at", null)
    .maybeSingle();

  if (currentResult.error) throw currentResult.error;
  if (!currentResult.data) {
    throw new Error("Anggaran tidak ditemukan.");
  }

  const deleteResult = await supabase
    .from("budgets")
    .update({
      deleted_at: new Date().toISOString(),
      sync_version: Number(currentResult.data.sync_version ?? 1) + 1,
    })
    .eq("id", budgetId)
    .eq("user_id", user.id);

  if (deleteResult.error) throw deleteResult.error;
  return { syncStateLabel: "Tersinkron" };
}

// --- Transactions CRUD ---

function prepareTransactionPayload(request: SaveTransactionRequest): {
  categoryId: string | null;
  notes: string | null;
} {
  if (request.kind === "transfer") {
    const dest = request.toAccountId?.trim() ?? "";
    if (!dest || !UUID_REGEX.test(dest)) {
      throw new Error("Pilih dompet tujuan yang valid untuk transfer.");
    }
    if (dest === request.accountId) {
      throw new Error("Dompet asal dan tujuan harus berbeda.");
    }
    return {
      categoryId: null,
      notes: encodeTransferNotes(dest, request.notes),
    };
  }

  return {
    categoryId:
      request.categoryId && UUID_REGEX.test(request.categoryId)
        ? request.categoryId
        : null,
    notes: request.notes?.trim() ? request.notes.trim() : null,
  };
}

export async function createFinanceTransaction(
  request: SaveTransactionRequest,
  context?: { accounts?: LocalAccount[]; categories?: LocalCategory[] },
): Promise<{ transaction: DashboardTransaction; syncStateLabel: string }> {
  const user = await requireVerifiedSessionUser();
  const { categoryId: normalizedCategoryId, notes: normalizedNotes } =
    prepareTransactionPayload(request);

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
  const { categoryId: normalizedCategoryId, notes: normalizedNotes } =
    prepareTransactionPayload(request);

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
