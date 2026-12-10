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
  pin_hash: string | null;
  pin_enabled: boolean;
  onboarded: boolean;
  created_at: string;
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
  group_members: MemberRow[];
}

interface ShareRow {
  user_id: string;
  amount: number | string;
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
  expense_shares: ShareRow[];
}

interface SettlementRow {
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
}

interface PersonalRow {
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

interface NotificationRow {
  id: string;
  kind: string;
  title: string;
  body: string;
  created_at: string;
  read_at: string | null;
  group_id: string | null;
}

interface AuditRow {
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

async function fetchProfile(client: SupabaseClient): Promise<ProfileRow> {
  const { data, error } = await client.rpc("my_profile");
  if (error) fail(error, "Could not load your profile");
  const row = (Array.isArray(data) ? data[0] : data) as ProfileRow | undefined;
  if (!row) throw new CloudError("Your profile has no preferences yet — finish onboarding.");
  return row;
}

async function signedReceipts(paths: string[]): Promise<Record<string, string>> {
  if (paths.length === 0) return {};
  const { data, error } = await supabase()
    .storage.from(RECEIPTS_BUCKET)
    .createSignedUrls(paths, 60 * 60);
  if (error) return {};
  const map: Record<string, string> = {};
  for (const item of data ?? []) {
    if (item.path && item.signedUrl) map[item.path] = item.signedUrl;
  }
  return map;
}

export async function fetchWorkspace(
  rates: Record<string, number> = {},
): Promise<{ data: MizanData; directory: DirectoryUser[] }> {
  const client = supabase();
  const session = await currentUser();
  if (!session) throw new CloudError("Sign in to load your workspace.");

  const [profile, groupsRes, expensesRes, settlementsRes, personalRes, budgetsRes, notesRes, auditRes, directoryRes] =
    await Promise.all([
      fetchProfile(client),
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
            "expense_shares(user_id,amount)",
        )
        .order("expense_date", { ascending: false }),
      client.from("settlements").select("*").order("created_at", { ascending: false }),
      client.from("personal_transactions").select("*").order("txn_date", { ascending: false }),
      client.from("budgets").select("category,monthly_limit"),
      client.from("notifications").select("*").order("created_at", { ascending: false }).limit(60),
      client.from("audit_logs").select("*").order("created_at", { ascending: false }).limit(150),
      client.rpc("search_profiles", { p_query: "" }),
    ]);

  if (groupsRes.error) fail(groupsRes.error, "Could not load spaces");
  if (expensesRes.error) fail(expensesRes.error, "Could not load bills");
  if (settlementsRes.error) fail(settlementsRes.error, "Could not load settlements");
  if (personalRes.error) fail(personalRes.error, "Could not load your wallet");
  if (budgetsRes.error) fail(budgetsRes.error, "Could not load budgets");
  if (notesRes.error) fail(notesRes.error, "Could not load notifications");
  if (auditRes.error) fail(auditRes.error, "Could not load the audit trail");

  const groupRows = (groupsRes.data ?? []) as unknown as GroupRow[];
  const groups: Group[] = groupRows.map((row) => ({
    id: row.id,
    name: row.name,
    description: row.description,
    emoji: row.emoji,
    currency: row.currency,
    receiptPolicy: row.receipt_policy,
    publicBalances: Boolean(row.public_balances),
    inviteCode: row.invite_code,
    createdAt: row.created_at,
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
  }));

  const groupName = new Map(groups.map((group) => [group.id, group.name]));
  const expenseRows = (expensesRes.data ?? []) as unknown as ExpenseRow[];
  const receipts = await signedReceipts(
    expenseRows.map((row) => row.receipt_path).filter((path): path is string => Boolean(path)),
  );

  const expenses: Expense[] = expenseRows.map((row) => ({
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
    })),
    roundingDelta: num(row.rounding_delta),
    date: noon(row.expense_date),
    createdAt: row.created_at,
    receiptName: row.receipt_name,
    receiptUrl: row.receipt_path ? receipts[row.receipt_path] ?? null : null,
    receiptPath: row.receipt_path,
    createdBy: row.created_by,
    editedAt: row.edited_at,
    editCount: row.edit_count ?? 0,
    deductPersonal: row.deduct_personal,
  }));

  const settlements: Settlement[] = ((settlementsRes.data ?? []) as unknown as SettlementRow[])
    .filter((row) => row.status !== "declined")
    .map((row) => ({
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
    }));

  const personal: PersonalTxn[] = ((personalRes.data ?? []) as unknown as PersonalRow[]).map((row) => ({
    id: row.id,
    type: row.type,
    amount: num(row.amount),
    currency: row.currency,
    // Wallets are isolated per currency; keep the stored base amount as-is.
    baseAmount: num(row.base_amount),
    category: row.category,
    note: row.note,
    date: noon(row.txn_date),
    source: row.source,
    groupId: row.group_id ?? undefined,
    groupName: row.group_id ? groupName.get(row.group_id) : undefined,
    groupExpenseId: row.group_expense_id ?? undefined,
  }));

  const budgets: Budget[] = ((budgetsRes.data ?? []) as unknown as BudgetRow[]).map((row) => ({
    category: row.category,
    limit: num(row.monthly_limit),
  }));

  const notifications: AppNotification[] = ((notesRes.data ?? []) as unknown as NotificationRow[]).map(
    (row) => ({
      id: row.id,
      kind: (row.kind as NotificationKind) ?? "system",
      title: row.title,
      body: row.body,
      at: row.created_at,
      read: Boolean(row.read_at),
      groupId: row.group_id ?? undefined,
    }),
  );

  const audit: AuditEntry[] = ((auditRes.data ?? []) as unknown as AuditRow[]).map((row) => ({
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
  }));

  const directory: DirectoryUser[] = (directoryRes.data ?? []).map(
    (row: {
      id: string;
      username: string;
      display_name: string;
      avatar_tone: string;
      base_currency: CurrencyCode | null;
    }) => ({
      id: row.id,
      name: row.display_name,
      username: row.username,
      avatarTone: row.avatar_tone ?? "jade",
      baseCurrency: row.base_currency ?? "EGP",
      hint: `@${row.username}`,
    }),
  );

  const profileOut: Profile = {
    id: profile.id,
    name: profile.display_name,
    username: profile.username,
    email: session.email ?? "",
    avatarUrl: profile.avatar_url,
    avatarTone: profile.avatar_tone,
    baseCurrency: profile.base_currency,
    pin: profile.pin_enabled ? profile.pin_hash : null,
    pinEnabled: profile.pin_enabled,
    onboarded: profile.onboarded,
    createdAt: profile.created_at,
  };

  return {
    data: { profile: profileOut, groups, expenses, settlements, audit, personal, budgets, notifications },
    directory,
  };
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
}

export async function uploadReceipt(file: File, groupId: string, expenseId: string): Promise<string> {
  const safe = file.name.replace(/[^\w.\-]+/g, "-").slice(-80) || "receipt";
  const path = `${groupId}/${expenseId}/${Date.now()}-${safe}`;
  const { error } = await supabase()
    .storage.from(RECEIPTS_BUCKET)
    .upload(path, file, { upsert: true, contentType: file.type || undefined });
  if (error) fail(error, "Could not upload the receipt");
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
  });
  if (error) fail(error, "Could not save the bill");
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
    })
    .eq("id", id);
  if (error) fail(error, "Could not save your changes");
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
  if (error) fail(error, "Could not create the space");
  if (!data) throw new CloudError("The space was created but its id came back empty.");
  return data as string;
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
  });
  if (error) fail(error, "Could not mark the settlement as paid");
}

export async function confirmSettlementRow(id: string): Promise<void> {
  const { error } = await supabase().from("settlements").update({ status: "confirmed" }).eq("id", id);
  if (error) fail(error, "Could not confirm the settlement");
}

export async function declineSettlementRow(id: string): Promise<void> {
  const { error } = await supabase().from("settlements").update({ status: "declined" }).eq("id", id);
  if (error) fail(error, "Could not decline the settlement");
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

export function subscribeToWorkspace(onChange: () => void): () => void {
  const client = supabase();
  const channel = client
    .channel("mizan-workspace")
    .on("postgres_changes", { event: "*", schema: "public", table: "expenses" }, onChange)
    .on("postgres_changes", { event: "*", schema: "public", table: "settlements" }, onChange)
    .on("postgres_changes", { event: "*", schema: "public", table: "group_members" }, onChange)
    .on("postgres_changes", { event: "*", schema: "public", table: "notifications" }, onChange)
    .on("postgres_changes", { event: "*", schema: "public", table: "audit_logs" }, onChange)
    .on("postgres_changes", { event: "*", schema: "public", table: "personal_transactions" }, onChange)
    .subscribe();

  return () => {
    void client.removeChannel(channel);
  };
}
