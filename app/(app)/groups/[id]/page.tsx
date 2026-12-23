"use client";

import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  BadgeCheck,
  Check,
  CheckCheck,
  CircleAlert,
  Clock,
  FileText,
  HandCoins,
  Info,
  Lock,
  Pause,
  Pencil,
  Play,
  Plus,
  Receipt,
  Scale,
  Settings,
  ShieldCheck,
  Trash2,
  UserPlus,
} from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { GroupExpenseForm } from "@/components/expense-form";
import { ExportMenu } from "@/components/export-menu";
import { GroupAlertsCard } from "@/components/groups/group-alerts-card";
import { GroupSettingsDialog, InviteCode, InviteFriendsDialog } from "@/components/groups/group-dialogs";
import { AnimatedMoney } from "@/components/ui/motion";
import {
  Avatar,
  Badge,
  CategoryIcon,
  EmptyState,
  Field,
  Modal,
  Segmented,
  Switch,
  Tabs,
} from "@/components/ui/primitives";
import { debtReason, pairwiseBalances, round2 } from "@/lib/finance";
import {
  canViewAuditEntry,
  canViewExpense,
  canViewSettlement,
  settlementDefaultPrivate,
} from "@/lib/privacy";
import {
  formatAmountInput,
  formatAmountTyping,
  parseAmountInput,
  payableForPair,
  validateSettlementAmount,
} from "@/lib/settlement";
import { exportGroupCSV, exportGroupPDF } from "@/lib/export";
import { categoryLabel, formatDate, formatMoney, formatDateTime, timeAgo } from "@/lib/format";
import { useMizan } from "@/lib/store";
import type { AuditAction, AuditEntry, CurrencyCode, Expense, Settlement } from "@/lib/types";
import { categoryMeta } from "@/lib/types";
import { cn } from "@/lib/utils";

type TabId = "expenses" | "balances" | "members" | "audit";

export default function GroupPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const {
    state,
    t,
    locale,
    groupBalances,
    toast,
    confirmSettlement,
    declineSettlement,
    cancelSettlement,
    setMemberStatus,
    removeMember,
    setReceiptPolicy,
    setPublicBalances,
    hasMore,
    loadMore,
  } = useMizan();
  const me = state.profile;
  const rawId = (params as { id?: string | string[] } | null)?.id;
  const groupId = Array.isArray(rawId) ? rawId[0] : rawId ?? "";

  const group = state.groups.find((candidate) => candidate.id === groupId);
  const [tab, setTab] = useState<TabId>("expenses");
  const [composeOpen, setComposeOpen] = useState(false);
  const [editing, setEditing] = useState<Expense | null>(null);
  const [settleTarget, setSettleTarget] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [auditFilter, setAuditFilter] = useState<"all" | "expense" | "settlement" | "member">("all");

  if (!group) {
    return (
      <div className="card p-8 text-center">
        <p className="text-sm text-muted">{t("group.notFound")}</p>
        <Link href="/groups" className="btn-primary mt-3 inline-flex py-2 text-[11px]">
          {t("group.backToGroups")}
        </Link>
      </div>
    );
  }

  const isMember = group.members.some((member) => member.userId === me.id);
  if (!isMember) {
    return (
      <div className="card mx-auto max-w-md p-8 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-amber/10 text-amber">
          <Lock size={20} />
        </div>
        <h1 className="mt-3 font-display text-lg font-semibold text-ink">{group.name}</h1>
        <p className="mt-1.5 text-xs leading-relaxed text-muted">
          {locale === "ar"
            ? "هذه المساحة للأعضاء المدعوين فقط. استخدم رمز الدعوة للانضمام."
            : "This space is visible to invited members only. Use the invite code to join."}
        </p>
        <Link href="/groups" className="btn-primary mt-4 inline-flex py-2 text-[11px]">
          {t("group.backToGroups")}
        </Link>
      </div>
    );
  }

  const myMembership = group.members.find((member) => member.userId === me.id)!;
  const isAdmin = myMembership.role === "admin";
  /** The full ledger is admin-only unless the admin shares it with the space. */
  const canSeeLedger = isAdmin || Boolean(group.publicBalances);

  // Private records of other members never reach this viewer's lists, totals,
  // direct transfers or exports (cloud RLS also filters them server-side).
  const expenses = state.expenses
    .filter(
      (expense) =>
        expense.groupId === group.id && canViewExpense(expense, me.id, isAdmin),
    )
    .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  const settlements = state.settlements
    .filter(
      (settlement) =>
        settlement.groupId === group.id && canViewSettlement(settlement, me.id, isAdmin),
    )
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  const balances = groupBalances(group.id);
  const transfers = pairwiseBalances(expenses, settlements);
  const myNet = balances[me.id] ?? 0;
  const memberName = (userId: string) =>
    group.members.find((member) => member.userId === userId)?.name ?? "Member";

  const pendingIncoming = settlements.filter(
    (settlement) => settlement.status === "pending" && settlement.to === me.id,
  );
  const pendingOutgoing = settlements.filter(
    (settlement) => settlement.status === "pending" && settlement.from === me.id,
  );
  const owedToMe = transfers.filter((transfer) => transfer.to === me.id);
  const iOwe = transfers.filter((transfer) => transfer.from === me.id);
  const pendingTo = (userId: string) =>
    settlements.find(
      (settlement) =>
        settlement.status === "pending" && settlement.from === me.id && settlement.to === userId,
    );
  const confirmedSettlements = settlements.filter((settlement) => settlement.status === "confirmed");
  const ledgerTotal = round2(Object.values(balances).reduce((acc, value) => acc + value, 0));

  const audit = state.audit
    .filter((entry) => entry.groupId === group.id)
    .filter((entry) => canViewAuditEntry(entry, me.id, isAdmin, state.expenses, state.settlements))
    .filter((entry) => (auditFilter === "all" ? true : entry.entity === auditFilter))
    .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());

  const onCsv = () =>
    exportGroupCSV({
      group,
      expenses,
      settlements,
      memberName,
    });
  const onPdf = () =>
    exportGroupPDF({
      group,
      expenses,
      settlements,
      memberName,
      balances,
    });

  const settleTransfers = transfers.filter((transfer) => transfer.from === me.id);

  return (
    <div className="space-y-5">
      {/* header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 items-start gap-3">
          <Link
            href="/groups"
            className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-line/10 text-muted transition hover:text-ink"
            aria-label={t("group.backToGroups")}
          >
            <ArrowLeft size={14} className="rtl:rotate-180" />
          </Link>
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-line/10 bg-raised text-2xl">
            {group.emoji}
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-display text-[24px] font-semibold tracking-[-0.03em] text-ink sm:text-[27px]">
                {group.name}
              </h1>
              <Badge tone="violet">{group.currency}</Badge>
              {isAdmin && <Badge tone="brand">{t("common.admin")}</Badge>}
            </div>
            <p className="mt-1 max-w-lg text-[11.5px] leading-relaxed text-muted">{group.description}</p>
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              <span className="flex items-center -space-x-1.5 rtl:space-x-reverse">
                {group.members.map((member) => (
                  <Avatar
                    key={member.userId}
                    name={member.name}
                    tone={member.avatarTone}
                    size="xs"
                    ring
                    className={cn("ring-1 ring-canvas", member.status === "paused" && "opacity-50")}
                  />
                ))}
              </span>
              <span className="text-[10px] text-faint">{t("groups.memberCount", { n: group.members.length })}</span>
              <span className="chip text-[9.5px] text-faint">
                <Receipt size={9} />
                {group.receiptPolicy === "mandatory" ? t("groups.receiptMandatory") : t("groups.receiptOptional")}
              </span>
              <InviteCode code={group.inviteCode} />
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setInviteOpen(true)}
            className="btn-ghost py-2 text-[11px]"
          >
            <UserPlus size={13} />
            {t("group.inviteFriends")}
          </button>
          {isAdmin && (
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="flex h-9 w-9 items-center justify-center rounded-full border border-line/10 text-muted transition hover:border-brand/30 hover:text-brand"
              aria-label={t("group.settingsTitle")}
              title={t("group.settingsTitle")}
            >
              <Settings size={14} />
            </button>
          )}
          <ExportMenu onCsv={onCsv} onPdf={onPdf} compact />
          <button type="button" onClick={() => setComposeOpen(true)} className="btn-primary py-2 text-[11px]">
            <Plus size={13} strokeWidth={2.8} />
            {t("group.addExpense")}
          </button>
        </div>
      </div>

      {isAdmin && (
        <GroupSettingsDialog
          group={group}
          open={settingsOpen}
          onClose={() => setSettingsOpen(false)}
        />
      )}

      <InviteFriendsDialog
        group={group}
        open={inviteOpen}
        onClose={() => setInviteOpen(false)}
      />

      {/* position */}
      <div className="grid grid-cols-3 gap-2.5">
        <div
          className={cn(
            "rounded-2xl border p-3.5",
            myNet > 0.005 ? "border-jade/20 bg-jade/[0.06]" : myNet < -0.005 ? "border-rose/20 bg-rose/[0.05]" : "border-line/10 bg-sunken/40",
          )}
        >
          <p className="flex items-center gap-1.5 text-[9.5px] font-medium uppercase tracking-wide text-muted">
            {myNet > 0.005 ? <ArrowUpRight size={10} /> : myNet < -0.005 ? <ArrowLeft size={10} className="rotate-45" /> : <Check size={10} />}
            {myNet > 0.005 ? t("group.owedToYou") : myNet < -0.005 ? t("group.youOwe") : t("group.settled")}
          </p>
          <p
            className={cn(
              "mt-1.5 font-display text-[19px] font-semibold tabular-nums tracking-tight sm:text-[23px]",
              myNet > 0.005 ? "text-jade" : myNet < -0.005 ? "text-rose" : "text-ink",
            )}
          >
            <AnimatedMoney value={Math.abs(myNet)} currency={group.currency} locale={locale} />
          </p>
        </div>
        <div className="rounded-2xl border border-amber/15 bg-amber/[0.05] p-3.5">
          <p className="flex items-center gap-1.5 text-[9.5px] font-medium uppercase tracking-wide text-muted">
            <Clock size={10} /> {t("group.pendingConfirm")}
          </p>
          <p className="mt-1.5 font-display text-[19px] font-semibold tabular-nums text-amber sm:text-[23px]">
            {pendingIncoming.length + pendingOutgoing.length}
          </p>
        </div>
        <div className="rounded-2xl border border-line/10 bg-sunken/40 p-3.5">
          <p className="flex items-center gap-1.5 text-[9.5px] font-medium uppercase tracking-wide text-muted">
            <Scale size={10} /> {t("misc.ledgerBalanced")}
          </p>
          <p className="mt-1.5 font-display text-[19px] font-semibold tabular-nums text-ink sm:text-[23px]" dir="ltr">
            {formatMoney(ledgerTotal, group.currency, locale, { hideSymbol: true })}
          </p>
        </div>
      </div>

      {/* pending confirmations */}
      {(pendingIncoming.length > 0 || pendingOutgoing.length > 0) && (
        <div className="space-y-2">
          {pendingIncoming.map((settlement) => (
            <div
              key={settlement.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber/25 bg-amber/[0.06] px-4 py-3"
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <Avatar name={memberName(settlement.from)} tone={group.members.find((m) => m.userId === settlement.from)?.avatarTone} size="sm" />
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-1.5 text-[11.5px] font-semibold text-ink">
                    {t("settle.incomingTitle", { name: memberName(settlement.from) })}
                    {settlement.isPrivate && <PrivateBadge />}
                  </p>
                  <p className="truncate text-[10px] text-muted">
                    {t("settle.incomingBody", {
                      amount: formatMoney(settlement.amount, group.currency, locale),
                    })}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    declineSettlement(settlement.id);
                    toast(t("toast.settlementDeclined"), "warn");
                  }}
                  className="btn-quiet px-2.5 py-1.5 text-[10px]"
                >
                  {t("settle.decline")}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    confirm(settlement.id);
                  }}
                  className="btn-primary px-3 py-1.5 text-[10.5px]"
                >
                  <CheckCheck size={12} /> {t("settle.confirm")}
                </button>
              </div>
            </div>
          ))}
          {pendingOutgoing.map((settlement) => (
            <div
              key={settlement.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-line/10 bg-sunken/40 px-4 py-2.5"
            >
              <p className="flex flex-wrap items-center gap-2 text-[10.5px] text-muted">
                <Clock size={11} className="text-amber" />
                {t("group.pendingOut", { name: memberName(settlement.to) })} ·{" "}
                <span className="font-semibold text-ink">
                  {formatMoney(settlement.amount, group.currency, locale)}
                </span>
                {settlement.isPrivate && <PrivateBadge />}
              </p>
              <div className="flex items-center gap-2">
                <span className="text-[9px] uppercase tracking-wide text-faint">
                  {timeAgo(settlement.createdAt, locale)}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    cancelSettlement(settlement.id);
                    toast(t("toast.settlementCancelled"), "warn");
                  }}
                  className="btn-quiet px-2.5 py-1.5 text-[10px] text-muted"
                >
                  {t("settle.cancel")}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <Tabs
        value={tab}
        onChange={(next) => setTab(next as TabId)}
        layoutId={`group-${group.id}`}
        tabs={[
          { id: "expenses", label: t("group.tab.expenses"), count: expenses.length },
          { id: "balances", label: t("group.tab.balances"), count: canSeeLedger ? transfers.length : undefined },
          { id: "members", label: t("group.tab.members"), count: group.members.length },
          { id: "audit", label: t("group.tab.audit") },
        ]}
      />

      {tab === "expenses" && (
        <div className="grid grid-cols-1 gap-3.5 xl:grid-cols-12">
          <section className="card overflow-hidden xl:col-span-8">
            <div className="flex items-center justify-between border-b border-line/10 px-5 py-3.5">
              <div>
                <h2 className="font-display text-[14px] font-semibold tracking-tight text-ink">
                  {t("group.expensesTitle")}
                </h2>
                <p className="mt-0.5 text-[10px] text-faint">
                  {t("group.expenseCount", { n: expenses.length })} · {group.currency}
                </p>
              </div>
              <span className="hidden items-center gap-1.5 text-[9.5px] text-faint sm:flex">
                <ShieldCheck size={11} className="text-jade" /> {t("group.immutableHint")}
              </span>
            </div>

            {expenses.length === 0 ? (
              <div className="p-6">
                <EmptyState
                  icon={<Receipt size={18} />}
                  title={t("group.noExpenses")}
                  action={
                    <button type="button" onClick={() => setComposeOpen(true)} className="btn-primary py-2 text-[11px]">
                      <Plus size={12} /> {t("group.addExpense")}
                    </button>
                  }
                />
              </div>
            ) : (
              <ul className="divide-hair">
                {expenses.map((expense) => (
                  <ExpenseRow
                    key={expense.id}
                    expense={expense}
                    myId={me.id}
                    memberName={memberName}
                    group={group}
                    onEdit={() => setEditing(expense)}
                  />
                ))}
              </ul>
            )}
            <div className="flex items-center gap-2 border-t border-line/10 bg-sunken/30 px-5 py-2.5 text-[9.5px] leading-relaxed text-faint">
              <Info size={11} className="shrink-0" /> {t("group.immutableHint")}
            </div>
          </section>

          <aside className="space-y-3.5 xl:col-span-4">
            <section className="card p-4">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-[13px] font-semibold text-ink">{t("group.balancesTitle")}</h2>
                <button
                  type="button"
                  onClick={() => setTab("balances")}
                  className="text-[9.5px] font-medium text-faint hover:text-brand"
                >
                  {t("common.viewAll")}
                </button>
              </div>
              <div className="mt-2.5 space-y-2">
                {!canSeeLedger ? (
                  <p className="flex items-start gap-2 rounded-xl bg-sunken/40 px-3 py-2.5 text-[10.5px] leading-relaxed text-muted">
                    <Lock size={11} className="mt-0.5 shrink-0" /> {t("group.ledgerPrivate")}
                  </p>
                ) : transfers.length === 0 ? (
                  <p className="rounded-xl bg-jade/[0.06] px-3 py-2.5 text-[10.5px] text-jade">{t("group.noTransfers")}</p>
                ) : (
                  transfers.slice(0, 3).map((transfer) => (
                    <div key={`${transfer.from}-${transfer.to}`} className="flex items-center gap-2 rounded-xl border border-line/10 bg-sunken/40 px-2.5 py-2">
                      <Avatar name={memberName(transfer.from)} tone={group.members.find((m) => m.userId === transfer.from)?.avatarTone} size="xs" />
                      <ArrowRight size={10} className="shrink-0 text-faint rtl:rotate-180" />
                      <Avatar name={memberName(transfer.to)} tone={group.members.find((m) => m.userId === transfer.to)?.avatarTone} size="xs" />
                      <span className="min-w-0 flex-1 truncate text-[10px] text-muted">
                        {transfer.from === me.id ? t("common.you") : memberName(transfer.from).split(" ")[0]}
                        {" → "}
                        {transfer.to === me.id ? t("common.you") : memberName(transfer.to).split(" ")[0]}
                      </span>
                      <span className="shrink-0 text-[10px] font-semibold tabular-nums text-ink">
                        {formatMoney(transfer.amount, group.currency, locale, { compact: true })}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </section>

            <section className="card p-4">
              <div className="flex items-start gap-2">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-brand/10 text-brand">
                  <Scale size={14} />
                </span>
                <div>
                  <p className="text-[11px] font-semibold text-ink">{t("group.roundingRule")}</p>
                  <p className="mt-1 text-[10px] leading-relaxed text-muted">{t("group.roundingHint")}</p>
                </div>
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2 border-t border-line/10 pt-3 text-[9.5px] text-faint">
                <span>{locale === "ar" ? "العملة الثابتة" : "Fixed currency"}</span>
                <span className="text-end font-semibold text-ink">{group.currency}</span>
                <span>{locale === "ar" ? "الإيصالات" : "Receipts"}</span>
                <span className="text-end font-semibold text-ink">
                  {group.receiptPolicy === "mandatory" ? t("common.required") : t("common.optional")}
                </span>
              </div>
            </section>
          </aside>
        </div>
      )}

      {tab === "balances" && (
        <div className="grid grid-cols-1 gap-3.5 xl:grid-cols-12">
          <section className="card p-5 xl:col-span-12">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-[14px] font-semibold text-ink">{t("group.yourPosition")}</h2>
                <p className="mt-0.5 text-[10px] text-faint">{t("group.personalSub")}</p>
              </div>
              <p
                className={cn(
                  "font-display text-[19px] font-semibold tabular-nums tracking-tight sm:text-[22px]",
                  myNet > 0.005 ? "text-jade" : myNet < -0.005 ? "text-rose" : "text-ink",
                )}
              >
                {formatMoney(myNet, group.currency, locale, { signed: myNet > 0 })}
              </p>
            </div>

            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              {/* owed to you */}
              <div className="rounded-2xl border border-jade/20 bg-jade/[0.05] p-3.5">
                <p className="flex items-center gap-1.5 text-[9.5px] font-semibold uppercase tracking-wide text-jade">
                  <ArrowUpRight size={11} /> {t("group.owedToYou")}
                </p>
                {owedToMe.length === 0 ? (
                  <p className="mt-2 text-[10.5px] text-faint">{t("group.noDirectDebts")}</p>
                ) : (
                  <ul className="mt-2 space-y-1.5">
                    {owedToMe.map((transfer) => (
                      <li
                        key={`owed-${transfer.from}`}
                        className="flex items-center gap-2 rounded-xl border border-line/10 bg-surface/60 px-2.5 py-2"
                      >
                        <Avatar
                          name={memberName(transfer.from)}
                          tone={group.members.find((m) => m.userId === transfer.from)?.avatarTone}
                          size="xs"
                        />
                        <span className="min-w-0 flex-1 truncate text-[11px] font-medium text-ink">
                          {memberName(transfer.from)}
                        </span>
                        <span className="shrink-0 text-[11px] font-semibold tabular-nums text-jade">
                          {formatMoney(transfer.amount, group.currency, locale)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {/* you owe, with a direct settle button per person */}
              <div className="rounded-2xl border border-rose/20 bg-rose/[0.04] p-3.5">
                <p className="flex items-center gap-1.5 text-[9.5px] font-semibold uppercase tracking-wide text-rose">
                  <ArrowLeft size={11} className="rotate-45" /> {t("group.youOwe")}
                </p>
                {iOwe.length === 0 ? (
                  <p className="mt-2 text-[10.5px] text-faint">{t("group.noDirectDebts")}</p>
                ) : (
                  <ul className="mt-2 space-y-1.5">
                    {iOwe.map((transfer) => {
                      const pending = pendingTo(transfer.to);
                      return (
                        <li
                          key={`owe-${transfer.to}`}
                          className="flex flex-wrap items-center gap-2 rounded-xl border border-line/10 bg-surface/60 px-2.5 py-2"
                        >
                          <Avatar
                            name={memberName(transfer.to)}
                            tone={group.members.find((m) => m.userId === transfer.to)?.avatarTone}
                            size="xs"
                          />
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-[11px] font-medium text-ink">{memberName(transfer.to)}</p>
                            <p className="text-[10px] font-semibold tabular-nums text-rose" dir="ltr">
                              {formatMoney(transfer.amount, group.currency, locale)}
                            </p>
                          </div>
                          {pending ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-amber/10 px-2 py-1 text-[9px] font-semibold text-amber">
                              <Clock size={9} /> {t("group.pendingConfirm")}
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setSettleTarget(transfer.to)}
                              className="btn-primary px-2.5 py-1.5 text-[10px]"
                            >
                              <HandCoins size={11} /> {t("group.settle")}
                            </button>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </div>
          </section>

          <section className="card p-5 xl:col-span-7">
            <h2 className="font-display text-[14px] font-semibold text-ink">{t("group.balancesTitle")}</h2>
            <p className="mt-0.5 text-[10px] text-faint">{t("group.balancesSub")}</p>

            {!canSeeLedger && (
              <div className="mt-4 flex items-start gap-2.5 rounded-2xl border border-line/10 bg-sunken/40 px-4 py-4">
                <Lock size={14} className="mt-0.5 shrink-0 text-muted" />
                <p className="text-[11px] leading-relaxed text-muted">{t("group.ledgerPrivate")}</p>
              </div>
            )}

            {canSeeLedger && (transfers.length === 0 ? (
              <div className="mt-4 rounded-2xl border border-jade/20 bg-jade/[0.05] px-4 py-5 text-center">
                <CheckCheck size={18} className="mx-auto text-jade" />
                <p className="mt-2 text-[11.5px] font-medium text-jade">{t("group.noTransfers")}</p>
              </div>
            ) : (
              <ul className="mt-4 space-y-2.5">
                {transfers.map((transfer) => {
                  const reason = debtReason(expenses, transfer.from, transfer.to);
                  const iAmPayer = transfer.from === me.id;
                  const iAmPayee = transfer.to === me.id;
                  return (
                    <li
                      key={`${transfer.from}-${transfer.to}-${transfer.amount}`}
                      className={cn(
                        "rounded-2xl border p-3.5",
                        iAmPayer
                          ? "border-rose/20 bg-rose/[0.04]"
                          : iAmPayee
                            ? "border-jade/20 bg-jade/[0.04]"
                            : "border-line/10 bg-sunken/40",
                      )}
                    >
                      <div className="flex flex-wrap items-center gap-2.5">
                        <Avatar name={memberName(transfer.from)} tone={group.members.find((m) => m.userId === transfer.from)?.avatarTone} size="sm" />
                        <div className="min-w-0 flex-1">
                          <p className="text-[11.5px] font-medium text-ink">
                            {iAmPayer
                              ? t("group.youOweMember", { name: memberName(transfer.to) })
                              : iAmPayee
                                ? t("group.memberOwesYou", { name: memberName(transfer.from) })
                                : `${memberName(transfer.from)} → ${memberName(transfer.to)}`}
                          </p>
                          {reason && (
                            <p className="mt-0.5 truncate text-[9.5px] text-faint">
                              {t("group.reasonFor", {
                                title: reason.title,
                                date: formatDate(reason.date, locale),
                              })}
                            </p>
                          )}
                        </div>
                        <p
                          className={cn(
                            "font-display text-[15px] font-semibold tabular-nums",
                            iAmPayer ? "text-rose" : iAmPayee ? "text-jade" : "text-ink",
                          )}
                        >
                          {formatMoney(transfer.amount, group.currency, locale)}
                        </p>
                        {iAmPayer ? (
                          <button
                            type="button"
                            onClick={() => setSettleTarget(transfer.to)}
                            className="btn-primary px-3 py-1.5 text-[10.5px]"
                          >
                            <HandCoins size={12} /> {t("group.settle")}
                          </button>
                        ) : (
                          <Badge tone={iAmPayee ? "positive" : "neutral"}>
                            {iAmPayee ? t("group.owedToYou") : t("group.settled")}
                          </Badge>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            ))}

            {canSeeLedger && (
            <div className="mt-5 border-t border-line/10 pt-4">
              <h3 className="text-[11px] font-semibold uppercase tracking-[0.12em] text-faint">
                {t("group.membersTitle")}
              </h3>
              <ul className="mt-2 space-y-1.5">
                {group.members.map((member) => {
                  const net = balances[member.userId] ?? 0;
                  return (
                    <li key={member.userId} className="flex items-center gap-2.5 rounded-xl px-1 py-1.5">
                      <Avatar name={member.name} tone={member.avatarTone} size="sm" />
                      <span className="min-w-0 flex-1 truncate text-[11.5px] text-muted">
                        {member.userId === me.id ? t("common.you") : member.name}
                        {member.status === "paused" && (
                          <span className="ms-1.5 text-[9px] uppercase text-amber">{t("common.paused")}</span>
                        )}
                      </span>
                      {canSeeLedger && (
                        <span
                          className={cn(
                            "text-[11px] font-semibold tabular-nums",
                            net > 0.005 ? "text-jade" : net < -0.005 ? "text-rose" : "text-faint",
                          )}
                        >
                          {formatMoney(net, group.currency, locale, { signed: net > 0 })}
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
            )}
          </section>

          <section className="card xl:col-span-5">
            <div className="flex items-center justify-between border-b border-line/10 px-5 py-3.5">
              <h2 className="font-display text-[14px] font-semibold text-ink">{t("group.settlementHistory")}</h2>
              <Badge tone="neutral">{settlements.length}</Badge>
            </div>
            {settlements.length === 0 ? (
              <p className="px-5 py-6 text-center text-[11px] text-faint">{t("group.noSettlements")}</p>
            ) : (
              <ul className="divide-hair">
                {settlements.map((settlement) => (
                  <SettlementRow
                    key={settlement.id}
                    settlement={settlement}
                    meId={me.id}
                    memberName={memberName}
                    tone={(userId) => group.members.find((m) => m.userId === userId)?.avatarTone}
                    currency={group.currency}
                    onConfirm={() => confirm(settlement.id)}
                  />
                ))}
              </ul>
            )}
            <div className="border-t border-line/10 px-5 py-3 text-[9.5px] leading-relaxed text-faint">
              {t("settle.sub")}
            </div>
          </section>
        </div>
      )}

      {tab === "members" && (
        <div className="grid grid-cols-1 gap-3.5 xl:grid-cols-12">
          <section className="card p-5 xl:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-[14px] font-semibold text-ink">{t("group.membersTitle")}</h2>
              <div className="flex items-center gap-2">
                <span className="text-[10px] text-faint">{t("groups.memberCount", { n: group.members.length })}</span>
                <button
                  type="button"
                  onClick={() => setInviteOpen(true)}
                  className="btn-ghost px-2.5 py-1 text-[10px]"
                >
                  <UserPlus size={11} /> {t("group.inviteFriends")}
                </button>
              </div>
            </div>
            <ul className="mt-3 space-y-2">
              {group.members.map((member) => {
                const net = balances[member.userId] ?? 0;
                const isSelf = member.userId === me.id;
                const showNet = canSeeLedger || isSelf;
                return (
                  <li
                    key={member.userId}
                    className="flex flex-wrap items-center gap-2.5 rounded-2xl border border-line/10 bg-sunken/40 px-3 py-2.5"
                  >
                    <Avatar name={member.name} tone={member.avatarTone} size="md" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <p className="truncate text-[12px] font-medium text-ink">
                          {isSelf ? `${member.name} (${t("common.you")})` : member.name}
                        </p>
                        {member.role === "admin" && <BadgeCheck size={12} className="shrink-0 text-brand" />}
                      </div>
                      <p className="truncate text-[9.5px] text-faint" dir="ltr">
                        @{member.username} · {t("group.since", { date: formatDate(member.joinedAt, locale) })}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Badge tone={member.status === "active" ? "positive" : "pending"} dot>
                        {member.status === "active" ? t("common.active") : t("common.paused")}
                      </Badge>
                      {showNet && (
                        <span
                          className={cn(
                            "text-[10.5px] font-semibold tabular-nums",
                            net > 0.005 ? "text-jade" : net < -0.005 ? "text-rose" : "text-faint",
                          )}
                        >
                          {formatMoney(net, group.currency, locale, { signed: net > 0 })}
                        </span>
                      )}
                    </div>
                    {isAdmin && !isSelf && member.role !== "admin" && (
                      <div className="flex w-full items-center justify-end gap-1.5 border-t border-line/10 pt-2">
                        <button
                          type="button"
                          onClick={() => {
                            setMemberStatus(group.id, member.userId, member.status === "active" ? "paused" : "active");
                          }}
                          className="btn-ghost px-2.5 py-1 text-[9.5px]"
                        >
                          {member.status === "active" ? <Pause size={10} /> : <Play size={10} />}
                          {member.status === "active" ? t("group.pause") : t("group.resume")}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const result = removeMember(group.id, member.userId);
                            if (!result.ok) {
                              toast(
                                result.reason === "blocked" ? t("group.removeBlockedLong") : t("toast.notAllowed"),
                                "warn",
                              );
                              return;
                            }
                            toast(t("toast.memberRemoved"));
                          }}
                          className="btn-quiet px-2 py-1 text-[9.5px] text-rose/80 hover:text-rose"
                        >
                          <Trash2 size={10} /> {t("group.remove")}
                        </button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
            <p className="mt-3 flex items-center gap-1.5 text-[9.5px] text-faint">
              <Info size={10} /> {t("group.pausedExcluded")}
            </p>
          </section>

          <div className="space-y-3.5 xl:col-span-5">
            <GroupAlertsCard groupId={group.id} isAdmin={isAdmin} />

            {isAdmin && (
              <section className="card p-5">
                <h2 className="font-display text-[13px] font-semibold text-ink">{t("group.addMember")}</h2>
                <InviteMemberPanel groupId={group.id} memberIds={group.members.map((m) => m.userId)} />
              </section>
            )}

            <section className="card p-5">
              <h2 className="font-display text-[13px] font-semibold text-ink">{t("group.groupSettings")}</h2>
              <div className="mt-3 space-y-3">
                <div>
                  <span className="label">{t("group.receiptPolicy")}</span>
                  <div className="mt-1.5">
                    <Segmented
                      value={group.receiptPolicy}
                      onChange={(next) => {
                        if (!isAdmin) {
                          toast(t("toast.notAllowed"), "warn");
                          return;
                        }
                        const result = setReceiptPolicy(group.id, next);
                        if (result.ok) toast(t("toast.policyUpdated"));
                      }}
                      options={[
                        { value: "mandatory", label: t("common.required") },
                        { value: "optional", label: t("common.optional") },
                      ]}
                      className="w-full [&>button]:flex-1"
                    />
                  </div>
                  <p className="mt-1.5 text-[10px] leading-relaxed text-faint">
                    {group.receiptPolicy === "mandatory" ? t("group.policyMandatory") : t("group.policyOptional")}
                  </p>
                </div>

                <div className="flex items-center justify-between gap-2 border-t border-line/10 pt-3">
                  <div>
                    <span className="label">{t("group.inviteCodeLabel")}</span>
                    <p className="mt-1 text-[9.5px] text-faint">{t("groups.codeHint")}</p>
                  </div>
                  <InviteCode code={group.inviteCode} />
                </div>

                <div className="flex items-center justify-between gap-2 border-t border-line/10 pt-3">
                  <div>
                    <span className="label">{t("common.currency")}</span>
                    <p className="mt-1 text-[9.5px] text-faint">{t("group.currencyWarning")}</p>
                  </div>
                  <span className="rounded-full bg-ink/[0.05] px-2.5 py-1 text-[10px] font-semibold text-muted">
                    {group.currency}
                  </span>
                </div>

                <div className="flex items-start justify-between gap-2 border-t border-line/10 pt-3">
                  <div className="min-w-0">
                    <span className="label">{t("group.publicBalances")}</span>
                    <p className="mt-1 text-[9.5px] leading-relaxed text-faint">
                      {t("group.publicBalancesHint")}
                    </p>
                  </div>
                  <Switch
                    checked={Boolean(group.publicBalances)}
                    disabled={!isAdmin}
                    onChange={(next) => {
                      const result = setPublicBalances(group.id, next);
                      if (result.ok) toast(t("toast.privacyUpdated"));
                      else toast(t("toast.notAllowed"), "warn");
                    }}
                    label={t("group.publicBalances")}
                  />
                </div>
              </div>
            </section>

            {!isAdmin && (
              <section className="card p-4 text-[10px] leading-relaxed text-faint">
                <Lock size={12} className="mb-1.5 text-muted" />
                {t("misc.adminOnly")}
              </section>
            )}
          </div>
        </div>
      )}

      {tab === "audit" && (
        <div className="grid grid-cols-1 gap-3.5 xl:grid-cols-12">
          <section className="card overflow-hidden xl:col-span-8">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line/10 px-5 py-3.5">
              <div>
                <h2 className="font-display text-[14px] font-semibold text-ink">{t("group.auditTitle")}</h2>
                <p className="mt-0.5 text-[10px] text-faint">{t("group.auditSub")}</p>
              </div>
              <select
                className="field !w-auto !py-1.5 text-[10.5px]"
                value={auditFilter}
                onChange={(event) => setAuditFilter(event.target.value as typeof auditFilter)}
              >
                <option value="all">{t("common.all")}</option>
                <option value="expense">{t("group.tab.expenses")}</option>
                <option value="settlement">{t("group.settlementHistory")}</option>
                <option value="member">{t("group.tab.members")}</option>
              </select>
            </div>

            {audit.length === 0 ? (
              <div className="p-6">
                <EmptyState icon={<FileText size={18} />} title={t("group.auditEmpty")} />
              </div>
            ) : (
              <ol className="relative px-5 py-4">
                <span className="absolute bottom-5 start-[30px] top-5 w-px bg-line/10" aria-hidden="true" />
                {audit.map((entry) => (
                  <AuditRow key={entry.id} entry={entry} currency={group.currency} />
                ))}
              </ol>
            )}
            {hasMore.audit && (
              <div className="border-t border-line/10 px-5 py-3">
                <button
                  type="button"
                  onClick={() => void loadMore()}
                  className="btn-ghost w-full py-2 text-[11px]"
                >
                  {t("common.loadMore")}
                </button>
              </div>
            )}
          </section>

          <aside className="space-y-3.5 xl:col-span-4">
            <section className="card p-5">
              <div className="flex items-start gap-2.5">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-jade/20 bg-jade/10 text-jade">
                  <ShieldCheck size={16} />
                </span>
                <div>
                  <p className="text-[11.5px] font-semibold text-ink">{t("group.auditGuarantees")}</p>
                  <p className="mt-1 text-[10px] leading-relaxed text-muted">{t("group.auditSub")}</p>
                </div>
              </div>
              <div className="mt-3 space-y-1.5 border-t border-line/10 pt-3 text-[9.5px] text-faint">
                <p className="flex items-center gap-1.5">
                  <Check size={10} className="text-jade" /> {locale === "ar" ? "لا حذف نهائي للمصروفات" : "No hard deletes on expenses"}
                </p>
                <p className="flex items-center gap-1.5">
                  <Check size={10} className="text-jade" /> {locale === "ar" ? "المالك فقط يعدّل فواتيره" : "Only the creator can edit"}
                </p>
                <p className="flex items-center gap-1.5">
                  <Check size={10} className="text-jade" /> {locale === "ar" ? "كل نسخة سابقة محفوظة" : "Every prior version preserved"}
                </p>
              </div>
            </section>
            <section className="card p-4">
              <p className="label">{t("export.title")}</p>
              <p className="mt-1.5 text-[10px] leading-relaxed text-muted">{t("export.groupSub")}</p>
              <div className="mt-2.5">
                <ExportMenu onCsv={onCsv} onPdf={onPdf} label={t("common.export")} />
              </div>
            </section>
          </aside>
        </div>
      )}

      <Modal
        open={composeOpen}
        onClose={() => setComposeOpen(false)}
        title={t("form.addTitle")}
        description={`${group.name} · ${group.currency} · ${
          group.receiptPolicy === "mandatory" ? t("groups.receiptMandatory") : t("groups.receiptOptional")
        }`}
        size="md"
      >
        <GroupExpenseForm
          groups={[group]}
          initialGroupId={group.id}
          onDone={() => setComposeOpen(false)}
        />
      </Modal>

      <Modal
        open={Boolean(editing)}
        onClose={() => setEditing(null)}
        title={t("form.editTitle")}
        description={t("group.editHint")}
        size="md"
      >
        {editing && (
          <GroupExpenseForm
            groups={[group]}
            initialGroupId={group.id}
            expense={editing}
            onDone={() => setEditing(null)}
          />
        )}
      </Modal>

      {settleTarget && (
        <SettleModal
          open
          onClose={() => setSettleTarget(null)}
          groupId={group.id}
          creditorId={settleTarget}
          currency={group.currency}
          onDone={() => setSettleTarget(null)}
        />
      )}
    </div>
  );

  function confirm(settlementId: string) {
    confirmSettlement(settlementId);
    toast(t("toast.settlementConfirmed"));
  }
}

/* --------------------------------- rows ------------------------------------ */

function PrivateBadge() {
  const { t } = useMizan();
  return (
    <span
      title={t("privacy.private")}
      className="inline-flex shrink-0 items-center gap-1 rounded-full border border-violet/25 bg-violet/10 px-1.5 py-0.5 text-[8.5px] font-semibold text-violet"
    >
      <Lock size={8} /> {t("privacy.private")}
    </span>
  );
}

function ExpenseRow({
  expense,
  myId,
  memberName,
  group,
  onEdit,
}: {
  expense: Expense;
  myId: string;
  memberName: (id: string) => string;
  group: { currency: string; members: { userId: string; avatarTone: string }[] };
  onEdit: () => void;
}) {
  const { t, locale } = useMizan();
  const meta = categoryMeta(expense.category);
  const payerTone = group.members.find((m) => m.userId === expense.paidBy)?.avatarTone;
  const myShare = expense.shares.find((share) => share.userId === myId)?.amount ?? 0;
  const customSplit = Boolean(expense.shareMode && expense.shareMode !== "equal");
  const shareNote = expense.shareNote?.trim() || null;
  const shareCountLabel = (count: number) =>
    locale === "ar"
      ? count === 1
        ? "نصيب واحد"
        : `${count} أنصبة`
      : count === 1
        ? "1 share"
        : `${count} shares`;
  const guestNoun = locale === "ar" ? "ضيف" : "Guest";

  return (
    <li className="group flex items-start gap-3 px-4 py-3.5 transition hover:bg-raised/30 sm:px-5">
      <CategoryIcon icon={meta.icon} tone={meta.tone} size="md" />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <p className="text-[12.5px] font-semibold text-ink">{expense.title}</p>
          {expense.editedAt && (
            <span className="inline-flex items-center gap-1 rounded-full border border-amber/25 bg-amber/10 px-1.5 py-0.5 text-[8.5px] font-semibold uppercase tracking-wide text-amber">
              <Pencil size={8} /> {t("group.edited")}
            </span>
          )}
          {expense.receiptName ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-ink/[0.04] px-1.5 py-0.5 text-[8.5px] text-faint">
              <Receipt size={8} /> {t("group.receiptOnFile")}
            </span>
          ) : null}
        </div>
        {expense.description && (
          <p className="mt-0.5 line-clamp-1 text-[10.5px] text-faint">{expense.description}</p>
        )}
        <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[9.5px] text-faint">
          <span className="flex items-center gap-1.5">
            <Avatar name={memberName(expense.paidBy)} tone={payerTone} size="xs" className="!h-4 !w-4 !text-[7px]" />
            {t("group.paidBy", {
              name: expense.paidBy === myId ? t("common.you") : memberName(expense.paidBy),
            })}
          </span>
          <span>·</span>
          <span>{formatDate(expense.date, locale)}</span>
          <span>·</span>
          <span>{categoryLabel(expense.category, locale)}</span>
          <span>·</span>
          {customSplit ? (
            <span>
              {expense.shareMode === "exact"
                ? t("form.splitExact")
                : t("form.sharesTotal", {
                    n: expense.shares.reduce((sum, share) => sum + (share.shareCount ?? 1), 0),
                  })}
            </span>
          ) : (
            <span>
              {t("group.perHead", {
                amount: formatMoney(
                  expense.shares.find((share) => share.userId !== expense.paidBy)?.amount ??
                    expense.shares[0]?.amount ??
                    0,
                  expense.currency,
                  locale,
                ),
              })}
            </span>
          )}
          {expense.roundingDelta > 0 && (
            <span className="rounded-full bg-brand/[0.08] px-1.5 py-0.5 font-medium text-brand/90">
              {t("group.rounding", { amount: formatMoney(expense.roundingDelta, expense.currency, locale) })}
            </span>
          )}
        </div>
        <div className="mt-1.5 flex items-center gap-1">
          {expense.shares.map((share) => (
            <span key={share.userId} title={`${memberName(share.userId)} · ${formatMoney(share.amount, expense.currency, locale)}`}>
              <Avatar
                name={memberName(share.userId)}
                tone={group.members.find((m) => m.userId === share.userId)?.avatarTone}
                size="xs"
                className="!h-5 !w-5 !text-[7.5px] ring-1 ring-surface"
              />
            </span>
          ))}
          {customSplit ? (
            <span className="ms-1 text-[9px] text-faint">
              {expense.participants.length} ·{" "}
              {expense.shareMode === "exact" ? t("form.splitExact") : t("form.splitShares")}
            </span>
          ) : (
            <span className="ms-1 text-[9px] text-faint">
              {expense.participants.length} ×{" "}
              {formatMoney(
                expense.shares.find((share) => share.userId !== expense.paidBy)?.amount ??
                  expense.shares[0]?.amount ??
                  0,
                expense.currency,
                locale,
              )}
            </span>
          )}
        </div>
        {customSplit && (
          <div className="mt-1.5 flex flex-wrap gap-x-2.5 gap-y-1 text-[9.5px] text-muted">
            {expense.shares.map((share) => {
              const count = share.shareCount ?? 1;
              const showGuest = expense.shareMode === "shares" && count > 1;
              return (
                <span key={share.userId} className="tabular-nums">
                  {share.userId === myId ? t("common.you") : memberName(share.userId)}:{" "}
                  {formatMoney(share.amount, expense.currency, locale)}{" "}
                  {showGuest && (
                    <span className="text-faint">
                      ({shareCountLabel(count)}
                      {shareNote ? ` — ${shareNote}` : ""})
                    </span>
                  )}
                </span>
              );
            })}
            {expense.shareMode === "shares" && shareNote &&
              !expense.shares.some((share) => (share.shareCount ?? 1) > 1) && (
                <span className="rounded-full bg-amber/10 px-1.5 py-0.5 text-[8.5px] font-medium text-amber">
                  {guestNoun}: {shareNote}
                </span>
              )}
          </div>
        )}
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1">
        {expense.isPrivate && <PrivateBadge />}
        <p className="font-display text-[13px] font-semibold tabular-nums text-ink">
          {formatMoney(expense.amount, expense.currency, locale)}
        </p>
        <p className="text-[9px] tabular-nums text-faint">
          {t("group.yourShare")} {formatMoney(myShare, expense.currency, locale, { signed: false })}
        </p>
        {expense.createdBy === myId && (
          <button
            type="button"
            onClick={onEdit}
            className="mt-0.5 inline-flex items-center gap-1 rounded-full border border-line/10 px-1.5 py-0.5 text-[8.5px] font-medium text-faint opacity-0 transition hover:border-brand/30 hover:text-brand group-hover:opacity-100"
          >
            <Pencil size={8} /> {t("common.edit")}
          </button>
        )}
      </div>
    </li>
  );
}

function SettlementRow({
  settlement,
  meId,
  memberName,
  tone,
  currency,
  onConfirm,
}: {
  settlement: Settlement;
  meId: string;
  memberName: (id: string) => string;
  tone: (userId: string) => string | undefined;
  currency: CurrencyCode;
  onConfirm: () => void;
}) {
  const { t, locale } = useMizan();
  const pending = settlement.status === "pending";
  const incoming = pending && settlement.to === meId;

  return (
    <li className="flex flex-wrap items-center gap-2.5 px-5 py-3">
      <div className="flex items-center gap-1">
        <Avatar name={memberName(settlement.from)} tone={tone(settlement.from)} size="xs" />
        <ArrowRight size={9} className="text-faint rtl:rotate-180" />
        <Avatar name={memberName(settlement.to)} tone={tone(settlement.to)} size="xs" />
      </div>
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-1.5 text-[10.5px] font-medium text-ink">
          <span className="truncate">
            {settlement.from === meId ? t("common.you") : memberName(settlement.from)} →{" "}
            {settlement.to === meId ? t("common.you") : memberName(settlement.to)}
          </span>
          {settlement.isPrivate && <PrivateBadge />}
        </p>
        <p className="truncate text-[9px] text-faint">
          {settlement.note || formatDate(settlement.createdAt, locale)} · {timeAgo(settlement.createdAt, locale)}
        </p>
      </div>
      <div className="text-end">
        <p className="text-[11px] font-semibold tabular-nums text-ink">
          {formatMoney(settlement.amount, currency, locale)}
        </p>
        {pending ? (
          incoming ? (
            <button
              type="button"
              onClick={onConfirm}
              className="mt-0.5 text-[9px] font-semibold text-brand hover:underline"
            >
              {t("settle.confirm")}
            </button>
          ) : (
            <span className="text-[9px] font-medium text-amber">{t("settle.awaiting")}</span>
          )
        ) : (
          <span className="text-[9px] font-medium text-jade">{t("settle.confirmed")}</span>
        )}
      </div>
    </li>
  );
}

function AuditRow({ entry, currency }: { entry: AuditEntry; currency: CurrencyCode }) {
  const { t, locale } = useMizan();
  const parse = (value: string | null) => {
    if (!value) return null;
    try {
      return JSON.parse(value) as Record<string, unknown>;
    } catch {
      return null;
    }
  };
  const before = parse(entry.before);
  const after = parse(entry.after);
  const icon =
    entry.entity === "expense" ? Receipt : entry.entity === "settlement" ? HandCoins : entry.entity === "member" ? UserPlus : Scale;
  const Icon = icon;
  const labels: Record<AuditAction, string> = {
    "expense.created": t("group.audit.created"),
    "expense.edited": t("group.audit.edited"),
    "settlement.requested": t("group.audit.requested"),
    "settlement.confirmed": t("group.audit.confirmed"),
    "settlement.declined": t("group.audit.declined"),
    "settlement.cancelled": t("group.audit.cancelled"),
    "member.paused": t("group.audit.paused"),
    "member.resumed": t("group.audit.resumed"),
    "member.added": t("group.audit.added"),
    "member.removed": t("group.audit.removed"),
    "settings.updated": t("group.audit.settings"),
  };

  const monetary =
    typeof before?.amount === "number" && typeof after?.amount === "number" && before.amount !== after.amount;

  return (
    <li className="relative flex gap-3 pb-4 ps-0">
      <span className="relative z-10 mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-line/10 bg-surface text-muted">
        <Icon size={12} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[11px] leading-relaxed text-ink">
          <span className="font-semibold">{entry.actorName}</span>{" "}
          <span className="text-muted">{labels[entry.action] ?? entry.summary}</span>
          {typeof after?.title === "string" && (
            <span className="font-medium"> · {after.title}</span>
          )}
          {typeof after?.amount === "number" && (
            <span className="ms-1 font-semibold tabular-nums">
              {formatMoney(after.amount, currency, locale)}
            </span>
          )}
          {typeof after?.share_note === "string" && after.share_note && (
            <span className="ms-1 text-muted">· {after.share_note}</span>
          )}
        </p>
        {monetary && (
          <p className="mt-0.5 text-[9.5px] tabular-nums text-faint">
            {t("group.auditValue", {
              before: formatMoney(Number(before?.amount), currency, locale),
              after: formatMoney(Number(after?.amount), currency, locale),
            })}
          </p>
        )}
        <p className="mt-0.5 text-[9px] uppercase tracking-wide text-faint">
          {formatDateTime(entry.at, locale)} · {timeAgo(entry.at, locale)}
        </p>
      </div>
    </li>
  );
}

/* --------------------------------- invite ---------------------------------- */

function InviteMemberPanel({ groupId, memberIds }: { groupId: string; memberIds: string[] }) {
  const { t, directory, inviteMember, toast, state } = useMizan();
  const [query, setQuery] = useState("");

  const results = directory
    .filter((user) => user.id !== state.profile.id && !memberIds.includes(user.id))
    .filter((user) =>
      query.trim()
        ? user.username.includes(query.trim().replace(/^@/, "").toLowerCase()) ||
          user.name.toLowerCase().includes(query.trim().toLowerCase())
        : true,
    )
    .slice(0, 4);

  return (
    <div className="mt-2.5">
      <input
        className="field !py-2 text-[11px]"
        placeholder={t("groups.searchUsername")}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        dir="ltr"
      />
      <ul className="mt-2 space-y-1.5">
        {results.length === 0 ? (
          <li className="rounded-xl border border-dashed border-line/15 px-3 py-3 text-center text-[10px] text-faint">
            {t("groups.noUser")}
          </li>
        ) : (
          results.map((user) => (
            <li key={user.id} className="flex items-center gap-2 rounded-xl border border-line/10 bg-sunken/40 px-2.5 py-2">
              <Avatar name={user.name} tone={user.avatarTone} size="xs" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-[10.5px] font-medium text-ink">{user.name}</p>
                <p className="truncate text-[9px] text-faint" dir="ltr">@{user.username}</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  const result = inviteMember(groupId, user);
                  if (result.ok) toast(t("toast.inviteSent"));
                  else toast(result.reason === "already-member" ? t("toast.alreadyMember") : t("toast.notAllowed"), "warn");
                }}
                className="rounded-full bg-brand/10 px-2 py-1 text-[9.5px] font-semibold text-brand transition hover:bg-brand/20"
              >
                {t("common.invite")}
              </button>
            </li>
          ))
        )}
      </ul>
      <p className="mt-2 text-[9px] leading-relaxed text-faint">{t("group.inviteSearchHint")}</p>
    </div>
  );
}

/* --------------------------------- settle ---------------------------------- */

function SettleModal({
  open,
  onClose,
  groupId,
  creditorId,
  currency,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  groupId: string;
  creditorId: string;
  currency: CurrencyCode;
  onDone: () => void;
}) {
  const { t, locale, state, requestSettlement, toast } = useMizan();
  const group = state.groups.find((candidate) => candidate.id === groupId);
  const creditor = group?.members.find((member) => member.userId === creditorId);

  const viewerIsAdmin = Boolean(
    group?.members.some((member) => member.userId === state.profile.id && member.role === "admin"),
  );
  // Only visible records feed the payable balance, so a private debt cannot
  // leak into another member's suggested settlement.
  const visible = useMemo(
    () => ({
      expenses: state.expenses.filter(
        (expense) =>
          expense.groupId === groupId && canViewExpense(expense, state.profile.id, viewerIsAdmin),
      ),
      settlements: state.settlements.filter(
        (settlement) =>
          settlement.groupId === groupId &&
          canViewSettlement(settlement, state.profile.id, viewerIsAdmin),
      ),
    }),
    [groupId, state.expenses, state.profile.id, state.settlements, viewerIsAdmin],
  );

  const defaultPrivate = useMemo(
    () =>
      settlementDefaultPrivate({
        expenses: visible.expenses,
        settlements: visible.settlements,
        from: state.profile.id,
        to: creditorId,
      }),
    [creditorId, state.profile.id, visible],
  );
  const [isPrivate, setIsPrivate] = useState(defaultPrivate);

  // Confirmed debt between this pair (direct or simplified), minus pending
  // outgoing requests. Public settlements use public records only; private ones
  // use the viewer-visible records (mirrors settlements_before_write()).
  const pair = useMemo(
    () =>
      payableForPair({
        expenses: visible.expenses,
        settlements: visible.settlements,
        from: state.profile.id,
        to: creditorId,
        isPrivate,
      }),
    [creditorId, isPrivate, state.profile.id, visible],
  );

  const [amount, setAmount] = useState(() =>
    formatAmountTyping(formatAmountInput(pair.payable, currency), currency),
  );
  const [note, setNote] = useState("");
  const [error, setError] = useState("");

  const entered = parseAmountInput(amount, currency);
  // What remains owed after this payment (the still-pending part stays visible).
  const remaining = Math.max(0, round2(pair.owed - entered));

  const resetFullAmount = () => {
    setAmount(formatAmountTyping(formatAmountInput(pair.payable, currency), currency));
    setError("");
  };

  const submit = () => {
    const checked = validateSettlementAmount({ amount, currency, payable: pair.payable });
    if (!checked.ok || checked.amount === undefined) {
      const key =
        checked.error === "overpay"
          ? "settle.overpay"
          : checked.error === "not-positive"
            ? "settle.notPositive"
            : "settle.invalid";
      setError(t(key));
      return;
    }
    const result = requestSettlement({
      groupId,
      from: state.profile.id,
      to: creditorId,
      amount: checked.amount,
      note,
      isPrivate,
    });
    if (!result.ok) {
      setError(t(result.reason === "overpay" ? "settle.overpay" : "settle.notPositive"));
      return;
    }
    toast(t("toast.settlementRequested"));
    onDone();
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t("settle.title")}
      description={t("settle.sub")}
      size="sm"
      footer={
        <div className="flex gap-2">
          <button type="button" onClick={onClose} className="btn-ghost flex-1 py-2.5 text-[11.5px]">
            {t("common.cancel")}
          </button>
          <button type="button" onClick={submit} className="btn-primary flex-1 py-2.5 text-[11.5px]">
            <HandCoins size={14} /> {t("settle.cta")}
          </button>
        </div>
      }
    >
      <div className="mb-4 flex items-center gap-2.5 rounded-2xl border border-line/10 bg-sunken/40 p-3">
        <Avatar name={creditor?.name ?? "Member"} tone={creditor?.avatarTone} size="sm" />
        <div className="min-w-0 flex-1">
          <p className="text-[11.5px] font-medium text-ink">{creditor?.name}</p>
          <p className="text-[9.5px] text-faint" dir="ltr">@{creditor?.username}</p>
        </div>
        <span className="text-[10px] text-faint">
          {t("group.youOwe")}{" "}
          <span className="font-semibold text-rose">{formatMoney(pair.owed, currency, locale)}</span>
        </span>
      </div>

      <div className="space-y-3">
        <Field label={t("settle.amount")} error={error}>
          <div className="flex items-stretch gap-2">
            <div className="relative min-w-0 flex-1">
              <input
                className="field pe-14 text-end font-display text-base font-semibold tabular-nums"
                inputMode={currency === "RWF" ? "numeric" : "decimal"}
                value={amount}
                onChange={(event) => {
                  setAmount(formatAmountTyping(event.target.value, currency));
                  setError("");
                }}
                dir="ltr"
              />
              <span className="pointer-events-none absolute inset-y-0 end-3.5 flex items-center text-[10px] font-semibold text-faint">
                {currency}
              </span>
            </div>
            <button
              type="button"
              onClick={resetFullAmount}
              disabled={pair.payable <= 0}
              className="shrink-0 rounded-xl border border-brand/30 bg-brand/[0.07] px-3 py-2 text-[10.5px] font-semibold text-brand transition hover:bg-brand/15 disabled:opacity-40"
            >
              {t("settle.fullAmount")}
            </button>
          </div>
        </Field>

        <div className="flex items-center justify-between gap-2 rounded-xl border border-line/10 bg-sunken/40 px-3 py-2.5">
          <span className="text-[10px] text-muted">{t("settle.remaining")}</span>
          <span
            className={cn(
              "font-display text-[13px] font-semibold tabular-nums",
              remaining > 0 ? "text-ink" : "text-jade",
            )}
          >
            {formatMoney(remaining, currency, locale)}
          </span>
        </div>

        {pair.pending > 0 && (
          <p className="flex items-start gap-2 text-[9.5px] leading-relaxed text-faint">
            <Clock size={11} className="mt-0.5 shrink-0" />
            {t("settle.pendingHint")}
          </p>
        )}

        <div className="flex items-start justify-between gap-3 rounded-2xl border border-line/10 bg-sunken/40 px-3 py-2.5">
          <div className="flex min-w-0 items-start gap-2">
            <Lock size={12} className="mt-0.5 shrink-0 text-muted" />
            <div className="min-w-0">
              <p className="text-[10.5px] font-medium text-ink">
                {t("privacy.privateSettlement")}
              </p>
              <p className="mt-0.5 text-[9.5px] leading-relaxed text-faint">
                {t("privacy.privateSettlementHint")}
              </p>
            </div>
          </div>
          <Switch
            checked={isPrivate}
            onChange={setIsPrivate}
            label={t("privacy.privateSettlement")}
          />
        </div>

        <Field label={t("settle.note")} hint={t("common.optional")}>
          <input
            className="field"
            value={note}
            onChange={(event) => setNote(event.target.value)}
            placeholder={locale === "ar" ? "مثال: إيجار نوفمبر" : "e.g. November rent"}
          />
        </Field>
        <div className="flex items-start gap-2 rounded-xl border border-amber/20 bg-amber/[0.06] px-3 py-2 text-[10px] leading-relaxed text-amber">
          <CircleAlert size={12} className="mt-0.5 shrink-0" />
          {t("settle.sub")}
        </div>
      </div>
    </Modal>
  );
}
