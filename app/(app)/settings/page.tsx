"use client";

import {
  Check,
  Database,
  Fingerprint,
  Globe2,
  Info,
  KeyRound,
  LifeBuoy,
  LogOut,
  Monitor,
  Moon,
  RotateCcw,
  ScanFace,
  ShieldAlert,
  ShieldCheck,
  Sun,
  Trash2,
  Upload,
  UserRound,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { DeleteAccountModal } from "@/components/delete-account-modal";
import { InstallPrompt } from "@/components/pwa/install-prompt";
import { PinSetupModal } from "@/components/pin-lock";
import { PlanStatusCard } from "@/components/plan-status-card";
import { PushSettings } from "@/components/push-settings";
import {
  Avatar,
  Badge,
  Field,
  Segmented,
  Switch,
} from "@/components/ui/primitives";
import { FadeIn } from "@/components/ui/motion";
import { useMizan } from "@/lib/store";
import { supportHref, supportLabel } from "@/lib/support";
import { CURRENCIES, type CurrencyCode, type Locale, type ThemeMode } from "@/lib/types";
import { cn, isValidUsername, normalizeUsername, TONES, toneClasses } from "@/lib/utils";

const CLOUD_CONFIGURED = Boolean(
  process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
);

export default function SettingsPage() {
  const {
    state,
    t,
    locale,
    setLocale,
    setTheme,
    setBaseCurrency,
    setNotificationsEnabled,
    updateProfile,
    setPin,
    lockWallet,
    biometric,
    registerBiometric,
    removeBiometric,
    signOut,
    resetDemo,
    cloudMode,
    toast,
  } = useMizan();
  const router = useRouter();
  const me = state.profile;

  const [name, setName] = useState(me.name);
  const [username, setUsername] = useState(me.username);
  const [email, setEmail] = useState(me.email);
  const [error, setError] = useState("");
  const [pinOpen, setPinOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setName(me.name);
    setUsername(me.username);
    setEmail(me.email);
  }, [me.name, me.username, me.email]);

  const saveProfile = () => {
    if (name.trim().length < 2) {
      setError(t("auth.errorName"));
      return;
    }
    if (!isValidUsername(username)) {
      setError(t("auth.errorUsername"));
      return;
    }
    updateProfile({
      name: name.trim(),
      username: normalizeUsername(username),
      email: email.trim(),
    });
    setError("");
    toast(t("toast.profileSaved"));
  };

  const onAvatar = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const image = new Image();
      image.onload = () => {
        const canvas = document.createElement("canvas");
        const size = 256;
        canvas.width = size;
        canvas.height = size;
        const context = canvas.getContext("2d");
        if (!context) return;
        const min = Math.min(image.width, image.height);
        context.drawImage(
          image,
          (image.width - min) / 2,
          (image.height - min) / 2,
          min,
          min,
          0,
          0,
          size,
          size,
        );
        updateProfile({ avatarUrl: canvas.toDataURL("image/jpeg", 0.82) });
        toast(t("toast.profileSaved"));
      };
      image.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const themes: { value: ThemeMode; label: string; icon: typeof Sun }[] = [
    { value: "dark", label: t("settings.themeDark"), icon: Moon },
    { value: "light", label: t("settings.themeLight"), icon: Sun },
    { value: "system", label: t("settings.themeSystem"), icon: Monitor },
  ];

  return (
    <div className="space-y-5">
      <div>
        <p className="text-[11px] font-medium uppercase tracking-[0.16em] text-faint">{t("settings.account")}</p>
        <h1 className="mt-1.5 font-display text-[26px] font-semibold tracking-[-0.03em] text-ink sm:text-[30px]">
          {t("settings.title")}
        </h1>
        <p className="mt-1 text-xs text-muted">{t("settings.sub")}</p>
      </div>

      <div className="grid grid-cols-1 gap-3.5 xl:grid-cols-12">
        {/* profile */}
        <FadeIn className="xl:col-span-7">
          <section className="card p-5">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="font-display text-[15px] font-semibold tracking-tight text-ink">
                  {t("settings.profile")}
                </h2>
                <p className="mt-1 max-w-md text-[10.5px] leading-relaxed text-muted">
                  {t("settings.profileSub")}
                </p>
              </div>
              <UserRound size={16} className="text-faint" />
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-4">
              <div className="relative">
                <Avatar name={name || me.name} tone={me.avatarTone} src={me.avatarUrl} size="xl" />
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className="absolute -bottom-1 -end-1 flex h-7 w-7 items-center justify-center rounded-full border border-line/20 bg-raised text-muted transition hover:text-brand"
                  aria-label={t("settings.uploadAvatar")}
                >
                  <Upload size={12} />
                </button>
                <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={onAvatar} />
              </div>
              <div>
                <span className="label">{t("settings.avatar")}</span>
                <p className="mt-1 max-w-[220px] text-[10px] leading-relaxed text-faint">
                  {t("settings.avatarHint")}
                </p>
                <div className="mt-2 flex items-center gap-1.5">
                  {TONES.map((tone) => {
                    const tints = toneClasses(tone);
                    return (
                      <button
                        key={tone}
                        type="button"
                        onClick={() => updateProfile({ avatarTone: tone, avatarUrl: null })}
                        aria-label={tone}
                        className={cn(
                          "flex h-6 w-6 items-center justify-center rounded-full border transition",
                          tints.bg,
                          tints.text,
                          me.avatarTone === tone && !me.avatarUrl
                            ? "border-brand/60 ring-2 ring-brand/20"
                            : "border-line/10",
                        )}
                      >
                        {me.avatarTone === tone && !me.avatarUrl && <Check size={10} strokeWidth={3} />}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="mt-5 grid gap-3 sm:grid-cols-2">
              <Field label={t("auth.name")}>
                <input className="field" value={name} onChange={(event) => setName(event.target.value)} />
              </Field>
              <Field label={t("auth.username")} error={error}>
                <div className="relative">
                  <span className="pointer-events-none absolute inset-y-0 start-3.5 flex items-center text-sm text-faint">@</span>
                  <input
                    className="field ps-8"
                    value={username}
                    onChange={(event) => setUsername(event.target.value)}
                    dir="ltr"
                  />
                </div>
              </Field>
              <Field label={t("auth.email")} className="sm:col-span-2">
                <input
                  className="field"
                  type="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  dir="ltr"
                />
              </Field>
            </div>
            <div className="mt-4 flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-[9.5px] text-faint">
                <ShieldCheck size={11} className="text-jade" />
                {locale === "ar" ? "أموالك الشخصية لا تظهر أبداً في البحث" : "Personal finances are never searchable"}
              </span>
              <button type="button" onClick={saveProfile} className="btn-primary px-4 py-2 text-[11px]">
                {t("common.save")}
              </button>
            </div>
          </section>
        </FadeIn>

        {/* appearance + language */}
        <FadeIn delay={0.05} className="xl:col-span-5">
          <section className="card p-5">
            <h2 className="font-display text-[15px] font-semibold tracking-tight text-ink">
              {t("settings.appearance")}
            </h2>

            <div className="mt-3">
              <span className="label">{t("common.theme")}</span>
              <div className="mt-1.5 grid grid-cols-3 gap-2">
                {themes.map((option) => {
                  const active = state.preferences.theme === option.value;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      onClick={() => setTheme(option.value)}
                      className={cn(
                        "flex flex-col items-center gap-1.5 rounded-xl border px-2 py-2.5 transition",
                        active ? "border-brand/40 bg-brand/[0.07] text-brand" : "border-line/10 bg-sunken/40 text-muted hover:text-ink",
                      )}
                    >
                      <option.icon size={15} />
                      <span className="text-[10px] font-medium">{option.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="mt-4">
              <div className="flex items-center justify-between">
                <span className="label">{t("common.language")}</span>
                <Globe2 size={12} className="text-faint" />
              </div>
              <div className="mt-1.5">
                <Segmented
                  value={locale}
                  onChange={(next: Locale) => setLocale(next)}
                  options={[
                    { value: "en", label: "English" },
                    { value: "ar", label: "العربية" },
                  ]}
                  className="w-full [&>button]:flex-1"
                />
              </div>
              <p className="mt-1.5 text-[9.5px] leading-relaxed text-faint">{t("settings.languageSub")}</p>
            </div>

            <div className="mt-4 border-t border-line/10 pt-3">
              <div className="flex items-center justify-between">
                <span className="label">{t("common.notifications")}</span>
                <Switch
                  checked={state.preferences.notifications}
                  onChange={setNotificationsEnabled}
                  label={t("common.notifications")}
                />
              </div>
              <p className="mt-1 text-[9.5px] text-faint">{t("settings.notificationsSub")}</p>
            </div>
          </section>
        </FadeIn>

        {/* currency */}
        <FadeIn delay={0.1} className="xl:col-span-7">
          <section className="card p-5">
            <h2 className="font-display text-[15px] font-semibold tracking-tight text-ink">
              {t("ob.currencyLabel")}
            </h2>
            <p className="mt-1 text-[10.5px] leading-relaxed text-muted">{t("settings.currencySub")}</p>
            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
              {CURRENCIES.map((option) => {
                const active = me.baseCurrency === option.code;
                return (
                  <button
                    key={option.code}
                    type="button"
                    onClick={() => {
                      setBaseCurrency(option.code as CurrencyCode);
                      toast(t("toast.profileSaved"), "info");
                    }}
                    className={cn(
                      "flex items-center gap-2.5 rounded-xl border px-3 py-2 text-start transition",
                      active ? "border-brand/40 bg-brand/[0.07]" : "border-line/10 bg-sunken/40 hover:border-line/20",
                    )}
                  >
                    <span
                      className={cn(
                        "flex h-7 w-7 items-center justify-center rounded-lg text-[11px] font-bold",
                        active ? "bg-brand text-brand-ink" : "bg-raised text-muted",
                      )}
                    >
                      {option.symbol.length > 2 ? option.code.slice(0, 1) : option.symbol}
                    </span>
                    <span className="min-w-0 flex-1 leading-tight">
                      <span className="block text-[11px] font-semibold text-ink">{option.code}</span>
                      <span className="block truncate text-[9px] text-faint">
                        {locale === "ar" ? option.ar : option.en}
                      </span>
                    </span>
                    {active && <Check size={12} className="text-brand" strokeWidth={3} />}
                  </button>
                );
              })}
            </div>
            <p className="mt-2 text-[9px] text-faint">{t("misc.rateNote")}</p>
          </section>
        </FadeIn>

        {/* privacy + data */}
        <FadeIn delay={0.15} className="xl:col-span-5">
          <div className="space-y-3.5">
            <PlanStatusCard />

            <PushSettings />

            <InstallPrompt variant="settings" />

            <section className="card p-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="font-display text-[15px] font-semibold tracking-tight text-ink">
                    {t("settings.pin")}
                  </h2>
                  <p className="mt-1 text-[10.5px] leading-relaxed text-muted">{t("settings.pinSub")}</p>
                </div>
                <Badge tone={me.pinEnabled ? "positive" : "neutral"} dot>
                  {me.pinEnabled ? "on" : "off"}
                </Badge>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button type="button" onClick={() => setPinOpen(true)} className="btn-ghost px-3 py-1.5 text-[10.5px]">
                  <KeyRound size={12} />
                  {me.pinEnabled ? t("pin.change") : t("settings.pinEnable")}
                </button>
                {me.pinEnabled && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        lockWallet();
                        toast(t("pin.lock"), "info");
                      }}
                      className="btn-quiet px-2.5 py-1.5 text-[10.5px]"
                    >
                      {t("pin.lock")}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setPin(null);
                        toast(t("toast.pinRemoved"), "info");
                      }}
                      className="btn-quiet px-2.5 py-1.5 text-[10.5px] text-rose/80 hover:text-rose"
                    >
                      {t("pin.remove")}
                    </button>
                  </>
                )}
              </div>
              <p className="mt-2 text-[9px] leading-relaxed text-faint">{t("ob.pinLater")}</p>
            </section>

            <section className="card p-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="font-display text-[15px] font-semibold tracking-tight text-ink">
                    {t("settings.biometric")}
                  </h2>
                  <p className="mt-1 text-[10.5px] leading-relaxed text-muted">
                    {t("settings.biometricSub")}
                  </p>
                </div>
                <Badge tone={biometric.enabled ? "positive" : "neutral"} dot>
                  {biometric.enabled ? t("settings.biometricOn") : t("settings.biometricOff")}
                </Badge>
              </div>

              <div className="mt-3 flex items-center gap-2.5 rounded-xl border border-line/10 bg-sunken/40 px-3 py-2.5">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-brand/20 bg-brand/[0.07] text-brand">
                  <Fingerprint size={15} />
                </span>
                <p className="min-w-0 flex-1 text-[10px] leading-relaxed text-faint">
                  {!biometric.supported
                    ? t("settings.biometricUnsupported")
                    : !me.pinEnabled
                      ? t("settings.biometricNeedPin")
                      : biometric.enabled
                        ? (biometric.label ?? t("settings.biometricOn"))
                        : t("settings.biometricSupported")}
                </p>
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-2">
                {biometric.enabled ? (
                  <button
                    type="button"
                    onClick={() => {
                      removeBiometric();
                      toast(t("toast.biometricRemoved"), "info");
                    }}
                    className="btn-quiet px-2.5 py-1.5 text-[10.5px] text-rose/80 hover:text-rose"
                  >
                    <ScanFace size={12} />
                    {t("settings.biometricRemove")}
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={!biometric.supported || !me.pinEnabled || biometric.busy}
                    onClick={async () => {
                      const result = await registerBiometric();
                      if (result.ok) toast(t("toast.biometricSaved"));
                      else toast(result.error ?? t("toast.biometricFailed"), "warn");
                    }}
                    className="btn-ghost px-3 py-1.5 text-[10.5px] disabled:opacity-40"
                  >
                    <Fingerprint size={12} />
                    {biometric.busy ? t("pin.biometricPending") : t("settings.biometricEnable")}
                  </button>
                )}
              </div>
            </section>

            <section className="card p-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="font-display text-[13px] font-semibold text-ink">{t("settings.dataMode")}</h2>
                  <p className="mt-1 text-[10px] leading-relaxed text-muted">{t("settings.demoNote")}</p>
                </div>
                <Database size={15} className="text-faint" />
              </div>
              <div className="mt-3 space-y-1.5 border-t border-line/10 pt-2.5 text-[10px]">
                <div className="flex items-center justify-between">
                  <span className="text-faint">{t("settings.dataMode")}</span>
                  <Badge tone={CLOUD_CONFIGURED ? "positive" : "pending"} dot>
                    {CLOUD_CONFIGURED ? t("settings.cloudMode") : t("settings.demoMode")}
                  </Badge>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-faint">{t("settings.cloudStatus")}</span>
                  <span className="text-[10px] text-muted">
                    {CLOUD_CONFIGURED ? t("settings.configured") : t("settings.notConfigured")}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-faint">{t("misc.receiptPrivate")}</span>
                  <span className="text-[10px] text-muted">{t("misc.private")}</span>
                </div>
              </div>
            </section>

            <section className="card p-5">
              <h2 className="font-display text-[13px] font-semibold text-ink">{t("settings.session")}</h2>
              <button
                type="button"
                onClick={() => {
                  signOut();
                  router.replace("/");
                }}
                className="mt-2 flex w-full items-center justify-between rounded-xl border border-line/10 bg-sunken/40 px-3 py-2.5 text-[11px] text-muted transition hover:text-ink"
              >
                <span className="flex items-center gap-2">
                  <LogOut size={13} /> {t("settings.signOut")}
                </span>
                <span className="text-[9px] text-faint">{t("settings.signOutSub")}</span>
              </button>
            </section>

            <section className="card p-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="font-display text-[13px] font-semibold text-ink">
                    {t("settings.supportTitle")}
                  </h2>
                  <p className="mt-1 text-[10px] leading-relaxed text-muted">
                    {t("settings.supportSub")}
                  </p>
                </div>
                <LifeBuoy size={15} className="text-faint" />
              </div>
              <a
                href={supportHref()}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-3 flex items-center justify-between gap-2 rounded-xl border border-line/10 bg-sunken/40 px-3 py-2.5 text-[11px] text-muted transition hover:text-ink"
              >
                <span className="flex items-center gap-2">
                  <LifeBuoy size={13} /> {t("settings.supportCta")}
                </span>
                <span className="truncate text-[9px] text-faint">{supportLabel()}</span>
              </a>
              <div className="mt-3 flex items-center gap-4 border-t border-line/10 pt-2.5 text-[10px] text-faint">
                <Link href="/privacy" className="transition hover:text-brand">
                  {t("footer.privacy")}
                </Link>
                <Link href="/terms" className="transition hover:text-brand">
                  {t("footer.terms")}
                </Link>
              </div>
            </section>
          </div>
        </FadeIn>

        {/* danger zone */}
        <FadeIn delay={0.2} className="xl:col-span-12">
          <section className="card p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-[10.5px] font-semibold uppercase tracking-[0.2em] text-rose/80">
                  {t("settings.dangerZone")}
                </h2>
                <p className="mt-1.5 max-w-xl text-[10.5px] leading-relaxed text-muted">
                  {t("settings.dangerZoneSub")}
                </p>
              </div>
              <ShieldAlert size={16} className="shrink-0 text-rose/70" />
            </div>

            <div className="mt-4 rounded-2xl border border-rose/25 bg-rose/[0.045] p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[12px] font-semibold text-ink">{t("settings.deleteAccount")}</p>
                  <p className="mt-0.5 max-w-md text-[10px] leading-relaxed text-muted">
                    {t("settings.deleteAccountSub")}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setDeleteOpen(true)}
                  className="btn border border-rose/30 bg-rose/15 px-3.5 py-2 text-[10.5px] font-semibold text-rose hover:bg-rose/25"
                >
                  <Trash2 size={12} />
                  {t("settings.deleteAccount")}
                </button>
              </div>
              <p className="mt-3 flex items-start gap-2 border-t border-rose/15 pt-2.5 text-[10px] leading-relaxed text-rose/70">
                <Info size={11} className="mt-0.5 shrink-0" />
                {t("settings.deleteBalanceRule")}
              </p>
            </div>

            {(!cloudMode || state.session.mode === "demo") && (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line/10 bg-sunken/30 px-3.5 py-3">
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold text-ink">{t("settings.danger")}</p>
                  <p className="mt-0.5 max-w-md text-[10px] leading-relaxed text-muted">{t("settings.resetHint")}</p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    resetDemo();
                    toast(t("toast.reset"), "info");
                    router.push("/hub");
                  }}
                  className="btn-quiet px-2.5 py-1.5 text-[10.5px]"
                >
                  <RotateCcw size={12} /> {t("settings.resetDemo")}
                </button>
              </div>
            )}

            {cloudMode && (
              <p className="mt-3 text-[10px] leading-relaxed text-faint">{t("settings.cloudResetNote")}</p>
            )}

            <p className="mt-3 border-t border-line/10 pt-2.5 text-[9px] uppercase tracking-[0.14em] text-faint">
              {t("settings.version")}
            </p>
          </section>
        </FadeIn>
      </div>

      <PinSetupModal open={pinOpen} onClose={() => setPinOpen(false)} />
      <DeleteAccountModal open={deleteOpen} onClose={() => setDeleteOpen(false)} />
    </div>
  );
}
