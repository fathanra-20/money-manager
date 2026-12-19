import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Eye, EyeOff, KeyRound, LoaderCircle } from "lucide-react";
import { AuthLayout } from "./AuthLayout";
import { useAuth } from "../../lib/authContext";
import {
  resetPasswordSchema,
  type ResetPasswordFormValues,
} from "../../lib/authSchemas";
import { navigate } from "../../lib/router";

export function ResetPasswordPage() {
  const { status, session, completePasswordReset } = useAuth();
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const canReset =
    status === "recovery" ||
    (status === "authenticated" && Boolean(session?.user));

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ResetPasswordFormValues>({
    resolver: zodResolver(resetPasswordSchema),
    defaultValues: { password: "", confirmPassword: "" },
  });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    const result = await completePasswordReset(values.password);
    if (!result.ok) {
      setFormError(result.error ?? "Gagal memperbarui password.");
    }
  });

  if (!canReset) {
    return (
      <AuthLayout
        title="Tautan reset tidak valid"
        subtitle="Tautan pemulihan tidak ditemukan atau sudah kedaluwarsa."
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
            <KeyRound size={24} />
          </span>
          <p className="auth-state-copy">
            Silakan minta tautan reset password baru melalui email untuk
            mengatur ulang kata sandi akun Anda.
          </p>
          <button
            type="button"
            className="submit-button auth-submit"
            onClick={() => navigate("/forgot-password")}
          >
            Minta tautan reset baru
          </button>
        </div>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      title="Buat password baru"
      subtitle="Pilih password kuat minimal 8 karakter untuk mengamankan akun Anda."
    >
      <form className="auth-form" onSubmit={onSubmit} noValidate>
        {formError && (
          <div className="auth-alert auth-alert--error" role="alert">
            <span>{formError}</span>
          </div>
        )}

        <div className="form-field">
          <label htmlFor="reset-password">Password baru</label>
          <div className="password-input-wrap">
            <input
              id="reset-password"
              type={showPassword ? "text" : "password"}
              autoComplete="new-password"
              placeholder="Minimal 8 karakter"
              aria-invalid={Boolean(errors.password)}
              aria-describedby={
                errors.password ? "reset-password-error" : undefined
              }
              {...register("password")}
            />
            <button
              type="button"
              className="password-toggle"
              aria-label={
                showPassword
                  ? "Sembunyikan password baru"
                  : "Tampilkan password baru"
              }
              onClick={() => setShowPassword((current) => !current)}
            >
              {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
            </button>
          </div>
          {errors.password && (
            <p
              className="auth-field-error"
              id="reset-password-error"
              role="alert"
            >
              {errors.password.message}
            </p>
          )}
        </div>

        <div className="form-field">
          <label htmlFor="reset-confirm-password">
            Konfirmasi password baru
          </label>
          <div className="password-input-wrap">
            <input
              id="reset-confirm-password"
              type={showConfirmPassword ? "text" : "password"}
              autoComplete="new-password"
              placeholder="Ulangi password baru"
              aria-invalid={Boolean(errors.confirmPassword)}
              aria-describedby={
                errors.confirmPassword ? "reset-confirm-error" : undefined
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
              id="reset-confirm-error"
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
              <span>Menyimpan password...</span>
            </>
          ) : (
            "Simpan password baru"
          )}
        </button>
      </form>
    </AuthLayout>
  );
}
