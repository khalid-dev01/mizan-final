"use client";

import { AnimatePresence, motion } from "framer-motion";
import { ArrowDownLeft, ArrowUpRight, Plus, Users } from "lucide-react";
import { useEffect, useState } from "react";
import { GroupExpenseForm, PersonalTxnForm } from "@/components/expense-form";
import { Modal } from "@/components/ui/primitives";
import { useMizanData, useMizanUi } from "@/lib/store";
import { cn } from "@/lib/utils";

type Tab = "expense" | "income" | "group";

export function QuickAdd() {
  const { state } = useMizanData();
  const { quickAdd, closeQuickAdd, t } = useMizanUi();
  const [tab, setTab] = useState<Tab>("expense");

  const myGroups = state.groups.filter((group) =>
    group.members.some((member) => member.userId === state.profile.id),
  );

  useEffect(() => {
    if (quickAdd) setTab(quickAdd.tab);
  }, [quickAdd]);

  const tabs: { id: Tab; label: string; icon: typeof Plus }[] = [
    { id: "expense", label: t("form.expenseTab"), icon: ArrowDownLeft },
    { id: "income", label: t("form.incomeTab"), icon: ArrowUpRight },
    { id: "group", label: t("form.groupTab"), icon: Users },
  ];

  return (
    <Modal
      open={Boolean(quickAdd)}
      onClose={closeQuickAdd}
      title={t("nav.quickAdd")}
      description={state.profile.baseCurrency !== "EGP" ? undefined : undefined}
      size="md"
    >
      <div className="mb-4 flex gap-1 rounded-2xl border border-line/10 bg-sunken/60 p-1">
        {tabs.map((item) => {
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={cn(
                "relative flex flex-1 items-center justify-center gap-1.5 rounded-xl px-2 py-2 text-[11px] font-semibold transition-colors",
                active ? "text-brand-ink" : "text-muted hover:text-ink",
              )}
            >
              {active && (
                <motion.span
                  layoutId="quickadd-tab"
                  className="absolute inset-0 rounded-xl bg-brand"
                  transition={{ type: "spring", stiffness: 420, damping: 34 }}
                />
              )}
              <span className="relative flex items-center gap-1.5">
                <item.icon size={12} />
                {item.label}
              </span>
            </button>
          );
        })}
      </div>

      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={tab}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.18 }}
        >
          {tab === "group" ? (
            myGroups.length > 0 ? (
              <GroupExpenseForm
                groups={myGroups}
                initialGroupId={quickAdd?.groupId}
                onDone={closeQuickAdd}
              />
            ) : (
              <div className="rounded-2xl border border-dashed border-line/15 p-8 text-center">
                <p className="text-xs text-muted">{t("form.noGroup")}</p>
                <a href="/groups" className="btn-primary mt-3 inline-flex">
                  {t("groups.create")}
                </a>
              </div>
            )
          ) : (
            <PersonalTxnForm type={tab} onDone={closeQuickAdd} />
          )}
        </motion.div>
      </AnimatePresence>
    </Modal>
  );
}
