import { useEffect, useMemo, useRef, useState } from "react";
import { Pencil, Plus, RotateCcw, Search, Trash2 } from "lucide-react";
import {
  filterTransactions,
  type DashboardTransaction,
  type TransactionFilters,
  type TransactionPeriodFilter,
} from "../../lib/financeService";
import type { LocalAccount, LocalCategory } from "../../lib/localStore";

type TransactionsViewProps = {
  transactions: DashboardTransaction[];
  accounts: LocalAccount[];
  categories: LocalCategory[];
  isLoading: boolean;
  focusSearchTrigger: number;
  formatRupiah: (amount: number) => string;
  onAdd: () => void;
  onEdit: (tx: DashboardTransaction) => void;
  onDelete: (tx: DashboardTransaction) => void;
};

const DEFAULT_FILTERS: TransactionFilters = {
  query: "",
  kind: "all",
  accountId: "all",
  categoryId: "all",
  period: "all",
  dateFrom: "",
  dateTo: "",
};

export function TransactionsView({
  transactions,
  accounts,
  categories,
  isLoading,
  focusSearchTrigger,
  formatRupiah,
  onAdd,
  onEdit,
  onDelete,
}: TransactionsViewProps) {
  const [filters, setFilters] = useState<TransactionFilters>(DEFAULT_FILTERS);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (focusSearchTrigger > 0) {
      searchRef.current?.focus();
    }
  }, [focusSearchTrigger]);

  const filtered = useMemo(
    () => filterTransactions(transactions, filters),
    [transactions, filters],
  );

  const summary = useMemo(() => {
    const income = filtered
      .filter((item) => item.type === "income")
      .reduce((sum, item) => sum + item.amount, 0);
    const expense = filtered
      .filter((item) => item.type === "expense")
      .reduce((sum, item) => sum + item.amount, 0);
    return { income, expense, net: income - expense };
  }, [filtered]);

  const hasActiveFilter =
    filters.query.trim().length > 0 ||
    filters.kind !== "all" ||
    filters.accountId !== "all" ||
    filters.categoryId !== "all" ||
    filters.period !== "all" ||
    Boolean(filters.dateFrom) ||
    Boolean(filters.dateTo);

  return (
    <div className="finance-view">
      <section className="panel filter-panel">
        <div className="filter-top-row">
          <div className="search-field">
            <Search size={16} aria-hidden="true" />
            <input
              ref={searchRef}
              type="search"
              aria-label="Cari transaksi"
              placeholder="Cari nama, kategori, dompet, atau catatan..."
              value={filters.query}
              onChange={(event) =>
                setFilters((prev) => ({ ...prev, query: event.target.value }))
              }
            />
          </div>

          <div className="filter-top-actions">
            {hasActiveFilter && (
              <button
                type="button"
                className="auth-secondary-button"
                onClick={() => setFilters(DEFAULT_FILTERS)}
              >
                <RotateCcw size={14} aria-hidden="true" />
                <span>Reset filter</span>
              </button>
            )}
            <button type="button" className="add-button" onClick={onAdd}>
              <Plus size={16} aria-hidden="true" />
              <span>Tambah transaksi</span>
            </button>
          </div>
        </div>

        <div className="filter-controls-grid">
          <label className="filter-select-field">
            <span>Jenis</span>
            <select
              aria-label="Filter jenis transaksi"
              value={filters.kind}
              onChange={(event) =>
                setFilters((prev) => ({
                  ...prev,
                  kind: event.target.value as TransactionFilters["kind"],
                }))
              }
            >
              <option value="all">Semua jenis</option>
              <option value="expense">Pengeluaran</option>
              <option value="income">Pemasukan</option>
              <option value="transfer">Transfer</option>
            </select>
          </label>

          <label className="filter-select-field">
            <span>Dompet</span>
            <select
              aria-label="Filter dompet"
              value={filters.accountId}
              onChange={(event) =>
                setFilters((prev) => ({
                  ...prev,
                  accountId: event.target.value,
                }))
              }
            >
              <option value="all">Semua dompet</option>
              {accounts.map((account) => (
                <option key={account.id} value={account.id}>
                  {account.name}
                </option>
              ))}
            </select>
          </label>

          <label className="filter-select-field">
            <span>Kategori</span>
            <select
              aria-label="Filter kategori"
              value={filters.categoryId}
              onChange={(event) =>
                setFilters((prev) => ({
                  ...prev,
                  categoryId: event.target.value,
                }))
              }
            >
              <option value="all">Semua kategori</option>
              <option value="uncategorized">Tanpa kategori</option>
              {categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </select>
          </label>

          <label className="filter-select-field">
            <span>Periode</span>
            <select
              aria-label="Filter periode"
              value={filters.period}
              onChange={(event) =>
                setFilters((prev) => ({
                  ...prev,
                  period: event.target.value as TransactionPeriodFilter,
                }))
              }
            >
              <option value="all">Semua waktu</option>
              <option value="this_month">Bulan ini</option>
              <option value="last_30_days">30 hari terakhir</option>
              <option value="custom">Rentang tanggal</option>
            </select>
          </label>
        </div>

        {filters.period === "custom" && (
          <div className="filter-date-range">
            <label className="filter-select-field">
              <span>Dari tanggal</span>
              <input
                type="date"
                aria-label="Dari tanggal"
                value={filters.dateFrom ?? ""}
                onChange={(event) =>
                  setFilters((prev) => ({
                    ...prev,
                    dateFrom: event.target.value,
                  }))
                }
              />
            </label>
            <label className="filter-select-field">
              <span>Sampai tanggal</span>
              <input
                type="date"
                aria-label="Sampai tanggal"
                value={filters.dateTo ?? ""}
                onChange={(event) =>
                  setFilters((prev) => ({
                    ...prev,
                    dateTo: event.target.value,
                  }))
                }
              />
            </label>
          </div>
        )}
      </section>

      <div className="filtered-summary-strip">
        <div className="summary-chip">
          <span>Hasil filter</span>
          <strong>{filtered.length} transaksi</strong>
        </div>
        <div className="summary-chip">
          <span>Pemasukan</span>
          <strong className="amount--income">
            +{formatRupiah(summary.income)}
          </strong>
        </div>
        <div className="summary-chip">
          <span>Pengeluaran</span>
          <strong className="amount--expense">
            -{formatRupiah(summary.expense)}
          </strong>
        </div>
        <div className="summary-chip">
          <span>Selisih bersih</span>
          <strong
            className={summary.net >= 0 ? "amount--income" : "amount--expense"}
          >
            {summary.net >= 0 ? "+" : ""}
            {formatRupiah(summary.net)}
          </strong>
        </div>
      </div>

      <article className="panel transactions-panel transactions-panel--flush">
        <div className="panel-heading">
          <div>
            <p className="overline">Daftar lengkap</p>
            <h2>Transaksi</h2>
          </div>
        </div>

        <div className="transaction-list">
          {isLoading ? (
            <div className="empty-state" aria-busy="true">
              <span>Memuat transaksi Anda...</span>
            </div>
          ) : transactions.length === 0 ? (
            <div className="empty-state">
              <p>
                Belum ada transaksi tercatat. Tambahkan transaksi pertama Anda
                untuk mulai memantau arus kas.
              </p>
            </div>
          ) : filtered.length === 0 ? (
            <div className="empty-state">
              <p>
                Tidak ada transaksi yang cocok dengan filter pencarian. Coba
                ubah kata kunci atau reset filter.
              </p>
            </div>
          ) : (
            filtered.map((item) => (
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
                  <span className="transaction-meta">
                    <span className="meta-pill">{item.category}</span>
                    <span className="meta-pill meta-pill--neutral">
                      {item.type === "transfer"
                        ? `${item.accountName} → ${item.toAccountName ?? "Dompet tujuan"}`
                        : item.accountName}
                    </span>
                    {item.notes && (
                      <span className="meta-note">{item.notes}</span>
                    )}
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
                    onClick={() => onEdit(item)}
                  >
                    <Pencil size={15} />
                  </button>
                  <button
                    type="button"
                    className="row-action-btn row-action-btn--danger"
                    aria-label={`Hapus transaksi ${item.name}`}
                    onClick={() => onDelete(item)}
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </article>
    </div>
  );
}
