"use client";

/**
 * Device-local biometrics (WebAuthn platform authenticator).
 *
 * MIZAN never sends credential material to the server: this is a convenience
 * lock for this browser only, with the 4-digit PIN kept as the fallback.
 */

const STORAGE_KEY = "mizan.biometric.v1";

export interface BiometricRecord {
  /** base64url encoded raw credential id */
  credentialId: string;
  createdAt: string;
  /** human readable device / browser hint */
  label: string;
}

type BiometricStore = Record<string, BiometricRecord>;

function readStore(): BiometricStore {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as BiometricStore;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function writeStore(store: BiometricStore): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
  } catch {
    /* private mode or quota — biometrics stay off */
  }
}

export function getBiometric(profileId: string): BiometricRecord | null {
  if (!profileId) return null;
  return readStore()[profileId] ?? null;
}

export function saveBiometric(profileId: string, record: BiometricRecord): void {
  const store = readStore();
  store[profileId] = record;
  writeStore(store);
}

export function clearBiometric(profileId: string): void {
  const store = readStore();
  if (!(profileId in store)) return;
  delete store[profileId];
  writeStore(store);
}

export function clearAllBiometrics(): void {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* ignore */
  }
}

/* --------------------------------- encoding -------------------------------- */

function toBase64url(value: ArrayBuffer): string {
  const bytes = new Uint8Array(value);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return window
    .btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function fromBase64url(value: string): Uint8Array<ArrayBuffer> {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized.padEnd(normalized.length + ((4 - (normalized.length % 4)) % 4), "=");
  const binary = window.atob(padded);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

/* --------------------------------- public API ------------------------------- */

export async function isBiometricSupported(): Promise<boolean> {
  if (typeof window === "undefined") return false;
  if (!window.PublicKeyCredential || !navigator.credentials) return false;
  try {
    return await window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
  } catch {
    return false;
  }
}

function deviceLabel(): string {
  if (typeof navigator === "undefined") return "This device";
  const ua = navigator.userAgent;
  if (/iPhone|iPad|iPod/i.test(ua)) return "Face ID / Touch ID";
  if (/Android/i.test(ua)) return "Fingerprint / Face unlock";
  if (/Win/i.test(ua)) return "Windows Hello";
  if (/Mac/i.test(ua)) return "Touch ID";
  return "Device biometrics";
}

/** Registers this device. Throws with a readable message when the user cancels. */
export async function registerBiometric(
  profileId: string,
  accountName: string,
): Promise<BiometricRecord> {
  if (!(await isBiometricSupported())) {
    throw new Error("No biometric authenticator is available on this device.");
  }

  const challenge = window.crypto.getRandomValues(new Uint8Array(32));
  const credential = (await navigator.credentials.create({
    publicKey: {
      challenge,
      rp: { name: "MIZAN" },
      user: {
        id: new TextEncoder().encode(profileId),
        name: accountName || "mizan",
        displayName: accountName || "MIZAN",
      },
      pubKeyCredParams: [
        { type: "public-key", alg: -7 },
        { type: "public-key", alg: -257 },
      ],
      authenticatorSelection: {
        authenticatorAttachment: "platform",
        userVerification: "required",
        residentKey: "preferred",
      },
      timeout: 60_000,
      attestation: "none",
    },
  })) as PublicKeyCredential | null;

  if (!credential) throw new Error("Biometric registration was cancelled.");

  const record: BiometricRecord = {
    credentialId: toBase64url(credential.rawId),
    createdAt: new Date().toISOString(),
    label: deviceLabel(),
  };
  saveBiometric(profileId, record);
  return record;
}

/** One-tap unlock. Returns false when the user cancels or verification fails. */
export async function verifyBiometric(record: BiometricRecord): Promise<boolean> {
  if (!window.PublicKeyCredential || !navigator.credentials) return false;
  try {
    const challenge = window.crypto.getRandomValues(new Uint8Array(32));
    const assertion = await navigator.credentials.get({
      publicKey: {
        challenge,
        allowCredentials: [{ type: "public-key", id: fromBase64url(record.credentialId) }],
        userVerification: "required",
        timeout: 60_000,
      },
    });
    return Boolean(assertion);
  } catch {
    return false;
  }
}
