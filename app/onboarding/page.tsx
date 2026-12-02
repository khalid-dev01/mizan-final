"use client";

import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Lock,
  Moon,
  Plus,
  Sparkles,
  Sun,
  UserRoundPlus,
  Users,
  Wallet,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { BrandLockup } from "@/components/brand/logo";
import { Avatar, Badge, Field, IconButton, Segmented } from "@/components/ui/primitives";
import { formatMoney } from "@/lib/format";
import { useMizan } from "@/lib/store";
import { CURRENCIES, type CurrencyCode, type Locale } from "@/lib/types";
import { cn, isValidUsername, normalizeUsername, TONES, toneClasses } from "@/lib/utils";

type Destination = "personal" | "create" | "join";

export default function OnboardingPage() {
  const router = useRouter();
  const {
    state,
    hydrated,
    t,
    locale,
    setLocale,
    setTheme,
    completeOnboarding,
    toast,
    groupBalances,
  } = useMizan();

  const [step, setStep] = useState(0);
  const [name, setName] = useState(state.profile.name);
  const [username, setUsername] = useState(state.profile.username);
  const [currency, setCurrency] = useState<CurrencyCode>(state.profile.baseCurrency);
  const [tone, setTone] = useState(state.profile.avatarTone);
  const [destination, setDestination] = useState<Destination>("personal");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!hydrated) return;
    if (!state.session.signedIn) router.replace("/");
    else if (state.profile.onboarded) router.replace("/hub");
  }, [hydrated, state.session.signedIn, state.profile.onboarded, router]);

  const isDark = state.preferences.theme === "dark";
  const myGroups = state.groups.filter((g) => g.members.some((m) => m.userId === state.profile.id));
  // Only spaces that share the selected currency contribute to this figure.
  const totalShared = myGroups
    .filter((group) => group.currency === currency)
    .reduce((acc, group) => acc + (groupBalances(group.id)[state.profile.id] ?? 0), 0);

  const advance = () => {
    if (!isValidUsername(username)) {
      setError(t("auth.errorUsername"));
      return;
    }
    if (name.trim().length < 2) {
      setError(t("auth.errorName"));
      return;
    }
    setError("");
    setStep(1);
  };

  const finish = () => {
    completeOnboarding({ name, username: normalizeUsername(username), baseCurrency: currency, avatarTone: tone });
    if (destination !== "personal") {
      window.sessionStorage.setItem("mizan.pending", destination);
    }
    toast(t("ob.finish"), "success");
    router.push(destination === "personal" ? "/personal" : "/groups");
  };

  const destinations: { id: Destination; icon: typeof Wallet; title: string; body: string }[] = [
    { id: "personal", icon: Wallet, title: t("ob.startPersonal"), body: t("ob.startPersonalSub") },
    { id: "create", icon: Plus, title: t("ob.startGroup"), body: t("ob.startGroupSub") },
    { id: "join", icon: UserRoundPlus, title: t("ob.startJoin"), body: t("ob.startJoinSub") },
  ];

  return (
    <div className="relative z-10 mx-auto flex min-h-dvh w-full max-w-6xl flex-col px-5 py-6 sm:px-8">
      <header className="flex items-center justify-between">
        <BrandLockup />
        <div className="flex items-center gap-2">
          <Segmented
            size="sm"
            value={locale}
            onChange={(next: Locale) => setLocale(next)}
            options={[
              { value: "en", label: "EN" },
              { value: "ar", label: "ع" },
            ]}
          />
          <IconButton
            label={t("common.theme")}
            onClick={() => setTheme(isDark ? "light" : "dark")}
            className="h-8 w-8"
          >
            {isDark ? <Sun size={14} /> : <Moon size={14} />}
          </IconButton>
        </div>
      </header>

      <div className="mt-6 flex flex-1 items-start py-2 lg:mt-8 lg:items-center">
        <div className="w-full overflow-hidden rounded-3xl border border-line/10 bg-surface/60 shadow-card backdrop-blur-xl">
          <div className="grid lg:grid-cols-[1.24fr_0.76fr]">
            {/* -------------------------------- form -------------------------------- */}
            <div className="p-6 sm:p-8">
              <div className="mb-6 flex items-center gap-3">
                {[0, 1].map((index) => (
                  <div key={index} className="flex flex-1 items-center gap-2">
                    <span
                      className={cn(
                        "flex h-6 w-6 items-center justify-center rounded-full text-[10px] font-bold transition",
                        step >= index ? "bg-brand text-brand-ink" : "bg-ink/[0.06] text-faint",
                      )}
                    >
                      {step > index ? <Check size={11} strokeWidth={3.5} /> : index + 1}
                    </span>
                    <span
                      className={cn(
                        "h-[2px] flex-1 rounded-full transition",
                        step > index ? "bg-brand/60" : "bg-ink/[0.07]",
                      )}
                    />
                  </div>
                ))}
                <span className="text-[10px] font-medium uppercase tracking-[0.16em] text-faint">
                  {t("ob.step", { n: step + 1 })}
                </span>
              </div>

              <AnimatePresence mode="wait">
                {step === 0 ? (
                  <motion.div
                    key="step-1"
                    initial={{ opacity: 0, x: 18 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -18 }}
                    transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
                  >
                    <h1 className="font-display text-2xl font-semibold tracking-[-0.02em] text-ink sm:text-[28px]">
                      {t("ob.title1")}
                    </h1>
                    <p className="mt-1.5 max-w-md text-xs leading-relaxed text-muted">{t("ob.sub1")}</p>

                    <div className="mt-6">
                      <div className="mb-2 flex items-baseline justify-between">
                        <span className="label">{t("ob.currencyLabel")}</span>
                        <span className="text-[10px] text-faint">{t("ob.currencyHint")}</span>
                      </div>
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                        {CURRENCIES.map((option) => {
                          const active = currency === option.code;
                          return (
                            <button
                              key={option.code}
                              type="button"
                              onClick={() => setCurrency(option.code)}
                              className={cn(
                                "relative flex items-center gap-2.5 rounded-2xl border px-3 py-2.5 text-start transition",
                                active
                                  ? "border-brand/45 bg-brand/[0.08]"
                                  : "border-line/10 bg-sunken/40 hover:border-line/20",
                              )}
                            >
                              <span
                                className={cn(
                                  "flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-[13px] font-bold",
                                  active ? "bg-brand text-brand-ink" : "bg-raised text-muted",
                                )}
                              >
                                {option.symbol.length > 2 ? option.code.slice(0, 1) : option.symbol}
                              </span>
                              <span className="min-w-0 leading-tight">
                                <span className="block text-[12px] font-semibold text-ink">{option.code}</span>
                                <span className="block truncate text-[9.5px] text-faint">
                                  {locale === "ar" ? option.ar : option.en}
                                </span>
                              </span>
                              {active && (
                                <Check size={13} className="ms-auto shrink-0 text-brand" strokeWidth={3} />
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="mt-5 grid gap-3 sm:grid-cols-2">
                      <Field label={t("auth.name")}>
                        <input
                          className="field"
                          value={name}
                          onChange={(event) => setName(event.target.value)}
                          placeholder={locale === "ar" ? "أدخل اسمك الكامل" : "Enter your full name"}
                        />
                      </Field>
                      <Field label={t("auth.username")} error={error}>
                        <div className="relative">
                          <span className="pointer-events-none absolute inset-y-0 start-3.5 flex items-center text-sm text-faint">
                            @
                          </span>
                          <input
                            className="field ps-8"
                            value={username}
                            onChange={(event) => setUsername(event.target.value)}
                            placeholder="johndoe"
                            dir="ltr"
                          />
                        </div>
                      </Field>
                    </div>

                    <div className="mt-4">
                      <span className="label">{t("ob.profileLabel")}</span>
                      <div className="mt-2 flex items-center gap-2">
                        {TONES.map((option) => {
                          const tints = toneClasses(option);
                          return (
                            <button
                              key={option}
                              type="button"
                              onClick={() => setTone(option)}
                              aria-label={option}
                              className={cn(
                                "flex h-8 w-8 items-center justify-center rounded-full border transition",
                                tints.bg,
                                tints.text,
                                tone === option ? "border-brand/60 ring-2 ring-brand/20" : "border-line/10",
                              )}
                            >
                              {tone === option && <Check size={12} strokeWidth={3} />}
                            </button>
                          );
                        })}
                        <span className="ms-1 text-[10px] text-faint">@{(username || "you").replace(/^@/, "")}</span>
                      </div>
                    </div>
                  </motion.div>
                ) : (
                  <motion.div
                    key="step-2"
                    initial={{ opacity: 0, x: 18 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -18 }}
                    transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
                  >
                    <h1 className="font-display text-2xl font-semibold tracking-[-0.02em] text-ink sm:text-[28px]">
                      {t("ob.title2")}
                    </h1>
                    <p className="mt-1.5 max-w-md text-xs leading-relaxed text-muted">{t("ob.sub2")}</p>

                    <div className="mt-6 space-y-2.5">
                      {destinations.map((option) => {
                        const active = destination === option.id;
                        return (
                          <button
                            key={option.id}
                            type="button"
                            onClick={() => setDestination(option.id)}
                            className={cn(
                              "flex w-full items-start gap-3.5 rounded-2xl border p-3.5 text-start transition",
                              active
                                ? "border-brand/45 bg-brand/[0.06]"
                                : "border-line/10 bg-sunken/40 hover:border-line/20",
                            )}
                          >
                            <span
                              className={cn(
                                "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl",
                                active ? "bg-brand text-brand-ink" : "bg-raised text-muted",
                              )}
                            >
                              <option.icon size={17} />
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block text-[13px] font-semibold text-ink">{option.title}</span>
                              <span className="mt-0.5 block text-[10.5px] leading-relaxed text-muted">
                                {option.body}
                              </span>
                            </span>
                            <span
                              className={cn(
                                "mt-1 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border",
                                active ? "border-brand bg-brand text-brand-ink" : "border-line/25",
                              )}
                            >
                              {active && <Check size={10} strokeWidth={4} />}
                            </span>
                          </button>
                        );
                      })}
                    </div>

                    <p className="mt-4 flex items-center gap-1.5 text-[10px] text-faint">
                      <Lock size={10} /> {t("ob.pinLater")}
                    </p>
                  </motion.div>
                )}
              </AnimatePresence>

              <div className="mt-7 flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => setStep(0)}
                  className={cn("btn-quiet px-3 py-2 text-[11px]", step === 0 && "invisible")}
                >
                  <ArrowLeft size={13} className="rtl:rotate-180" />
                  {t("common.back")}
                </button>
                {step === 0 ? (
                  <button type="button" onClick={advance} className="btn-primary px-5 py-2.5 text-[12px]">
                    {t("common.continue")}
                    <ArrowRight size={14} className="rtl:rotate-180" />
                  </button>
                ) : (
                  <button type="button" onClick={finish} className="btn-primary px-5 py-2.5 text-[12px]">
                    <Sparkles size={14} />
                    {t("ob.finish")}
                  </button>
                )}
              </div>
            </div>

            {/* ------------------------------- preview ------------------------------- */}
            <aside className="relative hidden flex-col justify-between overflow-hidden border-s border-line/10 bg-sunken/50 p-7 lg:flex">
              <div
                className="pointer-events-none absolute -end-16 -top-16 h-56 w-56 rounded-full opacity-60 blur-3xl"
                style={{ background: "radial-gradient(circle, rgb(var(--brand) / 0.28), transparent 65%)" }}
              />
              <div className="relative">
                <span className="label">{t("settings.profile")}</span>
                <div className="mt-4 flex items-center gap-3">
                  <Avatar name={name || "You"} tone={tone} size="lg" />
                  <div className="min-w-0">
                    <p className="truncate font-display text-sm font-semibold text-ink">{name || "—"}</p>
                    <p className="truncate text-[11px] text-faint" dir="ltr">@{username.replace(/^@/, "") || "you"}</p>
                    <div className="mt-1.5 flex items-center gap-1.5">
                      <Badge tone="brand">{currency}</Badge>
                      <Badge tone="neutral">
                        <Lock size={8} /> {t("misc.private")}
                      </Badge>
                    </div>
                  </div>
                </div>

                <div className="mt-6 rounded-2xl border border-line/10 bg-surface/70 p-3.5">
                  <p className="text-[10px] font-medium uppercase tracking-[0.14em] text-faint">
                    {t("personal.balance")}
                  </p>
                  <p className="mt-1 font-display text-2xl font-semibold tabular-nums tracking-tight text-ink" dir="ltr">
                    {formatMoney(28452.6, currency, locale, { hideSymbol: true })}
                    <span className="ms-1.5 text-xs font-medium text-faint">{currency}</span>
                  </p>
                  <div className="mt-3 flex items-center gap-2">
                    <Badge tone="positive">+{formatMoney(18500, currency, locale, { compact: true })}</Badge>
                    <Badge tone="negative">−{formatMoney(4203.4, currency, locale, { compact: true })}</Badge>
                  </div>
                </div>

                <div className="mt-3 rounded-2xl border border-line/10 bg-surface/70 p-3.5">
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5 text-[10.5px] font-medium text-muted">
                      <Users size={11} /> {t("nav.groups")}
                    </span>
                    <span className="text-[10px] text-faint">{myGroups.length}</span>
                  </div>
                  <p
                    className={cn(
                      "mt-1.5 font-display text-lg font-semibold tabular-nums",
                      totalShared > 0 ? "text-jade" : totalShared < 0 ? "text-rose" : "text-muted",
                    )}
                    dir="ltr"
                  >
                    {formatMoney(Math.abs(totalShared), currency, locale, { signed: totalShared > 0 })}
                  </p>
                  <p className="text-[9.5px] text-faint">
                    {totalShared > 0 ? t("groups.youAreOwed") : totalShared < 0 ? t("groups.youOwe") : t("group.settled")}
                  </p>
                </div>
              </div>

              <div className="relative mt-8 space-y-2.5">
                {[
                  { icon: Lock, label: t("auth.trustPrivate") },
                  { icon: Users, label: t("auth.feature1t") },
                  { icon: Check, label: t("auth.trustAudit") },
                ].map((item) => (
                  <div key={item.label} className="flex items-center gap-2.5 text-[10.5px] text-muted">
                    <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-raised text-brand">
                      <item.icon size={11} />
                    </span>
                    {item.label}
                  </div>
                ))}
              </div>
            </aside>
          </div>
        </div>
      </div>

      <p className="mt-5 text-center text-[10px] text-faint">
        {t("settings.version")} · {t("auth.demoBadge")}
      </p>
    </div>
  );
}
