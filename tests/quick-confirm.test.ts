import crypto from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  from: vi.fn(),
  sendNotification: vi.fn(),
  setVapidDetails: vi.fn(),
}));

vi.mock("@supabase/supabase-js", () => ({
  createClient: vi.fn(() => ({
    from: mocks.from,
    rpc: mocks.rpc,
  })),
}));

vi.mock("web-push", () => ({
  default: {
    setVapidDetails: mocks.setVapidDetails,
    sendNotification: mocks.sendNotification,
  },
}));

import { POST } from "../app/api/settlements/quick-confirm/route";

const SERVICE_KEY = "service-role-test-key";
const SETTLEMENT_ID = "11111111-1111-4111-8111-111111111111";
const PAYER = "22222222-2222-4222-8222-222222222222";
const RECIPIENT = "33333333-3333-4333-8333-333333333333";

function makeToken(tokenSettlementId = SETTLEMENT_ID, recipient = RECIPIENT): string {
  const issuedAt = Math.floor(Date.now() / 1000);
  const signature = crypto
    .createHmac("sha256", SERVICE_KEY)
    .update(`${tokenSettlementId}:${recipient}:${issuedAt}`)
    .digest("hex");
  return `${issuedAt}.${signature}`;
}

function mockSettlementRow(status = "pending") {
  mocks.from.mockImplementation((table: string) => {
    if (table === "settlements") {
      return {
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({
              data: {
                id: SETTLEMENT_ID,
                group_id: "44444444-4444-4444-8444-444444444444",
                from_user: PAYER,
                to_user: RECIPIENT,
                amount: 125,
                currency: "EGP",
                status,
              },
              error: null,
            }),
          }),
        }),
      };
    }
    if (table === "push_subscriptions") {
      return {
        select: () => ({
          eq: async () => ({
            data: [
              {
                endpoint: "https://push.example/device-1",
                p256dh: "p256dh",
                auth: "auth",
                locale: "en",
              },
            ],
            error: null,
          }),
        }),
      };
    }
    throw new Error(`Unexpected table: ${table}`);
  });
}

function confirmRequest(): Request {
  return new Request("http://localhost/api/settlements/quick-confirm", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ settlementId: SETTLEMENT_ID, token: makeToken() }),
  });
}

describe("POST /api/settlements/quick-confirm", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-key";
    process.env.SUPABASE_SERVICE_ROLE_KEY = SERVICE_KEY;
    process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY = "vapid-public";
    process.env.VAPID_PRIVATE_KEY = "vapid-private";
    process.env.VAPID_SUBJECT = "mailto:notifications@mizan.app";
    mocks.sendNotification.mockResolvedValue(undefined);
    mocks.setVapidDetails.mockReturnValue(undefined);
  });

  it("claims a pending settlement atomically and sends one confirmation push", async () => {
    mockSettlementRow("pending");
    mocks.rpc.mockResolvedValueOnce({ data: SETTLEMENT_ID, error: null });

    const response = await POST(confirmRequest());

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    expect(mocks.rpc).toHaveBeenCalledWith("confirm_settlement_service", {
      p_settlement: SETTLEMENT_ID,
      p_recipient: RECIPIENT,
    });
    expect(mocks.sendNotification).toHaveBeenCalledTimes(1);
    // The quick-confirm push reflects the exact settled amount (here a partial payment).
    const payload = JSON.parse(String(mocks.sendNotification.mock.calls[0][1])) as { body: string };
    expect(payload.body).toContain("125");
  });

  it("rejects a second attempt with 409 and sends no duplicate push", async () => {
    mockSettlementRow("pending");
    mocks.rpc
      .mockResolvedValueOnce({ data: SETTLEMENT_ID, error: null })
      .mockResolvedValueOnce({ data: null, error: null });

    const first = await POST(confirmRequest());
    expect(first.status).toBe(200);
    expect(mocks.sendNotification).toHaveBeenCalledTimes(1);

    const second = await POST(confirmRequest());
    expect(second.status).toBe(409);
    const body = (await second.json()) as Record<string, unknown>;
    expect(body.already).toBe(true);
    expect(typeof body.errorEn).toBe("string");
    expect(typeof body.errorAr).toBe("string");
    expect(body.errorEn).toBe("This settlement was already processed.");
    expect(body.errorAr).toBe("تمت معالجة هذه التسوية بالفعل.");

    expect(mocks.rpc).toHaveBeenCalledTimes(2);
    expect(mocks.sendNotification).toHaveBeenCalledTimes(1);
  });

  it("returns 409 with no side effects when the row was already processed", async () => {
    mockSettlementRow("confirmed");
    mocks.rpc.mockResolvedValueOnce({ data: null, error: null });

    const response = await POST(confirmRequest());

    expect(response.status).toBe(409);
    expect((await response.json()).already).toBe(true);
    expect(mocks.sendNotification).not.toHaveBeenCalled();
  });

  it("rejects an invalid token before touching the settlement", async () => {
    mockSettlementRow("pending");

    const response = await POST(
      new Request("http://localhost/api/settlements/quick-confirm", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ settlementId: SETTLEMENT_ID, token: "1.bad" }),
      }),
    );

    expect(response.status).toBe(403);
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(mocks.sendNotification).not.toHaveBeenCalled();
  });
});
