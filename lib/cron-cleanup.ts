/**
 * Safe, non-blocking cleanup of ephemeral operational bloat.
 *
 * NEVER touches financial or audit data:
 *   preserved: expenses, expense_shares, settlements, group_alerts,
 *              audit_logs, groups, group_members, push_subscriptions
 *   cleaned:   expired pin_attempts (> 7 days), already-read notifications
 *              (> 90 days)
 */

export const PIN_ATTEMPTS_RETENTION_DAYS = 7;
export const NOTIFICATIONS_RETENTION_DAYS = 90;

export const PRESERVED_TABLES = [
  "expenses",
  "expense_shares",
  "settlements",
  "group_alerts",
  "audit_logs",
  "groups",
  "group_members",
  "push_subscriptions",
] as const;

export const CLEANED_TABLES = ["pin_attempts", "notifications"] as const;

export interface CleanupCutoffs {
  pinAttemptsBefore: string;
  notificationsBefore: string;
}

export interface CleanupResult {
  ok: boolean;
  cleaned: {
    pin_attempts: number;
    notifications: number;
  };
  cutoffs: CleanupCutoffs;
  errors: Array<{ table: string; message: string }>;
  preserved: readonly string[];
}

/** Minimal Supabase-like client surface so the helper is easy to test. */
export interface CleanupAdminClient {
  from(table: string): {
    delete(): {
      lt(column: string, value: string): {
        not(column: string, operator: string, value: unknown): { select(columns: string): PromiseLike<{ data: unknown[] | null; error: { message: string } | null }> };
        select(columns: string): PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>;
      };
    };
  };
}

export function cleanupCutoffs(now: Date = new Date()): CleanupCutoffs {
  const pinMs = PIN_ATTEMPTS_RETENTION_DAYS * 24 * 60 * 60 * 1000;
  const notifMs = NOTIFICATIONS_RETENTION_DAYS * 24 * 60 * 60 * 1000;
  return {
    pinAttemptsBefore: new Date(now.getTime() - pinMs).toISOString(),
    notificationsBefore: new Date(now.getTime() - notifMs).toISOString(),
  };
}

function errorMessage(error: unknown): string {
  if (error && typeof error === "object" && "message" in error) {
    return String((error as { message: unknown }).message);
  }
  return error instanceof Error ? error.message : String(error);
}

/**
 * Deletes only ephemeral rows older than the retention cutoffs. Each table is
 * isolated so one failure never stops the other table or fails the cron job.
 */
export async function cleanupOperationalLogs(
  admin: CleanupAdminClient,
  now: Date = new Date(),
): Promise<CleanupResult> {
  const cutoffs = cleanupCutoffs(now);
  const cleaned = { pin_attempts: 0, notifications: 0 };
  const errors: Array<{ table: string; message: string }> = [];

  try {
    const { data, error } = await admin
      .from("pin_attempts")
      .delete()
      .lt("updated_at", cutoffs.pinAttemptsBefore)
      .select("attempt_key");
    if (error) throw error;
    cleaned.pin_attempts = data?.length ?? 0;
  } catch (error) {
    errors.push({ table: "pin_attempts", message: errorMessage(error) });
  }

  try {
    const { data, error } = await admin
      .from("notifications")
      .delete()
      .lt("created_at", cutoffs.notificationsBefore)
      .not("read_at", "is", null)
      .select("id");
    if (error) throw error;
    cleaned.notifications = data?.length ?? 0;
  } catch (error) {
    errors.push({ table: "notifications", message: errorMessage(error) });
  }

  return {
    ok: errors.length === 0,
    cleaned,
    cutoffs,
    errors,
    preserved: PRESERVED_TABLES,
  };
}
