import { useEffect, useMemo, useState } from "react";
import {
  ArrowDownLeft,
  ArrowUpRight,
  ChevronDown,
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
  computeAccountSummaries,
  createFinanceAccount,
  createFinanceCategory,
  createFinanceTransaction,
  deleteFinanceAccount,
  deleteFinanceCategory,
  deleteFinanceTransaction,
  loadDashboardFinanceData,
  updateFinanceAccount,
  updateFinanceCategory,
  updateFinanceTransaction,
  type AccountSummary,
  type DashboardTransaction,
} from "./lib/financeService";
import type { LocalAccount, LocalCategory } from "./lib/localStore";
import type {
  AccountFormValues,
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
import { CategoryModal } from "./components/finance/CategoryModal";
import { CategoriesView } from "./components/finance/CategoriesView";
import { ConfirmDeleteDialog } from "./components/finance/ConfirmDeleteDialog";
import { TransactionModal } from "./components/finance/TransactionModal";
import { TransactionsView } from "./components/finance/TransactionsView";

type DashboardTab =
  | "overview"
  | "transactions"
  | "accounts"
  | "categories"
  | "budgets";

type DeleteTarget =
  | { kind: "transaction"; item: DashboardTransaction }
  | { kind: "account"; item: AccountSummary }
  | { kind: "category"; item: LocalCategory }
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
  const [transactions, setTransactions] = useState<DashboardTransaction[]>([]);
  const [defaultAccountId, setDefaultAccountId] = useState<string | undefined>(
    undefined,
  );

  const [isLoadingData, setIsLoadingData] = useState(true);
  const [dataError, setDataError] = useState<string | null>(null);
  const [period, setPeriod] = useState("Bulan ini");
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

  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const displayName = getUserDisplayName(user);
  const initials = getUserInitials(user);
  const userEmail = user?.email?.trim() ?? "";
  const profileSubtext =
    displayName !== userEmail && userEmail ? userEmail : "Akun terverifikasi";

  useEffect(() => {
    if (!user?.id) return;
    let cancelled = false;

    const load = async () => {
      setIsLoadingData(true);
      setDataError(null);
      try {
        const snapshot = await loadDashboardFinanceData();
        if (cancelled) return;
        setAccounts(snapshot.accounts);
        setCategories(snapshot.categories ?? []);
        setTransactions(snapshot.transactions);
        setDefaultAccountId(snapshot.defaultAccountId);
        setSyncLabel(snapshot.syncStateLabel);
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
  }, [user?.id, signOut]);

  const { summaries: accountSummaries, totalBalance } = useMemo(
    () => computeAccountSummaries(accounts, transactions),
    [accounts, transactions],
  );

  const openingBalanceTotal = useMemo(
    () =>
      accounts.reduce(
        (sum, account) => sum + Number(account.opening_balance || 0),
        0,
      ),
    [accounts],
  );

  const totals = useMemo(() => {
    const income = transactions
      .filter((item) => item.type === "income")
      .reduce((sum, item) => sum + item.amount, 0);
    const expense = transactions
      .filter((item) => item.type === "expense")
      .reduce((sum, item) => sum + item.amount, 0);
    return {
      income,
      expense,
      balance: accounts.length > 0 ? totalBalance : openingBalanceTotal + income - expense,
    };
  }, [accounts.length, openingBalanceTotal, totalBalance, transactions]);

  const chartData = useMemo(() => {
    const byMonth = new Map<string, number>();
    let running = openingBalanceTotal;
    const chronological = [...transactions].sort((a, b) =>
      a.date.localeCompare(b.date),
    );
    for (const item of chronological) {
      running += item.type === "income" ? item.amount : -item.amount;
      const monthKey = item.date.slice(0, 7);
      byMonth.set(monthKey, Number((running / 1_000_000).toFixed(2)));
    }
    if (byMonth.size === 0) {
      return [
        {
          month: "Saat ini",
          balance: Number((openingBalanceTotal / 1_000_000).toFixed(2)),
        },
      ];
    }
    return Array.from(byMonth.entries()).map(([month, balance]) => ({
      month,
      balance,
    }));
  }, [openingBalanceTotal, transactions]);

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
      categoryId: values.categoryId || null,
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
          items.map((tx) =>
            tx.accountId === editingAccount.id
              ? { ...tx, accountName: result.account.name }
              : tx,
          ),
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
      overline: "Distribusi pengeluaran",
      title: "Anggaran",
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
          <button className="nav-item" type="button">
            <Settings size={19} strokeWidth={1.8} />
            <span>Pengaturan</span>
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
                    {formatRupiah(totals.balance)}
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
                    <strong>{formatRupiah(totals.income)}</strong>
                  </div>
                </article>

                <article className="metric-card">
                  <span className="metric-icon metric-icon--expense">
                    <ArrowUpRight size={18} />
                  </span>
                  <div>
                    <p>Pengeluaran</p>
                    <strong>{formatRupiah(totals.expense)}</strong>
                  </div>
                </article>
              </div>

              <div className="content-grid">
                <article className="panel cashflow-panel">
                  <div className="panel-heading">
                    <div>
                      <p className="overline">Arus kas</p>
                      <h2>Pergerakan saldo</h2>
                    </div>
                    <button
                      className="period-button"
                      type="button"
                      onClick={() =>
                        setPeriod(
                          period === "Bulan ini" ? "12 bulan" : "Bulan ini",
                        )
                      }
                    >
                      {period} <ChevronDown size={15} />
                    </button>
                  </div>
                  <div
                    className="chart-wrap"
                    role="img"
                    aria-label="Grafik pergerakan saldo akun"
                  >
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart
                        data={chartData}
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
                          dataKey="month"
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
                      <h2>Ringkasan belanja</h2>
                    </div>
                  </div>
                  <div className="budget-amount">
                    <strong>{formatRupiah(totals.expense)}</strong>
                    <span>Total pengeluaran tercatat</span>
                  </div>
                  <div className="budget-foot">
                    <span>
                      <i className="legend-dot" /> Akun aktif: {accounts.length}
                    </span>
                    <strong>{transactions.length} transaksi</strong>
                  </div>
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
                            item.categoryColor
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
                            {item.category} · {item.accountName}
                          </span>
                        </div>
                        <span className="transaction-date">{item.date}</span>
                        <strong
                          className={
                            item.type === "income"
                              ? "amount amount--income"
                              : "amount"
                          }
                        >
                          {item.type === "income" ? "+" : "-"}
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
            <article className="panel budgets-preview-panel">
              <div className="panel-heading">
                <div>
                  <p className="overline">Ringkasan per kategori</p>
                  <h2>Pengeluaran tercatat</h2>
                </div>
                <button
                  type="button"
                  className="text-button"
                  onClick={() => setActiveTab("categories")}
                >
                  Kelola kategori <ArrowUpRight size={14} />
                </button>
              </div>
              <p className="budgets-note">
                Pengaturan batas anggaran bulanan per kategori akan tersedia
                pada tahap berikutnya. Berikut distribusi pengeluaran dari data
                transaksi aktif Anda saat ini.
              </p>
              {expenseByCategory.length === 0 ? (
                <div className="empty-state">
                  <p>Belum ada pengeluaran tercatat untuk dirangkum.</p>
                </div>
              ) : (
                <div className="budget-breakdown-list">
                  {expenseByCategory.map((item) => {
                    const share =
                      totals.expense > 0
                        ? Math.round((item.amount / totals.expense) * 100)
                        : 0;
                    return (
                      <div className="budget-breakdown-row" key={item.name}>
                        <div className="budget-breakdown-head">
                          <span className="budget-breakdown-label">
                            <i
                              className="category-dot category-dot--sm"
                              style={{ backgroundColor: item.color }}
                            />
                            <strong>{item.name}</strong>
                            <small>{item.count} transaksi</small>
                          </span>
                          <strong>
                            {formatRupiah(item.amount)} ({share}%)
                          </strong>
                        </div>
                        <div className="progress-track">
                          <span
                            style={{
                              width: `${share}%`,
                              backgroundColor: item.color,
                            }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </article>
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
