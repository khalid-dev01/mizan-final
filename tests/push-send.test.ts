import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  createClient: vi.fn(),
  sendNotification: vi.fn(),
  setVapidDetails: vi.fn(),
  state: {
    user: { id: "" },
    membership: null as { group_id: string; user_id: string; role: string; status: string } | null,
    group: null as { id: string; name: string } | null,
    members: [] as { group_id: string; user_id: string; role: string; status: string }[],
    profiles: {} as Record<string, { display_name: string }>,
    expenses: {} as Record<string, Record<string, unknown>>,
    settlements: {} as Record<string, Record<string, unknown>>,
    subscriptions: [] as { user_id: string; endpoint: string; p256dh: string; auth: string; locale: string }[],
    lastSubscriptionRecipients: [] as string[],
  },
}));

vi.mock("@supabase/supabase-js", () => ({
  createClient: mocks.createClient,
}));

vi.mock("web-push", () => ({
  default: {
    setVapidDetails: mocks.setVapidDetails,
    sendNotification: mocks.sendNotification,
  },
}));

import { POST } from "../app/api/push/send/route";

const GROUP_ID = "11111111-1111-4111-8111-111111111111";
const ADMIN = "22222222-2222-4222-8222-222222222222";
const ACTOR = "33333333-3333-4333-8333-333333333333";
const INVOLVED = "44444444-4444-4444-8444-444444444444";
const OUTSIDER = "55555555-5555-4555-8555-555555555555";
const EXPENSE_ID = "66666666-6666-4666-8666-666666666666";
const SETTLEMENT_ID = "77777777-7777-4777-8777-777777777777";
const MISSING_ID = "88888888-8888-4888-8888-888888888888";

type Query = {
  table: string;
  action: string;
  single: boolean;
  filters: Array<{ column: string; value: unknown; op: "eq" | "in" }>;
  select: (columns: string) => Query;
  eq: (column: string, value: unknown) => Query;
  in: (column: string, values: unknown[]) => Query;
  order: () => Query;
  limit: () => Query;
  delete: () => Query;
  maybeSingle: () => Query;
  then: (resolve: (value: unknown) => void, reject?: (reason: unknown) => void) => void;
};

function rowMatches(row: Record<string, unknown>, filters: Query["filters"]): boolean {
  return filters.every((filter) =>
    filter.op === "eq"
      ? row[filter.column] === filter.value
      : Array.isArray(filter.value) && filter.value.includes(row[filter.column]),
  );
}

function runQuery(table: string, action: string, filters: Query["filters"], single: boolean) {
  const state = mocks.state;
  if (action === "delete") return { data: null, error: null };

  if (table === "group_members") {
    const byUser = filters.find((filter) => filter.column === "user_id");
    if (byUser) {
      const row = state.membership && rowMatches(state.membership, filters) ? state.membership : null;
      return { data: single ? row : row ? [row] : [], error: null };
    }
    return { data: state.members.filter((row) => rowMatches(row, filters)), error: null };
  }

  if (table === "groups") {
    const row = state.group && rowMatches(state.group as unknown as Record<string, unknown>, filters)
      ? state.group
      : null;
    return { data: single ? row : row ? [row] : [], error: null };
  }

  if (table === "profiles") {
    const idFilter = filters.find((filter) => filter.column === "id");
    const row = idFilter ? state.profiles[String(idFilter.value)] ?? null : null;
    return { data: row, error: null };
  }

  if (table === "expenses") {
    const row = Object.values(state.expenses).find((item) => rowMatches(item, filters)) ?? null;
    return { data: row, error: null };
  }

  if (table === "settlements") {
    const row = Object.values(state.settlements).find((item) => rowMatches(item, filters)) ?? null;
    return { data: row, error: null };
  }

  if (table === "push_subscriptions") {
    const recipientFilter = filters.find((filter) => filter.column === "user_id");
    const recipients = Array.isArray(recipientFilter?.value) ? (recipientFilter.value as string[]) : [];
    state.lastSubscriptionRecipients = recipients;
    return {
      data: state.subscriptions.filter((row) => recipients.includes(row.user_id)),
      error: null,
    };
  }

  return { data: single ? null : [], error: null };
}

function makeQuery(table: string): Query {
  const query: Query = {
    table,
    action: "select",
    single: false,
    filters: [],
    select: () => query,
    eq: (column, value) => {
      query.filters.push({ column, value, op: "eq" });
      return query;
    },
    in: (column, values) => {
      query.filters.push({ column, value: values, op: "in" });
      return query;
    },
    order: () => query,
    limit: () => query,
    delete: () => {
      query.action = "delete";
      return query;
    },
    maybeSingle: () => {
      query.single = true;
      return query;
    },
    then: (resolve, reject) => {
      Promise.resolve(runQuery(table, query.action, query.filters, query.single)).then(resolve, reject);
    },
  };
  return query;
}

function installClients() {
  mocks.createClient.mockImplementation((_url: string, key: string) => {
    if (key === "anon-key") {
      return {
        auth: {
          getUser: async () => ({ data: { user: mocks.state.user }, error: null }),
        },
      };
    }
    return { from: (table: string) => makeQuery(table) };
  });
}

function installState() {
  const state = mocks.state;
  state.user = { id: OUTSIDER };
  state.membership = { group_id: GROUP_ID, user_id: OUTSIDER, role: "member", status: "active" };
  state.group = { id: GROUP_ID, name: "Flat" };
  state.members = [
    { group_id: GROUP_ID, user_id: ADMIN, role: "admin", status: "active" },
    { group_id: GROUP_ID, user_id: ACTOR, role: "member", status: "active" },
    { group_id: GROUP_ID, user_id: INVOLVED, role: "member", status: "active" },
    { group_id: GROUP_ID, user_id: OUTSIDER, role: "member", status: "active" },
  ];
  state.profiles = {
    [ADMIN]: { display_name: "Admin" },
    [ACTOR]: { display_name: "Actor" },
    [INVOLVED]: { display_name: "Involved" },
    [OUTSIDER]: { display_name: "Outsider" },
  };
  state.expenses = {
    [EXPENSE_ID]: {
      id: EXPENSE_ID,
      group_id: GROUP_ID,
      title: "Private groceries",
      amount: 100,
      currency: "EGP",
      created_by: ACTOR,
      paid_by: ACTOR,
      participants: [ACTOR, INVOLVED],
      is_private: true,
    },
  };
  state.settlements = {
    [SETTLEMENT_ID]: {
      id: SETTLEMENT_ID,
      group_id: GROUP_ID,
      from_user: ACTOR,
      to_user: INVOLVED,
      amount: 50,
      currency: "EGP",
      status: "pending",
      is_private: true,
    },
  };
  state.subscriptions = [ADMIN, ACTOR, INVOLVED, OUTSIDER].map((userId, index) => ({
    user_id: userId,
    endpoint: `https://push.example/device-${index}`,
    p256dh: "p256dh",
    auth: "auth",
    locale: "en",
  }));
  state.lastSubscriptionRecipients = [];
}

function sendRequest(body: Record<string, unknown>): Request {
  return new Request("http://localhost/api/push/send", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: "Bearer token" },
    body: JSON.stringify(body),
  });
}

describe("POST /api/push/send private record access", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-key";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-test-key";
    process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY = "vapid-public";
    process.env.VAPID_PRIVATE_KEY = "vapid-private";
    process.env.VAPID_SUBJECT = "mailto:notifications@mizan.app";
    installState();
    installClients();
    mocks.sendNotification.mockResolvedValue(undefined);
    mocks.setVapidDetails.mockReturnValue(undefined);
  });

  it("sends a private expense alert only to involved members and space admins", async () => {
    mocks.state.user = { id: ACTOR };
    mocks.state.membership = { group_id: GROUP_ID, user_id: ACTOR, role: "member", status: "active" };

    const response = await POST(
      sendRequest({
        groupId: GROUP_ID,
        kind: "expense.created",
        entityType: "expense",
        entityId: EXPENSE_ID,
      }),
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ sent: 2, failed: 0, removed: 0 });
    expect(mocks.state.lastSubscriptionRecipients).toEqual([ADMIN, INVOLVED]);
    expect(mocks.state.lastSubscriptionRecipients).not.toContain(ACTOR);
    expect(mocks.state.lastSubscriptionRecipients).not.toContain(OUTSIDER);
    expect(mocks.sendNotification).toHaveBeenCalledTimes(2);
  });

  it("sends a private settlement alert only to involved members and space admins", async () => {
    mocks.state.user = { id: ACTOR };
    mocks.state.membership = { group_id: GROUP_ID, user_id: ACTOR, role: "member", status: "active" };

    const response = await POST(
      sendRequest({
        groupId: GROUP_ID,
        kind: "settlement.requested",
        entityType: "settlement",
        entityId: SETTLEMENT_ID,
        settlementId: SETTLEMENT_ID,
      }),
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ sent: 2, failed: 0, removed: 0 });
    expect(mocks.state.lastSubscriptionRecipients).toEqual([ADMIN, INVOLVED]);
    expect(mocks.state.lastSubscriptionRecipients).not.toContain(ACTOR);
    expect(mocks.state.lastSubscriptionRecipients).not.toContain(OUTSIDER);
    expect(mocks.sendNotification).toHaveBeenCalledTimes(2);
  });

  it("returns the exact same rejection for an uninvolved caller and a missing record", async () => {
    // OUTSIDER is a member, but not involved and not an admin.
    const privateExpense = await POST(
      sendRequest({
        groupId: GROUP_ID,
        kind: "expense.created",
        entityType: "expense",
        entityId: EXPENSE_ID,
      }),
    );
    const privateSettlement = await POST(
      sendRequest({
        groupId: GROUP_ID,
        kind: "settlement.requested",
        entityType: "settlement",
        entityId: SETTLEMENT_ID,
      }),
    );
    const missing = await POST(
      sendRequest({
        groupId: GROUP_ID,
        kind: "expense.created",
        entityType: "expense",
        entityId: MISSING_ID,
      }),
    );

    const bodies = await Promise.all([
      privateExpense.json(),
      privateSettlement.json(),
      missing.json(),
    ]);

    expect(privateExpense.status).toBe(404);
    expect(privateSettlement.status).toBe(404);
    expect(missing.status).toBe(404);
    expect(bodies[0]).toEqual(bodies[2]);
    expect(bodies[1]).toEqual(bodies[2]);
    expect(bodies[2]).toEqual({ error: "Record not found." });
    expect(mocks.sendNotification).not.toHaveBeenCalled();
  });
});
