import { useMemo, useState } from "react";
import { AlertTriangle, ArrowUpRight, Pencil, Plus, Trash2 } from "lucide-react";
import {
  BUDGET_PERIOD_LABELS,
  BUDGET_PERIOD_TYPES,
  type BudgetPeriodType,
} from "../../lib/financeSchemas";
import type { BudgetSummary } from "../../lib/financeService";
import type { LocalBudget } from "../../lib/localStore";

type ExpenseBreakdownItem = {
  name: string;
  color: string;
  amount: number;
  count: number;
};

type BudgetsViewProps = {
  summaries: BudgetSummary[];
  expenseBreakdown: ExpenseBreakdownItem[];
  totalExpense: number;
  isLoading: boolean;
  formatRupiah: (amount: number) => string;
  onAdd: () => void;
  onEdit: (budget: LocalBudget) => void;
  onDelete: (budget: BudgetSummary) => void;
  onManageCategories: () => void;
};

export function BudgetsView({
  summaries,
  expenseBreakdown,
  totalExpense,
  isLoading,
  formatRupiah,
  onAdd,
  onEdit,
  onDelete,
  onManageCategories,
}: BudgetsViewProps) {
  const [periodFilter, setPeriodFilter] = useState<"all" | BudgetPeriodType>(
    "all",
  );

  const filtered = useMemo(
    () =>
      periodFilter === "all"
        ? summaries
        : summaries.filter((item) => item.period_type === periodFilter),
    [periodFilter, summaries],
  );

  const aggregate = useMemo(() => {
    const totalLimit = summaries.reduce((sum, item) => sum + item.amount, 0);
    const totalSpent = summaries.reduce(
      (sum, item) => sum + item.spentAmount,
      0,
    );
    const exceededCount = summaries.filter(
      (item) => item.status === "exceeded",
    ).length;
    const warningCount = summaries.filter(
      (item) => item.status === "warning",
    ).length;
    return {
      totalLimit,
      totalSpent,
      remaining: totalLimit - totalSpent,
      exceededCount,
      warningCount,
    };
  }, [summaries]);

  return (
    <div className="finance-view">
      <section className="panel view-header-card">
        <div>
          <p className="overline">Total anggaran aktif</p>
          <strong className="view-header-value">
            {formatRupiah(aggregate.totalLimit)}
          </strong>
          <p className="view-header-sub">
            {summaries.length > 0 ? (
              <>
                Terpakai {formatRupiah(aggregate.totalSpent)} · Sisa{" "}
                <strong
                  className={
                    aggregate.remaining < 0
                      ? "amount--expense"
                      : "amount--income"
                  }
                >
                  {formatRupiah(aggregate.remaining)}
                </strong>
              </>
            ) : (
              "Belum ada batas anggaran yang diatur"
            )}
          </p>
          {(aggregate.exceededCount > 0 || aggregate.warningCount > 0) && (
            <span className="budget-alert-badge">
              <AlertTriangle size={13} aria-hidden="true" />
              {aggregate.exceededCount > 0
                ? `${aggregate.exceededCount} anggaran melebihi batas`
                : `${aggregate.warningCount} anggaran mendekati batas`}
            </span>
          )}
        </div>

        <button type="button" className="add-button" onClick={onAdd}>
          <Plus size={17} aria-hidden="true" />
          <span>Tambah anggaran</span>
        </button>
      </section>

      <section className="panel filter-panel">
        <div
          className="segmented-tabs segmented-tabs--wrap"
          role="tablist"
          aria-label="Filter periode anggaran"
        >
          <button
            type="button"
            role="tab"
            aria-selected={periodFilter === "all"}
            className={
              periodFilter === "all"
                ? "segmented-tab segmented-tab--active"
                : "segmented-tab"
            }
            onClick={() => setPeriodFilter("all")}
          >
            Semua
          </button>
          {BUDGET_PERIOD_TYPES.map((typeKey) => (
            <button
              key={typeKey}
              type="button"
              role="tab"
              aria-selected={periodFilter === typeKey}
              className={
                periodFilter === typeKey
                  ? "segmented-tab segmented-tab--active"
                  : "segmented-tab"
              }
              onClick={() => setPeriodFilter(typeKey)}
            >
              {BUDGET_PERIOD_LABELS[typeKey]}
            </button>
          ))}
        </div>
      </section>

      {isLoading ? (
        <div className="panel empty-state" aria-busy="true">
          <span>Memuat daftar anggaran...</span>
        </div>
      ) : filtered.length === 0 ? (
        <div className="panel empty-state">
          <p>
            {summaries.length === 0
              ? "Belum ada anggaran tercatat. Buat batas anggaran bulanan atau per kategori untuk memantau pengeluaran."
              : "Tidak ada anggaran pada periode yang dipilih."}
          </p>
        </div>
      ) : (
        <div className="budget-cards-grid">
          {filtered.map((budget) => {
            const roundedPct = Math.round(budget.percentUsed);
            const statusText =
              budget.status === "exceeded"
                ? `Melebihi ${formatRupiah(Math.abs(budget.remainingAmount))}`
                : budget.status === "warning"
                  ? `Mendekati batas · ${roundedPct}%`
                  : `${roundedPct}% terpakai`;

            return (
              <article className="panel budget-card" key={budget.id}>
                <div className="budget-card-head">
                  <div className="budget-card-title-wrap">
                    <span
                      className="category-dot category-dot--sm"
                      style={{ backgroundColor: budget.categoryColor }}
                      aria-hidden="true"
                    />
                    <div>
                      <h3>{budget.name}</h3>
                      <div className="transaction-meta">
                        <span className="meta-pill">
                          {BUDGET_PERIOD_LABELS[budget.period_type]}
                        </span>
                        <span className="meta-pill meta-pill--neutral">
                          {budget.categoryName}
                        </span>
                      </div>
                    </div>
                  </div>
                  <div className="row-actions">
                    <button
                      type="button"
                      className="row-action-btn"
                      aria-label={`Ubah anggaran ${budget.name}`}
                      onClick={() => onEdit(budget)}
                    >
                      <Pencil size={15} />
                    </button>
                    <button
                      type="button"
                      className="row-action-btn row-action-btn--danger"
                      aria-label={`Hapus anggaran ${budget.name}`}
                      onClick={() => onDelete(budget)}
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>

                <div className="budget-card-amounts">
                  <strong>{formatRupiah(budget.spentAmount)}</strong>
                  <span>dari {formatRupiah(budget.amount)}</span>
                </div>

                <div
                  className="progress-track"
                  role="progressbar"
                  aria-label={`Progres anggaran ${budget.name}`}
                  aria-valuenow={roundedPct}
                  aria-valuemin={0}
                  aria-valuemax={100}
                >
                  <span
                    className={`progress-fill--${budget.status}`}
                    style={{ width: `${budget.progressPercent}%` }}
                  />
                </div>

                <div className="budget-foot">
                  <span className={`budget-status-text budget-status-text--${budget.status}`}>
                    {statusText}
                  </span>
                  <strong>
                    {budget.daysRemaining > 0
                      ? `${budget.daysRemaining} hari tersisa`
                      : "Periode selesai"}
                  </strong>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <article className="panel budgets-preview-panel">
        <div className="panel-heading">
          <div>
            <p className="overline">Ringkasan per kategori</p>
            <h2>Distribusi pengeluaran</h2>
          </div>
          <button
            type="button"
            className="text-button"
            onClick={onManageCategories}
          >
            Kelola kategori <ArrowUpRight size={14} />
          </button>
        </div>
        {expenseBreakdown.length === 0 ? (
          <div className="empty-state">
            <p>Belum ada pengeluaran tercatat untuk dirangkum.</p>
          </div>
        ) : (
          <div className="budget-breakdown-list">
            {expenseBreakdown.map((item) => {
              const share =
                totalExpense > 0
                  ? Math.round((item.amount / totalExpense) * 100)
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
    </div>
  );
}
