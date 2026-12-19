type AuthErrorLike = {
  message?: string;
  code?: string;
  status?: number;
};

export function isEmailNotConfirmedError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const err = error as AuthErrorLike;
  return (
    err.code === "email_not_confirmed" ||
    Boolean(err.message?.toLowerCase().includes("email not confirmed"))
  );
}

export function isTransientNetworkError(error: unknown): boolean {
  if (error instanceof TypeError) return true;
  if (!error || typeof error !== "object") return false;
  const message = String((error as AuthErrorLike).message ?? "").toLowerCase();
  return (
    message.includes("failed to fetch") ||
    message.includes("networkerror") ||
    message.includes("network request failed") ||
    message.includes("load failed")
  );
}

export function mapAuthErrorMessage(error: unknown): string {
  if (typeof error === "string") {
    return mapRawMessage(error, undefined);
  }
  if (!error || typeof error !== "object") {
    return "Terjadi kendala autentikasi. Silakan coba beberapa saat lagi.";
  }
  const err = error as AuthErrorLike;
  return mapRawMessage(err.message ?? "", err.code);
}

function mapRawMessage(rawMessage: string, code?: string): string {
  const lower = rawMessage.toLowerCase();
  const normalizedCode = code?.toLowerCase();

  if (
    normalizedCode === "invalid_credentials" ||
    lower.includes("invalid login credentials")
  ) {
    return "Email atau password tidak sesuai. Silakan periksa kembali.";
  }
  if (
    normalizedCode === "email_not_confirmed" ||
    lower.includes("email not confirmed")
  ) {
    return "Email Anda belum diverifikasi. Buka tautan verifikasi di kotak masuk sebelum masuk.";
  }
  if (
    normalizedCode === "user_already_exists" ||
    lower.includes("user already registered") ||
    lower.includes("already been registered")
  ) {
    return "Email ini sudah terdaftar. Silakan masuk atau gunakan menu lupa password.";
  }
  if (
    normalizedCode === "weak_password" ||
    lower.includes("password should be at least")
  ) {
    return "Password belum memenuhi syarat keamanan. Gunakan minimal 8 karakter.";
  }
  if (
    normalizedCode === "over_email_send_rate_limit" ||
    lower.includes("rate limit") ||
    lower.includes("too many requests")
  ) {
    return "Terlalu banyak permintaan email dalam waktu singkat. Tunggu beberapa saat sebelum mencoba lagi.";
  }
  if (
    normalizedCode === "otp_expired" ||
    lower.includes("expired") ||
    lower.includes("invalid token")
  ) {
    return "Tautan verifikasi atau reset password sudah tidak berlaku atau kedaluwarsa. Minta tautan baru.";
  }
  if (lower.includes("same password") || lower.includes("different from the old password")) {
    return "Password baru harus berbeda dari password sebelumnya.";
  }
  if (
    lower.includes("failed to fetch") ||
    lower.includes("networkerror") ||
    lower.includes("network request failed")
  ) {
    return "Tidak dapat terhubung ke server autentikasi. Periksa koneksi internet Anda.";
  }
  if (rawMessage.trim().length > 0) {
    return rawMessage;
  }
  return "Terjadi kendala autentikasi. Silakan coba beberapa saat lagi.";
}
