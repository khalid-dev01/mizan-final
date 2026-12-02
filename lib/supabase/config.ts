/**
 * Synchronous, SDK-free configuration checks. Keeping these free of any
 * Supabase import lets the store decide between demo and cloud mode without
 * pulling the client bundle into demo builds.
 */
const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();

export const isCloudConfigured = Boolean(url && anonKey);

export const RECEIPTS_BUCKET =
  process.env.NEXT_PUBLIC_SUPABASE_RECEIPTS_BUCKET?.trim() || "receipts";

export const supabaseUrl = url;
export const supabaseAnonKey = anonKey;
