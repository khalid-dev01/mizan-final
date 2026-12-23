"use client";

import { useEffect } from "react";
import Link from "next/link";
import { RotateCw } from "lucide-react";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <html lang="ar" dir="rtl">
      <body className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-canvas px-6 text-center text-ink">
        <p className="font-display text-[11px] font-semibold uppercase tracking-[0.3em] text-brand">MIZAN</p>
        <h1 className="font-display text-xl font-semibold">حدث خطأ غير متوقع</h1>
        <p className="max-w-sm text-xs leading-relaxed text-muted">
          تعذّر تحميل الصفحة. حاول مرة أخرى بعد لحظات.
        </p>
        {error.digest && <p className="text-[10px] uppercase tracking-wide text-faint">{error.digest}</p>}
        <div className="flex gap-2">
          <button type="button" onClick={reset} className="btn-primary py-2 text-[11px]">
            <RotateCw size={12} /> إعادة المحاولة
          </button>
          <Link href="/" className="btn-ghost py-2 text-[11px]">
            الرئيسية
          </Link>
        </div>
      </body>
    </html>
  );
}