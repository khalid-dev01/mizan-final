"use client";

import { ArrowLeft, Moon, Sun } from "lucide-react";
import Link from "next/link";
import { BrandLockup } from "@/components/brand/logo";
import { FadeIn } from "@/components/ui/motion";
import { supportHref, supportLabel } from "@/lib/support";
import { useMizan } from "@/lib/store";
import type { Locale } from "@/lib/types";
import { cn } from "@/lib/utils";

interface LegalSection {
  heading: { en: string; ar: string };
  body: { en: string; ar: string }[];
}

const PRIVACY: LegalSection[] = [
  {
    heading: { en: "Overview", ar: "نظرة عامة" },
    body: [
      {
        en: "MIZAN is a personal and shared household finance app. This policy explains what data we handle, why we handle it, and the choices you have.",
        ar: "ميزان تطبيق للمالية الشخصية والمصاريف المشتركة للبيت. توضح هذه السياسة ما البيانات التي نتعامل معها، ولماذا، وما الخيارات المتاحة لك.",
      },
    ],
  },
  {
    heading: { en: "Data we store", ar: "البيانات التي نحفظها" },
    body: [
      {
        en: "Account details: your name and email address, from Google sign-in or email sign-up, plus your @username. Finance data you enter: personal wallet transactions, budgets, groups (shared spaces), expenses, shares, settlements and audit entries. Optional files: receipt images you attach.",
        ar: "بيانات الحساب: اسمك وبريدك الإلكتروني من الدخول عبر Google أو التسجيل بالبريد، بالإضافة إلى اسم @المستخدم. البيانات المالية التي تدخلها: معاملات المحفظة الشخصية والميزانيات والمجموعات (المساحات المشتركة) والمصروفات والحصص والتسويات وسجل التدقيق. ملفات اختيارية: صور الإيصالات التي ترفقها.",
      },
      {
        en: "Push notification subscriptions if you enable notifications. Your PIN, if you set one, is stored only as a protected hash on the server, never as plain text.",
        ar: "اشتراكات الإشعارات الفورية إذا فعّلت الإشعارات. رمز PIN الخاص بك، إن عيّنته، يُحفظ فقط كبصمة محمية على الخادم وليس كنص صريح أبداً.",
      },
      {
        en: "Device preferences such as language, theme and whether a PIN lock is enabled are kept in your browser.",
        ar: "تفضيلات الجهاز مثل اللغة والنمط وتفعيل قفل PIN تُحفظ في متصفحك.",
      },
    ],
  },
  {
    heading: { en: "How we use it and payments", ar: "كيف نستخدم البيانات والمدفوعات" },
    body: [
      {
        en: "We use this data only to run your wallet and shared ledgers, sign you in, send alerts you asked for, and keep the audit trail. We do not sell personal data or use it for advertising.",
        ar: "نستخدم هذه البيانات فقط لتشغيل محفظتك ودفاترك المشتركة وتسجيل دخولك وإرسال التنبيهات التي طلبتها وحفظ سجل التدقيق. لا نبيع البيانات الشخصية ولا نستخدمها للإعلانات.",
      },
      {
        en: "There are currently no online payment gateways in MIZAN. Mizan Plus activation is manual only and happens outside the app.",
        ar: "لا توجد حالياً بوابات دفع إلكترونية في ميزان. تفعيل ميزان بلس يدوي فقط ويتم خارج التطبيق.",
      },
    ],
  },
  {
    heading: { en: "Third-party services", ar: "الخدمات الخارجية" },
    body: [
      {
        en: "Supabase is used for authentication and the database. Vercel is used to host the app.",
        ar: "نستخدم Supabase للمصادقة وقاعدة البيانات. ونستخدم Vercel لاستضافة التطبيق.",
      },
      {
        en: "api.frankfurter.dev is used solely to fetch exchange rates. No personal data is sent to it.",
        ar: "نستخدم api.frankfurter.dev فقط لجلب أسعار الصرف. لا تُرسل إليه أي بيانات شخصية.",
      },
    ],
  },
  {
    heading: { en: "Storage and security", ar: "التخزين والأمان" },
    body: [
      {
        en: "Account data is stored in Supabase with row-level security. Receipts live in a private bucket and are shared through short-lived signed links. PIN verification runs on the server; the PIN hash is never sent to the browser.",
        ar: "تُحفظ بيانات الحساب في Supabase مع أمان على مستوى الصفوف. الإيصالات في مخزن خاص وتُشارك عبر روابط موقّعة قصيرة الأجل. التحقق من PIN يجري على الخادم، ولا تُرسل بصمة PIN إلى المتصفح أبداً.",
      },
    ],
  },
  {
    heading: { en: "Live demo mode", ar: "النسخة التجريبية" },
    body: [
      {
        en: "The live demo runs only in your browser. Demo data is kept in local storage, sends no requests to Supabase, and can be cleared at any time by leaving or resetting the demo.",
        ar: "النسخة التجريبية تعمل في متصفحك فقط. بياناتها محفوظة في التخزين المحلي ولا ترسل أي طلبات إلى Supabase، ويمكن مسحها بأي وقت بمغادرة النسخة التجريبية أو إعادة ضبطها.",
      },
    ],
  },
  {
    heading: { en: "Shared spaces", ar: "المساحات المشتركة" },
    body: [
      {
        en: "Members of a shared space see the shared bills, balances and settlements in that space. Your private wallet is never visible to other members. Public profiles only show name, @username and avatar.",
        ar: "يرى أعضاء المساحة المشتركة الفواتير والأرصدة والتسويات في تلك المساحة. محفظتك الشخصية لا تظهر أبداً للأعضاء الآخرين. الملفات العامة تعرض الاسم واسم @المستخدم والصورة فقط.",
      },
    ],
  },
  {
    heading: { en: "Account and data deletion", ar: "حذف الحساب والبيانات" },
    body: [
      {
        en: "You can delete your account permanently from Settings once every shared balance is settled to zero. You can also request deletion of your account or data by emailing our support address below. We will act on the request from the email linked to your account.",
        ar: "يمكنك حذف حسابك نهائياً من الإعدادات عندما تكون كل الأرصدة المشتركة صفراً. ويمكنك أيضاً طلب حذف حسابك أو بياناتك بمراسلة بريد الدعم أدناه. سننفّذ الطلب من البريد المرتبط بحسابك.",
      },
    ],
  },
];

const TERMS: LegalSection[] = [
  {
    heading: { en: "Acceptance", ar: "الموافقة" },
    body: [
      {
        en: "By creating an account or using MIZAN, you agree to these terms. If you do not agree, do not use the service.",
        ar: "بإنشاء حساب أو استخدام ميزان، فإنك توافق على هذه الشروط. إن لم توافق، فلا تستخدم الخدمة.",
      },
    ],
  },
  {
    heading: { en: "Your account", ar: "حسابك" },
    body: [
      {
        en: "Keep your email and password safe. You are responsible for activity performed under your account, including actions taken with your PIN or biometric unlock.",
        ar: "احفظ بريدك وكلمة المرور بأمان. أنت مسؤول عن أي نشاط يجري من خلال حسابك، بما فيه الإجراءات التي تتم برمز PIN أو بالبصمة.",
      },
    ],
  },
  {
    heading: { en: "Fair use", ar: "الاستخدام العادل" },
    body: [
      {
        en: "Do not use MIZAN for unlawful activity or to mislead other members. Shared expenses cannot be deleted; edits are recorded in the audit trail so every member can see what changed.",
        ar: "لا تستخدم ميزان في أنشطة غير قانونية أو للتضليل على الأعضاء الآخرين. لا يمكن حذف المصروفات المشتركة، والتعديلات تُسجَّل في سجل التدقيق ليرى كل عضو ما تغيّر.",
      },
    ],
  },
  {
    heading: { en: "Shared spaces and settlements", ar: "المساحات المشتركة والتسويات" },
    body: [
      {
        en: "Balances are calculated from what members enter. MIZAN records settlements as a two-step confirmation, but it does not move money. Actual payments happen between members outside the app.",
        ar: "تُحسب الأرصدة من البيانات التي يدخلها الأعضاء. يسجّل ميزان التسويات بتأكيد من خطوتين، لكنه لا ينقل الأموال. الدفع الفعلي يجري بين الأعضاء خارج التطبيق.",
      },
    ],
  },
  {
    heading: { en: "Live demo mode", ar: "النسخة التجريبية" },
    body: [
      {
        en: "Demo data is sample data stored only in your browser. It is not connected to your real account and can be reset at any time.",
        ar: "بيانات النسخة التجريبية هي بيانات نموذجية محفوظة في متصفحك فقط. غير مرتبطة بحسابك الحقيقي ويمكن إعادة ضبطها بأي وقت.",
      },
    ],
  },
  {
    heading: { en: "Availability", ar: "توفر الخدمة" },
    body: [
      {
        en: "MIZAN is provided as is. We may update, pause or change features, and we work to keep the service available but cannot guarantee it will always be uninterrupted.",
        ar: "يُقدَّم ميزان كما هو. قد نحدّث المزايا أو نوقفها أو نغيّرها، ونعمل على إبقاء الخدمة متاحة لكن لا نضمن استمرارها دون انقطاع دائماً.",
      },
    ],
  },
  {
    heading: { en: "Ending your use", ar: "إنهاء الاستخدام" },
    body: [
      {
        en: "You can delete your account from Settings once all shared balances are zero. We may suspend accounts that break these terms or put other members at risk.",
        ar: "يمكنك حذف حسابك من الإعدادات عندما تكون كل الأرصدة المشتركة صفراً. وقد نوقف الحسابات التي تخالف هذه الشروط أو تعرّض الأعضاء الآخرين للخطر.",
      },
    ],
  },
];

export function LegalPage({ kind }: { kind: "privacy" | "terms" }) {
  const { t, locale, state, setLocale, setTheme } = useMizan();
  const isDark = state.preferences.theme === "dark";
  const sections = kind === "privacy" ? PRIVACY : TERMS;
  const title = kind === "privacy" ? t("legal.privacyTitle") : t("legal.termsTitle");
  const pick = (value: { en: string; ar: string }, lang: Locale) => (lang === "ar" ? value.ar : value.en);

  return (
    <div className="relative z-10 mx-auto flex min-h-dvh w-full max-w-3xl flex-col px-5 py-6 sm:px-8 sm:py-10">
      <header className="flex items-center justify-between gap-3">
        <Link href="/" aria-label={t("legal.backHome")}>
          <BrandLockup showTagline />
        </Link>
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-0.5 rounded-full border border-line/10 bg-sunken/60 p-0.5">
            {(["en", "ar"] as const).map((code) => (
              <button
                key={code}
                type="button"
                onClick={() => setLocale(code)}
                className={cn(
                  "rounded-full px-2.5 py-1 text-[10px] font-semibold uppercase transition",
                  locale === code ? "bg-raised text-ink" : "text-faint hover:text-ink",
                )}
              >
                {code === "en" ? "EN" : "ع"}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setTheme(isDark ? "light" : "dark")}
            aria-label={t("common.theme")}
            className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-line/10 bg-surface/60 text-muted transition hover:text-ink"
          >
            {isDark ? <Sun size={14} /> : <Moon size={14} />}
          </button>
        </div>
      </header>

      <FadeIn className="mt-8">
        <p className="text-[10.5px] font-medium uppercase tracking-[0.16em] text-faint">
          {t("legal.updated")}
        </p>
        <h1 className="mt-2 font-display text-[28px] font-semibold leading-tight tracking-[-0.03em] text-ink sm:text-[34px]">
          {title}
        </h1>
      </FadeIn>

      <div className="card mt-6 space-y-5 p-5 sm:p-7">
        {sections.map((section, index) => (
          <FadeIn key={section.heading.en} delay={0.04 * index}>
            <section>
              <h2 className="font-display text-[15px] font-semibold tracking-tight text-ink">
                {pick(section.heading, locale)}
              </h2>
              <div className="mt-1.5 space-y-2">
                {section.body.map((paragraph) => (
                  <p key={paragraph.en} className="text-[12px] leading-relaxed text-muted">
                    {pick(paragraph, locale)}
                  </p>
                ))}
              </div>
            </section>
          </FadeIn>
        ))}

        <div className="border-t border-line/10 pt-4">
          <p className="text-[11px] leading-relaxed text-muted">{t("legal.contact")}</p>
          <a
            href={supportHref()}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-1.5 inline-flex items-center gap-1.5 text-[11.5px] font-semibold text-brand hover:underline"
          >
            {supportLabel()}
          </a>
        </div>
      </div>

      <footer className="mt-6 flex flex-wrap items-center justify-between gap-3 text-[10.5px] text-faint">
        <Link href="/" className="inline-flex items-center gap-1.5 font-medium transition hover:text-brand">
          <ArrowLeft size={12} className="rtl:rotate-180" /> {t("legal.backHome")}
        </Link>
        <div className="flex items-center gap-4">
          <Link href="/privacy" className={cn("transition hover:text-brand", kind === "privacy" && "text-ink")}>
            {t("footer.privacy")}
          </Link>
          <Link href="/terms" className={cn("transition hover:text-brand", kind === "terms" && "text-ink")}>
            {t("footer.terms")}
          </Link>
        </div>
      </footer>
    </div>
  );
}
