"use client";

import type { AuthChangeEvent, Session, SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "./client";
import { RECEIPTS_BUCKET } from "./config";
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
  Group,
  GroupMember,
  NotificationKind,
  PersonalTxn,
  PlanTier,
  Profile,
  ReceiptPolicy,
  Settlement,
  SettlementStatus,
} from "../types";
import type { MizanData } from "../seed";

export class CloudError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CloudError";
  }
}

const fail = (error: { message: string } | null, context: string): never => {
  throw new CloudError(`${context}: ${error?.message ?? "unknown error"}`);
};

const noon = (date: string): string => new Date(`${date.slice(0, 10)}T12:00:00`).toISOString();

/* ----------------------------------- rows ---------------------------------- */

interface ProfileRow {
  id: string;
  username: string;
  display_name: string;
  avatar_url: string | null;
  avatar_tone: string;
  base_currency: CurrencyCode;
  pin_enabled: boolean;
  onboarded: boolean;
  created_at: string;
  plan?: PlanTier | null;
  plan_expires_at?: string | null;
  is_plus?: boolean | null;
  email?: string | null;
}

interface MemberRow {
  user_id: string;
  role: "admin" | "member";
  status: "active" | "paused";
  joined_at: string;
  profiles: {
    username: string;
    display_name: string;
    avatar_url: string | null;
    avatar_tone: string;
  } | null;
}

interface GroupRow {
  id: string;
  name: string;
  description: string;
  emoji: string;
  currency: CurrencyCode;
  receipt_policy: ReceiptPolicy;
  public_balances?: boolean | null;
  invite_code: string;
  created_at: string;
  created_by?: string | null;
  group_members: MemberRow[];
}

interface ShareRow {
  user_id: string;
  amount: number | string;
  share_count?: number | null;
}

interface ExpenseRow {
  id: string;
  group_id: string;
  title: string;
  description: string;
  category: CategoryId;
  amount: number | string;
  currency: CurrencyCode;
  paid_by: string;
  participants: string[];
  rounding_delta: number | string;
  receipt_path: string | null;
  receipt_name: string | null;
  deduct_personal: boolean;
  expense_date: string;
  created_at: string;
  created_by: string;
  edited_at: string | null;
  edit_count: number;
  is_private?: boolean | null;
  share_mode?: "equal" | "shares" | "exact" | null;
  share_note?: string | null;
  share_input?: Record<string, number> | null;
  expense_shares: ShareRow[] | null;
}

export interface SettlementRow {
  id: string;
  group_id: string;
  from_user: string;
  to_user: string;
  amount: number | string;
  currency: CurrencyCode;
  status: SettlementStatus;
  note: string;
  created_at: string;
  confirmed_at: string | null;
  is_private?: boolean | null;
}

export interface PersonalRow {
  id: string;
  type: "income" | "expense";
  amount: number | string;
  currency: CurrencyCode;
  base_amount: number | string;
  base_currency: CurrencyCode;
  category: CategoryId;
  note: string;
  txn_date: string;
  source: "manual" | "group-sync" | "settlement";
  group_id: string | null;
  group_expense_id: string | null;
}

interface BudgetRow {
  category: CategoryId;
  monthly_limit: number | string;
}

export interface NotificationRow {
  id: string;
  kind: string;
  title: string;
  body: string;
  created_at: string;
  read_at: string | null;
  group_id: string | null;
}

export interface AuditRow {
  id: string;
  group_id: string;
  entity: AuditEntity;
  entity_id: string;
  action: AuditAction;
  actor_id: string;
  actor_name: string;
  summary: string;
  before_state: unknown;
  after_state: unknown;
  created_at: string;
}

const num = (value: number | string | null | undefined): number => Number(value ?? 0);

const jsonText = (value: unknown): string | null =>
  value === null || value === undefined ? null : JSON.stringify(value);

/* ---------------------------------- auth ---------------------------------- */

export interface CloudSessionUser {
  id: string;
  email: string | null;
}

export async function currentUser(): Promise<CloudSessionUser | null> {
  const { data } = await supabase().auth.getUser();
  const user = data.user;
  return user ? { id: user.id, email: user.email ?? null } : null;
}

export async function signInCloud(email: string, password: string): Promise<void> {
  const { error } = await supabase().auth.signInWithPassword({ email, password });
  if (error) fail(error, "Could not sign in");
}

export interface SignUpInput {
  email: string;
  password: string;
  name: string;
  username: string;
}

/**
 * Returns `true` when Supabase requires email confirmation before a session
 * exists, so the UI can explain why nothing was loaded yet.
 */
export async function signUpCloud(input: SignUpInput): Promise<boolean> {
  const { data, error } = await supabase().auth.signUp({
    email: input.email,
    password: input.password,
    options: {
      data: { display_name: input.name, username: input.username },
    },
  });
  if (error) fail(error, "Could not create the account");
  return Boolean(data.user && !data.session);
}

/** Access token for server routes that must verify the caller (account deletion). */
export async function currentAccessToken(): Promise<string | null> {
  const { data } = await supabase().auth.getSession();
  return data.session?.access_token ?? null;
}

export async function signOutCloud(): Promise<void> {
  await supabase().auth.signOut();
}

export function onAuthChange(handler: (signedIn: boolean) => void): () => void {
  const { data } = supabase().auth.onAuthStateChange((event: AuthChangeEvent, session: Session | null) => {
    if (event === "SIGNED_OUT") handler(false);
    else if (session) handler(true);
  });
  return () => data.subscription.unsubscribe();
}

/* -------------------------------- workspace ------------------------------- */

export const WORKSPACE_PAGE_SIZE = 60;

export interface WorkspaceLimits {
  expenses: number;
  audit: number;
}

export const DEFAULT_LIMITS: WorkspaceLimits = {
  expenses: WORKSPACE_PAGE_SIZE,
  audit: WORKSPACE_PAGE_SIZE,
};

export interface WorkspaceResult {
  data: MizanData;
  directory: DirectoryUser[];
  /** Older rows exist on the server; `loadWorkspace(limits + page)` fetches them. */
  hasMore: { expenses: boolean; audit: boolean };
}

/** Signed receipt links are reused across refreshes until they near expiry. */
const RECEIPT_URL_TTL_MS = 55 * 60 * 1000;
const RECEIPT_BATCH = 100;
const receiptUrlCache = new Map<string, { url: string; expiresAt: number }>();

/** Clears the in-memory receipt cache (sign-out / account switch). */
export function clearReceiptCache(): void {
  receiptUrlCache.clear();
}

export async function signedReceipts(paths: string[]): Promise<Record<string, string>> {
  const unique = Array.from(new Set(paths.filter((path): path is string => Boolean(path))));
  if (unique.length === 0) return {};

  const now = Date.now();
  const urls: Record<string, string> = {};
  const stale: string[] = [];
  for (const path of unique) {
    const cached = receiptUrlCache.get(path);
    if (cached && cached.expiresAt > now + 60_000) urls[path] = cached.url;
    else stale.push(path);
  }

  for (let index = 0; index < stale.length; index += RECEIPT_BATCH) {
    const batch = stale.slice(index, index + RECEIPT_BATCH);
    const { data, error } = await supabase()
      .storage.from(RECEIPTS_BUCKET)
      .createSignedUrls(batch, 60 * 60);
    if (error) continue;
    for (const item of data ?? []) {
      if (!item.path || !item.signedUrl) continue;
      urls[item.path] = item.signedUrl;
      receiptUrlCache.set(item.path, { url: item.signedUrl, expiresAt: now + RECEIPT_URL_TTL_MS });
    }
  }

  return urls;
}

/* ------------------------------ row → app model ---------------------------- */

function mapGroupRow(row: GroupRow): Group {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    emoji: row.emoji,
    currency: row.currency,
    receiptPolicy: row.receipt_policy,
    publicBalances: Boolean(row.public_balances),
    inviteCode: row.invite_code,
    createdAt: row.created_at,
    createdBy: row.created_by ?? undefined,
    members: (row.group_members ?? []).map<GroupMember>((member) => ({
      userId: member.user_id,
      name: member.profiles?.display_name ?? "Member",
      username: member.profiles?.username ?? "",
      role: member.role,
      status: member.status,
      avatarUrl: member.profiles?.avatar_url ?? null,
      avatarTone: member.profiles?.avatar_tone ?? "jade",
      joinedAt: member.joined_at,
    })),
  };
}

function mapExpenseRow(row: ExpenseRow, receiptUrl: string | null): Expense {
  return {
    id: row.id,
    groupId: row.group_id,
    title: row.title,
    description: row.description,
    category: row.category,
    amount: num(row.amount),
    currency: row.currency,
    paidBy: row.paid_by,
    participants: row.participants ?? [],
    shares: (row.expense_shares ?? []).map((share) => ({
      userId: share.user_id,
      amount: num(share.amount),
      ...(share.share_count !== undefined && share.share_count !== null
        ? { shareCount: Number(share.share_count) }
        : {}),
    })),
    roundingDelta: num(row.rounding_delta),
    date: noon(row.expense_date),
    createdAt: row.created_at,
    receiptName: row.receipt_name,
    receiptUrl,
    receiptPath: row.receipt_path,
    createdBy: row.created_by,
    editedAt: row.edited_at,
    editCount: row.edit_count ?? 0,
    deductPersonal: row.deduct_personal,
    isPrivate: Boolean(row.is_private),
    shareMode: row.share_mode === "shares" || row.share_mode === "exact" ? row.share_mode : "equal",
    shareNote: row.share_note ?? null,
    shareInput: row.share_input ?? null,
  };
}

export function mapSettlementRow(row: SettlementRow): Settlement {
  return {
    id: row.id,
    groupId: row.group_id,
    from: row.from_user,
    to: row.to_user,
    amount: num(row.amount),
    currency: row.currency,
    status: row.status,
    note: row.note,
    createdAt: row.created_at,
    confirmedAt: row.confirmed_at,
    isPrivate: Boolean(row.is_private),
  };
}

export function mapPersonalRow(row: PersonalRow, groupName?: string): PersonalTxn {
  return {
    id: row.id,
    type: row.type,
    amount: num(row.amount),
    currency: row.currency,
    baseAmount: num(row.base_amount),
    category: row.category,
    note: row.note,
    date: noon(row.txn_date),
    source: row.source,
    groupId: row.group_id ?? undefined,
    groupName: row.group_id ? groupName : undefined,
    groupExpenseId: row.group_expense_id ?? undefined,
  };
}

export function mapNotificationRow(row: NotificationRow): AppNotification {
  return {
    id: row.id,
    kind: (row.kind as NotificationKind) ?? "system",
    title: row.title,
    body: row.body,
    at: row.created_at,
    read: Boolean(row.read_at),
    groupId: row.group_id ?? undefined,
  };
}

export function mapAuditRow(row: AuditRow): AuditEntry {
  return {
    id: row.id,
    groupId: row.group_id,
    entity: row.entity,
    entityId: row.entity_id,
    action: row.action,
    actorId: row.actor_id,
    actorName: row.actor_name,
    at: row.created_at,
    summary: row.summary,
    before: jsonText(row.before_state),
    after: jsonText(row.after_state),
  };
}

interface WorkspacePayload {
  profile: ProfileRow | null;
  groups: GroupRow[] | null;
  expenses: ExpenseRow[] | null;
  settlements: SettlementRow[] | null;
  personal: PersonalRow[] | null;
  budgets: BudgetRow[] | null;
  notifications: NotificationRow[] | null;
  audit: AuditRow[] | null;
  directory: Array<{
    id: string;
    username: string;
    display_name: string;
    avatar_tone: string;
    base_currency: CurrencyCode | null;
  }> | null;
  has_more?: { expenses?: boolean; audit?: boolean } | null;
}

async function assembleWorkspace(
  payload: WorkspacePayload,
  email: string | null,
): Promise<WorkspaceResult> {
  const profile = payload.profile;
  if (!profile) throw new CloudError("Your profile has no preferences yet — finish onboarding.");

  const groups = (payload.groups ?? []).map(mapGroupRow);
  const groupName = new Map(groups.map((group) => [group.id, group.name]));

  const expenseRows = payload.expenses ?? [];
  const receipts = await signedReceipts(
    expenseRows.map((row) => row.receipt_path).filter((path): path is string => Boolean(path)),
  );
  const expenses = expenseRows.map((row) =>
    mapExpenseRow(row, row.receipt_path ? receipts[row.receipt_path] ?? null : null),
  );

  const settlements = (payload.settlements ?? [])
    .filter((row) => row.status !== "declined")
    .map(mapSettlementRow);

  const personal = (payload.personal ?? []).map((row) =>
    mapPersonalRow(row, row.group_id ? groupName.get(row.group_id) : undefined),
  );

  const budgets: Budget[] = (payload.budgets ?? []).map((row) => ({
    category: row.category,
    limit: num(row.monthly_limit),
  }));

  const notifications = (payload.notifications ?? []).map(mapNotificationRow);
  const audit = (payload.audit ?? []).map(mapAuditRow);

  const directory: DirectoryUser[] = (payload.directory ?? []).map((row) => ({
    id: row.id,
    name: row.display_name,
    username: row.username,
    avatarTone: row.avatar_tone ?? "jade",
    baseCurrency: row.base_currency ?? "EGP",
    hint: `@${row.username}`,
  }));

  const profileOut: Profile = {
    id: profile.id,
    name: profile.display_name,
    username: profile.username,
    email: profile.email ?? email ?? "",
    avatarUrl: profile.avatar_url,
    avatarTone: profile.avatar_tone,
    baseCurrency: profile.base_currency,
    // The server verifies the PIN; the client only needs to know one is set.
    pin: profile.pin_enabled ? "scrypt:server" : null,
    pinEnabled: profile.pin_enabled,
    onboarded: profile.onboarded,
    plan: profile.plan === "plus" ? "plus" : "free",
    planExpiresAt: profile.plan_expires_at ?? null,
    createdAt: profile.created_at,
  };

  return {
    data: { profile: profileOut, groups, expenses, settlements, audit, personal, budgets, notifications },
    directory,
    hasMore: {
      expenses: Boolean(payload.has_more?.expenses),
      audit: Boolean(payload.has_more?.audit),
    },
  };
}

/** Fallback for projects that have not run `supabase/p0_migrations.sql` yet. */
async function fetchWorkspaceLegacy(
  client: SupabaseClient,
  email: string | null,
  limits: WorkspaceLimits,
): Promise<WorkspaceResult> {
  const profileRes = await client.rpc("my_profile");
  if (profileRes.error) fail(profileRes.error, "Could not load your profile");
  const profile = (Array.isArray(profileRes.data) ? profileRes.data[0] : profileRes.data) as
    | ProfileRow
    | undefined;
  if (!profile) throw new CloudError("Your profile has no preferences yet — finish onboarding.");

  const [groupsRes, expensesRes, settlementsRes, personalRes, budgetsRes, notesRes, auditRes, directoryRes] =
    await Promise.all([
      client
        .from("groups")
        .select(
          "id,name,description,emoji,currency,receipt_policy,public_balances,invite_code,created_at," +
            "group_members(user_id,role,status,joined_at,profiles(username,display_name,avatar_url,avatar_tone))",
        )
        .order("created_at", { ascending: true }),
      client
        .from("expenses")
        .select(
          "id,group_id,title,description,category,amount,currency,paid_by,participants,rounding_delta," +
            "receipt_path,receipt_name,deduct_personal,expense_date,created_at,created_by,edited_at,edit_count," +
            "is_private,share_mode,share_note,share_input,expense_shares(user_id,amount,share_count)",
        )
        .order("expense_date", { ascending: false })
        .limit(limits.expenses),
      client.from("settlements").select("*").order("created_at", { ascending: false }).limit(200),
      client.from("personal_transactions").select("*").order("txn_date", { ascending: false }).limit(200),
      client.from("budgets").select("category,monthly_limit"),
      client.from("notifications").select("*").order("created_at", { ascending: false }).limit(60),
      client.from("audit_logs").select("*").order("created_at", { ascending: false }).limit(limits.audit),
      client.rpc("search_profiles", { p_query: "" }),
    ]);

  if (groupsRes.error) fail(groupsRes.error, "Could not load spaces");
  if (expensesRes.error) fail(expensesRes.error, "Could not load bills");
  if (settlementsRes.error) fail(settlementsRes.error, "Could not load settlements");
  if (personalRes.error) fail(personalRes.error, "Could not load your wallet");
  if (budgetsRes.error) fail(budgetsRes.error, "Could not load budgets");
  if (notesRes.error) fail(notesRes.error, "Could not load notifications");
  if (auditRes.error) fail(auditRes.error, "Could not load the audit trail");

  return assembleWorkspace(
    {
      profile,
      groups: (groupsRes.data ?? []) as unknown as GroupRow[],
      expenses: (expensesRes.data ?? []) as unknown as ExpenseRow[],
      settlements: (settlementsRes.data ?? []) as unknown as SettlementRow[],
      personal: (personalRes.data ?? []) as unknown as PersonalRow[],
      budgets: (budgetsRes.data ?? []) as unknown as BudgetRow[],
      notifications: (notesRes.data ?? []) as unknown as NotificationRow[],
      audit: (auditRes.data ?? []) as unknown as AuditRow[],
      directory: (directoryRes.data ?? []) as WorkspacePayload["directory"],
      has_more: null,
    },
    email,
  );
}

/**
 * Loads the whole workspace in one request. `get_workspace` returns profile,
 * spaces, bills (bounded), settlements, wallet, budgets, notifications, the
 * audit trail and the people directory inside a single JSON payload, so a
 * cloud sign-in no longer makes nine round trips.
 */
export async function fetchWorkspace(
  limits: WorkspaceLimits = DEFAULT_LIMITS,
): Promise<WorkspaceResult> {
  const client = supabase();
  const session = await currentUser();
  if (!session) throw new CloudError("Sign in to load your workspace.");

  const bounded: WorkspaceLimits = {
    expenses: Math.min(500, Math.max(1, Math.trunc(limits.expenses))),
    audit: Math.min(500, Math.max(1, Math.trunc(limits.audit))),
  };

  const { data, error } = await client.rpc("get_workspace", {
    p_expense_limit: bounded.expenses,
    p_audit_limit: bounded.audit,
  });

  if (!error && data) {
    return assembleWorkspace(data as WorkspacePayload, session.email);
  }

  // The RPC is missing (migration not applied): fall back to the old queries.
  return fetchWorkspaceLegacy(client, session.email, bounded);
}

/* --------------------------------- writes --------------------------------- */

export interface ProfilePatch {
  name?: string;
  username?: string;
  email?: string;
  avatarUrl?: string | null;
  avatarTone?: string;
  baseCurrency?: CurrencyCode;
  onboarded?: boolean;
}

export async function saveProfile(patch: ProfilePatch): Promise<void> {
  const row: Record<string, unknown> = {};
  if (patch.name !== undefined) row.display_name = patch.name;
  if (patch.username !== undefined) row.username = patch.username;
  if (patch.avatarUrl !== undefined) row.avatar_url = patch.avatarUrl;
  if (patch.avatarTone !== undefined) row.avatar_tone = patch.avatarTone;
  if (patch.baseCurrency !== undefined) row.base_currency = patch.baseCurrency;
  if (patch.onboarded !== undefined) row.onboarded = patch.onboarded;
  if (Object.keys(row).length > 0) {
    const { error } = await supabase()
      .from("profiles")
      .update(row)
      .eq("id", (await currentUser())?.id);
    if (error) fail(error, "Could not save your profile");
  }

  if (patch.email) {
    // GoTrue sends a confirmation link before the address actually changes.
    const { error } = await supabase().auth.updateUser({ email: patch.email });
    if (error) fail(error, "Could not update your email");
  }
}

export async function insertPersonalTxn(txn: PersonalTxn, baseCurrency: CurrencyCode): Promise<void> {
  const { error } = await supabase().from("personal_transactions").insert({
    id: txn.id,
    type: txn.type,
    amount: txn.amount,
    currency: txn.currency,
    base_amount: txn.baseAmount,
    base_currency: baseCurrency,
    category: txn.category,
    note: txn.note,
    txn_date: txn.date.slice(0, 10),
    source: txn.source,
    group_id: txn.groupId ?? null,
    group_expense_id: txn.groupExpenseId ?? null,
  });
  if (error) fail(error, "Could not save the transaction");
}

export interface ExpenseWrite {
  id: string;
  groupId: string;
  title: string;
  description: string;
  category: CategoryId;
  amount: number;
  paidBy: string;
  participants: string[];
  date: string;
  receiptName: string | null;
  receiptPath: string | null;
  deductPersonal: boolean;
  isPrivate?: boolean;
  shareMode?: "equal" | "shares" | "exact";
  shareNote?: string | null;
  shareInput?: Record<string, number> | null;
}

export async function uploadReceipt(file: File, groupId: string, expenseId: string): Promise<string> {
  const safe = file.name.replace(/[^\w.\-]+/g, "-").slice(-80) || "receipt";
  const path = `${groupId}/${expenseId}/${Date.now()}-${safe}`;
  const { error } = await supabase()
    .storage.from(RECEIPTS_BUCKET)
    .upload(path, file, { upsert: true, contentType: file.type || undefined });
  if (error) fail(error, "Could not upload the receipt");
  receiptUrlCache.delete(path);
  return path;
}

export async function insertExpense(write: ExpenseWrite): Promise<void> {
  const me = await currentUser();
  if (!me) throw new CloudError("Sign in again to log a bill.");
  const { error } = await supabase().from("expenses").insert({
    id: write.id,
    group_id: write.groupId,
    title: write.title,
    description: write.description,
    category: write.category,
    amount: write.amount,
    paid_by: write.paidBy,
    participants: write.participants,
    receipt_path: write.receiptPath,
    receipt_name: write.receiptName,
    deduct_personal: write.deductPersonal,
    expense_date: write.date.slice(0, 10),
    created_by: me.id,
    is_private: Boolean(write.isPrivate),
    share_mode: write.shareMode ?? "equal",
    share_note: write.shareNote?.trim() || null,
    share_input: write.shareMode && write.shareMode !== "equal" ? write.shareInput ?? null : null,
  });
  if (error) {
    if (error.message.includes("MZN_INVALID_SHARES")) throw new CloudError("MZN_INVALID_SHARES");
    fail(error, "Could not save the bill");
  }
}

export async function updateExpenseRow(id: string, write: Omit<ExpenseWrite, "id">): Promise<void> {
  const { error } = await supabase()
    .from("expenses")
    .update({
      title: write.title,
      description: write.description,
      category: write.category,
      amount: write.amount,
      paid_by: write.paidBy,
      participants: write.participants,
      receipt_path: write.receiptPath,
      receipt_name: write.receiptName,
      deduct_personal: write.deductPersonal,
      expense_date: write.date.slice(0, 10),
      is_private: Boolean(write.isPrivate),
      share_mode: write.shareMode ?? "equal",
      share_note: write.shareNote?.trim() || null,
      share_input: write.shareMode && write.shareMode !== "equal" ? write.shareInput ?? null : null,
    })
    .eq("id", id);
  if (error) {
    if (error.message.includes("MZN_INVALID_SHARES")) throw new CloudError("MZN_INVALID_SHARES");
    fail(error, "Could not save your changes");
  }
}

export async function saveMirror(
  txn: PersonalTxn | null,
  baseCurrency: CurrencyCode,
  groupExpenseId: string,
): Promise<void> {
  const me = await currentUser();
  if (!me) return;
  const client = supabase();
  const { error: deleteError } = await client
    .from("personal_transactions")
    .delete()
    .eq("user_id", me.id)
    .eq("group_expense_id", groupExpenseId);
  if (deleteError) fail(deleteError, "Could not update the wallet mirror");
  if (!txn) return;
  await insertPersonalTxn({ ...txn, groupExpenseId }, baseCurrency);
}

export async function createSpace(input: {
  name: string;
  emoji: string;
  currency: CurrencyCode;
  receiptPolicy: ReceiptPolicy;
  description: string;
}): Promise<string> {
  const { data, error } = await supabase().rpc("create_space", {
    p_name: input.name,
    p_currency: input.currency,
    p_receipt_policy: input.receiptPolicy,
    p_emoji: input.emoji,
    p_description: input.description,
  });
  if (error) {
    if (error.message.includes("MZN_PLAN_LIMIT")) throw new CloudError("MZN_PLAN_LIMIT");
    fail(error, "Could not create the space");
  }
  if (!data) throw new CloudError("The space was created but its id came back empty.");
  return data as string;
}

/* ---------------------------- manual plan upgrades --------------------------- */

export interface UpgradeRequestInput {
  method: "mtn_momo" | "local_transfer" | "whatsapp";
  referenceCode?: string | null;
  note?: string | null;
}

export interface UpgradeRequestRow {
  id: string;
  method: string;
  reference_code: string | null;
  note: string | null;
  status: "pending" | "approved" | "rejected";
  created_at: string;
}

/** Inserts the caller's own pending manual activation request. */
export async function submitUpgradeRequest(input: UpgradeRequestInput): Promise<void> {
  const me = await currentUser();
  if (!me) throw new CloudError("Sign in again to submit an upgrade request.");
  const reference = input.referenceCode?.trim() || null;
  const note = input.note?.trim() || null;
  const { error } = await supabase().from("upgrade_requests").insert({
    user_id: me.id,
    method: input.method,
    reference_code: reference,
    note,
    status: "pending",
  });
  if (error) fail(error, "Could not submit the upgrade request");
}

/** The caller's own upgrade requests, newest first (RLS scoped). */
export async function fetchMyUpgradeRequests(): Promise<UpgradeRequestRow[]> {
  const me = await currentUser();
  if (!me) return [];
  const { data, error } = await supabase()
    .from("upgrade_requests")
    .select("id,method,reference_code,note,status,created_at")
    .eq("user_id", me.id)
    .order("created_at", { ascending: false })
    .limit(10);
  if (error) return [];
  return (data ?? []) as UpgradeRequestRow[];
}

export async function joinSpace(code: string): Promise<string> {
  const { data, error } = await supabase().rpc("join_group_by_code", { p_code: code });
  if (error) {
    if (error.message.toLowerCase().includes("invalid invite")) {
      throw new CloudError("invalid-code");
    }
    if (error.message.toLowerCase().includes("duplicate")) {
      throw new CloudError("already-member");
    }
    fail(error, "Could not join the space");
  }
  return data as string;
}

export async function addMember(groupId: string, userId: string): Promise<void> {
  const { error } = await supabase()
    .from("group_members")
    .insert({ group_id: groupId, user_id: userId, role: "member", status: "active" });
  if (error) fail(error, "Could not add that member");
}

export async function setMemberStatusRow(
  groupId: string,
  userId: string,
  status: "active" | "paused",
): Promise<void> {
  const { error } = await supabase()
    .from("group_members")
    .update({ status })
    .eq("group_id", groupId)
    .eq("user_id", userId);
  if (error) fail(error, "Could not update the member");
}

export async function removeMemberRow(groupId: string, userId: string): Promise<void> {
  const { error } = await supabase()
    .from("group_members")
    .delete()
    .eq("group_id", groupId)
    .eq("user_id", userId);
  if (error) fail(error, "Could not remove the member");
}

export interface GroupSettingsPatch {
  name?: string;
  emoji?: string;
  description?: string;
}

/** RPC `update_group_settings` — the database rejects non-admins. */
export async function updateGroupSettingsRow(
  groupId: string,
  patch: GroupSettingsPatch,
): Promise<void> {
  const { error } = await supabase().rpc("update_group_settings", {
    p_group: groupId,
    p_name: patch.name ?? null,
    p_emoji: patch.emoji ?? null,
    p_description: patch.description ?? null,
  });
  if (error) fail(error, "Could not save the space settings");
}

/** RPC `set_group_member_role` — admins promote/demote; the last admin is protected. */
export async function setMemberRoleRow(
  groupId: string,
  userId: string,
  role: "admin" | "member",
): Promise<void> {
  const { error } = await supabase().rpc("set_group_member_role", {
    p_group: groupId,
    p_user: userId,
    p_role: role,
  });
  if (error) {
    if (error.message.includes("MZN_LAST_ADMIN")) throw new CloudError("last-admin");
    fail(error, "Could not change that member's role");
  }
}

/** RPC `delete_group` — admins only, and only when every net balance is zero. */
export async function deleteGroupRow(groupId: string): Promise<void> {
  const { error } = await supabase().rpc("delete_group", { p_group: groupId });
  if (error) {
    if (error.message.includes("MZN_UNSETTLED_BALANCES")) throw new CloudError("unsettled-balances");
    if (error.message.includes("MZN_PENDING_SETTLEMENTS")) throw new CloudError("pending-settlements");
    if (error.message.includes("MZN_FORBIDDEN")) throw new CloudError("not-admin");
    fail(error, "Could not delete the space");
  }
}

export async function setReceiptPolicyRow(groupId: string, policy: ReceiptPolicy): Promise<void> {
  const { error } = await supabase()
    .from("groups")
    .update({ receipt_policy: policy })
    .eq("id", groupId);
  if (error) fail(error, "Could not change the receipt policy");
}

export async function setPublicBalancesRow(groupId: string, enabled: boolean): Promise<void> {
  const { error } = await supabase()
    .from("groups")
    .update({ public_balances: enabled })
    .eq("id", groupId);
  if (error) fail(error, "Could not change who sees the ledger");
}

export async function insertSettlement(settlement: Settlement): Promise<void> {
  const { error } = await supabase().from("settlements").insert({
    id: settlement.id,
    group_id: settlement.groupId,
    from_user: settlement.from,
    to_user: settlement.to,
    amount: settlement.amount,
    currency: settlement.currency,
    status: "pending",
    note: settlement.note,
    is_private: Boolean(settlement.isPrivate),
  });
  if (error) {
    if (error.message.includes("MZN_SETTLEMENT_OVERPAY")) {
      throw new CloudError(
        "Amount is more than the remaining balance. / المبلغ أكبر من الرصيد المتبقي.",
      );
    }
    fail(error, "Could not mark the settlement as paid");
  }
}

export async function confirmSettlementRow(id: string): Promise<void> {
  const { error } = await supabase().from("settlements").update({ status: "confirmed" }).eq("id", id);
  if (error) fail(error, "Could not confirm the settlement");
}

export async function declineSettlementRow(id: string): Promise<void> {
  const { error } = await supabase().from("settlements").update({ status: "declined" }).eq("id", id);
  if (error) fail(error, "Could not decline the settlement");
}

/** The sender withdraws a pending request; the row is kept in the audit trail. */
export async function cancelSettlementRow(id: string): Promise<void> {
  const { error } = await supabase().from("settlements").update({ status: "declined" }).eq("id", id);
  if (error) fail(error, "Could not cancel the settlement request");
}

export async function markNotificationsReadRow(): Promise<void> {
  const me = await currentUser();
  if (!me) return;
  const { error } = await supabase()
    .from("notifications")
    .update({ read_at: new Date().toISOString() })
    .eq("user_id", me.id)
    .is("read_at", null);
  if (error) fail(error, "Could not mark notifications read");
}

export async function markNotificationReadRow(id: string): Promise<void> {
  const { error } = await supabase()
    .from("notifications")
    .update({ read_at: new Date().toISOString() })
    .eq("id", id);
  if (error) fail(error, "Could not mark the notification read");
}

/* --------------------------------- web push -------------------------------- */

export interface PushSubscriptionInput {
  endpoint: string;
  p256dh: string;
  auth: string;
  locale: "en" | "ar";
  userAgent: string;
}

/** One row per device. Endpoint is unique, so a re-subscribe updates the row. */
export async function savePushSubscription(input: PushSubscriptionInput): Promise<void> {
  const me = await currentUser();
  if (!me) throw new CloudError("Sign in again to enable phone notifications.");
  const { error } = await supabase()
    .from("push_subscriptions")
    .upsert(
      {
        user_id: me.id,
        endpoint: input.endpoint,
        p256dh: input.p256dh,
        auth: input.auth,
        locale: input.locale,
        user_agent: input.userAgent,
      },
      { onConflict: "endpoint" },
    );
  if (error) fail(error, "Could not save this device for notifications");
}

export async function removePushSubscription(endpoint: string): Promise<void> {
  const { error } = await supabase().from("push_subscriptions").delete().eq("endpoint", endpoint);
  if (error) fail(error, "Could not remove this device from notifications");
}

/* -------------------------------- realtime -------------------------------- */

const REALTIME_TABLES = [
  "expenses",
  "settlements",
  "group_members",
  "notifications",
  "audit_logs",
  "personal_transactions",
] as const;

export type RealtimeTable = (typeof REALTIME_TABLES)[number];

export interface RealtimeChange {
  table: RealtimeTable;
  event: "INSERT" | "UPDATE" | "DELETE";
  row: Record<string, unknown>;
  old: Record<string, unknown>;
}

/**
 * Emits the changed row so the store can patch its state in place. Bills and
 * memberships recompute shares on the server, so those two still trigger a
 * targeted refresh; everything else is merged without a round trip.
 */
export function subscribeToWorkspace(onChange: (change: RealtimeChange) => void): () => void {
  const client = supabase();
  let channel = client.channel("mizan-workspace");

  for (const table of REALTIME_TABLES) {
    channel = channel.on(
      "postgres_changes",
      { event: "*", schema: "public", table },
      (payload: { eventType: "INSERT" | "UPDATE" | "DELETE"; new: unknown; old: unknown }) => {
        onChange({
          table,
          event: payload.eventType,
          row: (payload.new ?? {}) as Record<string, unknown>,
          old: (payload.old ?? {}) as Record<string, unknown>,
        });
      },
    );
  }

  channel.subscribe();

  return () => {
    void client.removeChannel(channel);
  };
}
