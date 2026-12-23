"use client";

import { AnimatePresence, motion } from "framer-motion";
import { ChevronDown, Download, FileSpreadsheet, FileText, Lock, Sparkles } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { countOwnedSpaces, resolvePlanStatus } from "@/lib/plans";
import { useMizanData, useMizanUi } from "@/lib/store";
import { cn } from "@/lib/utils";

export function ExportMenu({
  onCsv,
  onPdf,
  label,
  compact = false,
}: {
  onCsv: () => void;
  onPdf: () => void | Promise<void>;
  label?: string;
  compact?: boolean;
}) {
  const { t } = useMizanUi();
  const { state, locale } = useMizanData();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const container = useRef<HTMLDivElement>(null);

  const me = state.profile;
  const isDemo = state.session.signedIn && state.session.mode === "demo";
  const planStatus = resolvePlanStatus(
    me.plan ?? "free",
    me.planExpiresAt ?? null,
    countOwnedSpaces(state.groups, me.id),
  );
  // Live Demo Mode stays testable: exports run as a clearly labelled Plus preview.
  const canExport = planStatus.canExport || isDemo;
  const ar = locale === "ar";
  const previewLabel = ar ? "عرض تجريبي · معاينة بلس" : "Live demo · Plus preview";
  const upgradeLabel = ar ? "الترقية إلى ميزان بلس" : "Upgrade to Mizan Plus";

  useEffect(() => {
    if (!open) return;
    const onClick = (event: MouseEvent) => {
      if (!container.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, [open]);

  const run = async (kind: "csv" | "pdf") => {
    if (!canExport) return;
    setOpen(false);
    if (kind === "pdf") {
      setBusy(true);
      try {
        await onPdf();
      } finally {
        setBusy(false);
      }
    } else {
      onCsv();
    }
  };

  return (
    <div className="relative" ref={container}>
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        className={cn("btn-ghost py-2 text-[11px]", compact ? "px-2.5" : "px-3.5")}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={label ?? t("common.export")}
        disabled={busy}
      >
        <Download size={13} className={busy ? "animate-pulse" : undefined} />
        {!compact && (label ?? t("common.export"))}
        <ChevronDown size={12} className={cn("transition", open && "rotate-180")} />
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: -6, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -4, scale: 0.98 }}
            transition={{ duration: 0.16 }}
            role="menu"
            className="absolute end-0 top-[calc(100%+6px)] z-40 w-64 overflow-hidden rounded-2xl border border-line/15 bg-raised/95 p-1.5 shadow-lift backdrop-blur-xl"
          >
            <button
              type="button"
              role="menuitem"
              onClick={() => run("csv")}
              disabled={!canExport}
              className={cn(
                "flex w-full items-start gap-2.5 rounded-xl px-2.5 py-2 text-start transition",
                canExport ? "hover:bg-surface" : "cursor-not-allowed opacity-60",
              )}
            >
              {canExport ? (
                <FileSpreadsheet size={15} className="mt-0.5 shrink-0 text-jade" />
              ) : (
                <Lock size={15} className="mt-0.5 shrink-0 text-faint" />
              )}
              <span>
                <span className="block text-[11.5px] font-medium text-ink">{t("export.csv")}</span>
                <span className="block text-[10px] text-faint">.csv · Excel &amp; Sheets</span>
              </span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => run("pdf")}
              disabled={!canExport}
              className={cn(
                "flex w-full items-start gap-2.5 rounded-xl px-2.5 py-2 text-start transition",
                canExport ? "hover:bg-surface" : "cursor-not-allowed opacity-60",
              )}
            >
              {canExport ? (
                <FileText size={15} className="mt-0.5 shrink-0 text-rose" />
              ) : (
                <Lock size={15} className="mt-0.5 shrink-0 text-faint" />
              )}
              <span>
                <span className="block text-[11.5px] font-medium text-ink">{t("export.pdf")}</span>
                <span className="block text-[10px] text-faint">.pdf · print ready</span>
              </span>
            </button>

            {isDemo && (
              <p className="mt-1 flex items-center gap-1.5 border-t border-line/10 px-2.5 pb-1 pt-2 text-[10px] font-medium text-brand">
                <Sparkles size={11} /> {previewLabel}
              </p>
            )}

            {!canExport && (
              <Link
                href="/pricing"
                className="mt-1 flex items-center justify-between gap-2 rounded-xl border border-brand/25 bg-brand/[0.07] px-2.5 py-2 text-[11px] font-semibold text-brand transition hover:bg-brand/15"
              >
                <span className="flex items-center gap-1.5">
                  <Lock size={11} /> {upgradeLabel}
                </span>
                <span className="text-[10px] font-normal text-brand/80">/pricing</span>
              </Link>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
