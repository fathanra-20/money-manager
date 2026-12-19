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
  Plus,
  ReceiptText,
  Search,
  Settings,
  Target,
  WalletCards,
  X,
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
  addAuthenticatedTransaction,
  loadDashboardFinanceData,
  type DashboardTransaction,
} from "./lib/financeService";
import { LoginPage } from "./components/auth/LoginPage";
import { RegisterPage } from "./components/auth/RegisterPage";
import { ForgotPasswordPage } from "./components/auth/ForgotPasswordPage";
import { ResetPasswordPage } from "./components/auth/ResetPasswordPage";
import { AuthCallbackPage } from "./components/auth/AuthCallbackPage";
import { UnverifiedEmailPage } from "./components/auth/UnverifiedEmailPage";

const navItems = [
  { label: "Ringkasan", icon: LayoutDashboard, active: true },
  { label: "Transaksi", icon: ReceiptText },
  { label: "Dompet", icon: WalletCards },
  { label: "Anggaran", icon: Target },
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
  const [transactions, setTransactions] = useState<DashboardTransaction[]>([]);
  const [accountCount, setAccountCount] = useState(0);
  const [defaultAccountId, setDefaultAccountId] = useState<string | undefined>(
    undefined,
  );
  const [openingBalanceTotal, setOpeningBalanceTotal] = useState(0);
  const [isLoadingData, setIsLoadingData] = useState(true);
  const [dataError, setDataError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [period, setPeriod] = useState("Bulan ini");
  const [syncLabel, setSyncLabel] = useState("Memuat");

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
        setTransactions(snapshot.transactions);
        setAccountCount(snapshot.accounts.length);
        setDefaultAccountId(snapshot.defaultAccountId);
        setOpeningBalanceTotal(snapshot.openingBalanceTotal);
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
      balance: openingBalanceTotal + income - expense,
    };
  }, [openingBalanceTotal, transactions]);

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

  async function addTransaction(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitError(null);
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const amount = Number(form.get("amount"));
    const name = String(form.get("name") ?? "").trim();
    if (!amount || !name) return;

    setIsSaving(true);
    try {
      const result = await addAuthenticatedTransaction({
        name,
        amount,
        kind: form.get("type") === "income" ? "income" : "expense",
        categoryLabel: String(form.get("category") ?? "Lainnya"),
        accountId: defaultAccountId,
      });

      setTransactions((items) => [result.transaction, ...items]);
      setDefaultAccountId(
        (current) => current ?? result.transaction.accountId,
      );
      setAccountCount((current) => Math.max(1, current));
      setSyncLabel(result.syncStateLabel);
      setIsModalOpen(false);
      formElement.reset();
    } catch (error) {
      if (error instanceof AuthRequiredError) {
        setIsModalOpen(false);
        void signOut();
        return;
      }
      setSubmitError(
        error instanceof Error ? error.message : "Gagal menyimpan transaksi.",
      );
    } finally {
      setIsSaving(false);
    }
  }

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
          {navItems.map(({ label, icon: Icon, active }) => (
            <button
              className={active ? "nav-item nav-item--active" : "nav-item"}
              key={label}
              type="button"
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
            <p className="overline">Ringkasan keuangan</p>
            <h1>
              {getGreetingPrefix()}, {displayName}
            </h1>
          </div>
          <div className="topbar-actions">
            <button className="icon-button" aria-label="Cari" type="button">
              <Search size={19} />
            </button>
            <button className="icon-button" aria-label="Bantuan" type="button">
              <CircleHelp size={19} />
            </button>
            <button
              className="add-button"
              type="button"
              onClick={() => {
                setSubmitError(null);
                setIsModalOpen(true);
              }}
            >
              <Plus size={18} />
              <span>Tambah transaksi</span>
            </button>
          </div>
        </header>

        <section className="dashboard">
          {dataError && (
            <div className="auth-alert auth-alert--error dashboard-alert" role="alert">
              <span>{dataError}</span>
            </div>
          )}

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
                <span>Dari {accountCount} rekening</span>
                <button type="button">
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
                    setPeriod(period === "Bulan ini" ? "12 bulan" : "Bulan ini")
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
                  <i className="legend-dot" /> Akun aktif: {accountCount}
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
              <button className="text-button" type="button">
                Lihat semua <ArrowUpRight size={14} />
              </button>
            </div>
            <div className="transaction-list">
              {isLoadingData ? (
                <div className="empty-state" aria-busy="true">
                  <LoaderCircle size={18} className="spin" aria-hidden="true" />
                  <span>Memuat transaksi Anda...</span>
                </div>
              ) : transactions.length === 0 ? (
                <div className="empty-state">
                  <p>
                    Belum ada transaksi tercatat. Tambahkan transaksi pertama
                    Anda untuk mulai memantau arus kas.
                  </p>
                </div>
              ) : (
                transactions.slice(0, 5).map((item) => (
                  <div className="transaction-row" key={item.id}>
                    <span
                      className={`transaction-icon transaction-icon--${item.type}`}
                    >
                      {item.icon}
                    </span>
                    <div className="transaction-name">
                      <strong>{item.name}</strong>
                      <span>{item.category}</span>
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
                  </div>
                ))
              )}
            </div>
          </article>
        </section>
      </main>

      {isModalOpen && (
        <div
          className="modal-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setIsModalOpen(false);
          }}
        >
          <div
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="modal-title"
          >
            <div className="modal-heading">
              <div>
                <p className="overline">Catatan baru</p>
                <h2 id="modal-title">Tambah transaksi</h2>
              </div>
              <button
                className="icon-button"
                aria-label="Tutup"
                type="button"
                onClick={() => setIsModalOpen(false)}
              >
                <X size={18} />
              </button>
            </div>
            <form onSubmit={(event) => void addTransaction(event)}>
              {submitError && (
                <div className="auth-alert auth-alert--error" role="alert">
                  <span>{submitError}</span>
                </div>
              )}
              <fieldset className="type-picker">
                <label>
                  <input
                    type="radio"
                    name="type"
                    value="expense"
                    defaultChecked
                  />
                  <span>Pengeluaran</span>
                </label>
                <label>
                  <input type="radio" name="type" value="income" />
                  <span>Pemasukan</span>
                </label>
              </fieldset>
              <label className="form-field">
                <span>Nama transaksi</span>
                <input
                  name="name"
                  placeholder="Contoh: Belanja mingguan"
                  required
                />
              </label>
              <label className="form-field">
                <span>Jumlah</span>
                <input
                  name="amount"
                  type="number"
                  min="1"
                  placeholder="0"
                  required
                />
              </label>
              <label className="form-field">
                <span>Kategori</span>
                <select name="category" defaultValue="Belanja">
                  <option>Belanja</option>
                  <option>Makan & minum</option>
                  <option>Transportasi</option>
                  <option>Pendapatan</option>
                  <option>Tagihan</option>
                </select>
              </label>
              <button
                className="submit-button"
                type="submit"
                disabled={isSaving}
              >
                {isSaving ? "Menyimpan..." : "Simpan transaksi"}
              </button>
            </form>
          </div>
        </div>
      )}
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
