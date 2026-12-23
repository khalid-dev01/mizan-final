"use client";

import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowRight,
  Check,
  CircleAlert,
  Eye,
  EyeOff,
  Landmark,
  Lock,
  Moon,
  Scale,
  ShieldCheck,
  Sparkles,
  Sun,
  Users,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { BrandLockup, LogoMark } from "@/components/brand/logo";
import { Avatar, Badge, Field, IconButton, Segmented } from "@/components/ui/primitives";
import { FadeIn } from "@/components/ui/motion";
import { AUTH_MODE_KEY, DEMO_BANNER_KEY } from "@/lib/demo";
import { formatMoney } from "@/lib/format";
import { supabase } from "@/lib/supabase/client";
import type { AuthChangeEvent } from "@supabase/supabase-js";
import { supportHref } from "@/lib/support";
import { useMizan } from "@/lib/store";
import type { Locale } from "@/lib/types";
import { cn, isEmail, isValidUsername, normalizeUsername } from "@/lib/utils";

type Mode = "signin" | "signup";

export default function AuthPage() {
  const router = useRouter();
  const {
    state,
    hydrated,
    t,
    locale,
    setLocale,
    setTheme,
    signIn,
    signUp,
    enterDemo,
    cloudMode,
    toast,
  } = useMizan();

  const [mode, setMode] = useState<Mode>("signin");
  const [email, setEmail] = useState(cloudMode ? "" : "user@mizan.app");
  const [password, setPassword] = useState(cloudMode ? "" : "mizan2026");
  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [reveal, setReveal] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [resetBusy, setResetBusy] = useState(false);

  useEffect(() => {
    if (!hydrated) return;
    const params = new URLSearchParams(window.location.search);
    const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    const isRecovery = params.get("type") === "recovery" || hashParams.get("type") === "recovery";
    if (isRecovery) {
      router.replace("/auth/update-password");
      return;
    }
    if (state.session.signedIn) {
      router.replace(state.profile.onboarded ? "/hub" : "/onboarding");
    }
  }, [hydrated, state.session.signedIn, state.profile.onboarded, router]);

  // Route password-recovery sessions to the update-password screen instead of /hub.
  useEffect(() => {
    if (!cloudMode) return;
    const client = supabase();
    const { data: listener } = client.auth.onAuthStateChange((event: AuthChangeEvent) => {
      if (event === "PASSWORD_RECOVERY") router.replace("/auth/update-password");
    });
    return () => listener.subscription.unsubscribe();
  }, [cloudMode, router]);

  // Leaving demo mode sends the visitor here to create a real account.
  useEffect(() => {
    try {
      if (window.sessionStorage.getItem(AUTH_MODE_KEY) === "signup") {
        window.sessionStorage.removeItem(AUTH_MODE_KEY);
        setMode("signup");
      }
    } catch {
      /* storage unavailable */
    }
  }, []);

  const isDark = state.preferences.theme === "dark";

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setNotice("");
    const nextErrors: Record<string, string> = {};
    if (!isEmail(email)) nextErrors.email = t("auth.errorEmail");
    if (password.length < 8) nextErrors.password = t("auth.errorPassword");
    if (mode === "signup") {
      if (name.trim().length < 2) nextErrors.name = t("auth.errorName");
      if (!isValidUsername(username)) nextErrors.username = t("auth.errorUsername");
    }
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    setBusy(true);
    try {
      const result =
        mode === "signup"
          ? await signUp({
              email: email.trim(),
              password,
              name: name.trim(),
              username: normalizeUsername(username),
            })
          : await signIn(email.trim(), password);

      if (!result.ok) {
        setErrors({ form: result.error ?? t("auth.errorCredentials") });
        return;
      }
      if (result.needsConfirmation) {
        setNotice(t("auth.confirmEmail"));
        return;
      }
      // The effect above also redirects; this keeps a freshly created cloud
      // profile on the onboarding path without waiting for a re-render.
      router.push(result.onboarded === false ? "/onboarding" : "/hub");
    } finally {
      setBusy(false);
    }
  };

  const forgotPassword = async () => {
    setNotice("");
    setErrors({});
    if (!cloudMode) {
      setNotice(t("auth.forgotUnavailable"));
      return;
    }
    if (!isEmail(email)) {
      setErrors({ email: t("auth.errorEmail") });
      return;
    }
    setResetBusy(true);
    try {
      const { error } = await supabase().auth.resetPasswordForEmail(email.trim(), {
        redirectTo: `${window.location.origin}/auth/callback?next=/auth/update-password`,
      });
      if (error) {
        setErrors({ form: t("auth.forgotFailed") });
        return;
      }
      setNotice(t("auth.forgotSent"));
    } catch {
      setErrors({ form: t("auth.forgotFailed") });
    } finally {
      setResetBusy(false);
    }
  };

  const continueWithGoogle = async () => {
    setNotice("");
    setErrors({});
    if (!cloudMode) {
      setNotice(t("auth.googleUnavailable"));
      return;
    }
    setGoogleBusy(true);
    try {
      const { error } = await supabase().auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo: `${window.location.origin}/auth/callback` },
      });
      if (error) setErrors({ form: t("auth.googleFailed") });
    } catch {
      setErrors({ form: t("auth.googleFailed") });
    } finally {
      setGoogleBusy(false);
    }
  };

  const startDemo = () => {
    try {
      window.sessionStorage.removeItem(DEMO_BANNER_KEY);
    } catch {
      /* storage unavailable */
    }
    enterDemo();
    toast(locale === "ar" ? "مساحة العرض جاهزة — أهلاً بك" : "Demo workspace ready — welcome in", "info");
    router.push("/hub");
  };

  return (
    <div className="relative z-10 min-h-dvh lg:grid lg:grid-cols-[1.06fr_0.94fr]">
      {/* ------------------------------- brand panel ------------------------------- */}
      <section className="relative flex flex-col justify-between overflow-hidden border-line/10 px-6 pb-3 pt-6 lg:border-e lg:px-10 lg:py-10 xl:px-14">
        <div
          className="pointer-events-none absolute -top-40 start-[-10%] h-[520px] w-[520px] rounded-full opacity-70 blur-3xl"
          style={{ background: "radial-gradient(circle, rgb(var(--brand) / 0.22), transparent 65%)" }}
        />
        <div className="relative flex items-center justify-between">
          <BrandLockup showTagline />
          <div className="hidden items-center gap-2 sm:flex lg:hidden">
            <LocaleTheme locale={locale} setLocale={setLocale} setTheme={setTheme} isDark={isDark} />
          </div>
        </div>

        <div className="relative mt-6 max-w-xl lg:mt-0">
          <FadeIn>
            <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-brand/25 bg-brand/[0.08] px-3 py-1.5 text-[11px] font-medium text-brand">
              <Sparkles size={12} />
              {t("auth.demoBadge")}
              <span className="mx-1 h-1 w-1 rounded-full bg-brand/40" />
              <span className="text-brand/80">v1.0</span>
            </div>
          </FadeIn>
          <FadeIn delay={0.06}>
            <h1 className="font-display text-[30px] font-semibold leading-[1.06] tracking-[-0.03em] text-ink sm:text-[38px] lg:text-[46px] xl:text-[52px]">
              {t("auth.brandLine")}
            </h1>
          </FadeIn>
          <FadeIn delay={0.12}>
            <p className="mt-3 max-w-md text-[12px] leading-relaxed text-muted sm:mt-4 sm:text-[13.5px]">
              {t("app.tagline")}{" "}
              {locale === "ar"
                ? "محفظة خاصة، دفتر مشترك، إيصالات موثّقة، وتسوية بخطوتين — كل ذلك بواجهة واحدة."
                : "A private wallet, a household ledger, proof on every bill and a two-step settlement — one surface for all of it."}
            </p>
          </FadeIn>

          <div className="mt-8 hidden space-y-3.5 lg:block">
            {[
              { icon: Scale, title: t("auth.feature2t"), body: t("auth.feature2b") },
              { icon: Users, title: t("auth.feature1t"), body: t("auth.feature1b") },
              { icon: ShieldCheck, title: t("auth.feature3t"), body: t("auth.feature3b") },
            ].map((feature, index) => (
              <FadeIn key={feature.title} delay={0.18 + index * 0.06}>
                <div className="flex gap-3.5">
                  <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-line/10 bg-surface/60 text-brand">
                    <feature.icon size={16} strokeWidth={1.8} />
                  </span>
                  <div>
                    <p className="text-[12.5px] font-semibold text-ink">{feature.title}</p>
                    <p className="mt-0.5 max-w-sm text-[11.5px] leading-relaxed text-muted">{feature.body}</p>
                  </div>
                </div>
              </FadeIn>
            ))}
          </div>

          <div className="mt-9 hidden lg:block">
            <LedgerPreview t={t} locale={locale} />
          </div>
        </div>

        <div className="relative mt-10 hidden items-center gap-5 text-[10.5px] font-medium uppercase tracking-[0.14em] text-faint lg:flex">
          <span className="flex items-center gap-1.5">
            <Lock size={11} /> {t("auth.trustPrivate")}
          </span>
          <span className="flex items-center gap-1.5">
            <Landmark size={11} /> RLS
          </span>
          <span className="flex items-center gap-1.5">
            <Check size={11} /> {t("auth.trustAudit")}
          </span>
        </div>
      </section>

      {/* --------------------------------- auth form -------------------------------- */}
      <section className="relative flex min-h-dvh flex-col px-6 pb-10 pt-4 lg:justify-center lg:px-10 xl:px-16">
        <div className="mb-6 flex items-center justify-between lg:justify-end">
          <div className="lg:hidden">
            <LogoMark size={30} />
          </div>
          <LocaleTheme locale={locale} setLocale={setLocale} setTheme={setTheme} isDark={isDark} />
        </div>

        <div className="mx-auto w-full max-w-[400px] lg:mx-0">
          <div className="mb-6 flex items-center gap-1 rounded-full border border-line/10 bg-sunken/60 p-1">
            {(["signin", "signup"] as Mode[]).map((value) => (
              <button
                key={value}
                type="button"
                onClick={() => {
                  setMode(value);
                  setErrors({});
                }}
                className={cn(
                  "relative flex-1 rounded-full px-4 py-2 text-xs font-semibold transition-colors",
                  mode === value ? "text-brand-ink" : "text-muted hover:text-ink",
                )}
              >
                {mode === value && (
                  <motion.span
                    layoutId="auth-mode"
                    className="absolute inset-0 rounded-full bg-brand"
                    transition={{ type: "spring", stiffness: 380, damping: 32 }}
                  />
                )}
                <span className="relative">{value === "signin" ? t("auth.signIn") : t("auth.signUp")}</span>
              </button>
            ))}
          </div>

          <AnimatePresence mode="wait">
            <motion.div
              key={mode}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.25 }}
            >
              <h2 className="font-display text-2xl font-semibold tracking-[-0.02em] text-ink">
                {mode === "signin" ? t("auth.signInTitle") : t("auth.signUpTitle")}
              </h2>
              <p className="mt-1.5 text-xs leading-relaxed text-muted">
                {mode === "signin" ? t("auth.signInSub") : t("auth.signUpSub")}
              </p>

              <div className="mt-6">
                <button
                  type="button"
                  onClick={() => void continueWithGoogle()}
                  disabled={googleBusy}
                  className="btn-ghost w-full justify-center gap-2.5 py-3 text-[12px] font-semibold disabled:opacity-60"
                >
                  <GoogleIcon />
                  {googleBusy ? t("auth.googleBusy") : t("auth.google")}
                </button>
                <div className="my-5 flex items-center gap-3">
                  <span className="h-px flex-1 bg-line/10" />
                  <span className="text-[10px] font-medium uppercase tracking-[0.18em] text-faint">
                    {t("auth.or")}
                  </span>
                  <span className="h-px flex-1 bg-line/10" />
                </div>
              </div>

              <form onSubmit={submit} className="space-y-3.5" noValidate>
                {mode === "signup" && (
                  <div className="grid gap-3.5 sm:grid-cols-2">
                    <Field label={t("auth.name")} error={errors.name}>
                      <input
                        id="auth-name"
                        name="name"
                        className="field"
                        value={name}
                        onChange={(event) => setName(event.target.value)}
                        placeholder={locale === "ar" ? "أدخل اسمك الكامل" : "Enter your full name"}
                        autoComplete="name"
                      />
                    </Field>
                    <Field label={t("auth.username")} error={errors.username}>
                      <div className="relative">
                        <span className="pointer-events-none absolute inset-y-0 start-3.5 flex items-center text-sm text-faint">
                          @
                        </span>
                        <input
                          id="auth-username"
                          name="username"
                          className="field ps-8"
                          value={username}
                          onChange={(event) => setUsername(event.target.value)}
                          placeholder="johndoe"
                          autoComplete="username"
                          dir="ltr"
                        />
                      </div>
                    </Field>
                  </div>
                )}

                <Field label={t("auth.email")} error={errors.email}>
                  <input
                    id="auth-email"
                    name="email"
                    className="field"
                    type="email"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    placeholder="you@example.com"
                    autoComplete="email"
                    dir="ltr"
                  />
                </Field>

                <Field label={t("auth.password")} error={errors.password}>
                  <div className="relative">
                    <input
                      id="auth-password"
                      name="password"
                      className="field pe-11"
                      type={reveal ? "text" : "password"}
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      placeholder="••••••••"
                      autoComplete={mode === "signin" ? "current-password" : "new-password"}
                      dir="ltr"
                    />
                    <button
                      type="button"
                      onClick={() => setReveal((v) => !v)}
                      aria-label={reveal ? "Hide password" : "Show password"}
                      className="absolute inset-y-0 end-3.5 flex items-center text-faint transition hover:text-ink"
                    >
                      {reveal ? <EyeOff size={15} /> : <Eye size={15} />}
                    </button>
                  </div>
                </Field>

                {mode === "signin" && (
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => void forgotPassword()}
                      disabled={resetBusy}
                      className="text-[10.5px] font-medium text-muted underline-offset-4 transition hover:text-brand hover:underline disabled:opacity-50"
                    >
                      {resetBusy ? t("auth.forgotSending") : t("auth.forgot")}
                    </button>
                  </div>
                )}

                {errors.form && (
                  <p className="flex items-start gap-1.5 rounded-xl border border-rose/25 bg-rose/[0.06] px-3 py-2 text-[10.5px] font-medium leading-relaxed text-rose">
                    <CircleAlert size={12} className="mt-px shrink-0" /> {errors.form}
                  </p>
                )}

                {notice && (
                  <p className="flex items-start gap-1.5 rounded-xl border border-amber/25 bg-amber/[0.06] px-3 py-2 text-[10.5px] font-medium leading-relaxed text-amber">
                    <Check size={12} className="mt-px shrink-0" /> {notice}
                  </p>
                )}

                <button type="submit" disabled={busy} className="btn-primary mt-1 w-full py-3 disabled:opacity-60">
                  {busy ? t("auth.working") : mode === "signin" ? t("auth.signIn") : t("auth.signUp")}
                  {!busy && <ArrowRight size={15} className="rtl:rotate-180" />}
                </button>
              </form>

              <div className="my-5 flex items-center gap-3">
                <span className="h-px flex-1 bg-line/10" />
                <span className="text-[10px] font-medium uppercase tracking-[0.18em] text-faint">
                  {t("auth.or")}
                </span>
                <span className="h-px flex-1 bg-line/10" />
              </div>

              <button type="button" onClick={startDemo} className="btn-ghost w-full justify-between py-3.5 text-start">
                <span className="flex items-center gap-2.5">
                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-brand/15 text-brand">
                    <Sparkles size={13} />
                  </span>
                  <span className="flex flex-col leading-tight">
                    <span className="text-[12.5px] font-semibold text-ink">{t("auth.tryDemo")}</span>
                    <span className="text-[10.5px] font-normal text-faint">{t("auth.demoHint")}</span>
                  </span>
                </span>
                <ArrowRight size={14} className="text-faint rtl:rotate-180" />
              </button>

              <p className="mt-5 text-center text-[10.5px] leading-relaxed text-faint">
                {mode === "signin" ? t("auth.noAccount") : t("auth.haveAccount")}{" "}
                <button
                  type="button"
                  onClick={() => setMode(mode === "signin" ? "signup" : "signin")}
                  className="font-semibold text-brand hover:underline"
                >
                  {mode === "signin" ? t("auth.signUp") : t("auth.signIn")}
                </button>
              </p>
            </motion.div>
          </AnimatePresence>

          <p className="mt-4 text-center text-[10px] leading-relaxed text-faint">
            {cloudMode ? t("auth.cloudConnected") : t("auth.localMode")}
          </p>

          <div className="mt-3 flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 border-t border-line/10 pt-4 text-center text-[10px] leading-relaxed text-faint">
            <Link href="/privacy" className="transition hover:text-brand">
              {t("footer.privacy")}
            </Link>
            <Link href="/terms" className="transition hover:text-brand">
              {t("footer.terms")}
            </Link>
            <a
              href={supportHref()}
              target="_blank"
              rel="noopener noreferrer"
              className="transition hover:text-brand"
            >
              {t("footer.support")}
            </a>
          </div>
          <p className="mt-2 text-center text-[10px] leading-relaxed text-faint">{t("auth.terms")}</p>
        </div>
      </section>
    </div>
  );
}

function GoogleIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.5 12.27c0-.85-.08-1.67-.22-2.45H12v4.64h6.45a5.52 5.52 0 0 1-2.4 3.62v3h3.88c2.27-2.09 3.57-5.17 3.57-8.81z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.96-1.07 7.94-2.91l-3.88-3c-1.08.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.71-4.94H1.28v3.1A12 12 0 0 0 12 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.29 14.3a7.2 7.2 0 0 1 0-4.6V6.6H1.28a12 12 0 0 0 0 10.8l4.01-3.1z"
      />
      <path
        fill="#EA4335"
        d="M12 4.76c1.76 0 3.34.6 4.59 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.28 6.6l4.01 3.1C6.23 6.87 8.88 4.76 12 4.76z"
      />
    </svg>
  );
}

function LocaleTheme({
  locale,
  setLocale,
  setTheme,
  isDark,
}: {
  locale: Locale;
  setLocale: (next: Locale) => void;
  setTheme: (next: "dark" | "light" | "system") => void;
  isDark: boolean;
}) {
  return (
    <div className="flex items-center gap-2">
      <Segmented
        size="sm"
        value={locale}
        onChange={(next) => setLocale(next)}
        options={[
          { value: "en", label: "EN" },
          { value: "ar", label: "ع" },
        ]}
      />
      <IconButton
        label="Toggle theme"
        onClick={() => setTheme(isDark ? "light" : "dark")}
        className="h-8 w-8"
      >
        {isDark ? <Sun size={14} /> : <Moon size={14} />}
      </IconButton>
    </div>
  );
}

function LedgerPreview({ t, locale }: { t: (key: "auth.previewTitle" | "auth.previewGroup" | "auth.previewBill" | "auth.previewSettle" | "auth.previewRound") => string; locale: Locale }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 18 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: 0.4, duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
      className="relative max-w-md"
    >
      <div className="card overflow-hidden p-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-[11px] font-medium text-muted">
            <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-raised text-xs">🏠</span>
            {t("auth.previewGroup")}
          </div>
          <Badge tone="positive" dot>
            +{formatMoney(320.4, "EGP", locale)}
          </Badge>
        </div>
        <div className="mt-3 space-y-2.5">
          <div className="flex items-center justify-between rounded-xl border border-line/10 bg-sunken/50 px-3 py-2">
            <div className="flex items-center gap-2">
              <Avatar name="Layla Hassan" tone="rose" size="xs" />
              <div className="leading-tight">
                <p className="text-[11px] font-medium text-ink">{t("auth.previewBill")}</p>
                <p className="text-[9.5px] text-faint">E£742.85 · 3-way</p>
              </div>
            </div>
            <span className="text-[11px] font-semibold tabular-nums text-ink">
              {formatMoney(247.7, "EGP", locale)}
            </span>
          </div>
          <div className="flex items-center justify-between rounded-xl border border-brand/20 bg-brand/[0.07] px-3 py-2">
            <div className="flex items-center gap-2">
              <Avatar name="Omar Khaled" tone="violet" size="xs" />
              <p className="text-[11px] font-medium text-ink">{t("auth.previewSettle")}</p>
            </div>
            <span className="flex h-5 w-5 items-center justify-center rounded-full bg-amber/15 text-amber">
              <Lock size={10} />
            </span>
          </div>
        </div>
        <div className="mt-3 flex items-center justify-between border-t border-line/10 pt-2.5">
          <span className="flex items-center gap-1.5 text-[9.5px] font-medium text-faint">
            <Scale size={10} /> {t("auth.previewRound")}
          </span>
          <span className="flex items-center gap-1.5 text-[9.5px] font-medium text-jade">
            <Check size={10} /> balance 0.00
          </span>
        </div>
      </div>
      <motion.div
        animate={{ y: [0, -5, 0] }}
        transition={{ duration: 5, repeat: Infinity, ease: "easeInOut" }}
        className="absolute -end-3 -top-4 hidden rounded-xl border border-line/15 bg-raised/90 px-2.5 py-1.5 text-[9.5px] font-medium text-muted shadow-lift backdrop-blur sm:block"
      >
        {t("auth.previewTitle")}
      </motion.div>
    </motion.div>
  );
}
