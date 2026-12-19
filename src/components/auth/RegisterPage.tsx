import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Eye, EyeOff, LoaderCircle, MailCheck } from "lucide-react";
import { AuthLayout } from "./AuthLayout";
import { useAuth } from "../../lib/authContext";
import {
  registerSchema,
  type RegisterFormValues,
} from "../../lib/authSchemas";
import { navigate } from "../../lib/router";

export function RegisterPage() {
  const { signUp, resendVerification } = useAuth();
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [submittedEmail, setSubmittedEmail] = useState<string | null>(null);
  const [resendFeedback, setResendFeedback] = useState<{
    loading: boolean;
    message: string | null;
    error: string | null;
  }>({ loading: false, message: null, error: null });

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<RegisterFormValues>({
    resolver: zodResolver(registerSchema),
    defaultValues: {
      fullName: "",
      email: "",
      password: "",
      confirmPassword: "",
    },
  });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    const result = await signUp({
      fullName: values.fullName,
      email: values.email,
      password: values.password,
    });

    if (!result.ok) {
      setFormError(result.error ?? "Gagal mendaftarkan akun.");
      return;
    }

    if (result.requiresEmailVerification) {
      setSubmittedEmail(values.email.trim());
    }
  });

  async function handleResend() {
    if (!submittedEmail) return;
    setResendFeedback({ loading: true, message: null, error: null });
    const result = await resendVerification(submittedEmail);
    if (result.ok) {
      setResendFeedback({
        loading: false,
        message: "Tautan verifikasi baru berhasil dikirim ulang.",
        error: null,
      });
    } else {
      setResendFeedback({
        loading: false,
        message: null,
        error: result.error ?? "Gagal mengirim ulang email verifikasi.",
      });
    }
  }

  if (submittedEmail) {
    return (
      <AuthLayout
        title="Verifikasi email Anda"
        subtitle="Satu langkah lagi sebelum Anda dapat masuk ke dashboard."
        footer={
          <p className="auth-footer-meta">
            Sudah selesai verifikasi?{" "}
            <button
              type="button"
              className="auth-link-button auth-link-button--strong"
              onClick={() => navigate("/login")}
            >
              Ke halaman masuk
            </button>
          </p>
        }
      >
        <div className="auth-state-card">
          <span className="auth-state-icon" aria-hidden="true">
            <MailCheck size={24} />
          </span>
          <p className="auth-state-copy">
            Kami telah mengirim tautan verifikasi ke{" "}
            <strong>{submittedEmail}</strong>. Buka tautan tersebut untuk
            mengaktifkan akun Anda sebelum masuk.
          </p>

          {resendFeedback.message && (
            <div className="auth-alert auth-alert--success" role="status">
              <span>{resendFeedback.message}</span>
            </div>
          )}
          {resendFeedback.error && (
            <div className="auth-alert auth-alert--error" role="alert">
              <span>{resendFeedback.error}</span>
            </div>
          )}

          <button
            type="button"
            className="auth-secondary-button auth-secondary-button--full"
            disabled={resendFeedback.loading}
            onClick={handleResend}
          >
            {resendFeedback.loading
              ? "Mengirim ulang..."
              : "Kirim ulang email verifikasi"}
          </button>
        </div>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      title="Buat akun Arca"
      subtitle="Daftar dengan email untuk menyimpan data keuangan Anda secara aman."
      footer={
        <p className="auth-footer-meta">
          Sudah punya akun?{" "}
          <button
            type="button"
            className="auth-link-button auth-link-button--strong"
            onClick={() => navigate("/login")}
          >
            Masuk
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
          <label htmlFor="register-name">Nama tampilan</label>
          <input
            id="register-name"
            type="text"
            autoComplete="name"
            placeholder="Contoh: Fathan Ramadhan"
            aria-invalid={Boolean(errors.fullName)}
            aria-describedby="register-name-helper"
            {...register("fullName")}
          />
          <p className="auth-helper" id="register-name-helper">
            Opsional — email digunakan bila nama dikosongkan.
          </p>
          {errors.fullName && (
            <p className="auth-field-error" role="alert">
              {errors.fullName.message}
            </p>
          )}
        </div>

        <div className="form-field">
          <label htmlFor="register-email">Email</label>
          <input
            id="register-email"
            type="email"
            autoComplete="email"
            placeholder="nama@domain.com"
            aria-invalid={Boolean(errors.email)}
            aria-describedby={errors.email ? "register-email-error" : undefined}
            {...register("email")}
          />
          {errors.email && (
            <p
              className="auth-field-error"
              id="register-email-error"
              role="alert"
            >
              {errors.email.message}
            </p>
          )}
        </div>

        <div className="form-field">
          <label htmlFor="register-password">Password</label>
          <div className="password-input-wrap">
            <input
              id="register-password"
              type={showPassword ? "text" : "password"}
              autoComplete="new-password"
              placeholder="Minimal 8 karakter"
              aria-invalid={Boolean(errors.password)}
              aria-describedby={
                errors.password ? "register-password-error" : undefined
              }
              {...register("password")}
            />
            <button
              type="button"
              className="password-toggle"
              aria-label={
                showPassword ? "Sembunyikan password" : "Tampilkan password"
              }
              onClick={() => setShowPassword((current) => !current)}
            >
              {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
            </button>
          </div>
          {errors.password && (
            <p
              className="auth-field-error"
              id="register-password-error"
              role="alert"
            >
              {errors.password.message}
            </p>
          )}
        </div>

        <div className="form-field">
          <label htmlFor="register-confirm-password">Konfirmasi password</label>
          <div className="password-input-wrap">
            <input
              id="register-confirm-password"
              type={showConfirmPassword ? "text" : "password"}
              autoComplete="new-password"
              placeholder="Ulangi password"
              aria-invalid={Boolean(errors.confirmPassword)}
              aria-describedby={
                errors.confirmPassword ? "register-confirm-error" : undefined
              }
              {...register("confirmPassword")}
            />
            <button
              type="button"
              className="password-toggle"
              aria-label={
                showConfirmPassword
                  ? "Sembunyikan konfirmasi password"
                  : "Tampilkan konfirmasi password"
              }
              onClick={() => setShowConfirmPassword((current) => !current)}
            >
              {showConfirmPassword ? <EyeOff size={17} /> : <Eye size={17} />}
            </button>
          </div>
          {errors.confirmPassword && (
            <p
              className="auth-field-error"
              id="register-confirm-error"
              role="alert"
            >
              {errors.confirmPassword.message}
            </p>
          )}
        </div>

        <button className="submit-button auth-submit" type="submit" disabled={isSubmitting}>
          {isSubmitting ? (
            <>
              <LoaderCircle size={16} className="spin" aria-hidden="true" />
              <span>Mendaftarkan akun...</span>
            </>
          ) : (
            "Daftar"
          )}
        </button>
      </form>
    </AuthLayout>
  );
}
