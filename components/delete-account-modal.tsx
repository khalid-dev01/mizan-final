"use client";

import { motion } from "framer-motion";
import { ShieldAlert, TriangleAlert } from "lucide-react";
import { useEffect, useState } from "react";
import { Field, Modal } from "@/components/ui/primitives";
import { useMizan } from "@/lib/store";

export function DeleteAccountModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t, state, cloudMode, deleteAccount, toast } = useMizan();
  const [word, setWord] = useState("");
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const pinEnabled = state.profile.pinEnabled;
  const pinMatches = pinEnabled && pin.length === 4 && pin === state.profile.pin;
  const confirmed = word.trim().toUpperCase() === "DELETE" || pinMatches;

  useEffect(() => {
    if (open) {
      setWord("");
      setPin("");
      setBusy(false);
      setError("");
    }
  }, [open]);

  const run = async () => {
    if (!confirmed || busy) return;
    setBusy(true);
    setError("");
    const result = await deleteAccount();
    setBusy(false);
    if (result.ok) {
      toast(t("toast.accountDeleted"), "info");
      onClose();
      return;
    }
    const reason = result.reason ?? "error";
    if (reason === "balance" || reason === "debts") {
      setError(t("delete.balance"));
    } else if (reason === "pending") {
      setError(t("delete.pending"));
    } else if (reason === "unauthorized") {
      setError(t("delete.unauthorized"));
    } else if (reason === "config") {
      setError(t("delete.config"));
    } else {
      setError(result.message ? `${t("delete.failed")} ${result.message}` : t("delete.failed"));
    }
  };

  return (
    <Modal open={open} onClose={busy ? () => undefined : onClose} title={t("delete.title")} size="sm">
      <div className="space-y-4">
        <div className="flex items-start gap-3 rounded-2xl border border-rose/25 bg-rose/[0.06] p-3.5">
          <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-rose/15 text-rose">
            <TriangleAlert size={15} />
          </span>
          <div className="space-y-1.5">
            <p className="text-[11px] leading-relaxed text-muted">{t("delete.warning")}</p>
            <p className="text-[10.5px] leading-relaxed text-rose/80">{t("settings.deleteBalanceRule")}</p>
          </div>
        </div>

        <Field label={t("delete.typeLabel")} hint="DELETE">
          <input
            className="field font-semibold uppercase tracking-[0.2em] tabular-nums"
            value={word}
            onChange={(event) => setWord(event.target.value)}
            placeholder="DELETE"
            autoComplete="off"
            dir="ltr"
            disabled={busy}
          />
        </Field>

        {pinEnabled && (
          <Field label={t("delete.pinLabel")} hint={t("delete.or")}>
            <input
              className="field text-center text-lg font-semibold tracking-[0.5em] tabular-nums"
              value={pin}
              inputMode="numeric"
              maxLength={4}
              onChange={(event) => setPin(event.target.value.replace(/\D/g, "").slice(0, 4))}
              placeholder="••••"
              dir="ltr"
              disabled={busy}
            />
          </Field>
        )}

        {!cloudMode && (
          <p className="flex items-start gap-2 text-[10px] leading-relaxed text-faint">
            <ShieldAlert size={12} className="mt-0.5 shrink-0" />
            {t("delete.demoNote")}
          </p>
        )}

        {error && <p className="text-[11px] font-medium text-rose">{error}</p>}

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" onClick={onClose} disabled={busy} className="btn-ghost px-4 py-2 text-[11.5px]">
            {t("delete.cancel")}
          </button>
          <motion.button
            type="button"
            whileTap={{ scale: 0.97 }}
            onClick={run}
            disabled={!confirmed || busy}
            className="btn border border-rose/30 bg-rose/15 px-4 py-2 text-[11.5px] font-semibold text-rose hover:bg-rose/25 disabled:opacity-40"
          >
            {busy ? t("delete.working") : t("delete.confirm")}
          </motion.button>
        </div>
      </div>
    </Modal>
  );
}
