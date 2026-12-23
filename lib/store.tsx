"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { BiometricRecord } from "./biometrics";
import { fetchLiveRates, convert, SEED_RATES } from "./currency";
import { computeBalances, computeSplit, openBalanceFor, round2, splitEqually } from "./finance";
import { payableForPair, validateSettlementAmount } from "./settlement";
import { visibleRecordsForGroup } from "./privacy";
import { detachPushDevice, sendGroupPush } from "./push";
import { translate, type TKey } from "./i18n";
import { countOwnedSpaces, resolvePlanStatus } from "./plans";
import { createDemoData, createSeedData, DIRECTORY, ME, type MizanData } from "./seed";
import {
  DEMO_COOKIE,
  DEMO_COOKIE_VALUE,
  DEMO_STORAGE_KEY,
  LEGACY_DEMO_STORAGE_KEY,
  isCloudSessionAllowed,
} from "./demo";
import { isCloudConfigured } from "./supabase/config";
import { supabase } from "./supabase/client";
import { clearPin, hashPin, verifyPin } from "./pin";

type CloudApi = typeof import("./supabase/api");
let apiPromise: Promise<CloudApi> | null = null;
/** The Supabase SDK only loads when cloud mode actually needs it. */
const cloudApi = (): Promise<CloudApi> => (apiPromise ??= import("./supabase/api"));
import type {
  AppNotification,
  AuditAction,
  AuditEntity,
  AuditEntry,
  Budget,
  CategoryId,
  CurrencyCode,
  DirectoryUser,
  Expense,
  FxState,
  Group,
  GroupMember,
  Locale,
  MemberRole,
  PersonalTxn,
  Preferences,
  Profile,
  ReceiptPolicy,
  Settlement,
  SplitMode,
  ThemeMode,
} from "./types";
import { uid } from "./utils";

const STORAGE_KEY = "mizan.state.v2";
const PREFS_KEY = "mizan.prefs.v1";

const describeError = (error: unknown): string =>
  error instanceof Error ? error.message : typeof error === "string" ? error : "Unexpected error";

export interface Toast {
  id: string;
  message: string;
  tone: "success" | "info" | "warn";
}

export interface Session {
  signedIn: boolean;
  email: string | null;
  mode: "demo" | "cloud";
}

export interface AuthResult {
  ok: boolean;
  /** Supabase sent a confirmation email, so no session exists yet. */
  needsConfirmation?: boolean;
  /** Profile state straight from the database after sign-in. */
  onboarded?: boolean;
  error?: string;
}

export interface MizanState extends MizanData {
  session: Session;
  preferences: Preferences;
  fx: FxState;
}

export interface NewExpenseInput {
  groupId: string;
  title: string;
  description: string;
  category: CategoryId;
  amount: number;
  paidBy: string;
  participants: string[];
  date: string;
  receiptName: string | null;
  deductPersonal: boolean;
  /** Visible only to the creator, payer, split participants and space admins. */
  isPrivate?: boolean;
  /** Only uploaded in cloud mode; demo keeps the filename locally. */
  receiptFile?: File | null;
  /** Split mode: equal (default), shares or exact amounts. */
  shareMode?: SplitMode;
  /** Optional guest / share label, stored on the protected expense row. */
  shareNote?: string | null;
  /** Weights (shares) or exact amounts (exact) keyed by user id. */
  shareInput?: Record<string, number> | null;
}

export interface NewPersonalInput {
  type: "income" | "expense";
  amount: number;
  currency: CurrencyCode;
  category: CategoryId;
  note: string;
  date: string;
}

export interface NewGroupInput {
  name: string;
  emoji: string;
  currency: CurrencyCode;
  receiptPolicy: ReceiptPolicy;
  description?: string;
}

export interface QuickAddPreset {
  tab: "expense" | "income" | "group";
  groupId?: string;
  editExpenseId?: string;
}

interface ActionResult {
  ok: boolean;
  reason?:
    | "admin"
    | "blocked"
    | "invalid-code"
    | "already-member"
    | "amount"
    | "overpay"
    | "not-found"
    | "last-admin"
    | "balances"
    | "plan"
    | "shares"
    | "pending";
  id?: string;
}

export interface MizanContextValue {
  state: MizanState;
  hydrated: boolean;
  locale: Locale;
  dir: "rtl" | "ltr";
  t: (key: TKey, vars?: Record<string, string | number>) => string;
  toasts: Toast[];
  quickAdd: QuickAddPreset | null;
  notificationsOpen: boolean;
  pinUnlocked: boolean;
  unreadCount: number;
  /** Older bills or audit rows exist beyond the loaded page. */
  hasMore: { expenses: boolean; audit: boolean };
  /** The last cloud write failed; the banner offers a retry. */
  syncIssue: { message: string; at: number } | null;
  retrySync: () => void;
  dismissSyncIssue: () => void;
  signIn: (email: string, password?: string) => Promise<AuthResult>;
  signUp: (input: { email: string; password: string; name: string; username: string }) => Promise<AuthResult>;
  signOut: () => Promise<void>;
  /** Enters the local, zero-network demo workspace (works with or without Supabase). */
  enterDemo: () => void;
  /** Leaves the demo workspace, clears its local data and returns signed out. */
  exitDemo: () => Promise<void>;
  /** Forgot PIN: clear the device PIN digest, then sign out cleanly. */
  forgotPin: () => Promise<void>;
  authBusy: boolean;
  /** Real Supabase project configured in .env.local. */
  cloudMode: boolean;
  completeOnboarding: (input: {
    name: string;
    username: string;
    baseCurrency: CurrencyCode;
    avatarTone: string;
  }) => void;
  updateProfile: (patch: Partial<Pick<Profile, "name" | "username" | "avatarTone" | "avatarUrl" | "email">>) => void;
  setLocale: (locale: Locale) => void;
  setTheme: (theme: ThemeMode) => void;
  setNotificationsEnabled: (enabled: boolean) => void;
  setBaseCurrency: (code: CurrencyCode) => void;
  setPin: (pin: string | null) => Promise<void>;
  unlockPin: (pin: string) => Promise<boolean>;
  lockWallet: () => void;
  /** WebAuthn biometric unlock for this browser (PIN stays the fallback). */
  biometric: { supported: boolean; enabled: boolean; label: string | null; busy: boolean };
  registerBiometric: () => Promise<{ ok: boolean; error?: string }>;
  removeBiometric: () => void;
  unlockWithBiometric: () => Promise<boolean>;
  /**
   * Permanently deletes the account. Blocked while any shared balance is not
   * zero, as a debtor or a creditor, or while a settlement is still pending.
   */
  deleteAccount: () => Promise<{
    ok: boolean;
    reason?: "balance" | "pending" | "debts" | "unauthorized" | "config" | "error";
    message?: string;
  }>;
  addPersonalTxn: (input: NewPersonalInput) => void;
  addExpense: (input: NewExpenseInput) => ActionResult;
  updateExpense: (id: string, input: NewExpenseInput) => ActionResult;
  createGroup: (input: NewGroupInput) => Promise<ActionResult>;
  joinGroup: (code: string) => Promise<ActionResult>;
  inviteMember: (groupId: string, user: DirectoryUser) => ActionResult;
  setMemberStatus: (groupId: string, userId: string, status: "active" | "paused") => ActionResult;
  removeMember: (groupId: string, userId: string) => ActionResult;
  setReceiptPolicy: (groupId: string, policy: ReceiptPolicy) => ActionResult;
  setPublicBalances: (groupId: string, enabled: boolean) => ActionResult;
  /** Admins only: edit the space name and icon. */
  updateGroupDetails: (groupId: string, patch: { name: string; emoji: string }) => Promise<ActionResult>;
  /** Admins only: promote a member, or demote an admin (never the last one). */
  setMemberRole: (groupId: string, userId: string, role: MemberRole) => Promise<ActionResult>;
  /** Admins only: delete the space when every net balance is zero. */
  deleteGroup: (groupId: string) => Promise<ActionResult>;
  requestSettlement: (input: { groupId: string; from: string; to: string; amount: number; note: string; isPrivate?: boolean }) => ActionResult;
  confirmSettlement: (id: string) => void;
  declineSettlement: (id: string) => void;
  /** The sender withdraws their own pending request. */
  cancelSettlement: (id: string) => void;
  markNotificationsRead: () => void;
  markNotificationRead: (id: string) => void;
  toast: (message: string, tone?: Toast["tone"]) => void;
  openQuickAdd: (preset?: QuickAddPreset) => void;
  closeQuickAdd: () => void;
  setNotificationsOpen: (open: boolean) => void;
  resetDemo: () => void;
  /** Fetches the next page of bills and audit rows. */
  loadMore: () => Promise<void>;
  directory: DirectoryUser[];
  convert: (amount: number, from: CurrencyCode, to: CurrencyCode) => number;
  groupBalances: (groupId: string) => Record<string, number>;
  personalBalance: () => Record<string, number>;
}

const defaultFx: FxState = {
  rates: { ...SEED_RATES },
  updatedAt: new Date().toISOString(),
  source: "seeded",
  loading: true,
};

function initState(): MizanState {
  const seed = createSeedData();
  return {
    ...seed,
    session: { signedIn: false, email: null, mode: "demo" },
    preferences: { locale: "en", theme: "dark", notifications: true },
    fx: defaultFx,
  };
}

/**
 * One value, three contexts. A component that only shows a toast or a modal
 * subscribes to the UI slice, so a workspace refresh no longer re-renders it.
 */
type DataKeys =
  | "state"
  | "hydrated"
  | "locale"
  | "dir"
  | "cloudMode"
  | "directory"
  | "unreadCount"
  | "hasMore"
  | "groupBalances"
  | "personalBalance"
  | "convert";

type UiKeys =
  | "t"
  | "toasts"
  | "quickAdd"
  | "notificationsOpen"
  | "pinUnlocked"
  | "toast"
  | "openQuickAdd"
  | "closeQuickAdd"
  | "setNotificationsOpen"
  | "authBusy"
  | "biometric"
  | "registerBiometric"
  | "removeBiometric"
  | "unlockWithBiometric"
  | "lockWallet"
  | "unlockPin"
  | "setPin"
  | "syncIssue"
  | "retrySync"
  | "dismissSyncIssue";

export type MizanDataValue = Pick<MizanContextValue, DataKeys>;
export type MizanUiValue = Pick<MizanContextValue, UiKeys>;
export type MizanActionsValue = Omit<MizanContextValue, DataKeys | UiKeys>;

const DataContext = createContext<MizanDataValue | null>(null);
const UiContext = createContext<MizanUiValue | null>(null);
const ActionsContext = createContext<MizanActionsValue | null>(null);

async function checkCloudSession(): Promise<{
  user: { id: string; email: string | null } | null;
  dead: boolean;
}> {
  const DEAD_CODES = [
    "user_not_found",
    "session_not_found",
    "refresh_token_not_found",
    "bad_jwt",
  ];
  try {
    const { data, error } = await supabase().auth.getUser();
    if (error) {
      const status = (error as { status?: unknown }).status;
      const code = (error as { code?: unknown }).code;
      const name = (error as { name?: unknown }).name;
      const hasStatus = typeof status === "number" && status !== 0;
      const statusDead =
        hasStatus && (status === 401 || status === 403 || status === 404);
      const codeDead = typeof code === "string" && DEAD_CODES.includes(code);
      const dead =
        name !== "AuthRetryableFetchError" &&
        hasStatus &&
        (status as number) < 500 &&
        (statusDead || codeDead);
      return { user: null, dead };
    }
    const u = data?.user ?? null;
    return { user: u ? { id: u.id, email: u.email ?? null } : null, dead: false };
  } catch {
    // Network/fetch exceptions are never treated as a dead session.
    return { user: null, dead: false };
  }
}

export function MizanProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<MizanState>(initState);
  const [hydrated, setHydrated] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [quickAdd, setQuickAdd] = useState<QuickAddPreset | null>(null);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [pinUnlocked, setPinUnlocked] = useState(false);
  const [biometricRecord, setBiometricRecord] = useState<BiometricRecord | null>(null);
  const [biometricSupported, setBiometricSupported] = useState(false);
  const [biometricBusy, setBiometricBusy] = useState(false);
  const [directory, setDirectory] = useState<DirectoryUser[]>(DIRECTORY);
  const [authBusy, setAuthBusy] = useState(false);
  const [hasMore, setHasMore] = useState({ expenses: false, audit: false });
  const [syncIssue, setSyncIssue] = useState<{ message: string; at: number } | null>(null);
  const limitsRef = useRef({ expenses: 60, audit: 60 });
  const stateRef = useRef(state);
  stateRef.current = state;
  const fxAttempted = useRef(false);
  const refreshTimer = useRef<number | null>(null);
  const pendingSyncRef = useRef<null | (() => Promise<void>)>(null);
  const ratesRef = useRef(state.fx.rates);
  ratesRef.current = state.fx.rates;
  const cloudMode = isCloudConfigured;
  const refreshFromCloudRef = useRef<(silent?: boolean) => Promise<boolean | undefined>>(
    async () => undefined,
  );

  /* ---------------------------------- hydrate --------------------------------- */
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      let restoredDemo = false;
      try {
        const restore = (raw: string | null) => {
          if (!raw) return;
          const parsed = JSON.parse(raw) as Partial<MizanState>;
          if (!parsed.profile || !parsed.groups || !parsed.expenses) return;
          setState((prev) => ({
            ...prev,
            ...parsed,
            fx: { ...(parsed.fx ?? defaultFx), loading: false },
            profile: {
              ...prev.profile,
              ...parsed.profile,
              pin: cloudMode ? null : (parsed.profile?.pin ?? null),
              pinEnabled: cloudMode ? false : Boolean(parsed.profile?.pinEnabled),
            },
            session: { ...prev.session, ...(parsed.session ?? {}) },
            preferences: { ...prev.preferences, ...(parsed.preferences ?? {}) },
            // States saved before Stage 2 have no visibility flag: default OFF.
            groups: (parsed.groups ?? prev.groups).map((group) => ({
              ...group,
              publicBalances: Boolean(group.publicBalances),
            })),
          }));
        };

        if (cloudMode) {
          // An active live-demo session is restored from its own local key and
          // never calls Supabase.
          const demoRaw = window.localStorage.getItem(DEMO_STORAGE_KEY);
          const parsedDemo = demoRaw ? (JSON.parse(demoRaw) as Partial<MizanState>) : null;
          if (parsedDemo?.session?.signedIn && parsedDemo.session.mode === "demo") {
            document.cookie = `${DEMO_COOKIE}=${DEMO_COOKIE_VALUE}; path=/; max-age=604800; samesite=lax`;
            restore(demoRaw);
            restoredDemo = true;
          } else {
            // In cloud mode only device preferences live locally; the PIN hash
            // lives in Supabase and is verified by the server routes.
            const raw = window.localStorage.getItem(PREFS_KEY);
            const parsed = raw ? (JSON.parse(raw) as { preferences?: Preferences }) : null;
            setState((prev) => ({
              ...prev,
              preferences: { ...prev.preferences, ...(parsed?.preferences ?? {}) },
              profile: { ...prev.profile, pin: null, pinEnabled: false },
              session: { signedIn: false, email: null, mode: "cloud" },
            }));
          }
        } else {
          restore(window.localStorage.getItem(STORAGE_KEY));
        }
      } catch {
        /* corrupt or unavailable storage — seeded state is the fallback */
      }
      if (cancelled) return;
      // Resolve the active Supabase session before the UI is allowed to treat
      // the workspace as hydrated, so guards never fire on a half-loaded state.
      if (cloudMode && !restoredDemo) {
        // Never let a hung/unreachable Supabase call keep the UI on the splash.
        let timeoutId: number | null = null;
        const timeoutPromise = new Promise<void>((resolve) => {
          timeoutId = window.setTimeout(resolve, 9000);
        });
        try {
          await Promise.race([
            (async () => {
              const sessionCheck = await checkCloudSession();
              if (cancelled) return;
              if (sessionCheck.dead) {
                try {
                  await supabase().auth.signOut({ scope: "local" });
                } catch {
                  /* ignore */
                }
                setState((prev) => ({
                  ...prev,
                  session: { signedIn: false, email: null, mode: "cloud" },
                }));
              } else if (sessionCheck.user) {
                await refreshFromCloudRef.current(true);
                if (cancelled) return;
              }
            })(),
            timeoutPromise,
          ]);
        } finally {
          if (timeoutId !== null) window.clearTimeout(timeoutId);
        }
      }
      if (!cancelled) setHydrated(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [cloudMode]);

  /* --------------------------------- persist --------------------------------- */
  useEffect(() => {
    if (!hydrated) return;
    try {
      window.localStorage.setItem(PREFS_KEY, JSON.stringify({ preferences: state.preferences }));
      if (state.session.signedIn && state.session.mode === "demo") {
        // Live demo state stays in this browser only.
        window.localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(state));
        if (!cloudMode) window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      } else if (!cloudMode) {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      }
    } catch {
      /* quota errors should never break the UI */
    }
  }, [state, hydrated, cloudMode]);

  /* ------------------------------ live FX rates ------------------------------ */
  useEffect(() => {
    if (!hydrated || fxAttempted.current) return;
    fxAttempted.current = true;
    let cancelled = false;
    void fetchLiveRates("USD").then((live) => {
      if (cancelled) return;
      setState((prev) => ({
        ...prev,
        fx: live
          ? { rates: live.rates, updatedAt: live.updatedAt, source: "live", loading: false }
          : { ...prev.fx, source: prev.fx.source, loading: false },
      }));
    });
    return () => {
      cancelled = true;
    };
  }, [hydrated]);

  /* --------------------------- document-level theme -------------------------- */
  useEffect(() => {
    const root = document.documentElement;
    const media = window.matchMedia("(prefers-color-scheme: light)");
    const apply = () => {
      const wantsLight =
        state.preferences.theme === "light" ||
        (state.preferences.theme === "system" && media.matches);
      root.classList.toggle("light", wantsLight);
      const meta = document.querySelector('meta[name="theme-color"]');
      if (meta) meta.setAttribute("content", wantsLight ? "#f4f6f8" : "#06090e");
    };
    apply();
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, [state.preferences.theme]);

  useEffect(() => {
    const root = document.documentElement;
    root.lang = state.preferences.locale;
    root.dir = state.preferences.locale === "ar" ? "rtl" : "ltr";
  }, [state.preferences.locale]);

  const t = useCallback(
    (key: TKey, vars?: Record<string, string | number>) =>
      translate(key, state.preferences.locale, vars),
    [state.preferences.locale],
  );

  const locale = state.preferences.locale;
  const dir = locale === "ar" ? "rtl" : "ltr";

  const toast = useCallback((message: string, tone: Toast["tone"] = "success") => {
    const id = uid("toast");
    setToasts((prev) => [...prev.slice(-2), { id, message, tone }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 3800);
  }, []);

  /* ------------------------------ cloud workspace ----------------------------- */
  const refreshFromCloud = useCallback(
    async (silent = false): Promise<boolean | undefined> => {
      if (!isCloudSessionAllowed(cloudMode, stateRef.current.session.mode)) return undefined;
      try {
        const api = await cloudApi();
        const { data, directory: people, hasMore: more } = await api.fetchWorkspace(limitsRef.current);
        setDirectory(people);
        setHasMore(more);
        setState((prev) => ({
          ...data,
          profile: {
            ...data.profile,
            // The PIN hash lives in Supabase; the client only sees whether one is set.
            pin: data.profile.pin,
            pinEnabled: data.profile.pinEnabled,
          },
          session: { signedIn: true, email: data.profile.email, mode: "cloud" },
          preferences: prev.preferences,
          fx: prev.fx,
        }));
        return data.profile.onboarded;
      } catch (error) {
        if (!silent) toast(describeError(error), "warn");
        // Only treat a confirmed, non-retryable auth/missing-user failure as a
        // dead session. Transient network/offline/5xx errors must not sign the
        // user out.
        const sessionCheck = await checkCloudSession();
        if (sessionCheck.dead) {
          try {
            await supabase().auth.signOut({ scope: "local" });
          } catch {
            /* ignore */
          }
          setState((prev) => ({
            ...prev,
            session: { signedIn: false, email: null, mode: "cloud" },
          }));
        }
      }
    },
    [cloudMode, toast],
  );

  refreshFromCloudRef.current = refreshFromCloud;

  /** Runs a cloud mutation, reloads the workspace, and surfaces failures. */
  const syncCloud = useCallback(
    (task: (api: CloudApi) => Promise<unknown>, refresh = true) => {
      if (!isCloudSessionAllowed(cloudMode, stateRef.current.session.mode)) return;
      void (async () => {
        try {
          const api = await cloudApi();
          await task(api);
          pendingSyncRef.current = null;
          setSyncIssue(null);
          if (refresh) await refreshFromCloud(true);
        } catch (error) {
          // The write never reached the server. Keep it for a retry and reload
          // the server truth so the optimistic change rolls back in place.
          pendingSyncRef.current = async () => {
            const api = await cloudApi();
            await task(api);
          };
          setSyncIssue({ message: describeError(error), at: Date.now() });
          toast(describeError(error), "warn");
          await refreshFromCloud(true);
        }
      })();
    },
    [cloudMode, refreshFromCloud, toast],
  );

  /** Replays the last failed write, then reloads the workspace. */
  const retrySync = useCallback(() => {
    const task = pendingSyncRef.current;
    setSyncIssue(null);
    if (!task) return;
    void (async () => {
      try {
        await task();
        pendingSyncRef.current = null;
        await refreshFromCloud(true);
      } catch (error) {
        setSyncIssue({ message: describeError(error), at: Date.now() });
        toast(describeError(error), "warn");
        await refreshFromCloud(true);
      }
    })();
  }, [refreshFromCloud, toast]);

  const dismissSyncIssue = useCallback(() => setSyncIssue(null), []);

  useEffect(() => {
    if (!hydrated || !cloudMode || state.session.mode === "demo") return;
    let cancelled = false;
    let unsubscribe: (() => void) | null = null;
    void (async () => {
      const api = await cloudApi();
      if (cancelled) return;
      // Initial session resolution already happened during hydration; here we
      // only keep the client in sync with later auth changes.
      unsubscribe = api.onAuthChange((signedIn) => {
        if (signedIn) void refreshFromCloud(true);
        else
          setState((prev) => ({ ...prev, session: { signedIn: false, email: null, mode: "cloud" } }));
      });
    })();

    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, [hydrated, cloudMode, state.session.mode, refreshFromCloud]);

  /**
   * Merges one realtime row into state. Returns false when the change touches
   * derived server rows (bill shares, memberships), where a refresh is safer.
   */
  const applyRealtimeChange = useCallback(
    (
      change: {
        table: string;
        event: "INSERT" | "UPDATE" | "DELETE";
        row: Record<string, unknown>;
        old: Record<string, unknown>;
      },
      api: CloudApi,
    ): boolean => {
      const upsert = <T extends { id: string }>(list: T[], next: T): T[] =>
        list.some((item) => item.id === next.id)
          ? list.map((item) => (item.id === next.id ? next : item))
          : [next, ...list];

      if (change.table === "settlements") {
        const id = (change.event === "DELETE" ? change.old.id : change.row.id) as string | undefined;
        if (!id) return false;
        setState((prev) => {
          if (change.event === "DELETE") {
            return { ...prev, settlements: prev.settlements.filter((row) => row.id !== id) };
          }
          const next = api.mapSettlementRow(
            change.row as unknown as Parameters<CloudApi["mapSettlementRow"]>[0],
          );
          if (next.status === "declined") {
            return { ...prev, settlements: prev.settlements.filter((row) => row.id !== id) };
          }
          return { ...prev, settlements: upsert(prev.settlements, next) };
        });
        return true;
      }

      if (change.table === "notifications") {
        const id = (change.event === "DELETE" ? change.old.id : change.row.id) as string | undefined;
        if (!id) return false;
        setState((prev) => {
          if (change.event === "DELETE") {
            return { ...prev, notifications: prev.notifications.filter((row) => row.id !== id) };
          }
          const next = api.mapNotificationRow(
            change.row as unknown as Parameters<CloudApi["mapNotificationRow"]>[0],
          );
          return { ...prev, notifications: upsert(prev.notifications, next).slice(0, 80) };
        });
        return true;
      }

      if (change.table === "personal_transactions") {
        const id = (change.event === "DELETE" ? change.old.id : change.row.id) as string | undefined;
        if (!id) return false;
        setState((prev) => {
          if (change.event === "DELETE") {
            return { ...prev, personal: prev.personal.filter((row) => row.id !== id) };
          }
          const row = change.row as unknown as Parameters<CloudApi["mapPersonalRow"]>[0];
          const groupName = row.group_id
            ? prev.groups.find((group) => group.id === row.group_id)?.name
            : undefined;
          return { ...prev, personal: upsert(prev.personal, api.mapPersonalRow(row, groupName)) };
        });
        return true;
      }

      if (change.table === "audit_logs") {
        if (change.event !== "INSERT") return true;
        const next = api.mapAuditRow(
          change.row as unknown as Parameters<CloudApi["mapAuditRow"]>[0],
        );
        setState((prev) =>
          prev.audit.some((entry) => entry.id === next.id)
            ? prev
            : { ...prev, audit: [next, ...prev.audit].slice(0, 300) },
        );
        return true;
      }

      return false;
    },
    [],
  );

  // Realtime keeps every member's view converged; writes stay server-authoritative.
  useEffect(() => {
    if (!cloudMode || !state.session.signedIn || state.session.mode !== "cloud") return;
    let unsubscribe: (() => void) | null = null;
    let cancelled = false;

    void cloudApi().then((api) => {
      if (cancelled) return;
      unsubscribe = api.subscribeToWorkspace((change) => {
        if (applyRealtimeChange(change, api)) return;
        // Bills and memberships change derived server rows: refresh instead.
        if (refreshTimer.current) return;
        refreshTimer.current = window.setTimeout(() => {
          refreshTimer.current = null;
          void refreshFromCloud(true);
        }, 900);
      });
    });

    return () => {
      cancelled = true;
      unsubscribe?.();
      if (refreshTimer.current) {
        window.clearTimeout(refreshTimer.current);
        refreshTimer.current = null;
      }
    };
  }, [cloudMode, state.session.signedIn, state.session.mode, refreshFromCloud, applyRealtimeChange]);

  const convertMoney = useCallback(
    (amount: number, from: CurrencyCode, to: CurrencyCode) =>
      convert(amount, from, to, state.fx.rates),
    [state.fx.rates],
  );

  /** Fetches one more page of bills and audit rows and merges it in. */
  const loadMore = useCallback(async () => {
    if (!isCloudSessionAllowed(cloudMode, stateRef.current.session.mode)) return;
    limitsRef.current = {
      expenses: Math.min(500, limitsRef.current.expenses + 60),
      audit: Math.min(500, limitsRef.current.audit + 60),
    };
    await refreshFromCloud(true);
  }, [cloudMode, refreshFromCloud]);

  /* -------------------------------- audit utils ------------------------------- */
  const makeAudit = useCallback(
    (input: {
      groupId: string;
      entity: AuditEntity;
      entityId: string;
      action: AuditAction;
      actorId: string;
      actorName: string;
      summary: string;
      before?: unknown;
      after?: unknown;
    }): AuditEntry => ({
      id: uid("aud"),
      groupId: input.groupId,
      entity: input.entity,
      entityId: input.entityId,
      action: input.action,
      actorId: input.actorId,
      actorName: input.actorName,
      at: new Date().toISOString(),
      summary: input.summary,
      before: input.before ? JSON.stringify(input.before) : null,
      after: input.after ? JSON.stringify(input.after) : null,
    }),
    [],
  );

  const makeNotification = useCallback(
    (input: Omit<AppNotification, "id" | "at" | "read">): AppNotification => ({
      id: uid("ntf"),
      at: new Date().toISOString(),
      read: false,
      ...input,
    }),
    [],
  );

  const memberName = useCallback(
    (groupId: string, userId: string) => {
      const group = state.groups.find((g) => g.id === groupId);
      return group?.members.find((m) => m.userId === userId)?.name ?? "Member";
    },
    [state.groups],
  );

  /* ---------------------------------- session --------------------------------- */
  const signIn = useCallback<MizanContextValue["signIn"]>(
    async (email, password) => {
      if (!isCloudSessionAllowed(cloudMode, stateRef.current.session.mode)) {
        setState((prev) => ({
          ...prev,
          session: { signedIn: true, email: email || prev.profile.email, mode: "demo" },
        }));
        return { ok: true };
      }
      if (!password) return { ok: false, error: "Password required." };
      setAuthBusy(true);
      try {
        const api = await cloudApi();
        // Another account is replacing this session: drop its device alerts first.
        const previousEmail = state.session.email;
        if (previousEmail && previousEmail.toLowerCase() !== email.trim().toLowerCase()) {
          await detachPushDevice();
        }
        await api.signInCloud(email.trim(), password);
        const onboarded = await refreshFromCloud(true);
        setPinUnlocked(false);
        return { ok: true, onboarded };
      } catch (error) {
        return { ok: false, error: describeError(error) };
      } finally {
        setAuthBusy(false);
      }
    },
    [cloudMode, refreshFromCloud, state.session.email],
  );

  const signUp = useCallback<MizanContextValue["signUp"]>(
    async (input) => {
      if (!isCloudSessionAllowed(cloudMode, stateRef.current.session.mode)) {
        setState((prev) => ({
          ...prev,
          profile: { ...prev.profile, name: input.name, username: input.username },
          session: { signedIn: true, email: input.email, mode: "demo" },
        }));
        return { ok: true };
      }
      setAuthBusy(true);
      try {
        const api = await cloudApi();
        const needsConfirmation = await api.signUpCloud(input);
        if (needsConfirmation) return { ok: true, needsConfirmation: true };
        await refreshFromCloud(true);
        setPinUnlocked(false);
        return { ok: true };
      } catch (error) {
        return { ok: false, error: describeError(error) };
      } finally {
        setAuthBusy(false);
      }
    },
    [cloudMode, refreshFromCloud],
  );

  const signOut = useCallback(async () => {
    const demoSession = stateRef.current.session.mode === "demo";
    if (!demoSession) {
      // Stop this device from receiving the old account's alerts, while the token
      // that owns the push_subscriptions row is still valid.
      await Promise.race([
        detachPushDevice(),
        new Promise<void>((resolve) => setTimeout(resolve, 4000)),
      ]);

      if (cloudMode) {
        try {
          const api = await cloudApi();
          await api.signOutCloud();
        } catch {
          /* the local session is cleared regardless */
        }
      }
    } else {
      try {
        window.localStorage.removeItem(DEMO_STORAGE_KEY);
        window.localStorage.removeItem(LEGACY_DEMO_STORAGE_KEY);
        document.cookie = `${DEMO_COOKIE}=; path=/; max-age=0; samesite=lax`;
      } catch {
        /* storage unavailable */
      }
    }
    setPinUnlocked(false);
    setQuickAdd(null);
    setState((prev) => ({
      ...prev,
      session: { signedIn: false, email: null, mode: cloudMode ? "cloud" : "demo" },
    }));
  }, [cloudMode]);

  const enterDemo = useCallback(() => {
    const demo = createDemoData();
    try {
      // Drop the old EGP demo cache so only the SDG seed is read back.
      window.localStorage.removeItem(LEGACY_DEMO_STORAGE_KEY);
      document.cookie = `${DEMO_COOKIE}=${DEMO_COOKIE_VALUE}; path=/; max-age=604800; samesite=lax`;
    } catch {
      /* cookies unavailable */
    }
    setPinUnlocked(true);
    setQuickAdd(null);
    setState((prev) => ({
      ...demo,
      session: { signedIn: true, email: demo.profile.email, mode: "demo" },
      preferences: prev.preferences,
      fx: { ...defaultFx, ...prev.fx, loading: false },
    }));
  }, []);

  const exitDemo = useCallback(async () => {
    try {
      window.localStorage.removeItem(DEMO_STORAGE_KEY);
      window.localStorage.removeItem(LEGACY_DEMO_STORAGE_KEY);
      window.localStorage.removeItem(STORAGE_KEY);
      document.cookie = `${DEMO_COOKIE}=; path=/; max-age=0; samesite=lax`;
      const module = await import("./biometrics");
      module.clearBiometric(stateRef.current.profile.id);
    } catch {
      /* storage may be unavailable */
    }
    setPinUnlocked(false);
    setQuickAdd(null);
    const fresh = createSeedData();
    setState((prev) => ({
      ...fresh,
      session: { signedIn: false, email: null, mode: cloudMode ? "cloud" : "demo" },
      preferences: prev.preferences,
      fx: prev.fx,
    }));
  }, [cloudMode]);

  const completeOnboarding = useCallback<MizanContextValue["completeOnboarding"]>((input) => {
    setState((prev) => ({
      ...prev,
      profile: {
        ...prev.profile,
        name: input.name.trim() || prev.profile.name,
        username: input.username.trim().replace(/^@/, "").toLowerCase() || prev.profile.username,
        baseCurrency: input.baseCurrency,
        avatarTone: input.avatarTone,
        onboarded: true,
      },
      groups: prev.groups.map((group) => ({
        ...group,
        members: group.members.map((member) =>
          member.userId === prev.profile.id
            ? { ...member, name: input.name.trim() || member.name, username: input.username.trim().replace(/^@/, "") || member.username }
            : member,
        ),
      })),
    }));

    syncCloud(
      (api) =>
        api.saveProfile({
          name: input.name.trim(),
          username: input.username.trim().replace(/^@/, "").toLowerCase(),
          baseCurrency: input.baseCurrency,
          avatarTone: input.avatarTone,
          onboarded: true,
        }),
      false,
    );
  }, [syncCloud]);

  const updateProfile = useCallback<MizanContextValue["updateProfile"]>((patch) => {
    setState((prev) => {
      const nextProfile = { ...prev.profile, ...patch };
      return {
        ...prev,
        profile: nextProfile,
        groups: prev.groups.map((group) => ({
          ...group,
          members: group.members.map((member) =>
            member.userId === prev.profile.id
              ? {
                  ...member,
                  name: nextProfile.name,
                  username: nextProfile.username,
                  avatarTone: nextProfile.avatarTone,
                  avatarUrl: nextProfile.avatarUrl,
                }
              : member,
          ),
                    })),
      };
    });

    syncCloud(
      (api) =>
        api.saveProfile({
          name: patch.name,
          username: patch.username,
          email: patch.email,
          avatarUrl: patch.avatarUrl,
          avatarTone: patch.avatarTone,
        }),
      false,
    );
  }, [syncCloud]);

  /* -------------------------------- preferences ------------------------------- */
  const setLocale = useCallback((next: Locale) => {
    setState((prev) => ({ ...prev, preferences: { ...prev.preferences, locale: next } }));
  }, []);

  const setTheme = useCallback((theme: ThemeMode) => {
    setState((prev) => ({ ...prev, preferences: { ...prev.preferences, theme } }));
  }, []);

  const setNotificationsEnabled = useCallback((enabled: boolean) => {
    setState((prev) => ({
      ...prev,
      preferences: { ...prev.preferences, notifications: enabled },
    }));
  }, []);

  const setBaseCurrency = useCallback((code: CurrencyCode) => {
    setState((prev) => ({
      ...prev,
      profile: { ...prev.profile, baseCurrency: code },
    }));

    if (isCloudSessionAllowed(cloudMode, stateRef.current.session.mode)) {
      void (async () => {
        const api = await cloudApi();
        await api.saveProfile({ baseCurrency: code });
        await refreshFromCloud(true);
      })().catch((error) => toast(describeError(error), "warn"));
    }
  }, [cloudMode, refreshFromCloud, toast]);

  /* ------------------------------------ PIN ----------------------------------- */
  const setPin = useCallback<MizanContextValue["setPin"]>(
    async (pin) => {
      if (!pin) {
        // Cloud mode removes the server record; demo keeps it local only.
        if (isCloudSessionAllowed(cloudMode, stateRef.current.session.mode)) await clearPin();
        setState((prev) => ({
          ...prev,
          profile: { ...prev.profile, pin: null, pinEnabled: false },
        }));
        // Without the PIN fallback, biometric-only unlocking makes no sense.
        void import("./biometrics").then((module) =>
          module.clearBiometric(stateRef.current.profile.id),
        );
        setBiometricRecord(null);
        return;
      }
      // Cloud mode hashes with scrypt on the server; demo hashes locally.
      const hashed = await hashPin(pin);
      setState((prev) => ({
        ...prev,
        profile: { ...prev.profile, pin: hashed, pinEnabled: true },
      }));
      setPinUnlocked(true);
    },
    [cloudMode],
  );

  const forgotPin = useCallback<MizanContextValue["forgotPin"]>(async () => {
    const userId = stateRef.current.profile.id;
    // Drop the local digest first so a failed sign-out cannot keep the lock.
    setState((prev) => ({
      ...prev,
      profile: { ...prev.profile, pin: null, pinEnabled: false },
    }));
    if (isCloudSessionAllowed(cloudMode, stateRef.current.session.mode)) {
      // Remove the server PIN too, otherwise the next sign-in would lock again.
      try {
        await clearPin();
      } catch {
        /* sign-out still clears the local lock */
      }
    }
    try {
      const module = await import("./biometrics");
      module.clearBiometric(userId);
    } catch {
      /* biometrics are optional */
    }
    setBiometricRecord(null);
    setPinUnlocked(false);
    await signOut();
  }, [cloudMode, signOut]);

  const unlockPin = useCallback<MizanContextValue["unlockPin"]>(
    async (pin) => {
      const matches = await verifyPin(pin, stateRef.current.profile.pin);
      if (matches) setPinUnlocked(true);
      return matches;
    },
    [],
  );

  /* ------------------------------ biometric unlock ----------------------------- */
  useEffect(() => {
    let cancelled = false;
    void import("./biometrics").then(async (module) => {
      const supported = await module.isBiometricSupported();
      if (cancelled) return;
      setBiometricSupported(supported);
      if (!supported) return;
      setBiometricRecord(module.getBiometric(state.profile.id));
    });
    return () => {
      cancelled = true;
    };
  }, [state.profile.id]);

  const registerBiometric = useCallback(async () => {
    setBiometricBusy(true);
    try {
      const module = await import("./biometrics");
      const record = await module.registerBiometric(
        state.profile.id,
        state.profile.email || state.profile.username || "MIZAN",
      );
      setBiometricRecord(record);
      return { ok: true };
    } catch (error) {
      return { ok: false, error: describeError(error) };
    } finally {
      setBiometricBusy(false);
    }
  }, [state.profile.email, state.profile.id, state.profile.username]);

  const removeBiometric = useCallback(() => {
    void import("./biometrics").then((module) => module.clearBiometric(state.profile.id));
    setBiometricRecord(null);
  }, [state.profile.id]);

  const unlockWithBiometric = useCallback(async () => {
    if (!biometricRecord) return false;
    setBiometricBusy(true);
    try {
      const module = await import("./biometrics");
      const ok = await module.verifyBiometric(biometricRecord);
      if (ok) setPinUnlocked(true);
      return ok;
    } finally {
      setBiometricBusy(false);
    }
  }, [biometricRecord]);

  const lockWallet = useCallback(() => setPinUnlocked(false), []);

  /* ------------------------------ group balances ------------------------------ */
  const groupBalances = useCallback<MizanContextValue["groupBalances"]>(
    (groupId) => {
      // Private records of other members never affect this viewer's totals.
      const group = state.groups.find((row) => row.id === groupId);
      const visible = visibleRecordsForGroup(
        group,
        state.expenses,
        state.settlements,
        state.profile.id,
      );
      return computeBalances(visible.expenses, visible.settlements);
    },
    [state.expenses, state.groups, state.profile.id, state.settlements],
  );

  // Wallets never convert: each currency keeps its own running balance.
  const personalBalance = useCallback(() => {
    const balances: Record<string, number> = {};
    for (const txn of state.personal) {
      const sign = txn.type === "income" ? 1 : -1;
      balances[txn.currency] = round2((balances[txn.currency] ?? 0) + txn.amount * sign);
    }
    return balances;
  }, [state.personal]);

  /* ------------------------------- personal txns ------------------------------ */
  const addPersonalTxn = useCallback<MizanContextValue["addPersonalTxn"]>(
    (input) => {
      const txn: PersonalTxn = {
        id: cloudMode ? crypto.randomUUID() : uid("ptx"),
        type: input.type,
        amount: round2(input.amount),
        currency: input.currency,
        baseAmount: round2(input.amount),
        category: input.category,
        note: input.note.trim() || (input.type === "income" ? "Income" : "Expense"),
        date: input.date || new Date().toISOString(),
        source: "manual",
      };

      setState((prev) => ({ ...prev, personal: [txn, ...prev.personal] }));

      syncCloud((api) => api.insertPersonalTxn(txn, state.profile.baseCurrency));
    },
    [state.fx.rates, state.profile.baseCurrency, syncCloud],
  );

  const inFlightRef = useRef<Set<string>>(new Set());
  const runLocked = useCallback((key: string, task: () => ActionResult): ActionResult => {
    if (inFlightRef.current.has(key)) return { ok: false, reason: "pending" as const };
    inFlightRef.current.add(key);
    try {
      return task();
    } finally {
      inFlightRef.current.delete(key);
    }
  }, []);

  /* --------------------------------- expenses --------------------------------- */
  const addExpense = useCallback<MizanContextValue["addExpense"]>(
    (input) =>
      runLocked("addExpense", () => {
        const group = state.groups.find((g) => g.id === input.groupId);
      if (!group) return { ok: false, reason: "not-found" };
      if (!(input.amount > 0)) return { ok: false, reason: "amount" };
      if (input.participants.length === 0) return { ok: false, reason: "amount" };

      const shareMode = input.shareMode ?? "equal";
      const shareNote =
        shareMode !== "equal" && input.shareNote?.trim()
          ? input.shareNote.trim().slice(0, 120)
          : null;
      const shareInput = shareMode !== "equal" ? input.shareInput ?? null : null;
      const split = computeSplit({
        mode: shareMode,
        total: input.amount,
        currency: group.currency,
        participants: input.participants,
        paidBy: input.paidBy,
        shareInput,
      });
      if (!split.ok) return { ok: false, reason: "shares" };
      const { shares, roundingDelta } = split;

      const id = cloudMode ? crypto.randomUUID() : uid("exp");
      const expense: Expense = {
        id,
        groupId: group.id,
        title: input.title.trim(),
        description: input.description.trim(),
        category: input.category,
        amount: round2(input.amount),
        currency: group.currency,
        paidBy: input.paidBy,
        participants: input.participants,
        shares,
        roundingDelta,
        date: input.date,
        createdAt: new Date().toISOString(),
        receiptName: input.receiptName,
        receiptUrl: input.receiptName && !cloudMode ? `${group.id}/${input.receiptName}` : null,
        receiptPath: input.receiptName ? `${group.id}/${id}/${input.receiptName}` : null,
        createdBy: state.profile.id,
        editedAt: null,
        editCount: 0,
        deductPersonal: input.deductPersonal,
        isPrivate: Boolean(input.isPrivate),
        shareMode,
        shareNote,
        shareInput,
      };

      const mirror = buildPersonalMirror(state, expense, null);
      if (mirror) mirror.id = cloudMode ? crypto.randomUUID() : mirror.id;

      setState((prev) => {
        return {
          ...prev,
          expenses: [expense, ...prev.expenses],
          personal: mirror ? [mirror, ...prev.personal] : prev.personal,
          audit: [
            makeAudit({
              groupId: group.id,
              entity: "expense",
              entityId: id,
              action: "expense.created",
              actorId: prev.profile.id,
              actorName: prev.profile.name,
              summary: `${expense.title} logged in ${group.name}`,
              after: {
                title: expense.title,
                amount: expense.amount,
                currency: expense.currency,
                participants: expense.participants.length,
                share_mode: shareMode,
                share_note: shareNote,
              },
            }),
            ...prev.audit,
          ],
          notifications: [
            makeNotification({
              kind: "expense.created",
              title: `New bill in ${group.name}`,
              body: `${prev.profile.name} logged ${expense.title} · ${expense.currency} ${expense.amount}${shareNote ? ` · ${shareNote}` : ""}`,
              groupId: group.id,
              actorName: prev.profile.name,
            }),
            ...prev.notifications,
          ],
        };
      });

      syncCloud(async (api) => {
        const receiptPath = input.receiptFile
          ? await api.uploadReceipt(input.receiptFile, group.id, id)
          : null;
        await api.insertExpense({
          id,
          groupId: group.id,
          title: expense.title,
          description: expense.description,
          category: expense.category,
          amount: expense.amount,
          paidBy: expense.paidBy,
          participants: expense.participants,
          date: expense.date,
          receiptName: input.receiptName,
          receiptPath,
          deductPersonal: expense.deductPersonal,
          isPrivate: expense.isPrivate,
          shareMode: expense.shareMode,
          shareNote: expense.shareNote,
          shareInput: expense.shareInput,
        });
        await api.saveMirror(mirror, state.profile.baseCurrency, id);
        // External Web Push to the other members' devices (best effort).
        void sendGroupPush(await api.currentAccessToken(), {
          groupId: group.id,
          kind: "expense.created",
          entityType: "expense",
          entityId: id,
        });
      });

      return { ok: true, id };
      }),
    [
      cloudMode,
      makeAudit,
      makeNotification,
      refreshFromCloud,
      state,
      state.profile.id,
      state.profile.name,
      toast,
    ],
  );

  const updateExpense = useCallback<MizanContextValue["updateExpense"]>(
    (id, input) =>
      runLocked("updateExpense", () => {
        const existing = state.expenses.find((e) => e.id === id);
      if (!existing) return { ok: false, reason: "not-found" };
      if (existing.createdBy !== state.profile.id) return { ok: false, reason: "admin" };
      if (!(input.amount > 0)) return { ok: false, reason: "amount" };
      const group = state.groups.find((g) => g.id === existing.groupId);
      if (!group) return { ok: false, reason: "not-found" };

      const shareMode = input.shareMode ?? "equal";
      const shareNote =
        shareMode !== "equal" && input.shareNote?.trim()
          ? input.shareNote.trim().slice(0, 120)
          : null;
      const shareInput = shareMode !== "equal" ? input.shareInput ?? null : null;
      const split = computeSplit({
        mode: shareMode,
        total: input.amount,
        currency: group.currency,
        participants: input.participants,
        paidBy: input.paidBy,
        shareInput,
      });
      if (!split.ok) return { ok: false, reason: "shares" };
      const { shares, roundingDelta } = split;
      const updated: Expense = {
        ...existing,
        title: input.title.trim(),
        description: input.description.trim(),
        category: input.category,
        amount: round2(input.amount),
        paidBy: input.paidBy,
        participants: input.participants,
        shares,
        roundingDelta,
        date: input.date,
        receiptName: input.receiptName,
        receiptUrl: input.receiptName
          ? cloudMode
            ? existing.receiptUrl
            : `${group.id}/${input.receiptName}`
          : null,
        receiptPath: input.receiptName ? existing.receiptPath ?? null : null,
        deductPersonal: input.deductPersonal,
        isPrivate: Boolean(input.isPrivate),
        shareMode,
        shareNote,
        shareInput,
        editedAt: new Date().toISOString(),
        editCount: existing.editCount + 1,
      };
      const personalWithoutMirror = state.personal.filter((txn) => txn.groupExpenseId !== existing.id);
      const mirror = buildPersonalMirror(
        { ...state, personal: personalWithoutMirror },
        updated,
        existing.id,
      );
      if (mirror) mirror.id = cloudMode ? crypto.randomUUID() : mirror.id;

      setState((prev) => {
        const personal = prev.personal.filter((txn) => txn.groupExpenseId !== existing.id);

        return {
          ...prev,
          expenses: prev.expenses.map((e) => (e.id === id ? updated : e)),
          personal: mirror ? [mirror, ...personal] : personal,
          audit: [
            makeAudit({
              groupId: group.id,
              entity: "expense",
              entityId: id,
              action: "expense.edited",
              actorId: prev.profile.id,
              actorName: prev.profile.name,
              summary: `${existing.title} edited in ${group.name}`,
              before: {
                title: existing.title,
                amount: existing.amount,
                currency: existing.currency,
                participants: existing.participants.length,
                share_mode: existing.shareMode ?? "equal",
                share_note: existing.shareNote ?? null,
              },
              after: {
                title: updated.title,
                amount: updated.amount,
                currency: updated.currency,
                participants: updated.participants.length,
                share_mode: shareMode,
                share_note: shareNote,
              },
            }),
            ...prev.audit,
          ],
          notifications: [
            makeNotification({
              kind: "expense.edited",
              title: `${updated.title} was edited`,
              body: `${prev.profile.name} updated a bill in ${group.name}. The previous version is in the audit trail.`,
              groupId: group.id,
              actorName: prev.profile.name,
            }),
            ...prev.notifications,
          ],
        };
      });

      syncCloud(async (api) => {
        const receiptPath = input.receiptFile
          ? await api.uploadReceipt(input.receiptFile, group.id, existing.id)
          : input.receiptName
            ? existing.receiptPath ?? null
            : null;
        await api.updateExpenseRow(existing.id, {
          groupId: group.id,
          title: updated.title,
          description: updated.description,
          category: updated.category,
          amount: updated.amount,
          paidBy: updated.paidBy,
          participants: updated.participants,
          date: updated.date,
          receiptName: input.receiptName,
          receiptPath,
          deductPersonal: updated.deductPersonal,
          isPrivate: updated.isPrivate,
          shareMode: updated.shareMode,
          shareNote: updated.shareNote,
          shareInput: updated.shareInput,
        });
        await api.saveMirror(mirror, state.profile.baseCurrency, existing.id);
      });

      return { ok: true, id };
      }),
    [
      cloudMode,
      makeAudit,
      makeNotification,
      refreshFromCloud,
      state,
      state.expenses,
      state.groups,
      state.profile.id,
      state.profile.name,
      toast,
    ],
  );

  /* ---------------------------------- groups ---------------------------------- */
  const createGroup = useCallback<MizanContextValue["createGroup"]>(
    async (input) => {
      const planState = stateRef.current;
      const planStatus = resolvePlanStatus(
        planState.profile.plan ?? "free",
        planState.profile.planExpiresAt ?? null,
        countOwnedSpaces(planState.groups, planState.profile.id),
      );
      if (!planStatus.canCreateSharedSpace) return { ok: false, reason: "plan" };

      if (isCloudSessionAllowed(cloudMode, stateRef.current.session.mode)) {
        try {
          const api = await cloudApi();
          const id = await api.createSpace({
            name: input.name.trim(),
            emoji: input.emoji || "🏠",
            currency: input.currency,
            receiptPolicy: input.receiptPolicy,
            description: input.description?.trim() ?? "",
          });
          await refreshFromCloud(true);
          return { ok: true, id };
        } catch (error) {
          const message = describeError(error);
          if (message.includes("MZN_PLAN_LIMIT")) {
            await refreshFromCloud(true);
            return { ok: false, reason: "plan" };
          }
          toast(message, "warn");
          return { ok: false, reason: "not-found" };
        }
      }

      const id = uid("grp");
      const me: GroupMember = {
        userId: state.profile.id,
        name: state.profile.name,
        username: state.profile.username,
        role: "admin",
        status: "active",
        avatarTone: state.profile.avatarTone,
        avatarUrl: state.profile.avatarUrl,
        joinedAt: new Date().toISOString(),
      };
      const group: Group = {
        id,
        name: input.name.trim(),
        description: input.description?.trim() ?? "",
        emoji: input.emoji || "🏠",
        currency: input.currency,
        receiptPolicy: input.receiptPolicy,
        publicBalances: false,
        inviteCode: `MZN-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
        members: [me],
        createdAt: new Date().toISOString(),
      };
      setState((prev) => ({
        ...prev,
        groups: [...prev.groups, group],
        audit: [
          makeAudit({
            groupId: id,
            entity: "settings",
            entityId: id,
            action: "settings.updated",
            actorId: prev.profile.id,
            actorName: prev.profile.name,
            summary: `${group.name} created with ${group.currency} base currency`,
            after: { receiptPolicy: group.receiptPolicy, currency: group.currency },
          }),
          ...prev.audit,
        ],
      }));
      return { ok: true, id };
    },
    [cloudMode, makeAudit, refreshFromCloud, state.profile, toast],
  );

  const joinGroup = useCallback<MizanContextValue["joinGroup"]>(
    async (code) => {
      if (isCloudSessionAllowed(cloudMode, stateRef.current.session.mode)) {
        try {
          const api = await cloudApi();
          const id = await api.joinSpace(code.trim().toUpperCase());
          await refreshFromCloud(true);
          return { ok: true, id };
        } catch (error) {
          const message = describeError(error).toLowerCase();
          const reason = message.includes("invalid-code")
            ? "invalid-code"
            : message.includes("already") || message.includes("duplicate")
              ? "already-member"
              : "not-found";
          return { ok: false, reason };
        }
      }

      const normalized = code.trim().toUpperCase();
      const group = state.groups.find((g) => g.inviteCode.toUpperCase() === normalized);
      if (!group) return { ok: false, reason: "invalid-code" };
      if (group.members.some((m) => m.userId === state.profile.id)) {
        return { ok: false, reason: "already-member" };
      }
      setState((prev) => ({
        ...prev,
        groups: prev.groups.map((g) =>
          g.id === group.id
            ? {
                ...g,
                members: [
                  ...g.members,
                  {
                    userId: prev.profile.id,
                    name: prev.profile.name,
                    username: prev.profile.username,
                    role: "member",
                    status: "active",
                    avatarTone: prev.profile.avatarTone,
                    joinedAt: new Date().toISOString(),
                  },
                ],
              }
            : g,
        ),
        audit: [
          makeAudit({
            groupId: group.id,
            entity: "member",
            entityId: prev.profile.id,
            action: "member.added",
            actorId: prev.profile.id,
            actorName: prev.profile.name,
            summary: `${prev.profile.name} joined ${group.name}`,
            after: { role: "member" },
          }),
          ...prev.audit,
        ],
      }));
      return { ok: true, id: group.id };
    },
    [cloudMode, makeAudit, refreshFromCloud, state.groups, state.profile],
  );

  const inviteMember = useCallback<MizanContextValue["inviteMember"]>(
    (groupId, user) => {
      const group = state.groups.find((g) => g.id === groupId);
      if (!group) return { ok: false, reason: "not-found" };
      const me = group.members.find((m) => m.userId === state.profile.id);
      if (me?.role !== "admin") return { ok: false, reason: "admin" };
      if (group.members.some((m) => m.userId === user.id)) {
        return { ok: false, reason: "already-member" };
      }
      setState((prev) => ({
        ...prev,
        groups: prev.groups.map((g) =>
          g.id === groupId
            ? {
                ...g,
                members: [
                  ...g.members,
                  {
                    userId: user.id,
                    name: user.name,
                    username: user.username,
                    role: "member",
                    status: "active",
                    avatarTone: user.avatarTone,
                    joinedAt: new Date().toISOString(),
                  },
                ],
              }
            : g,
        ),
        audit: [
          makeAudit({
            groupId,
            entity: "member",
            entityId: user.id,
            action: "member.added",
            actorId: prev.profile.id,
            actorName: prev.profile.name,
            summary: `${user.name} invited to ${group.name}`,
            after: { username: user.username },
          }),
          ...prev.audit,
        ],
        notifications: [
          makeNotification({
            kind: "member.added",
            title: `${user.name} joined ${group.name}`,
            body: `@${user.username} can now see shared bills in this space.`,
            groupId,
            actorName: prev.profile.name,
          }),
          ...prev.notifications,
        ],
      }));
      syncCloud((api) => api.addMember(groupId, user.id));

      return { ok: true, id: user.id };
    },
    [cloudMode, makeAudit, makeNotification, refreshFromCloud, state.groups, state.profile, toast],
  );

  const setMemberStatus = useCallback<MizanContextValue["setMemberStatus"]>(
    (groupId, userId, status) => {
      const group = state.groups.find((g) => g.id === groupId);
      if (!group) return { ok: false, reason: "not-found" };
      const me = group.members.find((m) => m.userId === state.profile.id);
      if (me?.role !== "admin") return { ok: false, reason: "admin" };
      const target = group.members.find((m) => m.userId === userId);
      if (!target || target.role === "admin") return { ok: false, reason: "admin" };

      setState((prev) => ({
        ...prev,
        groups: prev.groups.map((g) =>
          g.id === groupId
            ? {
                ...g,
                members: g.members.map((m) => (m.userId === userId ? { ...m, status } : m)),
              }
            : g,
        ),
        audit: [
          makeAudit({
            groupId,
            entity: "member",
            entityId: userId,
            action: status === "paused" ? "member.paused" : "member.resumed",
            actorId: prev.profile.id,
            actorName: prev.profile.name,
            summary:
              status === "paused"
                ? `${target.name} marked away — excluded from new bills`
                : `${target.name} is active again`,
            before: { status: target.status },
            after: { status },
          }),
          ...prev.audit,
        ],
        notifications: [
          makeNotification({
            kind: "member.paused",
            title: status === "paused" ? `${target.name} is away` : `${target.name} is back`,
            body:
              status === "paused"
                ? "They are excluded from new household bills until they return."
                : "They will be included in new household bills again.",
            groupId,
            actorName: prev.profile.name,
          }),
          ...prev.notifications,
        ],
      }));
      syncCloud((api) => api.setMemberStatusRow(groupId, userId, status));

      return { ok: true };
    },
    [cloudMode, makeAudit, makeNotification, refreshFromCloud, state.groups, state.profile, toast],
  );

  const removeMember = useCallback<MizanContextValue["removeMember"]>(
    (groupId, userId) => {
      const group = state.groups.find((g) => g.id === groupId);
      if (!group) return { ok: false, reason: "not-found" };
      const me = group.members.find((m) => m.userId === state.profile.id);
      if (me?.role !== "admin") return { ok: false, reason: "admin" };
      const target = group.members.find((m) => m.userId === userId);
      if (!target || target.role === "admin") return { ok: false, reason: "admin" };

      const visible = visibleRecordsForGroup(group, state.expenses, state.settlements, state.profile.id);
      const expenses = visible.expenses;
      const settlements = visible.settlements;
      const net = computeBalances(expenses, settlements)[userId] ?? 0;
      const pending = settlements.some(
        (s) => s.status === "pending" && (s.from === userId || s.to === userId),
      );
      if (Math.abs(net) > 0.005 || pending) return { ok: false, reason: "blocked" };

      setState((prev) => ({
        ...prev,
        groups: prev.groups.map((g) =>
          g.id === groupId
            ? { ...g, members: g.members.filter((m) => m.userId !== userId) }
            : g,
        ),
        audit: [
          makeAudit({
            groupId,
            entity: "member",
            entityId: userId,
            action: "member.removed",
            actorId: prev.profile.id,
            actorName: prev.profile.name,
            summary: `${target.name} removed from ${group.name}`,
            before: { role: target.role, status: target.status },
          }),
          ...prev.audit,
        ],
      }));
      syncCloud((api) => api.removeMemberRow(groupId, userId));

      return { ok: true };
    },
    [
      cloudMode,
      makeAudit,
      refreshFromCloud,
      state.expenses,
      state.groups,
      state.profile.id,
      state.profile.name,
      state.settlements,
      toast,
    ],
  );

  const setReceiptPolicy = useCallback<MizanContextValue["setReceiptPolicy"]>(
    (groupId, policy) => {
      const group = state.groups.find((g) => g.id === groupId);
      if (!group) return { ok: false, reason: "not-found" };
      const me = group.members.find((m) => m.userId === state.profile.id);
      if (me?.role !== "admin") return { ok: false, reason: "admin" };
      setState((prev) => ({
        ...prev,
        groups: prev.groups.map((g) => (g.id === groupId ? { ...g, receiptPolicy: policy } : g)),
        audit: [
          makeAudit({
            groupId,
            entity: "settings",
            entityId: groupId,
            action: "settings.updated",
            actorId: prev.profile.id,
            actorName: prev.profile.name,
            summary: `Receipt requirement set to ${policy}`,
            before: { receiptPolicy: group.receiptPolicy },
            after: { receiptPolicy: policy },
          }),
          ...prev.audit,
        ],
      }));
      syncCloud((api) => api.setReceiptPolicyRow(groupId, policy));

      return { ok: true };
    },
    [cloudMode, makeAudit, refreshFromCloud, state.groups, state.profile.id, state.profile.name, toast],
  );

  const setPublicBalances = useCallback<MizanContextValue["setPublicBalances"]>(
    (groupId, enabled) => {
      const group = state.groups.find((g) => g.id === groupId);
      if (!group) return { ok: false, reason: "not-found" };
      const me = group.members.find((m) => m.userId === state.profile.id);
      if (me?.role !== "admin") return { ok: false, reason: "admin" };
      setState((prev) => ({
        ...prev,
        groups: prev.groups.map((g) => (g.id === groupId ? { ...g, publicBalances: enabled } : g)),
        audit: [
          makeAudit({
            groupId,
            entity: "settings",
            entityId: groupId,
            action: "settings.updated",
            actorId: prev.profile.id,
            actorName: prev.profile.name,
            summary: `Public member balances ${enabled ? "shown to everyone" : "hidden from members"}`,
            before: { publicBalances: group.publicBalances },
            after: { publicBalances: enabled },
          }),
          ...prev.audit,
        ],
      }));
      syncCloud((api) => api.setPublicBalancesRow(groupId, enabled));

      return { ok: true };
    },
    [cloudMode, makeAudit, refreshFromCloud, state.groups, state.profile.id, state.profile.name, toast],
  );

  const updateGroupDetails = useCallback<MizanContextValue["updateGroupDetails"]>(
    async (groupId, patch) => {
      const group = state.groups.find((g) => g.id === groupId);
      if (!group) return { ok: false, reason: "not-found" };
      const me = group.members.find((m) => m.userId === state.profile.id);
      if (me?.role !== "admin") return { ok: false, reason: "admin" };

      const name = patch.name.trim();
      const emoji = patch.emoji.trim() || group.emoji;
      if (name.length < 2 || name.length > 80) return { ok: false, reason: "amount" };

      if (isCloudSessionAllowed(cloudMode, stateRef.current.session.mode)) {
        try {
          const api = await cloudApi();
          await api.updateGroupSettingsRow(groupId, { name, emoji });
          await refreshFromCloud(true);
          return { ok: true };
        } catch (error) {
          toast(describeError(error), "warn");
          return { ok: false, reason: "not-found" };
        }
      }

      setState((prev) => ({
        ...prev,
        groups: prev.groups.map((g) =>
          g.id === groupId ? { ...g, name, emoji, description: g.description } : g,
        ),
        audit: [
          makeAudit({
            groupId,
            entity: "settings",
            entityId: groupId,
            action: "settings.updated",
            actorId: prev.profile.id,
            actorName: prev.profile.name,
            summary: "Space name and icon updated",
            before: { name: group.name, emoji: group.emoji },
            after: { name, emoji },
          }),
          ...prev.audit,
        ],
      }));

      return { ok: true };
    },
    [cloudMode, makeAudit, refreshFromCloud, state.groups, state.profile.id, state.profile.name, toast],
  );

  const setMemberRole = useCallback<MizanContextValue["setMemberRole"]>(
    async (groupId, userId, role) => {
      const group = state.groups.find((g) => g.id === groupId);
      if (!group) return { ok: false, reason: "not-found" };
      const me = group.members.find((m) => m.userId === state.profile.id);
      if (me?.role !== "admin") return { ok: false, reason: "admin" };
      const target = group.members.find((m) => m.userId === userId);
      if (!target) return { ok: false, reason: "not-found" };
      if (target.role === role) return { ok: true };

      // Every space keeps at least one admin.
      if (
        role !== "admin" &&
        target.role === "admin" &&
        group.members.filter((m) => m.role === "admin" && m.userId !== userId).length === 0
      ) {
        return { ok: false, reason: "last-admin" };
      }

      if (isCloudSessionAllowed(cloudMode, stateRef.current.session.mode)) {
        try {
          const api = await cloudApi();
          await api.setMemberRoleRow(groupId, userId, role);
          await refreshFromCloud(true);
          return { ok: true };
        } catch (error) {
          const message = describeError(error).toLowerCase();
          if (message.includes("last-admin")) return { ok: false, reason: "last-admin" };
          toast(describeError(error), "warn");
          return { ok: false, reason: "not-found" };
        }
      }

      setState((prev) => ({
        ...prev,
        groups: prev.groups.map((g) =>
          g.id === groupId
            ? {
                ...g,
                members: g.members.map((m) => (m.userId === userId ? { ...m, role } : m)),
              }
            : g,
        ),
        audit: [
          makeAudit({
            groupId,
            entity: "settings",
            entityId: userId,
            action: "settings.updated",
            actorId: prev.profile.id,
            actorName: prev.profile.name,
            summary: `${target.name} is now ${role}`,
            before: { role: target.role },
            after: { role },
          }),
          ...prev.audit,
        ],
      }));

      return { ok: true };
    },
    [cloudMode, makeAudit, refreshFromCloud, state.groups, state.profile.id, state.profile.name, toast],
  );

  const deleteGroup = useCallback<MizanContextValue["deleteGroup"]>(
    async (groupId) => {
      const group = state.groups.find((g) => g.id === groupId);
      if (!group) return { ok: false, reason: "not-found" };
      const me = group.members.find((m) => m.userId === state.profile.id);
      if (me?.role !== "admin") return { ok: false, reason: "admin" };

      // A space can only go when it is fully settled.
      const visible = visibleRecordsForGroup(group, state.expenses, state.settlements, state.profile.id);
      const expenses = visible.expenses;
      const settlements = visible.settlements;
      const balances = computeBalances(expenses, settlements);
      if (Object.values(balances).some((net) => Math.abs(net) > 0.005)) {
        return { ok: false, reason: "balances" };
      }
      if (settlements.some((s) => s.status === "pending")) {
        return { ok: false, reason: "pending" };
      }

      if (isCloudSessionAllowed(cloudMode, stateRef.current.session.mode)) {
        try {
          const api = await cloudApi();
          await api.deleteGroupRow(groupId);
          await refreshFromCloud(true);
          return { ok: true };
        } catch (error) {
          const message = describeError(error).toLowerCase();
          if (message.includes("unsettled-balances")) return { ok: false, reason: "balances" };
          if (message.includes("pending-settlements")) return { ok: false, reason: "pending" };
          if (message.includes("not-admin")) return { ok: false, reason: "admin" };
          toast(describeError(error), "warn");
          return { ok: false, reason: "not-found" };
        }
      }

      setState((prev) => ({
        ...prev,
        groups: prev.groups.filter((g) => g.id !== groupId),
        expenses: prev.expenses.filter((e) => e.groupId !== groupId),
        settlements: prev.settlements.filter((s) => s.groupId !== groupId),
        audit: prev.audit.filter((entry) => entry.groupId !== groupId),
        notifications: prev.notifications.filter((n) => n.groupId !== groupId),
      }));

      return { ok: true };
    },
    [
      cloudMode,
      refreshFromCloud,
      state.expenses,
      state.groups,
      state.profile.id,
      state.settlements,
      toast,
    ],
  );

  /* -------------------------------- settlements ------------------------------- */
  const requestSettlement = useCallback<MizanContextValue["requestSettlement"]>(
    (input) =>
      runLocked("requestSettlement", () => {
        const group = state.groups.find((g) => g.id === input.groupId);
      if (!group) return { ok: false, reason: "not-found" };
      // Validate against the visible confirmed debt (direct or simplified)
      // minus pending outgoing requests so two overlapping partial settlements
      // can never exceed what is owed.
      const visible = visibleRecordsForGroup(
        group,
        state.expenses,
        state.settlements,
        state.profile.id,
      );
      const { payable } = payableForPair({
        expenses: visible.expenses,
        settlements: visible.settlements,
        from: input.from,
        to: input.to,
        isPrivate: Boolean(input.isPrivate),
      });
      const checked = validateSettlementAmount({
        amount: input.amount,
        currency: group.currency,
        payable,
      });
      if (!checked.ok || checked.amount === undefined) {
        return { ok: false, reason: checked.error === "overpay" ? "overpay" : "amount" };
      }
      const settlement: Settlement = {
        id: cloudMode ? crypto.randomUUID() : uid("stl"),
        groupId: input.groupId,
        from: input.from,
        to: input.to,
        // Save the exact amount entered (e.g. 5,000), never the full owed balance.
        amount: checked.amount,
        currency: group.currency,
        status: "pending",
        note: input.note.trim(),
        createdAt: new Date().toISOString(),
        confirmedAt: null,
        isPrivate: Boolean(input.isPrivate),
      };
      setState((prev) => ({
        ...prev,
        settlements: [settlement, ...prev.settlements],
        audit: [
          makeAudit({
            groupId: group.id,
            entity: "settlement",
            entityId: settlement.id,
            action: "settlement.requested",
            actorId: settlement.from,
            actorName: memberName(group.id, settlement.from),
            summary: `${memberName(group.id, settlement.from)} marked ${settlement.amount} ${settlement.currency} as paid`,
            after: {
              amount: settlement.amount,
              currency: settlement.currency,
              note: settlement.note,
            },
          }),
          ...prev.audit,
        ],
        notifications: [
          makeNotification({
            kind: "settlement.requested",
            title: `${memberName(group.id, settlement.from)} marked a settlement as paid`,
            body: `${settlement.currency} ${settlement.amount} · confirm receipt to clear it in ${group.name}.`,
            groupId: group.id,
            actorName: memberName(group.id, settlement.from),
          }),
          ...prev.notifications,
        ],
      }));
      syncCloud(async (api) => {
        await api.insertSettlement(settlement);
        void sendGroupPush(await api.currentAccessToken(), {
          groupId: settlement.groupId,
          kind: "settlement.requested",
          entityType: "settlement",
          entityId: settlement.id,
          targetUserId: settlement.to,
          settlementId: settlement.id,
        });
      });

      return { ok: true, id: settlement.id };
      }),
    [
      cloudMode,
      makeAudit,
      makeNotification,
      memberName,
      refreshFromCloud,
      state.expenses,
      state.groups,
      state.settlements,
      toast,
    ],
  );

  const confirmSettlement = useCallback(
    (id: string) => {
      const settlement = state.settlements.find((s) => s.id === id);
      if (!settlement || settlement.status !== "pending") return;
      const group = state.groups.find((g) => g.id === settlement.groupId);
      const confirmedAt = new Date().toISOString();
      const reimbursement: PersonalTxn | null =
        settlement.to === state.profile.id
          ? {
              id: cloudMode ? crypto.randomUUID() : uid("ptx"),
              type: "income",
              amount: settlement.amount,
              currency: settlement.currency,
              baseAmount: round2(settlement.amount),
              category: "settlement",
              note: `${memberName(settlement.groupId, settlement.from)} settled · ${settlement.note || "shared balance"}`,
              date: confirmedAt,
              source: "settlement",
              groupId: settlement.groupId,
              groupName: group?.name,
            }
          : null;

      setState((prev) => {
        return {
          ...prev,
          settlements: prev.settlements.map((s) =>
            s.id === id ? { ...s, status: "confirmed", confirmedAt } : s,
          ),
          personal: reimbursement ? [reimbursement, ...prev.personal] : prev.personal,
          audit: [
            makeAudit({
              groupId: settlement.groupId,
              entity: "settlement",
              entityId: id,
              action: "settlement.confirmed",
              actorId: settlement.to,
              actorName: prev.profile.name,
              summary: `${memberName(settlement.groupId, settlement.to)} confirmed receipt of ${settlement.amount} ${settlement.currency}`,
              after: { amount: settlement.amount, currency: settlement.currency },
            }),
            ...prev.audit,
          ],
          notifications: [
            makeNotification({
              kind: "settlement.confirmed",
              title: "Settlement confirmed",
              body: `${prev.profile.name} confirmed ${settlement.currency} ${settlement.amount} — the ledger is clear.`,
              groupId: settlement.groupId,
              actorName: prev.profile.name,
            }),
            ...prev.notifications,
          ],
        };
      });

      syncCloud(async (api) => {
        await api.confirmSettlementRow(id);
        if (reimbursement) {
          await api.insertPersonalTxn(reimbursement, state.profile.baseCurrency);
        }
        void sendGroupPush(await api.currentAccessToken(), {
          groupId: settlement.groupId,
          kind: "settlement.confirmed",
          entityType: "settlement",
          entityId: settlement.id,
          targetUserId: settlement.from,
        });
      });
    },
    [
      cloudMode,
      makeAudit,
      makeNotification,
      memberName,
      refreshFromCloud,
      state.fx.rates,
      state.profile.baseCurrency,
      state.profile.id,
      state.groups,
      state.settlements,
      toast,
    ],
  );

  const declineSettlement = useCallback(
    (id: string) => {
      const settlement = state.settlements.find((s) => s.id === id);
      if (!settlement || settlement.status !== "pending") return;
      setState((prev) => ({
        ...prev,
        settlements: prev.settlements.filter((s) => s.id !== id),
        audit: [
          makeAudit({
            groupId: settlement.groupId,
            entity: "settlement",
            entityId: id,
            action: "settlement.declined",
            actorId: settlement.to,
            actorName: prev.profile.name,
            summary: `${prev.profile.name} declined the settlement of ${settlement.amount} ${settlement.currency}`,
            before: { amount: settlement.amount, currency: settlement.currency },
          }),
          ...prev.audit,
        ],
      }));

      syncCloud((api) => api.declineSettlementRow(id));
    },
    [cloudMode, makeAudit, refreshFromCloud, state.settlements, toast],
  );

  const cancelSettlement = useCallback(
    (id: string) => {
      const settlement = state.settlements.find((s) => s.id === id);
      if (!settlement || settlement.status !== "pending") return;
      // Only the sender can withdraw their own request.
      if (settlement.from !== state.profile.id) return;
      setState((prev) => ({
        ...prev,
        settlements: prev.settlements.filter((s) => s.id !== id),
        audit: [
          makeAudit({
            groupId: settlement.groupId,
            entity: "settlement",
            entityId: id,
            action: "settlement.cancelled",
            actorId: prev.profile.id,
            actorName: prev.profile.name,
            summary: `${prev.profile.name} cancelled a pending settlement of ${settlement.amount} ${settlement.currency}`,
            before: { amount: settlement.amount, currency: settlement.currency },
          }),
          ...prev.audit,
        ],
      }));

      syncCloud((api) => api.cancelSettlementRow(id));
    },
    [cloudMode, makeAudit, refreshFromCloud, state.profile.id, state.settlements, toast],
  );

  /* -------------------------------- notifications ----------------------------- */
  const markNotificationsRead = useCallback(() => {
    setState((prev) => ({
      ...prev,
      notifications: prev.notifications.map((n) => ({ ...n, read: true })),
    }));
    syncCloud((api) => api.markNotificationsReadRow(), false);
  }, [syncCloud]);

  const markNotificationRead = useCallback(
    (id: string) => {
      setState((prev) => ({
        ...prev,
        notifications: prev.notifications.map((notification) =>
          notification.id === id ? { ...notification, read: true } : notification,
        ),
      }));
      syncCloud((api) => api.markNotificationReadRow(id), false);
    },
    [syncCloud],
  );

  const resetDemo = useCallback(() => {
    const demoSession = stateRef.current.session.mode === "demo";
    if (cloudMode && !demoSession) {
      // Cloud workspaces are never seeded over: sign out instead.
      void signOut();
      return;
    }
    const fresh = demoSession ? createDemoData() : createSeedData();
    setState((prev) => ({
      ...fresh,
      profile: { ...fresh.profile, onboarded: true },
      session: { signedIn: true, email: fresh.profile.email, mode: "demo" },
      preferences: prev.preferences,
      fx: prev.fx,
    }));
    setPinUnlocked(false);
  }, [cloudMode, signOut]);

  /* ------------------------------ delete account ----------------------------- */
  const deleteAccount = useCallback<MizanContextValue["deleteAccount"]>(async () => {
    if (!isCloudSessionAllowed(cloudMode, state.session.mode)) {
      const uid = state.profile.id;
      const mineGroups = state.groups.filter((group) =>
        group.members.some((member) => member.userId === uid),
      );
      if (
        state.settlements.some(
          (row) => row.status === "pending" && (row.from === uid || row.to === uid),
        )
      ) {
        return { ok: false, reason: "pending" };
      }
      for (const group of mineGroups) {
        const visible = visibleRecordsForGroup(group, state.expenses, state.settlements, uid);
        const check = openBalanceFor(uid, visible.expenses, visible.settlements);
        if (check.open) return { ok: false, reason: "balance" };
      }
      try {
        window.localStorage.removeItem(STORAGE_KEY);
        window.localStorage.removeItem(DEMO_STORAGE_KEY);
        window.localStorage.removeItem(PREFS_KEY);
        const module = await import("./biometrics");
        module.clearAllBiometrics();
      } catch {
        /* storage may be unavailable — the reset below still runs */
      }
      const fresh = createSeedData();
      setPinUnlocked(false);
      setBiometricRecord(null);
      setQuickAdd(null);
      setState((prev) => ({
        ...fresh,
        session: { signedIn: false, email: null, mode: "demo" },
        preferences: prev.preferences,
        fx: prev.fx,
      }));
      return { ok: true };
    }

    try {
      const api = await cloudApi();
      const token = await api.currentAccessToken();
      if (!token) return { ok: false, reason: "unauthorized" };
      const response = await fetch("/api/account/delete", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ confirm: "DELETE" }),
      });
      const payload = (await response.json().catch(() => ({}))) as {
        reason?: string;
        error?: string;
      };
      if (!response.ok) {
        const reason =
          payload.reason === "balance" ||
          payload.reason === "pending" ||
          payload.reason === "debts" ||
          payload.reason === "unauthorized" ||
          payload.reason === "config"
            ? payload.reason
            : "error";
        return { ok: false, reason, message: payload.error };
      }
      const module = await import("./biometrics");
      module.clearBiometric(state.profile.id);
      try {
        window.localStorage.removeItem(STORAGE_KEY);
        window.localStorage.removeItem(DEMO_STORAGE_KEY);
        window.localStorage.removeItem(LEGACY_DEMO_STORAGE_KEY);
        window.localStorage.removeItem(PREFS_KEY);
      } catch {
        /* ignore */
      }
      setBiometricRecord(null);
      try {
        await supabase().auth.signOut({ scope: "local" });
      } catch {
        /* ignore */
      }
      window.location.replace("/");
      return { ok: true };
    } catch (error) {
      return { ok: false, reason: "error", message: describeError(error) };
    }
  }, [
    cloudMode,
    signOut,
    state.profile.id,
    state.groups,
    state.expenses,
    state.settlements,
    state.session.mode,
  ]);

  const unreadCount = useMemo(
    () => state.notifications.filter((n) => !n.read).length,
    [state.notifications],
  );

  const biometric = useMemo(
    () => ({
      supported: biometricSupported,
      enabled: Boolean(biometricRecord),
      label: biometricRecord?.label ?? null,
      busy: biometricBusy,
    }),
    [biometricSupported, biometricRecord, biometricBusy],
  );

  const openQuickAdd = useCallback((preset?: QuickAddPreset) => {
    setQuickAdd(preset ?? { tab: "expense" });
  }, []);

  const closeQuickAdd = useCallback(() => setQuickAdd(null), []);

  // Each slice gets its own memoized value, so a data refresh cannot re-render
  // a component that only listens for toasts, modals or the PIN gate.
  const dataValue = useMemo<MizanDataValue>(
    () => ({
      state,
      hydrated,
      locale,
      dir,
      cloudMode,
      directory,
      unreadCount,
      hasMore,
      groupBalances,
      personalBalance,
      convert: convertMoney,
    }),
    [
      state,
      hydrated,
      locale,
      dir,
      cloudMode,
      directory,
      unreadCount,
      hasMore,
      groupBalances,
      personalBalance,
      convertMoney,
    ],
  );

  const uiValue = useMemo<MizanUiValue>(
    () => ({
      t,
      toasts,
      quickAdd,
      notificationsOpen,
      pinUnlocked,
      toast,
      openQuickAdd,
      closeQuickAdd,
      setNotificationsOpen,
      authBusy,
      biometric,
      registerBiometric,
      removeBiometric,
      unlockWithBiometric,
      lockWallet,
      unlockPin,
      setPin,
      syncIssue,
      retrySync,
      dismissSyncIssue,
    }),
    [
      t,
      toasts,
      quickAdd,
      notificationsOpen,
      pinUnlocked,
      toast,
      openQuickAdd,
      closeQuickAdd,
      authBusy,
      biometric,
      registerBiometric,
      removeBiometric,
      unlockWithBiometric,
      lockWallet,
      unlockPin,
      setPin,
      syncIssue,
      retrySync,
      dismissSyncIssue,
    ],
  );

  const latestActions = useMemo<MizanActionsValue>(
    () => ({
      signIn,
      signUp,
      signOut,
      enterDemo,
      exitDemo,
      forgotPin,
      completeOnboarding,
      updateProfile,
      setLocale,
      setTheme,
      setNotificationsEnabled,
      setBaseCurrency,
      deleteAccount,
      addPersonalTxn,
      addExpense,
      updateExpense,
      createGroup,
      joinGroup,
      inviteMember,
      setMemberStatus,
      removeMember,
      setReceiptPolicy,
      setPublicBalances,
      updateGroupDetails,
      setMemberRole,
      deleteGroup,
      requestSettlement,
      confirmSettlement,
      declineSettlement,
      cancelSettlement,
      markNotificationsRead,
      markNotificationRead,
      resetDemo,
      loadMore,
    }),
    [
      signIn,
      signUp,
      signOut,
      enterDemo,
      exitDemo,
      forgotPin,
      completeOnboarding,
      updateProfile,
      setLocale,
      setTheme,
      setNotificationsEnabled,
      setBaseCurrency,
      deleteAccount,
      addPersonalTxn,
      addExpense,
      updateExpense,
      createGroup,
      joinGroup,
      inviteMember,
      setMemberStatus,
      removeMember,
      setReceiptPolicy,
      setPublicBalances,
      updateGroupDetails,
      setMemberRole,
      deleteGroup,
      requestSettlement,
      confirmSettlement,
      declineSettlement,
      cancelSettlement,
      markNotificationsRead,
      markNotificationRead,
      resetDemo,
      loadMore,
    ],
  );

  // Actions always read the newest callbacks, but their identities never change.
  // A workspace refresh therefore cannot re-render an action-only component.
  const actionsRef = useRef<MizanActionsValue | null>(null);
  actionsRef.current = latestActions;
  const actionsValue = useMemo<MizanActionsValue>(() => {
    const read = (key: string) =>
      (...args: unknown[]) =>
        (actionsRef.current as unknown as Record<string, (...a: unknown[]) => unknown>)[key](
          ...args,
        );
    const stable: Record<string, unknown> = {};
    for (const key of Object.keys(latestActions)) stable[key] = read(key);
    return stable as unknown as MizanActionsValue;
  }, []);

  return (
    <DataContext.Provider value={dataValue}>
      <UiContext.Provider value={uiValue}>
        <ActionsContext.Provider value={actionsValue}>{children}</ActionsContext.Provider>
      </UiContext.Provider>
    </DataContext.Provider>
  );
}

/** Personal-wallet mirror for the payer's own share of a shared bill. */
function buildPersonalMirror(
  prev: MizanState,
  expense: Expense,
  existingId: string | null,
): PersonalTxn | null {
  if (!expense.deductPersonal) return null;
  if (expense.paidBy !== prev.profile.id) return null;
  const myShare = expense.shares.find((s) => s.userId === prev.profile.id);
  if (!myShare) return null;
  const group = prev.groups.find((g) => g.id === expense.groupId);

  return {
    id: uid("ptx"),
    type: "expense",
    amount: myShare.amount,
    currency: expense.currency,
    baseAmount: round2(myShare.amount),
    category: expense.category,
    note: `Your share · ${expense.title}`,
    date: expense.date,
    source: "group-sync",
    groupId: expense.groupId,
    groupName: group?.name,
    groupExpenseId: expense.id,
  };
}

/** Narrow hook: the workspace data a page renders. */
export function useMizanData(): MizanDataValue {
  const ctx = useContext(DataContext);
  if (!ctx) throw new Error("useMizanData must be used inside <MizanProvider>");
  return ctx;
}

/** Narrow hook: local UI state (toasts, modals, PIN gate, language). */
export function useMizanUi(): MizanUiValue {
  const ctx = useContext(UiContext);
  if (!ctx) throw new Error("useMizanUi must be used inside <MizanProvider>");
  return ctx;
}

/** Narrow hook: the write actions. Stable between data refreshes. */
export function useMizanActions(): MizanActionsValue {
  const ctx = useContext(ActionsContext);
  if (!ctx) throw new Error("useMizanActions must be used inside <MizanProvider>");
  return ctx;
}

/**
 * Convenience hook for pages that read data and call actions. Prefer the three
 * narrow hooks in small components so a refresh does not re-render them.
 */
export function useMizan(): MizanContextValue {
  const data = useContext(DataContext);
  const ui = useContext(UiContext);
  const actions = useContext(ActionsContext);
  const combined = useMemo(
    () => (data && ui && actions ? { ...data, ...ui, ...actions } : null),
    [data, ui, actions],
  );
  if (!combined) throw new Error("useMizan must be used inside <MizanProvider>");
  return combined;
}

/** Convenience wrapper for pages that need the budget list. */
export function useBudgets(): Budget[] {
  const { state } = useMizanData();
  return state.budgets;
}

export { ME };
