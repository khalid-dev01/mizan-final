"use client";

import { motion } from "framer-motion";
import { Delete, Fingerprint, KeyRound, Loader2, Lock, ShieldCheck } from "lucide-react";
import { BrandLockup } from "@/components/brand/logo";
import { useEffect, useState, type ReactNode } from "react";
import { Modal } from "@/components/ui/primitives";
import { useMizanActions, useMizanData, useMizanUi } from "@/lib/store";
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
  const { state } = useMizanData();
  const { pinUnlocked, unlockPin, unlockWithBiometric, biometric, t, toast } = useMizanUi();
  const { signOut, forgotPin } = useMizanActions();
  const [value, setValue] = useState("");
  const [error, setError] = useState(false);
  const [bioError, setBioError] = useState(false);
  const [forgotOpen, setForgotOpen] = useState(false);
  const [forgotBusy, setForgotBusy] = useState(false);
  const [forgotError, setForgotError] = useState("");

  const locked = state.profile.pinEnabled && !pinUnlocked;

  const tryBiometric = async () => {
    setBioError(false);
    const ok = await unlockWithBiometric();
    if (!ok) setBioError(true);
  };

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
    let alive = true;
    void unlockPin(value).then((ok) => {
      if (!alive) return;
      if (!ok) {
        setError(true);
        window.setTimeout(() => {
          setError(false);
          setValue("");
        }, 600);
        return;
      }
      setValue("");
    });
    return () => {
      alive = false;
    };
  }, [value, unlockPin]);

  if (!locked) return <>{children}</>;

  return (
    <>
      {children}
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.28 }}
        className="fixed inset-0 z-[140] overflow-y-auto bg-canvas"
        role="dialog"
        aria-modal="true"
        aria-label={t("pin.appTitle")}
      >
        {/* ambient lighting */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 opacity-90"
          style={{
            background:
              "radial-gradient(60% 45% at 50% -5%, rgb(var(--brand) / 0.16), transparent 70%), radial-gradient(45% 35% at 85% 105%, rgba(214, 178, 120, 0.09), transparent 70%)",
          }}
        />

        <div className="relative mx-auto flex min-h-dvh w-full max-w-sm flex-col justify-center gap-6 px-5 py-10">
          <div className="flex flex-col items-center gap-3 text-center">
            <BrandLockup showTagline />
          </div>

          <motion.div
            initial={{ opacity: 0, y: 18, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ type: "spring", stiffness: 260, damping: 26 }}
            className="card p-6 text-center"
          >
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-brand/25 bg-brand/[0.08] text-brand">
              <Lock size={22} />
            </div>
            <h2 className="mt-4 font-display text-lg font-semibold tracking-tight text-ink">
              {t("pin.appTitle")}
            </h2>
            <p className="mx-auto mt-1.5 max-w-[270px] text-[11px] leading-relaxed text-muted">
              {t("pin.appSub")}
            </p>

            {biometric.enabled && (
              <div className="mt-5 space-y-2">
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.97 }}
                  onClick={tryBiometric}
                  disabled={biometric.busy}
                  className="btn-primary w-full py-2.5 text-[12px] disabled:opacity-60"
                >
                  {biometric.busy ? <Loader2 size={15} className="animate-spin" /> : <Fingerprint size={15} />}
                  {biometric.busy ? t("pin.biometricPending") : t("pin.useBiometric")}
                </motion.button>
                {bioError && <p className="text-[10.5px] font-medium text-rose">{t("pin.biometricFailed")}</p>}
                <div className="flex items-center gap-2 pt-1 text-[9px] uppercase tracking-[0.18em] text-faint">
                  <span className="h-px flex-1 bg-line/10" />
                  {t("pin.orPin")}
                  <span className="h-px flex-1 bg-line/10" />
                </div>
              </div>
            )}

            <div className="my-6">
              <PinDots value={value} error={error} />
              {error && <p className="mt-3 text-[11px] font-medium text-rose">{t("pin.wrong")}</p>}
            </div>

            <Keypad
              onDigit={(digit) => setValue((prev) => (prev.length < 4 ? prev + digit : prev))}
              onDelete={() => setValue((prev) => prev.slice(0, -1))}
            />

            <p className="mt-5 flex items-center justify-center gap-1.5 text-[10px] text-faint">
              <ShieldCheck size={11} /> {t("pin.deviceNote")}
            </p>
          </motion.div>

          {forgotOpen ? (
            <div className="mx-auto w-full max-w-sm rounded-2xl border border-amber/25 bg-amber/[0.06] px-4 py-3.5 text-start">
              <p className="text-[11.5px] font-semibold text-ink">{t("pin.forgotTitle")}</p>
              <p className="mt-1 text-[10.5px] leading-relaxed text-muted">{t("pin.forgotBody")}</p>
              {forgotError && (
                <p role="alert" className="mt-2 text-[10.5px] font-medium text-rose">
                  {forgotError}
                </p>
              )}
              <div className="mt-3 flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setForgotOpen(false);
                    setForgotError("");
                  }}
                  disabled={forgotBusy}
                  className="btn-ghost flex-1 justify-center py-2.5 text-[11px] disabled:opacity-50"
                >
                  {t("common.cancel")}
                </button>
                <button
                  type="button"
                  disabled={forgotBusy}
                  onClick={async () => {
                    setForgotBusy(true);
                    setForgotError("");
                    try {
                      await forgotPin();
                      toast(t("pin.resetDone"), "info");
                    } catch {
                      setForgotError(t("pin.forgotFailed"));
                    } finally {
                      setForgotBusy(false);
                    }
                  }}
                  className="btn-primary flex-1 justify-center py-2.5 text-[11px] disabled:opacity-60"
                >
                  {forgotBusy ? t("common.loading") : t("pin.forgotConfirm")}
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setForgotOpen(true)}
              className="mx-auto flex min-h-[44px] items-center gap-1.5 text-[10.5px] font-medium text-faint underline-offset-4 transition hover:text-amber hover:underline"
            >
              <KeyRound size={12} /> {t("pin.forgot")}
            </button>
          )}

          <button
            type="button"
            onClick={() => void signOut()}
            className="mx-auto text-[10.5px] font-medium text-faint underline-offset-4 transition hover:text-rose hover:underline"
          >
            {t("pin.signOut")}
          </button>
        </div>
      </motion.div>
    </>
  );
}

export function PinSetupModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t, setPin, toast } = useMizanUi();
  const { state } = useMizanData();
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
          void setPin(next)
            .then(() => {
              toast(t("toast.pinSaved"));
              onClose();
            })
            .catch((err) =>
              setError(err instanceof Error ? err.message : t("pin.forgotFailed")),
            );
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
              void setPin(null)
                .then(() => {
                  toast(t("toast.pinRemoved"), "info");
                  onClose();
                })
                .catch((err) =>
                  setError(err instanceof Error ? err.message : t("pin.forgotFailed")),
                );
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
