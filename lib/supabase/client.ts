"use client";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { isCloudConfigured, supabaseAnonKey, supabaseUrl } from "./config";

/**
 * Demo mode is the default. Filling NEXT_PUBLIC_SUPABASE_URL and
 * NEXT_PUBLIC_SUPABASE_ANON_KEY in `.env.local` switches the provider from the
 * seeded workspace to real auth, Postgres and private receipt storage.
 *
 * This module is imported lazily (see `lib/store.tsx`), so the SDK only ships
 * in the chunk that cloud sessions actually load.
 */
let browserClient: SupabaseClient | null = null;

export function supabase(): SupabaseClient {
  if (!isCloudConfigured) {
    throw new Error("Supabase is not configured — add the project URL and anon key to .env.local.");
  }
  if (!browserClient) {
    browserClient = createClient(supabaseUrl as string, supabaseAnonKey as string, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        flowType: "pkce",
      },
      realtime: { params: { eventsPerSecond: 4 } },
    });
  }
  return browserClient;
}
