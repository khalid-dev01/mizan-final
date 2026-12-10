"use client";

import { motion } from "framer-motion";
import { ShieldAlert, TriangleAlert } from "lucide-react";
import { useEffect, useState } from "react";
import { Field, Modal } from "@/components/ui/primitives";
import { verifyPin } from "@/lib/pin";
import { useMizanActions, useMizanData, useMizanUi } from "@/lib/store";

export function DeleteAccountModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { state, cloudMode } = useMizanData();
  const { t, toast } = useMizanUi();
  const { deleteAccount } = useMizanActions();
  const [word, setWord] = useState("");
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [pinOk, setPinOk] = useState(false);

  const pinEnabled = state.profile.pinEnabled;
  const confirmed = word.trim().toUpperCase() === "DELETE" || (pinEnabled && pinOk);

  useEffect(() => {
    if (open) {
      setWord("");
      setPin("");
      setBusy(false);
      setError("");
      setPinOk(false);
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
              onChange={(event) => {
                const next = event.target.value.replace(/\D/g, "").slice(0, 4);
                setPin(next);
                if (next.length !== 4) {
                  setPinOk(false);
                  return;
                }
                // The stored value is a hash, so compare it, never the digits.
                void verifyPin(next, state.profile.pin).then(setPinOk);
              }}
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
