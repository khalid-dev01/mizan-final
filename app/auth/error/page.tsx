"use client";

import { CircleAlert } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { BrandLockup } from "@/components/brand/logo";
import { supportHref } from "@/lib/support";
import { useMizan } from "@/lib/store";

export default function AuthErrorPage() {
  const { t } = useMizan();
  const [code, setCode] = useState("");

  useEffect(() => {
    try {
      setCode(new URLSearchParams(window.location.search).get("code") ?? "");
    } catch {
      setCode("");
    }
  }, []);

  const detail =
    code === "cancelled"
      ? t("authError.cancelled")
      : code === "config"
        ? t("authError.config")
        : ["missing_code", "exchange", "verify", "invalid"].includes(code)
          ? t("authError.invalid")
          : t("authError.body");

  return (
    <div className="relative z-10 flex min-h-dvh items-center justify-center px-5 py-10">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0"
        style={{ background: "radial-gradient(60% 45% at 50% 0%, rgb(var(--rose) / 0.12), transparent 70%)" }}
      />
      <div className="relative w-full max-w-[420px]">
        <div className="mb-6 flex justify-center">
          <BrandLockup showTagline />
        </div>
        <div className="card p-6">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-rose/25 bg-rose/[0.08] text-rose">
            <CircleAlert size={19} />
          </div>
          <h1 className="mt-3 font-display text-xl font-semibold tracking-[-0.02em] text-ink">
            {t("authError.title")}
          </h1>
          <p
            role="alert"
            className="mt-3 flex items-start gap-2 rounded-xl border border-rose/25 bg-rose/[0.06] px-3 py-2.5 text-[11px] leading-relaxed text-rose"
          >
            <CircleAlert size={12} className="mt-0.5 shrink-0" /> {detail}
          </p>
          <p className="mt-3 text-[10.5px] leading-relaxed text-faint">{t("authError.body")}</p>
          <div className="mt-5 flex flex-col gap-2">
            <Link href="/" className="btn-primary w-full justify-center py-2.5 text-[11.5px]">
              {t("authError.back")}
            </Link>
            <a
              href={supportHref()}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-ghost w-full justify-center py-2.5 text-[11.5px]"
            >
              {t("footer.support")}
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
