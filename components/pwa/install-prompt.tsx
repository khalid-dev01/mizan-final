"use client";

import { Download, Share, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import {
  PWA_DISMISSAL_STORAGE_KEY,
  clearPwaDismissal,
  isIOSDevice,
  isStandaloneMode,
  readPwaDismissal,
  shouldShowPwaBanner,
  writePwaDismissal,
} from "@/lib/pwa-install";
import { cn } from "@/lib/utils";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

export type InstallPromptVariant = "banner" | "settings";

export interface InstallPromptProps {
  variant?: InstallPromptVariant;
  className?: string;
}

export function InstallPrompt({ variant = "banner", className }: InstallPromptProps) {
  const [mounted, setMounted] = useState(false);
  const [standalone, setStandalone] = useState(false);
  const [ios, setIos] = useState(false);
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const [installed, setInstalled] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setMounted(true);
    try {
      setStandalone(isStandaloneMode());
      setIos(isIOSDevice());
      setDismissed(readPwaDismissal() !== null);
    } catch {
      setDismissed(false);
    }

    const onBeforeInstallPrompt = (event: Event) => {
      event.preventDefault();
      setDeferredPrompt(event as BeforeInstallPromptEvent);
    };
    const onAppInstalled = () => {
      setInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener("beforeinstallprompt", onBeforeInstallPrompt);
    window.addEventListener("appinstalled", onAppInstalled);

    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstallPrompt);
      window.removeEventListener("appinstalled", onAppInstalled);
    };
  }, []);

  const dismiss = useCallback(() => {
    writePwaDismissal();
    setDismissed(true);
  }, []);

  const install = useCallback(async () => {
    if (!deferredPrompt || busy) return;
    setBusy(true);
    try {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice.outcome === "accepted") {
        setInstalled(true);
        setDeferredPrompt(null);
      }
    } catch {
      /* ignore */
    } finally {
      setBusy(false);
    }
  }, [deferredPrompt, busy]);

  // Avoid SSR hydration mismatches: render nothing until mounted.
  if (!mounted) return null;

  const isInstalled = installed || standalone;

  // Settings variant: permanent, calm option.
  if (variant === "settings") {
    return (
      <section className={cn("card p-5", className)}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="font-display text-[15px] font-semibold tracking-tight text-ink">
              تثبيت التطبيق على جهازك
            </h2>
            <p className="mt-1 text-[10.5px] leading-relaxed text-muted">
              تثبيت ميزان على الشاشة الرئيسية لوصول أسرع.
            </p>
          </div>
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#04180f] text-brand">
            <Download size={16} />
          </span>
        </div>

        <div className="mt-3">
          {isInstalled ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-jade/20 bg-jade/10 px-3 py-1.5 text-[11px] font-semibold text-jade">
              التطبيق مثبّت بالفعل
            </span>
          ) : deferredPrompt ? (
            <button
              type="button"
              onClick={() => void install()}
              disabled={busy}
              className="btn-primary w-full py-2.5 text-[11.5px] disabled:opacity-50"
            >
              <Download size={14} />
              {busy ? "جاري التثبيت..." : "تثبيت التطبيق"}
            </button>
          ) : ios ? (
            <p className="rounded-2xl border border-line/10 bg-sunken/40 px-3 py-2.5 text-[11px] leading-relaxed text-muted">
              لتثبيت ميزان على آيفون: اضغط زر المشاركة ثم إضافة إلى الشاشة الرئيسية
            </p>
          ) : (
            <p className="rounded-2xl border border-line/10 bg-sunken/40 px-3 py-2.5 text-[11px] leading-relaxed text-muted">
              متاح من قائمة المتصفح
            </p>
          )}
        </div>
      </section>
    );
  }

  // Banner variant.
  if (isInstalled) return null;
  if (dismissed) return null;
  if (!shouldShowPwaBanner({ isStandalone: standalone, dismissed, hasPrompt: !!deferredPrompt, isIOS: ios })) {
    return null;
  }

  return (
    <div
      role="status"
      className={cn(
        "fixed inset-x-3 z-30 mx-auto max-w-md rounded-2xl border border-line/10 bg-surface/95 px-4 py-3 shadow-lift backdrop-blur-xl",
        "bottom-24 lg:bottom-6",
        className,
      )}
    >
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#04180f] text-brand">
          <Download size={18} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[12px] font-semibold text-ink">تثبيت التطبيق على جهازك</p>
          <p className="mt-0.5 text-[10.5px] leading-relaxed text-muted">
            {ios
              ? "لتثبيت ميزان على آيفون: اضغط زر المشاركة ثم إضافة إلى الشاشة الرئيسية"
              : "وصول أسرع وتجربة أفضل على شاشتك الرئيسية."}
          </p>
        </div>
        <button
          type="button"
          onClick={dismiss}
          aria-label="إغلاق"
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-muted transition hover:bg-raised/60 hover:text-ink"
        >
          <X size={15} />
        </button>
      </div>

      <div className="mt-3 flex items-center gap-2">
        {deferredPrompt && (
          <button
            type="button"
            onClick={() => void install()}
            disabled={busy}
            className="btn-primary flex-1 py-2.5 text-[11.5px] disabled:opacity-50"
          >
            <Download size={14} />
            {busy ? "جاري التثبيت..." : "تثبيت التطبيق"}
          </button>
        )}
        {ios && (
          <div className="flex-1 rounded-xl border border-line/10 bg-sunken/40 px-3 py-2 text-[10.5px] text-muted">
            <Share size={12} className="me-1 inline" />
            زر المشاركة → إضافة إلى الشاشة الرئيسية
          </div>
        )}
        <button
          type="button"
          onClick={dismiss}
          className="btn-quiet px-3 py-2.5 text-[11px]"
        >
          لاحقاً
        </button>
      </div>
    </div>
  );
}

export default InstallPrompt;
