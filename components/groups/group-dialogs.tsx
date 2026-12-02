"use client";

import { Check, Copy, Hash, Search, Sparkles, Users } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { Avatar, Badge, Field, Modal, Segmented } from "@/components/ui/primitives";
import { useMizan } from "@/lib/store";
import { CURRENCIES, type CurrencyCode, type DirectoryUser, type ReceiptPolicy } from "@/lib/types";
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
