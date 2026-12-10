"use client";

import { AnimatePresence, motion } from "framer-motion";
import {
  Bell,
  CheckCheck,
  CircleDollarSign,
  HandCoins,
  Pencil,
  UserMinus,
  UserPlus,
  X,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { IconButton } from "@/components/ui/primitives";
import { timeAgo } from "@/lib/format";
import { notificationText } from "@/lib/notification-text";
import { useMizanActions, useMizanData, useMizanUi } from "@/lib/store";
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


export function NotificationsDrawer() {
  const { state, locale, dir } = useMizanData();
  const { notificationsOpen, setNotificationsOpen, t } = useMizanUi();
  const { markNotificationsRead } = useMizanActions();
  const router = useRouter();

  useEffect(() => {
    if (!notificationsOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setNotificationsOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [notificationsOpen, setNotificationsOpen]);

  const open = (groupId?: string) => {
    setNotificationsOpen(false);
    router.push(groupId ? `/groups/${groupId}` : "/activity");
  };

  return (
    <AnimatePresence>
      {notificationsOpen && (
        <div className="fixed inset-0 z-[70]">
          <motion.button
            type="button"
            aria-label={t("common.close")}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setNotificationsOpen(false)}
            className="absolute inset-0 cursor-default bg-black/45 backdrop-blur-[2px]"
          />
          <motion.aside
            initial={{ x: dir === "rtl" ? "-100%" : "100%" }}
            animate={{ x: 0 }}
            exit={{ x: dir === "rtl" ? "-100%" : "100%" }}
            transition={{ type: "spring", stiffness: 320, damping: 34 }}
            className="absolute inset-y-0 end-0 flex w-full max-w-[400px] flex-col border-s border-line/15 bg-surface/95 backdrop-blur-2xl"
            role="dialog"
            aria-label={t("common.notifications")}
          >
            <div className="flex items-center justify-between border-b border-line/10 px-5 py-4">
              <div>
                <h3 className="font-display text-sm font-semibold text-ink">{t("common.notifications")}</h3>
                <p className="mt-0.5 text-[10.5px] text-faint">
                  {state.notifications.filter((n) => !n.read).length} {t("common.new").toLowerCase()}
                </p>
              </div>
              <div className="flex items-center gap-1">
                <IconButton label={t("activity.markAll")} onClick={markNotificationsRead} className="h-8 w-8">
                  <CheckCheck size={14} />
                </IconButton>
                <IconButton
                  label={t("common.close")}
                  onClick={() => setNotificationsOpen(false)}
                  className="h-8 w-8"
                >
                  <X size={14} />
                </IconButton>
              </div>
            </div>

            <div className="scrollbar-slim flex-1 overflow-y-auto">
              {state.notifications.length === 0 ? (
                <div className="flex h-full flex-col items-center justify-center gap-2 px-8 text-center">
                  <Bell size={20} className="text-faint" />
                  <p className="text-xs text-muted">{t("notif.empty")}</p>
                </div>
              ) : (
                <ul className="divide-hair">
                  {state.notifications.slice(0, 14).map((notification) => {
                    const Icon = ICONS[notification.kind] ?? Bell;
                    const { title, body } = notificationText(
                      notification.kind,
                      notification.actorName,
                      t,
                    );
                    return (
                      <li key={notification.id}>
                        <button
                          type="button"
                          onClick={() => open(notification.groupId)}
                          className={cn(
                            "flex w-full items-start gap-3 px-4 py-3.5 text-start transition hover:bg-raised/50",
                            !notification.read && "bg-brand/[0.03]",
                          )}
                        >
                          <span
                            className={cn(
                              "mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border",
                              notification.kind === "settlement.requested"
                                ? "border-amber/20 bg-amber/10 text-amber"
                                : notification.kind === "settlement.confirmed"
                                  ? "border-jade/20 bg-jade/10 text-jade"
                                  : "border-line/10 bg-raised text-muted",
                            )}
                          >
                            <Icon size={14} />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="flex items-start justify-between gap-2">
                              <span className="text-[12px] font-medium leading-snug text-ink">
                                {title}
                              </span>
                              {!notification.read && (
                                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-brand" />
                              )}
                            </span>
                            <span className="mt-0.5 block text-[10.5px] leading-relaxed text-muted">
                              {body}
                            </span>
                            <span className="mt-1 block text-[9.5px] uppercase tracking-wide text-faint">
                              {timeAgo(notification.at, locale)}
                            </span>
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                setNotificationsOpen(false);
                router.push("/activity");
              }}
              className="border-t border-line/10 px-5 py-3.5 text-[11px] font-semibold text-brand transition hover:bg-raised/40"
            >
              {t("notif.viewAll")}
            </button>
          </motion.aside>
        </div>
      )}
    </AnimatePresence>
  );
}
