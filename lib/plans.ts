import { SUPPORT_EMAIL, SUPPORT_WHATSAPP } from "./support";
import type { CurrencyCode, Locale } from "./types";

/** Subscription tiers. Kept here so components never hardcode strings. */
export type PlanTier = "free" | "plus";

/**
 * Central plan limits. Free own at most 1 created shared space and cannot
 * export PDF/CSV statements. Personal wallets are always unlimited. Joining
 * another member's space is never limited.
 */
export const PLAN_LIMITS = {
  free: {
    maxOwnedSpaces: 1,
    pdfExport: false,
    spreadsheetExport: false,
  },
  plus: {
    maxOwnedSpaces: Infinity,
    pdfExport: true,
    spreadsheetExport: true,
  },
} as const;

/**
 * Editable display pricing. Change these values here only — never scatter
 * prices across components. Manual activation (MTN MoMo / local transfer /
 * WhatsApp) is the only payment path.
 */
export const PLAN_PRICING = {
  free: {
    amount: 0,
    period: "month" as const,
    currency: "SDG" as CurrencyCode,
  },
  plus: {
    amount: 2500,
    period: "month" as const,
    currency: "SDG" as CurrencyCode,
    yearlyAmount: 25000,
    yearlyPeriod: "year" as const,
  },
} as const;

export type PlanStatus = {
  tier: PlanTier;
  isPlus: boolean;
  isExpired: boolean;
  canCreateSharedSpace: boolean;
  canExport: boolean;
};

/**
 * Pure plan resolver.
 *   - null expiry on plus = active (no end date)
 *   - past expiry = downgraded limits, isExpired true, spaces stay accessible
 *   - legacy accounts with >1 owned spaces are never locked out; they only
 *     cannot create another space on Free
 */
export function resolvePlanStatus(
  plan: PlanTier | string | null | undefined,
  planExpiresAt: string | Date | null | undefined,
  ownedSpaceCount: number,
  now: Date | string | number = new Date(),
): PlanStatus {
  const nowMs = now instanceof Date ? now.getTime() : new Date(now).getTime();
  let expiresMs: number | null = null;
  if (planExpiresAt instanceof Date) {
    expiresMs = planExpiresAt.getTime();
  } else if (typeof planExpiresAt === "string" && planExpiresAt.trim()) {
    const parsed = new Date(planExpiresAt).getTime();
    expiresMs = Number.isFinite(parsed) ? parsed : null;
  }

  const hasPlusPlan = plan === "plus";
  const expired = hasPlusPlan && expiresMs !== null && expiresMs <= nowMs;
  const isPlus = hasPlusPlan && !expired;
  const owned = Number.isFinite(ownedSpaceCount) ? Math.max(0, Math.floor(ownedSpaceCount)) : 0;

  return {
    tier: isPlus ? "plus" : "free",
    isPlus,
    isExpired: expired,
    canCreateSharedSpace: isPlus || owned < PLAN_LIMITS.free.maxOwnedSpaces,
    canExport: isPlus && PLAN_LIMITS.plus.pdfExport,
  };
}

/**
 * Manual activation details. Both env vars are optional and blank by default.
 * We never invent a phone number or account number: an empty value falls back
 * to the Support contact links.
 */
export function getManualActivationInfo(): {
  momoNumber: string;
  localTransferInfo: string;
  hasDetails: boolean;
} {
  const momoNumber = (process.env.NEXT_PUBLIC_MOMO_NUMBER ?? "").trim();
  const localTransferInfo = (process.env.NEXT_PUBLIC_LOCAL_TRANSFER_INFO ?? "").trim();
  return {
    momoNumber,
    localTransferInfo,
    hasDetails: Boolean(momoNumber || localTransferInfo),
  };
}

export type UpgradeMethod = "mtn_momo" | "local_transfer" | "whatsapp";

export interface UpgradeMessageInput {
  displayName?: string | null;
  email?: string | null;
  referenceCode?: string | null;
  method?: UpgradeMethod;
  locale?: Locale;
}

/** Plain-text WhatsApp / email body for a manual Mizan Plus activation. */
export function buildUpgradeMessage(input: UpgradeMessageInput): string {
  const ar = input.locale === "ar";
  const name = (input.displayName ?? "").trim() || (ar ? "غير محدد" : "Not provided");
  const email = (input.email ?? "").trim() || (ar ? "غير محدد" : "Not provided");
  const reference = (input.referenceCode ?? "").trim();
  const methodLabel: Record<UpgradeMethod, string> = ar
    ? { mtn_momo: "MTN MoMo", local_transfer: "تحويل محلي", whatsapp: "واتساب" }
    : { mtn_momo: "MTN MoMo", local_transfer: "Local transfer", whatsapp: "WhatsApp" };
  const method = methodLabel[input.method ?? "whatsapp"];

  const lines = ar
    ? [
        "مرحباً ميزان، أريد تفعيل ميزان بلس (Mizan Plus).",
        `الاسم: ${name}`,
        `البريد: ${email}`,
        `طريقة الدفع: ${method}`,
        reference ? `رقم المرجع / الإيصال: ${reference}` : "رقم المرجع / الإيصال: (لم أرسله بعد)",
      ]
    : [
        "Hello Mizan, I want to activate Mizan Plus.",
        `Name: ${name}`,
        `Email: ${email}`,
        `Payment method: ${method}`,
        reference ? `Reference / receipt code: ${reference}` : "Reference / receipt code: (not sent yet)",
      ];

  return lines.join("\n");
}

/**
 * Offline-safe activation link. Uses the configured Support WhatsApp number
 * when present; otherwise falls back to the Support email. Everything is
 * URL-encoded, including Arabic names and special characters.
 */
export function buildUpgradeContactUrl(input: UpgradeMessageInput): string {
  const message = buildUpgradeMessage(input);
  if (SUPPORT_WHATSAPP) {
    return `https://wa.me/${SUPPORT_WHATSAPP}?text=${encodeURIComponent(message)}`;
  }
  const subject =
    input.locale === "ar" ? "طلب تفعيل ميزان بلس" : "Mizan Plus activation request";
  return `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(message)}`;
}

/** True when the upgrade CTA points to WhatsApp. */
export const upgradeContactIsWhatsapp = (): boolean => Boolean(SUPPORT_WHATSAPP);

/** Owned/created spaces on the client. Cloud adds createdBy when available. */
export function countOwnedSpaces(
  groups: Array<{
    createdBy?: string | null;
    members: Array<{ userId: string; role: "admin" | "member" }>;
  }>,
  userId: string,
): number {
  return groups.filter((group) => {
    if (group.createdBy) return group.createdBy === userId;
    // Older cloud payloads omit created_by: the creator starts as admin.
    return group.members.some((member) => member.userId === userId && member.role === "admin");
  }).length;
}
