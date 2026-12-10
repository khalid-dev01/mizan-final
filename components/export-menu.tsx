"use client";

import { AnimatePresence, motion } from "framer-motion";
import { ChevronDown, Download, FileSpreadsheet, FileText } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useMizanUi } from "@/lib/store";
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
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const container = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onClick = (event: MouseEvent) => {
      if (!container.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, [open]);

  const run = async (kind: "csv" | "pdf") => {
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
            className="absolute end-0 top-[calc(100%+6px)] z-40 w-56 overflow-hidden rounded-2xl border border-line/15 bg-raised/95 p-1.5 shadow-lift backdrop-blur-xl"
          >
            <button
              type="button"
              role="menuitem"
              onClick={() => run("csv")}
              className="flex w-full items-start gap-2.5 rounded-xl px-2.5 py-2 text-start transition hover:bg-surface"
            >
              <FileSpreadsheet size={15} className="mt-0.5 text-jade" />
              <span>
                <span className="block text-[11.5px] font-medium text-ink">{t("export.csv")}</span>
                <span className="block text-[10px] text-faint">.csv · Excel & Sheets</span>
              </span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => run("pdf")}
              className="flex w-full items-start gap-2.5 rounded-xl px-2.5 py-2 text-start transition hover:bg-surface"
            >
              <FileText size={15} className="mt-0.5 text-rose" />
              <span>
                <span className="block text-[11.5px] font-medium text-ink">{t("export.pdf")}</span>
                <span className="block text-[10px] text-faint">.pdf · print ready</span>
              </span>
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
