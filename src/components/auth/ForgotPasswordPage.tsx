import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { LoaderCircle, Mail } from "lucide-react";
import { AuthLayout } from "./AuthLayout";
import { useAuth } from "../../lib/authContext";
import {
  forgotPasswordSchema,
  type ForgotPasswordFormValues,
} from "../../lib/authSchemas";
import { navigate } from "../../lib/router";

export function ForgotPasswordPage() {
  const { requestPasswordReset } = useAuth();
  const [formError, setFormError] = useState<string | null>(null);
  const [sentEmail, setSentEmail] = useState<string | null>(null);
  const [resending, setResending] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ForgotPasswordFormValues>({
    resolver: zodResolver(forgotPasswordSchema),
    defaultValues: { email: "" },
  });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    const result = await requestPasswordReset(values.email);
    if (!result.ok) {
      setFormError(
        result.error ?? "Gagal mengirim email reset password. Silakan coba lagi.",
      );
      return;
    }
    setSentEmail(values.email.trim());
  });

  async function handleResend() {
    if (!sentEmail) return;
    setResending(true);
    setFormError(null);
    const result = await requestPasswordReset(sentEmail);
    setResending(false);
    if (!result.ok) {
      setFormError(result.error ?? "Gagal mengirim ulang tautan reset.");
    }
  }

  if (sentEmail) {
    return (
      <AuthLayout
        title="Periksa email Anda"
        subtitle="Tautan pemulihan password telah diproses."
        footer={
          <p className="auth-footer-meta">
            <button
              type="button"
              className="auth-link-button auth-link-button--strong"
              onClick={() => navigate("/login")}
            >
              Kembali ke halaman masuk
            </button>
          </p>
        }
      >
        <div className="auth-state-card">
          <span className="auth-state-icon" aria-hidden="true">
            <Mail size={24} />
          </span>
          <p className="auth-state-copy">
            Jika alamat <strong>{sentEmail}</strong> terdaftar di Arca, kami
            telah mengirimkan tautan untuk mengatur ulang password Anda.
          </p>
          {formError && (
            <div className="auth-alert auth-alert--error" role="alert">
              <span>{formError}</span>
            </div>
          )}
          <button
            type="button"
            className="auth-secondary-button auth-secondary-button--full"
            disabled={resending}
            onClick={handleResend}
          >
            {resending ? "Mengirim ulang..." : "Kirim ulang tautan reset"}
          </button>
        </div>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      title="Reset password"
      subtitle="Masukkan email akun Anda untuk menerima tautan reset password."
      footer={
        <p className="auth-footer-meta">
          Ingat password Anda?{" "}
          <button
            type="button"
            className="auth-link-button auth-link-button--strong"
            onClick={() => navigate("/login")}
          >
            Kembali masuk
          </button>
        </p>
      }
    >
      <form className="auth-form" onSubmit={onSubmit} noValidate>
        {formError && (
          <div className="auth-alert auth-alert--error" role="alert">
            <span>{formError}</span>
          </div>
        )}

        <div className="form-field">
          <label htmlFor="forgot-email">Email</label>
          <input
            id="forgot-email"
            type="email"
            autoComplete="email"
            placeholder="nama@domain.com"
            aria-invalid={Boolean(errors.email)}
            aria-describedby={errors.email ? "forgot-email-error" : undefined}
            {...register("email")}
          />
          {errors.email && (
            <p className="auth-field-error" id="forgot-email-error" role="alert">
              {errors.email.message}
            </p>
          )}
        </div>

        <button className="submit-button auth-submit" type="submit" disabled={isSubmitting}>
          {isSubmitting ? (
            <>
              <LoaderCircle size={16} className="spin" aria-hidden="true" />
              <span>Mengirim tautan...</span>
            </>
          ) : (
            "Kirim tautan reset"
          )}
        </button>
      </form>
    </AuthLayout>
  );
}
