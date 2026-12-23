"use client";

import { Check, Copy, Hash, MessageCircle, Search, ShieldCheck, Sparkles, Trash2, Users } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { Avatar, Badge, Field, Modal, Segmented } from "@/components/ui/primitives";
import { useMizanActions, useMizanData, useMizanUi } from "@/lib/store";
import {
  CURRENCIES,
  type CurrencyCode,
  type DirectoryUser,
  type Group,
  type ReceiptPolicy,
} from "@/lib/types";
import { buildInviteShare, copyTextWithFallback } from "@/lib/invite";
import { cn, normalizeUsername } from "@/lib/utils";

const EMOJIS = ["🏠", "🌊", "🏙️", "🎓", "✈️", "🏕️", "🧑‍🤝‍🧑", "🎉"];

export function CreateGroupDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t, toast } = useMizanUi();
  const { locale } = useMizanData();
  const { createGroup } = useMizanActions();
  const router = useRouter();
  const [name, setName] = useState("");
  const [emoji, setEmoji] = useState("🏠");
  const [currency, setCurrency] = useState<CurrencyCode>("EGP");
  const [policy, setPolicy] = useState<ReceiptPolicy>("mandatory");
  const [description, setDescription] = useState("");
  const [error, setError] = useState("");
  const [planBlocked, setPlanBlocked] = useState(false);

  useEffect(() => {
    if (!open) {
      setName("");
      setEmoji("🏠");
      setCurrency("EGP");
      setPolicy("mandatory");
      setDescription("");
      setError("");
      setPlanBlocked(false);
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
    } else if (result.reason === "plan") {
      setPlanBlocked(true);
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

        {planBlocked && (
          <div className="rounded-2xl border border-amber/25 bg-amber/[0.06] px-3.5 py-3 text-[10.5px] leading-relaxed text-amber">
            <p className="font-semibold">
              {t("plan.freeLimitTitle")}
            </p>
            <p className="mt-1">{t("plan.freeLimitBody")}</p>
            <Link href="/pricing" className="mt-2 inline-flex font-semibold text-brand hover:underline">
              {t("plan.freeLimitCta")}
            </Link>
          </div>
        )}

        <button type="submit" className="btn-primary w-full py-3">
          <Sparkles size={14} />
          {t("groups.createCta")}
        </button>
      </form>
    </Modal>
  );
}

export function JoinGroupDialog({
  open,
  onClose,
  initialCode = "",
}: {
  open: boolean;
  onClose: () => void;
  initialCode?: string;
}) {
  const { t, toast } = useMizanUi();
  const { locale, state, directory } = useMizanData();
  const { joinGroup, createGroup } = useMizanActions();
  const router = useRouter();
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setCode(initialCode ? initialCode.toUpperCase() : "");
    setError("");
  }, [open, initialCode]);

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
            if (result.ok) {
              if (result.id) router.push(`/groups/${result.id}`);
            } else if (result.reason === "plan") {
              toast(t("plan.freeLimitBody"), "warn");
              router.push("/pricing");
            }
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
  const { state } = useMizanData();
  const { t, toast } = useMizanUi();
  const { inviteMember } = useMizanActions();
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

export function InviteFriendsDialog({
  group,
  open,
  onClose,
}: {
  group: Group;
  open: boolean;
  onClose: () => void;
}) {
  const { t, toast } = useMizanUi();
  const { locale, state, cloudMode } = useMizanData();
  const isDemo = state.session.mode !== "cloud" || !cloudMode;
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const share = buildInviteShare({
    origin,
    inviteCode: group.inviteCode,
    groupName: group.name,
    locale,
    isDemo,
  });

  const copy = async () => {
    const text = share.isDemo ? share.message : share.link;
    const ok = await copyTextWithFallback(text);
    toast(ok ? t("group.inviteCopied") : t("group.inviteCopyFailed"), ok ? "info" : "warn");
  };

  const whatsapp = () => {
    window.open(share.whatsappUrl, "_blank", "noopener,noreferrer");
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t("group.inviteFriends")}
      description={t("group.inviteFriendsSub")}
      size="sm"
    >
      <div className="space-y-3">
        {share.isDemo ? (
          <p className="rounded-xl border border-amber/20 bg-amber/[0.06] px-3 py-2.5 text-[10px] leading-relaxed text-amber">
            {t("group.inviteDemoPreview")}
          </p>
        ) : (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-line/10 bg-sunken/40 px-3 py-2.5">
            <div className="min-w-0">
              <span className="label">{t("groups.inviteCode")}</span>
              <p className="mt-0.5 truncate text-[10.5px] text-muted" dir="ltr">
                {share.link}
              </p>
            </div>
            <InviteCode code={group.inviteCode} />
          </div>
        )}

        <div>
          <span className="label">{t("group.invitePreviewLabel")}</span>
          <p
            className="mt-1.5 whitespace-pre-line rounded-xl border border-line/10 bg-sunken/40 px-3 py-2.5 text-[10.5px] leading-relaxed text-muted"
            dir="auto"
          >
            {share.message}
          </p>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <button type="button" onClick={copy} className="btn-ghost py-2.5 text-[11px]">
            <Copy size={13} /> {t("group.inviteCopyLink")}
          </button>
          <button type="button" onClick={whatsapp} className="btn-primary py-2.5 text-[11px]">
            <MessageCircle size={13} /> {t("group.inviteShareWhatsApp")}
          </button>
        </div>
      </div>
    </Modal>
  );
}

export function InviteCode({ code }: { code: string }) {
  const { t, toast } = useMizanUi();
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
  const { locale, state, groupBalances } = useMizanData();
  const { t, toast } = useMizanUi();
  const { updateGroupDetails, setMemberRole, deleteGroup } = useMizanActions();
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
