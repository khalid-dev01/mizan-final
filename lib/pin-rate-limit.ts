/**
 * PIN verification rate-limit rules.
 *
 * The API route persists these counters in Supabase (`pin_attempts` +
 * `pin_rate_limit_status` / `register_pin_failure` / `reset_pin_failures`).
 * These pure helpers keep the same window rules testable and act as a
 * best-effort fallback if the SQL migration is not applied yet.
 */

export const PIN_MAX_FAILURES = 5;
export const PIN_WINDOW_MS = 15 * 60 * 1000;

export interface PinAttemptState {
  failedCount: number;
  /** Epoch milliseconds when the current 15-minute window started. */
  windowStartedAt: number;
}

export interface PinRateDecision {
  allowed: boolean;
  retryAfterSeconds: number;
}

export function evaluatePinRateLimit(
  state: PinAttemptState | null | undefined,
  now: number = Date.now(),
): PinRateDecision {
  if (!state) return { allowed: true, retryAfterSeconds: 0 };
  const windowEnd = state.windowStartedAt + PIN_WINDOW_MS;
  if (now >= windowEnd) return { allowed: true, retryAfterSeconds: 0 };
  if (state.failedCount < PIN_MAX_FAILURES) return { allowed: true, retryAfterSeconds: 0 };
  return {
    allowed: false,
    retryAfterSeconds: Math.max(1, Math.ceil((windowEnd - now) / 1000)),
  };
}

export function recordPinFailure(
  state: PinAttemptState | null | undefined,
  now: number = Date.now(),
): PinAttemptState {
  if (!state || now >= state.windowStartedAt + PIN_WINDOW_MS) {
    return { failedCount: 1, windowStartedAt: now };
  }
  return { failedCount: state.failedCount + 1, windowStartedAt: state.windowStartedAt };
}

export function resetPinFailures(): null {
  return null;
}
