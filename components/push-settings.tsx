"use client";

import { BellRing, Loader2, Smartphone } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Badge, Switch } from "@/components/ui/primitives";
import {
  currentPushSubscription,
  detachPushDevice,
  enablePush,
  pushPermission,
  pushSupported,
  registerServiceWorker,
  rememberPushOwner,
  subscriptionPayload,
  type PushErrorCode,
} from "@/lib/push";
import { useMizanData, useMizanUi } from "@/lib/store";

/**
 * Settings card for external Web Push.
 *
 * The switch asks for the browser's Notification permission, subscribes this
 * device with the public VAPID key, and stores the subscription in
 * public.push_subscriptions (cloud mode only).
 */
export function PushSettings() {
  const { state, cloudMode, locale } = useMizanData();
  const { t, toast } = useMizanUi();
  const profileId = state.profile.id;
  const [supported, setSupported] = useState<boolean | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [hint, setHint] = useState<string | null>(null);

  const persist = useCallback(
    async (subscription: PushSubscription) => {
      // Marks the device as this account's, so the next sign-in can detach it.
      rememberPushOwner(profileId);
      if (!cloudMode) return;
      const api = await import("@/lib/supabase/api");
      await api.savePushSubscription(subscriptionPayload(subscription, locale));
    },
    [cloudMode, locale, profileId],
  );

  useEffect(() => {
    let alive = true;
    const usable = pushSupported();
    setSupported(usable);
    if (!usable) return;

    void registerServiceWorker();
    void (async () => {
      const subscription = await currentPushSubscription();
      if (!alive) return;
      setEnabled(Boolean(subscription));
      if (pushPermission() === "denied") setHint(t("push.blocked"));
      if (subscription) {
        // Re-link a device that was subscribed before the last sign-in.
        await persist(subscription).catch(() => undefined);
      }
    })();

    return () => {
      alive = false;
    };
  }, [persist, t]);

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
      if (busy || supported === false) return;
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
    [busy, describe, persist, supported, t, toast],
  );

  const note = hint ?? (supported === false ? t("push.unsupported") : !cloudMode ? t("push.demoMode") : null);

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
