import type { TKey } from "./i18n";
import type { NotificationKind } from "./types";

type Translate = (key: TKey, vars?: Record<string, string | number>) => string;

const TITLES: Record<NotificationKind, TKey> = {
  "expense.created": "notif.expenseCreated",
  "expense.edited": "notif.expenseEdited",
  "settlement.requested": "notif.settlementRequested",
  "settlement.confirmed": "notif.settlementConfirmed",
  "member.paused": "notif.memberPaused",
  "member.added": "notif.memberAdded",
  system: "notif.system",
};

/**
 * Notifications store the text from the moment they were written. This builds
 * the wording again in the current language when the list is rendered.
 */
export function notificationText(
  kind: NotificationKind,
  actorName: string | undefined,
  t: Translate,
): { title: string; body: string } {
  const name = actorName ?? "";
  const title = t(TITLES[kind] ?? "notif.system", { name });
  if (kind === "settlement.requested") return { title, body: t("notif.body.requested") };
  if (kind === "settlement.confirmed") return { title, body: t("notif.body.confirmed", { name }) };
  return { title, body: t("notif.body.generic") };
}
