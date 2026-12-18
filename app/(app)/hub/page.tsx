"use client";

import { motion } from "framer-motion";
import {
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  ChevronRight,
  CircleDollarSign,
  Lock,
  Plus,
  RefreshCw,
  Scale,
  Sparkles,
  Users,
  Wallet,
} from "lucide-react";
import Link from "next/link";
import { useMemo } from "react";
import { Sparkline } from "@/components/ui/charts";
import { AnimatedMoney, FadeIn, StaggerItem, StaggerList } from "@/components/ui/motion";
import { Avatar, Badge, CategoryIcon, EmptyState, ProgressBar } from "@/components/ui/primitives";
import { budgetProgress, round2 } from "@/lib/finance";
import { canViewExpense, isGroupAdmin } from "@/lib/privacy";
import { formatMonth, formatMoney, percent, timeAgo } from "@/lib/format";
import { useMizan } from "@/lib/store";
import { categoryMeta, type CurrencyCode } from "@/lib/types";
import { cn } from "@/lib/utils";

export default function HubPage() {
  const { state, t, locale, groupBalances, openQuickAdd } = useMizan();
  const me = state.profile;
  const base = me.baseCurrency;

  const walletBalances = useMemo(() => {
    const map: Record<string, number> = {};
    for (const txn of state.personal) {
      const sign = txn.type === "income" ? 1 : -1;
      map[txn.currency] = round2((map[txn.currency] ?? 0) + txn.amount * sign);
    }
    return map;
  }, [state.personal]);
  const monthByCurrency = useMemo(() => {
    const map: Record<string, { income: number; expense: number }> = {};
    const now = new Date();
    for (const txn of state.personal) {
      const d = new Date(txn.date);
      if (d.getMonth() !== now.getMonth() || d.getFullYear() !== now.getFullYear()) continue;
      const cur = map[txn.currency] ?? { income: 0, expense: 0 };
      if (txn.type === "income") cur.income = round2(cur.income + txn.amount);
      else cur.expense = round2(cur.expense + txn.amount);
      map[txn.currency] = cur;
    }
    return map;
  }, [state.personal]);

  const myGroups = useMemo(
    () => state.groups.filter((g) => g.members.some((m) => m.userId === me.id)),
    [state.groups, me.id],
  );

  const sharedByCurrency = useMemo(() => {
    const map: Record<string, { owed: number; owe: number }> = {};
    for (const group of myGroups) {
      const net = groupBalances(group.id)[me.id] ?? 0;
      const cur = map[group.currency] ?? { owed: 0, owe: 0 };
      if (net > 0) cur.owed = round2(cur.owed + net);
      else cur.owe = round2(cur.owe + Math.abs(net));
      map[group.currency] = cur;
    }
    return map;
  }, [myGroups, groupBalances, me.id]);

  const pendingSettlements = state.settlements.filter(
    (settlement) =>
      settlement.status === "pending" &&
      (settlement.from === me.id || settlement.to === me.id),
  );

  const budgetRows = useMemo(() => {
    const monthSpend = new Map<string, Map<string, number>>();
    for (const txn of state.personal) {
      if (txn.type !== "expense") continue;
      const date = new Date(txn.date);
      const now = new Date();
      if (date.getMonth() !== now.getMonth() || date.getFullYear() !== now.getFullYear()) continue;
      const byCurrency = monthSpend.get(txn.category) ?? new Map<string, number>();
      byCurrency.set(txn.currency, round2((byCurrency.get(txn.currency) ?? 0) + txn.amount));
      monthSpend.set(txn.category, byCurrency);
    }
    return state.budgets
      .map((budget) => {
        const spentByCurrency: Record<string, number> = Object.fromEntries(
          monthSpend.get(budget.category) ?? [],
        );
        // The limit is stated in the base currency, so only that spend drives the bar.
        const spent = spentByCurrency[base] ?? 0;
        return { ...budget, spent, spentByCurrency, progress: budgetProgress(spent, budget.limit) };
      })
      .sort((a, b) => b.progress - a.progress)
      .slice(0, 3);
  }, [base, state.personal, state.budgets]);

  const sparkByCurrency = useMemo(() => {
    const currencies = [...new Set(state.personal.map((t) => t.currency))];
    const result: Record<string, number[]> = {};
    for (const code of currencies) {
      const txns = state.personal.filter((t) => t.currency === code);
      const bal = txns.reduce((acc, t) => acc + (t.type === "income" ? t.amount : -t.amount), 0);
      const values: number[] = [];
      let running = bal;
      const window = 16;
      for (let offset = window - 1; offset >= 0; offset -= 1) {
        const day = new Date();
        day.setDate(day.getDate() - offset);
        const dayNet = txns
          .filter((txn) => new Date(txn.date).toDateString() === day.toDateString())
          .reduce((acc, txn) => acc + (txn.type === "income" ? txn.amount : -txn.amount), 0);
        running -= dayNet;
        values.unshift(running);
      }
      result[code] = values;
    }
    return result;
  }, [state.personal]);

  const recent = useMemo(() => {
    const personal = state.personal.slice(0, 6).map((txn) => ({
      id: txn.id,
      title: txn.note,
      category: txn.category,
      amount: txn.amount * (txn.type === "income" ? 1 : -1),
      currency: txn.currency,
      date: txn.date,
      badge: txn.source === "group-sync" ? t("personal.groupSync") : txn.source === "settlement" ? t("personal.reimbursement") : null,
      href: "/personal",
    }));
    const mirrored = new Set(
      state.personal.map((txn) => txn.groupExpenseId).filter((id): id is string => Boolean(id)),
    );
    const groupExpenses = state.expenses
      .filter((expense) => {
        const group = myGroups.find((g) => g.id === expense.groupId);
        return Boolean(group) && canViewExpense(expense, me.id, isGroupAdmin(group, me.id));
      })
      .filter((expense) => !mirrored.has(expense.id))
      .slice(0, 4)
      .map((expense) => {
        const group = myGroups.find((g) => g.id === expense.groupId);
        const share = expense.shares.find((s) => s.userId === me.id)?.amount ?? 0;
        return {
          id: expense.id,
          title: expense.title,
          category: expense.category,
          amount: -share,
          currency: expense.currency,
          date: expense.createdAt,
          badge: group?.name ?? null,
          href: `/groups/${expense.groupId}`,
        };
      });
    return [...personal, ...groupExpenses]
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
      .slice(0, 6);
  }, [state.personal, state.expenses, myGroups, me.id, t]);

  const startCreateSpace = () => {
    try {
      window.sessionStorage.setItem("mizan.pending", "create");
    } catch {
      /* storage unavailable */
    }
  };

  const hour = new Date().getHours();
  const greeting =
    hour < 12
      ? t("dash.morning", { name: me.name.split(" ")[0] })
      : t("dash.greeting", { name: me.name.split(" ")[0] });

  return (
    <div className="space-y-5">
      {/* header */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[11px] font-medium uppercase tracking-[0.16em] text-faint">
            {formatMonth(new Date().toISOString(), locale)}
          </p>
          <h1 className="mt-1.5 font-display text-[26px] font-semibold leading-tight tracking-[-0.03em] text-ink sm:text-[30px]">
            {greeting}
          </h1>
          <p className="mt-1 text-xs text-muted">{t("dash.subtitle")}</p>
        </div>
        <div className="flex items-center gap-2">
          <Link href="/personal" className="btn-ghost py-2 text-[11px]">
            <Wallet size={13} />
            {t("dash.openPersonal")}
          </Link>
          <button
            type="button"
            onClick={() => openQuickAdd({ tab: "expense" })}
            className="btn-primary py-2 text-[11px]"
          >
            <Plus size={13} strokeWidth={2.8} />
            {t("personal.addExpense")}
          </button>
        </div>
      </div>

      {state.personal.length === 0 && myGroups.length === 0 && (
        <FadeIn>
          <section className="card p-6">
            <EmptyState
              icon={<Sparkles size={18} />}
              title={t("dash.welcomeTitle")}
              body={t("dash.welcomeBody")}
              action={
                <div className="flex flex-wrap justify-center gap-2">
                  <Link
                    href="/groups"
                    onClick={startCreateSpace}
                    className="btn-primary py-2 text-[11px]"
                  >
                    <Plus size={12} /> {t("dash.firstSpace")}
                  </Link>
                  <button
                    type="button"
                    onClick={() => openQuickAdd({ tab: "expense" })}
                    className="btn-ghost py-2 text-[11px]"
                  >
                    {t("dash.firstExpense")}
                  </button>
                </div>
              }
            />
          </section>
        </FadeIn>
      )}

      <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 xl:grid-cols-12">
        {/* personal hero */}
        <FadeIn className="xl:col-span-7">
          <section className="relative h-full overflow-hidden rounded-3xl border border-line/10 bg-gradient-to-br from-raised/90 via-surface/80 to-surface/60 p-5 shadow-card backdrop-blur-xl sm:p-6">
            <div
              className="pointer-events-none absolute -end-24 -top-24 h-64 w-64 rounded-full blur-3xl"
              style={{ background: "radial-gradient(circle, rgb(var(--brand) / 0.22), transparent 65%)" }}
            />
            <div className="relative flex items-start justify-between">
              <div>
                <div className="flex items-center gap-2">
                  <span className="label">{t("dash.personalCard")}</span>
                  <Badge tone="neutral">
                    <Lock size={8} />
                    {t("misc.private")}
                  </Badge>
                </div>
                <div className="mt-2.5 flex flex-wrap gap-2">
                  {Object.entries(walletBalances)
                    .filter(([, v]) => Math.abs(v) > 0.005)
                    .map(([code, value]) => (
                      <div
                        key={code}
                        className="rounded-2xl border border-line/10 bg-white/[0.03] px-3 py-2 backdrop-blur-xl"
                      >
                        <p className="font-display text-[20px] font-semibold leading-none tracking-tight text-ink tabular-nums sm:text-[26px]">
                          <AnimatedMoney value={value} currency={code as CurrencyCode} locale={locale} />
                        </p>
                        <p className="mt-1 text-[9px] font-medium uppercase tracking-[0.14em] text-faint">{code}</p>
                      </div>
                    ))}
                  {Object.keys(walletBalances).length === 0 && (
                    <p className="font-display text-[34px] font-semibold leading-none tracking-[-0.035em] text-ink sm:text-[42px] tabular-nums">
                      <AnimatedMoney value={0} currency={base} locale={locale} />
                    </p>
                  )}
                </div>
              </div>
              <Link
                href="/personal"
                className="flex h-9 w-9 items-center justify-center rounded-full border border-line/15 bg-surface/60 text-muted transition hover:border-brand/40 hover:text-brand"
                aria-label={t("dash.openPersonal")}
              >
                <ArrowUpRight size={15} className="rtl:-scale-x-100" />
              </Link>
            </div>

            <div className="relative mt-5 grid grid-cols-2 gap-2.5 sm:max-w-sm">
              <div className="rounded-2xl border border-line/10 bg-surface/50 px-3 py-2.5">
                <p className="flex items-center gap-1.5 text-[10px] font-medium text-faint">
                  <ArrowDownLeft size={10} className="text-jade" /> {t("personal.income")}
                </p>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  {Object.entries(monthByCurrency)
                    .filter(([, v]) => v.income > 0.005)
                    .map(([code, v]) => (
                      <span key={code} className="text-[13px] font-semibold text-jade tabular-nums">
                        <AnimatedMoney value={v.income} currency={code as CurrencyCode} locale={locale} compact />
                      </span>
                    ))}
                  {Object.keys(monthByCurrency).length === 0 && (
                    <span className="text-[13px] font-semibold text-jade tabular-nums">
                      <AnimatedMoney value={0} currency={base} locale={locale} compact />
                    </span>
                  )}
                </div>
              </div>
              <div className="rounded-2xl border border-line/10 bg-surface/50 px-3 py-2.5">
                <p className="flex items-center gap-1.5 text-[10px] font-medium text-faint">
                  <ArrowUpRight size={10} className="text-rose" /> {t("personal.expenses")}
                </p>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  {Object.entries(monthByCurrency)
                    .filter(([, v]) => v.expense > 0.005)
                    .map(([code, v]) => (
                      <span key={code} className="text-[13px] font-semibold text-rose tabular-nums">
                        <AnimatedMoney value={v.expense} currency={code as CurrencyCode} locale={locale} compact />
                      </span>
                    ))}
                  {Object.keys(monthByCurrency).length === 0 && (
                    <span className="text-[13px] font-semibold text-rose tabular-nums">
                      <AnimatedMoney value={0} currency={base} locale={locale} compact />
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="relative mt-4 flex items-end justify-between gap-4">
              <div className="text-[10px] leading-relaxed text-faint">
                <p className="flex items-center gap-1.5">
                  <Scale size={10} /> {t("misc.ledgerBalanced")}
                </p>
                <p className="mt-0.5">
                  {state.fx.source === "live" ? t("personal.rateLive") : t("personal.rateSeed")} ·{" "}
                  {state.profile.baseCurrency}
                </p>
              </div>
              <div className="w-1/2 max-w-[220px] space-y-1">
                {Object.entries(sparkByCurrency).map(([code, vals]) => (
                  <Sparkline key={code} values={vals} tone="brand" height={24} />
                ))}
                {Object.keys(sparkByCurrency).length === 0 && <Sparkline values={[0, 0]} tone="brand" height={52} />}
              </div>
            </div>
          </section>
        </FadeIn>

        {/* shared summary + budgets */}
        <div className="grid gap-3.5 xl:col-span-5">
          <FadeIn delay={0.05}>
            <section className="card h-full p-5">
              <div className="flex items-start justify-between">
                <div>
                  <span className="label">{t("dash.groupsCard")}</span>
                  <div className="mt-2 flex flex-wrap gap-2">
                  {Object.entries(sharedByCurrency).map(([code, v]) => {
                    const net = round2(v.owed - v.owe);
                    return (
                      <div key={code}>
                        <p
                          className={cn(
                            "font-display text-[20px] font-semibold leading-none tabular-nums tracking-tight",
                            net > 0.005 ? "text-jade" : net < -0.005 ? "text-rose" : "text-ink",
                          )}
                        >
                          <AnimatedMoney value={Math.abs(net)} currency={code as CurrencyCode} locale={locale} signed={net > 0} />
                        </p>
                        <p className="mt-1 text-[10.5px] text-faint">
                          {net > 0 ? t("dash.owedToYou") : net < 0 ? t("dash.youOwe") : t("group.settled")}
                        </p>
                      </div>
                    );
                  })}
                  {Object.keys(sharedByCurrency).length === 0 && (
                    <p className="font-display text-[26px] font-semibold leading-none tabular-nums tracking-tight text-ink">
                      <AnimatedMoney value={0} currency={base} locale={locale} />
                    </p>
                  )}
                </div>
                </div>
                <Link href="/groups" aria-label={t("dash.openGroups")}>
                  <span className="flex h-9 w-9 items-center justify-center rounded-full border border-line/15 bg-surface/60 text-muted transition hover:border-violet/40 hover:text-violet">
                    <Users size={15} />
                  </span>
                </Link>
              </div>

              <div className="mt-4 flex flex-wrap items-center gap-2 text-[10.5px]">
                {Object.entries(sharedByCurrency).map(([code, v]) => (
                  <span key={code} className="contents">
                    {v.owed > 0.005 && (
                      <span className="flex items-center gap-1 rounded-full bg-jade/10 px-2 py-1 font-medium text-jade">
                        <ArrowDownLeft size={9} /> {formatMoney(v.owed, code as CurrencyCode, locale, { compact: true })}
                      </span>
                    )}
                    {v.owe > 0.005 && (
                      <span className="flex items-center gap-1 rounded-full bg-rose/10 px-2 py-1 font-medium text-rose">
                        <ArrowUpRight size={9} /> {formatMoney(v.owe, code as CurrencyCode, locale, { compact: true })}
                      </span>
                    )}
                  </span>
                ))}
                {pendingSettlements.length > 0 && (
                  <span className="flex items-center gap-1 rounded-full bg-amber/10 px-2 py-1 font-medium text-amber">
                    <RefreshCw size={9} /> {pendingSettlements.length} {t("dash.pending").toLowerCase()}
                  </span>
                )}
              </div>
            </section>
          </FadeIn>

          <FadeIn delay={0.1}>
            <section className="card p-5">
              <div className="mb-3 flex items-center justify-between">
                <span className="label">{t("dash.budgets")}</span>
                <Link href="/personal" className="text-[10px] font-medium text-faint hover:text-brand">
                  {t("common.viewAll")}
                </Link>
              </div>
              <div className="space-y-3">
                {budgetRows.map((budget) => {
                  const meta = categoryMeta(budget.category);
                  const tone = budget.progress >= 100 ? "rose" : budget.progress >= 80 ? "amber" : "brand";
                  const foreign = Object.entries(budget.spentByCurrency).filter(
                    ([code, amount]) => code !== base && amount > 0.005,
                  );
                  return (
                    <div key={budget.category}>
                      <div className="mb-1.5 flex items-center justify-between text-[10.5px]">
                        <span className="flex items-center gap-1.5 text-muted">
                          <CategoryIcon icon={meta.icon} tone={meta.tone} size="sm" className="!h-6 !w-6 !rounded-lg" />
                          {locale === "ar" ? meta.ar : meta.en}
                        </span>
                        <span className="tabular-nums text-faint">
                          {percent(budget.progress)}{" "}
                          <span className="text-[9px] text-faint/70">
                            · {formatMoney(budget.limit, base, locale, { compact: true })}
                          </span>
                        </span>
                      </div>
                      <ProgressBar value={budget.progress} tone={tone} />
                      {foreign.length > 0 && (
                        <p className="mt-1 flex flex-wrap gap-1">
                          {foreign.map(([code, amount]) => (
                            <span
                              key={code}
                              className="rounded-full border border-line/10 bg-ink/[0.03] px-1.5 py-0.5 text-[9px] font-medium tabular-nums text-muted"
                            >
                              {formatMoney(amount, code as CurrencyCode, locale, { compact: true })}
                            </span>
                          ))}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          </FadeIn>
        </div>

        {/* spaces */}
        <FadeIn delay={0.12} className="xl:col-span-5">
          <section className="card h-full p-5">
            <div className="mb-3 flex items-center justify-between">
              <span className="label">{t("dash.spaces")}</span>
              <Link href="/groups" className="text-[10px] font-medium text-faint hover:text-brand">
                {t("common.viewAll")}
              </Link>
            </div>
            {myGroups.length === 0 ? (
              <EmptyState
                icon={<Users size={18} />}
                title={t("dash.noGroups")}
                body={t("dash.noGroupsSub")}
                action={
                  <div className="flex flex-wrap justify-center gap-2">
                    <Link
                      href="/groups"
                      onClick={startCreateSpace}
                      className="btn-primary py-2 text-[11px]"
                    >
                      <Plus size={12} /> {t("dash.firstSpace")}
                    </Link>
                    <button
                      type="button"
                      onClick={() => openQuickAdd({ tab: "expense" })}
                      className="btn-ghost py-2 text-[11px]"
                    >
                      {t("dash.firstExpense")}
                    </button>
                  </div>
                }
              />
            ) : (
              <StaggerList className="space-y-2">
                {myGroups.map((group) => {
                  const net = groupBalances(group.id)[me.id] ?? 0;
                  return (
                    <StaggerItem key={group.id}>
                      <Link
                        href={`/groups/${group.id}`}
                        className="group flex items-center gap-3 rounded-2xl border border-line/10 bg-sunken/40 p-2.5 transition hover:border-line/20 hover:bg-sunken/70"
                      >
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-raised text-base">
                          {group.emoji}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center gap-1.5">
                            <span className="truncate text-[12px] font-semibold text-ink">{group.name}</span>
                            <span className="rounded-full bg-ink/[0.05] px-1.5 text-[9px] font-medium text-faint">
                              {group.currency}
                            </span>
                          </span>
                          <span className="mt-1 flex items-center gap-1">
                            {group.members.slice(0, 4).map((member) => (
                              <Avatar
                                key={member.userId}
                                name={member.name}
                                tone={member.avatarTone}
                                size="xs"
                                ring
                                className="-ms-1 first:ms-0 first:ring-0"
                              />
                            ))}
                            <span className="ms-1 text-[9.5px] text-faint">
                              {t("groups.memberCount", { n: group.members.length })}
                            </span>
                          </span>
                        </span>
                        <span className="text-end">
                          <span
                            className={cn(
                              "block text-[12px] font-semibold tabular-nums",
                              net > 0.005 ? "text-jade" : net < -0.005 ? "text-rose" : "text-faint",
                            )}
                          >
                            {formatMoney(net, group.currency, locale, { signed: net > 0 })}
                          </span>
                          <span className="mt-0.5 block text-[9px] text-faint">
                            {net > 0.005 ? t("dash.owedToYou") : net < -0.005 ? t("dash.youOwe") : t("group.settled")}
                          </span>
                        </span>
                        <ChevronRight size={14} className="shrink-0 text-faint rtl:rotate-180" />
                      </Link>
                    </StaggerItem>
                  );
                })}
              </StaggerList>
            )}
          </section>
        </FadeIn>

        {/* recent movement */}
        <FadeIn delay={0.16} className="xl:col-span-4">
          <section className="card h-full p-5">
            <div className="mb-3 flex items-center justify-between">
              <span className="label">{t("dash.recent")}</span>
              <Link href="/activity" className="text-[10px] font-medium text-faint hover:text-brand">
                {t("common.viewAll")}
              </Link>
            </div>
            <ul className="space-y-1">
              {recent.map((item) => {
                const meta = categoryMeta(item.category);
                return (
                  <li key={item.id}>
                    <Link href={item.href} className="flex items-center gap-2.5 rounded-xl px-1 py-2 transition hover:bg-raised/50">
                      <CategoryIcon icon={meta.icon} tone={meta.tone} size="sm" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[11.5px] font-medium text-ink">{item.title}</span>
                        <span className="block truncate text-[9.5px] text-faint">
                          {item.badge ? `${item.badge} · ` : ""}
                          {timeAgo(item.date, locale)}
                        </span>
                      </span>
                      <span
                        className={cn(
                          "shrink-0 text-[11px] font-semibold tabular-nums",
                          item.amount > 0 ? "text-jade" : "text-ink",
                        )}
                      >
                        {formatMoney(item.amount, item.currency as CurrencyCode, locale, { signed: item.amount > 0 })}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        </FadeIn>

        {/* quick actions */}
        <FadeIn delay={0.2} className="xl:col-span-3">
          <section className="card h-full p-5">
            <span className="label">{t("dash.quick")}</span>
            <div className="mt-3 grid grid-cols-2 gap-2">
              {[
                { label: t("personal.addExpense"), icon: ArrowUpRight, tone: "text-rose", action: () => openQuickAdd({ tab: "expense" }) },
                { label: t("personal.addIncome"), icon: ArrowDownLeft, tone: "text-jade", action: () => openQuickAdd({ tab: "income" }) },
                { label: t("form.groupTab"), icon: Users, tone: "text-violet", action: () => openQuickAdd({ tab: "group" }) },
              ].map((action) => (
                <motion.button
                  key={action.label}
                  type="button"
                  whileTap={{ scale: 0.96 }}
                  onClick={action.action}
                  className="flex min-h-[78px] flex-col items-start justify-between rounded-2xl border border-line/10 bg-sunken/40 p-3 text-start transition hover:border-line/20 hover:bg-sunken/70 xl:aspect-square xl:min-h-0"
                >
                  <action.icon size={16} className={action.tone} />
                  <span className="text-[10.5px] font-medium leading-tight text-ink">{action.label}</span>
                </motion.button>
              ))}
              <Link
                href="/groups"
                className="flex min-h-[78px] flex-col items-start justify-between rounded-2xl border border-line/10 bg-sunken/40 p-3 transition hover:border-line/20 hover:bg-sunken/70 xl:aspect-square xl:min-h-0"
              >
                <CircleDollarSign size={16} className="text-amber" />
                <span className="text-[10.5px] font-medium leading-tight text-ink">{t("groups.create")}</span>
              </Link>
            </div>
            <Link
              href="/personal"
              className="mt-3 flex items-center justify-between rounded-xl border border-line/10 px-3 py-2 text-[10.5px] text-muted transition hover:text-brand"
            >
              {t("personal.converter")}
              <ArrowRight size={12} className="rtl:rotate-180" />
            </Link>
          </section>
        </FadeIn>
      </div>
    </div>
  );
}
