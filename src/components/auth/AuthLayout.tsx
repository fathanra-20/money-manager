import type { ReactNode } from "react";
import { ShieldCheck, RefreshCw, KeyRound, X } from "lucide-react";
import { isSupabaseConfigured } from "../../lib/supabase";
import { useAuth } from "../../lib/authContext";

type AuthLayoutProps = {
  title: string;
  subtitle: string;
  children: ReactNode;
  footer?: ReactNode;
};

export function AuthLayout({
  title,
  subtitle,
  children,
  footer,
}: AuthLayoutProps) {
  const { notice, clearNotice } = useAuth();

  return (
    <div className="auth-shell">
      <aside className="auth-brand-panel" aria-label="Tentang Arca">
        <div className="brand auth-brand-lockup">
          <div className="brand-mark" aria-hidden="true">
            <span />
            <span />
          </div>
          <span>Arca</span>
        </div>

        <div className="auth-editorial">
          <p className="auth-overline">Ruang keuangan pribadi</p>
          <h2>Catatan keuangan pribadi yang tenang dan terukur.</h2>
          <p className="auth-description">
            Masuk untuk mengakses rekening, anggaran, dan riwayat transaksi Anda
            di perangkat web maupun desktop dengan proteksi sesi terpadu.
          </p>
        </div>

        <ul className="auth-highlights">
          <li>
            <span className="auth-highlight-icon" aria-hidden="true">
              <KeyRound size={16} strokeWidth={1.8} />
            </span>
            <span>Sesi desktop tersimpan aman di keyring sistem operasi.</span>
          </li>
          <li>
            <span className="auth-highlight-icon" aria-hidden="true">
              <ShieldCheck size={16} strokeWidth={1.8} />
            </span>
            <span>Verifikasi email wajib sebelum mengakses data finansial.</span>
          </li>
          <li>
            <span className="auth-highlight-icon" aria-hidden="true">
              <RefreshCw size={16} strokeWidth={1.8} />
            </span>
            <span>Sinkronisasi terisolasi per akun dengan kebijakan RLS.</span>
          </li>
        </ul>
      </aside>

      <main className="auth-main">
        <div className="auth-card">
          <div className="brand auth-mobile-brand">
            <div className="brand-mark" aria-hidden="true">
              <span />
              <span />
            </div>
            <span>Arca</span>
          </div>

          <header className="auth-card-header">
            <h1>{title}</h1>
            <p>{subtitle}</p>
          </header>

          {!isSupabaseConfigured && (
            <div className="auth-alert auth-alert--warning" role="alert">
              Konfigurasi Supabase belum ditemukan. Pastikan file{" "}
              <code>.env.local</code> sudah diisi sebelum masuk atau mendaftar.
            </div>
          )}

          {notice && (
            <div
              className={`auth-alert auth-alert--${notice.tone}`}
              role={notice.tone === "error" ? "alert" : "status"}
            >
              <span>{notice.text}</span>
              <button
                type="button"
                className="auth-alert-close"
                aria-label="Tutup pemberitahuan"
                onClick={clearNotice}
              >
                <X size={15} />
              </button>
            </div>
          )}

          {children}

          {footer && <div className="auth-footer-links">{footer}</div>}
        </div>
      </main>
    </div>
  );
}
