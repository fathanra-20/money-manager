import { useMemo, useState } from "react";
import { Pencil, Plus, Search, Trash2 } from "lucide-react";
import type { DashboardTransaction } from "../../lib/financeService";
import type { LocalCategory } from "../../lib/localStore";

type CategoriesViewProps = {
  categories: LocalCategory[];
  transactions: DashboardTransaction[];
  isLoading: boolean;
  formatRupiah: (amount: number) => string;
  onAdd: (defaultKind: "expense" | "income") => void;
  onEdit: (category: LocalCategory) => void;
  onDelete: (category: LocalCategory) => void;
};

export function CategoriesView({
  categories,
  transactions,
  isLoading,
  formatRupiah,
  onAdd,
  onEdit,
  onDelete,
}: CategoriesViewProps) {
  const [kindFilter, setKindFilter] = useState<"all" | "expense" | "income">(
    "all",
  );
  const [query, setQuery] = useState("");

  const statsMap = useMemo(() => {
    const map = new Map<string, { count: number; total: number }>();
    for (const tx of transactions) {
      if (!tx.categoryId) continue;
      const entry = map.get(tx.categoryId) ?? { count: 0, total: 0 };
      entry.count += 1;
      entry.total += tx.amount;
      map.set(tx.categoryId, entry);
    }
    return map;
  }, [transactions]);

  const filtered = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    return categories.filter((category) => {
      if (kindFilter !== "all" && category.kind !== kindFilter) return false;
      if (normalized && !category.name.toLowerCase().includes(normalized)) {
        return false;
      }
      return true;
    });
  }, [categories, kindFilter, query]);

  return (
    <div className="finance-view">
      <section className="panel filter-panel">
        <div className="filter-top-row">
          <div className="segmented-tabs" role="tablist" aria-label="Jenis kategori">
            <button
              type="button"
              role="tab"
              aria-selected={kindFilter === "all"}
              className={
                kindFilter === "all"
                  ? "segmented-tab segmented-tab--active"
                  : "segmented-tab"
              }
              onClick={() => setKindFilter("all")}
            >
              Semua
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={kindFilter === "expense"}
              className={
                kindFilter === "expense"
                  ? "segmented-tab segmented-tab--active"
                  : "segmented-tab"
              }
              onClick={() => setKindFilter("expense")}
            >
              Pengeluaran
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={kindFilter === "income"}
              className={
                kindFilter === "income"
                  ? "segmented-tab segmented-tab--active"
                  : "segmented-tab"
              }
              onClick={() => setKindFilter("income")}
            >
              Pemasukan
            </button>
          </div>

          <div className="filter-top-actions">
            <div className="search-field search-field--compact">
              <Search size={15} aria-hidden="true" />
              <input
                type="search"
                aria-label="Cari kategori"
                placeholder="Cari kategori..."
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </div>
            <button
              type="button"
              className="add-button"
              onClick={() =>
                onAdd(kindFilter === "income" ? "income" : "expense")
              }
            >
              <Plus size={16} aria-hidden="true" />
              <span>Tambah kategori</span>
            </button>
          </div>
        </div>
      </section>

      {isLoading ? (
        <div className="panel empty-state" aria-busy="true">
          <span>Memuat daftar kategori...</span>
        </div>
      ) : filtered.length === 0 ? (
        <div className="panel empty-state">
          <p>
            {categories.length === 0
              ? "Belum ada kategori. Tambahkan kategori baru untuk mengelompokkan transaksi Anda."
              : "Tidak ada kategori yang cocok dengan filter saat ini."}
          </p>
        </div>
      ) : (
        <div className="entity-cards-grid entity-cards-grid--compact">
          {filtered.map((category) => {
            const stat = statsMap.get(category.id) ?? { count: 0, total: 0 };
            const swatchColor = category.color || "#3158d4";
            return (
              <article className="panel category-card" key={category.id}>
                <div className="category-card-main">
                  <span
                    className="category-dot"
                    style={{ backgroundColor: swatchColor }}
                    aria-hidden="true"
                  />
                  <div className="category-card-copy">
                    <h3>{category.name}</h3>
                    <span className="meta-pill meta-pill--neutral">
                      {category.kind === "income" ? "Pemasukan" : "Pengeluaran"}
                    </span>
                  </div>
                  <div className="row-actions">
                    <button
                      type="button"
                      className="row-action-btn"
                      aria-label={`Ubah kategori ${category.name}`}
                      onClick={() => onEdit(category)}
                    >
                      <Pencil size={15} />
                    </button>
                    <button
                      type="button"
                      className="row-action-btn row-action-btn--danger"
                      aria-label={`Hapus kategori ${category.name}`}
                      onClick={() => onDelete(category)}
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>
                <div className="category-card-foot">
                  <span>{stat.count} transaksi</span>
                  <strong>{formatRupiah(stat.total)}</strong>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
