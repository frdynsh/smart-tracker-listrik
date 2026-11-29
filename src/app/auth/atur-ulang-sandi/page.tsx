// src/app/atur-ulang-sandi/page.tsx
"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/lib/supabase/supabase";

const RESET_COOLDOWN_SECONDS = 60;
const RESET_COOLDOWN_STORAGE_KEY = "stl_reset_pwd_cooldown_until";

function mapResetError(message: string): string {
  const lower = message.toLowerCase();
  if (
    lower.includes("same password") ||
    lower.includes("different from the old")
  ) {
    return "Kata sandi baru tidak boleh sama dengan kata sandi sebelumnya.";
  }
  if (
    lower.includes("session") ||
    lower.includes("expired") ||
    lower.includes("invalid")
  ) {
    return "Tautan pemulihan sudah kedaluwarsa atau tidak valid. Silakan minta tautan baru.";
  }
  if (lower.includes("rate limit") || lower.includes("too many requests")) {
    return "Terlalu banyak permintaan pengiriman email. Silakan tunggu beberapa saat lagi.";
  }
  return message;
}

export default function AturUlangSandiPage() {
  const router = useRouter();
  const supabase = useMemo(() => createClient(), []);

  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);
  const [loading, setLoading] = useState(false);

  // Status pengecekan sesi awal agar UI tidak berkedip saat membuka tautan dari email
  const [checkingSession, setCheckingSession] = useState(true);
  const [sessionReady, setSessionReady] = useState(false);

  // State untuk meminta ulang tautan reset jika sesi kedaluwarsa (Cooldown 60 detik)
  const [resendEmail, setResendEmail] = useState("");
  const [cooldown, setCooldown] = useState(0);
  const [resending, setResending] = useState(false);
  const [resendMessage, setResendMessage] = useState("");

  const submittingRef = useRef(false);

  // Pulihkan sisa waktu cooldown dari localStorage
  useEffect(() => {
    try {
      const savedUntil = Number(
        window.localStorage.getItem(RESET_COOLDOWN_STORAGE_KEY) || "0",
      );
      const remaining = Math.ceil((savedUntil - Date.now()) / 1000);
      if (remaining > 0) {
        setCooldown(remaining);
      }
    } catch {}
  }, []);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setInterval(() => {
      setCooldown((prev) => {
        if (prev <= 1) {
          try {
            window.localStorage.removeItem(RESET_COOLDOWN_STORAGE_KEY);
          } catch {}
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldown]);

  const startCooldown = (seconds = RESET_COOLDOWN_SECONDS) => {
    setCooldown(seconds);
    try {
      window.localStorage.setItem(
        RESET_COOLDOWN_STORAGE_KEY,
        String(Date.now() + seconds * 1000),
      );
    } catch {}
  };

  useEffect(() => {
    let mounted = true;

    const initRecoverySession = async () => {
      const {
        data: { session },
      } = await supabase.auth.getSession();

      if (!mounted) return;
      if (session) {
        setSessionReady(true);
      }
      setCheckingSession(false);
    };

    initRecoverySession();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (!mounted) return;
      if (
        event === "PASSWORD_RECOVERY" ||
        event === "SIGNED_IN" ||
        Boolean(session)
      ) {
        setSessionReady(true);
        setCheckingSession(false);
      }
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, [supabase]);

  const handleUpdatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current || loading) return;

    setError("");

    if (!sessionReady) {
      setError(
        "Sesi pemulihan tidak ditemukan atau sudah kedaluwarsa. Silakan minta tautan baru.",
      );
      return;
    }

    if (password.length < 8) {
      setError("Kata sandi baru minimal 8 karakter.");
      return;
    }

    if (password !== confirmPassword) {
      setError("Konfirmasi kata sandi tidak cocok.");
      return;
    }

    submittingRef.current = true;
    setLoading(true);

    try {
      const { error: updateError } = await supabase.auth.updateUser({
        password,
      });

      if (updateError) {
        setError(mapResetError(updateError.message));
        return;
      }

      setSuccess(true);
      setTimeout(() => {
        router.refresh();
        router.push("/dashboard");
      }, 2000);
    } finally {
      submittingRef.current = false;
      setLoading(false);
    }
  };

  const handleRequestNewResetLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (cooldown > 0 || resending) return;

    const trimmedEmail = resendEmail.trim();
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!trimmedEmail || !emailRegex.test(trimmedEmail)) {
      setError("Masukkan alamat email yang valid untuk mengirim ulang tautan.");
      return;
    }

    setResending(true);
    setError("");
    setResendMessage("");

    try {
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(
        trimmedEmail,
        {
          redirectTo: `${window.location.origin}/atur-ulang-sandi`,
        },
      );

      if (resetError) {
        setError(mapResetError(resetError.message));
        if (resetError.message.toLowerCase().includes("rate limit")) {
          startCooldown(RESET_COOLDOWN_SECONDS);
        }
      } else {
        setResendMessage(
          "Tautan pemulihan kata sandi baru telah dikirim. Silakan cek kotak masuk email Anda.",
        );
        startCooldown(RESET_COOLDOWN_SECONDS);
      }
    } finally {
      setResending(false);
    }
  };

  return (
    <div className="min-h-dvh w-full overflow-x-hidden bg-surface text-on-surface flex flex-col justify-between selection:bg-primary-fixed selection:text-on-primary-fixed antialiased">
      {/* TOP HEADER */}
      <header className="fixed top-0 inset-x-0 w-full z-50 bg-surface/80 backdrop-blur-xl shadow-[0_1px_8px_rgba(0,0,0,0.04)]">
        <div className="h-14 sm:h-16 max-w-7xl mx-auto px-3.5 sm:px-6 md:px-8 flex items-center justify-between gap-2">
          <Link
            href="/masuk"
            className="flex items-center gap-1.5 text-on-surface-variant hover:text-on-surface transition-colors py-2 px-2.5 sm:px-3 rounded-lg hover:bg-surface-container-high text-sm font-semibold shrink-0"
          >
            <span className="material-symbols-outlined text-[20px]">
              arrow_back
            </span>
            <span className="hidden sm:inline whitespace-nowrap">
              Kembali ke Masuk
            </span>
          </Link>

          <Link href="/" className="flex items-center gap-2 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-primary flex items-center justify-center shrink-0">
              <span className="material-symbols-outlined text-on-primary text-[20px]">
                bolt
              </span>
            </div>
            <span className="font-bold text-base sm:text-lg text-on-surface tracking-tight truncate">
              Smart Tracker Listrik
            </span>
          </Link>

          <div className="w-9 sm:w-36 flex justify-end shrink-0" />
        </div>
      </header>

      {/* MAIN CARD */}
      <main className="w-full pt-16 sm:pt-20 flex-1 flex flex-col items-center justify-center px-3.5 sm:px-6 md:px-8 py-6 sm:py-10 bg-surface">
        <div className="w-full max-w-[440px] bg-surface-container-lowest rounded-2xl p-5 sm:p-8 shadow-sm border border-surface-dim flex flex-col">
          {checkingSession ? (
            /* TAMPILAN MEMVERIFIKASI TAUTAN PEMULIHAN (MENCEGAH FLICKER) */
            <div className="py-8 text-center flex flex-col items-center gap-3">
              <div className="w-12 h-12 rounded-2xl bg-primary-fixed text-primary flex items-center justify-center animate-pulse">
                <span className="material-symbols-outlined text-[24px]">
                  lock_reset
                </span>
              </div>
              <p className="text-sm font-semibold text-on-surface">
                Memverifikasi tautan pemulihan...
              </p>
              <p className="text-xs text-on-surface-variant">
                Mohon tunggu sebentar.
              </p>
            </div>
          ) : (
            <>
              <div className="mb-6 text-center">
                <h1 className="font-bold text-2xl sm:text-[28px] leading-tight sm:leading-[36px] text-on-surface tracking-tight">
                  {sessionReady
                    ? "Buat Kata Sandi Baru"
                    : "Kirim Ulang Tautan Sandi"}
                </h1>
                <p className="text-sm sm:text-base text-on-surface-variant mt-1.5">
                  {sessionReady
                    ? "Masukkan kata sandi baru untuk mengamankan akun pemantauan Anda."
                    : "Tautan pemulihan kedaluwarsa atau belum dibuka dari email."}
                </p>
              </div>

              {success ? (
                <div className="p-4 rounded-xl bg-[#EFF6FF] border border-[#BFDBFE] flex items-start gap-3">
                  <span className="material-symbols-outlined text-primary-container text-[22px] shrink-0 mt-0.5">
                    check_circle
                  </span>
                  <div className="text-xs sm:text-sm text-on-surface leading-relaxed">
                    <strong>Kata sandi berhasil diperbarui!</strong> Mengalihkan
                    ke dashboard...
                  </div>
                </div>
              ) : (
                <div className="flex flex-col gap-4 sm:gap-5">
                  {error && (
                    <div
                      role="alert"
                      className="p-3.5 rounded-xl bg-error-container/60 border border-error/20 flex items-start gap-2.5"
                    >
                      <span className="material-symbols-outlined text-error text-[20px] shrink-0 mt-0.5">
                        error
                      </span>
                      <span className="text-xs sm:text-sm text-error font-semibold leading-snug">
                        {error}
                      </span>
                    </div>
                  )}

                  {resendMessage && (
                    <div className="p-3.5 rounded-xl bg-[#EFF6FF] border border-[#BFDBFE] text-xs sm:text-sm font-semibold text-[#1E3A8A]">
                      {resendMessage}
                    </div>
                  )}

                  {!sessionReady ? (
                    /* FORM KIRIM ULANG TAUTAN PEMULIHAN (DENGAN COOLDOWN 60 DETIK) */
                    <form
                      onSubmit={handleRequestNewResetLink}
                      className="flex flex-col gap-4"
                      noValidate
                    >
                      <div className="p-3.5 rounded-xl bg-secondary-fixed/50 border border-secondary-container/40 text-xs sm:text-sm text-on-secondary-fixed font-medium leading-relaxed">
                        Masukkan alamat email akun Anda di bawah ini untuk
                        menerima tautan atur ulang kata sandi yang baru.
                      </div>

                      <div className="flex flex-col gap-1.5">
                        <label
                          htmlFor="resend-reset-email"
                          className="text-sm font-semibold text-on-surface"
                        >
                          Alamat Email Terdaftar{" "}
                          <span className="text-error">*</span>
                        </label>
                        <div className="relative flex items-center">
                          <span className="material-symbols-outlined absolute left-3.5 text-[20px] text-outline pointer-events-none">
                            mail
                          </span>
                          <input
                            id="resend-reset-email"
                            type="email"
                            inputMode="email"
                            autoComplete="email"
                            required
                            disabled={resending}
                            value={resendEmail}
                            onChange={(e) => {
                              setResendEmail(e.target.value);
                              if (error) setError("");
                            }}
                            placeholder="nama@email.com"
                            className="w-full h-12 pl-11 pr-4 rounded-xl text-base bg-surface-container-lowest text-on-surface border border-surface-dim focus:border-primary focus:ring-2 focus:ring-primary/20 focus:outline-none placeholder:text-outline disabled:opacity-60"
                          />
                        </div>
                      </div>

                      <button
                        type="submit"
                        disabled={resending || cooldown > 0}
                        className="w-full h-12 bg-primary hover:bg-primary-container text-on-primary font-semibold text-base rounded-xl shadow-sm transition-all flex items-center justify-center gap-2 active:scale-[0.99] disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
                      >
                        <span>
                          {resending
                            ? "Mengirim Tautan..."
                            : cooldown > 0
                              ? `Kirim Ulang Tautan (${cooldown}d)`
                              : "Kirim Ulang Tautan Pemulihan"}
                        </span>
                      </button>
                    </form>
                  ) : (
                    /* FORM SIMPAN KATA SANDI BARU */
                    <form
                      onSubmit={handleUpdatePassword}
                      className="flex flex-col gap-4 sm:gap-5"
                      noValidate
                    >
                      {/* Kata Sandi Baru */}
                      <div className="flex flex-col gap-1.5">
                        <label
                          htmlFor="new-password"
                          className="text-sm font-semibold text-on-surface"
                        >
                          Kata Sandi Baru <span className="text-error">*</span>
                        </label>
                        <div className="relative flex items-center">
                          <span className="material-symbols-outlined absolute left-3.5 text-[20px] text-outline pointer-events-none">
                            lock
                          </span>
                          <input
                            id="new-password"
                            type={showPassword ? "text" : "password"}
                            autoComplete="new-password"
                            required
                            disabled={loading}
                            value={password}
                            onChange={(e) => {
                              setPassword(e.target.value);
                              if (error) setError("");
                            }}
                            placeholder="Minimal 8 karakter"
                            className="w-full h-12 pl-11 pr-12 rounded-xl text-base bg-surface-container-lowest text-on-surface border border-surface-dim focus:border-primary focus:ring-2 focus:ring-primary/20 focus:outline-none placeholder:text-outline disabled:opacity-60"
                          />
                          <button
                            type="button"
                            disabled={loading}
                            onClick={() => setShowPassword((prev) => !prev)}
                            aria-label={
                              showPassword
                                ? "Sembunyikan sandi"
                                : "Tampilkan sandi"
                            }
                            className="absolute right-2 text-outline hover:text-on-surface transition-colors w-9 h-9 flex items-center justify-center cursor-pointer disabled:opacity-50"
                          >
                            <span className="material-symbols-outlined text-[20px]">
                              {showPassword ? "visibility_off" : "visibility"}
                            </span>
                          </button>
                        </div>
                      </div>

                      {/* Konfirmasi Kata Sandi */}
                      <div className="flex flex-col gap-1.5">
                        <label
                          htmlFor="confirm-new-password"
                          className="text-sm font-semibold text-on-surface"
                        >
                          Ulangi Kata Sandi Baru{" "}
                          <span className="text-error">*</span>
                        </label>
                        <div className="relative flex items-center">
                          <span className="material-symbols-outlined absolute left-3.5 text-[20px] text-outline pointer-events-none">
                            verified_user
                          </span>
                          <input
                            id="confirm-new-password"
                            type={showPassword ? "text" : "password"}
                            autoComplete="new-password"
                            required
                            disabled={loading}
                            value={confirmPassword}
                            onChange={(e) => {
                              setConfirmPassword(e.target.value);
                              if (error) setError("");
                            }}
                            placeholder="Ketik ulang kata sandi baru"
                            className="w-full h-12 pl-11 pr-4 rounded-xl text-base bg-surface-container-lowest text-on-surface border border-surface-dim focus:border-primary focus:ring-2 focus:ring-primary/20 focus:outline-none placeholder:text-outline disabled:opacity-60"
                          />
                        </div>
                      </div>

                      <button
                        type="submit"
                        disabled={loading}
                        className="w-full h-12 bg-primary hover:bg-primary-container text-on-primary font-semibold text-base rounded-xl shadow-sm transition-all flex items-center justify-center gap-2 mt-1 active:scale-[0.99] disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
                      >
                        <span>
                          {loading ? "Menyimpan..." : "Simpan Kata Sandi Baru"}
                        </span>
                        {!loading && (
                          <span className="material-symbols-outlined text-[20px]">
                            check
                          </span>
                        )}
                      </button>
                    </form>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </main>

      {/* FOOTER */}
      <footer className="w-full bg-surface py-4 sm:py-5 shadow-[0_-1px_8px_rgba(0,0,0,0.02)]">
        <div className="max-w-7xl mx-auto px-4 md:px-8 text-center text-xs font-semibold text-on-surface-variant leading-relaxed">
          © 2026 Smart Tracker Listrik IoT. Pemantauan Perangkat Rumah Tangga.
        </div>
      </footer>
    </div>
  );
}
