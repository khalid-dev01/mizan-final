"use client";

import {
  ArrowDownLeft,
  ArrowRightLeft,
  ArrowUpRight,
  ChevronDown,
  KeyRound,
  Lock,
  RefreshCw,
  Search,
  Sparkles,
  Wallet,
} from "lucide-react";
import { motion } from "framer-motion";
import { useMemo, useState } from "react";
import { ExportMenu } from "@/components/export-menu";
import { PinBadge, PinSetupModal } from "@/components/pin-lock";
import { BarsChart, DonutChart, Sparkline } from "@/components/ui/charts";
import { AnimatedMoney, FadeIn } from "@/components/ui/motion";
import {
  Badge,
  CategoryIcon,
  EmptyState,
  ProgressBar,
  SectionHeading,
} from "@/components/ui/primitives";
import { isLiveCurrency, rateBetween } from "@/lib/currency";
import { exportPersonalCSV, exportPersonalPDF } from "@/lib/export";
import { budgetProgress, round2 } from "@/lib/finance";
import {
  categoryLabel,
  dayLabel,
  formatMoney,
  formatMonth,
  percent,
  timeAgo,
} from "@/lib/format";
import { formatAmountTyping, parseAmountInput } from "@/lib/settlement";
import { useMizan } from "@/lib/store";
import { CATEGORIES, categoryMeta, currencyMeta, CURRENCIES, type CategoryId, type CurrencyCode } from "@/lib/types";
import { cn, toneHex } from "@/lib/utils";

export default function PersonalPage() {
  const { state, t, locale, personalBalance, setLocale, openQuickAdd } = useMizan();

  const base = state.profile.baseCurrency;
  const balances = personalBalance();
  const walletBalances = useMemo(() => {
    const map: Record<string, number> = {};
    for (const txn of state.personal) {
      const sign = txn.type === "income" ? 1 : -1;
      map[txn.currency] = round2((map[txn.currency] ?? 0) + txn.amount * sign);
    }
    return map;
  }, [state.personal]);
  const [filter, setFilter] = useState<"all" | CategoryId>("all");
  const [query, setQuery] = useState("");
  const [pinOpen, setPinOpen] = useState(false);

  const monthTxns = useMemo(() => {
    const now = new Date();
    return state.personal.filter((txn) => {
      const date = new Date(txn.date);
      return date.getMonth() === now.getMonth() && date.getFullYear() === now.getFullYear();
    });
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

  const slicesByCurrency = useMemo(() => {
    const result: Record<string, { label: string; value: number; color: string; id: CategoryId }[]> = {};
    const currencies = [...new Set(monthTxns.map((t) => t.currency))];
    for (const code of currencies) {
      const totals = new Map<CategoryId, number>();
      for (const txn of monthTxns) {
        if (txn.type !== "expense" || txn.currency !== code) continue;
        totals.set(txn.category, (totals.get(txn.category) ?? 0) + txn.amount);
      }
      const sorted = [...totals.entries()].sort((a, b) => b[1] - a[1]);
      const top = sorted.slice(0, 5);
      const rest = sorted.slice(5).reduce((acc, [, value]) => acc + value, 0);
      const slices = top.map(([id, value]) => ({
        label: categoryLabel(id, locale),
        value,
        color: toneHex(categoryMeta(id).tone),
        id,
      }));
      if (rest > 0) slices.push({ label: categoryLabel("other", locale), value: rest, color: toneHex("muted"), id: "other" as CategoryId });
      result[code] = slices;
    }
    return result;
  }, [monthTxns, locale]);


  const sparkByCurrency = useMemo(() => {
    const currencies = [...new Set(state.personal.map((t) => t.currency))];
    const result: Record<string, number[]> = {};
    for (const code of currencies) {
      const txns = state.personal.filter((t) => t.currency === code);
      const bal = txns.reduce((acc, t) => acc + (t.type === "income" ? t.amount : -t.amount), 0);
      const values: number[] = [];
      let running = bal;
      for (let offset = 20; offset >= 0; offset -= 1) {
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

  const trendByCurrency = useMemo(() => {
    const currencies = [...new Set(state.personal.map((t) => t.currency))];
    const result: Record<string, { label: string; primary: number; secondary: number }[]> = {};
    const now = new Date();
    for (const code of currencies) {
      result[code] = Array.from({ length: 6 }).map((_, index) => {
        const date = new Date(now.getFullYear(), now.getMonth() - (5 - index), 1);
        const totals = state.personal
          .filter((txn) => txn.currency === code)
          .filter((txn) => {
            const d = new Date(txn.date);
            return d.getMonth() === date.getMonth() && d.getFullYear() === date.getFullYear();
          })
          .reduce(
            (acc, txn) => {
              if (txn.type === "income") acc.income += txn.amount;
              else acc.expense += txn.amount;
              return acc;
            },
            { income: 0, expense: 0 },
          );
        return {
          label: new Intl.DateTimeFormat(locale === "ar" ? "ar-EG-u-nu-latn" : "en-US", { month: "short" }).format(date),
          primary: round2(totals.expense),
          secondary: round2(totals.income),
        };
      });
    }
    return result;
  }, [state.personal, locale]);

  const budgets = useMemo(() => {
    const spendByCategory = new Map<CategoryId, Record<string, number>>();
    for (const txn of monthTxns) {
      if (txn.type !== "expense") continue;
      const cur = spendByCategory.get(txn.category) ?? {};
      cur[txn.currency] = round2((cur[txn.currency] ?? 0) + txn.amount);
      spendByCategory.set(txn.category, cur);
    }
    return state.budgets.map((budget) => {
      const spentByCurrency = spendByCategory.get(budget.category) ?? {};
      // Limits are denominated in the base currency: compare like with like.
      const spent = spentByCurrency[base] ?? 0;
      return { ...budget, spent, spentByCurrency, progress: budgetProgress(spent, budget.limit) };
    });
  }, [base, monthTxns, state.budgets]);

  const transactions = useMemo(() => {
    const text = query.trim().toLowerCase();
    return state.personal
      .filter((txn) => (filter === "all" ? true : txn.category === filter))
      .filter((txn) => (text ? txn.note.toLowerCase().includes(text) : true))
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  }, [state.personal, filter, query]);

  const grouped = useMemo(() => {
    const map = new Map<string, typeof transactions>();
    for (const txn of transactions) {
      const label = dayLabel(txn.date, locale);
      map.set(label, [...(map.get(label) ?? []), txn]);
    }
    return [...map.entries()];
  }, [transactions, locale]);

  const usedCategories = useMemo(() => {
    const set = new Set(state.personal.map((txn) => txn.category));
    return CATEGORIES.filter((category) => set.has(category.id));
  }, [state.personal]);

  const synced = state.personal.filter((txn) => txn.source === "group-sync");
  const reimbursedByCurrency = useMemo(() => {
    const map: Record<string, number> = {};
    for (const txn of state.personal) {
      if (txn.source !== "settlement" || txn.type !== "income") continue;
      map[txn.currency] = round2((map[txn.currency] ?? 0) + txn.amount);
    }
    return map;
  }, [state.personal]);

  return (
    <div className="space-y-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <p className="text-[11px] font-medium uppercase tracking-[0.16em] text-faint">
                {formatMonth(new Date().toISOString(), locale)}
              </p>
              <Badge tone="neutral">
                <Lock size={8} /> {t("misc.private")}
              </Badge>
            </div>
            <h1 className="mt-1.5 font-display text-[26px] font-semibold tracking-[-0.03em] text-ink sm:text-[30px]">
              {t("personal.title")}
            </h1>
            <p className="mt-1 text-xs text-muted">{t("personal.subtitle")}</p>
          </div>
          <div className="flex items-center gap-2">
            <ExportMenu
              onCsv={() => exportPersonalCSV({ profile: state.profile, transactions: state.personal })}
              onPdf={() =>
                exportPersonalPDF({
                  profile: state.profile,
                  transactions: state.personal,
                  locale,
                  balances,
                })
              }
            />
            <button
              type="button"
              onClick={() => setPinOpen(true)}
              className="btn-ghost py-2 text-[11px]"
            >
              <KeyRound size={13} />
              <PinBadge enabled={state.profile.pinEnabled} />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3.5 xl:grid-cols-12">
          {/* hero balance */}
          <FadeIn className="xl:col-span-5">
            <section className="relative h-full overflow-hidden rounded-3xl border border-line/10 bg-gradient-to-br from-raised/95 via-surface/85 to-surface/60 p-5 shadow-card">
              <div
                className="pointer-events-none absolute -start-16 -top-20 h-56 w-56 rounded-full blur-3xl"
                style={{ background: "radial-gradient(circle, rgb(var(--brand) / 0.2), transparent 65%)" }}
              />
              <div className="relative">
                <span className="label">{t("personal.balance")}</span>
                <div className="mt-2.5 flex flex-wrap gap-2">
                  {Object.entries(walletBalances)
                    .filter(([, v]) => Math.abs(v) > 0.005)
                    .map(([code, value]) => (
                      <div
                        key={code}
                        className="rounded-2xl border border-line/10 bg-white/[0.03] px-3 py-2 backdrop-blur-xl"
                      >
                        <p className="font-display text-[24px] font-semibold leading-none tracking-tight text-ink tabular-nums">
                          <AnimatedMoney value={value} currency={code as CurrencyCode} locale={locale} />
                        </p>
                        <p className="mt-1 text-[9px] font-medium uppercase tracking-[0.14em] text-faint">{code}</p>
                      </div>
                    ))}
                  {Object.keys(walletBalances).length === 0 && (
                    <p className="font-display text-[36px] font-semibold leading-none tracking-[-0.04em] text-ink tabular-nums">
                      <AnimatedMoney value={0} currency={base} locale={locale} />
                    </p>
                  )}
                </div>
                <div className="mt-4 grid grid-cols-3 gap-2">
                  {(
                    [
                      { label: t("personal.income"), tone: "text-jade", icon: ArrowDownLeft, pick: (v: { income: number; expense: number }) => v.income },
                      { label: t("personal.expenses"), tone: "text-rose", icon: ArrowUpRight, pick: (v: { income: number; expense: number }) => v.expense },
                      { label: t("personal.net"), tone: "text-brand", icon: Sparkles, pick: (v: { income: number; expense: number }) => round2(v.income - v.expense) },
                    ] as const
                  ).map((stat) => (
                    <div key={stat.label} className="rounded-xl border border-line/10 bg-surface/45 px-2.5 py-2">
                      <p className="flex items-center gap-1 text-[9px] font-medium uppercase tracking-wide text-faint">
                        <stat.icon size={9} /> {stat.label}
                      </p>
                      <div className="mt-1 space-y-0.5">
                        {Object.entries(monthByCurrency).map(([code, v]) => {
                          const val = stat.pick(v);
                          if (Math.abs(val) < 0.005) return null;
                          return (
                            <p key={code} className={cn("text-[11.5px] font-semibold tabular-nums", stat.tone)}>
                              {formatMoney(val, code as CurrencyCode, locale, { compact: true, signed: stat.label === t("personal.net") && val > 0 })}
                            </p>
                          );
                        })}
                        {Object.keys(monthByCurrency).length === 0 && (
                          <p className={cn("text-[11.5px] font-semibold tabular-nums", stat.tone)}>
                            {formatMoney(0, base, locale, { compact: true })}
                          </p>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
                <div className="mt-4 space-y-2">
                  {Object.entries(sparkByCurrency).map(([code, vals]) => (
                    <div key={code}>
                      <p className="mb-1 text-[9px] font-medium uppercase tracking-wide text-faint">{code}</p>
                      <Sparkline values={vals} tone="brand" height={36} />
                    </div>
                  ))}
                  {Object.keys(sparkByCurrency).length === 0 && <Sparkline values={[0, 0]} tone="brand" height={58} />}
                </div>
              </div>
            </section>
          </FadeIn>

          {/* category donut */}
          <FadeIn delay={0.05} className="xl:col-span-3">
            <section className="card flex h-full flex-col p-5">
              <span className="label">{t("personal.categoryBreakdown")}</span>
              <div className="mt-3 flex flex-1 flex-col items-center justify-center">
                {Object.keys(slicesByCurrency).length === 0 && (
                  <DonutChart
                    slices={[]}
                    size={148}
                    thickness={14}
                    centerLabel={t("personal.expenses")}
                    centerValue="0"
                  />
                )}
                {Object.entries(slicesByCurrency).map(([code, slices]) => (
                  <div key={code} className="mb-3 flex flex-col items-center">
                    <DonutChart
                      slices={slices}
                      size={120}
                      thickness={12}
                      centerLabel={code}
                      centerValue={formatMoney(
                        slices.reduce((a, s) => a + s.value, 0),
                        code as CurrencyCode,
                        locale,
                        { compact: true, hideSymbol: true },
                      )}
                    />
                    <ul className="mt-3 w-full space-y-1.5">
                      {slices.slice(0, 4).map((slice) => (
                        <li key={slice.label} className="flex items-center justify-between text-[10.5px]">
                          <span className="flex items-center gap-1.5 text-muted">
                            <span className="h-1.5 w-1.5 rounded-full" style={{ background: slice.color }} />
                            {slice.label}
                          </span>
                          <span className="tabular-nums text-faint">
                            {formatMoney(slice.value, code as CurrencyCode, locale, { compact: true })}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            </section>
          </FadeIn>

          {/* converter */}
          <FadeIn delay={0.1} className="xl:col-span-4">
            <ConverterCard />
          </FadeIn>

          {/* budgets */}
          <FadeIn delay={0.12} className="xl:col-span-7">
            <section className="card h-full p-5">
              <SectionHeading
                title={t("personal.budgets")}
                action={
                  <span className="text-[10px] text-faint">
                    {formatMoney(
                      budgets.reduce((acc, budget) => acc + budget.spent, 0),
                      base,
                      locale,
                      { compact: true },
                    )}{" "}
                    /{" "}
                    {formatMoney(
                      budgets.reduce((acc, budget) => acc + budget.limit, 0),
                      base,
                      locale,
                      { compact: true },
                    )}
                  </span>
                }
                className="!mb-1"
              />
              <p className="mb-3 text-[9.5px] leading-relaxed text-faint">
                {t("personal.budgetNote", { currency: base })}
              </p>
              <div className="grid gap-x-5 gap-y-3.5 sm:grid-cols-2">
                {budgets.map((budget) => {
                  const meta = categoryMeta(budget.category);
                  const tone = budget.progress >= 100 ? "rose" : budget.progress >= 80 ? "amber" : "brand";
                  const foreign = Object.entries(budget.spentByCurrency).filter(
                    ([code, amount]) => code !== base && amount > 0.005,
                  );
                  return (
                    <div key={budget.category}>
                      <div className="mb-1.5 flex items-center justify-between gap-2">
                        <span className="flex min-w-0 items-center gap-2 text-[11px] text-muted">
                          <CategoryIcon icon={meta.icon} tone={meta.tone} size="sm" className="!h-7 !w-7 !rounded-lg" />
                          <span className="truncate">{categoryLabel(budget.category, locale)}</span>
                        </span>
                        <span className={cn("shrink-0 text-[10px] font-semibold tabular-nums", tone === "rose" ? "text-rose" : tone === "amber" ? "text-amber" : "text-faint")}>
                          {percent(budget.progress)}
                        </span>
                      </div>
                      <ProgressBar value={budget.progress} tone={tone} />
                      <p className="mt-1 text-[9.5px] tabular-nums text-faint" dir="ltr">
                        {formatMoney(budget.spent, base, locale, { compact: true })}
                        {" / "}
                        {formatMoney(budget.limit, base, locale, { compact: true })}
                        {budget.progress >= 100 && (
                          <span className="ms-1 font-medium text-rose">· {t("personal.overBudget")}</span>
                        )}
                      </p>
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

          {/* trend */}
          <FadeIn delay={0.16} className="xl:col-span-5">
            <section className="card flex h-full flex-col p-5">
              <div className="mb-2 flex items-center justify-between">
                <span className="label">{t("personal.trend")}</span>
                <div className="flex items-center gap-2.5 text-[9px] text-faint">
                  <span className="flex items-center gap-1">
                    <span className="h-1.5 w-1.5 rounded-full bg-rose" /> {t("dash.out")}
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="h-1.5 w-1.5 rounded-full bg-jade/50" /> {t("dash.in")}
                  </span>
                </div>
              </div>
              <div className="mt-auto space-y-4">
                {Object.entries(trendByCurrency).map(([code, data]) => (
                  <div key={code}>
                    <p className="mb-1 text-[9px] font-medium uppercase tracking-wide text-faint">{code}</p>
                    <BarsChart data={data} height={100} primaryTone="rose" secondaryTone="jade" />
                  </div>
                ))}
                {Object.keys(trendByCurrency).length === 0 && <BarsChart data={[]} height={148} primaryTone="rose" secondaryTone="jade" />}
              </div>
            </section>
          </FadeIn>

          {/* transactions */}
          <FadeIn delay={0.18} className="xl:col-span-8">
            <section className="card h-full overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line/10 px-5 py-4">
                <div>
                  <h2 className="font-display text-[15px] font-semibold tracking-tight text-ink">
                    {t("personal.transactions")}
                  </h2>
                  <p className="mt-0.5 text-[10px] text-faint">
                    {transactions.length} · {formatMonth(new Date().toISOString(), locale)}
                  </p>
                </div>
                <div className="relative w-full sm:w-56">
                  <Search size={13} className="absolute inset-y-0 start-3 my-auto text-faint" />
                  <input
                    className="field !py-2 ps-8 text-[11.5px]"
                    placeholder={t("personal.searchTxn")}
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                  />
                </div>
              </div>

              <div className="no-scrollbar flex gap-1.5 overflow-x-auto border-b border-line/10 px-4 py-2.5">
                <button
                  type="button"
                  onClick={() => setFilter("all")}
                  className={cn(
                    "shrink-0 rounded-full px-3 py-1 text-[10.5px] font-medium transition",
                    filter === "all" ? "bg-brand text-brand-ink" : "bg-ink/[0.04] text-muted hover:text-ink",
                  )}
                >
                  {t("common.all")}
                </button>
                {usedCategories.map((category) => {
                  const active = filter === category.id;
                  return (
                    <button
                      key={category.id}
                      type="button"
                      onClick={() => setFilter(category.id)}
                      className={cn(
                        "shrink-0 rounded-full px-3 py-1 text-[10.5px] font-medium transition",
                        active ? "bg-brand text-brand-ink" : "bg-ink/[0.04] text-muted hover:text-ink",
                      )}
                    >
                      {locale === "ar" ? category.ar : category.en}
                    </button>
                  );
                })}
              </div>

              {transactions.length === 0 ? (
                <div className="p-6">
                  {state.personal.length === 0 ? (
                    <EmptyState
                      icon={<Wallet size={18} />}
                      title={t("personal.emptyAll")}
                      body={t("personal.emptyAllSub")}
                      action={
                        <button
                          type="button"
                          onClick={() => openQuickAdd({ tab: "expense" })}
                          className="btn-primary py-2 text-[11px]"
                        >
                          <Sparkles size={12} /> {t("personal.emptyCta")}
                        </button>
                      }
                    />
                  ) : (
                    <EmptyState icon={<Wallet size={18} />} title={t("personal.empty")} />
                  )}
                </div>
              ) : (
                <div className="scrollbar-slim max-h-[560px] overflow-y-auto">
                  {grouped.map(([label, items]) => (
                    <div key={label}>
                      <p className="sticky top-0 z-10 bg-surface/90 px-5 py-1.5 text-[9.5px] font-semibold uppercase tracking-[0.12em] text-faint backdrop-blur">
                        {label}
                      </p>
                      <ul className="divide-hair">
                        {items.map((txn) => {
                          const meta = categoryMeta(txn.category);
                          const income = txn.type === "income";
                          return (
                            <li key={txn.id} className="flex items-center gap-3 px-5 py-2.5 transition hover:bg-raised/30">
                              <CategoryIcon icon={meta.icon} tone={meta.tone} size="md" />
                              <div className="min-w-0 flex-1">
                                <p className="truncate text-[12px] font-medium text-ink">{txn.note}</p>
                                <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[9.5px] text-faint">
                                  <span>{categoryLabel(txn.category, locale)}</span>
                                  {txn.source === "group-sync" && (
                                    <span className="rounded-full bg-violet/10 px-1.5 py-0.5 font-medium text-violet">
                                      {txn.groupName ?? t("personal.groupSync")}
                                    </span>
                                  )}
                                  {txn.source === "settlement" && (
                                    <span className="rounded-full bg-jade/10 px-1.5 py-0.5 font-medium text-jade">
                                      {t("personal.reimbursement")}
                                    </span>
                                  )}
                                  {txn.currency !== base && (
                                    <span dir="ltr">
                                      {formatMoney(txn.amount, txn.currency, locale)}
                                    </span>
                                  )}
                                </div>
                              </div>
                              <div className="text-end">
                                <p
                                  className={cn(
                                    "text-[12px] font-semibold tabular-nums",
                                    income ? "text-jade" : "text-ink",
                                  )}
                                >
                                  {formatMoney(income ? txn.amount : -txn.amount, txn.currency, locale, { signed: true })}
                                </p>
                                <p className="text-[9px] text-faint">{timeAgo(txn.date, locale)}</p>
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </FadeIn>

          {/* privacy + sync */}
          <div className="space-y-3.5 xl:col-span-4">
            <FadeIn delay={0.2}>
              <section className="card p-5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <span className="label">{t("personal.pinTitle")}</span>
                    <p className="mt-1.5 text-[11px] leading-relaxed text-muted">{t("personal.pinSub")}</p>
                  </div>
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-brand/20 bg-brand/[0.08] text-brand">
                    <Lock size={17} />
                  </div>
                </div>
                <div className="mt-3 flex items-center justify-between gap-2">
                  {state.profile.pinEnabled ? (
                    <>
                      <span className="flex items-center gap-1.5 text-[10.5px] font-medium text-brand">
                        <span className="h-1.5 w-1.5 rounded-full bg-brand" /> {t("personal.pinActive")}
                      </span>
                      <button type="button" onClick={() => setPinOpen(true)} className="btn-ghost px-3 py-1.5 text-[10.5px]">
                        {t("pin.change")}
                      </button>
                    </>
                  ) : (
                    <>
                      <span className="text-[10.5px] text-faint">4 digits</span>
                      <button type="button" onClick={() => setPinOpen(true)} className="btn-primary px-3 py-1.5 text-[10.5px]">
                        {t("personal.setupPin")}
                      </button>
                    </>
                  )}
                </div>
              </section>
            </FadeIn>

            <FadeIn delay={0.24}>
              <section className="card p-5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <span className="label">{t("personal.walletSync")}</span>
                    <p className="mt-1.5 text-[11px] leading-relaxed text-muted">{t("personal.walletSyncSub")}</p>
                  </div>
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-violet/20 bg-violet/[0.08] text-violet">
                    <RefreshCw size={16} />
                  </div>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <div className="rounded-xl border border-line/10 bg-sunken/50 px-2.5 py-2">
                    <p className="text-[9px] uppercase tracking-wide text-faint">{t("personal.groupSync")}</p>
                    <p className="mt-0.5 text-[12px] font-semibold tabular-nums text-ink">{synced.length}</p>
                  </div>
                  <div className="rounded-xl border border-line/10 bg-sunken/50 px-2.5 py-2">
                    <p className="text-[9px] uppercase tracking-wide text-faint">{t("personal.reimbursement")}</p>
                    <div className="mt-0.5 flex flex-wrap gap-1">
                      {Object.entries(reimbursedByCurrency).map(([code, amt]) => (
                        <span key={code} className="text-[12px] font-semibold tabular-nums text-jade">
                          {formatMoney(amt, code as CurrencyCode, locale, { compact: true })}
                        </span>
                      ))}
                      {Object.keys(reimbursedByCurrency).length === 0 && (
                        <span className="text-[12px] font-semibold tabular-nums text-jade">
                          {formatMoney(0, base, locale, { compact: true })}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              </section>
            </FadeIn>

            <FadeIn delay={0.28}>
              <section className="card flex items-center justify-between gap-3 p-4">
                <div>
                  <p className="text-[11px] font-semibold text-ink">{t("common.language")}</p>
                  <p className="mt-0.5 text-[9.5px] text-faint">{t("settings.languageSub")}</p>
                </div>
                <div className="flex gap-1 rounded-full border border-line/10 bg-sunken/60 p-0.5">
                  {(["en", "ar"] as const).map((code) => (
                    <button
                      key={code}
                      type="button"
                      onClick={() => setLocale(code)}
                      className={cn(
                        "rounded-full px-2.5 py-1 text-[10px] font-semibold uppercase",
                        locale === code ? "bg-brand text-brand-ink" : "text-faint",
                      )}
                    >
                      {code === "en" ? "EN" : "ع"}
                    </button>
                  ))}
                </div>
              </section>
            </FadeIn>
          </div>
        </div>
        <PinSetupModal open={pinOpen} onClose={() => setPinOpen(false)} />
      </div>
  );
}

/* --------------------------------- converter -------------------------------- */

function ConverterCard() {
  const { state, t, locale, convert: convertMoney } = useMizan();
  const [from, setFrom] = useState<CurrencyCode>(state.profile.baseCurrency);
  const [to, setTo] = useState<CurrencyCode>(state.profile.baseCurrency === "USD" ? "EGP" : "USD");
  const [amount, setAmount] = useState("100");

  const numeric = parseAmountInput(amount, from);
  const result = convertMoney(numeric, from, to);
  const rate = rateBetween(from, to, state.fx.rates);
  const lastUpdated = new Date(state.fx.updatedAt);

  const swap = () => {
    setAmount((prev) => formatAmountTyping(prev, to));
    setFrom(to);
    setTo(from);
  };

  return (
    <section className="card flex h-full flex-col p-5">
      <div className="flex items-start justify-between">
        <div>
          <span className="label">{t("personal.converter")}</span>
          <p className="mt-1 text-[10px] text-faint">{t("personal.converterSub")}</p>
        </div>
        <span
          className={cn(
            "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[9px] font-semibold",
            state.fx.source === "live" ? "bg-jade/10 text-jade" : "bg-amber/10 text-amber",
          )}
        >
          <span className="h-1 w-1 rounded-full bg-current" />
          {state.fx.loading ? "…" : state.fx.source === "live" ? t("personal.rateLive") : t("personal.rateSeed")}
        </span>
      </div>

      <div className="mt-4 flex flex-1 flex-col justify-center">
        <div className="rounded-2xl border border-line/10 bg-sunken/50 p-3">
          <div className="flex items-center justify-between">
            <span className="text-[9.5px] uppercase tracking-[0.14em] text-faint">{t("personal.from")}</span>
            <CurrencySelect value={from} onChange={setFrom} rates={state.fx.rates} />
          </div>
          <input
            value={amount}
            onChange={(event) => setAmount(formatAmountTyping(event.target.value, from))}
            inputMode={from === "RWF" ? "numeric" : "decimal"}
            className="mt-1 w-full bg-transparent font-display text-2xl font-semibold tabular-nums text-ink outline-none"
            dir="ltr"
            aria-label={t("personal.from")}
          />
        </div>

        <div className="relative my-1.5 flex justify-center">
          <motion.button
            type="button"
            onClick={swap}
            whileTap={{ scale: 0.9 }}
            whileHover={{ rotate: 180 }}
            transition={{ type: "spring", stiffness: 260, damping: 18 }}
            className="relative z-10 flex h-8 w-8 items-center justify-center rounded-full border border-line/15 bg-raised text-muted shadow-sm transition hover:text-brand"
            aria-label="Swap currencies"
          >
            <ArrowRightLeft size={13} className="rotate-90" />
          </motion.button>
          <span className="absolute inset-x-0 top-1/2 h-px bg-line/10" />
        </div>

        <div className="rounded-2xl border border-brand/20 bg-brand/[0.06] p-3">
          <div className="flex items-center justify-between">
            <span className="text-[9.5px] uppercase tracking-[0.14em] text-brand/70">{t("personal.to")}</span>
            <CurrencySelect value={to} onChange={setTo} rates={state.fx.rates} tone="brand" />
          </div>
          <p className="mt-1 font-display text-2xl font-semibold tabular-nums text-brand" dir="ltr">
            {formatMoney(result, to, locale, { hideSymbol: true })}
            <span className="ms-1.5 text-[11px] font-medium text-brand/70">{currencyMeta(to).symbol}</span>
          </p>
        </div>
      </div>

      <div className="mt-3 border-t border-line/10 pt-2.5">
        <p className="flex items-center justify-between text-[9.5px] text-faint">
          <span dir="ltr">
            1 {from} = {rate.toFixed(4)} {to}
          </span>
          <span>{t("personal.rateUpdated", { time: lastUpdated.toLocaleTimeString(locale === "ar" ? "ar-EG-u-nu-latn" : "en-US", { hour: "2-digit", minute: "2-digit" }) })}</span>
        </p>
        {(!isLiveCurrency(from) || !isLiveCurrency(to)) && (
          <p className="mt-1 text-[9px] leading-relaxed text-faint/80">{t("misc.rateNote")}</p>
        )}
      </div>
    </section>
  );
}

function CurrencySelect({
  value,
  onChange,
  rates,
  tone = "ink",
}: {
  value: CurrencyCode;
  onChange: (next: CurrencyCode) => void;
  rates: Record<string, number>;
  tone?: "ink" | "brand";
}) {
  return (
    <div className="relative">
      <select
        value={value}
        onChange={(event) => onChange(event.target.value as CurrencyCode)}
        aria-label="Currency"
        className={cn(
          "cursor-pointer appearance-none rounded-full border border-line/10 bg-surface/70 py-0.5 pe-5 ps-2.5 text-[10px] font-semibold outline-none transition hover:border-brand/30",
          tone === "brand" ? "text-brand" : "text-ink",
        )}
      >
        {CURRENCIES.map((currency) => (
          <option key={currency.code} value={currency.code}>
            {currency.code} · {rates[currency.code] ? "•" : ""}
          </option>
        ))}
      </select>
      <ChevronDown size={10} className="pointer-events-none absolute inset-y-0 end-1.5 my-auto text-faint" />
    </div>
  );
}
