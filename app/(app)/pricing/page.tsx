"use client";

import { Check, Clock, Crown, MessageCircle, ShieldCheck, Sparkles, X } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Badge, Field, Segmented } from "@/components/ui/primitives";
import { PlanStatusCard, useUpgradeRequests } from "@/components/plan-status-card";
import { formatDate, formatMoney } from "@/lib/format";
import {
  PLAN_PRICING,
  buildUpgradeContactUrl,
  countOwnedSpaces,
  getManualActivationInfo,
  resolvePlanStatus,
  upgradeContactIsWhatsapp,
  type UpgradeMethod,
} from "@/lib/plans";
import { useMizanData, useMizanUi } from "@/lib/store";
import { supportHref, supportLabel } from "@/lib/support";
import { cn } from "@/lib/utils";

export default function PricingPage() {
  const { state, locale, cloudMode } = useMizanData();
  const { t, toast } = useMizanUi();
  const me = state.profile;
  const ar = locale === "ar";

  const isDemo = state.session.signedIn && state.session.mode === "demo";
  const canSubmit = cloudMode && !isDemo && state.session.signedIn;

  const status = resolvePlanStatus(
    me.plan ?? "free",
    me.planExpiresAt ?? null,
    countOwnedSpaces(state.groups, me.id),
  );
  const activation = getManualActivationInfo();
  const contactIsWhatsapp = upgradeContactIsWhatsapp();

  const [method, setMethod] = useState<UpgradeMethod>(
    activation.momoNumber ? "mtn_momo" : activation.localTransferInfo ? "local_transfer" : "whatsapp",
  );
  const [reference, setReference] = useState("");
  const [busy, setBusy] = useState(false);
  const { requests, reload } = useUpgradeRequests(canSubmit);
  const pending = requests.find((request) => request.status === "pending");

  const contactUrl = buildUpgradeContactUrl({
    displayName: me.name,
    email: me.email,
    referenceCode: reference,
    method,
    locale,
  });

  const submitRequest = async () => {
    if (!canSubmit) {
      toast(
        ar
          ? "وضع العرض التجريبي: الطلب معاينة فقط ولم يُرسل."
          : "Live demo: this request is a preview and was not sent.",
        "info",
      );
      return;
    }
    setBusy(true);
    try {
      const api = await import("@/lib/supabase/api");
      await api.submitUpgradeRequest({
        method,
        referenceCode: reference,
        note: null,
      });
      toast(ar ? "تم إرسال طلب التفعيل" : "Upgrade request submitted");
      await reload();
    } catch (error) {
      toast(error instanceof Error ? error.message : ar ? "تعذّر إرسال الطلب" : "Could not submit the request", "warn");
    } finally {
      setBusy(false);
    }
  };

  const freePrice = formatMoney(PLAN_PRICING.free.amount, PLAN_PRICING.free.currency, locale);
  const plusPrice = formatMoney(PLAN_PRICING.plus.amount, PLAN_PRICING.plus.currency, locale);
  const yearlyPrice = formatMoney(PLAN_PRICING.plus.yearlyAmount, PLAN_PRICING.plus.currency, locale);

  const freeFeatures = ar
    ? ["محفظة شخصية غير محدودة", "مساحة مشتركة واحدة تملكها", "انضمام غير محدود لمساحات الآخرين", "تسويات وإيصالات وسجل تدقيق كامل"]
    : ["Unlimited personal wallet", "1 owned shared space", "Unlimited joins to other spaces", "Settlements, receipts & audit trail"];
  const plusFeatures = ar
    ? ["كل ما في المجانية", "مساحات مشتركة غير محدودة", "تصدير PDF جاهز للطباعة", "تصدير CSV (Excel/Sheets)", "دعم مباشر عبر واتساب"]
    : ["Everything in Free", "Unlimited shared spaces", "Print-ready PDF statements", "CSV (Excel/Sheets) export", "Direct WhatsApp support"];

  const featureMatrix: Array<{ label: string; free: boolean; plus: boolean }> = [
    { label: ar ? "محفظة شخصية غير محدودة" : "Unlimited personal wallet", free: true, plus: true },
    { label: ar ? "مساحة مشتركة واحدة تملكها" : "1 owned shared space", free: true, plus: true },
    { label: ar ? "مساحات مشتركة إضافية" : "Extra shared spaces", free: false, plus: true },
    { label: ar ? "انضمام لمساحات الآخرين" : "Join other members' spaces", free: true, plus: true },
    { label: ar ? "تصدير CSV (Excel/Sheets)" : "CSV (Excel/Sheets) export", free: false, plus: true },
    { label: ar ? "تصدير PDF" : "PDF export", free: false, plus: true },
  ];

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <div>
        <p className="text-[11px] font-medium uppercase tracking-[0.16em] text-faint">
          {ar ? "الخطط" : "Plans"}
        </p>
        <h1 className="mt-1.5 font-display text-[26px] font-semibold tracking-[-0.03em] text-ink sm:text-[30px]">
          {ar ? "ميزان بلس" : "Mizan Plus"}
        </h1>
        <p className="mt-1 text-xs text-muted">
          {ar
            ? "تفعيل يدوي عبر MTN MoMo أو تحويل محلي أو واتساب — بدون أي بوابة دفع."
            : "Manual activation by MTN MoMo, local transfer or WhatsApp — no payment gateway."}
        </p>
      </div>

      {/* current plan */}
      <section className="card p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-brand/25 bg-brand/10 text-brand">
              {status.isPlus ? <Crown size={18} /> : <Sparkles size={18} />}
            </span>
            <div>
              <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-faint">
                {ar ? "خطتك الحالية" : "Your current plan"}
              </p>
              <p className="font-display text-[16px] font-semibold text-ink">
                {status.isPlus
                  ? ar
                    ? "ميزان بلس"
                    : "Mizan Plus"
                  : status.isExpired
                    ? ar
                      ? "ميزان بلس (منتهي)"
                      : "Mizan Plus (expired)"
                    : ar
                      ? "مجانية"
                      : "Free"}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {status.isPlus ? (
              <Badge tone="brand" dot>{ar ? "نشط" : "Active"}</Badge>
            ) : status.isExpired ? (
              <Badge tone="pending" dot>{ar ? "منتهي" : "Expired"}</Badge>
            ) : (
              <Badge tone="neutral" dot>{ar ? "مجانية" : "Free"}</Badge>
            )}
            {status.isPlus && me.planExpiresAt && (
              <span className="flex items-center gap-1 text-[10px] text-faint">
                <Clock size={10} />
                {ar ? "ينتهي في " : "Ends "}
                {formatDate(me.planExpiresAt, locale)}
              </span>
            )}
            {isDemo && <Badge tone="pending">{ar ? "عرض تجريبي" : "Live demo"}</Badge>}
          </div>
        </div>
        {pending && (
          <p className="mt-3 flex items-center gap-1.5 rounded-xl border border-amber/25 bg-amber/[0.06] px-3 py-2 text-[10px] text-amber">
            <Clock size={11} />
            {ar
              ? "لديك طلب تفعيل بانتظار المراجعة. أكّد عبر واتساب لتسريعه."
              : "You have an upgrade request pending review. Confirm on WhatsApp to speed it up."}
          </p>
        )}
        {status.isExpired && (
          <p className="mt-3 rounded-xl border border-amber/25 bg-amber/[0.06] px-3 py-2 text-[10px] leading-relaxed text-amber">
            {ar
              ? "مساحاتك الحالية تبقى مفتوحة بالكامل. التجديد يفتح إنشاء مساحة جديدة والتصدير."
              : "Your existing spaces stay fully open. Renewing unlocks creating another space and exports."}
          </p>
        )}
      </section>

      {/* comparison */}
      <div className="grid gap-3.5 md:grid-cols-2">
        <section className="card p-5">
          <p className="label">{ar ? "مجانية" : "Free"}</p>
          <p className="mt-2 font-display text-[26px] font-semibold tabular-nums tracking-tight text-ink">
            {freePrice}
          </p>
          <p className="mt-0.5 text-[10px] text-faint">{ar ? "للأبد" : "forever"}</p>
          <ul className="mt-4 space-y-2">
            {freeFeatures.map((feature) => (
              <li key={feature} className="flex items-start gap-2 text-[11.5px] text-muted">
                <Check size={12} className="mt-0.5 shrink-0 text-jade" />
                {feature}
              </li>
            ))}
            <li className="flex items-start gap-2 text-[11.5px] text-faint">
              <X size={12} className="mt-0.5 shrink-0 text-rose/70" />
              {ar ? "تصدير PDF" : "PDF export"}
            </li>
          </ul>
        </section>

        <section className="relative overflow-hidden rounded-3xl border border-brand/30 bg-gradient-to-br from-brand/[0.1] via-surface/80 to-surface/60 p-5 shadow-card">
          <div className="flex items-center justify-between">
            <p className="label text-brand">{ar ? "ميزان بلس" : "Mizan Plus"}</p>
            <Badge tone="brand">{ar ? "الأفضل" : "Best value"}</Badge>
          </div>
          <p className="mt-2 font-display text-[26px] font-semibold tabular-nums tracking-tight text-ink">
            {plusPrice}
            <span className="ms-1 text-[11px] font-normal text-faint">/{ar ? "شهر" : "month"}</span>
          </p>
          <p className="mt-0.5 text-[10px] text-faint">
            {ar ? "أو " : "or "}
            {yearlyPrice}/{ar ? "سنة" : "year"}
          </p>
          <ul className="mt-4 space-y-2">
            {plusFeatures.map((feature) => (
              <li key={feature} className="flex items-start gap-2 text-[11.5px] text-ink">
                <Check size={12} className="mt-0.5 shrink-0 text-brand" />
                {feature}
              </li>
            ))}
          </ul>
        </section>
      </div>

      <section className="card overflow-hidden p-0">
        <div className="border-b border-line/10 px-5 py-3.5">
          <h2 className="font-display text-[14px] font-semibold text-ink">
            {ar ? "مقارنة الميزات" : "Feature comparison"}
          </h2>
        </div>
        <div className="divide-hair">
          {featureMatrix.map((row) => (
            <div key={row.label} className="grid grid-cols-[1fr_64px_64px] items-center gap-2 px-5 py-2.5 text-[11px]">
              <span className="text-muted">{row.label}</span>
              <span className="flex justify-center">
                {row.free ? <Check size={13} className="text-jade" /> : <X size={13} className="text-faint/60" />}
              </span>
              <span className="flex justify-center">
                {row.plus ? <Check size={13} className="text-brand" /> : <X size={13} className="text-faint/60" />}
              </span>
            </div>
          ))}
          <div className="grid grid-cols-[1fr_64px_64px] gap-2 bg-sunken/40 px-5 py-1.5 text-[9.5px] font-medium uppercase tracking-[0.14em] text-faint">
            <span />
            <span className="text-center">{ar ? "مجانية" : "Free"}</span>
            <span className="text-center text-brand">{ar ? "بلس" : "Plus"}</span>
          </div>
        </div>
      </section>

      {/* manual activation */}
      <section className="card p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="font-display text-[15px] font-semibold text-ink">
              {ar ? "التفعيل اليدوي" : "Manual activation"}
            </h2>
            <p className="mt-1 max-w-xl text-[10.5px] leading-relaxed text-muted">
              {ar
                ? "حوّل المبلغ ثم أرسل الطلب وأكّد عبر واتساب. نفعّل حسابك يدوياً بعد التحقق."
                : "Transfer the amount, submit the request and confirm on WhatsApp. We activate your account manually after checking."}
            </p>
          </div>
          <ShieldCheck size={16} className="shrink-0 text-jade" />
        </div>

        <div className="mt-4 grid gap-2.5 sm:grid-cols-2">
          {activation.momoNumber ? (
            <div className="rounded-2xl border border-line/10 bg-sunken/40 px-3.5 py-3">
              <p className="label text-[9.5px]">MTN MoMo</p>
              <p className="mt-1.5 font-display text-[14px] font-semibold tabular-nums text-ink" dir="ltr">
                {activation.momoNumber}
              </p>
            </div>
          ) : null}
          {activation.localTransferInfo ? (
            <div className="rounded-2xl border border-line/10 bg-sunken/40 px-3.5 py-3">
              <p className="label text-[9.5px]">{ar ? "تحويل محلي" : "Local transfer"}</p>
              <p className="mt-1.5 whitespace-pre-line text-[11.5px] text-ink">{activation.localTransferInfo}</p>
            </div>
          ) : null}
        </div>

        {!activation.hasDetails && (
          <div className="mt-3 rounded-2xl border border-line/10 bg-sunken/40 px-3.5 py-3">
            <p className="text-[11px] font-medium text-ink">
              {ar ? "تفاصيل الدفع تُرسل عبر الدعم." : "Payment details are shared through Support."}
            </p>
            <p className="mt-1 text-[10px] leading-relaxed text-muted">
              {ar
                ? "راسلنا عبر واتساب أو البريد لمعرفة رقم MTN MoMo أو بيانات التحويل المحلي."
                : "Message us on WhatsApp or email to get the MTN MoMo number or local transfer details."}
            </p>
            <a
              href={supportHref()}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-2 inline-flex items-center gap-1.5 text-[10.5px] font-semibold text-brand hover:underline"
            >
              <MessageCircle size={12} /> {supportLabel()}
            </a>
          </div>
        )}

        <div className="mt-4 grid gap-3.5 sm:grid-cols-2">
          <div>
            <span className="label">{ar ? "طريقة الدفع" : "Payment method"}</span>
            <div className="mt-1.5">
              <Segmented
                value={method}
                onChange={(next: UpgradeMethod) => setMethod(next)}
                options={[
                  { value: "mtn_momo", label: "MTN MoMo" },
                  { value: "local_transfer", label: ar ? "تحويل محلي" : "Local transfer" },
                  { value: "whatsapp", label: "WhatsApp" },
                ]}
                className="w-full [&>button]:flex-1"
              />
            </div>
          </div>
          <Field label={ar ? "رقم المرجع / الإيصال" : "Reference / receipt code"} hint={t("common.optional")}>
            <input
              className="field"
              value={reference}
              onChange={(event) => setReference(event.target.value)}
              placeholder={ar ? "مثال: 123456" : "e.g. 123456"}
              dir="ltr"
            />
          </Field>
        </div>

        {isDemo && (
          <p className="mt-3 rounded-xl border border-amber/25 bg-amber/[0.06] px-3 py-2 text-[10px] leading-relaxed text-amber">
            {ar
              ? "وضع العرض التجريبي: إرسال الطلب معطل للمعاينة فقط. أنشئ حساباً لتفعيل الطلبات."
              : "Live demo: submitting a request is preview only. Create an account to send real requests."}
          </p>
        )}

        <div className="mt-4 flex flex-col gap-2 sm:flex-row">
          <button
            type="button"
            onClick={() => void submitRequest()}
            disabled={busy || !canSubmit}
            className={cn("btn-ghost flex-1 py-2.5 text-[11.5px]", (busy || !canSubmit) && "opacity-60")}
          >
            {busy
              ? ar
                ? "جارٍ الإرسال…"
                : "Submitting…"
              : ar
                ? "إرسال طلب التفعيل"
                : "Submit Upgrade Request"}
          </button>
          <a
            href={contactUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="btn-primary flex-1 py-2.5 text-[11.5px]"
          >
            <MessageCircle size={14} />
            {contactIsWhatsapp
              ? ar
                ? "تأكيد عبر واتساب"
                : "Confirm on WhatsApp"
              : ar
                ? "مراسلة الدعم"
                : "Contact Support"}
          </a>
        </div>
        <p className="mt-2 text-[9.5px] leading-relaxed text-faint">
          {ar
            ? "لا نستخدم أي بوابة دفع ولا نخزّن بيانات بطاقات. التفعيل يدوي بالكامل."
            : "No payment gateway is used and no card details are stored. Activation is fully manual."}
        </p>
      </section>

      {/* plan card mirror for consistent status in settings */}
      <div className="grid gap-3.5 md:grid-cols-2">
        <PlanStatusCard />
        <section className="card flex flex-col justify-between p-5">
          <div>
            <h2 className="font-display text-[14px] font-semibold text-ink">
              {ar ? "أسئلة سريعة" : "Quick answers"}
            </h2>
            <ul className="mt-3 space-y-2.5 text-[10.5px] leading-relaxed text-muted">
              <li>
                <span className="font-semibold text-ink">{ar ? "ماذا يحدث عند انتهاء بلس؟" : "What happens when Plus expires?"}</span>{" "}
                {ar
                  ? "تبقى كل مساحاتك وسجلاتك مفتوحة للقراءة والتعديل. تُقفل فقط إنشاء مساحة جديدة والتصدير."
                  : "All your spaces and records stay open to view and edit. Only creating a new space and exports are locked."}
              </li>
              <li>
                <span className="font-semibold text-ink">{ar ? "هل يمكنني الانضمام لمساحة أخرى؟" : "Can I still join another space?"}</span>{" "}
                {ar
                  ? "نعم. الانضمام لمساحات الآخرين غير محدود دائماً."
                  : "Yes. Joining other members' spaces is always unlimited."}
              </li>
              <li>
                <span className="font-semibold text-ink">{ar ? "كيف يتم التفعيل؟" : "How is Plus activated?"}</span>{" "}
                {ar
                  ? "أرسل الطلب ثم أكّده عبر واتساب. نفعّل الحساب بعد التحقق من الدفع."
                  : "Submit the request, then confirm on WhatsApp. We activate the account after checking the payment."}
              </li>
            </ul>
          </div>
          <Link href="/settings" className="mt-4 text-[10.5px] font-medium text-faint hover:text-brand">
            {ar ? "العودة إلى الإعدادات" : "Back to Settings"}
          </Link>
        </section>
      </div>
    </div>
  );
}
