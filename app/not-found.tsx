"use client";

import Link from "next/link";
import { Home } from "lucide-react";

export default function NotFound() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-4 px-6 text-center">
      <p className="font-display text-[11px] font-semibold uppercase tracking-[0.3em] text-brand">MIZAN</p>
      <h1 className="font-display text-3xl font-semibold text-ink">404</h1>
      <p className="max-w-sm text-sm leading-relaxed text-muted">
        الصفحة غير موجودة. ربما تم نقلها أو حذفها.
      </p>
      <Link href="/" className="btn-primary mt-1 py-2 text-[11px]">
        <Home size={12} /> العودة للرئيسية
      </Link>
    </main>
  );
}