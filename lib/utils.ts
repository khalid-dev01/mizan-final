import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

export function uid(prefix = "id"): string {
  const random = Math.random().toString(36).slice(2, 9);
  return `${prefix}_${Date.now().toString(36)}${random}`;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function safeNumber(value: string): number {
  const parsed = Number.parseFloat(value.replace(/[^\d.-]/g, ""));
  return Number.isFinite(parsed) ? parsed : 0;
}

export function isEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

export function normalizeUsername(value: string): string {
  return value.trim().replace(/^@/, "").toLowerCase();
}

export function isValidUsername(value: string): boolean {
  return /^[a-z0-9._]{3,20}$/.test(normalizeUsername(value));
}

export const TONES = ["jade", "violet", "amber", "rose", "brand"] as const;
export type Tone = (typeof TONES)[number];

export function toneClasses(tone: string): { bg: string; text: string; ring: string } {
  switch (tone) {
    case "violet":
      return { bg: "bg-violet/15", text: "text-violet", ring: "ring-violet/30" };
    case "amber":
      return { bg: "bg-amber/15", text: "text-amber", ring: "ring-amber/30" };
    case "rose":
      return { bg: "bg-rose/15", text: "text-rose", ring: "ring-rose/30" };
    case "brand":
      return { bg: "bg-brand/15", text: "text-brand", ring: "ring-brand/30" };
    default:
      return { bg: "bg-jade/15", text: "text-jade", ring: "ring-jade/30" };
  }
}

export function toneHex(tone: string): string {
  switch (tone) {
    case "violet":
      return "#9b8afb";
    case "amber":
      return "#fbbf24";
    case "rose":
      return "#fb7185";
    case "brand":
      return "#2fe3a8";
    case "jade":
      return "#34d399";
    default:
      return "#8f9bac";
  }
}
