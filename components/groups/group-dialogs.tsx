"use client";

import { Check, Copy, Hash, Search, ShieldCheck, Sparkles, Trash2, Users } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { Avatar, Badge, Field, Modal, Segmented } from "@/components/ui/primitives";
import { useMizan } from "@/lib/store";
import { isCloudConfigured } from "@/lib/supabase/config";
import { supabase } from "@/lib/supabase/client";
import {
  CURRENCIES,
  type CurrencyCode,
  type DirectoryUser,
  type Group,
  type ReceiptPolicy,
} from "@/lib/types";
import { cn, normalizeUsername } from "@/lib/utils";

const EMOJIS = ["🏠", "🌊", "🏙️", "🎓", "✈️", "🏕️", "🧑‍🤝‍🧑", "🎉"];

export function CreateGroupDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t, locale, createGroup, toast } = useMizan();
  const router = useRouter();
  const [name, setName] = useState("");
  const [emoji, setEmoji] = useState("🏠");
  const [currency, setCurrency] = useState<CurrencyCode>("EGP");
  const [policy, setPolicy] = useState<ReceiptPolicy>("mandatory");
  const [description, setDescription] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) {
      setName("");
      setEmoji("🏠");
      setCurrency("EGP");
      setPolicy("mandatory");
      setDescription("");
      setError("");
    }
  }, [open]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (name.trim().length < 2) {
      setError(locale === "ar" ? "أدخل اسماً للمساحة." : "Give the space a name.");
      return;
    }
    const result = await createGroup({ name, emoji, currency, receiptPolicy: policy, description });
    if (result.ok) {
      toast(t("toast.groupCreated"));
      onClose();
      if (result.id) router.push(`/groups/${result.id}`);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t("groups.createTitle")}
      description={t("groups.createSub")}
      size="md"
    >
      <form onSubmit={submit} className="space-y-4">
        <div className="flex gap-3">
          <button
            type="button"
            className="flex h-[46px] w-[46px] shrink-0 items-center justify-center rounded-2xl border border-brand/30 bg-brand/[0.08] text-xl"
            aria-label={t("groups.emoji")}
            onClick={() => setEmoji(EMOJIS[Math.floor(Math.random() * EMOJIS.length)])}
          >
            {emoji}
          </button>
          <div className="flex-1">
            <Field label={t("groups.name")} error={error}>
              <input
                className="field"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder={t("groups.namePlaceholder")}
                autoFocus
              />
            </Field>
          </div>
        </div>

        <div>
          <span className="label">{t("groups.emoji")}</span>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {EMOJIS.map((option) => (
              <button
                key={option}
                type="button"
                onClick={() => setEmoji(option)}
                className={cn(
                  "flex h-9 w-9 items-center justify-center rounded-xl border text-base transition",
                  emoji === option ? "border-brand/45 bg-brand/10" : "border-line/10 bg-sunken/50",
                )}
              >
                {option}
              </button>
            ))}
          </div>
        </div>

        <Field label={t("groups.currencyHint")}>
          <div className="grid grid-cols-3 gap-2">
            {CURRENCIES.map((option) => {
              const active = currency === option.code;
              return (
                <button
                  key={option.code}
                  type="button"
                  onClick={() => setCurrency(option.code)}
                  className={cn(
                    "rounded-xl border px-2 py-2 text-center transition",
                    active ? "border-brand/45 bg-brand/[0.08]" : "border-line/10 bg-sunken/40 hover:border-line/20",
                  )}
                >
                  <span className={cn("block font-display text-[12px] font-semibold", active ? "text-brand" : "text-ink")}>
                    {option.code}
                  </span>
                  <span className="block truncate text-[8.5px] text-faint">
                    {locale === "ar" ? option.ar : option.en}
                  </span>
                </button>
              );
            })}
          </div>
        </Field>
        <p className="flex items-center gap-1.5 text-[10px] text-amber/90">
          <Hash size={10} /> {t("group.currencyWarning")}
        </p>

        <div>
          <span className="label">{t("group.receiptPolicy")}</span>
          <div className="mt-1.5">
            <Segmented
              value={policy}
              onChange={setPolicy}
              options={[
                { value: "mandatory", label: t("common.required") },
                { value: "optional", label: t("common.optional") },
              ]}
              className="w-full [&>button]:flex-1"
            />
          </div>
          <p className="mt-1.5 text-[10px] text-faint">
            {policy === "mandatory" ? t("group.policyMandatory") : t("group.policyOptional")}
          </p>
        </div>

        <Field label={t("common.description")} hint={t("common.optional")}>
          <input
            className="field"
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            placeholder={locale === "ar" ? "إيجار، فواتير، بقالة…" : "Rent, bills, groceries…"}
          />
        </Field>

        <button type="submit" className="btn-primary w-full py-3">
          <Sparkles size={14} />
          {t("groups.createCta")}
        </button>
      </form>
    </Modal>
  );
}

export function JoinGroupDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t, locale, joinGroup, toast, state, directory, createGroup } = useMizan();
  const router = useRouter();
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);

  const me = state.profile;
  const results = directory
    .filter((user) => user.id !== me.id)
    .filter((user) =>
      query.trim()
        ? normalizeUsername(query)
          ? user.username.includes(normalizeUsername(query)) || user.name.toLowerCase().includes(query.toLowerCase())
          : false
        : true,
    )
    .slice(0, 4);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    try {
      const result = await joinGroup(code);
      if (!result.ok) {
        setError(result.reason === "already-member" ? t("toast.alreadyMember") : t("toast.inviteInvalid"));
        return;
      }
      toast(t("toast.joined"));
      onClose();
      if (result.id) router.push(`/groups/${result.id}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title={t("groups.joinTitle")} description={t("groups.joinSub")} size="sm">
      <form onSubmit={submit} className="space-y-4">
        <Field label={t("groups.inviteCode")} error={error} hint="MZN-••••">
          <div className="relative">
            <Hash size={14} className="absolute inset-y-0 start-3.5 my-auto text-faint" />
            <input
              className="field ps-9 font-display text-sm uppercase tracking-[0.18em]"
              value={code}
              onChange={(event) => {
                setCode(event.target.value.toUpperCase());
                setError("");
              }}
              placeholder="MZN-7T2B"
              dir="ltr"
            />
          </div>
        </Field>
        <p className="text-[10px] text-faint">{t("groups.codeHint")}</p>
        <button type="submit" className="btn-primary w-full py-2.5" disabled={busy || code.trim().length < 5}>
          <Users size={14} />
          {t("groups.joinCta")}
        </button>
      </form>

      <div className="mt-5 border-t border-line/10 pt-4">
        <span className="label">{t("groups.discover")}</span>
        <p className="mt-1 text-[10px] leading-relaxed text-faint">{t("groups.discoverHint")}</p>
        <div className="relative mt-2.5">
          <Search size={13} className="absolute inset-y-0 start-3 my-auto text-faint" />
          <input
            className="field ps-8 text-[11.5px]"
            placeholder={t("groups.searchUsername")}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            dir="ltr"
          />
        </div>
        <ul className="mt-2 space-y-1.5">
          {results.map((user) => (
            <li key={user.id} className="flex items-center gap-2.5 rounded-xl border border-line/10 bg-sunken/40 px-2.5 py-2">
              <Avatar name={user.name} tone={user.avatarTone} size="sm" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-[11.5px] font-medium text-ink">{user.name}</p>
                <p className="truncate text-[9.5px] text-faint" dir="ltr">@{user.username} · {user.hint}</p>
              </div>
              <Badge tone="neutral">{user.baseCurrency}</Badge>
            </li>
          ))}
        </ul>
        <p className="mt-2 text-[9.5px] leading-relaxed text-faint">{t("group.inviteSearchHint")}</p>
      </div>

      <div className="mt-4 rounded-2xl border border-dashed border-line/15 p-3">
        <p className="text-[10.5px] font-medium text-ink">
          {locale === "ar" ? "لا تجد مساحة؟" : "Nothing to join?"}
        </p>
        <button
          type="button"
          onClick={async () => {
            onClose();
            const result = await createGroup({
              name: locale === "ar" ? "مساحة جديدة" : "New shared space",
              emoji: "🏠",
              currency: me.baseCurrency,
              receiptPolicy: "optional",
            });
            if (result.id) router.push(`/groups/${result.id}`);
          }}
          className="mt-1.5 flex items-center gap-1.5 text-[10.5px] font-semibold text-brand"
        >
          <Check size={11} /> {t("groups.create")}
        </button>
      </div>
    </Modal>
  );
}

export function InviteUserDialog({
  user,
  onClose,
}: {
  user: DirectoryUser | null;
  onClose: () => void;
}) {
  const { state, t, inviteMember, toast } = useMizan();
  const me = state.profile;
  const adminGroups = state.groups.filter(
    (group) => group.members.find((member) => member.userId === me.id)?.role === "admin",
  );
  const [groupId, setGroupId] = useState(adminGroups[0]?.id ?? "");

  return (
    <Modal
      open={Boolean(user)}
      onClose={onClose}
      title={t("group.addMember")}
      description={t("group.inviteSearchHint")}
      size="sm"
    >
      {user && (
        <div className="space-y-4">
          <div className="flex items-center gap-2.5 rounded-2xl border border-line/10 bg-sunken/40 p-3">
            <Avatar name={user.name} tone={user.avatarTone} size="md" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[12px] font-semibold text-ink">{user.name}</p>
              <p className="truncate text-[10px] text-faint" dir="ltr">@{user.username} · {user.hint}</p>
            </div>
            <Badge tone="positive" dot>
              {t("misc.private")}
            </Badge>
          </div>

          {adminGroups.length === 0 ? (
            <p className="text-[11px] text-muted">{t("form.noGroup")}</p>
          ) : (
            <>
              <Field label={t("form.selectGroup")}>
                <select
                  className="field appearance-none"
                  value={groupId}
                  onChange={(event) => setGroupId(event.target.value)}
                >
                  {adminGroups.map((group) => (
                    <option key={group.id} value={group.id}>
                      {group.emoji} {group.name}
                    </option>
                  ))}
                </select>
              </Field>
              <div className="grid grid-cols-2 gap-2">
                <button type="button" onClick={onClose} className="btn-ghost py-2.5 text-[11px]">
                  {t("common.cancel")}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const result = inviteMember(groupId, user);
                    if (result.ok) toast(t("toast.inviteSent"));
                    else
                      toast(
                        result.reason === "already-member" ? t("toast.alreadyMember") : t("toast.notAllowed"),
                        "warn",
                      );
                    onClose();
                  }}
                  className="btn-primary py-2.5 text-[11px]"
                >
                  <Users size={13} /> {t("common.invite")}
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </Modal>
  );
}

export function InviteCode({ code }: { code: string }) {
  const { t, toast } = useMizan();
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      toast(t("common.copied"), "info");
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      toast(code, "info");
    }
  };

  return (
    <button
      type="button"
      onClick={copy}
      className="inline-flex items-center gap-1.5 rounded-full border border-line/15 bg-sunken/60 px-2.5 py-1 text-[10px] font-semibold tabular-nums text-muted transition hover:border-brand/30 hover:text-brand"
      title={t("group.copyInvite")}
    >
      <Hash size={10} />
      {code}
      {copied ? <Check size={10} className="text-brand" /> : <Copy size={10} className="opacity-60" />}
    </button>
  );
}

/**
 * Admin-only drawer: rename the space, promote/demote admins and delete the
 * space. The database enforces the same rules (see supabase/group_admin_policies.sql),
 * so a non-admin gets a clean error even if the UI is bypassed.
 */
export function GroupSettingsDialog({
  group,
  open,
  onClose,
}: {
  group: Group;
  open: boolean;
  onClose: () => void;
}) {
  const {
    t,
    locale,
    state,
    groupBalances,
    updateGroupDetails,
    setMemberRole,
    deleteGroup,
    toast,
  } = useMizan();
  const router = useRouter();
  const me = state.profile;
  const myRole = group.members.find((member) => member.userId === me.id)?.role;
  const isAdmin = myRole === "admin";
  const balances = groupBalances(group.id);
  const adminCount = group.members.filter((member) => member.role === "admin").length;

  const [name, setName] = useState(group.name);
  const [emoji, setEmoji] = useState(group.emoji);
  const [nameError, setNameError] = useState("");
  const [saving, setSaving] = useState(false);
  const [confirmName, setConfirmName] = useState("");
  const [deleteError, setDeleteError] = useState("");
  const [deleting, setDeleting] = useState(false);

  // Scheduled alerts (admin-only countdown push notifications).
  interface GroupAlert {
    id: string;
    title: string;
    target_date: string;
    notify_days_before: number;
    recurrence: "once" | "weekly" | "monthly";
    is_active: boolean;
  }
  const [alerts, setAlerts] = useState<GroupAlert[]>([]);
  const [alertsLoading, setAlertsLoading] = useState(false);
  const [alertTitle, setAlertTitle] = useState("");
  const [alertDate, setAlertDate] = useState("");
  const [alertDays, setAlertDays] = useState(3);
  const [alertRecurrence, setAlertRecurrence] = useState<"once" | "weekly" | "monthly">("once");
  const [alertSaving, setAlertSaving] = useState(false);

  const getToken = async (): Promise<string | null> => {
    if (!isCloudConfigured) return null;
    try {
      const { data } = await supabase().auth.getSession();
      return data.session?.access_token ?? null;
    } catch {
      return null;
    }
  };

  const fetchAlerts = async () => {
    if (!isCloudConfigured) return;
    setAlertsLoading(true);
    try {
      const token = await getToken();
      if (!token) return;
      const res = await fetch(`/api/group-alerts?groupId=${encodeURIComponent(group.id)}`, {
        headers: { authorization: `Bearer ${token}` },
      });
      if (!res.ok) return;
      const json = await res.json();
      setAlerts(Array.isArray(json.alerts) ? json.alerts : []);
    } finally {
      setAlertsLoading(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    if (isAdmin) void fetchAlerts();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, group.id, isAdmin]);

  useEffect(() => {
    if (!open) return;
    setName(group.name);
    setEmoji(group.emoji);
    setNameError("");
    setConfirmName("");
    setDeleteError("");
  }, [open, group.id, group.name, group.emoji]);

  const saveDetails = async (event: FormEvent) => {
    event.preventDefault();
    if (name.trim().length < 2) {
      setNameError(locale === "ar" ? "أدخل اسماً من حرفين على الأقل." : "Use at least 2 characters.");
      return;
    }
    setSaving(true);
    try {
      const result = await updateGroupDetails(group.id, { name, emoji });
      if (!result.ok) {
        toast(result.reason === "admin" ? t("toast.notAllowed") : t("toast.notAllowed"), "warn");
        return;
      }
      toast(t("toast.settingsSaved"));
    } finally {
      setSaving(false);
    }
  };

  const toggleRole = async (userId: string, role: "admin" | "member") => {
    const result = await setMemberRole(group.id, userId, role);
    if (result.ok) {
      toast(t("toast.roleUpdated"));
      return;
    }
    toast(
      result.reason === "last-admin" ? t("toast.lastAdmin") : t("toast.notAllowed"),
      "warn",
    );
  };

  const confirmDelete = async () => {
    setDeleteError("");
    setDeleting(true);
    try {
      const result = await deleteGroup(group.id);
      if (!result.ok) {
        if (result.reason === "balances") setDeleteError(t("group.deleteBlocked"));
        else if (result.reason === "pending") setDeleteError(t("group.deletePending"));
        else toast(result.reason === "admin" ? t("toast.notAllowed") : t("toast.notAllowed"), "warn");
        return;
      }
      toast(t("toast.groupDeleted"));
      onClose();
      router.push("/groups");
    } finally {
      setDeleting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t("group.settingsTitle")}
      description={t("group.settingsSub")}
      size="lg"
    >
      {!isAdmin ? (
        <p className="rounded-2xl border border-line/10 bg-sunken/40 px-4 py-3 text-[11.5px] leading-relaxed text-muted">
          {t("group.settingsOnlyAdmins")}
        </p>
      ) : (
        <div className="space-y-5">
          {/* General settings */}
          <form onSubmit={saveDetails} className="space-y-3">
            <div className="flex items-center gap-2">
              <ShieldCheck size={13} className="text-brand" />
              <h3 className="font-display text-[12.5px] font-semibold text-ink">{t("group.general")}</h3>
            </div>
            <div className="flex gap-3">
              <button
                type="button"
                className="flex h-[46px] w-[46px] shrink-0 items-center justify-center rounded-2xl border border-brand/30 bg-brand/[0.08] text-xl"
                aria-label={t("group.iconLabel")}
                onClick={() => setEmoji(EMOJIS[Math.floor(Math.random() * EMOJIS.length)])}
              >
                {emoji}
              </button>
              <div className="flex-1">
                <Field label={t("group.nameLabel")} error={nameError}>
                  <input
                    className="field"
                    value={name}
                    onChange={(event) => {
                      setName(event.target.value);
                      setNameError("");
                    }}
                    placeholder={t("groups.namePlaceholder")}
                  />
                </Field>
              </div>
            </div>
            <div>
              <span className="label">{t("group.iconLabel")}</span>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {EMOJIS.map((option) => (
                  <button
                    key={option}
                    type="button"
                    onClick={() => setEmoji(option)}
                    className={cn(
                      "flex h-9 w-9 items-center justify-center rounded-xl border text-base transition",
                      emoji === option ? "border-brand/45 bg-brand/10" : "border-line/10 bg-sunken/50",
                    )}
                    aria-label={option}
                  >
                    {option}
                  </button>
                ))}
              </div>
            </div>
            <button type="submit" className="btn-primary w-full py-2.5 text-[11px]" disabled={saving}>
              <Check size={13} /> {saving ? t("common.loading") : t("group.saveChanges")}
            </button>
          </form>

          {/* Admin management */}
          <div className="border-t border-line/10 pt-4">
            <div className="flex items-center gap-2">
              <Users size={13} className="text-brand" />
              <h3 className="font-display text-[12.5px] font-semibold text-ink">
                {t("group.adminManagement")}
              </h3>
            </div>
            <p className="mt-1 text-[10px] leading-relaxed text-faint">{t("group.adminHint")}</p>
            <ul className="mt-2.5 space-y-2">
              {group.members.map((member) => {
                const net = balances[member.userId] ?? 0;
                const isSelf = member.userId === me.id;
                const onlyAdminLeft = member.role === "admin" && adminCount <= 1;
                return (
                  <li
                    key={member.userId}
                    className="flex flex-wrap items-center gap-2.5 rounded-2xl border border-line/10 bg-sunken/40 px-3 py-2.5"
                  >
                    <Avatar name={member.name} tone={member.avatarTone} size="sm" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[11.5px] font-medium text-ink">
                        {isSelf ? `${member.name} (${t("common.you")})` : member.name}
                      </p>
                      <p className="truncate text-[9.5px] text-faint" dir="ltr">
                        @{member.username}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span
                        className="text-[9.5px] font-semibold tabular-nums"
                        dir="ltr"
                      >
                        <span className={cn(net > 0.005 ? "text-jade" : net < -0.005 ? "text-rose" : "text-faint")}>
                          {new Intl.NumberFormat(locale === "ar" ? "ar-EG" : "en-US", {
                            style: "currency",
                            currency: group.currency,
                            maximumFractionDigits: 2,
                          }).format(net)}
                        </span>
                      </span>
                      <Badge tone={member.role === "admin" ? "brand" : "neutral"}>
                        {member.role === "admin" ? t("group.roleBadgeAdmin") : t("group.roleBadgeMember")}
                      </Badge>
                      {member.role === "admin" ? (
                        <button
                          type="button"
                          onClick={() => toggleRole(member.userId, "member")}
                          disabled={onlyAdminLeft}
                          title={onlyAdminLeft ? t("group.lastAdminNote") : undefined}
                          className="btn-ghost px-2 py-1 text-[9.5px] disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          {t("group.removeAdmin")}
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => toggleRole(member.userId, "admin")}
                          className="btn-ghost px-2 py-1 text-[9.5px]"
                        >
                          {t("group.makeAdmin")}
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
            <p className="mt-2 text-[9.5px] leading-relaxed text-faint">{t("group.lastAdminNote")}</p>
          </div>

          {/* Scheduled alerts */}
          <div className="border-t border-line/10 pt-4">
            <div className="flex items-center gap-2">
              <ShieldCheck size={13} className="text-brand" />
              <h3 className="font-display text-[12.5px] font-semibold text-ink">
                {locale === "ar" ? "التنبيهات المجدولة" : "Scheduled Alerts"}
              </h3>
            </div>
            <p className="mt-1 text-[10px] leading-relaxed text-faint">
              {locale === "ar"
                ? "إرسال تذكيرات عد تنازلي للأعضاء (إشعارات فقط، بدون مهام)."
                : "Send countdown reminders to members (notifications only, no tasks)."}
            </p>

            {isCloudConfigured ? (
              <>
                <form
                  className="mt-3 space-y-2.5"
                  onSubmit={async (event) => {
                    event.preventDefault();
                    if (!alertTitle.trim() || !alertDate) return;
                    setAlertSaving(true);
                    try {
                      const token = await getToken();
                      if (!token) return;
                      const res = await fetch("/api/group-alerts", {
                        method: "POST",
                        headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
                        body: JSON.stringify({
                          groupId: group.id,
                          title: alertTitle.trim(),
                          target_date: alertDate,
                          notify_days_before: alertDays,
                          recurrence: alertRecurrence,
                        }),
                      });
                      if (res.ok) {
                        setAlertTitle("");
                        setAlertDate("");
                        setAlertDays(3);
                        setAlertRecurrence("once");
                        await fetchAlerts();
                      }
                    } finally {
                      setAlertSaving(false);
                    }
                  }}
                >
                  <Field label={locale === "ar" ? "العنوان" : "Title"}>
                    <input
                      className="field"
                      value={alertTitle}
                      onChange={(e) => setAlertTitle(e.target.value)}
                      placeholder={locale === "ar" ? "مثال: دفع الإيجار" : "e.g. Rent due"}
                    />
                  </Field>
                  <div className="grid grid-cols-2 gap-2.5">
                    <Field label={locale === "ar" ? "تاريخ الاستحقاق" : "Target date"}>
                      <input
                        type="date"
                        className="field"
                        value={alertDate}
                        onChange={(e) => setAlertDate(e.target.value)}
                      />
                    </Field>
                    <Field label={locale === "ar" ? "بدء العد قبل (أيام)" : "Start countdown (days before)"}>
                      <input
                        type="number"
                        min={0}
                        max={10}
                        className="field"
                        value={alertDays}
                        onChange={(e) => setAlertDays(Math.min(10, Math.max(0, Number(e.target.value) || 0)))}
                      />
                    </Field>
                  </div>
                  <Field label={locale === "ar" ? "التكرار" : "Recurrence"}>
                    <select
                      className="field"
                      value={alertRecurrence}
                      onChange={(e) => setAlertRecurrence(e.target.value as "once" | "weekly" | "monthly")}
                    >
                      <option value="once">{locale === "ar" ? "مرة واحدة" : "Once"}</option>
                      <option value="weekly">{locale === "ar" ? "أسبوعي" : "Weekly"}</option>
                      <option value="monthly">{locale === "ar" ? "شهري" : "Monthly"}</option>
                    </select>
                  </Field>
                  <button type="submit" disabled={alertSaving} className="btn-primary w-full py-2 text-[11px]">
                    {alertSaving ? (locale === "ar" ? "جارٍ الحفظ…" : "Saving…") : (locale === "ar" ? "إضافة تنبيه" : "Add alert")}
                  </button>
                </form>

                <div className="mt-3 space-y-2">
                  {alertsLoading && (
                    <p className="text-[10px] text-faint">{locale === "ar" ? "جارٍ التحميل…" : "Loading…"}</p>
                  )}
                  {!alertsLoading && alerts.length === 0 && (
                    <p className="text-[10px] text-faint">
                      {locale === "ar" ? "لا توجد تنبيهات مجدولة." : "No scheduled alerts yet."}
                    </p>
                  )}
                  {alerts.map((a) => (
                    <div
                      key={a.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-line/10 bg-sunken/40 px-3 py-2.5"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[11.5px] font-medium text-ink">{a.title}</p>
                        <p className="text-[9.5px] text-faint">
                          {a.target_date} · {locale === "ar" ? "قبل" : "before"} {a.notify_days_before} {locale === "ar" ? "أيام" : "days"} · {a.recurrence}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={async () => {
                            const token = await getToken();
                            if (!token) return;
                            await fetch("/api/group-alerts", {
                              method: "PATCH",
                              headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
                              body: JSON.stringify({ id: a.id, is_active: !a.is_active }),
                            });
                            await fetchAlerts();
                          }}
                          className="btn-ghost px-2 py-1 text-[9.5px]"
                        >
                          {a.is_active
                            ? (locale === "ar" ? "إيقاف" : "Pause")
                            : (locale === "ar" ? "تفعيل" : "Activate")}
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            const token = await getToken();
                            if (!token) return;
                            await fetch(`/api/group-alerts?id=${encodeURIComponent(a.id)}`, {
                              method: "DELETE",
                              headers: { authorization: `Bearer ${token}` },
                            });
                            await fetchAlerts();
                          }}
                          className="btn-quiet px-2 py-1 text-[9.5px] text-rose/80 hover:text-rose"
                        >
                          <Trash2 size={10} /> {locale === "ar" ? "حذف" : "Delete"}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <p className="mt-2 text-[10px] text-faint">
                {locale === "ar" ? "يتطلب اتصال Supabase." : "Requires a connected Supabase project."}
              </p>
            )}
          </div>

          {/* Danger zone */}
          <div className="rounded-2xl border border-rose/25 bg-rose/[0.05] p-3.5">
            <div className="flex items-center gap-2">
              <Trash2 size={13} className="text-rose" />
              <h3 className="font-display text-[12.5px] font-semibold text-rose">{t("group.dangerZone")}</h3>
            </div>
            <p className="mt-1.5 text-[10.5px] leading-relaxed text-muted">{t("group.deleteHint")}</p>
            <p className="mt-1.5 text-[10px] leading-relaxed text-rose/90">{t("group.deleteBlocked")}</p>
            <div className="mt-2.5 space-y-2">
              <input
                className="field text-[11.5px]"
                value={confirmName}
                onChange={(event) => {
                  setConfirmName(event.target.value);
                  setDeleteError("");
                }}
                placeholder={t("group.deleteConfirmLabel")}
              />
              {deleteError && (
                <p className="rounded-xl border border-rose/25 bg-rose/10 px-3 py-2 text-[10.5px] leading-relaxed text-rose">
                  {deleteError}
                </p>
              )}
              <button
                type="button"
                onClick={confirmDelete}
                disabled={deleting || confirmName.trim() !== group.name.trim()}
                className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-rose/40 bg-rose/15 py-2.5 text-[11px] font-semibold text-rose transition hover:bg-rose/20 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Trash2 size={12} /> {deleting ? t("common.loading") : t("group.deleteCta")}
              </button>
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}
