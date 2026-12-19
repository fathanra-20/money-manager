import { useEffect, useState } from "react";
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
  Radio,
  RefreshCw,
  UserRound,
} from "lucide-react";
import { useAuth } from "../../lib/authContext";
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
  conflicts,
  pendingOutboxCount,
  syncLabel,
  realtimeStatus,
  formatRupiah,
  onManualSync,
  onResolveConflict,
}: SettingsViewProps) {
  const { user, updateProfileName, changePassword } = useAuth();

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

  return (
    <div className="finance-view settings-view">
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
      </article>
    </div>
  );
}
