import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Eye, EyeOff, LoaderCircle, MailCheck } from "lucide-react";
import { AuthLayout } from "./AuthLayout";
import { useAuth } from "../../lib/authContext";
import { loginSchema, type LoginFormValues } from "../../lib/authSchemas";
import { navigate } from "../../lib/router";

export function LoginPage() {
  const { signIn, resendVerification } = useAuth();
  const [showPassword, setShowPassword] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [needsVerificationEmail, setNeedsVerificationEmail] = useState<
    string | null
  >(null);
  const [resendState, setResendState] = useState<{
    loading: boolean;
    message: string | null;
    error: string | null;
  }>({ loading: false, message: null, error: null });

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: "", password: "" },
  });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    setResendState({ loading: false, message: null, error: null });
    setNeedsVerificationEmail(null);

    const result = await signIn(values.email, values.password);
    if (!result.ok) {
      setFormError(result.error ?? "Gagal masuk. Silakan coba lagi.");
      if (result.needsVerification) {
        setNeedsVerificationEmail(values.email.trim());
      }
    }
  });

  async function handleResend() {
    if (!needsVerificationEmail) return;
    setResendState({ loading: true, message: null, error: null });
    const result = await resendVerification(needsVerificationEmail);
    if (result.ok) {
      setResendState({
        loading: false,
        message: `Email verifikasi baru telah dikirim ke ${needsVerificationEmail}.`,
        error: null,
      });
    } else {
      setResendState({
        loading: false,
        message: null,
        error: result.error ?? "Gagal mengirim ulang email verifikasi.",
      });
    }
  }

  return (
    <AuthLayout
      title="Masuk ke Arca"
      subtitle="Gunakan email dan password terdaftar untuk melanjutkan."
      footer={
        <>
          <button
            type="button"
            className="auth-link-button"
            onClick={() => navigate("/forgot-password")}
          >
            Lupa password?
          </button>
          <p className="auth-footer-meta">
            Belum punya akun?{" "}
            <button
              type="button"
              className="auth-link-button auth-link-button--strong"
              onClick={() => navigate("/register")}
            >
              Buat akun
            </button>
          </p>
        </>
      }
    >
      <form className="auth-form" onSubmit={onSubmit} noValidate>
        {formError && (
          <div className="auth-alert auth-alert--error" role="alert">
            <span>{formError}</span>
          </div>
        )}

        {needsVerificationEmail && (
          <div className="auth-verification-callout">
            <div className="auth-verification-copy">
              <MailCheck size={17} aria-hidden="true" />
              <span>
                Belum menerima tautan verifikasi untuk{" "}
                <strong>{needsVerificationEmail}</strong>?
              </span>
            </div>
            <button
              type="button"
              className="auth-secondary-button"
              disabled={resendState.loading}
              onClick={handleResend}
            >
              {resendState.loading
                ? "Mengirim..."
                : "Kirim ulang email verifikasi"}
            </button>
            {resendState.message && (
              <p className="auth-helper auth-helper--success" role="status">
                {resendState.message}
              </p>
            )}
            {resendState.error && (
              <p className="auth-field-error" role="alert">
                {resendState.error}
              </p>
            )}
          </div>
        )}

        <div className="form-field">
          <label htmlFor="login-email">Email</label>
          <input
            id="login-email"
            type="email"
            autoComplete="email"
            placeholder="nama@domain.com"
            aria-invalid={Boolean(errors.email)}
            aria-describedby={errors.email ? "login-email-error" : undefined}
            {...register("email")}
          />
          {errors.email && (
            <p className="auth-field-error" id="login-email-error" role="alert">
              {errors.email.message}
            </p>
          )}
        </div>

        <div className="form-field">
          <label htmlFor="login-password">Password</label>
          <div className="password-input-wrap">
            <input
              id="login-password"
              type={showPassword ? "text" : "password"}
              autoComplete="current-password"
              placeholder="Masukkan password"
              aria-invalid={Boolean(errors.password)}
              aria-describedby={
                errors.password ? "login-password-error" : undefined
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
              id="login-password-error"
              role="alert"
            >
              {errors.password.message}
            </p>
          )}
        </div>

        <button className="submit-button auth-submit" type="submit" disabled={isSubmitting}>
          {isSubmitting ? (
            <>
              <LoaderCircle size={16} className="spin" aria-hidden="true" />
              <span>Memeriksa akun...</span>
            </>
          ) : (
            "Masuk"
          )}
        </button>
      </form>
    </AuthLayout>
  );
}
