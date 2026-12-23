"use client";

import Link from "next/link";
import { RotateCw } from "lucide-react";

export default function RootError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-3 px-6 text-center">
      <p className="font-display text-[11px] font-semibold uppercase tracking-[0.3em] text-brand">MIZAN</p>
      <h1 className="font-display text-xl font-semibold text-ink">حدث خطأ غير متوقع</h1>
      <p className="max-w-sm text-xs leading-relaxed text-muted">
        تعذّر تحميل الصفحة. حاول مرة أخرى بعد لحظات.
      </p>
      <div className="flex gap-2">
        <button type="button" onClick={reset} className="btn-primary mt-1 py-2 text-[11px]">
          <RotateCw size={12} /> إعادة المحاولة
        </button>
        <Link href="/" className="btn-ghost mt-1 py-2 text-[11px]">الرئيسية</Link>
      </div>
    </main>
  );
}
