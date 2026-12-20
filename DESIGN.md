---
name: "Arca Liquid Glass"
description: "Sistem desain dual-tema (Alabaster & Obsidian Liquid Glass) untuk Arca, aplikasi pengelola keuangan pribadi lintas platform dalam Bahasa Indonesia."
---

## Overview

Arca adalah aplikasi pengelola keuangan pribadi lintas platform (Desktop/Web & Android) yang memadukan ketenangan editorial dengan kedalaman material **Liquid Glass** yang taktil. Antarmuka dirancang untuk menjaga keterbacaan angka finansial secara presisi di atas panel kaca semi-transparan yang membiaskan cahaya ambient lembut.

- **Kepribadian Merek:** Tenang, terukur, transparan, dan presisi.
- **Gaya Visual:** Liquid Glass berlapis (*layered translucent glass*) dengan *backdrop blur*, kilau spekular 1px pada tepi atas/dalam, bayangan menyebar yang halus, dan latar belakang *living ambient orbs* ber-saturasi rendah.
- **Bahasa & Konteks:** Seluruh salinan antarmuka (*UI copy*) wajib menggunakan Bahasa Indonesia yang ringkas, jelas, dan konsisten, dengan angka mata uang Rupiah berformat *tabular lining numbers*.

## Colors

Palet Arca mendukung dua tema penuh: **Alabaster Liquid Glass** (Light Mode) berbasis kanvas mutiara `#F4F6FA` dengan aksen **Cobalt Sapphire** (`#2352C4`), dan **Obsidian Liquid Glass** (Dark Mode) berbasis kanvas midnight slate `#090C12` dengan sorotan biru bercahaya (`#5B8CFF`).

- **Primary & Accent:** Cobalt Sapphire (`#2352C4`) menjadi jangkar identitas merek pada Light Mode, sementara Luminous Blue (`#5B8CFF`) menjaga kontras tautan dan status aktif pada Dark Mode.
- **Semantic Status:** Emerald untuk pemasukan dan status tersinkron/aman, Amber untuk peringatan mendekati batas anggaran atau konflik sinkronisasi, dan Coral/Red untuk pengeluaran berlebih, badge notifikasi, serta aksi destruktif.

```yaml
colors:
  cobalt-sapphire: "#2352C4"
  luminous-blue: "#5B8CFF"
  emerald-safe: "#10B981"
  emerald-deep: "#047857"
  amber-warn: "#F59E0B"
  amber-deep: "#B45309"
  coral-danger: "#EF4444"
  coral-deep: "#B91C1C"
  cyan-orb: "#67E8F9"
  indigo-orb: "#6366F1"
  light:
    primary: "#2352C4"
    on-primary: "#FFFFFF"
    primary-container: "#DBE1FF"
    on-primary-container: "#00174C"
    secondary: "#4F5D89"
    on-secondary: "#FFFFFF"
    secondary-container: "#EFF0F9"
    on-secondary-container: "#191C22"
    background: "#F4F6FA"
    on-background: "#191C22"
    surface: "#F4F6FA"
    surface-container-lowest: "#FFFFFF"
    surface-container-low: "#F8F9FD"
    surface-container: "#ECEDF7"
    surface-container-high: "#E6E8F1"
    surface-container-highest: "#E1E2EB"
    on-surface: "#191C22"
    on-surface-variant: "#434653"
    outline: "#747685"
    outline-variant: "#C4C6D6"
    hero-surface: "#111827"
    on-hero-surface: "#F9FAFB"
    error: "#BA1A1A"
    on-error: "#FFFFFF"
    error-container: "#FFDAD6"
    on-error-container: "#93000A"
    success: "#047857"
    on-success: "#FFFFFF"
    success-container: "#D1FAE5"
    on-success-container: "#065F46"
    warning: "#B45309"
    on-warning: "#FFFFFF"
    warning-container: "#FEF3C7"
    on-warning-container: "#78350F"
  dark:
    primary: "#5B8CFF"
    on-primary: "#001A4D"
    primary-container: "#2352C4"
    on-primary-container: "#DBE1FF"
    secondary: "#B7C5F7"
    on-secondary: "#202E58"
    secondary-container: "#1D2433"
    on-secondary-container: "#E1E2EB"
    background: "#090C12"
    on-background: "#F1F5F9"
    surface: "#090C12"
    surface-container-lowest: "#0D111A"
    surface-container-low: "#121722"
    surface-container: "#161C29"
    surface-container-high: "#1E2636"
    surface-container-highest: "#273042"
    on-surface: "#F1F5F9"
    on-surface-variant: "#A8B0C2"
    outline: "#64748B"
    outline-variant: "#283244"
    hero-surface: "#141B29"
    on-hero-surface: "#F8FAFC"
    error: "#F87171"
    on-error: "#450A0A"
    error-container: "#451216"
    on-error-container: "#FECACA"
    success: "#34D399"
    on-success: "#022C22"
    success-container: "#063729"
    on-success-container: "#A7F3D0"
    warning: "#FBBF24"
    on-warning: "#451A03"
    warning-container: "#3B2806"
    on-warning-container: "#FDE68A"
```

## Typography

Tipografi menggunakan estetika sans-serif Apple-native: **SF Pro Display** (*tracking* rapat `-0.025em`) untuk sapaan, judul halaman, dan angka saldo hero, serta **SF Pro Text** (dengan *fallback* **Inter** pada platform non-Apple) untuk label UI, navigasi, tabel, dan teks isi, ditambah **Source Code Pro** untuk label teknis. Seluruh angka mata uang, persentase, dan tanggal wajib menggunakan `tabular-nums` (`font-variant-numeric: tabular-nums lining-nums`), bobot tegas (`600–700`) untuk saldo utama, dan bobot bersih (`400–500`) untuk metadata sekunder.

```yaml
typography:
  display-lg:
    fontFamily: "SF Pro Display"
    fontSize: 38px
    fontWeight: 700
    lineHeight: 46px
    letterSpacing: -0.025em
  display-lg-mobile:
    fontFamily: "SF Pro Display"
    fontSize: 30px
    fontWeight: 700
    lineHeight: 36px
    letterSpacing: -0.025em
  headline-lg:
    fontFamily: "SF Pro Display"
    fontSize: 28px
    fontWeight: 700
    lineHeight: 34px
    letterSpacing: -0.025em
  headline-md:
    fontFamily: "SF Pro Display"
    fontSize: 22px
    fontWeight: 700
    lineHeight: 28px
    letterSpacing: -0.025em
  headline-sm:
    fontFamily: "SF Pro Display"
    fontSize: 18px
    fontWeight: 600
    lineHeight: 24px
    letterSpacing: -0.025em
  title-lg:
    fontFamily: "SF Pro Text"
    fontSize: 16px
    fontWeight: 600
    lineHeight: 22px
    letterSpacing: -0.1px
  title-md:
    fontFamily: "SF Pro Text"
    fontSize: 14px
    fontWeight: 600
    lineHeight: 20px
    letterSpacing: 0px
  body-lg:
    fontFamily: "SF Pro Text"
    fontSize: 15px
    fontWeight: 400
    lineHeight: 22px
    letterSpacing: 0px
  body-md:
    fontFamily: "SF Pro Text"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 20px
    letterSpacing: 0px
  body-sm:
    fontFamily: "SF Pro Text"
    fontSize: 12px
    fontWeight: 400
    lineHeight: 16px
    letterSpacing: 0.1px
  label-lg:
    fontFamily: "SF Pro Text"
    fontSize: 13px
    fontWeight: 600
    lineHeight: 18px
    letterSpacing: 0px
  label-md:
    fontFamily: "SF Pro Text"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: 0.1px
  label-sm:
    fontFamily: "SF Pro Text"
    fontSize: 12px
    fontWeight: 600
    lineHeight: 14px
    letterSpacing: 0.2px
  mono-sm:
    fontFamily: "Source Code Pro"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: 0px
```

## Layout & Spacing

Desktop (1440×900 & 1120×760) menggunakan *floating glass sidebar* di sisi kiri (lebar 248px) dengan kanvas konten utama ber-grid 12 kolom yang lega. Android Mobile (412×915) menggunakan tata letak 1 kolom (atau grid 2×2 untuk ringkasan KPI *Berulang*) dengan *floating liquid-glass capsule dock* di bagian bawah layar dan ruang aman bawah (*bottom safe padding*) agar daftar terakhir tidak tertutup dock.

```yaml
spacing:
  gutter-xs: 4px
  gutter-sm: 8px
  gutter-md: 12px
  gutter-base: 16px
  gutter-lg: 20px
  gutter-xl: 24px
  section: 32px
  page-margin: 24px
```

## Elevation & Depth

Hierarki visual dibangun melalui lapisan **Liquid Glass** berlapis (*glassmorphism taktil*), bukan garis batas padat yang kaku:

- **Living Backdrop:** Orb cahaya ambient ber-saturasi rendah (Cobalt Sapphire, Pale Cyan, Indigo/Emerald) ditempatkan di belakang kanvas dengan `blur(80px–110px)` sehingga panel kaca membiaskan warna lembut tanpa mengganggu keterbacaan angka.
- **Alabaster Glass (Light Mode):** Panel menggunakan `rgba(255, 255, 255, 0.68)` hingga `0.78` dengan `backdrop-filter: blur(24px) saturate(160%)`, tepi spekular atas `inset 0 1px 0 rgba(255,255,255,0.85)`, garis luar lembut `rgba(255,255,255,0.55)`, dan bayangan menyebar `0 12px 32px -8px rgba(15, 23, 42, 0.08)`.
- **Obsidian Glass (Dark Mode):** Panel menggunakan `rgba(20, 25, 36, 0.62)` hingga `0.74` dengan `backdrop-filter: blur(24px) saturate(150%)`, kilau spekular atas `inset 0 1px 0 rgba(255,255,255,0.14)`, garis luar lembut `rgba(255,255,255,0.08)`, dan bayangan dalam `0 16px 40px -10px rgba(0, 0, 0, 0.45)`.
- **Floating FAB Integrasi:** Tombol `+` pada dock kapsul Android menyatu alami ke dalam kaca dock tanpa cincin halo solid yang memotong efek frosted.

## Shapes

Bahasa bentuk mengandalkan sudut *squircle* yang lapang (20–28px) untuk kartu kaca, sidebar mengambang, dan modal, serta bentuk *full pill* untuk tombol utama, *segmented control*, badge status, dan dock navigasi Android.

```yaml
rounded:
  sm: 8px
  DEFAULT: 12px
  md: 16px
  lg: 20px
  xl: 24px
  2xl: 28px
  full: 9999px
```

## Motion & Micro-interaction

Gerakan bersifat cepat, halus, dan responsif. Umpan balik interaktif selesai dalam 120ms, sedangkan kemunculan modal atau popover meluncur dengan kurva deselerasi yang tenang. Seluruh animasi menghormati `prefers-reduced-motion` dan hanya menganimasikan `transform` serta `opacity`.

```yaml
motion:
  state-change:
    duration: 120ms
    delay: 0ms
    timingFunction: ease-out
  surface-enter:
    duration: 240ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
  surface-exit:
    duration: 160ms
    delay: 0ms
    timingFunction: cubic-bezier(0.3, 0, 1, 1)
```

## Voice & Content Strategy

- **Nada Suara:** Tenang, lugas, dan membantu (Bahasa Indonesia baku namun hangat). Hindari istilah campuran Inggris yang tidak perlu.
- **Kapitalisasi:** *Sentence case* untuk label, tombol, dan pesan status (`Simpan transaksi`, `Tinjau`, `Catat jatuh tempo`); *Title Case* hanya untuk nama merek `Arca` dan nama entitas/dompet (`BCA Utama`, `GoPay & QRIS Harian`).
- **Format Angka & Tanggal:** Rupiah selalu memakai format `Rp 83.431.000` (titik sebagai pemisah ribuan, spasi setelah `Rp`), pemasukan `+Rp 14.500.000`, pengeluaran `-Rp 785.000`, transfer `⇄ Rp 1.500.000`.
- **Ketertiban Informasi:** Satu strip peringatan ringkas di `Ringkasan` (`2 konflik sinkronisasi · 2 jadwal jatuh tempo`), tidak ada duplikasi tombol CTA primer pada halaman `Transaksi`, dan input jumlah nominal menggunakan placeholder `"0"` alih-alih nilai terisi.

## Components

Component implementations live as individual HTML sticker sheet files in
`components/`. Each file contains the canonical, styled HTML components with
`<!-- COMPONENT: name -->` comment markers. Read each file before use.

- **Badge** → `@components/badge.html` — `badge-numeric`, `badge-dot`
- **Button** → `@components/button.html` — `button-primary`, `button-icon`, `button-with-icon`
- **Card** → `@components/card.html` — `card-elevated`, `card-action`, `card-interactive`, `card-interactive-2`
- **Input Field** → `@components/input-field.html` — `input-field-text`, `input-field-icon`
- **Modal** → `@components/modal.html` — `modal-standard`, `modal-alert`, `modal-drawer`
- **Tabs** → `@components/tabs.html` — `tabs-horizontal`, `tabs-with-icon`
