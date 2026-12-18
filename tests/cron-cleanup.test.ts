import { describe, expect, it } from "vitest";
import {
  CLEANED_TABLES,
  NOTIFICATIONS_RETENTION_DAYS,
  PIN_ATTEMPTS_RETENTION_DAYS,
  PRESERVED_TABLES,
  cleanupCutoffs,
  cleanupOperationalLogs,
  type CleanupAdminClient,
} from "../lib/cron-cleanup";

interface RecordedCall {
  table: string;
  lt?: [string, string];
  not?: [string, string, unknown];
}

function makeAdmin(options: {
  rows?: Record<string, unknown[]>;
  failOn?: Record<string, "throw" | "error">;
  calls: RecordedCall[];
}): CleanupAdminClient {
  return {
    from(table: string) {
      const call: RecordedCall = { table };
      options.calls.push(call);
      const run = async () => {
        const mode = options.failOn?.[table];
        if (mode === "throw") throw new Error(`${table} exploded`);
        if (mode === "error") {
          return { data: null, error: { message: `${table} denied` } };
        }
        return { data: options.rows?.[table] ?? [], error: null };
      };
      return {
        delete() {
          return {
            lt(column: string, value: string) {
              call.lt = [column, value];
              return {
                not(columnName: string, operator: string, value: unknown) {
                  call.not = [columnName, operator, value];
                  return { select: () => run() };
                },
                select: () => run(),
              };
            },
          };
        },
      };
    },
  };
}

describe("cron operational log cleanup", () => {
  it("uses 7-day and 90-day retention cutoffs", () => {
    const now = new Date("2026-12-18T00:00:00.000Z");
    expect(PIN_ATTEMPTS_RETENTION_DAYS).toBe(7);
    expect(NOTIFICATIONS_RETENTION_DAYS).toBe(90);
    expect(cleanupCutoffs(now)).toEqual({
      pinAttemptsBefore: "2026-12-11T00:00:00.000Z",
      notificationsBefore: "2026-09-19T00:00:00.000Z",
    });
  });

  it("deletes only old pin attempts and old read notifications", async () => {
    const calls: RecordedCall[] = [];
    const now = new Date("2026-12-18T00:00:00.000Z");
    const admin = makeAdmin({
      calls,
      rows: {
        pin_attempts: [{ attempt_key: "a" }, { attempt_key: "b" }],
        notifications: [{ id: "n1" }],
      },
    });

    const result = await cleanupOperationalLogs(admin, now);

    expect(result.ok).toBe(true);
    expect(result.cleaned).toEqual({ pin_attempts: 2, notifications: 1 });
    expect(result.errors).toEqual([]);
    expect(result.cutoffs).toEqual(cleanupCutoffs(now));

    const pinCall = calls.find((call) => call.table === "pin_attempts");
    expect(pinCall?.lt).toEqual(["updated_at", "2026-12-11T00:00:00.000Z"]);
    expect(pinCall?.not).toBeUndefined();

    const notifCall = calls.find((call) => call.table === "notifications");
    expect(notifCall?.lt).toEqual(["created_at", "2026-09-19T00:00:00.000Z"]);
    expect(notifCall?.not).toEqual(["read_at", "is", null]);
  });

  it("never touches financial tables or immutable audit logs", async () => {
    const calls: RecordedCall[] = [];
    const admin = makeAdmin({ calls });
    await cleanupOperationalLogs(admin, new Date("2026-12-18T00:00:00.000Z"));

    expect(calls.map((call) => call.table)).toEqual(["pin_attempts", "notifications"]);
    expect(CLEANED_TABLES).toEqual(["pin_attempts", "notifications"]);
    for (const table of [
      "expenses",
      "expense_shares",
      "settlements",
      "group_alerts",
      "audit_logs",
    ]) {
      expect(PRESERVED_TABLES).toContain(table);
      expect(calls.some((call) => call.table === table)).toBe(false);
    }
  });

  it("isolates a thrown pin_attempts error so notifications still clean up", async () => {
    const calls: RecordedCall[] = [];
    const admin = makeAdmin({
      calls,
      rows: { notifications: [{ id: "n1" }, { id: "n2" }] },
      failOn: { pin_attempts: "throw" },
    });

    const result = await cleanupOperationalLogs(admin, new Date("2026-12-18T00:00:00.000Z"));

    expect(result.ok).toBe(false);
    expect(result.cleaned).toEqual({ pin_attempts: 0, notifications: 2 });
    expect(result.errors).toEqual([{ table: "pin_attempts", message: "pin_attempts exploded" }]);
    expect(calls.map((call) => call.table)).toEqual(["pin_attempts", "notifications"]);
  });

  it("isolates a returned notifications error so pin_attempts still clean up", async () => {
    const calls: RecordedCall[] = [];
    const admin = makeAdmin({
      calls,
      rows: { pin_attempts: [{ attempt_key: "a" }] },
      failOn: { notifications: "error" },
    });

    const result = await cleanupOperationalLogs(admin, new Date("2026-12-18T00:00:00.000Z"));

    expect(result.ok).toBe(false);
    expect(result.cleaned).toEqual({ pin_attempts: 1, notifications: 0 });
    expect(result.errors).toEqual([{ table: "notifications", message: "notifications denied" }]);
  });
});
