import { X } from "lucide-react";

type HelpModalProps = {
  isOpen: boolean;
  onClose: () => void;
};

const SHORTCUTS: ReadonlyArray<{ keys: string; label: string }> = [
  { keys: "N", label: "Tambah transaksi baru" },
  { keys: "/", label: "Cari transaksi di halaman Transaksi" },
  { keys: "T", label: "Ganti tema terang / gelap" },
  { keys: "1 – 7", label: "Pindah cepat antarhalaman sidebar" },
  { keys: "?", label: "Buka atau tutup modal bantuan" },
  { keys: "Esc", label: "Tutup dialog atau menu navigasi" },
];

const QUICK_GUIDES: ReadonlyArray<{ title: string; description: string }> = [
  {
    title: "Transaksi Berulang",
    description:
      "Atur jadwal harian, mingguan, bulanan, atau tahunan di menu Berulang. Saat jatuh tempo, klik satu tombol untuk mencatat transaksi yang tersinkron ke cloud.",
  },
  {
    title: "Transfer Antar-Dompet",
    description:
      "Pilih jenis Transfer pada modal transaksi agar saldo berpindah antar dompet tanpa memengaruhi total saldo gabungan maupun pengeluaran.",
  },
  {
    title: "Impor & Cadangan CSV/JSON",
    description:
      "Buka Pengaturan untuk mengekspor atau mengimpor laporan CSV dan memulihkan cadangan penuh JSON secara aman (duplikat otomatis dilewati).",
  },
  {
    title: "Offline-First & Resolusi Konflik",
    description:
      "Aplikasi desktop menyimpan data lokal di SQLite dan sesi di OS Keyring. Bila ada perbedaan versi lokal vs server, tinjau dan pilih versi di Pengaturan.",
  },
];

export function HelpModal({ isOpen, onClose }: HelpModalProps) {
  if (!isOpen) return null;

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="modal help-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="help-modal-title"
      >
        <div className="modal-heading">
          <div>
            <p className="overline">Panduan Arca</p>
            <h2 id="help-modal-title">Bantuan & Pintasan Keyboard</h2>
          </div>
          <button
            className="icon-button"
            aria-label="Tutup"
            type="button"
            onClick={onClose}
          >
            <X size={18} />
          </button>
        </div>

        <div className="help-sections">
          <section className="help-section help-section--shortcuts">
            <h3>Pintasan Keyboard</h3>
            <ul className="shortcut-list">
              {SHORTCUTS.map((item) => (
                <li key={item.keys}>
                  <span>{item.label}</span>
                  <kbd className="kbd-chip">{item.keys}</kbd>
                </li>
              ))}
            </ul>
            <p className="help-note">
              Pintasan otomatis nonaktif saat Anda sedang mengetik di kolom input
              atau membuka dialog formulir.
            </p>
          </section>

          <section className="help-section help-section--guides">
            <h3>Panduan Cepat</h3>
            <div className="help-guide-grid">
              {QUICK_GUIDES.map((guide) => (
                <div className="help-guide-card" key={guide.title}>
                  <strong>{guide.title}</strong>
                  <p>{guide.description}</p>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
