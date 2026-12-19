import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  CircleHelp,
  LayoutDashboard,
  LoaderCircle,
  LogOut,
  Menu,
  Pencil,
  Plus,
  ReceiptText,
  Search,
  Settings,
  Tags,
  Target,
  Trash2,
  WalletCards,
} from "lucide-react";
import {
  Area,
  AreaChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import "./App.css";
import { useAuth } from "./lib/authContext";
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
  TransactionFormValues,
} from "./lib/financeSchemas";
import { LoginPage } from "./components/auth/LoginPage";
import { RegisterPage } from "./components/auth/RegisterPage";
import { ForgotPasswordPage } from "./components/auth/ForgotPasswordPage";
import { ResetPasswordPage } from "./components/auth/ResetPasswordPage";
import { AuthCallbackPage } from "./components/auth/AuthCallbackPage";
import { UnverifiedEmailPage } from "./components/auth/UnverifiedEmailPage";
import { AccountModal } from "./components/finance/AccountModal";
import { AccountsView } from "./components/finance/AccountsView";
import { BudgetModal } from "./components/finance/BudgetModal";
import { BudgetsView } from "./components/finance/BudgetsView";
import { CategoryModal } from "./components/finance/CategoryModal";
import { CategoriesView } from "./components/finance/CategoriesView";
import { ConfirmDeleteDialog } from "./components/finance/ConfirmDeleteDialog";
import { SettingsView } from "./components/finance/SettingsView";
import { TransactionModal } from "./components/finance/TransactionModal";
import { TransactionsView } from "./components/finance/TransactionsView";

type DashboardTab =
  | "overview"
  | "transactions"
  | "accounts"
  | "categories"
  | "budgets"
  | "settings";

type DeleteTarget =
  | { kind: "transaction"; item: DashboardTransaction }
  | { kind: "account"; item: AccountSummary }
  | { kind: "category"; item: LocalCategory }
  | { kind: "budget"; item: BudgetSummary }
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
  const [isMenuOpen, setIsMenuOpen] = useState(false);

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
    if (!user?.id) return;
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

  function openNewTransactionModal() {
    setEditingTx(null);
    setTxModalOpen(true);
  }

  function handleNavSelect(tab: DashboardTab) {
    setActiveTab(tab);
    setIsMenuOpen(false);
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
    return {
      title: "Hapus kategori?",
      description: `Kategori "${deleteTarget.item.name}" akan dihapus. Transaksi lama yang memakai kategori ini akan berubah menjadi "Tanpa kategori".`,
      warning: undefined,
    };
  })();

  return (
    <div className="app-shell">
      <aside className={`sidebar ${isMenuOpen ? "sidebar--open" : ""}`}>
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

      {isMenuOpen && (
        <button
          className="menu-backdrop"
          aria-label="Tutup menu"
          type="button"
          onClick={() => setIsMenuOpen(false)}
        />
      )}

      <main className="main-content">
        <header className="topbar">
          <button
            className="icon-button menu-button"
            aria-label="Buka menu"
            type="button"
            onClick={() => setIsMenuOpen(true)}
          >
            <Menu size={20} />
          </button>
          <div className="topbar-title-wrap">
            <p className="overline">{pageMeta[activeTab].overline}</p>
            <h1>{pageMeta[activeTab].title}</h1>
          </div>
          <div className="topbar-actions">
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
            <button className="icon-button" aria-label="Bantuan" type="button">
              <CircleHelp size={19} />
            </button>
            <button
              className="add-button"
              type="button"
              onClick={openNewTransactionModal}
            >
              <Plus size={18} />
              <span>Tambah transaksi</span>
            </button>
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

          {conflicts.length > 0 && activeTab !== "settings" && (
            <div className="conflict-banner" role="alert">
              <div className="conflict-banner-copy">
                <AlertTriangle size={17} aria-hidden="true" />
                <span>
                  Terdapat {conflicts.length} konflik sinkronisasi yang
                  memerlukan keputusan Anda.
                </span>
              </div>
              <button
                type="button"
                className="auth-secondary-button"
                onClick={() => setActiveTab("settings")}
              >
                Tinjau konflik
              </button>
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
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart
                        data={analytics.points}
                        margin={{ top: 12, right: 4, bottom: 0, left: -18 }}
                      >
                        <defs>
                          <linearGradient
                            id="balanceFill"
                            x1="0"
                            y1="0"
                            x2="0"
                            y2="1"
                          >
                            <stop
                              offset="0%"
                              stopColor="#3158d4"
                              stopOpacity={0.18}
                            />
                            <stop
                              offset="100%"
                              stopColor="#3158d4"
                              stopOpacity={0}
                            />
                          </linearGradient>
                        </defs>
                        <XAxis
                          dataKey="label"
                          axisLine={false}
                          tickLine={false}
                          tick={{ fill: "#8a9099", fontSize: 12 }}
                        />
                        <YAxis
                          axisLine={false}
                          tickLine={false}
                          tick={{ fill: "#8a9099", fontSize: 12 }}
                          tickFormatter={(value) => `${value}jt`}
                        />
                        <Tooltip
                          formatter={(value) => [`Rp ${value} juta`, "Saldo"]}
                        />
                        <Area
                          type="monotone"
                          dataKey="balance"
                          stroke="#3158d4"
                          strokeWidth={2.5}
                          fill="url(#balanceFill)"
                        />
                      </AreaChart>
                    </ResponsiveContainer>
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

          {activeTab === "settings" && (
            <SettingsView
              accounts={accounts}
              categories={categories}
              budgets={budgets}
              transactions={transactions}
              conflicts={conflicts}
              pendingOutboxCount={pendingOutboxCount}
              syncLabel={syncLabel}
              realtimeStatus={realtimeStatus}
              formatRupiah={formatRupiah}
              onManualSync={handleManualSync}
              onResolveConflict={handleResolveConflict}
            />
          )}
        </section>
      </main>

      <TransactionModal
        isOpen={txModalOpen}
        editingTransaction={editingTx}
        accounts={accounts}
        categories={categories}
        defaultAccountId={defaultAccountId}
        onClose={() => setTxModalOpen(false)}
        onSubmit={handleSaveTransaction}
      />

      <AccountModal
        isOpen={accountModalOpen}
        editingAccount={editingAccount}
        onClose={() => setAccountModalOpen(false)}
        onSubmit={handleSaveAccount}
      />

      <CategoryModal
        isOpen={categoryModalOpen}
        editingCategory={editingCategory}
        defaultKind={categoryDefaultKind}
        onClose={() => setCategoryModalOpen(false)}
        onSubmit={handleSaveCategory}
      />

      <BudgetModal
        isOpen={budgetModalOpen}
        editingBudget={editingBudget}
        categories={categories}
        onClose={() => setBudgetModalOpen(false)}
        onSubmit={handleSaveBudget}
      />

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

function App() {
  const { status } = useAuth();
  const path = useRoutePath();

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

export default App;
