"use client";

import { motion } from "framer-motion";
import { Delete, Fingerprint, KeyRound, Lock, ShieldCheck } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { Modal } from "@/components/ui/primitives";
import { useMizan } from "@/lib/store";
import { cn } from "@/lib/utils";

/** Numeric keypad shared by the gate and the setup flow. */
export function PinDots({ value, length = 4, error = false }: { value: string; length?: number; error?: boolean }) {
  return (
    <div className={cn("flex items-center justify-center gap-3", error && "animate-[shake_0.35s_ease]")}>
      {Array.from({ length }).map((_, index) => {
        const filled = index < value.length;
        return (
          <motion.span
            key={index}
            animate={error ? { x: [0, -6, 6, -4, 4, 0] } : { scale: filled ? 1.08 : 1 }}
            transition={{ duration: 0.32 }}
            className={cn(
              "flex h-11 w-11 items-center justify-center rounded-2xl border text-lg font-semibold tabular-nums transition-colors",
              error
                ? "border-rose/50 bg-rose/10 text-rose"
                : filled
                  ? "border-brand/45 bg-brand/10 text-brand"
                  : "border-line/15 bg-sunken/60 text-transparent",
            )}
          >
            {filled ? "•" : "·"}
          </motion.span>
        );
      })}
    </div>
  );
}

function Keypad({
  onDigit,
  onDelete,
  disabled = false,
}: {
  onDigit: (digit: string) => void;
  onDelete: () => void;
  disabled?: boolean;
}) {
  return (
    <div className="mx-auto grid w-full max-w-[240px] grid-cols-3 gap-2">
      {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((digit) => (
        <motion.button
          key={digit}
          type="button"
          whileTap={{ scale: 0.94 }}
          disabled={disabled}
          onClick={() => onDigit(digit)}
          className="h-12 rounded-2xl border border-line/10 bg-raised/60 text-base font-semibold tabular-nums text-ink transition hover:border-brand/30 hover:bg-raised disabled:opacity-40"
        >
          {digit}
        </motion.button>
      ))}
      <span className="flex h-12 items-center justify-center">
        <Fingerprint size={18} className="text-faint/50" />
      </span>
      <motion.button
        type="button"
        whileTap={{ scale: 0.94 }}
        disabled={disabled}
        onClick={() => onDigit("0")}
        className="h-12 rounded-2xl border border-line/10 bg-raised/60 text-base font-semibold tabular-nums text-ink transition hover:border-brand/30 hover:bg-raised disabled:opacity-40"
      >
        0
      </motion.button>
      <motion.button
        type="button"
        whileTap={{ scale: 0.94 }}
        onClick={onDelete}
        aria-label="Delete digit"
        className="flex h-12 items-center justify-center rounded-2xl border border-line/10 bg-raised/40 text-muted transition hover:text-rose"
      >
        <Delete size={16} />
      </motion.button>
    </div>
  );
}

export function PinGate({ children }: { children: ReactNode }) {
  const { state, pinUnlocked, unlockPin, t } = useMizan();
  const [value, setValue] = useState("");
  const [error, setError] = useState(false);

  const locked = state.profile.pinEnabled && !pinUnlocked;

  useEffect(() => {
    if (!locked) setValue("");
  }, [locked]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!locked) return;
      if (/^\d$/.test(event.key)) setValue((prev) => (prev.length < 4 ? prev + event.key : prev));
      if (event.key === "Backspace") setValue((prev) => prev.slice(0, -1));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [locked]);

  useEffect(() => {
    if (value.length !== 4) return;
    const ok = unlockPin(value);
    if (!ok) {
      setError(true);
      const timeout = window.setTimeout(() => {
        setError(false);
        setValue("");
      }, 600);
      return () => window.clearTimeout(timeout);
    }
    setValue("");
    return undefined;
  }, [value, unlockPin]);

  if (!locked) return <>{children}</>;

  return (
    <div className="flex min-h-[72dvh] items-center justify-center py-8">
      <motion.div
        initial={{ opacity: 0, y: 16, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ type: "spring", stiffness: 260, damping: 26 }}
        className="card w-full max-w-sm p-6 text-center"
      >
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-brand/25 bg-brand/[0.08] text-brand">
          <Lock size={22} />
        </div>
        <h2 className="mt-4 font-display text-lg font-semibold tracking-tight text-ink">{t("pin.title")}</h2>
        <p className="mx-auto mt-1.5 max-w-[260px] text-[11px] leading-relaxed text-muted">{t("pin.sub")}</p>

        <div className="my-6">
          <PinDots value={value} error={error} />
          {error && <p className="mt-3 text-[11px] font-medium text-rose">{t("pin.wrong")}</p>}
        </div>

        <Keypad
          onDigit={(digit) => setValue((prev) => (prev.length < 4 ? prev + digit : prev))}
          onDelete={() => setValue((prev) => prev.slice(0, -1))}
        />

        <p className="mt-5 flex items-center justify-center gap-1.5 text-[10px] text-faint">
          <ShieldCheck size={11} /> {t("personal.pinSub")}
        </p>
      </motion.div>
    </div>
  );
}

export function PinSetupModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t, setPin, toast, state } = useMizan();
  const [stage, setStage] = useState<"create" | "confirm">("create");
  const [first, setFirst] = useState("");
  const [second, setSecond] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (open) {
      setStage("create");
      setFirst("");
      setSecond("");
      setError("");
    }
  }, [open]);

  const value = stage === "create" ? first : second;

  const push = (digit: string) => {
    if (stage === "create") {
      const next = (first + digit).slice(0, 4);
      setFirst(next);
      if (next.length === 4) {
        window.setTimeout(() => setStage("confirm"), 220);
      }
    } else {
      const next = (second + digit).slice(0, 4);
      setSecond(next);
      if (next.length === 4) {
        if (next === first) {
          setPin(next);
          toast(t("toast.pinSaved"));
          onClose();
        } else {
          setError(t("pin.mismatch"));
          window.setTimeout(() => {
            setSecond("");
            setStage("create");
            setFirst("");
            setError("");
          }, 700);
        }
      }
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={stage === "create" ? t("pin.setTitle") : t("pin.confirmTitle")}
      description={t("pin.setSub")}
      size="sm"
    >
      <div className="pb-2 text-center">
        <PinDots value={value} error={Boolean(error)} />
        {error && <p className="mt-3 text-[11px] font-medium text-rose">{error}</p>}
        <div className="mt-5">
          <Keypad
            onDigit={push}
            onDelete={() =>
              stage === "create"
                ? setFirst((prev) => prev.slice(0, -1))
                : setSecond((prev) => prev.slice(0, -1))
            }
          />
        </div>
        {state.profile.pin && (
          <button
            type="button"
            onClick={() => {
              setPin(null);
              toast(t("toast.pinRemoved"), "info");
              onClose();
            }}
            className="mt-4 text-[10.5px] font-medium text-rose/80 hover:text-rose"
          >
            {t("pin.remove")}
          </button>
        )}
      </div>
    </Modal>
  );
}

export function PinBadge({ enabled }: { enabled: boolean }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-semibold",
        enabled ? "border-brand/30 bg-brand/10 text-brand" : "border-line/15 bg-sunken/60 text-faint",
      )}
    >
      <KeyRound size={10} />
      {enabled ? "PIN" : "PIN off"}
    </span>
  );
}
