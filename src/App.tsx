import { useEffect, useMemo, useState } from "react";
import {
  ArrowDownLeft,
  ArrowUpRight,
  ChevronDown,
  CircleHelp,
  LayoutDashboard,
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
import {
  createLocalTransaction,
  isNativeApp,
  listLocalTransactions,
  syncPendingMutations,
} from "./lib/localStore";

type Transaction = {
  id: number;
  name: string;
  category: string;
  date: string;
  amount: number;
  type: "income" | "expense";
  icon: string;
};

const chartData = [
  { month: "Jan", balance: 11.2 },
  { month: "Feb", balance: 13.8 },
  { month: "Mar", balance: 12.9 },
  { month: "Apr", balance: 16.4 },
  { month: "May", balance: 18.1 },
  { month: "Jun", balance: 17.4 },
  { month: "Jul", balance: 21.6 },
  { month: "Aug", balance: 24.8 },
];

const initialTransactions: Transaction[] = [
  { id: 1, name: "Gaji Bulanan", category: "Pendapatan", date: "20 Agu 2026", amount: 12500000, type: "income", icon: "G" },
  { id: 2, name: "Greenhouse Cafe", category: "Makan & minum", date: "20 Agu 2026", amount: 148000, type: "expense", icon: "GC" },
  { id: 3, name: "Grab", category: "Transportasi", date: "19 Agu 2026", amount: 72000, type: "expense", icon: "G" },
  { id: 4, name: "Belanja Bulanan", category: "Belanja", date: "18 Agu 2026", amount: 436500, type: "expense", icon: "B" },
];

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

function App() {
  const [transactions, setTransactions] = useState(initialTransactions);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [period, setPeriod] = useState("Bulan ini");
  const [syncLabel, setSyncLabel] = useState("Sinkron");

  useEffect(() => {
    if (!isNativeApp()) return;

    void (async () => {
      const localTransactions = await listLocalTransactions();
      if (localTransactions.length > 0) {
        setTransactions(
          localTransactions.map((item) => ({
            id: 0,
            name: item.name,
            category: item.category_id || "Tanpa kategori",
            date: item.transaction_date,
            amount: item.amount,
            type: item.kind === "income" ? "income" : "expense",
            icon: item.name.charAt(0).toUpperCase(),
          })),
        );
      }

      setSyncLabel("Sinkronkan");
      const synced = await syncPendingMutations();
      setSyncLabel(synced > 0 ? "Tersinkron" : "Siap sinkron");
    })();
  }, []);

  const totals = useMemo(() => {
    const income = transactions
      .filter((item) => item.type === "income")
      .reduce((sum, item) => sum + item.amount, 0);
    const expense = transactions
      .filter((item) => item.type === "expense")
      .reduce((sum, item) => sum + item.amount, 0);
    return { income, expense, balance: 24829000 + income - expense };
  }, [transactions]);

  function addTransaction(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const amount = Number(form.get("amount"));
    if (!amount) return;

    if (isNativeApp()) {
      void (async () => {
        const transaction = await createLocalTransaction({
          accountId: "default-cash",
          categoryId: null,
          name: String(form.get("name")),
          amount,
          kind: form.get("type") === "income" ? "income" : "expense",
          transactionDate: new Date().toISOString().slice(0, 10),
          notes: null,
        });
        setTransactions((items) => [
          {
            id: 0,
            name: transaction.name,
            category: String(form.get("category")),
            date: "Hari ini",
            amount: transaction.amount,
            type: transaction.kind === "income" ? "income" : "expense",
            icon: transaction.name.charAt(0).toUpperCase(),
          },
          ...items,
        ]);
        setSyncLabel("Belum sinkron");
        await syncPendingMutations();
      })();
      setIsModalOpen(false);
      return;
    }

    setTransactions((items) => [
      {
        id: Date.now(),
        name: String(form.get("name")),
        category: String(form.get("category")),
        date: "Hari ini",
        amount,
        type: form.get("type") === "income" ? "income" : "expense",
        icon: String(form.get("name")).charAt(0).toUpperCase(),
      },
      ...items,
    ]);
    setIsModalOpen(false);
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
            <button className={active ? "nav-item nav-item--active" : "nav-item"} key={label}>
              <Icon size={19} strokeWidth={1.8} />
              <span>{label}</span>
            </button>
          ))}
        </nav>

        <div className="sidebar-footer">
          <button className="nav-item">
            <Settings size={19} strokeWidth={1.8} />
            <span>Pengaturan</span>
          </button>
          <button className="profile">
            <span className="avatar">FR</span>
            <span className="profile-copy">
              <strong>Fathan R.</strong>
              <small>Personal</small>
            </span>
            <ChevronDown size={16} />
          </button>
        </div>
      </aside>

      {isMenuOpen && (
        <button className="menu-backdrop" aria-label="Tutup menu" onClick={() => setIsMenuOpen(false)} />
      )}

      <main className="main-content">
        <header className="topbar">
          <button className="icon-button menu-button" aria-label="Buka menu" onClick={() => setIsMenuOpen(true)}>
            <Menu size={20} />
          </button>
          <div>
            <p className="overline">Ringkasan keuangan</p>
            <h1>Selamat pagi, Fathan</h1>
          </div>
          <div className="topbar-actions">
            <button className="icon-button" aria-label="Cari">
              <Search size={19} />
            </button>
            <button className="icon-button" aria-label="Bantuan">
              <CircleHelp size={19} />
            </button>
            <button className="add-button" onClick={() => setIsModalOpen(true)}>
              <Plus size={18} />
              <span>Tambah transaksi</span>
            </button>
          </div>
        </header>

        <section className="dashboard">
          <div className="summary-grid">
            <article className="balance-card">
              <div className="balance-heading">
                <span>Saldo tersedia</span>
                <span className="sync-state"><i /> {syncLabel}</span>
              </div>
              <strong className="balance-value">{formatRupiah(totals.balance)}</strong>
              <div className="balance-footer">
                <span>Dari 4 rekening</span>
                <button>Lihat rekening <ArrowUpRight size={14} /></button>
              </div>
            </article>

            <article className="metric-card">
              <span className="metric-icon metric-icon--income"><ArrowDownLeft size={18} /></span>
              <div>
                <p>Pemasukan</p>
                <strong>{formatRupiah(totals.income)}</strong>
              </div>
              <span className="trend trend--up">+8,2%</span>
            </article>

            <article className="metric-card">
              <span className="metric-icon metric-icon--expense"><ArrowUpRight size={18} /></span>
              <div>
                <p>Pengeluaran</p>
                <strong>{formatRupiah(totals.expense)}</strong>
              </div>
              <span className="trend trend--down">-3,1%</span>
            </article>
          </div>

          <div className="content-grid">
            <article className="panel cashflow-panel">
              <div className="panel-heading">
                <div>
                  <p className="overline">Arus kas</p>
                  <h2>Pergerakan saldo</h2>
                </div>
                <button className="period-button" onClick={() => setPeriod(period === "Bulan ini" ? "12 bulan" : "Bulan ini")}>
                  {period} <ChevronDown size={15} />
                </button>
              </div>
              <div className="chart-wrap" role="img" aria-label="Grafik pergerakan saldo 8 bulan terakhir">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={chartData} margin={{ top: 12, right: 4, bottom: 0, left: -18 }}>
                    <defs>
                      <linearGradient id="balanceFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#3158d4" stopOpacity={0.18} />
                        <stop offset="100%" stopColor="#3158d4" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <XAxis dataKey="month" axisLine={false} tickLine={false} tick={{ fill: "#8a9099", fontSize: 12 }} />
                    <YAxis axisLine={false} tickLine={false} tick={{ fill: "#8a9099", fontSize: 12 }} tickFormatter={(value) => `${value}jt`} />
                    <Tooltip formatter={(value) => [`Rp ${value} juta`, "Saldo"]} />
                    <Area type="monotone" dataKey="balance" stroke="#3158d4" strokeWidth={2.5} fill="url(#balanceFill)" />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </article>

            <article className="panel budget-panel">
              <div className="panel-heading">
                <div>
                  <p className="overline">Anggaran</p>
                  <h2>Belanja bulanan</h2>
                </div>
                <button className="more-button" aria-label="Opsi anggaran">•••</button>
              </div>
              <div className="budget-amount">
                <strong>Rp 2.840.000</strong>
                <span>dari Rp 4.000.000</span>
              </div>
              <div className="progress-track" aria-label="71 persen anggaran digunakan">
                <span style={{ width: "71%" }} />
              </div>
              <div className="budget-foot">
                <span><i className="legend-dot" /> Terpakai 71%</span>
                <strong>11 hari lagi</strong>
              </div>
            </article>
          </div>

          <article className="panel transactions-panel">
            <div className="panel-heading">
              <div>
                <p className="overline">Aktivitas terbaru</p>
                <h2>Transaksi</h2>
              </div>
              <button className="text-button">Lihat semua <ArrowUpRight size={14} /></button>
            </div>
            <div className="transaction-list">
              {transactions.slice(0, 5).map((item) => (
                <div className="transaction-row" key={item.id}>
                  <span className={`transaction-icon transaction-icon--${item.type}`}>{item.icon}</span>
                  <div className="transaction-name">
                    <strong>{item.name}</strong>
                    <span>{item.category}</span>
                  </div>
                  <span className="transaction-date">{item.date}</span>
                  <strong className={item.type === "income" ? "amount amount--income" : "amount"}>
                    {item.type === "income" ? "+" : "-"}{formatRupiah(item.amount)}
                  </strong>
                </div>
              ))}
            </div>
          </article>
        </section>
      </main>

      {isModalOpen && (
        <div className="modal-backdrop" role="presentation" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setIsModalOpen(false);
        }}>
          <div className="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title">
            <div className="modal-heading">
              <div>
                <p className="overline">Catatan baru</p>
                <h2 id="modal-title">Tambah transaksi</h2>
              </div>
              <button className="icon-button" aria-label="Tutup" onClick={() => setIsModalOpen(false)}>
                <X size={18} />
              </button>
            </div>
            <form onSubmit={addTransaction}>
              <fieldset className="type-picker">
                <label>
                  <input type="radio" name="type" value="expense" defaultChecked />
                  <span>Pengeluaran</span>
                </label>
                <label>
                  <input type="radio" name="type" value="income" />
                  <span>Pemasukan</span>
                </label>
              </fieldset>
              <label className="form-field">
                <span>Nama transaksi</span>
                <input name="name" placeholder="Contoh: Belanja mingguan" required />
              </label>
              <label className="form-field">
                <span>Jumlah</span>
                <input name="amount" type="number" min="1" placeholder="0" required />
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
              <button className="submit-button" type="submit">Simpan transaksi</button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
