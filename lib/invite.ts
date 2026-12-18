export interface InviteShareInput {
  /** Current site origin, e.g. https://mizan.app */
  origin: string;
  /** Existing space invite code (never a secret token). */
  inviteCode: string;
  groupName: string;
  locale: "en" | "ar";
  /** True in Live Demo Mode: share a safe preview without a real link. */
  isDemo?: boolean;
}

export interface InviteShare {
  isDemo: boolean;
  /** Empty in demo mode so no link is exposed. */
  link: string;
  message: string;
  whatsappUrl: string;
}

/** Joins the existing invite-code flow; the groups page opens the join modal prefilled. */
export function buildInviteLink(origin: string, inviteCode: string): string {
  const base = origin.trim().replace(/\/+$/, "");
  const code = inviteCode.trim();
  return `${base}/groups?join=${encodeURIComponent(code)}`;
}

export function buildInviteMessage(input: {
  groupName: string;
  link: string;
  locale: "en" | "ar";
  isDemo?: boolean;
}): string {
  const name = input.groupName.trim() || "MIZAN";
  if (input.isDemo) {
    return [
      `[Demo preview] Join my space "${name}" on MIZAN — Money, in balance.`,
      `[معاينة تجريبية] انضم إلى مساحتي "${name}" على ميزان — أموالك في توازن.`,
      input.locale === "ar"
        ? "وضع العرض التجريبي: لا يوجد رابط دعوة حقيقي."
        : "Live Demo Mode: no real invite link is shared.",
    ].join("\n");
  }
  const body = [
    `Join my space "${name}" on MIZAN — Money, in balance.`,
    `انضم إلى مساحتي "${name}" على ميزان — أموالك في توازن.`,
  ];
  if (input.link) body.push(input.link);
  return body.join("\n");
}

export function buildWhatsAppShareUrl(message: string): string {
  return `https://wa.me/?text=${encodeURIComponent(message)}`;
}

export function buildInviteShare(input: InviteShareInput): InviteShare {
  const isDemo = Boolean(input.isDemo);
  const link = isDemo ? "" : buildInviteLink(input.origin, input.inviteCode);
  const message = buildInviteMessage({
    groupName: input.groupName,
    link,
    locale: input.locale,
    isDemo,
  });
  return {
    isDemo,
    link,
    message,
    whatsappUrl: buildWhatsAppShareUrl(message),
  };
}

/** Copies text with a legacy fallback for browsers without the async clipboard. */
export async function copyTextWithFallback(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through to the legacy path
  }
  try {
    if (typeof document === "undefined") return false;
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}
