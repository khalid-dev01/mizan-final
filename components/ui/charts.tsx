"use client";

import { motion, useReducedMotion } from "framer-motion";
import { useId } from "react";
import { cn } from "@/lib/utils";

export interface Slice {
  label: string;
  value: number;
  color: string;
}

/** Donut built from CSS-var coloured strokes so it follows the theme. */
export function DonutChart({
  slices,
  size = 168,
  thickness = 16,
  centerLabel,
  centerValue,
}: {
  slices: Slice[];
  size?: number;
  thickness?: number;
  centerLabel?: string;
  centerValue?: string;
}) {
  const reduce = useReducedMotion();
  const total = slices.reduce((acc, slice) => acc + slice.value, 0);
  const radius = (size - thickness) / 2;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;

  return (
    <div className="relative inline-flex items-center justify-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          strokeWidth={thickness}
          style={{ stroke: "rgb(var(--line) / 0.09)" }}
        />
        {total > 0 &&
          slices.map((slice, index) => {
            const fraction = slice.value / total;
            const dash = Math.max(fraction * circumference - 4, 0);
            const element = (
              <motion.circle
                key={slice.label}
                cx={size / 2}
                cy={size / 2}
                r={radius}
                fill="none"
                strokeWidth={thickness}
                strokeLinecap="round"
                strokeDasharray={`${dash} ${circumference - dash}`}
                strokeDashoffset={-offset}
                style={{ stroke: slice.color }}
                initial={reduce ? false : { opacity: 0, strokeDasharray: `0 ${circumference}` }}
                animate={{ opacity: 1, strokeDasharray: `${dash} ${circumference - dash}` }}
                transition={{ duration: 0.9, delay: index * 0.08, ease: [0.22, 1, 0.36, 1] }}
              />
            );
            offset += fraction * circumference;
            return element;
          })}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        {centerLabel && <span className="label text-[9px]">{centerLabel}</span>}
        {centerValue && (
          <span className="mt-1 font-display text-xl font-semibold tabular-nums tracking-tight text-ink">
            {centerValue}
          </span>
        )}
      </div>
    </div>
  );
}

export interface BarGroup {
  label: string;
  primary: number;
  secondary?: number;
}

export function BarsChart({
  data,
  height = 132,
  primaryTone = "brand",
  secondaryTone = "violet",
  className,
}: {
  data: BarGroup[];
  height?: number;
  primaryTone?: "brand" | "jade" | "rose" | "amber" | "violet";
  secondaryTone?: "brand" | "jade" | "rose" | "amber" | "violet";
  className?: string;
}) {
  const max = Math.max(1, ...data.flatMap((d) => [d.primary, d.secondary ?? 0]));
  const tones = {
    brand: "rgb(var(--brand))",
    jade: "rgb(var(--jade))",
    rose: "rgb(var(--rose))",
    amber: "rgb(var(--amber))",
    violet: "rgb(var(--violet))",
  };

  return (
    <div className={cn("flex items-end gap-2", className)} style={{ height }}>
      {data.map((group, index) => {
        const primaryHeight = Math.max(3, (group.primary / max) * (height - 26));
        const secondaryHeight = group.secondary
          ? Math.max(2, (group.secondary / max) * (height - 26))
          : 0;
        return (
          <div key={group.label} className="group flex min-w-0 flex-1 flex-col items-center justify-end gap-2">
            <div className="flex h-full w-full items-end justify-center gap-[3px]">
              <motion.div
                initial={{ height: 0 }}
                animate={{ height: primaryHeight }}
                transition={{ duration: 0.7, delay: index * 0.05, ease: [0.22, 1, 0.36, 1] }}
                className="w-full max-w-[14px] rounded-t-[5px] opacity-90 transition group-hover:opacity-100"
                style={{ backgroundColor: tones[primaryTone] }}
              />
              {group.secondary !== undefined && (
                <motion.div
                  initial={{ height: 0 }}
                  animate={{ height: secondaryHeight }}
                  transition={{ duration: 0.7, delay: index * 0.05 + 0.06, ease: [0.22, 1, 0.36, 1] }}
                  className="w-full max-w-[14px] rounded-t-[5px] opacity-40 transition group-hover:opacity-60"
                  style={{ backgroundColor: tones[secondaryTone] }}
                />
              )}
            </div>
            <span className="truncate text-[9px] font-medium uppercase tracking-wide text-faint">
              {group.label}
            </span>
          </div>
        );
      })}
    </div>
  );
}

export function Sparkline({
  values,
  tone = "brand",
  width = 220,
  height = 56,
  fill = true,
  className,
}: {
  values: number[];
  tone?: "brand" | "jade" | "rose" | "amber" | "violet";
  width?: number;
  height?: number;
  fill?: boolean;
  className?: string;
}) {
  const gradientId = useId().replace(/:/g, "");
  const tones = {
    brand: "rgb(var(--brand))",
    jade: "rgb(var(--jade))",
    rose: "rgb(var(--rose))",
    amber: "rgb(var(--amber))",
    violet: "rgb(var(--violet))",
  };
  const color = tones[tone];
  const points = values.length > 1 ? values : [0, 1];
  const max = Math.max(...points);
  const min = Math.min(...points);
  const span = max - min || 1;
  const step = width / (points.length - 1);
  const coords = points.map((value, index) => ({
    x: index * step,
    y: height - 6 - ((value - min) / span) * (height - 14),
  }));

  const path = coords
    .map((point, index) => {
      if (index === 0) return `M ${point.x} ${point.y}`;
      const prev = coords[index - 1];
      const midX = (prev.x + point.x) / 2;
      return `C ${midX} ${prev.y}, ${midX} ${point.y}, ${point.x} ${point.y}`;
    })
    .join(" ");
  const area = `${path} L ${width} ${height} L 0 ${height} Z`;

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className={cn("w-full overflow-visible", className)}
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={`spark-${gradientId}`} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" style={{ stopColor: color, stopOpacity: 0.28 }} />
          <stop offset="100%" style={{ stopColor: color, stopOpacity: 0 }} />
        </linearGradient>
      </defs>
      {fill && <path d={area} fill={`url(#spark-${gradientId})`} />}
      <motion.path
        d={path}
        fill="none"
        strokeWidth={2}
        strokeLinecap="round"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1] }}
        style={{ stroke: color }}
      />
      <circle cx={coords[coords.length - 1].x} cy={coords[coords.length - 1].y} r={2.6} style={{ fill: color }} />
    </svg>
  );
}

export function RingStat({
  value,
  size = 44,
  thickness = 4,
  tone = "brand",
}: {
  value: number;
  size?: number;
  thickness?: number;
  tone?: "brand" | "jade" | "rose" | "amber" | "violet";
}) {
  const radius = (size - thickness) / 2;
  const circumference = 2 * Math.PI * radius;
  const tones = {
    brand: "rgb(var(--brand))",
    jade: "rgb(var(--jade))",
    rose: "rgb(var(--rose))",
    amber: "rgb(var(--amber))",
    violet: "rgb(var(--violet))",
  };
  return (
    <svg width={size} height={size} className="-rotate-90">
      <circle cx={size / 2} cy={size / 2} r={radius} fill="none" strokeWidth={thickness} style={{ stroke: "rgb(var(--line) / 0.1)" }} />
      <motion.circle
        cx={size / 2}
        cy={size / 2}
        r={radius}
        fill="none"
        strokeWidth={thickness}
        strokeLinecap="round"
        strokeDasharray={circumference}
        initial={{ strokeDashoffset: circumference }}
        animate={{ strokeDashoffset: circumference - (Math.min(100, value) / 100) * circumference }}
        transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1] }}
        style={{ stroke: tones[tone] }}
      />
    </svg>
  );
}
