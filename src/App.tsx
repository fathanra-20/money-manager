import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  CircleHelp,
  LayoutDashboard,
  LoaderCircle,
  LogOut,
  Moon,
  Pencil,
  Plus,
  ReceiptText,
  Repeat,
  Search,
  Settings,
  Sun,
  Tags,
  Target,
  Trash2,
  WalletCards,
} from "lucide-react";
import "./App.css";
import { useAuth } from "./lib/authContext";
import { ThemeProvider, useTheme } from "./lib/themeContext";
import { navigate, useRoutePath } from "./lib/router";
import { getUserDisplayName, getUserInitials } from "./lib/userProfile";
import {
  AuthRequiredError,
  buildAnalyticsSnapshot,
  computeAccountSummaries,
  computeBudgetSummaries,
  createFinanceAccount,
  createFinanceBudget,
  createFinanceCategory,
  createFinanceTransaction,
  deleteFinanceAccount,
  deleteFinanceBudget,
  deleteFinanceCategory,
  deleteFinanceTransaction,
  loadDashboardFinanceData,
  runManualFinanceSync,
  updateFinanceAccount,
  updateFinanceBudget,
  updateFinanceCategory,
  updateFinanceTransaction,
  type AccountSummary,
  type AnalyticsPeriod,
  type BudgetSummary,
  type DashboardTransaction,
} from "./lib/financeService";
import { supabase } from "./lib/supabase";
import {
  subscribeFinanceRealtime,
  type RealtimeStatus,
} from "./lib/realtimeSync";
import {
  resolveSyncConflict,
  type SyncConflictRecord,
  type SyncConflictResolution,
} from "./lib/syncConflictService";
import type {
  LocalAccount,
  LocalBudget,
  LocalCategory,
} from "./lib/localStore";
import type {
  AccountFormValues,
  BudgetFormValues,
  CategoryFormValues,
  RecurringRuleFormValues,
  TransactionFormValues,
} from "./lib/financeSchemas";
import {
  createRecurringRule,
  deleteRecurringRule,
  isRuleDue,
  loadRecurringRules,
  postRecurringOccurrences,
  toggleRecurringRuleActive,
  updateRecurringRule,
  type RecurringRule,
} from "./lib/recurringService";
import { LoginPage } from "./components/auth/LoginPage";
import { RegisterPage } from "./components/auth/RegisterPage";
import { ForgotPasswordPage } from "./components/auth/ForgotPasswordPage";
import { ResetPasswordPage } from "./components/auth/ResetPasswordPage";
import { AuthCallbackPage } from "./components/auth/AuthCallbackPage";
import { UnverifiedEmailPage } from "./components/auth/UnverifiedEmailPage";
import { ConfirmDeleteDialog } from "./components/finance/ConfirmDeleteDialog";

const CashflowChart = lazy(() => import("./components/finance/CashflowChart"));
const TransactionsView = lazy(() =>
  import("./components/finance/TransactionsView").then((m) => ({
    default: m.TransactionsView,
  })),
);
const AccountsView = lazy(() =>
  import("./components/finance/AccountsView").then((m) => ({
    default: m.AccountsView,
  })),
);
const CategoriesView = lazy(() =>
  import("./components/finance/CategoriesView").then((m) => ({
    default: m.CategoriesView,
  })),
);
const BudgetsView = lazy(() =>
  import("./components/finance/BudgetsView").then((m) => ({
    default: m.BudgetsView,
  })),
);
const SettingsView = lazy(() =>
  import("./components/finance/SettingsView").then((m) => ({
    default: m.SettingsView,
  })),
);
const TransactionModal = lazy(() =>
  import("./components/finance/TransactionModal").then((m) => ({
    default: m.TransactionModal,
  })),
);
const AccountModal = lazy(() =>
  import("./components/finance/AccountModal").then((m) => ({
    default: m.AccountModal,
  })),
);
const CategoryModal = lazy(() =>
  import("./components/finance/CategoryModal").then((m) => ({
    default: m.CategoryModal,
  })),
);
const BudgetModal = lazy(() =>
  import("./components/finance/BudgetModal").then((m) => ({
    default: m.BudgetModal,
  })),
);
const RecurringView = lazy(() =>
  import("./components/finance/RecurringView").then((m) => ({
    default: m.RecurringView,
  })),
);
const RecurringModal = lazy(() =>
  import("./components/finance/RecurringModal").then((m) => ({
    default: m.RecurringModal,
  })),
);
const HelpModal = lazy(() =>
  import("./components/finance/HelpModal").then((m) => ({
    default: m.HelpModal,
  })),
);

type DashboardTab =
  | "overview"
  | "transactions"
  | "accounts"
  | "categories"
  | "budgets"
  | "recurring"
  | "settings";

type DeleteTarget =
  | { kind: "transaction"; item: DashboardTransaction }
  | { kind: "account"; item: AccountSummary }
  | { kind: "category"; item: LocalCategory }
  | { kind: "budget"; item: BudgetSummary }
  | { kind: "recurring"; item: RecurringRule }
  | null;

const navItems: ReadonlyArray<{
  key: DashboardTab;
  label: string;
  icon: typeof LayoutDashboard;
}> = [
  { key: "overview", label: "Ringkasan", icon: LayoutDashboard },
  { key: "transactions", label: "Transaksi", icon: ReceiptText },
  { key: "accounts", label: "Dompet", icon: WalletCards },
  { key: "categories", label: "Kategori", icon: Tags },
  { key: "budgets", label: "Anggaran", icon: Target },
  { key: "recurring", label: "Berulang", icon: Repeat },
];

const leftBottomNavItems: ReadonlyArray<{
  key: DashboardTab;
  label: string;
  icon: typeof LayoutDashboard;
}> = [
  { key: "overview", label: "Ringkasan", icon: LayoutDashboard },
  { key: "transactions", label: "Transaksi", icon: ReceiptText },
];

const rightBottomNavItems: ReadonlyArray<{
  key: DashboardTab;
  label: string;
  icon: typeof LayoutDashboard;
}> = [
  { key: "accounts", label: "Dompet", icon: WalletCards },
  { key: "budgets", label: "Anggaran", icon: Target },
];

function isAndroidUserAgent(): boolean {
  if (typeof navigator === "undefined") return false;
  return /Android/i.test(navigator.userAgent);
}

function syncPlatformDataset(): void {
  if (typeof document === "undefined") return;
  if (isAndroidUserAgent()) {
    document.documentElement.dataset.platform = "android";
  } else {
    delete document.documentElement.dataset.platform;
  }
}

function detectCompactNav(): boolean {
  if (typeof window === "undefined") return false;
  if (isAndroidUserAgent()) return true;
  if (typeof window.matchMedia === "function") {
    return window.matchMedia("(max-width: 768px)").matches;
  }
  return false;
}

function useIsCompactNav(): boolean {
  const [isCompact, setIsCompact] = useState<boolean>(() => {
    syncPlatformDataset();
    return detectCompactNav();
  });

  useEffect(() => {
    syncPlatformDataset();
    if (
      typeof window === "undefined" ||
      typeof window.matchMedia !== "function"
    ) {
      return;
    }
    const mql = window.matchMedia("(max-width: 768px)");
    const update = () => {
      syncPlatformDataset();
      setIsCompact(detectCompactNav());
    };
    update();
    if (typeof mql.addEventListener === "function") {
      mql.addEventListener("change", update);
      return () => mql.removeEventListener("change", update);
    }
    return undefined;
  }, []);

  return isCompact;
}

const SHORTCUT_TAB_ORDER: ReadonlyArray<DashboardTab> = [
  "overview",
  "transactions",
  "accounts",
  "categories",
  "budgets",
  "recurring",
  "settings",
];

const ANALYTICS_PERIOD_OPTIONS: ReadonlyArray<{
  key: AnalyticsPeriod;
  label: string;
}> = [
  { key: "this_month", label: "Bulan ini" },
  { key: "6_months", label: "6 bulan" },
  { key: "12_months", label: "12 bulan" },
];

const formatRupiah = (amount: number) =>
  new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(amount);

function getGreetingPrefix(): string {
  const hour = new Date().getHours();
  if (hour < 11) return "Selamat pagi";
  if (hour < 15) return "Selamat siang";
  if (hour < 19) return "Selamat sore";
  return "Selamat malam";
}

function DashboardView() {
  const { user, signOut } = useAuth();
  const { resolvedTheme, toggleTheme } = useTheme();
  const isDark = resolvedTheme === "dark";
  const [activeTab, setActiveTab] = useState<DashboardTab>("overview");
  const [focusSearchTrigger, setFocusSearchTrigger] = useState(0);

  const [accounts, setAccounts] = useState<LocalAccount[]>([]);
  const [categories, setCategories] = useState<LocalCategory[]>([]);
  const [budgets, setBudgets] = useState<LocalBudget[]>([]);
  const [transactions, setTransactions] = useState<DashboardTransaction[]>([]);
  const [conflicts, setConflicts] = useState<SyncConflictRecord[]>([]);
  const [pendingOutboxCount, setPendingOutboxCount] = useState(0);
  const [realtimeStatus, setRealtimeStatus] =
    useState<RealtimeStatus>("disabled");
  const [defaultAccountId, setDefaultAccountId] = useState<string | undefined>(
    undefined,
  );
  const realtimeTimerRef = useRef<number | null>(null);

  const [isLoadingData, setIsLoadingData] = useState(true);
  const [dataError, setDataError] = useState<string | null>(null);
  const [analyticsPeriod, setAnalyticsPeriod] =
    useState<AnalyticsPeriod>("this_month");
  const [syncLabel, setSyncLabel] = useState("Memuat");
  const isCompactNav = useIsCompactNav();
  const [isProfileMenuOpen, setIsProfileMenuOpen] = useState(false);

  useEffect(() => {
    if (!isCompactNav) {
      setIsProfileMenuOpen(false);
    }
  }, [isCompactNav]);

  // Modals state
  const [txModalOpen, setTxModalOpen] = useState(false);
  const [editingTx, setEditingTx] = useState<DashboardTransaction | null>(null);

  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [editingAccount, setEditingAccount] = useState<LocalAccount | null>(
    null,
  );

  const [categoryModalOpen, setCategoryModalOpen] = useState(false);
  const [editingCategory, setEditingCategory] = useState<LocalCategory | null>(
    null,
  );
  const [categoryDefaultKind, setCategoryDefaultKind] = useState<
    "expense" | "income"
  >("expense");

  const [budgetModalOpen, setBudgetModalOpen] = useState(false);
  const [editingBudget, setEditingBudget] = useState<LocalBudget | null>(null);

  const [recurringRules, setRecurringRules] = useState<RecurringRule[]>([]);
  const [recurringModalOpen, setRecurringModalOpen] = useState(false);
  const [editingRecurring, setEditingRecurring] =
    useState<RecurringRule | null>(null);
  const [isPostingRecurring, setIsPostingRecurring] = useState(false);
  const [recurringNotice, setRecurringNotice] = useState<{
    tone: "success" | "error";
    text: string;
  } | null>(null);
  const [helpModalOpen, setHelpModalOpen] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const displayName = getUserDisplayName(user);
  const initials = getUserInitials(user);
  const userEmail = user?.email?.trim() ?? "";
  const profileSubtext =
    displayName !== userEmail && userEmail ? userEmail : "Akun terverifikasi";

  const applyFinanceSnapshot = useCallback(
    (snapshot: Awaited<ReturnType<typeof loadDashboardFinanceData>>) => {
      setAccounts(snapshot.accounts);
      setCategories(snapshot.categories ?? []);
      setBudgets(snapshot.budgets ?? []);
      setTransactions(snapshot.transactions);
      setConflicts(snapshot.conflicts ?? []);
      setPendingOutboxCount(snapshot.pendingOutboxCount ?? 0);
      setDefaultAccountId(snapshot.defaultAccountId);
      setSyncLabel(snapshot.syncStateLabel);
    },
    [],
  );

  useEffect(() => {
    if (!user?.id) {
      setRecurringRules([]);
      return;
    }
    setRecurringRules(loadRecurringRules(user.id));
    let cancelled = false;

    const load = async () => {
      setIsLoadingData(true);
      setDataError(null);
      try {
        const snapshot = await loadDashboardFinanceData();
        if (cancelled) return;
        applyFinanceSnapshot(snapshot);
      } catch (error) {
        if (cancelled) return;
        if (error instanceof AuthRequiredError) {
          void signOut();
          return;
        }
        setSyncLabel("Gangguan");
        setDataError(
          error instanceof Error
            ? error.message
            : "Gagal memuat data keuangan Anda.",
        );
      } finally {
        if (!cancelled) setIsLoadingData(false);
      }
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, [user?.id, signOut, applyFinanceSnapshot]);

  // Live Supabase Realtime sync across devices and browser tabs.
  useEffect(() => {
    if (!user?.id) return;

    const unsubscribe = subscribeFinanceRealtime(supabase, user.id, {
      onStatus: setRealtimeStatus,
      onChange: () => {
        if (realtimeTimerRef.current !== null) {
          window.clearTimeout(realtimeTimerRef.current);
        }
        realtimeTimerRef.current = window.setTimeout(() => {
          realtimeTimerRef.current = null;
          void loadDashboardFinanceData()
            .then((snapshot) => {
              applyFinanceSnapshot(snapshot);
            })
            .catch(() => {
              // Silent background refresh ignores transient disconnects.
            });
        }, 350);
      },
    });

    return () => {
      if (realtimeTimerRef.current !== null) {
        window.clearTimeout(realtimeTimerRef.current);
        realtimeTimerRef.current = null;
      }
      unsubscribe();
    };
  }, [user?.id, applyFinanceSnapshot]);

  const { summaries: accountSummaries, totalBalance } = useMemo(
    () => computeAccountSummaries(accounts, transactions),
    [accounts, transactions],
  );

  const budgetSummaries = useMemo(
    () => computeBudgetSummaries(budgets, categories, transactions),
    [budgets, categories, transactions],
  );

  const analytics = useMemo(
    () => buildAnalyticsSnapshot(accounts, transactions, analyticsPeriod),
    [accounts, transactions, analyticsPeriod],
  );

  const allTimeExpense = useMemo(
    () =>
      transactions
        .filter((item) => item.type === "expense")
        .reduce((sum, item) => sum + item.amount, 0),
    [transactions],
  );

  const aggregateBudget = useMemo(() => {
    const totalLimit = budgetSummaries.reduce(
      (sum, item) => sum + item.amount,
      0,
    );
    const totalSpent = budgetSummaries.reduce(
      (sum, item) => sum + item.spentAmount,
      0,
    );
    const percentUsed = totalLimit > 0 ? (totalSpent / totalLimit) * 100 : 0;
    const status =
      percentUsed > 100 ? "exceeded" : percentUsed >= 80 ? "warning" : "safe";
    const exceededCount = budgetSummaries.filter(
      (item) => item.status === "exceeded",
    ).length;
    return {
      totalLimit,
      totalSpent,
      percentUsed,
      progressPercent: Math.min(100, Math.max(0, percentUsed)),
      status,
      exceededCount,
    };
  }, [budgetSummaries]);

  const expenseByCategory = useMemo(() => {
    const map = new Map<
      string,
      { name: string; color: string; amount: number; count: number }
    >();
    for (const tx of transactions) {
      if (tx.type !== "expense") continue;
      const key = tx.categoryId ?? "uncategorized";
      const existing = map.get(key) ?? {
        name: tx.category,
        color: tx.categoryColor ?? "#64748b",
        amount: 0,
        count: 0,
      };
      existing.amount += tx.amount;
      existing.count += 1;
      map.set(key, existing);
    }
    return Array.from(map.values()).sort((a, b) => b.amount - a.amount);
  }, [transactions]);

  const dueRecurringCount = useMemo(
    () => recurringRules.filter((rule) => isRuleDue(rule)).length,
    [recurringRules],
  );

  const anyModalOpen =
    txModalOpen ||
    accountModalOpen ||
    categoryModalOpen ||
    budgetModalOpen ||
    recurringModalOpen ||
    Boolean(deleteTarget);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.ctrlKey || event.metaKey || event.altKey) return;

      const target = event.target as HTMLElement | null;
      const tag = target?.tagName;
      const isEditable =
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        Boolean(target?.isContentEditable);

      if (event.key === "Escape") {
        if (helpModalOpen) {
          event.preventDefault();
          setHelpModalOpen(false);
          return;
        }
        if (isProfileMenuOpen) {
          event.preventDefault();
          setIsProfileMenuOpen(false);
        }
        return;
      }

      if (isEditable) return;

      if (event.key === "?") {
        if (anyModalOpen) return;
        event.preventDefault();
        setHelpModalOpen((prev) => !prev);
        return;
      }

      if (anyModalOpen || helpModalOpen) return;

      const lower = event.key.toLowerCase();
      if (lower === "n") {
        event.preventDefault();
        setEditingTx(null);
        setTxModalOpen(true);
        return;
      }

      if (lower === "t") {
        event.preventDefault();
        toggleTheme();
        return;
      }

      if (event.key === "/") {
        event.preventDefault();
        setActiveTab("transactions");
        setFocusSearchTrigger((count) => count + 1);
        return;
      }

      const digitIndex = Number(event.key) - 1;
      if (
        /^[1-7]$/.test(event.key) &&
        digitIndex >= 0 &&
        digitIndex < SHORTCUT_TAB_ORDER.length
      ) {
        event.preventDefault();
        setActiveTab(SHORTCUT_TAB_ORDER[digitIndex]);
        setIsProfileMenuOpen(false);
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [anyModalOpen, helpModalOpen, isProfileMenuOpen, toggleTheme]);

  function openNewTransactionModal() {
    setIsProfileMenuOpen(false);
    setEditingTx(null);
    setTxModalOpen(true);
  }

  function handleNavSelect(tab: DashboardTab) {
    setActiveTab(tab);
    setIsProfileMenuOpen(false);
  }

  async function handleSaveTransaction(values: TransactionFormValues) {
    const payload = {
      name: values.name,
      amount: values.amount,
      kind: values.kind,
      accountId: values.accountId,
      toAccountId: values.kind === "transfer" ? values.toAccountId || null : null,
      categoryId: values.kind === "transfer" ? null : values.categoryId || null,
      transactionDate: values.transactionDate,
      notes: values.notes?.trim() ? values.notes.trim() : null,
    };

    try {
      if (editingTx) {
        const result = await updateFinanceTransaction(editingTx.id, payload, {
          accounts,
          categories,
        });
        setTransactions((items) =>
          items
            .map((item) =>
              item.id === editingTx.id ? result.transaction : item,
            )
            .sort((a, b) => b.date.localeCompare(a.date)),
        );
        setSyncLabel(result.syncStateLabel);
      } else {
        const result = await createFinanceTransaction(payload, {
          accounts,
          categories,
        });
        setTransactions((items) =>
          [result.transaction, ...items].sort((a, b) =>
            b.date.localeCompare(a.date),
          ),
        );
        setDefaultAccountId(
          (current) => current ?? result.transaction.accountId,
        );
        setSyncLabel(result.syncStateLabel);
      }
    } catch (error) {
      if (error instanceof AuthRequiredError) {
        setTxModalOpen(false);
        void signOut();
        return;
      }
      throw error;
    }
  }

  async function handleSaveAccount(values: AccountFormValues) {
    try {
      if (editingAccount) {
        const result = await updateFinanceAccount(editingAccount.id, values);
        setAccounts((items) =>
          items.map((item) =>
            item.id === editingAccount.id ? result.account : item,
          ),
        );
        setTransactions((items) =>
          items.map((tx) => ({
            ...tx,
            accountName:
              tx.accountId === editingAccount.id
                ? result.account.name
                : tx.accountName,
            toAccountName:
              tx.toAccountId === editingAccount.id
                ? result.account.name
                : tx.toAccountName,
          })),
        );
        setSyncLabel(result.syncStateLabel);
      } else {
        const result = await createFinanceAccount(values);
        setAccounts((items) => [...items, result.account]);
        setDefaultAccountId((current) => current ?? result.account.id);
        setSyncLabel(result.syncStateLabel);
      }
    } catch (error) {
      if (error instanceof AuthRequiredError) {
        setAccountModalOpen(false);
        void signOut();
        return;
      }
      throw error;
    }
  }

  async function handleSaveCategory(values: CategoryFormValues) {
    try {
      if (editingCategory) {
        const result = await updateFinanceCategory(editingCategory.id, values);
        setCategories((items) =>
          items
            .map((item) =>
              item.id === editingCategory.id ? result.category : item,
            )
            .sort((a, b) => a.name.localeCompare(b.name)),
        );
        setTransactions((items) =>
          items.map((tx) =>
            tx.categoryId === editingCategory.id
              ? {
                  ...tx,
                  category: result.category.name,
                  categoryColor: result.category.color,
                }
              : tx,
          ),
        );
        setSyncLabel(result.syncStateLabel);
      } else {
        const result = await createFinanceCategory(values);
        setCategories((items) =>
          [...items, result.category].sort((a, b) =>
            a.name.localeCompare(b.name),
          ),
        );
        setSyncLabel(result.syncStateLabel);
      }
    } catch (error) {
      if (error instanceof AuthRequiredError) {
        setCategoryModalOpen(false);
        void signOut();
        return;
      }
      throw error;
    }
  }

  async function handleSaveBudget(values: BudgetFormValues) {
    const payload = {
      name: values.name,
      categoryId: values.categoryId || null,
      amount: values.amount,
      periodType: values.periodType,
      startsAt: values.startsAt,
      endsAt: values.endsAt?.trim() ? values.endsAt.trim() : null,
    };

    try {
      if (editingBudget) {
        const result = await updateFinanceBudget(editingBudget.id, payload);
        setBudgets((items) =>
          items.map((item) =>
            item.id === editingBudget.id ? result.budget : item,
          ),
        );
        setSyncLabel(result.syncStateLabel);
      } else {
        const result = await createFinanceBudget(payload);
        setBudgets((items) => [result.budget, ...items]);
        setSyncLabel(result.syncStateLabel);
      }
    } catch (error) {
      if (error instanceof AuthRequiredError) {
        setBudgetModalOpen(false);
        void signOut();
        return;
      }
      throw error;
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    setIsDeleting(true);
    setDeleteError(null);

    try {
      if (deleteTarget.kind === "transaction") {
        const result = await deleteFinanceTransaction(deleteTarget.item.id);
        setTransactions((items) =>
          items.filter((item) => item.id !== deleteTarget.item.id),
        );
        setSyncLabel(result.syncStateLabel);
      } else if (deleteTarget.kind === "account") {
        const result = await deleteFinanceAccount(deleteTarget.item.id);
        setAccounts((items) => {
          const next = items.filter((item) => item.id !== deleteTarget.item.id);
          if (defaultAccountId === deleteTarget.item.id) {
            setDefaultAccountId(next[0]?.id);
          }
          return next;
        });
        setSyncLabel(result.syncStateLabel);
      } else if (deleteTarget.kind === "budget") {
        const result = await deleteFinanceBudget(deleteTarget.item.id);
        setBudgets((items) =>
          items.filter((item) => item.id !== deleteTarget.item.id),
        );
        setSyncLabel(result.syncStateLabel);
      } else if (deleteTarget.kind === "recurring") {
        if (user?.id) {
          setRecurringRules(deleteRecurringRule(user.id, deleteTarget.item.id));
        }
      } else {
        const result = await deleteFinanceCategory(deleteTarget.item.id);
        setCategories((items) =>
          items.filter((item) => item.id !== deleteTarget.item.id),
        );
        setTransactions((items) =>
          items.map((tx) =>
            tx.categoryId === deleteTarget.item.id
              ? {
                  ...tx,
                  categoryId: null,
                  category: "Tanpa kategori",
                  categoryColor: null,
                }
              : tx,
          ),
        );
        setSyncLabel(result.syncStateLabel);
      }
      setDeleteTarget(null);
    } catch (error) {
      if (error instanceof AuthRequiredError) {
        setDeleteTarget(null);
        void signOut();
        return;
      }
      setDeleteError(
        error instanceof Error ? error.message : "Gagal menghapus data.",
      );
    } finally {
      setIsDeleting(false);
    }
  }

  async function handleManualSync() {
    try {
      const snapshot = await runManualFinanceSync();
      applyFinanceSnapshot(snapshot);
    } catch (error) {
      if (error instanceof AuthRequiredError) {
        void signOut();
        return;
      }
      throw error;
    }
  }

  async function handleResolveConflict(
    conflict: SyncConflictRecord,
    resolution: SyncConflictResolution,
  ) {
    try {
      await resolveSyncConflict(conflict, resolution);
      setConflicts((items) => items.filter((item) => item.id !== conflict.id));
      const snapshot = await loadDashboardFinanceData();
      applyFinanceSnapshot(snapshot);
    } catch (error) {
      if (error instanceof AuthRequiredError) {
        void signOut();
        return;
      }
      throw error;
    }
  }

  async function handleSaveRecurring(values: RecurringRuleFormValues) {
    if (!user?.id) return;
    setRecurringNotice(null);
    if (editingRecurring) {
      setRecurringRules(
        updateRecurringRule(user.id, editingRecurring.id, values),
      );
      setRecurringNotice({
        tone: "success",
        text: "Jadwal transaksi berulang berhasil diperbarui.",
      });
    } else {
      const created = createRecurringRule(user.id, values);
      setRecurringRules((prev) => [created, ...prev]);
      setRecurringNotice({
        tone: "success",
        text: "Jadwal transaksi berulang berhasil ditambahkan.",
      });
    }
  }

  function handleToggleRecurring(rule: RecurringRule) {
    if (!user?.id) return;
    setRecurringRules(toggleRecurringRuleActive(user.id, rule.id));
  }

  async function handlePostRecurring(targetRuleId?: string) {
    if (!user?.id) return;
    setIsPostingRecurring(true);
    setRecurringNotice(null);
    try {
      const result = await postRecurringOccurrences({
        userId: user.id,
        rules: recurringRules,
        targetRuleId,
        existingTransactions: transactions,
        accounts,
        categories,
      });
      setRecurringRules(result.updatedRules);
      if (result.createdTransactions.length > 0) {
        setTransactions((items) =>
          [...result.createdTransactions, ...items].sort((a, b) =>
            b.date.localeCompare(a.date),
          ),
        );
      }
      if (result.syncStateLabel) {
        setSyncLabel(result.syncStateLabel);
      }
      const parts = [`${result.createdCount} transaksi dicatat`];
      if (result.skippedDuplicateCount > 0) {
        parts.push(`${result.skippedDuplicateCount} duplikat dilewati`);
      }
      if (result.skippedInvalidCount > 0) {
        parts.push(`${result.skippedInvalidCount} dilewati karena dompet/data`);
      }
      setRecurringNotice({
        tone:
          result.skippedInvalidCount > 0 && result.createdCount === 0
            ? "error"
            : "success",
        text: `Jadwal diproses: ${parts.join(", ")}.`,
      });
    } catch (error) {
      if (error instanceof AuthRequiredError) {
        void signOut();
        return;
      }
      setRecurringNotice({
        tone: "error",
        text:
          error instanceof Error
            ? error.message
            : "Gagal mencatat jadwal berulang.",
      });
    } finally {
      setIsPostingRecurring(false);
    }
  }

  async function handleImportComplete() {
    if (user?.id) {
      setRecurringRules(loadRecurringRules(user.id));
    }
    try {
      const snapshot = await loadDashboardFinanceData();
      applyFinanceSnapshot(snapshot);
    } catch (error) {
      if (error instanceof AuthRequiredError) {
        void signOut();
      }
    }
  }

  const pageMeta: Record<DashboardTab, { overline: string; title: string }> = {
    overview: {
      overline: "Ringkasan keuangan",
      title: `${getGreetingPrefix()}, ${displayName}`,
    },
    transactions: {
      overline: "Aktivitas & pencarian",
      title: "Transaksi",
    },
    accounts: {
      overline: "Manajemen rekening",
      title: "Dompet",
    },
    categories: {
      overline: "Pengelompokan arus kas",
      title: "Kategori",
    },
    budgets: {
      overline: "Kontrol batas pengeluaran",
      title: "Anggaran",
    },
    recurring: {
      overline: "Jadwal otomatis & rutin",
      title: "Transaksi Berulang",
    },
    settings: {
      overline: "Preferensi, sinkronisasi & ekspor",
      title: "Pengaturan",
    },
  };

  const deleteDialogContent = (() => {
    if (!deleteTarget) return null;
    if (deleteTarget.kind === "transaction") {
      return {
        title: "Hapus transaksi?",
        description: `Transaksi "${deleteTarget.item.name}" sebesar ${formatRupiah(deleteTarget.item.amount)} akan dihapus dari daftar aktif Anda.`,
        warning: undefined,
      };
    }
    if (deleteTarget.kind === "account") {
      return {
        title: "Hapus dompet?",
        description: `Dompet "${deleteTarget.item.name}" akan dihapus dari daftar dompet aktif Anda.`,
        warning:
          deleteTarget.item.transactionCount > 0
            ? `Dompet ini masih memiliki ${deleteTarget.item.transactionCount} transaksi aktif. Pindahkan atau hapus transaksi terkait terlebih dahulu.`
            : undefined,
      };
    }
    if (deleteTarget.kind === "budget") {
      return {
        title: "Hapus anggaran?",
        description: `Anggaran "${deleteTarget.item.name}" sebesar ${formatRupiah(deleteTarget.item.amount)} akan dihapus dari daftar aktif Anda.`,
        warning: undefined,
      };
    }
    if (deleteTarget.kind === "recurring") {
      return {
        title: "Hapus jadwal berulang?",
        description: `Jadwal "${deleteTarget.item.name}" sebesar ${formatRupiah(deleteTarget.item.amount)} akan dihapus. Transaksi yang sudah tercatat tetap aman.`,
        warning: undefined,
      };
    }
    return {
      title: "Hapus kategori?",
      description: `Kategori "${deleteTarget.item.name}" akan dihapus. Transaksi lama yang memakai kategori ini akan berubah menjadi "Tanpa kategori".`,
      warning: undefined,
    };
  })();

  const moreBadgeCount = dueRecurringCount + conflicts.length;
  const isSecondaryTabActive =
    activeTab === "categories" ||
    activeTab === "recurring" ||
    activeTab === "settings";

  return (
    <div
      className={isCompactNav ? "app-shell app-shell--compact-nav" : "app-shell"}
    >
      {!isCompactNav && (
        <aside className="sidebar">
          <div className="brand">
            <div className="brand-mark" aria-hidden="true">
              <span />
              <span />
            </div>
            <span>Arca</span>
          </div>

          <nav className="primary-nav" aria-label="Navigasi utama">
            {navItems.map(({ key, label, icon: Icon }) => (
              <button
                className={
                  activeTab === key ? "nav-item nav-item--active" : "nav-item"
                }
                key={key}
                type="button"
                aria-current={activeTab === key ? "page" : undefined}
                onClick={() => handleNavSelect(key)}
              >
                <Icon size={19} strokeWidth={1.8} />
                <span>{label}</span>
                {key === "recurring" && dueRecurringCount > 0 && (
                  <span
                    className="nav-badge"
                    aria-label={`${dueRecurringCount} jadwal jatuh tempo`}
                  >
                    {dueRecurringCount}
                  </span>
                )}
              </button>
            ))}
          </nav>

          <div className="sidebar-footer">
            <button
              className={
                activeTab === "settings" ? "nav-item nav-item--active" : "nav-item"
              }
              type="button"
              aria-current={activeTab === "settings" ? "page" : undefined}
              onClick={() => handleNavSelect("settings")}
            >
              <Settings size={19} strokeWidth={1.8} />
              <span>Pengaturan</span>
              {conflicts.length > 0 && (
                <span
                  className="nav-badge"
                  aria-label={`${conflicts.length} konflik sinkronisasi`}
                >
                  {conflicts.length}
                </span>
              )}
            </button>
            <div className="profile">
              <span className="avatar" aria-hidden="true">
                {initials}
              </span>
              <span className="profile-copy">
                <strong title={displayName}>{displayName}</strong>
                <small title={profileSubtext}>{profileSubtext}</small>
              </span>
            </div>
            <button
              type="button"
              className="logout-button"
              onClick={() => void signOut()}
            >
              <LogOut size={16} strokeWidth={1.8} aria-hidden="true" />
              <span>Keluar</span>
            </button>
          </div>
        </aside>
      )}

      <main className="main-content">
        <header className="topbar">
          {isCompactNav && (
            <div className="topbar-brand-compact" aria-hidden="true">
              <div className="brand-mark">
                <span />
                <span />
              </div>
            </div>
          )}
          <div className="topbar-title-wrap">
            <p className="overline">{pageMeta[activeTab].overline}</p>
            <h1>{pageMeta[activeTab].title}</h1>
          </div>
          <div className="topbar-actions">
            {isCompactNav ? (
              <>
                <button
                  className="icon-button icon-button--borderless"
                  aria-label="Cari"
                  type="button"
                  onClick={() => {
                    setIsProfileMenuOpen(false);
                    setActiveTab("transactions");
                    setFocusSearchTrigger((count) => count + 1);
                  }}
                >
                  <Search size={20} strokeWidth={2} />
                </button>
                <button
                  type="button"
                  className={
                    isProfileMenuOpen || isSecondaryTabActive
                      ? "topbar-profile-button topbar-profile-button--active"
                      : "topbar-profile-button"
                  }
                  aria-label="Profil dan menu lainnya"
                  aria-expanded={isProfileMenuOpen}
                  aria-haspopup="dialog"
                  onClick={() => setIsProfileMenuOpen((open) => !open)}
                >
                  <span className="avatar avatar--topbar" aria-hidden="true">
                    {initials}
                  </span>
                  {moreBadgeCount > 0 && (
                    <span
                      className="topbar-profile-badge"
                      aria-label={`${moreBadgeCount} pemberitahuan`}
                    >
                      {moreBadgeCount}
                    </span>
                  )}
                </button>
              </>
            ) : (
              <>
                <button
                  className="icon-button theme-toggle-btn"
                  aria-label={
                    isDark ? "Aktifkan mode terang" : "Aktifkan mode gelap"
                  }
                  aria-pressed={isDark}
                  title={isDark ? "Mode terang (T)" : "Mode gelap (T)"}
                  type="button"
                  onClick={toggleTheme}
                >
                  {isDark ? <Sun size={18} /> : <Moon size={18} />}
                </button>
                <button
                  className="icon-button"
                  aria-label="Cari"
                  type="button"
                  onClick={() => {
                    setActiveTab("transactions");
                    setFocusSearchTrigger((count) => count + 1);
                  }}
                >
                  <Search size={19} />
                </button>
                <button
                  className="icon-button"
                  aria-label="Bantuan"
                  type="button"
                  onClick={() => setHelpModalOpen(true)}
                >
                  <CircleHelp size={19} />
                </button>
                <button
                  className="add-button"
                  type="button"
                  aria-label="Tambah transaksi"
                  onClick={openNewTransactionModal}
                >
                  <Plus size={18} />
                  <span>Tambah transaksi</span>
                </button>
              </>
            )}
          </div>
        </header>

        <section className="dashboard">
          {dataError && (
            <div
              className="auth-alert auth-alert--error dashboard-alert"
              role="alert"
            >
              <span>{dataError}</span>
            </div>
          )}

          {activeTab === "overview" &&
            (conflicts.length > 0 || dueRecurringCount > 0) && (
              <div className="overview-notice-strip">
                {conflicts.length > 0 && (
                  <div
                    className="overview-notice-item overview-notice-item--conflict"
                    role="alert"
                  >
                    <span className="overview-notice-copy">
                      <AlertTriangle size={15} aria-hidden="true" />
                      <span>
                        Terdapat {conflicts.length} konflik sinkronisasi
                      </span>
                    </span>
                    <button
                      type="button"
                      className="overview-notice-action"
                      onClick={() => setActiveTab("settings")}
                    >
                      Tinjau konflik
                    </button>
                  </div>
                )}

                {conflicts.length > 0 && dueRecurringCount > 0 && (
                  <span className="overview-notice-divider" aria-hidden="true" />
                )}

                {dueRecurringCount > 0 && (
                  <div
                    className="overview-notice-item overview-notice-item--recurring"
                    role="status"
                  >
                    <span className="overview-notice-copy">
                      <Repeat size={15} aria-hidden="true" />
                      <span>
                        {dueRecurringCount} jadwal transaksi berulang telah
                        jatuh tempo
                      </span>
                    </span>
                    <div className="overview-notice-actions">
                      <button
                        type="button"
                        className="overview-notice-link"
                        onClick={() => setActiveTab("recurring")}
                      >
                        Kelola jadwal
                      </button>
                      <button
                        type="button"
                        className="overview-notice-cta"
                        disabled={isPostingRecurring}
                        onClick={() => void handlePostRecurring()}
                      >
                        {isPostingRecurring
                          ? "Mencatat..."
                          : "Catat jatuh tempo"}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

          {activeTab === "overview" && (
            <>
              <div className="summary-grid">
                <article className="balance-card">
                  <div className="balance-heading">
                    <span>Saldo tersedia</span>
                    <span className="sync-state">
                      <i /> {syncLabel}
                    </span>
                  </div>
                  <strong className="balance-value">
                    {formatRupiah(totalBalance)}
                  </strong>
                  <div className="balance-footer">
                    <span>Dari {accounts.length} rekening</span>
                    <button
                      type="button"
                      onClick={() => setActiveTab("accounts")}
                    >
                      Lihat rekening <ArrowUpRight size={14} />
                    </button>
                  </div>
                </article>

                <article className="metric-card">
                  <span className="metric-icon metric-icon--income">
                    <ArrowDownLeft size={18} />
                  </span>
                  <div>
                    <p>Pemasukan</p>
                    <strong>{formatRupiah(analytics.periodIncome)}</strong>
                    <small className="metric-sub">
                      {analytics.windowLabel}
                    </small>
                  </div>
                </article>

                <article className="metric-card">
                  <span className="metric-icon metric-icon--expense">
                    <ArrowUpRight size={18} />
                  </span>
                  <div>
                    <p>Pengeluaran</p>
                    <strong>{formatRupiah(analytics.periodExpense)}</strong>
                    <small className="metric-sub">
                      {analytics.windowLabel}
                    </small>
                  </div>
                </article>
              </div>

              <div className="content-grid">
                <article className="panel cashflow-panel">
                  <div className="panel-heading panel-heading--wrap">
                    <div>
                      <p className="overline">Arus kas</p>
                      <h2>Pergerakan saldo</h2>
                    </div>
                    <div
                      className="period-segmented"
                      role="tablist"
                      aria-label="Periode grafik arus kas"
                    >
                      {ANALYTICS_PERIOD_OPTIONS.map((option) => (
                        <button
                          key={option.key}
                          type="button"
                          role="tab"
                          aria-selected={analyticsPeriod === option.key}
                          className={
                            analyticsPeriod === option.key
                              ? "period-seg-btn period-seg-btn--active"
                              : "period-seg-btn"
                          }
                          onClick={() => setAnalyticsPeriod(option.key)}
                        >
                          {option.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div
                    className="chart-wrap"
                    role="img"
                    aria-label={`Grafik pergerakan saldo ${analytics.windowLabel}`}
                  >
                    <Suspense
                      fallback={
                        <div className="empty-state" aria-busy="true">
                          Memuat grafik arus kas...
                        </div>
                      }
                    >
                      <CashflowChart points={analytics.points} />
                    </Suspense>
                  </div>
                </article>

                <article className="panel budget-panel">
                  <div className="panel-heading">
                    <div>
                      <p className="overline">Anggaran</p>
                      <h2>
                        {budgetSummaries.length > 0
                          ? "Progres periode ini"
                          : "Ringkasan belanja"}
                      </h2>
                    </div>
                    <button
                      type="button"
                      className="text-button"
                      onClick={() => {
                        setActiveTab("budgets");
                        if (budgetSummaries.length === 0) {
                          setEditingBudget(null);
                          setBudgetModalOpen(true);
                        }
                      }}
                    >
                      {budgetSummaries.length > 0 ? "Kelola" : "Buat anggaran"}{" "}
                      <ArrowUpRight size={14} />
                    </button>
                  </div>

                  {budgetSummaries.length > 0 ? (
                    <>
                      <div className="budget-amount">
                        <strong>
                          {formatRupiah(aggregateBudget.totalSpent)}
                        </strong>
                        <span>
                          dari {formatRupiah(aggregateBudget.totalLimit)}
                        </span>
                      </div>
                      <div
                        className="progress-track"
                        role="progressbar"
                        aria-label="Progres total anggaran aktif"
                        aria-valuenow={Math.round(aggregateBudget.percentUsed)}
                        aria-valuemin={0}
                        aria-valuemax={100}
                      >
                        <span
                          className={`progress-fill--${aggregateBudget.status}`}
                          style={{
                            width: `${aggregateBudget.progressPercent}%`,
                          }}
                        />
                      </div>
                      <div className="budget-foot">
                        <span
                          className={`budget-status-text budget-status-text--${aggregateBudget.status}`}
                        >
                          {aggregateBudget.exceededCount > 0
                            ? `${aggregateBudget.exceededCount} anggaran melebihi batas`
                            : `${Math.round(aggregateBudget.percentUsed)}% terpakai`}
                        </span>
                        <strong>{budgetSummaries.length} anggaran</strong>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="budget-amount">
                        <strong>{formatRupiah(allTimeExpense)}</strong>
                        <span>Total pengeluaran tercatat</span>
                      </div>
                      <div className="budget-foot">
                        <span>
                          <i className="legend-dot" /> Akun aktif:{" "}
                          {accounts.length}
                        </span>
                        <strong>{transactions.length} transaksi</strong>
                      </div>
                    </>
                  )}
                </article>
              </div>

              <article className="panel transactions-panel">
                <div className="panel-heading">
                  <div>
                    <p className="overline">Aktivitas terbaru</p>
                    <h2>Transaksi</h2>
                  </div>
                  <button
                    className="text-button"
                    type="button"
                    onClick={() => setActiveTab("transactions")}
                  >
                    Lihat semua <ArrowUpRight size={14} />
                  </button>
                </div>
                <div className="transaction-list">
                  {isLoadingData ? (
                    <div className="empty-state" aria-busy="true">
                      <LoaderCircle
                        size={18}
                        className="spin"
                        aria-hidden="true"
                      />
                      <span>Memuat transaksi Anda...</span>
                    </div>
                  ) : transactions.length === 0 ? (
                    <div className="empty-state">
                      <p>
                        Belum ada transaksi tercatat. Tambahkan transaksi
                        pertama Anda untuk mulai memantau arus kas.
                      </p>
                    </div>
                  ) : (
                    transactions.slice(0, 5).map((item) => (
                      <div
                        className="transaction-row transaction-row--actions"
                        key={item.id}
                      >
                        <span
                          className={`transaction-icon transaction-icon--${item.type}`}
                          style={
                            item.categoryColor && item.type !== "transfer"
                              ? {
                                  backgroundColor: `${item.categoryColor}20`,
                                  color: item.categoryColor,
                                }
                              : undefined
                          }
                        >
                          {item.icon}
                        </span>
                        <div className="transaction-name">
                          <strong>{item.name}</strong>
                          <span>
                            {item.type === "transfer"
                              ? `${item.accountName} → ${item.toAccountName ?? "Dompet tujuan"}`
                              : `${item.category} · ${item.accountName}`}
                          </span>
                        </div>
                        <span className="transaction-date">{item.date}</span>
                        <strong
                          className={
                            item.type === "income"
                              ? "amount amount--income"
                              : item.type === "transfer"
                                ? "amount amount--transfer"
                                : "amount"
                          }
                        >
                          {item.type === "income"
                            ? "+"
                            : item.type === "transfer"
                              ? "⇄ "
                              : "-"}
                          {formatRupiah(item.amount)}
                        </strong>
                        <div className="row-actions">
                          <button
                            type="button"
                            className="row-action-btn"
                            aria-label={`Ubah transaksi ${item.name}`}
                            onClick={() => {
                              setEditingTx(item);
                              setTxModalOpen(true);
                            }}
                          >
                            <Pencil size={15} />
                          </button>
                          <button
                            type="button"
                            className="row-action-btn row-action-btn--danger"
                            aria-label={`Hapus transaksi ${item.name}`}
                            onClick={() => {
                              setDeleteError(null);
                              setDeleteTarget({ kind: "transaction", item });
                            }}
                          >
                            <Trash2 size={15} />
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </article>
            </>
          )}

          <Suspense
            fallback={
              <div className="panel empty-state" aria-busy="true">
                <LoaderCircle size={18} className="spin" aria-hidden="true" />
                <span>Memuat halaman...</span>
              </div>
            }
          >
            {activeTab === "transactions" && (
              <TransactionsView
                transactions={transactions}
                accounts={accounts}
                categories={categories}
                isLoading={isLoadingData}
                focusSearchTrigger={focusSearchTrigger}
                formatRupiah={formatRupiah}
                onAdd={openNewTransactionModal}
                onEdit={(tx) => {
                  setEditingTx(tx);
                  setTxModalOpen(true);
                }}
                onDelete={(tx) => {
                  setDeleteError(null);
                  setDeleteTarget({ kind: "transaction", item: tx });
                }}
              />
            )}

            {activeTab === "accounts" && (
              <AccountsView
                summaries={accountSummaries}
                totalBalance={totalBalance}
                isLoading={isLoadingData}
                formatRupiah={formatRupiah}
                onAdd={() => {
                  setEditingAccount(null);
                  setAccountModalOpen(true);
                }}
                onEdit={(account) => {
                  setEditingAccount(account);
                  setAccountModalOpen(true);
                }}
                onDelete={(account) => {
                  setDeleteError(null);
                  setDeleteTarget({ kind: "account", item: account });
                }}
              />
            )}

            {activeTab === "categories" && (
              <CategoriesView
                categories={categories}
                transactions={transactions}
                isLoading={isLoadingData}
                formatRupiah={formatRupiah}
                onAdd={(defaultKind) => {
                  setEditingCategory(null);
                  setCategoryDefaultKind(defaultKind);
                  setCategoryModalOpen(true);
                }}
                onEdit={(category) => {
                  setEditingCategory(category);
                  setCategoryModalOpen(true);
                }}
                onDelete={(category) => {
                  setDeleteError(null);
                  setDeleteTarget({ kind: "category", item: category });
                }}
              />
            )}

            {activeTab === "budgets" && (
              <BudgetsView
                summaries={budgetSummaries}
                expenseBreakdown={expenseByCategory}
                totalExpense={allTimeExpense}
                isLoading={isLoadingData}
                formatRupiah={formatRupiah}
                onAdd={() => {
                  setEditingBudget(null);
                  setBudgetModalOpen(true);
                }}
                onEdit={(budget) => {
                  setEditingBudget(budget);
                  setBudgetModalOpen(true);
                }}
                onDelete={(budget) => {
                  setDeleteError(null);
                  setDeleteTarget({ kind: "budget", item: budget });
                }}
                onManageCategories={() => setActiveTab("categories")}
              />
            )}

            {activeTab === "recurring" && (
              <RecurringView
                rules={recurringRules}
                accounts={accounts}
                categories={categories}
                isPosting={isPostingRecurring}
                notice={recurringNotice}
                formatRupiah={formatRupiah}
                onAdd={() => {
                  setEditingRecurring(null);
                  setRecurringModalOpen(true);
                }}
                onEdit={(rule) => {
                  setEditingRecurring(rule);
                  setRecurringModalOpen(true);
                }}
                onDelete={(rule) => {
                  setDeleteError(null);
                  setDeleteTarget({ kind: "recurring", item: rule });
                }}
                onToggleActive={handleToggleRecurring}
                onPostRuleNow={(rule) => handlePostRecurring(rule.id)}
                onPostAllDue={() => handlePostRecurring()}
              />
            )}

            {activeTab === "settings" && (
              <SettingsView
                accounts={accounts}
                categories={categories}
                budgets={budgets}
                transactions={transactions}
                recurringRules={recurringRules}
                conflicts={conflicts}
                pendingOutboxCount={pendingOutboxCount}
                syncLabel={syncLabel}
                realtimeStatus={realtimeStatus}
                formatRupiah={formatRupiah}
                onManualSync={handleManualSync}
                onResolveConflict={handleResolveConflict}
                onImportComplete={handleImportComplete}
              />
            )}
          </Suspense>
        </section>
      </main>

      {isCompactNav && (
        <>
          {isProfileMenuOpen && (
            <>
              <button
                className="profile-menu-backdrop"
                type="button"
                aria-label="Tutup menu profil"
                onClick={() => setIsProfileMenuOpen(false)}
              />
              <div
                className="profile-menu-sheet"
                role="dialog"
                aria-label="Menu profil dan lainnya"
              >
                <div className="profile-menu-header">
                  <span className="avatar" aria-hidden="true">
                    {initials}
                  </span>
                  <span className="profile-copy">
                    <strong title={displayName}>{displayName}</strong>
                    <small title={profileSubtext}>{profileSubtext}</small>
                  </span>
                </div>

                <button
                  type="button"
                  className="profile-theme-toggle"
                  aria-label={
                    isDark ? "Aktifkan mode terang" : "Aktifkan mode gelap"
                  }
                  aria-pressed={isDark}
                  onClick={toggleTheme}
                >
                  <span className="bottom-sheet-icon" aria-hidden="true">
                    {isDark ? (
                      <Sun size={18} strokeWidth={1.9} />
                    ) : (
                      <Moon size={18} strokeWidth={1.9} />
                    )}
                  </span>
                  <span className="bottom-sheet-copy">
                    <strong>Mode gelap</strong>
                    <small>
                      {isDark ? "Tema Obsidian aktif" : "Tema Alabaster aktif"}
                    </small>
                  </span>
                  <span
                    className={
                      isDark
                        ? "theme-switch-track theme-switch-track--on"
                        : "theme-switch-track"
                    }
                    aria-hidden="true"
                  >
                    <span className="theme-switch-thumb" />
                  </span>
                </button>

                <div className="bottom-sheet-list bottom-sheet-list--single">
                  <button
                    type="button"
                    className={
                      activeTab === "categories"
                        ? "bottom-sheet-item bottom-sheet-item--active"
                        : "bottom-sheet-item"
                    }
                    aria-current={
                      activeTab === "categories" ? "page" : undefined
                    }
                    onClick={() => handleNavSelect("categories")}
                  >
                    <span className="bottom-sheet-icon" aria-hidden="true">
                      <Tags size={18} strokeWidth={1.9} />
                    </span>
                    <span className="bottom-sheet-copy">
                      <strong>Kategori</strong>
                      <small>Pengelompokan arus kas</small>
                    </span>
                  </button>

                  <button
                    type="button"
                    className={
                      activeTab === "recurring"
                        ? "bottom-sheet-item bottom-sheet-item--active"
                        : "bottom-sheet-item"
                    }
                    aria-current={
                      activeTab === "recurring" ? "page" : undefined
                    }
                    onClick={() => handleNavSelect("recurring")}
                  >
                    <span className="bottom-sheet-icon" aria-hidden="true">
                      <Repeat size={18} strokeWidth={1.9} />
                    </span>
                    <span className="bottom-sheet-copy">
                      <strong>Berulang</strong>
                      <small>Jadwal otomatis &amp; rutin</small>
                    </span>
                    {dueRecurringCount > 0 && (
                      <span
                        className="nav-badge nav-badge--inline"
                        aria-label={`${dueRecurringCount} jadwal jatuh tempo`}
                      >
                        {dueRecurringCount}
                      </span>
                    )}
                  </button>

                  <button
                    type="button"
                    className={
                      activeTab === "settings"
                        ? "bottom-sheet-item bottom-sheet-item--active"
                        : "bottom-sheet-item"
                    }
                    aria-current={activeTab === "settings" ? "page" : undefined}
                    onClick={() => handleNavSelect("settings")}
                  >
                    <span className="bottom-sheet-icon" aria-hidden="true">
                      <Settings size={18} strokeWidth={1.9} />
                    </span>
                    <span className="bottom-sheet-copy">
                      <strong>Pengaturan</strong>
                      <small>Sinkronisasi &amp; cadangan</small>
                    </span>
                    {conflicts.length > 0 && (
                      <span
                        className="nav-badge nav-badge--inline"
                        aria-label={`${conflicts.length} konflik sinkronisasi`}
                      >
                        {conflicts.length}
                      </span>
                    )}
                  </button>

                  <button
                    type="button"
                    className="bottom-sheet-item"
                    onClick={() => {
                      setIsProfileMenuOpen(false);
                      setHelpModalOpen(true);
                    }}
                  >
                    <span className="bottom-sheet-icon" aria-hidden="true">
                      <CircleHelp size={18} strokeWidth={1.9} />
                    </span>
                    <span className="bottom-sheet-copy">
                      <strong>Bantuan</strong>
                      <small>Panduan &amp; pintasan</small>
                    </span>
                  </button>
                </div>

                <button
                  type="button"
                  className="profile-menu-logout"
                  onClick={() => {
                    setIsProfileMenuOpen(false);
                    void signOut();
                  }}
                >
                  <LogOut size={16} strokeWidth={1.9} aria-hidden="true" />
                  <span>Keluar</span>
                </button>
              </div>
            </>
          )}

          <nav className="bottom-navbar" aria-label="Navigasi utama">
            {leftBottomNavItems.map(({ key, label, icon: Icon }) => {
              const isActive = activeTab === key && !isProfileMenuOpen;
              return (
                <button
                  key={key}
                  type="button"
                  className={
                    isActive
                      ? "bottom-nav-item bottom-nav-item--active"
                      : "bottom-nav-item"
                  }
                  aria-current={activeTab === key ? "page" : undefined}
                  onClick={() => handleNavSelect(key)}
                >
                  <span className="bottom-nav-icon-pill" aria-hidden="true">
                    <Icon size={19} strokeWidth={isActive ? 2.2 : 1.85} />
                  </span>
                  <span className="bottom-nav-label">{label}</span>
                </button>
              );
            })}

            <div className="bottom-nav-fab-slot">
              <button
                type="button"
                className="bottom-nav-fab"
                aria-label="Tambah transaksi"
                onClick={openNewTransactionModal}
              >
                <Plus size={22} strokeWidth={2.5} aria-hidden="true" />
              </button>
            </div>

            {rightBottomNavItems.map(({ key, label, icon: Icon }) => {
              const isActive = activeTab === key && !isProfileMenuOpen;
              return (
                <button
                  key={key}
                  type="button"
                  className={
                    isActive
                      ? "bottom-nav-item bottom-nav-item--active"
                      : "bottom-nav-item"
                  }
                  aria-current={activeTab === key ? "page" : undefined}
                  onClick={() => handleNavSelect(key)}
                >
                  <span className="bottom-nav-icon-pill" aria-hidden="true">
                    <Icon size={19} strokeWidth={isActive ? 2.2 : 1.85} />
                  </span>
                  <span className="bottom-nav-label">{label}</span>
                </button>
              );
            })}
          </nav>
        </>
      )}

      <Suspense fallback={null}>
        {txModalOpen && (
          <TransactionModal
            isOpen={txModalOpen}
            editingTransaction={editingTx}
            accounts={accounts}
            categories={categories}
            defaultAccountId={defaultAccountId}
            onClose={() => setTxModalOpen(false)}
            onSubmit={handleSaveTransaction}
          />
        )}

        {accountModalOpen && (
          <AccountModal
            isOpen={accountModalOpen}
            editingAccount={editingAccount}
            onClose={() => setAccountModalOpen(false)}
            onSubmit={handleSaveAccount}
          />
        )}

        {categoryModalOpen && (
          <CategoryModal
            isOpen={categoryModalOpen}
            editingCategory={editingCategory}
            defaultKind={categoryDefaultKind}
            onClose={() => setCategoryModalOpen(false)}
            onSubmit={handleSaveCategory}
          />
        )}

        {budgetModalOpen && (
          <BudgetModal
            isOpen={budgetModalOpen}
            editingBudget={editingBudget}
            categories={categories}
            onClose={() => setBudgetModalOpen(false)}
            onSubmit={handleSaveBudget}
          />
        )}

        {recurringModalOpen && (
          <RecurringModal
            isOpen={recurringModalOpen}
            editingRule={editingRecurring}
            accounts={accounts}
            categories={categories}
            defaultAccountId={defaultAccountId}
            onClose={() => setRecurringModalOpen(false)}
            onSubmit={handleSaveRecurring}
          />
        )}

        {helpModalOpen && (
          <HelpModal
            isOpen={helpModalOpen}
            onClose={() => setHelpModalOpen(false)}
          />
        )}
      </Suspense>

      <ConfirmDeleteDialog
        isOpen={Boolean(deleteTarget)}
        title={deleteDialogContent?.title ?? ""}
        description={deleteDialogContent?.description ?? ""}
        warning={deleteDialogContent?.warning}
        isDeleting={isDeleting}
        error={deleteError}
        onCancel={() => {
          setDeleteError(null);
          setDeleteTarget(null);
        }}
        onConfirm={() => void handleConfirmDelete()}
      />
    </div>
  );
}

function AppRoutes() {
  const { status } = useAuth();
  const { toggleTheme } = useTheme();
  const path = useRoutePath();

  useEffect(() => {
    function handleAuthThemeShortcut(event: KeyboardEvent) {
      if (status === "authenticated") return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName;
      if (
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        Boolean(target?.isContentEditable)
      ) {
        return;
      }
      if (event.key.toLowerCase() === "t") {
        event.preventDefault();
        toggleTheme();
      }
    }
    window.addEventListener("keydown", handleAuthThemeShortcut);
    return () => window.removeEventListener("keydown", handleAuthThemeShortcut);
  }, [status, toggleTheme]);

  useEffect(() => {
    if (status === "loading") return;
    if (path === "/auth/callback") return;

    if (status === "recovery") {
      if (path !== "/reset-password") {
        navigate("/reset-password", { replace: true });
      }
      return;
    }

    if (status === "unauthenticated") {
      const publicPaths = new Set([
        "/login",
        "/register",
        "/forgot-password",
        "/reset-password",
      ]);
      if (!publicPaths.has(path)) {
        navigate("/login", { replace: true });
      }
      return;
    }

    if (status === "authenticated") {
      if (
        path === "/login" ||
        path === "/register" ||
        path === "/forgot-password"
      ) {
        navigate("/", { replace: true });
      }
    }
  }, [status, path]);

  if (status === "loading") {
    return (
      <div className="app-loading" aria-busy="true">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true">
            <span />
            <span />
          </div>
          <span>Arca</span>
        </div>
        <p>Menyiapkan sesi Anda...</p>
      </div>
    );
  }

  if (path === "/auth/callback") {
    return <AuthCallbackPage />;
  }

  if (status === "recovery" || path === "/reset-password") {
    return <ResetPasswordPage />;
  }

  if (status === "unverified") {
    return <UnverifiedEmailPage />;
  }

  if (status === "unauthenticated") {
    if (path === "/register") return <RegisterPage />;
    if (path === "/forgot-password") return <ForgotPasswordPage />;
    return <LoginPage />;
  }

  return <DashboardView />;
}

function AuroraBackdrop() {
  return (
    <div className="aurora-backdrop" aria-hidden="true">
      <span className="aurora-orb aurora-orb--1" />
      <span className="aurora-orb aurora-orb--2" />
      <span className="aurora-orb aurora-orb--3" />
      <span className="aurora-orb aurora-orb--4" />
    </div>
  );
}

function App() {
  useEffect(() => {
    syncPlatformDataset();
  }, []);

  return (
    <ThemeProvider>
      <AuroraBackdrop />
      <AppRoutes />
    </ThemeProvider>
  );
}

export default App;
