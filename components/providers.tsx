"use client";

import { AnimatePresence, motion } from "framer-motion";
import { Check, Info, TriangleAlert, X } from "lucide-react";
import { useEffect, type ReactNode } from "react";
import { reconcilePushOwner, registerServiceWorker } from "@/lib/push";
import { MizanProvider, useMizanData, useMizanUi } from "@/lib/store";

/**
 * Registers /sw.js on client load so push notifications can reach an installed
 * MIZAN even when no tab is open. Failures stay silent (see lib/push.ts).
 * It also drops a device subscription that belongs to a previous account.
 */
function ServiceWorkerRegistrar() {
  const { state, hydrated } = useMizanData();

  useEffect(() => {
    void registerServiceWorker();
  }, []);

  useEffect(() => {
    if (!hydrated || !state.session.signedIn) return;
    void reconcilePushOwner(state.profile.id);
  }, [hydrated, state.session.signedIn, state.profile.id]);

  return null;
}

function Toaster() {
  const { toasts } = useMizanUi();
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-24 z-[100] flex flex-col items-center gap-2 px-4 sm:bottom-8 sm:items-end sm:px-6">
      <AnimatePresence initial={false}>
        {toasts.map((toast) => (
          <motion.div
            key={toast.id}
            layout
            initial={{ opacity: 0, y: 18, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.96 }}
            transition={{ type: "spring", stiffness: 380, damping: 30 }}
            className="pointer-events-auto flex w-full max-w-sm items-center gap-3 rounded-2xl border border-line/15 bg-raised/95 px-4 py-3 shadow-lift backdrop-blur-xl"
            role="status"
          >
            <span
              className={
                toast.tone === "warn"
                  ? "flex h-7 w-7 items-center justify-center rounded-full bg-amber/15 text-amber"
                  : toast.tone === "info"
                    ? "flex h-7 w-7 items-center justify-center rounded-full bg-violet/15 text-violet"
                    : "flex h-7 w-7 items-center justify-center rounded-full bg-brand/15 text-brand"
              }
            >
              {toast.tone === "warn" ? (
                <TriangleAlert size={14} />
              ) : toast.tone === "info" ? (
                <Info size={14} />
              ) : (
                <Check size={14} strokeWidth={3} />
              )}
            </span>
            <p className="flex-1 text-[12.5px] font-medium leading-snug text-ink">{toast.message}</p>
            <X size={13} className="text-faint" />
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}

export function Providers({ children }: { children: ReactNode }) {
  return (
    <MizanProvider>
      {children}
      <Toaster />
      <ServiceWorkerRegistrar />
    </MizanProvider>
  );
}
