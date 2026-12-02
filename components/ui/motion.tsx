"use client";

import { animate, motion, useMotionValue, useReducedMotion, useSpring, useTransform } from "framer-motion";
import { useEffect, useState, type ReactNode } from "react";
import { formatMoney, formatNumber } from "@/lib/format";
import type { CurrencyCode, Locale } from "@/lib/types";
import { cn } from "@/lib/utils";

export const springSoft = { type: "spring", stiffness: 210, damping: 26, mass: 0.9 } as const;
export const springSnappy = { type: "spring", stiffness: 380, damping: 30 } as const;

export function FadeIn({
  children,
  delay = 0,
  y = 12,
  className,
}: {
  children: ReactNode;
  delay?: number;
  y?: number;
  className?: string;
}) {
  const reduce = useReducedMotion();
  return (
    <motion.div
      initial={reduce ? false : { opacity: 0, y }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.55, delay, ease: [0.22, 1, 0.36, 1] }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

export function StaggerList({
  children,
  className,
  delay = 0,
}: {
  children: ReactNode;
  className?: string;
  delay?: number;
}) {
  return (
    <motion.div
      initial="hidden"
      animate="show"
      variants={{
        hidden: {},
        show: { transition: { staggerChildren: 0.06, delayChildren: delay } },
      }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

export function StaggerItem({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <motion.div
      variants={{
        hidden: { opacity: 0, y: 14 },
        show: { opacity: 1, y: 0, transition: { duration: 0.5, ease: [0.22, 1, 0.36, 1] } },
      }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

/** Spring-animated currency amount. */
export function AnimatedMoney({
  value,
  currency,
  locale,
  className,
  compact = false,
  signed = false,
}: {
  value: number;
  currency: CurrencyCode;
  locale: Locale;
  className?: string;
  compact?: boolean;
  signed?: boolean;
}) {
  const reduce = useReducedMotion();
  const spring = useSpring(value, { stiffness: 110, damping: 22, mass: 0.8 });
  useEffect(() => {
    spring.set(value);
  }, [spring, value]);
  const text = useTransform(spring, (latest) =>
    formatMoney(latest, currency, locale, { compact, signed }),
  );
  return <motion.span className={cn("tabular-nums", className)}>{reduce ? formatMoney(value, currency, locale, { compact, signed }) : text}</motion.span>;
}

/** Counts up from 0 on mount — used for hero metrics. */
export function CountUp({
  value,
  locale,
  decimals = 0,
  suffix = "",
  className,
}: {
  value: number;
  locale: Locale;
  decimals?: number;
  suffix?: string;
  className?: string;
}) {
  const reduce = useReducedMotion();
  const [display, setDisplay] = useState(reduce ? value : 0);

  useEffect(() => {
    if (reduce) {
      setDisplay(value);
      return;
    }
    const controls = animate(0, value, {
      duration: 1.1,
      ease: [0.22, 1, 0.36, 1],
      onUpdate: (latest) => setDisplay(latest),
    });
    return () => controls.stop();
  }, [value, reduce]);

  return (
    <span className={cn("tabular-nums", className)}>
      {formatNumber(display, locale, decimals)}
      {suffix}
    </span>
  );
}

export function Pressable({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <motion.div whileTap={{ scale: 0.98 }} whileHover={{ y: -2 }} transition={springSoft} className={className}>
      {children}
    </motion.div>
  );
}

export { motion, useMotionValue, useTransform };
