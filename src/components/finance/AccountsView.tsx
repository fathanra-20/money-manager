import { Pencil, Plus, Trash2, WalletCards } from "lucide-react";
import { ACCOUNT_TYPE_LABELS } from "../../lib/financeSchemas";
import type { AccountSummary } from "../../lib/financeService";
import type { LocalAccount } from "../../lib/localStore";

type AccountsViewProps = {
  summaries: AccountSummary[];
  totalBalance: number;
  isLoading: boolean;
  formatRupiah: (amount: number) => string;
  onAdd: () => void;
  onEdit: (account: LocalAccount) => void;
  onDelete: (account: AccountSummary) => void;
};

export function AccountsView({
  summaries,
  totalBalance,
  isLoading,
  formatRupiah,
  onAdd,
  onEdit,
  onDelete,
}: AccountsViewProps) {
  return (
    <div className="finance-view">
      <section className="panel view-header-card">
        <div>
          <p className="overline">Total saldo aktif</p>
          <strong className="view-header-value">
            {formatRupiah(totalBalance)}
          </strong>
          <p className="view-header-sub">
            Tersebar di {summaries.length} dompet aktif
          </p>
        </div>
        <button type="button" className="add-button" onClick={onAdd}>
          <Plus size={17} aria-hidden="true" />
          <span>Tambah dompet</span>
        </button>
      </section>

      {isLoading ? (
        <div className="panel empty-state" aria-busy="true">
          <span>Memuat daftar dompet...</span>
        </div>
      ) : summaries.length === 0 ? (
        <div className="panel empty-state">
          <p>Belum ada dompet. Tambahkan dompet pertama Anda untuk mulai mencatat transaksi.</p>
        </div>
      ) : (
        <div className="entity-cards-grid">
          {summaries.map((account) => (
            <article className="panel entity-card" key={account.id}>
              <div className="entity-card-top">
                <span className="entity-card-icon" aria-hidden="true">
                  <WalletCards size={18} strokeWidth={1.8} />
                </span>
                <span className="meta-pill meta-pill--neutral">
                  {ACCOUNT_TYPE_LABELS[account.type]}
                </span>
                <div className="row-actions entity-card-actions">
                  <button
                    type="button"
                    className="row-action-btn"
                    aria-label={`Ubah dompet ${account.name}`}
                    onClick={() => onEdit(account)}
                  >
                    <Pencil size={15} />
                  </button>
                  <button
                    type="button"
                    className="row-action-btn row-action-btn--danger"
                    aria-label={`Hapus dompet ${account.name}`}
                    onClick={() => onDelete(account)}
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              </div>

              <div className="entity-card-body">
                <h3>{account.name}</h3>
                <strong className="entity-card-balance">
                  {formatRupiah(account.currentBalance)}
                </strong>
              </div>

              <div className="entity-card-foot">
                <span>Saldo awal: {formatRupiah(Number(account.opening_balance || 0))}</span>
                <span>{account.transactionCount} transaksi</span>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
