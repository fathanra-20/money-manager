import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Eye,
  EyeOff,
  FileJson,
  FileSpreadsheet,
  KeyRound,
  LoaderCircle,
  Monitor,
  Moon,
  Radio,
  RefreshCw,
  Sun,
  Upload,
  UserRound,
} from "lucide-react";
import { useAuth } from "../../lib/authContext";
import { useTheme, type ThemePreference } from "../../lib/themeContext";
import {
  changePasswordSchema,
  updateProfileSchema,
  type ChangePasswordFormValues,
  type UpdateProfileFormValues,
} from "../../lib/authSchemas";
import {
  buildFullBackupJson,
  buildTransactionsCsv,
  saveExportFile,
} from "../../lib/exportService";
import {
  executeCsvTransactionsImport,
  executeJsonBackupImport,
  previewCsvTransactionsImport,
  previewJsonBackupImport,
  type CsvImportPreview,
  type JsonBackupPreview,
} from "../../lib/importService";
import type { RecurringRule } from "../../lib/recurringService";
import { isNativeApp } from "../../lib/localStore";
import type { RealtimeStatus } from "../../lib/realtimeSync";
import {
  getConflictEntityLabel,
  summarizeConflictPayload,
  type SyncConflictRecord,
  type SyncConflictResolution,
} from "../../lib/syncConflictService";
import { getCustomFullName, getUserDisplayName } from "../../lib/userProfile";
import type {
  LocalAccount,
  LocalBudget,
  LocalCategory,
} from "../../lib/localStore";
import type { DashboardTransaction } from "../../lib/financeService";

type SettingsViewProps = {
  accounts: LocalAccount[];
  categories: LocalCategory[];
  budgets: LocalBudget[];
  transactions: DashboardTransaction[];
  recurringRules?: RecurringRule[];
  conflicts: SyncConflictRecord[];
  pendingOutboxCount: number;
  syncLabel: string;
  realtimeStatus: RealtimeStatus;
  formatRupiah: (amount: number) => string;
  onManualSync: () => Promise<void>;
  onResolveConflict: (
    conflict: SyncConflictRecord,
    resolution: SyncConflictResolution,
  ) => Promise<void>;
  onImportComplete?: () => Promise<void>;
};

const REALTIME_LABELS: Record<RealtimeStatus, string> = {
  live: "Live",
  connecting: "Menghubungkan",
  offline: "Luring",
  disabled: "Nonaktif",
};

function todayStamp(): string {
  return new Date().toISOString().slice(0, 10);
}

export function SettingsView({
  accounts,
  categories,
  budgets,
  transactions,
  recurringRules,
  conflicts,
  pendingOutboxCount,
  syncLabel,
  realtimeStatus,
  formatRupiah,
  onManualSync,
  onResolveConflict,
  onImportComplete,
}: SettingsViewProps) {
  const { user, updateProfileName, changePassword } = useAuth();
  const { preference, resolvedTheme, setPreference } = useTheme();

  const [profileFeedback, setProfileFeedback] = useState<{
    tone: "success" | "error";
    text: string;
  } | null>(null);

  const [passwordFeedback, setPasswordFeedback] = useState<{
    tone: "success" | "error";
    text: string;
  } | null>(null);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const [isSyncing, setIsSyncing] = useState(false);
  const [syncFeedback, setSyncFeedback] = useState<{
    tone: "success" | "error";
    text: string;
  } | null>(null);

  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const [conflictError, setConflictError] = useState<string | null>(null);

  const [exportingFormat, setExportingFormat] = useState<"csv" | "json" | null>(
    null,
  );
  const [exportFeedback, setExportFeedback] = useState<{
    tone: "success" | "error";
    text: string;
  } | null>(null);

  const csvFileInputRef = useRef<HTMLInputElement>(null);
  const jsonFileInputRef = useRef<HTMLInputElement>(null);
  const [fallbackAccountId, setFallbackAccountId] = useState(
    accounts[0]?.id ?? "",
  );
  const [csvPreview, setCsvPreview] = useState<CsvImportPreview | null>(null);
  const [jsonPreview, setJsonPreview] = useState<JsonBackupPreview | null>(null);
  const [isImporting, setIsImporting] = useState(false);
  const [importFeedback, setImportFeedback] = useState<{
    tone: "success" | "error";
    text: string;
  } | null>(null);

  useEffect(() => {
    if (
      accounts.length > 0 &&
      !accounts.some((account) => account.id === fallbackAccountId)
    ) {
      setFallbackAccountId(accounts[0].id);
    }
  }, [accounts, fallbackAccountId]);

  const profileForm = useForm<UpdateProfileFormValues>({
    resolver: zodResolver(updateProfileSchema),
    defaultValues: {
      fullName: getCustomFullName(user) ?? "",
    },
  });

  const passwordForm = useForm<ChangePasswordFormValues>({
    resolver: zodResolver(changePasswordSchema),
    defaultValues: {
      newPassword: "",
      confirmPassword: "",
    },
  });

  useEffect(() => {
    profileForm.reset({
      fullName: getCustomFullName(user) ?? "",
    });
  }, [user, profileForm]);

  const handleSaveProfile = profileForm.handleSubmit(async (values) => {
    setProfileFeedback(null);
    const result = await updateProfileName(values.fullName);
    if (!result.ok) {
      setProfileFeedback({
        tone: "error",
        text: result.error ?? "Gagal memperbarui nama tampilan.",
      });
      return;
    }
    setProfileFeedback({
      tone: "success",
      text: values.fullName.trim()
        ? "Nama tampilan berhasil diperbarui."
        : "Nama tampilan dikosongkan. Email akan digunakan sebagai fallback.",
    });
  });

  const handleChangePassword = passwordForm.handleSubmit(async (values) => {
    setPasswordFeedback(null);
    const result = await changePassword(values.newPassword);
    if (!result.ok) {
      setPasswordFeedback({
        tone: "error",
        text: result.error ?? "Gagal memperbarui password.",
      });
      return;
    }
    passwordForm.reset({ newPassword: "", confirmPassword: "" });
    setPasswordFeedback({
      tone: "success",
      text: "Password akun berhasil diperbarui.",
    });
  });

  async function handleSyncClick() {
    setIsSyncing(true);
    setSyncFeedback(null);
    try {
      await onManualSync();
      setSyncFeedback({
        tone: "success",
        text: "Data berhasil disinkronkan dengan server.",
      });
    } catch (error) {
      setSyncFeedback({
        tone: "error",
        text:
          error instanceof Error ? error.message : "Gagal menyinkronkan data.",
      });
    } finally {
      setIsSyncing(false);
    }
  }

  async function handleConflictAction(
    conflict: SyncConflictRecord,
    resolution: SyncConflictResolution,
  ) {
    setResolvingId(conflict.id);
    setConflictError(null);
    try {
      await onResolveConflict(conflict, resolution);
    } catch (error) {
      setConflictError(
        error instanceof Error
          ? error.message
          : "Gagal menyelesaikan konflik sinkronisasi.",
      );
    } finally {
      setResolvingId(null);
    }
  }

  async function handleExportCsv() {
    setExportingFormat("csv");
    setExportFeedback(null);
    try {
      const fileName = `arca-transaksi-${todayStamp()}.csv`;
      const csv = buildTransactionsCsv(transactions);
      const result = await saveExportFile(
        fileName,
        "text/csv;charset=utf-8",
        csv,
      );
      setExportFeedback({
        tone: "success",
        text:
          result.mode === "native" && result.savedPath
            ? `Laporan CSV tersimpan di ${result.savedPath}`
            : `Berkas ${result.fileName} berhasil diekspor.`,
      });
    } catch (error) {
      setExportFeedback({
        tone: "error",
        text: error instanceof Error ? error.message : "Gagal mengekspor CSV.",
      });
    } finally {
      setExportingFormat(null);
    }
  }

  async function handleExportJson() {
    setExportingFormat("json");
    setExportFeedback(null);
    try {
      const fileName = `arca-cadangan-${todayStamp()}.json`;
      const json = buildFullBackupJson({
        userEmail: user?.email ?? "",
        displayName: getUserDisplayName(user),
        accounts,
        categories,
        budgets,
        transactions,
        recurringRules:
          recurringRules && recurringRules.length > 0
            ? recurringRules
            : undefined,
      });
      const result = await saveExportFile(
        fileName,
        "application/json;charset=utf-8",
        json,
      );
      setExportFeedback({
        tone: "success",
        text:
          result.mode === "native" && result.savedPath
            ? `Cadangan JSON tersimpan di ${result.savedPath}`
            : `Berkas ${result.fileName} berhasil diekspor.`,
      });
    } catch (error) {
      setExportFeedback({
        tone: "error",
        text:
          error instanceof Error ? error.message : "Gagal mengekspor cadangan JSON.",
      });
    } finally {
      setExportingFormat(null);
    }
  }

  async function handleCsvFileSelected(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    setImportFeedback(null);
    setJsonPreview(null);
    try {
      const text = await file.text();
      const preview = previewCsvTransactionsImport(text, {
        accounts,
        categories,
        existingTransactions: transactions,
        fallbackAccountId: fallbackAccountId || accounts[0]?.id,
      });
      if (!preview.ok) {
        setCsvPreview(null);
        setImportFeedback({
          tone: "error",
          text: preview.error ?? "Berkas CSV tidak valid.",
        });
        return;
      }
      setCsvPreview(preview);
    } catch {
      setCsvPreview(null);
      setImportFeedback({
        tone: "error",
        text: "Gagal membaca berkas CSV.",
      });
    }
  }

  async function handleJsonFileSelected(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    setImportFeedback(null);
    setCsvPreview(null);
    try {
      const text = await file.text();
      const preview = previewJsonBackupImport(text, {
        accounts,
        categories,
        budgets,
        transactions,
        recurringRules: recurringRules ?? [],
      });
      if (!preview.ok) {
        setJsonPreview(null);
        setImportFeedback({
          tone: "error",
          text: preview.error ?? "Cadangan JSON tidak valid.",
        });
        return;
      }
      setJsonPreview(preview);
    } catch {
      setJsonPreview(null);
      setImportFeedback({
        tone: "error",
        text: "Gagal membaca berkas JSON.",
      });
    }
  }

  async function handleConfirmCsvImport() {
    if (!csvPreview || csvPreview.readyCount === 0) return;
    setIsImporting(true);
    setImportFeedback(null);
    try {
      const result = await executeCsvTransactionsImport(csvPreview, {
        accounts,
        categories,
      });
      setCsvPreview(null);
      await onImportComplete?.();
      setImportFeedback({
        tone: result.failedCount > 0 && result.importedCount === 0 ? "error" : "success",
        text: `Impor CSV selesai: ${result.importedCount} transaksi ditambahkan, ${csvPreview.duplicateCount} duplikat dilewati, ${result.failedCount} gagal.`,
      });
    } catch (error) {
      setImportFeedback({
        tone: "error",
        text: error instanceof Error ? error.message : "Gagal mengimpor CSV.",
      });
    } finally {
      setIsImporting(false);
    }
  }

  async function handleConfirmJsonImport() {
    if (!jsonPreview || !jsonPreview.readyTotal) return;
    if (!user?.id) {
      setImportFeedback({
        tone: "error",
        text: "Sesi pengguna tidak ditemukan.",
      });
      return;
    }
    setIsImporting(true);
    setImportFeedback(null);
    try {
      const result = await executeJsonBackupImport(jsonPreview, {
        userId: user.id,
        accounts,
        categories,
        budgets,
        transactions,
        recurringRules: recurringRules ?? [],
      });
      setJsonPreview(null);
      await onImportComplete?.();
      setImportFeedback({
        tone: "success",
        text: `Pemulihan JSON selesai: ${result.accountsCreated} dompet, ${result.categoriesCreated} kategori, ${result.budgetsCreated} anggaran, ${result.transactionsCreated} transaksi, ${result.recurringCreated} jadwal berulang dipulihkan (${result.skippedDuplicates} duplikat dilewati).`,
      });
    } catch (error) {
      setImportFeedback({
        tone: "error",
        text:
          error instanceof Error ? error.message : "Gagal memulihkan cadangan JSON.",
      });
    } finally {
      setIsImporting(false);
    }
  }

  const invalidCsvRows =
    csvPreview?.rows.filter((row) => row.status === "invalid").slice(0, 5) ?? [];

  return (
    <div className="finance-view settings-view">
      <article className="panel settings-card settings-theme-card">
        <div className="settings-card-head settings-card-head--split">
          <div className="settings-card-head-main">
            <span className="settings-icon" aria-hidden="true">
              {resolvedTheme === "dark" ? <Moon size={18} /> : <Sun size={18} />}
            </span>
            <div>
              <h2>Tampilan & Tema</h2>
              <p>
                Pilih suasana Alabaster (terang), Obsidian (gelap), atau ikuti
                preferensi sistem perangkat Anda.
              </p>
            </div>
          </div>

          <div
            className="segmented-tabs theme-segmented"
            role="radiogroup"
            aria-label="Pilihan tema tampilan"
          >
            {(
              [
                { key: "light", label: "Terang", Icon: Sun },
                { key: "dark", label: "Gelap", Icon: Moon },
                { key: "system", label: "Ikuti sistem", Icon: Monitor },
              ] as ReadonlyArray<{
                key: ThemePreference;
                label: string;
                Icon: typeof Sun;
              }>
            ).map(({ key, label, Icon }) => {
              const selected = preference === key;
              return (
                <button
                  key={key}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  className={
                    selected
                      ? "segmented-tab segmented-tab--active theme-seg-btn"
                      : "segmented-tab theme-seg-btn"
                  }
                  onClick={() => setPreference(key)}
                >
                  <Icon size={14} aria-hidden="true" />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </article>

      <div className="settings-grid">
        <article className="panel settings-card">
          <div className="settings-card-head">
            <span className="settings-icon" aria-hidden="true">
              <UserRound size={18} />
            </span>
            <div>
              <h2>Profil & Nama Tampilan</h2>
              <p>{user?.email ?? "Akun terverifikasi"}</p>
            </div>
          </div>

          <form
            className="settings-form"
            onSubmit={(event) => void handleSaveProfile(event)}
            noValidate
          >
            {profileFeedback && (
              <div
                className={`auth-alert auth-alert--${profileFeedback.tone}`}
                role={profileFeedback.tone === "error" ? "alert" : "status"}
              >
                <span>{profileFeedback.text}</span>
              </div>
            )}

            <div className="form-field">
              <label htmlFor="profile-full-name">Nama tampilan</label>
              <input
                id="profile-full-name"
                type="text"
                autoComplete="name"
                placeholder="Contoh: Fathan Ramadhan"
                aria-invalid={Boolean(profileForm.formState.errors.fullName)}
                {...profileForm.register("fullName")}
              />
              <p className="auth-helper">
                Kosongkan nama tampilan jika ingin menggunakan alamat email
                sebagai nama profil.
              </p>
              {profileForm.formState.errors.fullName && (
                <p className="auth-field-error" role="alert">
                  {profileForm.formState.errors.fullName.message}
                </p>
              )}
            </div>

            <button
              className="submit-button settings-submit"
              type="submit"
              disabled={profileForm.formState.isSubmitting}
            >
              {profileForm.formState.isSubmitting ? (
                <>
                  <LoaderCircle size={15} className="spin" aria-hidden="true" />
                  <span>Menyimpan...</span>
                </>
              ) : (
                "Simpan profil"
              )}
            </button>
          </form>
        </article>

        <article className="panel settings-card">
          <div className="settings-card-head">
            <span className="settings-icon" aria-hidden="true">
              <KeyRound size={18} />
            </span>
            <div>
              <h2>Keamanan & Password</h2>
              <p>Perbarui kata sandi akun Anda secara langsung.</p>
            </div>
          </div>

          <form
            className="settings-form"
            onSubmit={(event) => void handleChangePassword(event)}
            noValidate
          >
            {passwordFeedback && (
              <div
                className={`auth-alert auth-alert--${passwordFeedback.tone}`}
                role={passwordFeedback.tone === "error" ? "alert" : "status"}
              >
                <span>{passwordFeedback.text}</span>
              </div>
            )}

            <div className="form-field">
              <label htmlFor="settings-new-password">Password baru</label>
              <div className="password-input-wrap">
                <input
                  id="settings-new-password"
                  type={showNewPassword ? "text" : "password"}
                  autoComplete="new-password"
                  placeholder="Minimal 8 karakter"
                  aria-invalid={Boolean(
                    passwordForm.formState.errors.newPassword,
                  )}
                  {...passwordForm.register("newPassword")}
                />
                <button
                  type="button"
                  className="password-toggle"
                  aria-label={
                    showNewPassword
                      ? "Sembunyikan password baru"
                      : "Tampilkan password baru"
                  }
                  onClick={() => setShowNewPassword((prev) => !prev)}
                >
                  {showNewPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
              {passwordForm.formState.errors.newPassword && (
                <p className="auth-field-error" role="alert">
                  {passwordForm.formState.errors.newPassword.message}
                </p>
              )}
            </div>

            <div className="form-field">
              <label htmlFor="settings-confirm-password">
                Konfirmasi password baru
              </label>
              <div className="password-input-wrap">
                <input
                  id="settings-confirm-password"
                  type={showConfirmPassword ? "text" : "password"}
                  autoComplete="new-password"
                  placeholder="Ulangi password baru"
                  aria-invalid={Boolean(
                    passwordForm.formState.errors.confirmPassword,
                  )}
                  {...passwordForm.register("confirmPassword")}
                />
                <button
                  type="button"
                  className="password-toggle"
                  aria-label={
                    showConfirmPassword
                      ? "Sembunyikan konfirmasi password"
                      : "Tampilkan konfirmasi password"
                  }
                  onClick={() => setShowConfirmPassword((prev) => !prev)}
                >
                  {showConfirmPassword ? (
                    <EyeOff size={16} />
                  ) : (
                    <Eye size={16} />
                  )}
                </button>
              </div>
              {passwordForm.formState.errors.confirmPassword && (
                <p className="auth-field-error" role="alert">
                  {passwordForm.formState.errors.confirmPassword.message}
                </p>
              )}
            </div>

            <button
              className="submit-button settings-submit"
              type="submit"
              disabled={passwordForm.formState.isSubmitting}
            >
              {passwordForm.formState.isSubmitting ? (
                <>
                  <LoaderCircle size={15} className="spin" aria-hidden="true" />
                  <span>Memperbarui...</span>
                </>
              ) : (
                "Perbarui password"
              )}
            </button>
          </form>
        </article>
      </div>

      <article className="panel settings-card">
        <div className="settings-card-head settings-card-head--split">
          <div className="settings-card-head-main">
            <span className="settings-icon" aria-hidden="true">
              <Radio size={18} />
            </span>
            <div>
              <h2>Sinkronisasi, Realtime & Konflik</h2>
              <p>Pantau koneksi live dan selesaikan perbedaan versi data.</p>
            </div>
          </div>
          <button
            type="button"
            className="auth-secondary-button"
            disabled={isSyncing}
            onClick={() => void handleSyncClick()}
          >
            <RefreshCw
              size={15}
              className={isSyncing ? "spin" : ""}
              aria-hidden="true"
            />
            <span>{isSyncing ? "Menyinkronkan..." : "Sinkronkan sekarang"}</span>
          </button>
        </div>

        <div className="sync-status-grid">
          <div className="summary-chip">
            <span>Mode penyimpanan</span>
            <strong>
              {isNativeApp() ? "Desktop (SQLite + Keyring)" : "Web Cloud"}
            </strong>
          </div>
          <div className="summary-chip">
            <span>Status sinkronisasi</span>
            <strong>{syncLabel}</strong>
          </div>
          <div className="summary-chip">
            <span>Realtime</span>
            <strong className={`rt-status rt-status--${realtimeStatus}`}>
              {REALTIME_LABELS[realtimeStatus]}
            </strong>
          </div>
          <div className="summary-chip">
            <span>Antrean lokal / Konflik</span>
            <strong>
              {pendingOutboxCount} perubahan · {conflicts.length} konflik
            </strong>
          </div>
        </div>

        {syncFeedback && (
          <div
            className={`auth-alert auth-alert--${syncFeedback.tone}`}
            role={syncFeedback.tone === "error" ? "alert" : "status"}
          >
            <span>{syncFeedback.text}</span>
          </div>
        )}

        {conflictError && (
          <div className="auth-alert auth-alert--error" role="alert">
            <span>{conflictError}</span>
          </div>
        )}

        <div className="conflicts-section">
          <h3>Konflik yang perlu ditinjau</h3>
          {conflicts.length === 0 ? (
            <div className="conflicts-empty">
              <CheckCircle2 size={18} aria-hidden="true" />
              <span>Tidak ada konflik sinkronisasi yang tertunda.</span>
            </div>
          ) : (
            <div className="conflicts-list">
              {conflicts.map((conflict) => {
                const localSummary = summarizeConflictPayload(
                  conflict.entity_type,
                  conflict.local_payload,
                  formatRupiah,
                );
                const remoteSummary = summarizeConflictPayload(
                  conflict.entity_type,
                  conflict.remote_payload,
                  formatRupiah,
                );
                const isBusy = resolvingId === conflict.id;

                return (
                  <div className="conflict-card" key={conflict.id}>
                    <div className="conflict-card-head">
                      <span className="meta-pill">
                        <AlertTriangle size={12} aria-hidden="true" />{" "}
                        {getConflictEntityLabel(conflict.entity_type)}
                      </span>
                      <span className="conflict-id">
                        ID: {conflict.entity_id.slice(0, 8)}
                      </span>
                    </div>

                    <div className="conflict-compare-grid">
                      <div className="conflict-side">
                        <span className="conflict-side-label">
                          Versi Lokal (v{localSummary.syncVersion})
                        </span>
                        <strong>{localSummary.title}</strong>
                        <p>{localSummary.subtitle}</p>
                        {localSummary.amountLabel && (
                          <strong className="conflict-amount">
                            {localSummary.amountLabel}
                          </strong>
                        )}
                      </div>
                      <div className="conflict-side conflict-side--remote">
                        <span className="conflict-side-label">
                          Versi Server (v{remoteSummary.syncVersion})
                        </span>
                        <strong>{remoteSummary.title}</strong>
                        <p>{remoteSummary.subtitle}</p>
                        {remoteSummary.amountLabel && (
                          <strong className="conflict-amount">
                            {remoteSummary.amountLabel}
                          </strong>
                        )}
                      </div>
                    </div>

                    <div className="conflict-actions">
                      <button
                        type="button"
                        className="auth-secondary-button"
                        disabled={isBusy}
                        onClick={() =>
                          void handleConflictAction(conflict, "local")
                        }
                      >
                        Gunakan versi lokal
                      </button>
                      <button
                        type="button"
                        className="submit-button conflict-resolve-primary"
                        disabled={isBusy}
                        onClick={() =>
                          void handleConflictAction(conflict, "remote")
                        }
                      >
                        {isBusy ? "Memproses..." : "Gunakan versi server"}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </article>

      <article className="panel settings-card">
        <div className="settings-card-head">
          <span className="settings-icon" aria-hidden="true">
            <Download size={18} />
          </span>
          <div>
            <h2>Ekspor & Cadangan Data</h2>
            <p>
              {accounts.length} dompet · {categories.length} kategori ·{" "}
              {budgets.length} anggaran · {transactions.length} transaksi aktif
            </p>
          </div>
        </div>

        {exportFeedback && (
          <div
            className={`auth-alert auth-alert--${exportFeedback.tone}`}
            role={exportFeedback.tone === "error" ? "alert" : "status"}
          >
            <span>{exportFeedback.text}</span>
          </div>
        )}

        <div className="export-actions">
          <button
            type="button"
            className="auth-secondary-button"
            disabled={exportingFormat !== null}
            onClick={() => void handleExportCsv()}
          >
            <FileSpreadsheet size={16} aria-hidden="true" />
            <span>
              {exportingFormat === "csv"
                ? "Menyiapkan CSV..."
                : "Ekspor Transaksi (CSV)"}
            </span>
          </button>
          <button
            type="button"
            className="submit-button settings-submit"
            disabled={exportingFormat !== null}
            onClick={() => void handleExportJson()}
          >
            <FileJson size={16} aria-hidden="true" />
            <span>
              {exportingFormat === "json"
                ? "Menyiapkan JSON..."
                : "Ekspor Cadangan Lengkap (JSON)"}
            </span>
          </button>
        </div>

        <div className="import-section">
          <h3>Impor & Pemulihan Data</h3>
          <p className="auth-helper">
            Pratinjau otomatis memeriksa duplikat dan kesalahan format sebelum
            data ditulis ke akun Anda.
          </p>

          {importFeedback && (
            <div
              className={`auth-alert auth-alert--${importFeedback.tone}`}
              role={importFeedback.tone === "error" ? "alert" : "status"}
            >
              <span>{importFeedback.text}</span>
            </div>
          )}

          <div className="import-controls">
            {accounts.length > 0 && (
              <label className="filter-select-field import-wallet-select">
                <span>Dompet default CSV</span>
                <select
                  aria-label="Dompet default impor CSV"
                  value={fallbackAccountId}
                  onChange={(event) => setFallbackAccountId(event.target.value)}
                >
                  {accounts.map((account) => (
                    <option key={account.id} value={account.id}>
                      {account.name}
                    </option>
                  ))}
                </select>
              </label>
            )}

            <input
              ref={csvFileInputRef}
              type="file"
              accept=".csv,text/csv"
              className="sr-only-input"
              aria-label="Pilih berkas CSV"
              onChange={(event) => void handleCsvFileSelected(event)}
            />
            <input
              ref={jsonFileInputRef}
              type="file"
              accept=".json,application/json"
              className="sr-only-input"
              aria-label="Pilih berkas JSON"
              onChange={(event) => void handleJsonFileSelected(event)}
            />

            <div className="import-buttons">
              <button
                type="button"
                className="auth-secondary-button"
                disabled={isImporting}
                onClick={() => csvFileInputRef.current?.click()}
              >
                <Upload size={15} aria-hidden="true" />
                <span>Impor Transaksi (CSV)</span>
              </button>
              <button
                type="button"
                className="auth-secondary-button"
                disabled={isImporting}
                onClick={() => jsonFileInputRef.current?.click()}
              >
                <Upload size={15} aria-hidden="true" />
                <span>Pulihkan Cadangan (JSON)</span>
              </button>
            </div>
          </div>

          {csvPreview && (
            <div className="import-preview-card" role="region" aria-label="Pratinjau impor CSV">
              <div className="import-preview-stats">
                <strong>Pratinjau Impor CSV ({csvPreview.totalRows} baris)</strong>
                <div className="import-preview-badges">
                  <span className="meta-pill status-pill--safe">
                    {csvPreview.readyCount} siap diimpor
                  </span>
                  <span className="meta-pill">
                    {csvPreview.duplicateCount} duplikat
                  </span>
                  {csvPreview.invalidCount > 0 && (
                    <span className="meta-pill status-pill--due">
                      {csvPreview.invalidCount} tidak valid
                    </span>
                  )}
                </div>
              </div>

              {invalidCsvRows.length > 0 && (
                <ul className="import-error-list">
                  {invalidCsvRows.map((row) => (
                    <li key={row.rowNumber}>{row.reason}</li>
                  ))}
                </ul>
              )}

              <div className="import-preview-actions">
                <button
                  type="button"
                  className="auth-secondary-button"
                  disabled={isImporting}
                  onClick={() => setCsvPreview(null)}
                >
                  Batal
                </button>
                <button
                  type="button"
                  className="submit-button conflict-resolve-primary"
                  disabled={isImporting || csvPreview.readyCount === 0}
                  onClick={() => void handleConfirmCsvImport()}
                >
                  {isImporting ? "Mengimpor..." : "Jalankan impor"}
                </button>
              </div>
            </div>
          )}

          {jsonPreview && jsonPreview.counts && (
            <div className="import-preview-card" role="region" aria-label="Pratinjau pemulihan JSON">
              <div className="import-preview-stats">
                <strong>
                  Pratinjau Cadangan JSON
                  {jsonPreview.exportedAt
                    ? ` (${jsonPreview.exportedAt.slice(0, 10)})`
                    : ""}
                </strong>
                <div className="import-preview-badges">
                  <span className="meta-pill status-pill--safe">
                    {jsonPreview.readyTotal ?? 0} item baru
                  </span>
                  <span className="meta-pill">
                    {jsonPreview.duplicateTotal ?? 0} duplikat dilewati
                  </span>
                </div>
              </div>

              <ul className="import-breakdown-list">
                <li>
                  Dompet: {jsonPreview.counts.accounts.ready} baru,{" "}
                  {jsonPreview.counts.accounts.duplicate} duplikat
                </li>
                <li>
                  Kategori: {jsonPreview.counts.categories.ready} baru,{" "}
                  {jsonPreview.counts.categories.duplicate} duplikat
                </li>
                <li>
                  Anggaran: {jsonPreview.counts.budgets.ready} baru,{" "}
                  {jsonPreview.counts.budgets.duplicate} duplikat
                </li>
                <li>
                  Transaksi: {jsonPreview.counts.transactions.ready} baru,{" "}
                  {jsonPreview.counts.transactions.duplicate} duplikat
                </li>
                <li>
                  Jadwal berulang: {jsonPreview.counts.recurringRules.ready} baru,{" "}
                  {jsonPreview.counts.recurringRules.duplicate} duplikat
                </li>
              </ul>

              <div className="import-preview-actions">
                <button
                  type="button"
                  className="auth-secondary-button"
                  disabled={isImporting}
                  onClick={() => setJsonPreview(null)}
                >
                  Batal
                </button>
                <button
                  type="button"
                  className="submit-button conflict-resolve-primary"
                  disabled={isImporting || (jsonPreview.readyTotal ?? 0) === 0}
                  onClick={() => void handleConfirmJsonImport()}
                >
                  {isImporting ? "Memulihkan..." : "Jalankan pemulihan"}
                </button>
              </div>
            </div>
          )}
        </div>
      </article>
    </div>
  );
}
