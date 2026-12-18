"use client";

import { BellRing, Loader2, Share, Smartphone } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Badge, Switch } from "@/components/ui/primitives";
import {
  notificationEnvironment,
  resolveNotificationState,
  type NotificationPromptState,
} from "@/lib/notification-prompt";
import {
  currentPushSubscription,
  detachPushDevice,
  enablePush,
  persistPushSubscription,
  registerServiceWorker,
  type PushErrorCode,
} from "@/lib/push";
import { useMizanData, useMizanUi } from "@/lib/store";

/**
 * Settings card for external Web Push.
 *
 * The switch asks for the browser's Notification permission, subscribes this
 * device with the public VAPID key, and stores the subscription in
 * public.push_subscriptions (cloud mode only).
 *
 * Browser states are handled quietly: unsupported and demo render nothing;
 * denied shows a non-blocking status strip and never calls requestPermission
 * again; iOS outside a standalone PWA shows the install hint instead of a dead
 * toggle.
 */
export function PushSettings() {
  const { state, cloudMode, locale } = useMizanData();
  const { t, toast } = useMizanUi();
  const profileId = state.profile.id;
  const demo = state.session.mode === "demo";
  const [promptState, setPromptState] = useState<NotificationPromptState | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [hint, setHint] = useState<string | null>(null);

  const persist = useCallback(
    async (subscription: PushSubscription) => {
      await persistPushSubscription(subscription, profileId, locale);
    },
    [locale, profileId],
  );

  useEffect(() => {
    let alive = true;
    const next = resolveNotificationState(notificationEnvironment(demo));
    setPromptState(next);
    if (next !== "default" && next !== "granted") return;

    void registerServiceWorker();
    void (async () => {
      const subscription = await currentPushSubscription();
      if (!alive) return;
      setEnabled(Boolean(subscription));
      if (subscription) {
        // Re-link a device that was subscribed before the last sign-in.
        await persist(subscription).catch(() => undefined);
      }
    })();

    return () => {
      alive = false;
    };
  }, [demo, persist]);

  const describe = useCallback(
    (code?: PushErrorCode) => {
      switch (code) {
        case "unsupported":
          return t("push.unsupported");
        case "insecure":
          return t("push.insecure");
        case "missing-key":
          return t("push.missingKey");
        case "denied":
          return t("push.blocked");
        case "dismissed":
          return t("toast.pushDenied");
        default:
          return t("push.subscribeFailed");
      }
    },
    [t],
  );

  const toggle = useCallback(
    async (next: boolean) => {
      if (busy) return;
      // Denied permission cannot be requested again from the page.
      if (next && promptState === "denied") {
        toast(t("push.blocked"), "warn");
        return;
      }
      setBusy(true);
      setHint(null);
      try {
        if (next) {
          const result = await enablePush();
          if (!result.ok || !result.subscription) {
            setHint(describe(result.error));
            toast(t("toast.pushFailed"), "warn");
            return;
          }
          setEnabled(true);
          await persist(result.subscription).catch(() => setHint(t("push.saveFailed")));
          toast(t("toast.pushEnabled"));
        } else {
          // Unsubscribes the browser and removes this device's saved row.
          await detachPushDevice();
          setEnabled(false);
          toast(t("toast.pushDisabled"), "info");
        }
      } finally {
        setBusy(false);
      }
    },
    [busy, describe, persist, promptState, t, toast],
  );

  if (promptState === null || promptState === "unsupported" || promptState === "demo") {
    return null;
  }

  if (promptState === "ios-needs-install") {
    return (
      <section className="card p-5">
        <div className="flex items-start gap-3">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-brand/20 bg-brand/[0.07] text-brand">
            <Share size={15} />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="font-display text-[15px] font-semibold tracking-tight text-ink">
              {t("pushPrompt.iosTitle")}
            </h2>
            <p className="mt-1 text-[10.5px] leading-relaxed text-muted">
              {t("pushPrompt.iosBody")}
            </p>
          </div>
        </div>
      </section>
    );
  }

  if (promptState === "denied") {
    return (
      <section className="card p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="font-display text-[15px] font-semibold tracking-tight text-ink">
              {t("push.title")}
            </h2>
            <p className="mt-1 max-w-md text-[10.5px] leading-relaxed text-muted">
              {t("push.sub")}
            </p>
          </div>
          <Badge tone="neutral" dot>
            {t("push.off")}
          </Badge>
        </div>

        <div
          role="status"
          className="mt-3 flex items-start gap-2 rounded-xl border border-amber/25 bg-amber/[0.06] px-3 py-2.5 text-[10px] leading-relaxed text-amber"
        >
          <BellRing size={12} className="mt-0.5 shrink-0" />
          <span>
            <strong className="font-semibold">{t("pushPrompt.deniedTitle")}.</strong>{" "}
            {t("pushPrompt.deniedBody")}
          </span>
        </div>
      </section>
    );
  }

  const note = hint ?? (!cloudMode ? t("push.demoMode") : null);

  return (
    <section className="card p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-[15px] font-semibold tracking-tight text-ink">
            {t("push.title")}
          </h2>
          <p className="mt-1 max-w-md text-[10.5px] leading-relaxed text-muted">{t("push.sub")}</p>
        </div>
        <Badge tone={enabled ? "positive" : "neutral"} dot>
          {enabled ? t("push.on") : t("push.off")}
        </Badge>
      </div>

      <div className="mt-3 flex items-center justify-between gap-3 rounded-xl border border-line/10 bg-sunken/40 px-3 py-2.5">
        <span className="flex min-w-0 flex-1 items-center gap-2.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-brand/20 bg-brand/[0.07] text-brand">
            {busy ? <Loader2 size={15} className="spinner" /> : <Smartphone size={15} />}
          </span>
          <span className="min-w-0 text-[11px] font-medium leading-snug text-ink">
            {busy ? t("push.busy") : t("push.enable")}
          </span>
        </span>
        <Switch
          checked={enabled}
          onChange={toggle}
          label={t("push.enable")}
        />
      </div>

      {note && (
        <p className="mt-2 flex items-start gap-1.5 text-[9.5px] leading-relaxed text-faint">
          <BellRing size={11} className="mt-0.5 shrink-0" />
          <span>{note}</span>
        </p>
      )}
    </section>
  );
}
