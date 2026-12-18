"use client";

import { ArrowDownLeft, ArrowUpRight, ChevronRight, Clock, Plus, Search, UserRoundPlus, Users } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { CreateGroupDialog, InviteUserDialog, JoinGroupDialog } from "@/components/groups/group-dialogs";
import { StaggerItem, StaggerList } from "@/components/ui/motion";
import { Avatar, Badge, EmptyState } from "@/components/ui/primitives";
import { round2 } from "@/lib/finance";
import { canViewExpense, canViewSettlement } from "@/lib/privacy";
import { formatMoney } from "@/lib/format";
import { useMizan } from "@/lib/store";
import type { CurrencyCode, DirectoryUser } from "@/lib/types";
import { cn, normalizeUsername } from "@/lib/utils";

export default function GroupsPage() {
  const router = useRouter();
  const { state, t, locale, groupBalances, directory } = useMizan();
  const me = state.profile;
  const [createOpen, setCreateOpen] = useState(false);
  const [joinOpen, setJoinOpen] = useState(false);
  const [joinCode, setJoinCode] = useState("");
  const [query, setQuery] = useState("");
  const [inviteUser, setInviteUser] = useState<DirectoryUser | null>(null);

  useEffect(() => {
    const pending = window.sessionStorage.getItem("mizan.pending");
    if (pending) {
      window.sessionStorage.removeItem("mizan.pending");
      if (pending === "create") setCreateOpen(true);
      if (pending === "join") setJoinOpen(true);
    }
    // Invite links reuse the existing invite-code join flow: /groups?join=MZN-XXXX
    const code = new URLSearchParams(window.location.search).get("join")?.trim();
    if (code) {
      setJoinCode(code.toUpperCase());
      setJoinOpen(true);
    }
  }, []);

  const myGroups = useMemo(
    () => state.groups.filter((group) => group.members.some((member) => member.userId === me.id)),
    [state.groups, me.id],
  );

  // Each space has one fixed currency, so the totals are kept per currency.
  const summary = useMemo(() => {
    const owed: Record<string, number> = {};
    const owe: Record<string, number> = {};
    for (const group of myGroups) {
      const net = groupBalances(group.id)[me.id] ?? 0;
      if (net > 0.005) owed[group.currency] = round2((owed[group.currency] ?? 0) + net);
      else if (net < -0.005) owe[group.currency] = round2((owe[group.currency] ?? 0) + Math.abs(net));
    }
    return { owed, owe };
  }, [myGroups, groupBalances, me.id]);

  const pending = state.settlements.filter(
    (settlement) => settlement.status === "pending" && (settlement.from === me.id || settlement.to === me.id),
  );

  const discovery = directory
    .filter((user) => user.id !== me.id)
    .filter((user) => {
      if (!query.trim()) return true;
      const needle = normalizeUsername(query);
      return user.username.includes(needle) || user.name.toLowerCase().includes(query.trim().toLowerCase());
    })
    .slice(0, 6);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[11px] font-medium uppercase tracking-[0.16em] text-faint">{t("misc.shared")}</p>
          <h1 className="mt-1.5 font-display text-[26px] font-semibold tracking-[-0.03em] text-ink sm:text-[30px]">
            {t("groups.title")}
          </h1>
          <p className="mt-1 text-xs text-muted">{t("groups.subtitle")}</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setJoinCode("");
              setJoinOpen(true);
            }}
            className="btn-ghost py-2 text-[11px]"
          >
            <UserRoundPlus size={13} />
            {t("groups.join")}
          </button>
          <button type="button" onClick={() => setCreateOpen(true)} className="btn-primary py-2 text-[11px]">
            <Plus size={13} strokeWidth={2.8} />
            {t("groups.create")}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2.5">
        {[
          {
            label: t("groups.youAreOwed"),
            value: summary.owed,
            tone: "text-jade",
            icon: ArrowDownLeft,
            bg: "bg-jade/[0.07] border-jade/15",
          },
          {
            label: t("groups.youOwe"),
            value: summary.owe,
            tone: "text-rose",
            icon: ArrowUpRight,
            bg: "bg-rose/[0.06] border-rose/15",
          },
          {
            label: t("dash.pending"),
            value: null,
            tone: "text-amber",
            icon: Clock,
            bg: "bg-amber/[0.06] border-amber/15",
          },
        ].map((stat) => (
          <div key={stat.label} className={cn("rounded-2xl border p-3", stat.bg)}>
            <p className="flex items-center gap-1.5 text-[9.5px] font-medium uppercase tracking-wide text-muted">
              <stat.icon size={10} /> {stat.label}
            </p>
            {stat.value === null ? (
              <p className={cn("mt-1.5 font-display text-[16px] font-semibold tabular-nums sm:text-[19px]", stat.tone)}>
                {pending.length}
              </p>
            ) : Object.keys(stat.value).length === 0 ? (
              <p className={cn("mt-1.5 font-display text-[16px] font-semibold tabular-nums sm:text-[19px]", stat.tone)}>
                {formatMoney(0, me.baseCurrency, locale, { compact: true })}
              </p>
            ) : (
              <p
                className={cn(
                  "mt-1.5 flex flex-wrap gap-x-2 gap-y-0.5 font-display text-[16px] font-semibold tabular-nums sm:text-[19px]",
                  stat.tone,
                )}
              >
                {Object.entries(stat.value).map(([code, amount]) => (
                  <span key={code}>{formatMoney(amount, code as CurrencyCode, locale, { compact: true })}</span>
                ))}
              </p>
            )}
          </div>
        ))}
      </div>

      {myGroups.length === 0 ? (
        <div className="card p-6">
          <EmptyState
            icon={<Users size={20} />}
            title={t("groups.empty")}
            body={t("groups.emptySub")}
            action={
              <div className="flex gap-2">
                <button type="button" onClick={() => setCreateOpen(true)} className="btn-primary py-2 text-[11px]">
                  <Plus size={12} /> {t("groups.create")}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setJoinCode("");
                    setJoinOpen(true);
                  }}
                  className="btn-ghost py-2 text-[11px]"
                >
                  {t("groups.join")}
                </button>
              </div>
            }
          />
        </div>
      ) : (
        <StaggerList className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-3">
          {myGroups.map((group) => {
            const net = groupBalances(group.id)[me.id] ?? 0;
            const isAdmin = group.members.find((member) => member.userId === me.id)?.role === "admin";
            const expenses = state.expenses.filter(
              (expense) =>
                expense.groupId === group.id && canViewExpense(expense, me.id, isAdmin),
            );
            const last = [...expenses].sort((a, b) => b.date.localeCompare(a.date))[0];
            const pendingCount = state.settlements.filter(
              (settlement) =>
                settlement.groupId === group.id &&
                settlement.status === "pending" &&
                canViewSettlement(settlement, me.id, isAdmin) &&
                (settlement.from === me.id || settlement.to === me.id),
            ).length;

            return (
              <StaggerItem key={group.id}>
                <Link
                  href={`/groups/${group.id}`}
                  className="card group flex h-full flex-col p-4 transition hover:border-line/20 hover:shadow-lift"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-raised text-xl">
                        {group.emoji}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate font-display text-[13.5px] font-semibold tracking-tight text-ink">
                          {group.name}
                        </p>
                        <p className="mt-0.5 truncate text-[10px] text-faint">
                          {t("group.expenseCount", { n: expenses.length })} · {group.currency}
                        </p>
                      </div>
                    </div>
                    <ChevronRight size={15} className="mt-1 shrink-0 text-faint transition group-hover:text-brand rtl:rotate-180" />
                  </div>

                  <div className="mt-3 flex flex-wrap items-center gap-1.5">
                    <span className="flex items-center -space-x-1.5 rtl:space-x-reverse">
                      {group.members.slice(0, 4).map((member) => (
                        <Avatar
                          key={member.userId}
                          name={member.name}
                          tone={member.avatarTone}
                          size="xs"
                          ring
                          className="ring-1 ring-surface"
                        />
                      ))}
                    </span>
                    <span className="text-[9.5px] text-faint">
                      {t("groups.memberCount", { n: group.members.length })}
                    </span>
                    {isAdmin && <Badge tone="violet">{t("common.admin")}</Badge>}
                    {pendingCount > 0 && (
                      <Badge tone="pending" dot>
                        {t("groups.pendingSettlements", { n: pendingCount })}
                      </Badge>
                    )}
                  </div>

                  <div className="mt-3 flex items-end justify-between gap-2 border-t border-line/10 pt-3">
                    <div>
                      <p className="text-[9px] uppercase tracking-[0.12em] text-faint">{t("groups.yourBalance")}</p>
                      <p
                        className={cn(
                          "mt-1 font-display text-[17px] font-semibold tabular-nums",
                          net > 0.005 ? "text-jade" : net < -0.005 ? "text-rose" : "text-muted",
                        )}
                        dir="ltr"
                      >
                        {formatMoney(net, group.currency, locale, { signed: net > 0 })}
                      </p>
                    </div>
                    <div className="text-end">
                      <span className="chip text-[9px] text-faint">
                        {group.receiptPolicy === "mandatory" ? "🧾 " : ""}
                        {group.receiptPolicy === "mandatory"
                          ? t("groups.receiptMandatory")
                          : t("groups.receiptOptional")}
                      </span>
                      {last && (
                        <p className="mt-1 max-w-[150px] truncate text-[9px] text-faint">
                          {locale === "ar" ? "آخر فاتورة" : "Last bill"} · {last.title}
                        </p>
                      )}
                    </div>
                  </div>
                </Link>
              </StaggerItem>
            );
          })}
        </StaggerList>
      )}

      {/* discovery */}
      <section className="card p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-display text-[15px] font-semibold tracking-tight text-ink">{t("groups.discover")}</h2>
            <p className="mt-1 max-w-lg text-[10.5px] leading-relaxed text-muted">{t("groups.discoverHint")}</p>
          </div>
          <div className="relative w-full sm:w-64">
            <Search size={13} className="absolute inset-y-0 start-3 my-auto text-faint" />
            <input
              className="field !py-2 ps-8 text-[11.5px]"
              placeholder={t("groups.searchUsername")}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              dir="ltr"
            />
          </div>
        </div>

        <div className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {discovery.map((user) => {
            const shared = myGroups.filter((group) =>
              group.members.some((member) => member.userId === user.id),
            );
            return (
              <div
                key={user.id}
                className="flex items-center gap-2.5 rounded-2xl border border-line/10 bg-sunken/40 px-3 py-2.5"
              >
                <Avatar name={user.name} tone={user.avatarTone} size="sm" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[11.5px] font-medium text-ink">{user.name}</p>
                  <p className="truncate text-[9.5px] text-faint" dir="ltr">
                    @{user.username} · {user.hint}
                  </p>
                </div>
                {shared.length > 0 ? (
                  <Badge tone="positive">{shared.length}</Badge>
                ) : (
                  <button
                    type="button"
                    onClick={() => setInviteUser(user)}
                    className="rounded-full border border-line/15 px-2 py-1 text-[9.5px] font-semibold text-faint transition hover:border-brand/40 hover:text-brand"
                  >
                    {t("common.invite")}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </section>

      <CreateGroupDialog open={createOpen} onClose={() => setCreateOpen(false)} />
      <JoinGroupDialog open={joinOpen} onClose={() => setJoinOpen(false)} initialCode={joinCode} />
      <InviteUserDialog user={inviteUser} onClose={() => setInviteUser(null)} />
    </div>
  );
}
