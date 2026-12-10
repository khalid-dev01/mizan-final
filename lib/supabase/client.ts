"use client";

import { createBrowserClient } from "@supabase/ssr";
import { isCloudConfigured, supabaseAnonKey, supabaseUrl } from "./config";

/**
 * Demo mode is the default. Filling NEXT_PUBLIC_SUPABASE_URL and
 * NEXT_PUBLIC_SUPABASE_ANON_KEY in `.env.local` switches the provider from the
 * seeded workspace to real auth, Postgres and private receipt storage.
 *
 * This module is imported lazily (see `lib/store.tsx`), so the SDK only ships
 * in the chunk that cloud sessions actually load.
 *
 * We use @supabase/ssr's browser client so the session lives in cookies that
 * the Next.js middleware can read for server-side auth redirects.
 */
let browserClient: ReturnType<typeof createBrowserClient> | null = null;

export function supabase(): ReturnType<typeof createBrowserClient> {
  if (!isCloudConfigured) {
    throw new Error("Supabase is not configured — add the project URL and anon key to .env.local.");
  }
  if (!browserClient) {
    browserClient = createBrowserClient(supabaseUrl as string, supabaseAnonKey as string);
  }
  return browserClient;
}
