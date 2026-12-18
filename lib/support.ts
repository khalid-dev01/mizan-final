/**
 * Support contact. Configure with NEXT_PUBLIC_SUPPORT_EMAIL and/or
 * NEXT_PUBLIC_SUPPORT_WHATSAPP (digits only, with country code).
 * WhatsApp wins when both are set.
 */
export const SUPPORT_EMAIL =
  process.env.NEXT_PUBLIC_SUPPORT_EMAIL?.trim() || "support@mizan.app";

const rawWhatsapp = process.env.NEXT_PUBLIC_SUPPORT_WHATSAPP?.trim() || "";
export const SUPPORT_WHATSAPP = rawWhatsapp.replace(/[^\d]/g, "");

export const supportHref = (): string =>
  SUPPORT_WHATSAPP ? `https://wa.me/${SUPPORT_WHATSAPP}` : `mailto:${SUPPORT_EMAIL}`;

export const supportIsWhatsapp = (): boolean => Boolean(SUPPORT_WHATSAPP);

export const supportLabel = (): string =>
  SUPPORT_WHATSAPP ? `WhatsApp +${SUPPORT_WHATSAPP}` : SUPPORT_EMAIL;
