"use client";

import { Clock, Crown, Sparkles } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/primitives";
import { formatDate } from "@/lib/format";
import { countOwnedSpaces, resolvePlanStatus } from "@/lib/plans";
import { useMizanData, useMizanUi } from "@/lib/store";

export interface UpgradeRequestSummary {
  id: string;
  method: string;
  reference_code: string | null;
  note: string | null;
  status: "pending" | "approved" | "rejected";
  created_at: string;
}

/** Loads the signed-in user's own upgrade requests in cloud mode only. */
export function useUpgradeRequests(enabled: boolean) {
  const [requests, setRequests] = useState<UpgradeRequestSummary[]>([]);
  const [loading, setLoading] = useState(false);

  const load = async () => {
    if (!enabled) return;
    setLoading(true);
    try {
      const api = await import("@/lib/supabase/api");
      const rows = await api.fetchMyUpgradeRequests();
      setRequests(rows as UpgradeRequestSummary[]);
    } catch {
      /* table may not exist yet — keep the UI calm */
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!enabled) {
      setRequests([]);
      return;
    }
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled]);

  return { requests, loading, reload: load, setRequests };
}

const STATUS_LABEL: Record<string, { en: string; ar: string }> = {
  pending: { en: "Pending review", ar: "بانتظار المراجعة" },
  approved: { en: "Approved", ar: "تمت الموافقة" },
  rejected: { en: "Rejected", ar: "مرفوض" },
};

export function PlanStatusCard() {
  const { state, locale, cloudMode } = useMizanData();
  const { t } = useMizanUi();
  const me = state.profile;
  const ar = locale === "ar";
  const isDemo = state.session.signedIn && state.session.mode === "demo";
  const canQuery = cloudMode && !isDemo && state.session.signedIn;
  const { requests, loading } = useUpgradeRequests(canQuery);

  const status = resolvePlanStatus(
    me.plan ?? "free",
    me.planExpiresAt ?? null,
    countOwnedSpaces(state.groups, me.id),
  );
  const latest = requests[0];
  const pending = requests.find((request) => request.status === "pending");

  return (
    <section className="card p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-[15px] font-semibold tracking-tight text-ink">
            {ar ? "الخطة" : "Plan"}
          </h2>
          <p className="mt-1 text-[10.5px] leading-relaxed text-muted">
            {ar
              ? "ميزان بلس يفتح المساحات الإضافية وتصدير PDF وCSV."
              : "Mizan Plus unlocks extra shared spaces and PDF/CSV exports."}
          </p>
        </div>
        <span
          className={
            status.isPlus
              ? "flex h-9 w-9 items-center justify-center rounded-xl border border-brand/25 bg-brand/10 text-brand"
              : "flex h-9 w-9 items-center justify-center rounded-xl border border-line/10 bg-sunken/60 text-faint"
          }
        >
          {status.isPlus ? <Crown size={16} /> : <Sparkles size={16} />}
        </span>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        {status.isPlus ? (
          <Badge tone="brand" dot>
            {ar ? "ميزان بلس" : "Mizan Plus"}
          </Badge>
        ) : status.isExpired ? (
          <Badge tone="pending" dot>
            {ar ? "انتهى بلس" : "Plus expired"}
          </Badge>
        ) : (
          <Badge tone="neutral" dot>
            {ar ? "مجانية" : "Free"}
          </Badge>
        )}
        {isDemo && (
          <Badge tone="pending">{ar ? "عرض تجريبي" : "Live demo"}</Badge>
        )}
        {status.isPlus && me.planExpiresAt && (
          <span className="flex items-center gap-1 text-[10px] text-faint">
            <Clock size={10} />
            {ar ? "ينتهي في " : "Ends "}
            {formatDate(me.planExpiresAt, locale)}
          </span>
        )}
      </div>

      {status.isExpired && (
        <p className="mt-2.5 rounded-xl border border-amber/25 bg-amber/[0.06] px-3 py-2 text-[10px] leading-relaxed text-amber">
          {ar
            ? "مساحاتك الحالية تبقى مفتوحة. لإنشاء مساحة جديدة أو تصدير الكشوف، جدّد ميزان بلس."
            : "Your existing spaces stay open. Renew Mizan Plus to create another space or export statements."}
        </p>
      )}

      {isDemo && (
        <p className="mt-2.5 rounded-xl border border-line/10 bg-sunken/40 px-3 py-2 text-[10px] leading-relaxed text-faint">
          {ar
            ? "وضع العرض التجريبي: إرسال الطلب معاينة فقط، والتصدير متاح كمعاينة بلس."
            : "Live demo: upgrade requests are preview only and exports run as a Plus preview."}
        </p>
      )}

      {latest && (
        <div className="mt-3 flex items-center justify-between gap-2 rounded-xl border border-line/10 bg-sunken/40 px-3 py-2 text-[10px]">
          <span className="text-faint">
            {loading
              ? ar
                ? "جارٍ التحميل…"
                : "Loading…"
              : ar
                ? "آخر طلب تفعيل"
                : "Latest upgrade request"}
          </span>
          <Badge tone={latest.status === "approved" ? "positive" : latest.status === "pending" ? "pending" : "negative"}>
            {(STATUS_LABEL[latest.status] ?? STATUS_LABEL.pending)[ar ? "ar" : "en"]}
          </Badge>
        </div>
      )}

      {!latest && loading && (
        <p className="mt-3 text-[10px] text-faint">{ar ? "جارٍ تحميل الطلبات…" : "Loading requests…"}</p>
      )}

      <Link
        href="/pricing"
        className="btn-ghost mt-3 w-full justify-between px-3.5 py-2 text-[11px]"
      >
        <span>{status.isExpired ? (ar ? "تجديد ميزان بلس" : "Renew Mizan Plus") : ar ? "عرض الأسعار والتفعيل" : "View plans & activation"}</span>
        <span className="text-[10px] text-faint">/pricing</span>
      </Link>
    </section>
  );
}
