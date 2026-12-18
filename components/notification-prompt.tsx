"use client";

import { BellRing, Share, Smartphone } from "lucide-react";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Modal } from "@/components/ui/primitives";
import {
  notificationEnvironment,
  notificationsAllowedForSession,
  readPromptDismissal,
  resolveNotificationState,
  shouldShowNotificationPrompt,
  writePromptDismissal,
} from "@/lib/notification-prompt";
import { enablePush, persistPushSubscription } from "@/lib/push";
import { useMizanData, useMizanUi } from "@/lib/store";

/**
 * Contextual pre-permission prompt for authenticated cloud users.
 *
 * Shown only when the browser permission is still 'default', the user has not
 * dismissed it in the last 7 days, and only inside the app shell (never on the
 * public landing/auth/legal pages and never in Live Demo Mode).
 */
export function NotificationPrompt() {
  const { state, hydrated, cloudMode, locale } = useMizanData();
  const { t, toast, pinUnlocked } = useMizanUi();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const isRealUser =
    cloudMode &&
    hydrated &&
    state.session.signedIn &&
    state.session.mode === "cloud" &&
    state.profile.onboarded;
  // Never show over the PIN lock screen; wait until the workspace is unlocked.
  const pinLocked = state.profile.pinEnabled && !pinUnlocked;
  const canPrompt = notificationsAllowedForSession({
    signedInCloud: isRealUser,
    pinLocked,
  });

  useEffect(() => {
    if (!canPrompt) {
      if (pinLocked) setOpen(false);
      return;
    }
    // High-intent moments: the hub shortly after entry, or a shared space.
    const onHub = pathname === "/hub";
    const onSpace = pathname.startsWith("/groups");
    if (!onHub && !onSpace) return;

    let timer: number | undefined;
    const check = () => {
      const env = notificationEnvironment(false);
      const promptState = resolveNotificationState(env);
      if (shouldShowNotificationPrompt(promptState, { dismissedAt: readPromptDismissal() })) {
        setOpen(true);
      }
    };

    const delay = onSpace ? 1400 : 3000;
    timer = window.setTimeout(check, delay);
    return () => {
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [canPrompt, pathname, pinLocked]);

  const dismiss = useCallback(() => {
    writePromptDismissal();
    setOpen(false);
  }, []);

  // The click handler calls enablePush() directly: it runs
  // Notification.requestPermission() synchronously inside the user gesture,
  // then reuses the existing Service Worker + PushManager subscription flow.
  const enable = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const result = await enablePush();
      if (!result.ok || !result.subscription) {
        // Denied/dismissed: stay quiet and respect the browser state.
        setOpen(false);
        writePromptDismissal();
        if (result.error !== "denied" && result.error !== "dismissed") {
          toast(t("toast.pushFailed"), "warn");
        }
        return;
      }

      await persistPushSubscription(
        result.subscription,
        state.profile.id,
        locale,
      ).catch(() => {
        toast(t("push.saveFailed"), "warn");
      });
      setOpen(false);
      writePromptDismissal();
      toast(t("toast.pushEnabled"));
    } finally {
      setBusy(false);
    }
  };

  if (!open || !canPrompt) return null;

  return (
    <Modal
      open={open && canPrompt}
      onClose={dismiss}
      title={t("pushPrompt.title")}
      description={t("pushPrompt.body")}
      size="sm"
      footer={
        <div className="flex flex-col-reverse gap-2 sm:flex-row">
          <button
            type="button"
            onClick={dismiss}
            disabled={busy}
            className="btn-ghost flex-1 py-2.5 text-[11.5px] disabled:opacity-50"
          >
            {t("pushPrompt.notNow")}
          </button>
          <button
            type="button"
            onClick={() => void enable()}
            disabled={busy}
            className="btn-primary flex-1 py-2.5 text-[11.5px] disabled:opacity-50"
          >
            <BellRing size={14} />
            {busy ? t("push.busy") : t("pushPrompt.enable")}
          </button>
        </div>
      }
    >
      <div className="space-y-2">
        {[
          { icon: Smartphone, key: "pushPrompt.value1" as const },
          { icon: Share, key: "pushPrompt.value2" as const },
          { icon: BellRing, key: "pushPrompt.value3" as const },
        ].map((item) => (
          <div
            key={item.key}
            className="flex items-start gap-2.5 rounded-2xl border border-line/10 bg-sunken/40 px-3 py-2.5"
          >
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl border border-brand/20 bg-brand/[0.07] text-brand">
              <item.icon size={13} />
            </span>
            <p className="min-w-0 flex-1 text-[10.5px] leading-relaxed text-muted">
              {t(item.key)}
            </p>
          </div>
        ))}
        <p className="px-1 text-[9.5px] leading-relaxed text-faint">{t("pushPrompt.note")}</p>
      </div>
    </Modal>
  );
}
