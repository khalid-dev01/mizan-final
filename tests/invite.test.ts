import { describe, expect, it } from "vitest";
import {
  buildInviteLink,
  buildInviteMessage,
  buildInviteShare,
  buildWhatsAppShareUrl,
} from "../lib/invite";

describe("invite share links and messages", () => {
  it("reuses the existing /groups?join= invite-code flow and encodes the code", () => {
    expect(buildInviteLink("https://mizan.app/", "MZN-AB C")).toBe(
      "https://mizan.app/groups?join=MZN-AB%20C",
    );
    expect(buildInviteLink(" https://mizan.app ", " MZN-TEST ")).toBe(
      "https://mizan.app/groups?join=MZN-TEST",
    );
  });

  it("builds a bilingual invite message with the space name and link", () => {
    const groupName = "شقة المعادي 🏠";
    const link = buildInviteLink("https://mizan.app", "MZN-7K2Q");
    const message = buildInviteMessage({ groupName, link, locale: "ar" });

    expect(message).toContain(groupName);
    expect(message).toContain(link);
    expect(message).toContain("MIZAN");
    expect(message).toContain("انضم إلى مساحتي");
    expect(message).toContain("Join my space");
  });

  it("URL-encodes the WhatsApp share text for bilingual names and newlines", () => {
    const share = buildInviteShare({
      origin: "https://mizan.app",
      inviteCode: "MZN-7K2Q",
      groupName: "شقة المعادي 🏠",
      locale: "en",
    });

    expect(share.isDemo).toBe(false);
    expect(share.link).toBe("https://mizan.app/groups?join=MZN-7K2Q");
    expect(share.whatsappUrl.startsWith("https://wa.me/?text=")).toBe(true);

    const encoded = share.whatsappUrl.slice("https://wa.me/?text=".length);
    expect(encoded).not.toMatch(/[\s]/);
    expect(decodeURIComponent(encoded)).toBe(share.message);
    expect(share.whatsappUrl).toBe(buildWhatsAppShareUrl(share.message));
    expect(share.whatsappUrl).toContain("%D8"); // Arabic text is percent-encoded
  });

  it("keeps Live Demo Mode safe without a real invite link or code", () => {
    const share = buildInviteShare({
      origin: "https://mizan.app",
      inviteCode: "MZN-SECRET-TOKEN",
      groupName: "Demo Flat",
      locale: "en",
      isDemo: true,
    });

    expect(share.isDemo).toBe(true);
    expect(share.link).toBe("");
    expect(share.message).toContain("Demo preview");
    expect(share.message).toContain("معاينة تجريبية");
    expect(share.message).toContain("Demo Flat");
    expect(share.message).not.toContain("MZN-SECRET-TOKEN");
    expect(share.message).not.toContain("/groups?join=");
    expect(share.whatsappUrl.startsWith("https://wa.me/?text=")).toBe(true);
    expect(decodeURIComponent(share.whatsappUrl.slice("https://wa.me/?text=".length))).toBe(
      share.message,
    );
  });
});
