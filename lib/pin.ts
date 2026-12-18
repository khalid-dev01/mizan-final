"use client";

/**
 * Client PIN helpers.
 *
 * Cloud sessions delegate hashing and verification to the server routes
 * (/api/pin/setup and /api/pin/verify), which use scrypt and keep the hash in
 * Supabase. The demo workspace has no server account, so it keeps a salted
 * PBKDF2 digest in local storage while preserving the old device-hash format
 * for existing demo users.
 */

import { isCloudConfigured } from "./supabase/config";

const SCRYPT_PREFIX = "scrypt:";
const PBKDF2_PREFIX = "pbkdf2:";
const LEGACY_PREFIX = "sha256:";
const SALT_KEY = "mizan.pin.salt.v1";
const PBKDF2_ITERATIONS = 120_000;
const SERVER_PIN_MARKER = "scrypt:server";

const bytesToHex = (bytes: Uint8Array): string =>
  Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");

function hexToBytes(hex: string): Uint8Array<ArrayBuffer> | null {
  if (hex.length % 2 !== 0 || !/^[0-9a-f]*$/i.test(hex)) return null;
  const out = new Uint8Array(new ArrayBuffer(hex.length / 2));
  for (let index = 0; index < out.length; index += 1) {
    out[index] = Number.parseInt(hex.slice(index * 2, index * 2 + 2), 16);
  }
  return out;
}

function constantTimeEqual(a: string, b: string): boolean {
  const left = a.toLowerCase();
  const right = b.toLowerCase();
  if (left.length !== right.length) return false;
  let diff = 0;
  for (let index = 0; index < left.length; index += 1) {
    diff |= left.charCodeAt(index) ^ right.charCodeAt(index);
  }
  return diff === 0;
}

/** A stored PIN is a server marker or a local digest. */
export const isHashedPin = (value: string | null | undefined): value is string =>
  Boolean(
    value &&
      (value.startsWith(SCRYPT_PREFIX) ||
        value.startsWith(PBKDF2_PREFIX) ||
        value.startsWith(LEGACY_PREFIX)),
  );

/** Legacy demo hashes used one random salt per browser. */
function deviceSalt(): string {
  try {
    const existing = window.localStorage.getItem(SALT_KEY);
    if (existing) return existing;
    const created = bytesToHex(globalThis.crypto.getRandomValues(new Uint8Array(16)));
    window.localStorage.setItem(SALT_KEY, created);
    return created;
  } catch {
    return "mizan-device";
  }
}

function requireSubtle(): SubtleCrypto {
  if (!globalThis.crypto?.subtle) {
    throw new Error("This browser cannot hash the PIN securely.");
  }
  return globalThis.crypto.subtle;
}

async function derivePbkdf2(
  pin: string,
  salt: Uint8Array<ArrayBuffer>,
  iterations: number,
): Promise<string> {
  const subtle = requireSubtle();
  const key = await subtle.importKey(
    "raw",
    new TextEncoder().encode(pin),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations },
    key,
    256,
  );
  return bytesToHex(new Uint8Array(bits));
}

async function hashLocalPin(pin: string): Promise<string> {
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const derived = await derivePbkdf2(pin, salt, PBKDF2_ITERATIONS);
  return `${PBKDF2_PREFIX}${bytesToHex(salt)}:${derived}`;
}

async function verifyLocalPin(pin: string, stored: string): Promise<boolean> {
  if (stored.startsWith(PBKDF2_PREFIX)) {
    const parts = stored.split(":");
    if (parts.length !== 3) return false;
    const salt = hexToBytes(parts[1]);
    if (!salt) return false;
    const derived = await derivePbkdf2(pin, salt, PBKDF2_ITERATIONS);
    return constantTimeEqual(derived, parts[2]);
  }

  // Legacy demo hash: SHA-256(`${deviceSalt}:${pin}`), stored as sha256:<hex>.
  if (stored.startsWith(LEGACY_PREFIX) || /^[0-9a-f]{64}$/i.test(stored)) {
    const digest = stored.startsWith(LEGACY_PREFIX) ? stored.slice(LEGACY_PREFIX.length) : stored;
    if (digest.length !== 64) return false;
    const subtle = requireSubtle();
    const salted = await subtle.digest(
      "SHA-256",
      new TextEncoder().encode(`${deviceSalt()}:${pin}`),
    );
    if (constantTimeEqual(bytesToHex(new Uint8Array(salted)), digest)) return true;
    // Also accept the schema-documented unsalted legacy digest.
    const plain = await subtle.digest("SHA-256", new TextEncoder().encode(pin));
    return constantTimeEqual(bytesToHex(new Uint8Array(plain)), digest);
  }

  // Very old demo state stored four plain digits.
  return stored === pin;
}

async function authHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = { "content-type": "application/json" };
  try {
    const { supabase } = await import("./supabase/client");
    const { data } = await supabase().auth.getSession();
    const token = data.session?.access_token;
    if (token) headers.authorization = `Bearer ${token}`;
  } catch {
    /* fall through: the API returns 401 */
  }
  return headers;
}

async function postPin(
  path: string,
  payload: Record<string, unknown>,
): Promise<{ status: number; body: Record<string, unknown> }> {
  const response = await fetch(path, {
    method: "POST",
    headers: await authHeaders(),
    body: JSON.stringify(payload),
  });
  const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  return { status: response.status, body };
}

function apiError(body: Record<string, unknown>, fallback: string): Error {
  const message = typeof body.error === "string" && body.error ? body.error : fallback;
  return new Error(message);
}

export async function hashPin(pin: string): Promise<string> {
  if (!isCloudConfigured) return hashLocalPin(pin);
  const { status, body } = await postPin("/api/pin/setup", { pin });
  if (status < 200 || status >= 300) throw apiError(body, "Could not save the PIN.");
  return SERVER_PIN_MARKER;
}

/** Removes the cloud PIN and its device-local lock state. */
export async function clearPin(): Promise<void> {
  if (!isCloudConfigured) return;
  const { status, body } = await postPin("/api/pin/setup", { pin: null });
  if (status < 200 || status >= 300) throw apiError(body, "Could not remove the PIN.");
}

export async function verifyPin(
  pin: string,
  stored: string | null | undefined,
): Promise<boolean> {
  if (isCloudConfigured) {
    try {
      const { status, body } = await postPin("/api/pin/verify", { pin });
      return status >= 200 && status < 300 && body.ok === true;
    } catch {
      return false;
    }
  }
  if (!stored) return false;
  return verifyLocalPin(pin, stored);
}
