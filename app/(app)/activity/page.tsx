"use client";

import {
  Bell,
  CheckCheck,
  CircleDollarSign,
  HandCoins,
  Pencil,
  Settings,
  UserMinus,
  UserPlus,
} from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Badge, EmptyState, Segmented, Switch } from "@/components/ui/primitives";
import { dayLabel, timeAgo } from "@/lib/format";
import { notificationText } from "@/lib/notification-text";
import { useMizan } from "@/lib/store";
import type { NotificationKind } from "@/lib/types";
import { cn } from "@/lib/utils";

const ICONS: Record<NotificationKind, typeof Bell> = {
  "expense.created": CircleDollarSign,
  "expense.edited": Pencil,
  "settlement.requested": HandCoins,
  "settlement.confirmed": CheckCheck,
  "member.paused": UserMinus,
  "member.added": UserPlus,
  system: Bell,
};

const TONES: Record<NotificationKind, string> = {
  "expense.created": "border-violet/20 bg-violet/10 text-violet",
  "expense.edited": "border-amber/20 bg-amber/10 text-amber",
  "settlement.requested": "border-amber/25 bg-amber/10 text-amber",
  "settlement.confirmed": "border-jade/20 bg-jade/10 text-jade",
  "member.paused": "border-line/10 bg-raised text-muted",
  "member.added": "border-brand/20 bg-brand/10 text-brand",
  system: "border-line/10 bg-raised text-muted",
};

export default function ActivityPage() {
  const {
    state,
    t,
    locale,
    markNotificationsRead,
    markNotificationRead,
    setNotificationsEnabled,
    unreadCount,
  } = useMizan();
  const [filter, setFilter] = useState<"all" | "unread">("all");

  const items = state.notifications
    .filter((notification) => (filter === "unread" ? !notification.read : true))
    .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());

  const grouped = items.reduce<Record<string, typeof items>>((acc, notification) => {
    const key = dayLabel(notification.at, locale);
    acc[key] = [...(acc[key] ?? []), notification];
    return acc;
  }, {});

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[11px] font-medium uppercase tracking-[0.16em] text-faint">
            {unreadCount > 0 ? t("activity.unread", { n: unreadCount }) : t("notif.empty")}
          </p>
          <h1 className="mt-1.5 font-display text-[26px] font-semibold tracking-[-0.03em] text-ink sm:text-[30px]">
            {t("activity.title")}
          </h1>
          <p className="mt-1 text-xs text-muted">{t("activity.sub")}</p>
        </div>
        <div className="flex items-center gap-2">
          <Segmented
            value={filter}
            onChange={setFilter}
            size="sm"
            options={[
              { value: "all", label: t("activity.filterAll") },
              { value: "unread", label: t("activity.filterUnread") },
            ]}
          />
          <button type="button" onClick={markNotificationsRead} className="btn-ghost py-2 text-[11px]">
            <CheckCheck size={13} />
            {t("activity.markAll")}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3.5 xl:grid-cols-12">
        <section className="card overflow-hidden xl:col-span-8">
          {items.length === 0 ? (
            <div className="p-6">
              <EmptyState icon={<Bell size={18} />} title={t("activity.empty")} />
            </div>
          ) : (
            <div>
              {Object.entries(grouped).map(([label, group]) => (
                <div key={label}>
                  <p className="sticky top-0 z-10 border-b border-line/10 bg-surface/90 px-5 py-2 text-[9.5px] font-semibold uppercase tracking-[0.14em] text-faint backdrop-blur">
                    {label}
                  </p>
                  <ul className="divide-hair">
                    {group.map((notification) => {
                      const Icon = ICONS[notification.kind];
                      const text = notificationText(notification.kind, notification.actorName, t);
                      const groupMeta = state.groups.find((candidate) => candidate.id === notification.groupId);
                      const isMember = groupMeta?.members.some((member) => member.userId === state.profile.id);
                      return (
                        <li key={notification.id}>
                          <div
                            className={cn(
                              "flex items-start gap-3 px-5 py-3.5 transition",
                              !notification.read && "bg-brand/[0.025]",
                            )}
                          >
                            <span
                              className={cn(
                                "mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border",
                                TONES[notification.kind],
                              )}
                            >
                              <Icon size={15} />
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-start justify-between gap-2">
                                <p className="text-[12px] font-medium leading-snug text-ink">
                                  {text.title}
                                </p>
                                {!notification.read && (
                                  <button
                                    type="button"
                                    onClick={() => markNotificationRead(notification.id)}
                                    aria-label={t("activity.markAll")}
                                    className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-brand"
                                  />
                                )}
                              </div>
                              <p className="mt-0.5 text-[10.5px] leading-relaxed text-muted">
                                {text.body}
                              </p>
                              <div className="mt-1.5 flex flex-wrap items-center gap-2">
                                <span className="text-[9px] uppercase tracking-wide text-faint">
                                  {timeAgo(notification.at, locale)}
                                </span>
                                {groupMeta && (
                                  <Link
                                    href={isMember ? `/groups/${groupMeta.id}` : "/groups"}
                                    className="inline-flex items-center gap-1 rounded-full border border-line/10 bg-sunken/50 px-1.5 py-0.5 text-[9px] font-medium text-muted transition hover:text-brand"
                                  >
                                    {groupMeta.emoji} {groupMeta.name}
                                  </Link>
                                )}
                                {notification.actorName && (
                                  <span className="text-[9px] text-faint">{notification.actorName}</span>
                                )}
                              </div>
                            </div>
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

        <aside className="space-y-3.5 xl:col-span-4">
          <section className="card p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="label">{t("settings.notifications")}</p>
                <p className="mt-1.5 text-[11px] leading-relaxed text-muted">
                  {t("settings.notificationsSub")}
                </p>
              </div>
              <Switch
                checked={state.preferences.notifications}
                onChange={setNotificationsEnabled}
                label={t("settings.notifications")}
              />
            </div>
            <div className="mt-3 flex items-center justify-between border-t border-line/10 pt-2.5 text-[9.5px] text-faint">
              <span>{t("activity.unread", { n: unreadCount })}</span>
              <Badge tone="brand" dot>
                live
              </Badge>
            </div>
          </section>

          <section className="card p-5">
            <p className="label">{t("dash.spaces")}</p>
            <ul className="mt-2 space-y-1.5">
              {state.groups
                .filter((group) => group.members.some((member) => member.userId === state.profile.id))
                .map((group) => (
                  <li key={group.id}>
                    <Link
                      href={`/groups/${group.id}`}
                      className="flex items-center gap-2 rounded-xl border border-line/10 bg-sunken/40 px-2.5 py-2 text-[11px] text-muted transition hover:text-ink"
                    >
                      <span>{group.emoji}</span>
                      <span className="min-w-0 flex-1 truncate">{group.name}</span>
                      <span className="text-[9px] text-faint">{group.currency}</span>
                    </Link>
                  </li>
                ))}
            </ul>
            <Link
              href="/settings"
              className="mt-3 flex items-center justify-between border-t border-line/10 pt-2.5 text-[10px] text-faint transition hover:text-brand"
            >
              {t("common.settings")}
              <Settings size={11} />
            </Link>
          </section>
        </aside>
      </div>
    </div>
  );
}
