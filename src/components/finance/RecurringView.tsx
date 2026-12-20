import { useMemo, useState } from "react";
import {
  AlertCircle,
  CalendarClock,
  Pause,
  Pencil,
  Play,
  Plus,
  Repeat,
  Trash2,
} from "lucide-react";
import { RECURRING_FREQUENCY_LABELS } from "../../lib/financeSchemas";
import {
  computeMonthlyRecurringEstimate,
  getTodayIsoDate,
  isRuleDue,
  type RecurringRule,
} from "../../lib/recurringService";
import type { LocalAccount, LocalCategory } from "../../lib/localStore";

type RecurringFilter = "all" | "active" | "paused" | "due";

type RecurringViewProps = {
  rules: RecurringRule[];
  accounts: LocalAccount[];
  categories: LocalCategory[];
  isPosting: boolean;
  notice: { tone: "success" | "error"; text: string } | null;
  formatRupiah: (amount: number) => string;
  onAdd: () => void;
  onEdit: (rule: RecurringRule) => void;
  onDelete: (rule: RecurringRule) => void;
  onToggleActive: (rule: RecurringRule) => void;
  onPostRuleNow: (rule: RecurringRule) => Promise<void>;
  onPostAllDue: () => Promise<void>;
};

const FILTER_OPTIONS: ReadonlyArray<{ key: RecurringFilter; label: string }> = [
  { key: "all", label: "Semua" },
  { key: "active", label: "Aktif" },
  { key: "paused", label: "Jeda" },
  { key: "due", label: "Jatuh tempo" },
];

export function RecurringView({
  rules,
  accounts,
  categories,
  isPosting,
  notice,
  formatRupiah,
  onAdd,
  onEdit,
  onDelete,
  onToggleActive,
  onPostRuleNow,
  onPostAllDue,
}: RecurringViewProps) {
  const [filter, setFilter] = useState<RecurringFilter>("all");
  const today = getTodayIsoDate();

  const accountMap = useMemo(
    () => new Map(accounts.map((acc) => [acc.id, acc])),
    [accounts],
  );
  const categoryMap = useMemo(
    () => new Map(categories.map((cat) => [cat.id, cat])),
    [categories],
  );

  const estimate = useMemo(
    () => computeMonthlyRecurringEstimate(rules, today),
    [rules, today],
  );

  const filteredRules = useMemo(() => {
    return rules.filter((rule) => {
      if (filter === "active") return rule.isActive;
      if (filter === "paused") return !rule.isActive;
      if (filter === "due") return isRuleDue(rule, today);
      return true;
    });
  }, [rules, filter, today]);

  return (
    <div className="finance-view">
      <div className="recurring-summary-grid">
        <div className="summary-chip">
          <span>Jadwal aktif</span>
          <strong>{estimate.activeCount} jadwal</strong>
        </div>
        <div className="summary-chip">
          <span>Jatuh tempo</span>
          <strong className={estimate.dueCount > 0 ? "recurring-due-text" : ""}>
            {estimate.dueCount} jadwal
          </strong>
        </div>
        <div className="summary-chip">
          <span>Estimasi keluar / bulan</span>
          <strong>{formatRupiah(estimate.monthlyExpense)}</strong>
        </div>
        <div className="summary-chip">
          <span>Estimasi masuk / bulan</span>
          <strong className="amount--income">
            {formatRupiah(estimate.monthlyIncome)}
          </strong>
        </div>
      </div>

      {notice && (
        <div
          className={`auth-alert auth-alert--${notice.tone}`}
          role={notice.tone === "error" ? "alert" : "status"}
        >
          <span>{notice.text}</span>
        </div>
      )}

      {estimate.dueCount > 0 && (
        <div className="recurring-banner" role="status">
          <div className="recurring-banner-copy">
            <AlertCircle size={17} aria-hidden="true" />
            <span>
              Ada {estimate.dueCount} jadwal transaksi berulang yang sudah jatuh
              tempo hari ini.
            </span>
          </div>
          <div className="recurring-banner-actions">
            <button
              type="button"
              className="submit-button recurring-cta-btn"
              disabled={isPosting}
              onClick={() => void onPostAllDue()}
            >
              {isPosting
                ? "Mencatat..."
                : `Catat semua jatuh tempo (${estimate.dueCount})`}
            </button>
          </div>
        </div>
      )}

      <section className="panel view-toolbar">
        <div
          className="filter-pills"
          role="tablist"
          aria-label="Filter status jadwal berulang"
        >
          {FILTER_OPTIONS.map((option) => (
            <button
              key={option.key}
              type="button"
              role="tab"
              aria-selected={filter === option.key}
              className={
                filter === option.key
                  ? "filter-pill filter-pill--active"
                  : "filter-pill"
              }
              onClick={() => setFilter(option.key)}
            >
              {option.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          className="add-button"
          disabled={accounts.length === 0}
          onClick={onAdd}
        >
          <Plus size={16} aria-hidden="true" />
          <span>Tambah jadwal</span>
        </button>
      </section>

      {filteredRules.length === 0 ? (
        <section className="panel empty-state">
          <Repeat size={24} aria-hidden="true" />
          <p>
            {rules.length === 0
              ? "Belum ada transaksi berulang. Buat jadwal untuk gaji bulanan, sewa, langganan, atau transfer rutin."
              : "Tidak ada jadwal berulang yang cocok dengan filter ini."}
          </p>
          {rules.length === 0 && accounts.length > 0 && (
            <button type="button" className="add-button" onClick={onAdd}>
              <Plus size={16} aria-hidden="true" />
              <span>Tambah jadwal pertama</span>
            </button>
          )}
        </section>
      ) : (
        <div className="recurring-grid">
          {filteredRules.map((rule) => {
            const due = isRuleDue(rule, today);
            const sourceName =
              accountMap.get(rule.accountId)?.name ?? "Dompet terhapus";
            const destName = rule.toAccountId
              ? (accountMap.get(rule.toAccountId)?.name ?? "Dompet terhapus")
              : null;
            const category = rule.categoryId
              ? categoryMap.get(rule.categoryId)
              : undefined;

            return (
              <article className="panel recurring-card" key={rule.id}>
                <div className="recurring-card-head">
                  <div>
                    <div className="recurring-badges">
                      <span className="meta-pill">
                        {RECURRING_FREQUENCY_LABELS[rule.frequency]}
                      </span>
                      {due ? (
                        <span className="meta-pill status-pill--due">
                          Jatuh tempo
                        </span>
                      ) : rule.isActive ? (
                        <span className="meta-pill status-pill--safe">Aktif</span>
                      ) : (
                        <span className="meta-pill status-pill--paused">
                          Dijeda
                        </span>
                      )}
                    </div>
                    <h3>{rule.name}</h3>
                  </div>

                  <strong
                    className={
                      rule.kind === "income"
                        ? "recurring-amount amount--income"
                        : rule.kind === "transfer"
                          ? "recurring-amount amount--transfer"
                          : "recurring-amount"
                    }
                  >
                    {rule.kind === "income"
                      ? "+"
                      : rule.kind === "transfer"
                        ? "⇄ "
                        : "-"}
                    {formatRupiah(rule.amount)}
                  </strong>
                </div>

                <div className="recurring-meta">
                  <p>
                    <CalendarClock size={14} aria-hidden="true" />
                    <span>
                      Berikutnya: <strong>{rule.nextRunDate}</strong>
                      {rule.endDate ? ` · Berakhir ${rule.endDate}` : ""}
                    </span>
                  </p>
                  <p className="recurring-sub">
                    {rule.kind === "transfer"
                      ? `${sourceName} → ${destName ?? "Dompet tujuan"}`
                      : `${category?.name ?? "Tanpa kategori"} · ${sourceName}`}
                  </p>
                  {rule.lastGeneratedDate && (
                    <p className="recurring-sub">
                      Terakhir dicatat: {rule.lastGeneratedDate}
                    </p>
                  )}
                </div>

                <div className="recurring-card-actions">
                  <button
                    type="button"
                    className="auth-secondary-button recurring-btn-sm"
                    disabled={isPosting}
                    onClick={() => void onPostRuleNow(rule)}
                  >
                    Catat sekarang
                  </button>
                  <button
                    type="button"
                    className="auth-secondary-button recurring-btn-sm"
                    disabled={isPosting}
                    onClick={() => onToggleActive(rule)}
                  >
                    {rule.isActive ? (
                      <>
                        <Pause size={13} aria-hidden="true" />
                        <span>Jeda</span>
                      </>
                    ) : (
                      <>
                        <Play size={13} aria-hidden="true" />
                        <span>Aktifkan</span>
                      </>
                    )}
                  </button>
                  <div className="row-actions recurring-icon-actions">
                    <button
                      type="button"
                      className="row-action-btn"
                      aria-label={`Ubah jadwal ${rule.name}`}
                      onClick={() => onEdit(rule)}
                    >
                      <Pencil size={15} />
                    </button>
                    <button
                      type="button"
                      className="row-action-btn row-action-btn--danger"
                      aria-label={`Hapus jadwal ${rule.name}`}
                      onClick={() => onDelete(rule)}
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
