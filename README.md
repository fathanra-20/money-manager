# Arca Money Manager

Aplikasi pengatur keuangan lintas platform (Web & Desktop) berbasis **Tauri v2**, **Rust**, **SQLite**, **React 19**, **TypeScript**, dan **Supabase**.

## Fitur Utama

- **Ringkasan & Analitik Arus Kas**: saldo tersedia lintas dompet, pemasukan/pengeluaran, serta grafik pergerakan saldo dinamis (`Bulan ini`, `6 bulan`, `12 bulan`).
- **Transaksi & Transfer**: pencatatan pemasukan, pengeluaran, dan transfer antardompet lengkap dengan pencarian serta multi-filter.
- **Dompet & Kategori**: CRUD penuh dengan soft-delete dan sinkronisasi lintas perangkat.
- **Anggaran**: batas belanja per kategori (`weekly`, `monthly`, `yearly`, `custom`) dengan indikator status aman, peringatan, dan terlampaui.
- **Autentikasi Aman**: login, registrasi, verifikasi email, dan reset password berbasis Supabase Auth. Pada desktop, sesi disimpan menggunakan **OS Keyring / Credential Store**.
- **Offline-First & Realtime Sync**: penyimpanan lokal SQLite (`arca.sqlite`), outbox sinkronisasi, **Supabase Realtime**, serta UI penyelesaian konflik pada halaman Pengaturan.
- **Ekspor Data**: unduh riwayat data dalam format **CSV** (dengan proteksi formula injection) atau **JSON**.

## Konfigurasi Environment

Buat file `.env.local` di root proyek (file ini di-ignore oleh Git dan tidak boleh di-commit):

```env
VITE_SUPABASE_URL=https://<project-ref>.supabase.co
VITE_SUPABASE_ANON_KEY=<supabase-anon-atau-publishable-key>
VITE_AUTH_REDIRECT_URL=http://localhost:1420
```

Untuk deployment web produksi (mis. Vercel), isi variabel yang sama pada pengaturan Environment Variables dengan `VITE_AUTH_REDIRECT_URL` mengarah ke domain produksi, dan tambahkan domain tersebut ke **Redirect URLs** di Supabase Dashboard.

## Menjalankan Development

```bash
# Install dependensi
npm install

# Mode web (Vite dev server)
npm run dev

# Mode desktop (Tauri v2)
npm run tauri dev
```

## Pengujian

```bash
# Unit & component tests frontend (Vitest)
npm test

# Unit tests backend Rust / SQLite / Keyring
cargo test --manifest-path src-tauri/Cargo.toml
```

## Build Produksi

```bash
# Build web (TypeScript + Vite 8/Rolldown code-splitting)
npm run build

# Build desktop lengkap beserta installer (butuh alat packaging OS)
npm run build:desktop

# Build binary native desktop saja tanpa bundler (.deb/.rpm/.AppImage)
npm run build:desktop:binary

# Inisialisasi & build APK Android (Tauri v2 + Rust, butuh Android SDK/NDK + Java 17)
npm run init:android
npm run build:android
```

Binary native hasil build tanpa bundler tersedia di:

```text
src-tauri/target/release/money-manager
```

## CI/CD & Rilis Multi-Platform (Windows, Linux, Android)

Repositori menyediakan dua workflow GitHub Actions:

1. **CI** ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)): berjalan otomatis pada push & pull request ke `main` untuk menjalankan `npm test`, `npm run build`, dan `cargo test`.
2. **Release Apps (Windows, Linux, Android)** ([`.github/workflows/release-desktop.yml`](.github/workflows/release-desktop.yml)): membangun **Linux** (`.AppImage`/`.deb`), **Windows** (`.msi`/`.exe`), dan **Android** (`.apk` Universal ARM64/ARMv7) menggunakan **Tauri v2 + Rust** lalu mengunggahnya ke GitHub Release (otomatis `pre-release` untuk tag yang mengandung `-` seperti `v0.1.0-alpha.1`).

### GitHub Secrets yang Dibutuhkan

Atur secrets berikut di **Settings → Secrets and variables → Actions** sebelum menjalankan rilis desktop:

- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_ANON_KEY`
- `VITE_AUTH_REDIRECT_URL`

### Memicu Rilis Baru

1. Pastikan versi di `package.json`, `src-tauri/Cargo.toml`, dan `src-tauri/tauri.conf.json` sudah diperbarui.
2. Buat dan push tag versi (contoh untuk `0.1.0`):

```bash
git tag v0.1.0
git push origin v0.1.0
```

Atau jalankan workflow **Release Desktop** secara manual melalui tab **Actions** (`workflow_dispatch`).
