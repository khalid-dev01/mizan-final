"use client";

import { AnimatePresence, motion } from "framer-motion";
import {
  CalendarDays,
  Check,
  CircleAlert,
  ImagePlus,
  Info,
  Lock,
  Minus,
  Paperclip,
  Plus,
  Tag,
  Users,
  Wallet,
  X,
} from "lucide-react";
import { useMemo, useState, type FormEvent } from "react";
import { Avatar, Badge, Field, Switch } from "@/components/ui/primitives";
import { ceilToTenth, computeSplit, round2 } from "@/lib/finance";
import { categoryLabel, formatMoney } from "@/lib/format";
import { useMizan } from "@/lib/store";
import { formatAmountTyping, parseAmountInput } from "@/lib/settlement";
import {
  CATEGORIES,
  CURRENCIES,
  type CategoryId,
  type CurrencyCode,
  type Expense,
  type Group,
  type SplitMode,
} from "@/lib/types";
import { cn } from "@/lib/utils";

const todayInput = () => new Date().toISOString().slice(0, 10);

export function GroupExpenseForm({
  groups,
  initialGroupId,
  expense,
  onDone,
}: {
  groups: Group[];
  initialGroupId?: string;
  expense?: Expense;
  onDone: () => void;
}) {
  const { state, t, locale, addExpense, updateExpense, toast } = useMizan();
  const me = state.profile;
  const editing = Boolean(expense);

  const [groupId, setGroupId] = useState(expense?.groupId ?? initialGroupId ?? groups[0]?.id ?? "");
  const group = groups.find((g) => g.id === groupId) ?? groups[0];

  const activeIds = useMemo(
    () => group?.members.filter((m) => m.status === "active").map((m) => m.userId) ?? [],
    [group],
  );

  const [title, setTitle] = useState(expense?.title ?? "");
  const [description, setDescription] = useState(expense?.description ?? "");
  const [amount, setAmount] = useState(
    expense ? formatAmountTyping(String(expense.amount), group?.currency ?? "EGP") : "",
  );
  const [category, setCategory] = useState<CategoryId>(expense?.category ?? "groceries");
  const [date, setDate] = useState(expense ? expense.date.slice(0, 10) : todayInput());
  const [paidBy, setPaidBy] = useState(expense?.paidBy ?? me.id);
  const [participants, setParticipants] = useState<string[]>(expense?.participants ?? activeIds);
  const [receiptName, setReceiptName] = useState<string | null>(expense?.receiptName ?? null);
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [deductPersonal, setDeductPersonal] = useState(expense?.deductPersonal ?? false);
  const [isPrivate, setIsPrivate] = useState(expense?.isPrivate ?? false);
  const [shareMode, setShareMode] = useState<SplitMode>(expense?.shareMode ?? "equal");
  const [shareCounts, setShareCounts] = useState<Record<string, number>>(() => ({
    ...(expense?.shareMode === "shares" && expense.shareInput ? expense.shareInput : {}),
  }));
  const [exactText, setExactText] = useState<Record<string, string>>(() => {
    if (expense?.shareMode !== "exact" || !expense.shareInput) return {};
    const initialCurrency = group?.currency ?? "EGP";
    const out: Record<string, string> = {};
    for (const [key, value] of Object.entries(expense.shareInput)) {
      if (typeof value === "number") out[key] = formatAmountTyping(String(value), initialCurrency);
    }
    return out;
  });
  const [shareNote, setShareNote] = useState(expense?.shareNote ?? "");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [preview, setPreview] = useState<string | null>(null);

  const currency = group?.currency ?? "EGP";
  const amountValue = parseAmountInput(amount, currency);
  const shareMap = useMemo(() => {
    const map: Record<string, number> = {};
    for (const userId of participants) {
      if (shareMode === "shares") {
        map[userId] = shareCounts[userId] ?? 1;
      } else if (shareMode === "exact") {
        const text = exactText[userId] ?? "";
        map[userId] = text.trim() ? parseAmountInput(text, currency) : Number.NaN;
      }
    }
    return map;
  }, [participants, shareCounts, exactText, shareMode, currency]);
  const split = useMemo(
    () =>
      computeSplit({
        mode: shareMode,
        total: amountValue || 0,
        currency,
        participants: participants.length ? participants : [paidBy],
        paidBy,
        shareInput: shareMode === "equal" ? null : shareMap,
      }),
    [shareMode, amountValue, currency, participants, paidBy, shareMap],
  );
  const totalShares = participants.reduce((sum, id) => sum + (shareCounts[id] ?? 1), 0);
  const exactAssigned = participants.reduce(
    (sum, id) => sum + (Number.isFinite(shareMap[id]) ? shareMap[id] : 0),
    0,
  );
  const exactRemaining = round2((Number.isFinite(amountValue) ? amountValue : 0) - exactAssigned);

  const bumpShare = (userId: string, delta: number) => {
    setShareCounts((prev) => {
      const current = Number.isFinite(prev[userId]) ? prev[userId] : 1;
      const next = Math.min(1000, Math.max(1, Math.trunc(current) + delta));
      return { ...prev, [userId]: next };
    });
    setErrors((prev) => ({ ...prev, shares: "" }));
  };
  const changeExact = (userId: string, raw: string) => {
    const formatted = formatAmountTyping(raw, currency);
    setExactText((prev) => ({ ...prev, [userId]: formatted }));
    setErrors((prev) => ({ ...prev, shares: "" }));
  };
  const changeShareMode = (mode: SplitMode) => {
    setShareMode(mode);
    setErrors((prev) => ({ ...prev, shares: "" }));
  };

  const isMember = group?.members.some((m) => m.userId === me.id);
  const receiptRequired = group?.receiptPolicy === "mandatory";

  const toggleParticipant = (userId: string) => {
    setParticipants((prev) =>
      prev.includes(userId) ? prev.filter((id) => id !== userId) : [...prev, userId],
    );
  };

  const changeGroup = (nextId: string) => {
    const next = groups.find((g) => g.id === nextId);
    if (!next) return;
    setGroupId(nextId);
    setParticipants(next.members.filter((m) => m.status === "active").map((m) => m.userId));
    setPaidBy(next.members.some((m) => m.userId === me.id) ? me.id : next.members[0]?.userId ?? me.id);
    setReceiptName(null);
  };

  const onFile = (file: File | null) => {
    if (!file) {
      setReceiptName(null);
      setReceiptFile(null);
      setPreview(null);
      return;
    }
    setReceiptFile(file);
    setReceiptName(file.name);
    setPreview(file.type.startsWith("image/") ? URL.createObjectURL(file) : null);
    setErrors((prev) => ({ ...prev, receipt: "" }));
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!group) return;
    const nextErrors: Record<string, string> = {};
    if (title.trim().length < 2) nextErrors.title = t("form.invalidTitle");
    if (!(amountValue > 0)) nextErrors.amount = t("form.invalidAmount");
    if (participants.length === 0) nextErrors.participants = t("form.invalidParticipants");
    if (receiptRequired && !receiptName) nextErrors.receipt = t("form.invalidReceipt");
    if (
      shareMode !== "equal" &&
      amountValue > 0 &&
      participants.length > 0 &&
      !split.ok
    ) {
      nextErrors.shares =
        split.error === "invalid-shares" ? t("form.invalidShares") : t("form.invalidExact");
    }
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    const customInput: Record<string, number> | null =
      shareMode === "shares"
        ? Object.fromEntries(
            participants.map((id) => [id, Math.max(1, Math.trunc(shareCounts[id] ?? 1))]),
          )
        : shareMode === "exact"
          ? Object.fromEntries(participants.map((id) => [id, shareMap[id]]))
          : null;

    const payload = {
      groupId: group.id,
      title,
      description,
      category,
      amount: amountValue,
      paidBy,
      participants,
      date: new Date(`${date}T12:00:00`).toISOString(),
      receiptName,
      receiptFile,
      deductPersonal: deductPersonal && paidBy === me.id,
      isPrivate,
      shareMode,
      shareNote: shareMode === "equal" ? null : shareNote.trim().slice(0, 120) || null,
      shareInput: customInput,
    };

    const result = editing && expense ? updateExpense(expense.id, payload) : addExpense(payload);

    if (!result.ok) {
      toast(
        result.reason === "admin"
          ? t("toast.notAllowed")
          : result.reason === "shares"
            ? t("form.invalidSharesAmount")
            : t("form.invalidAmount"),
        "warn",
      );
      return;
    }
    toast(editing ? t("toast.expenseEdited") : t("toast.expenseAdded"));
    onDone();
  };

  if (!group) {
    return (
      <div className="rounded-2xl border border-dashed border-line/15 p-6 text-center text-xs text-muted">
        {t("form.noGroup")}
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      {groups.length > 1 && !editing && (
        <div className="no-scrollbar -mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
          {groups.map((candidate) => {
            const active = candidate.id === group.id;
            return (
              <button
                key={candidate.id}
                type="button"
                onClick={() => changeGroup(candidate.id)}
                className={cn(
                  "flex shrink-0 items-center gap-2 rounded-full border px-3 py-1.5 text-[11px] font-medium transition",
                  active
                    ? "border-brand/40 bg-brand/10 text-brand"
                    : "border-line/10 bg-surface/40 text-muted hover:text-ink",
                )}
              >
                <span>{candidate.emoji}</span>
                {candidate.name}
                {active && <Check size={11} strokeWidth={3} />}
              </button>
            );
          })}
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-[1.4fr_0.8fr]">
        <Field label={t("common.title")} error={errors.title}>
          <input
            className="field"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder={t("form.titlePlaceholder")}
            autoFocus={!editing}
          />
        </Field>
        <Field label={`${t("form.amount")} · ${group.currency}`} error={errors.amount}>
          <div className="relative">
            <input
              className="field pe-12 text-end font-display text-base font-semibold tabular-nums"
              inputMode={group.currency === "RWF" ? "numeric" : "decimal"}
              value={amount}
              onChange={(event) => setAmount(formatAmountTyping(event.target.value, group.currency))}
              placeholder={group.currency === "RWF" ? "0" : "0.00"}
              dir="ltr"
            />
            <span className="pointer-events-none absolute inset-y-0 end-3.5 flex items-center text-[10px] font-semibold text-faint">
              {group.currency}
            </span>
          </div>
        </Field>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t("form.category")}>
          <div className="relative">
            <select
              className="field appearance-none pe-8"
              value={category}
              onChange={(event) => setCategory(event.target.value as CategoryId)}
            >
              {CATEGORIES.filter((c) => c.id !== "income" && c.id !== "settlement").map((option) => (
                <option key={option.id} value={option.id}>
                  {locale === "ar" ? option.ar : option.en}
                </option>
              ))}
            </select>
            <Tag
              size={14}
              className="pointer-events-none absolute inset-y-0 end-3 my-auto text-faint"
            />
          </div>
        </Field>
        <Field label={t("form.date")}>
          <div className="relative">
            <input
              type="date"
              className="field tabular-nums"
              value={date}
              onChange={(event) => setDate(event.target.value)}
              dir="ltr"
            />
          </div>
        </Field>
      </div>

      <Field label={t("form.paidBy")}>
        <div className="relative">
          <select
            className="field appearance-none pe-8"
            value={paidBy}
            onChange={(event) => setPaidBy(event.target.value)}
          >
            {group.members.map((member) => (
              <option key={member.userId} value={member.userId}>
                {member.userId === me.id ? `${t("common.you")} · ${member.name}` : member.name}
              </option>
            ))}
          </select>
          <Wallet size={14} className="pointer-events-none absolute inset-y-0 end-3 my-auto text-faint" />
        </div>
      </Field>

      <Field
        label={t("group.participants")}
        hint={`${participants.length}/${group.members.length}`}
        error={errors.participants}
      >
        <div className="flex flex-wrap gap-2">
          {group.members.map((member) => {
            const selected = participants.includes(member.userId);
            const paused = member.status === "paused";
            const disabled = paused && !selected;
            return (
              <button
                key={member.userId}
                type="button"
                disabled={disabled}
                onClick={() => toggleParticipant(member.userId)}
                className={cn(
                  "flex items-center gap-2 rounded-full border px-2 py-1.5 text-[11px] font-medium transition",
                  selected
                    ? "border-brand/40 bg-brand/[0.08] text-ink"
                    : "border-line/10 bg-surface/40 text-muted",
                  disabled && "cursor-not-allowed opacity-40",
                )}
              >
                <Avatar name={member.name} tone={member.avatarTone} size="xs" />
                <span>{member.userId === me.id ? t("common.you") : member.name.split(" ")[0]}</span>
                {paused && <span className="text-[9px] uppercase tracking-wide text-amber">{t("common.paused")}</span>}
                {selected && <Check size={11} className="text-brand" strokeWidth={3} />}
              </button>
            );
          })}
        </div>
        <p className="mt-2 flex items-center gap-1.5 text-[10px] text-faint">
          <Users size={10} /> {t("group.pausedExcluded")}
        </p>
      </Field>

      <Field label={t("common.description")} hint={t("common.optional")}>
        <textarea
          className="field min-h-[68px] resize-none"
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          placeholder={t("form.descPlaceholder")}
        />
      </Field>

      {/* receipt */}
      <div>
        <div className="mb-1.5 flex items-baseline justify-between">
          <span className="text-[11px] font-medium uppercase tracking-[0.12em] text-faint">
            {t("common.receipt")}
          </span>
          <span
            className={cn(
              "text-[10px] font-medium",
              receiptRequired ? "text-amber" : "text-faint",
            )}
          >
            {receiptRequired ? t("common.required") : t("common.optional")}
          </span>
        </div>
        <div
          className={cn(
            "relative flex items-center gap-3 rounded-2xl border border-dashed px-3.5 py-3 transition",
            errors.receipt ? "border-rose/50 bg-rose/[0.04]" : "border-line/20 bg-sunken/40",
          )}
        >
          {preview ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={preview} alt="Receipt preview" className="h-11 w-11 rounded-lg object-cover" />
          ) : (
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-raised text-muted">
              {receiptName ? <Paperclip size={16} /> : <ImagePlus size={16} />}
            </span>
          )}
          <div className="min-w-0 flex-1">
            <p className="truncate text-[11.5px] font-medium text-ink">
              {receiptName ?? t("form.uploadReceipt")}
            </p>
            <p className="truncate text-[10px] text-faint">
              {receiptName ? t("form.receiptAttached") : t("misc.receiptPrivate")}
            </p>
          </div>
          <label className="cursor-pointer rounded-full border border-line/15 bg-surface/70 px-3 py-1.5 text-[10.5px] font-semibold text-ink transition hover:border-brand/40 hover:text-brand">
            <input
              type="file"
              accept="image/*,application/pdf"
              className="hidden"
              onChange={(event) => onFile(event.target.files?.[0] ?? null)}
            />
            {receiptName ? t("common.edit") : t("common.add")}
          </label>
          {receiptName && (
            <button
              type="button"
              onClick={() => onFile(null)}
              aria-label="Remove receipt"
              className="text-faint transition hover:text-rose"
            >
              <X size={14} />
            </button>
          )}
        </div>
        {errors.receipt && (
          <p className="mt-1.5 flex items-center gap-1.5 text-[10.5px] font-medium text-rose">
            <CircleAlert size={11} /> {errors.receipt}
          </p>
        )}
        {receiptRequired && !errors.receipt && (
          <p className="mt-1.5 text-[10px] text-amber/90">{t("form.receiptRequired")}</p>
        )}
      </div>

      {/* split preview */}
      <div className="rounded-2xl border border-line/10 bg-sunken/50 p-3.5">
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
          <span className="label">{t("form.splitPreview")}</span>
          <div className="flex flex-wrap items-center gap-1 rounded-full border border-line/10 bg-surface/50 p-0.5">
            {(["equal", "shares", "exact"] as SplitMode[]).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => changeShareMode(mode)}
                className={cn(
                  "rounded-full px-2.5 py-1 text-[10px] font-medium transition",
                  shareMode === mode
                    ? "bg-brand/15 text-brand"
                    : "text-faint hover:text-ink",
                )}
              >
                {mode === "equal"
                  ? t("form.splitEqual")
                  : mode === "shares"
                    ? t("form.splitShares")
                    : t("form.splitExact")}
              </button>
            ))}
          </div>
        </div>
        <div className="mb-2.5 flex items-center justify-between">
          <span className="text-[10px] text-faint">{t("form.splitMode")}</span>
          <Badge tone="brand">
            {shareMode === "equal" &&
              `${formatMoney(ceilToTenth(amountValue / Math.max(1, participants.length)), group.currency, locale)} / ${t("common.member").toLowerCase()}`}
            {shareMode === "shares" && t("form.sharesTotal", { n: totalShares })}
            {shareMode === "exact" &&
              (exactRemaining === 0
                ? t("form.exactMatched")
                : t("form.exactRemaining", {
                    amount: formatMoney(exactRemaining, group.currency, locale),
                  }))}
          </Badge>
        </div>
        <div className="space-y-1.5">
          {participants.map((userId) => {
            const member = group.members.find((m) => m.userId === userId);
            const shareEntry = split.shares.find((s) => s.userId === userId);
            const share = shareEntry?.amount ?? 0;
            const count = shareCounts[userId] ?? 1;
            if (!member) return null;
            return (
              <div key={userId} className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <span className="flex min-w-0 items-center gap-2 text-muted">
                  <Avatar name={member.name} tone={member.avatarTone} size="xs" />
                  <span className="truncate">
                    {member.userId === me.id ? t("common.you") : member.name}
                  </span>
                  {member.userId === paidBy && (
                    <span className="rounded-full bg-brand/10 px-1.5 py-0.5 text-[9px] font-medium text-brand">
                      {t("group.youPaid")}
                    </span>
                  )}
                  {shareMode === "shares" && count > 1 && (
                    <span className="rounded-full bg-amber/10 px-1.5 py-0.5 text-[9px] font-medium text-amber">
                      {count === 1 ? t("form.shareCountOne") : t("form.shareCount", { n: count })}
                    </span>
                  )}
                </span>
                <span className="flex items-center gap-2">
                  {shareMode === "shares" && (
                    <span className="flex items-center gap-1">
                      <button
                        type="button"
                        aria-label="Remove share"
                        onClick={() => bumpShare(userId, -1)}
                        disabled={count <= 1}
                        className="flex h-6 w-6 items-center justify-center rounded-full border border-line/10 text-faint transition hover:border-brand/40 hover:text-brand disabled:cursor-not-allowed disabled:opacity-35"
                      >
                        <Minus size={10} />
                      </button>
                      <span className="min-w-4 text-center text-[10px] font-semibold tabular-nums text-ink">
                        {count}
                      </span>
                      <button
                        type="button"
                        aria-label={t("form.guestAdd")}
                        title={t("form.guestAdd")}
                        onClick={() => bumpShare(userId, 1)}
                        disabled={count >= 1000}
                        className="flex h-6 items-center gap-1 rounded-full border border-line/10 px-2 text-[9.5px] font-medium text-muted transition hover:border-brand/40 hover:text-brand disabled:cursor-not-allowed disabled:opacity-35"
                      >
                        <Plus size={10} /> {t("form.guestAdd")}
                      </button>
                    </span>
                  )}
                  {shareMode === "exact" && (
                    <input
                      className="field !w-24 !px-2 !py-1 text-end text-[11px] tabular-nums"
                      inputMode={group.currency === "RWF" ? "numeric" : "decimal"}
                      value={exactText[userId] ?? ""}
                      onChange={(event) => changeExact(userId, event.target.value)}
                      placeholder={group.currency === "RWF" ? "0" : "0.00"}
                      dir="ltr"
                    />
                  )}
                  <span className="min-w-16 text-end font-medium tabular-nums text-ink">
                    {formatMoney(share, group.currency, locale)}
                  </span>
                </span>
              </div>
            );
          })}
        </div>
        {shareMode === "shares" && (
          <div className="mt-2.5">
            <Field label={t("form.guestNote")} hint={t("common.optional")}>
              <input
                className="field !py-2 text-[11px]"
                value={shareNote}
                maxLength={120}
                onChange={(event) => setShareNote(event.target.value)}
                placeholder={t("form.guestNotePlaceholder")}
              />
            </Field>
            <p className="mt-1 text-[9.5px] text-faint">{t("form.guestNoteHint")}</p>
          </div>
        )}
        {errors.shares && (
          <p className="mt-2 flex items-center gap-1.5 text-[10.5px] font-medium text-rose">
            <CircleAlert size={11} /> {errors.shares}
          </p>
        )}
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-line/10 pt-2.5">
          <span className="flex items-center gap-1.5 text-[10px] text-faint">
            <Info size={10} />
            {shareMode === "equal"
              ? t("form.roundingNote", {
                  step: formatMoney(0.1, group.currency, locale),
                  delta: formatMoney(split.roundingDelta, group.currency, locale),
                })
              : t("form.shareModeNote")}
          </span>
          <span className="text-[10px] font-semibold tabular-nums text-jade">
            Σ {formatMoney(round2(amountValue), group.currency, locale)}
          </span>
        </div>
      </div>

      <div className="flex items-start justify-between gap-4 rounded-2xl border border-line/10 bg-surface/40 px-3.5 py-3">
        <div className="flex gap-2.5">
          <span className="mt-0.5 flex h-8 w-8 items-center justify-center rounded-xl bg-brand/10 text-brand">
            <Lock size={14} />
          </span>
          <div>
            <p className="text-[11.5px] font-medium text-ink">{t("privacy.privateExpense")}</p>
            <p className="mt-0.5 text-[10px] leading-relaxed text-faint">
              {t("privacy.privateExpenseHint")}
            </p>
          </div>
        </div>
        <Switch
          checked={isPrivate}
          onChange={setIsPrivate}
          label={t("privacy.privateExpense")}
        />
      </div>

      {isMember && (
        <div className="flex items-start justify-between gap-4 rounded-2xl border border-line/10 bg-surface/40 px-3.5 py-3">
          <div className="flex gap-2.5">
            <span className="mt-0.5 flex h-8 w-8 items-center justify-center rounded-xl bg-violet/15 text-violet">
              <Wallet size={14} />
            </span>
            <div>
              <p className="text-[11.5px] font-medium text-ink">{t("group.deductPersonal")}</p>
              <p className="mt-0.5 text-[10px] leading-relaxed text-faint">
                {t("group.deductPersonalHint", { currency: group.currency })}
              </p>
            </div>
          </div>
          <Switch
            checked={deductPersonal}
            onChange={setDeductPersonal}
            label={t("group.deductPersonal")}
            disabled={paidBy !== me.id}
          />
        </div>
      )}

      {editing && (
        <div className="flex items-start gap-2 rounded-2xl border border-amber/20 bg-amber/[0.06] px-3.5 py-2.5 text-[10.5px] leading-relaxed text-amber">
          <CircleAlert size={13} className="mt-0.5 shrink-0" />
          <span>{t("group.editHint")}</span>
        </div>
      )}

      <button type="submit" className="btn-primary w-full py-3">
        {editing ? t("form.saveEdit") : t("form.save")}
      </button>

      <AnimatePresence>
        {deductPersonal && paidBy === me.id && amountValue > 0 && (
          <motion.p
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            className="text-center text-[10px] text-faint"
          >
            {t("form.dueNow")}:{" "}
            {formatMoney(split.shares.find((s) => s.userId === me.id)?.amount ?? 0, group.currency, locale)}
          </motion.p>
        )}
      </AnimatePresence>
    </form>
  );
}

/* ------------------------------ personal txn form ----------------------------- */

export function PersonalTxnForm({
  type,
  onDone,
}: {
  type: "income" | "expense";
  onDone: () => void;
}) {
  const { state, t, locale, addPersonalTxn, toast } = useMizan();
  const me = state.profile;

  const [amount, setAmount] = useState("");
  const [currency, setCurrency] = useState<CurrencyCode>(me.baseCurrency);
  const [category, setCategory] = useState<CategoryId>(type === "income" ? "income" : "food");
  const [note, setNote] = useState("");
  const [date, setDate] = useState(todayInput());
  const [error, setError] = useState("");

  const value = parseAmountInput(amount, currency);
  const options = CATEGORIES.filter((c) =>
    type === "income" ? c.id === "income" || c.id === "settlement" || c.id === "other" : c.id !== "income",
  );

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!(value > 0)) {
      setError(t("form.invalidAmount"));
      return;
    }
    addPersonalTxn({
      type,
      amount: value,
      currency,
      category,
      note,
      date: new Date(`${date}T12:00:00`).toISOString(),
    });
    toast(type === "income" ? t("toast.incomeAdded") : t("toast.expenseAdded"));
    onDone();
  };

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-[1.3fr_0.7fr]">
        <Field label={t("form.amount")} error={error}>
          <input
            className="field text-end font-display text-lg font-semibold tabular-nums"
            inputMode={currency === "RWF" ? "numeric" : "decimal"}
            value={amount}
            onChange={(event) => setAmount(formatAmountTyping(event.target.value, currency))}
            placeholder={currency === "RWF" ? "0" : "0.00"}
            autoFocus
            dir="ltr"
          />
        </Field>
        <Field label={t("form.currency")}>
          <select
            className="field appearance-none"
            value={currency}
            onChange={(event) => {
              const next = event.target.value as CurrencyCode;
              setCurrency(next);
              setAmount((prev) => formatAmountTyping(prev, next));
            }}
          >
            {CURRENCIES.map((c) => (
              <option key={c.code} value={c.code}>
                {c.code}
              </option>
            ))}
          </select>
        </Field>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t("form.category")}>
          <select
            className="field appearance-none"
            value={category}
            onChange={(event) => setCategory(event.target.value as CategoryId)}
          >
            {options.map((option) => (
              <option key={option.id} value={option.id}>
                {categoryLabel(option.id, locale)}
              </option>
            ))}
          </select>
        </Field>
        <Field label={t("form.date")}>
          <input
            type="date"
            className="field"
            value={date}
            onChange={(event) => setDate(event.target.value)}
            dir="ltr"
          />
        </Field>
      </div>

      <Field label={t("form.note")} hint={t("common.optional")}>
        <input
          className="field"
          value={note}
          onChange={(event) => setNote(event.target.value)}
          placeholder={t("form.notePlaceholder")}
        />
      </Field>

      <button type="submit" className="btn-primary w-full py-3">
        {type === "income" ? t("form.saveIncome") : t("form.save")}
      </button>
    </form>
  );
}
