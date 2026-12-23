"use client";

import { AnimatePresence, motion } from "framer-motion";
import {
  Banknote,
  Bus,
  CircleEllipsis,
  Clapperboard,
  Coffee,
  GraduationCap,
  Handshake,
  HeartPulse,
  House,
  Plane,
  Plug,
  Repeat,
  ShoppingBag,
  ShoppingBasket,
  Utensils,
  X,
  type LucideIcon,
} from "lucide-react";
import { cloneElement, isValidElement, useEffect, useId, type ReactNode } from "react";
import { initials } from "@/lib/format";
import type { CategoryId } from "@/lib/types";
import { cn, toneClasses, toneHex } from "@/lib/utils";

/* ---------------------------------- avatar ---------------------------------- */
export function Avatar({
  name,
  tone = "jade",
  src,
  size = "md",
  className,
  ring = false,
}: {
  name: string;
  tone?: string;
  src?: string | null;
  size?: "xs" | "sm" | "md" | "lg" | "xl";
  className?: string;
  ring?: boolean;
}) {
  const sizes = {
    xs: "h-6 w-6 text-[9px]",
    sm: "h-8 w-8 text-[10px]",
    md: "h-10 w-10 text-xs",
    lg: "h-14 w-14 text-sm",
    xl: "h-20 w-20 text-xl",
  };
  const tints = toneClasses(tone);
  return (
    <span
      className={cn(
        "relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full font-semibold",
        sizes[size],
        tints.bg,
        tints.text,
        ring && "ring-2 ring-canvas",
        className,
      )}
      style={{ backgroundColor: `${toneHex(tone)}1f` }}
      aria-hidden={false}
    >
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt={name} className="h-full w-full object-cover" />
      ) : (
        initials(name)
      )}
    </span>
  );
}

/* ---------------------------------- badges ---------------------------------- */
type BadgeTone = "positive" | "negative" | "pending" | "neutral" | "brand" | "violet";

export function Badge({
  children,
  tone = "neutral",
  className,
  dot = false,
}: {
  children: ReactNode;
  tone?: BadgeTone;
  className?: string;
  dot?: boolean;
}) {
  const tones: Record<BadgeTone, string> = {
    positive: "bg-jade/10 text-jade border-jade/20",
    negative: "bg-rose/10 text-rose border-rose/20",
    pending: "bg-amber/10 text-amber border-amber/25",
    neutral: "bg-ink/[0.04] text-muted border-transparent",
    brand: "bg-brand/10 text-brand border-brand/25",
    violet: "bg-violet/10 text-violet border-violet/25",
  };
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.08em]",
        tones[tone],
        className,
      )}
    >
      {dot && <span className="h-1.5 w-1.5 rounded-full bg-current" />}
      {children}
    </span>
  );
}

/* ------------------------------- category icon ------------------------------- */
const ICONS: Record<string, LucideIcon> = {
  utensils: Utensils,
  "shopping-basket": ShoppingBasket,
  bus: Bus,
  house: House,
  plug: Plug,
  "graduation-cap": GraduationCap,
  clapperboard: Clapperboard,
  "heart-pulse": HeartPulse,
  "shopping-bag": ShoppingBag,
  coffee: Coffee,
  plane: Plane,
  repeat: Repeat,
  banknote: Banknote,
  handshake: Handshake,
  "circle-ellipsis": CircleEllipsis,
};

export function CategoryIcon({
  icon,
  tone = "muted",
  size = "md",
  className,
}: {
  icon: string;
  tone?: string;
  size?: "sm" | "md" | "lg";
  className?: string;
}) {
  const Icon = ICONS[icon] ?? CircleEllipsis;
  const sizes = { sm: "h-8 w-8 rounded-xl", md: "h-10 w-10 rounded-2xl", lg: "h-12 w-12 rounded-2xl" };
  const iconSize = { sm: 14, md: 17, lg: 20 };
  const tints = toneClasses(tone);
  return (
    <span
      className={cn("inline-flex shrink-0 items-center justify-center border border-line/5", sizes[size], tints.bg, tints.text, className)}
    >
      <Icon size={iconSize[size]} strokeWidth={1.9} />
    </span>
  );
}

export const CATEGORY_ICONS = ICONS;
export type { CategoryId };

/* ---------------------------------- buttons --------------------------------- */
export function IconButton({
  children,
  onClick,
  label,
  className,
  active = false,
  disabled = false,
}: {
  children: ReactNode;
  onClick?: () => void;
  label: string;
  className?: string;
  active?: boolean;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      disabled={disabled}
      className={cn(
        "inline-flex h-9 w-9 items-center justify-center rounded-full border transition",
        active
          ? "border-brand/30 bg-brand/10 text-brand"
          : "border-line/10 bg-surface/50 text-muted hover:border-line/20 hover:text-ink",
        disabled && "opacity-40",
        className,
      )}
    >
      {children}
    </button>
  );
}

/* ---------------------------------- layout ---------------------------------- */
export function SectionHeading({
  title,
  subtitle,
  action,
  className,
}: {
  title: string;
  subtitle?: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("mb-4 flex flex-wrap items-end justify-between gap-3", className)}>
      <div>
        <h2 className="font-display text-lg font-semibold tracking-tight text-ink">{title}</h2>
        {subtitle && <p className="mt-1 text-xs leading-relaxed text-muted">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  body,
  action,
}: {
  icon: ReactNode;
  title: string;
  body?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-3xl border border-dashed border-line/15 px-6 py-12 text-center">
      <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-raised/70 text-muted">
        {icon}
      </div>
      <p className="font-display text-sm font-semibold text-ink">{title}</p>
      {body && <p className="mt-1 max-w-sm text-xs leading-relaxed text-muted">{body}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

/* ---------------------------------- switch ---------------------------------- */
export function Switch({
  checked,
  onChange,
  label,
  disabled = false,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        "relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors duration-300",
        checked ? "border-brand/40 bg-brand/80" : "border-line/15 bg-sunken",
        disabled && "opacity-40",
      )}
    >
      <motion.span
        layout
        transition={{ type: "spring", stiffness: 500, damping: 34 }}
        className={cn(
          "block h-[18px] w-[18px] rounded-full bg-white shadow-sm",
          checked ? "ms-[22px]" : "ms-[3px]",
        )}
      />
    </button>
  );
}

/* ---------------------------------- segmented -------------------------------- */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  size = "md",
  className,
}: {
  options: { value: T; label: string; icon?: ReactNode }[];
  value: T;
  onChange: (next: T) => void;
  size?: "sm" | "md";
  className?: string;
}) {
  return (
    <div
      className={cn(
        "inline-flex items-center gap-1 rounded-full border border-line/10 bg-sunken/70 p-1",
        className,
      )}
      role="tablist"
    >
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(option.value)}
            className={cn(
              "relative inline-flex items-center justify-center gap-1.5 rounded-full font-medium transition-colors",
              size === "sm" ? "px-2.5 py-1 text-[11px]" : "px-3.5 py-1.5 text-xs",
              active ? "text-brand-ink" : "text-muted hover:text-ink",
            )}
          >
            {active && (
              <motion.span
                layoutId={`segmented-${options.map((o) => o.value).join("-")}`}
                className="absolute inset-0 rounded-full bg-brand"
                transition={{ type: "spring", stiffness: 400, damping: 32 }}
              />
            )}
            <span className="relative inline-flex items-center gap-1.5">
              {option.icon}
              {option.label}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/* ------------------------------------ tabs ----------------------------------- */
export function Tabs({
  tabs,
  value,
  onChange,
  layoutId = "tabs",
}: {
  tabs: { id: string; label: string; count?: number }[];
  value: string;
  onChange: (id: string) => void;
  layoutId?: string;
}) {
  return (
    <div className="flex flex-wrap gap-1" role="tablist">
      {tabs.map((tab) => {
        const active = tab.id === value;
        return (
          <button
            key={tab.id}
            role="tab"
            aria-selected={active}
            onClick={() => onChange(tab.id)}
            className={cn(
              "relative shrink-0 rounded-full px-3.5 py-2 text-xs font-medium transition-colors",
              active ? "text-ink" : "text-muted hover:text-ink",
            )}
          >
            {active && (
              <motion.span
                layoutId={`${layoutId}-pill`}
                className="absolute inset-0 rounded-full border border-line/10 bg-raised/90"
                transition={{ type: "spring", stiffness: 380, damping: 32 }}
              />
            )}
            <span className="relative flex items-center gap-1.5">
              {tab.label}
              {typeof tab.count === "number" && (
                <span
                  className={cn(
                    "rounded-full px-1.5 py-0.5 text-[9px] tabular-nums",
                    active ? "bg-brand/15 text-brand" : "bg-ink/[0.06] text-muted",
                  )}
                >
                  {tab.count}
                </span>
              )}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/* ---------------------------------- modal ----------------------------------- */
export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  size = "md",
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: ReactNode;
  footer?: ReactNode;
  size?: "sm" | "md" | "lg";
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previous;
    };
  }, [open, onClose]);

  const widths = { sm: "sm:max-w-sm", md: "sm:max-w-lg", lg: "sm:max-w-2xl" };

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[80] flex items-end justify-center sm:items-center sm:p-6">
          <motion.button
            type="button"
            aria-label="Close dialog"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={onClose}
            className="absolute inset-0 cursor-default bg-black/55 backdrop-blur-sm"
          />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={title}
            initial={{ opacity: 0, y: 40, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 24, scale: 0.98 }}
            transition={{ type: "spring", stiffness: 300, damping: 30 }}
            className={cn(
              "relative z-10 flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-[28px] border border-line/15 bg-surface shadow-lift sm:rounded-3xl",
              widths[size],
            )}
          >
            <div className="flex items-start justify-between gap-4 border-b border-line/10 px-5 pb-4 pt-5">
              <div>
                <h3 className="font-display text-base font-semibold tracking-tight text-ink">{title}</h3>
                {description && (
                  <p className="mt-1 max-w-md text-[11px] leading-relaxed text-muted">{description}</p>
                )}
              </div>
              <IconButton label="Close" onClick={onClose} className="h-8 w-8 shrink-0">
                <X size={15} />
              </IconButton>
            </div>
            <div className="scrollbar-slim flex-1 overflow-y-auto px-5 py-4">{children}</div>
            {footer && (
              <div className="safe-bottom border-t border-line/10 bg-surface/95 px-5 py-3.5">{footer}</div>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}

/* ---------------------------------- progress --------------------------------- */
export function ProgressBar({
  value,
  tone = "brand",
  className,
}: {
  value: number;
  tone?: "brand" | "jade" | "rose" | "amber" | "violet";
  className?: string;
}) {
  const colors = {
    brand: "bg-brand",
    jade: "bg-jade",
    rose: "bg-rose",
    amber: "bg-amber",
    violet: "bg-violet",
  };
  return (
    <div className={cn("h-1.5 w-full overflow-hidden rounded-full bg-ink/[0.07]", className)}>
      <motion.div
        initial={{ width: 0 }}
        animate={{ width: `${Math.min(100, Math.max(0, value))}%` }}
        transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1] }}
        className={cn("h-full rounded-full", colors[tone])}
      />
    </div>
  );
}

export function Field({
  label,
  hint,
  error,
  children,
  className,
}: {
  label: string;
  hint?: string;
  error?: string;
  children: ReactNode;
  className?: string;
}) {
  const generatedId = useId();
  const childProps = (isValidElement(children) ? (children.props as { id?: string; name?: string }) : {}) ?? {};
  const enhanced =
    isValidElement(children) && !childProps.id
      ? cloneElement(children as any, {
          id: generatedId,
          name: childProps.name ?? generatedId,
        })
      : children;
  return (
    <label className={cn("block", className)}>
      <span className="mb-1.5 flex items-baseline justify-between gap-2">
        <span className="text-[11px] font-medium uppercase tracking-[0.12em] text-faint">{label}</span>
        {hint && <span className="text-[10px] text-faint/80">{hint}</span>}
      </span>
      {enhanced}
      {error && <span className="mt-1 block text-[11px] font-medium text-rose">{error}</span>}
    </label>
  );
}
