"use client";

/**
 * Device-local PIN helper. The PIN gates this browser only, so the stored
 * value never leaves local storage — but it must not be readable as four
 * digits either. We keep a salted SHA-256 digest instead of the plain PIN.
 */

const PREFIX = "sha256:";
const SALT_KEY = "mizan.pin.salt.v1";

const bytesToHex = (bytes: Uint8Array): string =>
  Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");

/** A stored PIN is either the legacy 4-digit plain value or a `sha256:` digest. */
export const isHashedPin = (value: string | null | undefined): value is string =>
  Boolean(value && value.startsWith(PREFIX));

/** One random salt per browser, created on first use. */
function deviceSalt(): string {
  try {
    const existing = window.localStorage.getItem(SALT_KEY);
    if (existing) return existing;
    const created = bytesToHex(globalThis.crypto.getRandomValues(new Uint8Array(16)));
    window.localStorage.setItem(SALT_KEY, created);
    return created;
  } catch {
    // Private mode without storage: the hash still hides the digits.
    return "mizan-device";
  }
}

export async function hashPin(pin: string): Promise<string> {
  if (!globalThis.crypto?.subtle) {
    throw new Error("This browser cannot hash the PIN securely.");
  }
  const input = new TextEncoder().encode(`${deviceSalt()}:${pin}`);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", input);
  return `${PREFIX}${bytesToHex(new Uint8Array(digest))}`;
}

export async function verifyPin(pin: string, stored: string | null | undefined): Promise<boolean> {
  if (!stored) return false;
  if (!isHashedPin(stored)) return stored === pin;
  return (await hashPin(pin)) === stored;
}
