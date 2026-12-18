import crypto from "node:crypto";

/**
 * Server-side PIN hashing.
 *
 * New hashes use scrypt with a per-PIN random salt and this stored format:
 *   scrypt:<salt_hex>:<derived_key_hex>
 *
 * Legacy records are 64-char SHA-256 hex digests. Verification of a legacy
 * hash returns a fresh scrypt hash through the optional migration callback so
 * the caller can replace the stored row in Supabase without changing the PIN.
 */

export const SCRYPT_PREFIX = "scrypt:";
export const LEGACY_SHA256_PREFIX = "sha256:";

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SALT_BYTES = 16;
const KEY_BYTES = 64;
const SCRYPT_MAXMEM = 64 * 1024 * 1024;

const SCRYPT_OPTIONS: crypto.ScryptOptions = {
  N: SCRYPT_N,
  r: SCRYPT_R,
  p: SCRYPT_P,
  maxmem: SCRYPT_MAXMEM,
};

/** Async wrapper so scrypt never blocks the Node event loop. */
function deriveScryptKey(
  pin: string,
  salt: Buffer,
  keyLength: number,
  options: crypto.ScryptOptions,
): Promise<Buffer> {
  return new Promise<Buffer>((resolve, reject) => {
    crypto.scrypt(pin, salt, keyLength, options, (error, derivedKey) => {
      if (error) reject(error);
      else resolve(derivedKey);
    });
  });
}

export function isScryptHash(value: string | null | undefined): value is string {
  return typeof value === "string" && value.startsWith(SCRYPT_PREFIX);
}

export function isLegacySha256Hash(value: string | null | undefined): boolean {
  if (typeof value !== "string") return false;
  const digest = value.startsWith(LEGACY_SHA256_PREFIX)
    ? value.slice(LEGACY_SHA256_PREFIX.length)
    : value;
  return /^[0-9a-f]{64}$/i.test(digest);
}

function parseScryptHash(stored: string): { salt: Buffer; key: Buffer } | null {
  const parts = stored.split(":");
  if (parts.length !== 3 || parts[0] !== "scrypt") return null;
  const [, saltHex, keyHex] = parts;
  if (!/^[0-9a-f]{32}$/i.test(saltHex)) return null;
  if (!/^[0-9a-f]{128}$/i.test(keyHex)) return null;
  return { salt: Buffer.from(saltHex, "hex"), key: Buffer.from(keyHex, "hex") };
}

export async function hashPin(pin: string): Promise<string> {
  const salt = crypto.randomBytes(SALT_BYTES);
  const key = await deriveScryptKey(pin, salt, KEY_BYTES, SCRYPT_OPTIONS);
  return `${SCRYPT_PREFIX}${salt.toString("hex")}:${key.toString("hex")}`;
}

export async function verifyScryptPin(
  pin: string,
  stored: string | null | undefined,
): Promise<boolean> {
  if (!isScryptHash(stored)) return false;
  const parsed = parseScryptHash(stored);
  if (!parsed) return false;
  try {
    const derived = await deriveScryptKey(pin, parsed.salt, parsed.key.length, SCRYPT_OPTIONS);
    if (derived.length !== parsed.key.length) return false;
    return crypto.timingSafeEqual(derived, parsed.key);
  } catch {
    return false;
  }
}

function legacySha256Hex(pin: string): string {
  return crypto.createHash("sha256").update(pin, "utf8").digest("hex");
}

export function verifyLegacySha256Pin(
  pin: string,
  stored: string | null | undefined,
): boolean {
  if (!isLegacySha256Hash(stored)) return false;
  const digest = (stored as string).startsWith(LEGACY_SHA256_PREFIX)
    ? (stored as string).slice(LEGACY_SHA256_PREFIX.length)
    : (stored as string);
  const a = Buffer.from(legacySha256Hex(pin), "utf8");
  const b = Buffer.from(digest.toLowerCase(), "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export interface PinVerificationResult {
  ok: boolean;
  migrated: boolean;
}

/**
 * Verify a PIN against the stored hash. A valid legacy SHA-256 hash is
 * re-hashed with scrypt and handed to `onMigrate` before returning success.
 */
export async function verifyPinWithSilentMigration(
  pin: string,
  stored: string | null | undefined,
  onMigrate?: (newHash: string) => Promise<void> | void,
): Promise<PinVerificationResult> {
  if (!stored) return { ok: false, migrated: false };

  if (isScryptHash(stored)) {
    return { ok: await verifyScryptPin(pin, stored), migrated: false };
  }

  if (!isLegacySha256Hash(stored)) return { ok: false, migrated: false };
  if (!verifyLegacySha256Pin(pin, stored)) return { ok: false, migrated: false };

  const nextHash = await hashPin(pin);
  if (onMigrate) await onMigrate(nextHash);
  return { ok: true, migrated: true };
}
