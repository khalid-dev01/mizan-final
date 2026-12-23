"use client";

import { motion } from "framer-motion";
import {
  Activity,
  Bell,
  ChevronLeft,
  ChevronRight,
  LayoutGrid,
  RefreshCw,
  WifiOff,
  X,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Settings,
  Sparkles,
  Sun,
  Users,
  Wallet,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { BrandLockup, LogoMark } from "@/components/brand/logo";
import { NotificationPrompt } from "@/components/notification-prompt";
import { InstallPrompt } from "@/components/pwa/install-prompt";
import { NotificationsDrawer } from "@/components/notifications-drawer";
import { QuickAdd } from "@/components/quick-add";
import { Avatar, Badge, IconButton } from "@/components/ui/primitives";
import { AUTH_MODE_KEY, DEMO_BANNER_KEY } from "@/lib/demo";
import { formatMoney } from "@/lib/format";
import { countOwnedSpaces, resolvePlanStatus } from "@/lib/plans";
import { useMizanActions, useMizanData, useMizanUi } from "@/lib/store";
import { cn } from "@/lib/utils";

export function AppShell({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { state, hydrated, locale, unreadCount, groupBalances, cloudMode } = useMizanData();
  const { t, openQuickAdd, setNotificationsOpen, syncIssue, retrySync, dismissSyncIssue } =
    useMizanUi();
  const { setLocale, setTheme, exitDemo } = useMizanActions();
  const [collapsed, setCollapsed] = useState(false);
  const [online, setOnline] = useState(true);
  const [demoBannerDismissed, setDemoBannerDismissed] = useState(false);

  const isDemo = state.session.signedIn && state.session.mode === "demo";

  useEffect(() => {
    try {
      setDemoBannerDismissed(window.sessionStorage.getItem(DEMO_BANNER_KEY) === "1");
    } catch {
      setDemoBannerDismissed(false);
    }
  }, [isDemo]);

  const dismissDemoBanner = () => {
    setDemoBannerDismissed(true);
    try {
      window.sessionStorage.setItem(DEMO_BANNER_KEY, "1");
    } catch {
      /* storage unavailable */
    }
  };

  const leaveDemoForSignup = async () => {
    await exitDemo();
    try {
      window.sessionStorage.setItem(AUTH_MODE_KEY, "signup");
      window.sessionStorage.removeItem(DEMO_BANNER_KEY);
    } catch {
      /* storage unavailable */
    }
    router.push("/");
  };

  useEffect(() => {
    const sync = () => setOnline(navigator.onLine);
    sync();
    window.addEventListener("online", sync);
    window.addEventListener("offline", sync);
    return () => {
      window.removeEventListener("online", sync);
      window.removeEventListener("offline", sync);
    };
  }, []);

  const me = state.profile;
  const planStatus = resolvePlanStatus(
    me.plan ?? "free",
    me.planExpiresAt ?? null,
    countOwnedSpaces(state.groups, me.id),
  );
  const myGroups = useMemo(
    () => state.groups.filter((group) => group.members.some((member) => member.userId === me.id)),
    [state.groups, me.id],
  );

  useEffect(() => {
    if (!hydrated) return;
    // Intentional local-only/demo sessions must not be torn down or redirected.
    const activeDemo = state.session.signedIn && state.session.mode === "demo";
    const activeLocalOnly = !cloudMode && state.session.signedIn;
    if (activeDemo || activeLocalOnly) return;
    if (!state.session.signedIn) {
      // Cloud auth/session bootstrap resolves before `hydrated` becomes true, so
      // this only runs once a missing session is confirmed (never sign out here).
      router.replace("/");
    } else if (!me.onboarded) router.replace("/onboarding");
  }, [hydrated, cloudMode, state.session.signedIn, state.session.mode, me.onboarded, router]);

  const nav = [
    { href: "/hub", label: t("nav.overview"), icon: LayoutGrid },
    { href: "/personal", label: t("nav.personal"), icon: Wallet },
    { href: "/groups", label: t("nav.groups"), icon: Users },
    { href: "/activity", label: t("nav.activity"), icon: Activity, badge: unreadCount },
    { href: "/settings", label: t("nav.settings"), icon: Settings },
  ];

  const isActive = (href: string) => pathname === href || pathname.startsWith(`${href}/`);
  const isPersonal = pathname.startsWith("/personal");
  const isShared = pathname.startsWith("/groups");
  const isDark =
    state.preferences.theme === "dark" ||
    (state.preferences.theme === "system" &&
      typeof window !== "undefined" &&
      !window.matchMedia("(prefers-color-scheme: light)").matches);

  if (!hydrated || !state.session.signedIn) {
    return <BootSplash />;
  }

  const currentLabel = nav.find((item) => isActive(item.href))?.label ?? t("nav.overview");

  return (
    <div className="relative z-10 min-h-dvh">
      <a href="#main-content" className="skip-link">
        {t("a11y.skip")}
      </a>
      {/* --------------------------------- sidebar -------------------------------- */}
      <aside
        className={cn(
          "fixed inset-y-0 start-0 z-40 hidden flex-col border-e border-line/10 bg-surface/60 backdrop-blur-2xl transition-[width] duration-300 lg:flex",
          collapsed ? "w-[86px]" : "w-[268px]",
        )}
      >
        <div className={cn("flex items-center px-5 pb-4 pt-6", collapsed ? "justify-center px-0" : "justify-between")}>
          {collapsed ? <LogoMark size={32} /> : <BrandLockup showTagline />}
          {!collapsed && (
            <IconButton
              label="Collapse sidebar"
              onClick={() => setCollapsed(true)}
              className="h-8 w-8 border-transparent bg-transparent"
            >
              <PanelLeftClose size={15} />
            </IconButton>
          )}
        </div>

        {collapsed && (
          <div className="px-3 pb-3">
            <IconButton
              label="Expand sidebar"
              onClick={() => setCollapsed(false)}
              className="h-9 w-full rounded-xl"
            >
              <PanelLeftOpen size={15} />
            </IconButton>
          </div>
        )}

        {/* space switcher */}
        {!collapsed && (
          <div className="mx-3 mb-4 grid grid-cols-2 gap-1 rounded-2xl border border-line/10 bg-sunken/60 p-1">
            {[
              { href: "/personal", label: t("nav.personalSpace"), icon: Wallet, active: isPersonal },
              { href: "/groups", label: t("nav.groupSpace"), icon: Users, active: isShared },
            ].map((space) => (
              <Link
                key={space.href}
                href={space.href}
                className={cn(
                  "relative flex items-center justify-center gap-1.5 rounded-xl py-2 text-[11px] font-semibold transition-colors",
                  space.active ? "text-brand-ink" : "text-muted hover:text-ink",
                )}
              >
                {space.active && (
                  <motion.span
                    layoutId="space-switch"
                    className="absolute inset-0 rounded-xl bg-brand"
                    transition={{ type: "spring", stiffness: 380, damping: 30 }}
                  />
                )}
                <span className="relative flex items-center gap-1.5">
                  <space.icon size={12} />
                  {space.label}
                </span>
              </Link>
            ))}
          </div>
        )}

        <nav className="px-3">
          <ul className="space-y-1">
            {nav.map((item) => {
              const active = isActive(item.href);
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    title={collapsed ? item.label : undefined}
                    className={cn(
                      "group relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-[12.5px] font-medium transition-colors",
                      active ? "text-ink" : "text-muted hover:bg-raised/60 hover:text-ink",
                      collapsed && "justify-center px-0",
                    )}
                  >
                    {active && (
                      <motion.span
                        layoutId="sidebar-active"
                        className="absolute inset-0 rounded-xl border border-line/10 bg-raised/90"
                        transition={{ type: "spring", stiffness: 380, damping: 32 }}
                      />
                    )}
                    <span className={cn("relative", active ? "text-brand" : "text-faint group-hover:text-muted")}>
                      <item.icon size={16} strokeWidth={1.9} />
                    </span>
                    {!collapsed && <span className="relative flex-1">{item.label}</span>}
                    {!collapsed && item.badge ? (
                      <span className="relative rounded-full bg-brand px-1.5 py-0.5 text-[9px] font-bold tabular-nums text-brand-ink">
                        {item.badge}
                      </span>
                    ) : null}
                    {!collapsed && active && (
                      <span className="relative h-1 w-1 rounded-full bg-brand" />
                    )}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>

        {!collapsed && myGroups.length > 0 && (
          <div className="mt-6 px-3">
            <div className="mb-2 flex items-center justify-between px-3">
              <span className="label text-[9.5px]">{t("dash.spaces")}</span>
              <Link href="/groups" className="text-[9.5px] font-medium text-faint hover:text-brand">
                {t("common.viewAll")}
              </Link>
            </div>
            <ul className="space-y-0.5">
              {myGroups.slice(0, 4).map((group) => {
                const net = groupBalances(group.id)[me.id] ?? 0;
                const active = pathname === `/groups/${group.id}`;
                return (
                  <li key={group.id}>
                    <Link
                      href={`/groups/${group.id}`}
                      className={cn(
                        "flex items-center gap-2.5 rounded-xl px-3 py-2 text-[11.5px] transition",
                        active ? "bg-raised/70 text-ink" : "text-muted hover:bg-raised/50 hover:text-ink",
                      )}
                    >
                      <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-sunken text-[11px]">
                        {group.emoji}
                      </span>
                      <span className="min-w-0 flex-1 truncate">{group.name}</span>
                      <span
                        className={cn(
                          "shrink-0 text-[10px] font-semibold tabular-nums",
                          net > 0.005 ? "text-jade" : net < -0.005 ? "text-rose" : "text-faint",
                        )}
                      >
                        {formatMoney(net, group.currency, locale, { compact: true, signed: true })}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        )}

        <div className="mt-auto border-t border-line/10 p-3">
          <button
            type="button"
            onClick={() => openQuickAdd({ tab: "expense" })}
            className={cn(
              "btn-primary w-full py-2.5 text-[12px]",
              collapsed && "px-0",
            )}
            title={t("nav.quickAdd")}
          >
            <Plus size={15} strokeWidth={2.6} />
            {!collapsed && t("nav.quickAdd")}
          </button>

          <Link
            href="/settings"
            className={cn(
              "mt-3 flex items-center gap-2.5 rounded-xl p-2 transition hover:bg-raised/60",
              collapsed && "justify-center",
            )}
          >
            <Avatar name={me.name} tone={me.avatarTone} src={me.avatarUrl} size="sm" />
            {!collapsed && (
              <span className="min-w-0 flex-1 leading-tight">
                <span className="block truncate text-[11.5px] font-semibold text-ink">{me.name}</span>
                <span className="block truncate text-[10px] text-faint">@{me.username}</span>
              </span>
            )}
            {!collapsed && <ChevronRight size={13} className="text-faint rtl:rotate-180" />}
          </Link>
        </div>
      </aside>

      {/* --------------------------------- content -------------------------------- */}
      <div className={cn("transition-[margin] duration-300", collapsed ? "lg:ms-[86px]" : "lg:ms-[268px]")}>
        {/* mobile header */}
        <header className="mobile-header sticky top-0 z-30 flex flex-nowrap items-center justify-between gap-2 border-b border-line/10 bg-canvas/80 px-4 backdrop-blur-xl lg:hidden">
          <Link href="/hub" className="flex min-w-0 items-center gap-2">
            <LogoMark size={28} />
            <span className="truncate whitespace-nowrap font-display text-[12px] font-extrabold uppercase tracking-[0.3em] text-ink">
              Mizan
            </span>
          </Link>
          <div className="flex shrink-0 items-center gap-1.5">
            <IconButton
              label={t("common.notifications")}
              onClick={() => setNotificationsOpen(true)}
              className="relative h-8 w-8"
            >
              <Bell size={15} />
              {unreadCount > 0 && (
                <span className="absolute -end-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-brand px-1 text-[9px] font-bold text-brand-ink">
                  {unreadCount}
                </span>
              )}
            </IconButton>
            <Link href="/settings">
              <Avatar name={me.name} tone={me.avatarTone} src={me.avatarUrl} size="sm" />
            </Link>
          </div>
        </header>

        {/* desktop top bar */}
        <div className="sticky top-0 z-30 hidden items-center justify-between border-b border-line/10 bg-canvas/70 px-8 py-3 backdrop-blur-xl lg:flex">
          <div className="flex items-center gap-2 text-[11px] text-faint">
            <span className="font-medium text-muted">{currentLabel}</span>
            <ChevronLeft size={11} className="rtl:rotate-180" />
            <span className="text-faint">{t("app.name")}</span>
          </div>
          <div className="flex items-center gap-1.5">
            <div className="me-1 flex items-center gap-1 rounded-full border border-line/10 bg-sunken/60 p-0.5">
              {(["en", "ar"] as const).map((code) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => setLocale(code)}
                  className={cn(
                    "rounded-full px-2 py-1 text-[10px] font-semibold uppercase transition",
                    locale === code ? "bg-raised text-ink" : "text-faint hover:text-ink",
                  )}
                >
                  {code === "en" ? "EN" : "ع"}
                </button>
              ))}
            </div>
            <IconButton
              label={t("common.theme")}
              onClick={() => setTheme(isDark ? "light" : "dark")}
              className="h-8 w-8"
            >
              {isDark ? <Sun size={14} /> : <Moon size={14} />}
            </IconButton>
            <IconButton
              label={t("common.notifications")}
              onClick={() => setNotificationsOpen(true)}
              className="relative h-8 w-8"
            >
              <Bell size={14} />
              {unreadCount > 0 && (
                <span className="absolute -end-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-brand px-1 text-[9px] font-bold text-brand-ink">
                  {unreadCount}
                </span>
              )}
            </IconButton>
            <button
              type="button"
              onClick={() => openQuickAdd({ tab: "expense" })}
              className="btn-primary ms-1 px-3.5 py-2 text-[11px]"
            >
              <Plus size={13} strokeWidth={2.8} />
              {t("nav.quickAdd")}
            </button>
          </div>
        </div>

        <main
          id="main-content"
          tabIndex={-1}
          className="mx-auto w-full max-w-[1180px] px-4 pb-32 pt-5 focus:outline-none sm:px-6 lg:px-8 lg:pb-14 lg:pt-7"
        >
          {isDemo && !demoBannerDismissed && (
            <div
              role="status"
              className="mb-3 flex flex-wrap items-center gap-2 rounded-2xl border border-brand/25 bg-brand/[0.07] px-4 py-2.5 text-[11.5px] text-brand"
            >
              <Sparkles size={14} className="shrink-0" />
              <span className="min-w-0 flex-1 font-medium">{t("demo.banner")}</span>
              <button
                type="button"
                onClick={() => void leaveDemoForSignup()}
                className="rounded-full border border-brand/35 bg-brand/10 px-3 py-1.5 text-[11px] font-semibold text-brand transition hover:bg-brand/20"
              >
                {t("demo.createAccount")}
              </button>
              <button
                type="button"
                onClick={dismissDemoBanner}
                aria-label={t("demo.dismiss")}
                className="inline-flex h-7 w-7 items-center justify-center rounded-full text-brand/80 transition hover:bg-brand/10"
              >
                <X size={13} />
              </button>
            </div>
          )}
          {!planStatus.isPlus && pathname !== "/pricing" && (
            <div
              role="status"
              className="mb-3 flex flex-wrap items-center gap-2 rounded-2xl border border-amber/20 bg-amber/[0.05] px-4 py-2.5 text-[11px] text-amber"
            >
              <Sparkles size={13} className="shrink-0" />
              <span className="min-w-0 flex-1 font-medium">
                {planStatus.isExpired ? t("plan.bannerExpired") : t("plan.bannerFree")}
              </span>
              <Link
                href="/pricing"
                className="rounded-full border border-brand/30 bg-brand/10 px-3 py-1.5 text-[10.5px] font-semibold text-brand transition hover:bg-brand/20"
              >
                {t("plan.bannerCta")}
              </Link>
            </div>
          )}
          {!online && (
            <div
              role="status"
              className="mb-3 flex items-center gap-2 rounded-2xl border border-amber/25 bg-amber/[0.08] px-4 py-2.5 text-[11.5px] text-amber"
            >
              <WifiOff size={14} className="shrink-0" />
              <span className="flex-1">{t("sync.offline")}</span>
            </div>
          )}
          {syncIssue && (
            <div
              role="alert"
              className="mb-3 flex flex-wrap items-center gap-2 rounded-2xl border border-rose/30 bg-rose/[0.07] px-4 py-2.5 text-[11.5px] text-rose"
            >
              <span className="flex-1 font-medium">{t("sync.notSaved")}</span>
              <button
                type="button"
                onClick={retrySync}
                className="inline-flex items-center gap-1.5 rounded-full border border-rose/30 px-3 py-1.5 text-[11px] font-semibold text-rose transition hover:bg-rose/10"
              >
                <RefreshCw size={12} />
                {t("sync.retry")}
              </button>
              <button
                type="button"
                onClick={dismissSyncIssue}
                aria-label={t("sync.dismiss")}
                className="inline-flex h-7 w-7 items-center justify-center rounded-full text-rose/80 transition hover:bg-rose/10"
              >
                <X size={13} />
              </button>
            </div>
          )}
          {children}
        </main>
      </div>

      {/* --------------------------------- mobile dock ------------------------------ */}
      <nav className="fixed inset-x-0 bottom-0 z-40 lg:hidden" aria-label="Primary">
        <div className="safe-bottom mx-3 mb-3">
          <div className="glass flex items-end justify-between rounded-[26px] px-2 py-2 shadow-dock">
            {nav.slice(0, 2).map((item) => (
              <DockLink key={item.href} item={item} active={isActive(item.href)} />
            ))}

            <div className="relative -mt-7 flex flex-1 flex-col items-center">
              <motion.button
                type="button"
                whileTap={{ scale: 0.92 }}
                onClick={() => openQuickAdd({ tab: "expense" })}
                aria-label={t("nav.quickAdd")}
                className="flex h-14 w-14 items-center justify-center rounded-full bg-brand text-brand-ink shadow-[0_14px_34px_-10px_rgb(var(--brand)/0.75)] ring-[6px] ring-canvas"
              >
                <Plus size={24} strokeWidth={2.6} />
              </motion.button>
              <span className="mt-1 text-[9px] font-medium text-faint">{t("nav.quickAdd")}</span>
            </div>

            {nav.slice(2, 4).map((item) => (
              <DockLink key={item.href} item={item} active={isActive(item.href)} />
            ))}
          </div>
        </div>
      </nav>

      <QuickAdd />
      <NotificationsDrawer />
      <NotificationPrompt />
      <InstallPrompt />
    </div>
  );
}

function DockLink({
  item,
  active,
}: {
  item: { href: string; label: string; icon: typeof LayoutGrid; badge?: number };
  active: boolean;
}) {
  const Icon = item.icon;
  return (
    <Link
      href={item.href}
      className={cn(
        "relative flex min-w-[58px] flex-1 flex-col items-center gap-1 rounded-2xl px-1 py-1.5 transition-colors",
        active ? "text-brand" : "text-faint",
      )}
      aria-current={active ? "page" : undefined}
    >
      <span className="relative">
        <Icon size={19} strokeWidth={active ? 2.2 : 1.8} />
        {item.badge ? (
          <span className="absolute -end-1.5 -top-1 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-rose px-0.5 text-[8px] font-bold text-white">
            {item.badge}
          </span>
        ) : null}
      </span>
      <span className="text-[9px] font-medium leading-none">{item.label.split(" ")[0]}</span>
    </Link>
  );
}

function BootSplash() {
  return (
    <div className="fixed inset-0 z-[120] flex flex-col items-center justify-center gap-4 bg-canvas">
      <motion.div
        initial={{ scale: 0.9, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
      >
        <LogoMark size={56} />
      </motion.div>
      <div className="h-[3px] w-28 overflow-hidden rounded-full bg-ink/10">
        <motion.div
          className="h-full w-1/2 rounded-full bg-brand"
          animate={{ x: ["-100%", "220%"] }}
          transition={{ duration: 1.1, repeat: Infinity, ease: "easeInOut" }}
        />
      </div>
    </div>
  );
}
