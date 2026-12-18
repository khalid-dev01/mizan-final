"use client";

import type { AuthChangeEvent, Session } from "@supabase/supabase-js";
import { AnimatePresence, motion } from "framer-motion";
import { Check, CircleAlert, Eye, EyeOff, KeyRound } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { BrandLockup } from "@/components/brand/logo";
import { Field } from "@/components/ui/primitives";
import { supabase } from "@/lib/supabase/client";
import { supportHref } from "@/lib/support";
import { useMizan } from "@/lib/store";

/**
 * Password recovery page. Supabase sends the user through /auth/callback with
 * a recovery session (or a recovery link); the client confirms the session,
 * validates the new password and saves it.
 */
export default function UpdatePasswordPage() {
  const router = useRouter();
  const { t, cloudMode, hydrated } = useMizan();
  const [ready, setReady] = useState(false);
  const [hasSession, setHasSession] = useState(false);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [reveal, setReveal] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!cloudMode) {
      setReady(true);
      return;
    }
    const client = supabase();
    let alive = true;

    void client.auth.getSession().then(({ data }: { data: { session: Session | null } }) => {
      if (!alive) return;
      if (data.session) setHasSession(true);
      setReady(true);
    });

    const { data: listener } = client.auth.onAuthStateChange(
      (event: AuthChangeEvent, session: Session | null) => {
        // Never call Supabase inside this callback; only update local state.
        if (event === "PASSWORD_RECOVERY" || event === "SIGNED_IN" || session) {
          setHasSession(true);
          setReady(true);
        }
      },
    );

    return () => {
      alive = false;
      listener.subscription.unsubscribe();
    };
  }, [cloudMode]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    if (password.length < 8) {
      setError(t("reset.short"));
      return;
    }
    if (password !== confirm) {
      setError(t("reset.mismatch"));
      return;
    }
    setBusy(true);
    try {
      const { error: updateError } = await supabase().auth.updateUser({ password });
      if (updateError) {
        setError(t("reset.failed"));
        return;
      }
      setSaved(true);
      window.setTimeout(() => {
        router.replace("/hub");
        router.refresh();
      }, 1200);
    } catch {
      setError(t("reset.failed"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="relative z-10 flex min-h-dvh items-center justify-center px-5 py-10">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0"
        style={{ background: "radial-gradient(60% 45% at 50% 0%, rgb(var(--brand) / 0.14), transparent 70%)" }}
      />
      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3 }}
        className="relative w-full max-w-[420px]"
      >
        <div className="mb-6 flex justify-center">
          <BrandLockup showTagline />
        </div>

        <div className="card p-6">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-brand/25 bg-brand/[0.08] text-brand">
            <KeyRound size={19} />
          </div>
          <h1 className="mt-3 font-display text-xl font-semibold tracking-[-0.02em] text-ink">
            {t("reset.title")}
          </h1>
          <p className="mt-1.5 text-[11.5px] leading-relaxed text-muted">{t("reset.sub")}</p>

          <AnimatePresence mode="wait">
            {!ready ? (
              <p className="mt-5 text-[11px] text-faint">{t("reset.checking")}</p>
            ) : !cloudMode ? (
              <div className="mt-5 space-y-3">
                <p className="flex items-start gap-2 rounded-xl border border-amber/25 bg-amber/[0.06] px-3 py-2.5 text-[10.5px] leading-relaxed text-amber">
                  <CircleAlert size={12} className="mt-0.5 shrink-0" /> {t("reset.unavailable")}
                </p>
                <Link href="/" className="btn-ghost w-full justify-center py-2.5 text-[11px]">
                  {t("reset.back")}
                </Link>
              </div>
            ) : !hasSession ? (
              <div className="mt-5 space-y-3">
                <p className="flex items-start gap-2 rounded-xl border border-amber/25 bg-amber/[0.06] px-3 py-2.5 text-[10.5px] leading-relaxed text-amber">
                  <CircleAlert size={12} className="mt-0.5 shrink-0" /> {t("reset.noSession")}
                </p>
                <p className="text-[10.5px] leading-relaxed text-faint">{t("reset.noSessionHint")}</p>
                <Link href="/" className="btn-ghost w-full justify-center py-2.5 text-[11px]">
                  {t("reset.back")}
                </Link>
              </div>
            ) : saved ? (
              <motion.p
                key="saved"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                className="mt-5 flex items-start gap-2 rounded-xl border border-jade/25 bg-jade/[0.06] px-3 py-2.5 text-[10.5px] leading-relaxed text-jade"
              >
                <Check size={12} className="mt-0.5 shrink-0" /> {t("reset.success")}
              </motion.p>
            ) : (
              <form onSubmit={submit} className="mt-5 space-y-3.5" noValidate>
                <Field label={t("reset.newPassword")}>
                  <div className="relative">
                    <input
                      className="field pe-11"
                      type={reveal ? "text" : "password"}
                      value={password}
                      onChange={(event) => {
                        setPassword(event.target.value);
                        setError("");
                      }}
                      placeholder="••••••••"
                      autoComplete="new-password"
                      dir="ltr"
                    />
                    <button
                      type="button"
                      onClick={() => setReveal((prev) => !prev)}
                      aria-label={reveal ? "Hide password" : "Show password"}
                      className="absolute inset-y-0 end-3.5 flex items-center text-faint transition hover:text-ink"
                    >
                      {reveal ? <EyeOff size={15} /> : <Eye size={15} />}
                    </button>
                  </div>
                </Field>
                <p className="-mt-1 text-[9.5px] leading-relaxed text-faint">{t("reset.rule")}</p>
                <Field label={t("reset.confirmPassword")}>
                  <input
                    className="field"
                    type={reveal ? "text" : "password"}
                    value={confirm}
                    onChange={(event) => {
                      setConfirm(event.target.value);
                      setError("");
                    }}
                    placeholder="••••••••"
                    autoComplete="new-password"
                    dir="ltr"
                  />
                </Field>

                {error && (
                  <p
                    role="alert"
                    className="flex items-start gap-1.5 rounded-xl border border-rose/25 bg-rose/[0.06] px-3 py-2 text-[10.5px] font-medium leading-relaxed text-rose"
                  >
                    <CircleAlert size={12} className="mt-px shrink-0" /> {error}
                  </p>
                )}

                <button type="submit" disabled={busy} className="btn-primary w-full py-3 disabled:opacity-60">
                  {busy ? t("reset.saving") : t("reset.save")}
                </button>
              </form>
            )}
          </AnimatePresence>

          <div className="mt-4 flex items-center justify-between gap-2 border-t border-line/10 pt-3 text-[10px] leading-relaxed text-faint">
            <span>{cloudMode || !hydrated ? t("auth.cloudConnected") : t("auth.localMode")}</span>
            <a
              href={supportHref()}
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium transition hover:text-brand"
            >
              {t("footer.support")}
            </a>
          </div>
        </div>
      </motion.div>
    </div>
  );
}
