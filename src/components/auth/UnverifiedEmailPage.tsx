import { useState } from "react";
import { LogOut, MailCheck, RefreshCw } from "lucide-react";
import { AuthLayout } from "./AuthLayout";
import { useAuth } from "../../lib/authContext";

export function UnverifiedEmailPage() {
  const {
    user,
    pendingVerificationEmail,
    resendVerification,
    checkVerificationStatus,
    signOut,
  } = useAuth();
  const [feedback, setFeedback] = useState<{
    tone: "success" | "error";
    text: string;
  } | null>(null);
  const [resending, setResending] = useState(false);
  const [checking, setChecking] = useState(false);

  const email = user?.email ?? pendingVerificationEmail ?? "";

  async function handleResend() {
    if (!email) return;
    setResending(true);
    setFeedback(null);
    const result = await resendVerification(email);
    setResending(false);
    if (result.ok) {
      setFeedback({
        tone: "success",
        text: `Tautan verifikasi baru telah dikirim ke ${email}.`,
      });
    } else {
      setFeedback({
        tone: "error",
        text: result.error ?? "Gagal mengirim ulang email verifikasi.",
      });
    }
  }

  async function handleCheck() {
    setChecking(true);
    setFeedback(null);
    const result = await checkVerificationStatus();
    setChecking(false);
    if (!result.ok) {
      setFeedback({
        tone: "error",
        text:
          result.error ??
          "Status verifikasi belum berubah. Silakan cek kotak masuk Anda.",
      });
    }
  }

  return (
    <AuthLayout
      title="Email belum diverifikasi"
      subtitle="Akses ke dashboard dan data keuangan dibuka setelah email terverifikasi."
    >
      <div className="auth-state-card">
        <span className="auth-state-icon" aria-hidden="true">
          <MailCheck size={24} />
        </span>
        <p className="auth-state-copy">
          Silakan buka tautan verifikasi yang kami kirim ke{" "}
          <strong>{email || "alamat email Anda"}</strong>.
        </p>

        {feedback && (
          <div
            className={`auth-alert auth-alert--${feedback.tone}`}
            role={feedback.tone === "error" ? "alert" : "status"}
          >
            <span>{feedback.text}</span>
          </div>
        )}

        <div className="auth-action-stack">
          <button
            type="button"
            className="submit-button auth-submit"
            disabled={checking}
            onClick={handleCheck}
          >
            <RefreshCw size={16} className={checking ? "spin" : ""} aria-hidden="true" />
            <span>
              {checking
                ? "Memeriksa status..."
                : "Saya sudah verifikasi, periksa lagi"}
            </span>
          </button>
          <button
            type="button"
            className="auth-secondary-button auth-secondary-button--full"
            disabled={resending || !email}
            onClick={handleResend}
          >
            {resending ? "Mengirim ulang..." : "Kirim ulang email verifikasi"}
          </button>
          <button
            type="button"
            className="auth-link-button auth-link-center"
            onClick={() => void signOut()}
          >
            <LogOut size={15} aria-hidden="true" />
            <span>Keluar</span>
          </button>
        </div>
      </div>
    </AuthLayout>
  );
}
