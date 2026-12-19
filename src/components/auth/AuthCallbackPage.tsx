import { useEffect } from "react";
import { LoaderCircle } from "lucide-react";
import { AuthLayout } from "./AuthLayout";
import { UnverifiedEmailPage } from "./UnverifiedEmailPage";
import { useAuth } from "../../lib/authContext";
import { navigate } from "../../lib/router";

export function AuthCallbackPage() {
  const { status } = useAuth();

  useEffect(() => {
    if (status === "recovery") {
      navigate("/reset-password", { replace: true });
    } else if (status === "authenticated") {
      navigate("/", { replace: true });
    } else if (status === "unauthenticated") {
      navigate("/login", { replace: true });
    }
  }, [status]);

  if (status === "unverified") {
    return <UnverifiedEmailPage />;
  }

  return (
    <AuthLayout
      title="Memverifikasi tautan..."
      subtitle="Mohon tunggu sebentar selagi kami menyelesaikan proses autentikasi."
    >
      <div className="auth-loading-inline" aria-busy="true">
        <LoaderCircle size={22} className="spin" aria-hidden="true" />
        <span>Memproses sesi Anda...</span>
      </div>
    </AuthLayout>
  );
}
