"use client";

import { ChevronDown, Plus, Trash2, TriangleAlert } from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Field, Segmented, Switch } from "@/components/ui/primitives";
import { useMizanUi } from "@/lib/store";
import { supabase } from "@/lib/supabase/client";
import { isCloudConfigured } from "@/lib/supabase/config";

const MAX_ALERTS = 10;

type ScheduleType = "once" | "weekly" | "monthly";

const WEEKDAY_KEYS = [
  "group.alertsWeekday0",
  "group.alertsWeekday1",
  "group.alertsWeekday2",
  "group.alertsWeekday3",
  "group.alertsWeekday4",
  "group.alertsWeekday5",
  "group.alertsWeekday6",
] as const;

interface GroupAlert {
  id: string;
  title: string;
  schedule_type: ScheduleType;
  due_date: string | null;
  day_of_week: number | null;
  day_of_month: number | null;
  target_date: string;
  notify_days_before: number;
  is_active: boolean;
}

async function authHeader(): Promise<Record<string, string>> {
  try {
    const { data } = await supabase().auth.getSession();
    const token = data.session?.access_token;
    return token ? { authorization: `Bearer ${token}` } : {};
  } catch {
    return {};
  }
}

/**
 * "Alerts & Reminders" card inside a space. Members add a reminder with one of
 * three schedules — a single date, a weekday, or a day 1–28 of each month — then
 * toggle or delete it. Admins also get the master switch that pauses every alert
 * push for the space.
 */
export function GroupAlertsCard({ groupId, isAdmin }: { groupId: string; isAdmin: boolean }) {
  const { t, toast } = useMizanUi();
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [alerts, setAlerts] = useState<GroupAlert[]>([]);
  const [enabled, setEnabled] = useState(true);
  const [masterSaving, setMasterSaving] = useState(false);

  const [title, setTitle] = useState("");
  const [scheduleType, setScheduleType] = useState<ScheduleType>("monthly");
  const [day, setDay] = useState(1);
  const [dayOfWeek, setDayOfWeek] = useState(1);
  const [dueDate, setDueDate] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const fetchAlerts = useCallback(async () => {
    if (!isCloudConfigured) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/group-alerts?groupId=${encodeURIComponent(groupId)}`, {
        headers: await authHeader(),
      });
      if (!res.ok) return;
      const json = (await res.json()) as { alerts?: GroupAlert[]; enabled?: boolean };
      setAlerts(Array.isArray(json.alerts) ? json.alerts : []);
      setEnabled(json.enabled !== false);
    } finally {
      setLoading(false);
    }
  }, [groupId]);

  useEffect(() => {
    if (!open) return;
    void fetchAlerts();
  }, [open, fetchAlerts]);

  const setMaster = async (next: boolean) => {
    setMasterSaving(true);
    setError("");
    try {
      const res = await fetch("/api/group-alerts", {
        method: "PATCH",
        headers: { "content-type": "application/json", ...(await authHeader()) },
        body: JSON.stringify({ groupId, enabled: next }),
      });
      if (!res.ok) {
        setError(t("group.alertsToggleFailed"));
        return;
      }
      setEnabled(next);
      toast(t("group.alertsSaved"));
    } catch {
      setError(t("group.alertsToggleFailed"));
    } finally {
      setMasterSaving(false);
    }
  };

  const addAlert = async (event: FormEvent) => {
    event.preventDefault();
    const clean = title.trim();
    if (!clean) {
      setError(t("group.alertsTitleRequired"));
      return;
    }
    if (scheduleType === "once" && !dueDate) {
      setError(t("group.alertsDueDateRequired"));
      return;
    }
    setSaving(true);
    setError("");
    try {
      const payload: Record<string, unknown> = {
        groupId,
        title: clean,
        schedule_type: scheduleType,
      };
      if (scheduleType === "once") payload.due_date = dueDate;
      if (scheduleType === "weekly") payload.day_of_week = dayOfWeek;
      if (scheduleType === "monthly") payload.day_of_month = day;

      const res = await fetch("/api/group-alerts", {
        method: "POST",
        headers: { "content-type": "application/json", ...(await authHeader()) },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const json = (await res.json().catch(() => ({}))) as { error?: string; code?: string };
        setError(
          json.code === "limit"
            ? t("group.alertsLimit", { n: MAX_ALERTS })
            : json.code === "date"
              ? t("group.alertsDueDateRequired")
              : json.error || t("group.alertsSaveFailed"),
        );
        return;
      }
      setTitle("");
      setDay(1);
      setDueDate("");
      await fetchAlerts();
      toast(t("group.alertsSaved"));
    } catch {
      setError(t("group.alertsSaveFailed"));
    } finally {
      setSaving(false);
    }
  };

  const toggleAlert = async (alert: GroupAlert) => {
    setError("");
    try {
      const res = await fetch("/api/group-alerts", {
        method: "PATCH",
        headers: { "content-type": "application/json", ...(await authHeader()) },
        body: JSON.stringify({ id: alert.id, is_active: !alert.is_active }),
      });
      if (!res.ok) {
        setError(t("group.alertsToggleFailed"));
        toast(t("group.alertsToggleFailed"), "warn");
        return;
      }
      await fetchAlerts();
    } catch {
      setError(t("group.alertsToggleFailed"));
    }
  };

  const deleteAlert = async (alert: GroupAlert) => {
    setError("");
    try {
      const res = await fetch(`/api/group-alerts?id=${encodeURIComponent(alert.id)}`, {
        method: "DELETE",
        headers: await authHeader(),
      });
      if (!res.ok) {
        setError(t("group.alertsDeleteFailed"));
        toast(t("group.alertsDeleteFailed"), "warn");
        return;
      }
      await fetchAlerts();
      toast(t("group.alertsDeleted"));
    } catch {
      setError(t("group.alertsDeleteFailed"));
    }
  };

  const weekdayLabel = (value: number | null) =>
    typeof value === "number" && value >= 0 && value <= 6 ? t(WEEKDAY_KEYS[value]) : "—";

  const scheduleLine = (alert: GroupAlert) => {
    if (alert.schedule_type === "once") {
      return (
        <>
          <span>{t("group.alertsOnceOn")}</span>{" "}
          <span className="num text-muted">{alert.due_date ?? alert.target_date}</span>
        </>
      );
    }
    if (alert.schedule_type === "weekly") {
      return (
        <>
          <span>{t("group.alertsWeeklyOn")}</span>{" "}
          <span className="text-muted">{weekdayLabel(alert.day_of_week)}</span>
        </>
      );
    }
    return <span>{t("group.alertsDay", { n: alert.day_of_month ?? "—" })}</span>;
  };

  return (
    <section className="card overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        className="flex min-h-[52px] w-full items-center justify-between gap-3 px-5 py-3.5 text-start"
      >
        <div className="min-w-0">
          <h2 className="font-display text-[13px] font-semibold text-ink">{t("group.alertsTitle")}</h2>
          <p className="mt-0.5 text-[10px] text-faint">{t("group.alertsSub")}</p>
        </div>
        <ChevronDown
          size={15}
          className={`shrink-0 text-muted transition-transform ${open ? "rotate-180" : ""}`}
        />
      </button>

      {open && (
        <div className="space-y-3 border-t border-line/10 px-5 py-4">
          {!isCloudConfigured ? (
            <p className="text-[10.5px] leading-relaxed text-faint">{t("group.alertsNoCloud")}</p>
          ) : (
            <>
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[11px] font-medium text-ink">{t("group.alertsMaster")}</p>
                  <p className="mt-0.5 text-[9.5px] leading-relaxed text-faint">
                    {isAdmin ? t("group.alertsMasterHint") : t("group.alertsAdminOnly")}
                  </p>
                </div>
                <Switch
                  checked={enabled}
                  disabled={!isAdmin || masterSaving}
                  onChange={(next) => void setMaster(next)}
                  label={t("group.alertsMaster")}
                />
              </div>

              <div className="space-y-2 border-t border-line/10 pt-3">
                {loading && <p className="text-[10px] text-faint">{t("common.loading")}</p>}
                {!loading && alerts.length === 0 && (
                  <p className="text-[10px] text-faint">{t("group.alertsEmpty")}</p>
                )}
                {!loading &&
                  alerts.map((alert) => (
                    <div
                      key={alert.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-line/10 bg-sunken/40 px-3 py-2.5"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[11.5px] font-medium text-ink">{alert.title}</p>
                        <p className="text-[9.5px] text-faint">{scheduleLine(alert)}</p>
                      </div>
                      <div className="flex items-center gap-2">
                        <Switch
                          checked={alert.is_active}
                          onChange={() => void toggleAlert(alert)}
                          label={alert.title}
                        />
                        <button
                          type="button"
                          onClick={() => void deleteAlert(alert)}
                          className="btn-compact min-h-[36px] min-w-[36px] text-rose/80 hover:text-rose"
                          aria-label={t("group.alertsDelete")}
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    </div>
                  ))}
              </div>

              <form onSubmit={addAlert} className="space-y-2.5 border-t border-line/10 pt-3">
                <Field label={t("group.alertsTitleLabel")}>
                  <input
                    className="field"
                    value={title}
                    maxLength={120}
                    onChange={(event) => {
                      setTitle(event.target.value);
                      setError("");
                    }}
                    placeholder={t("group.alertsTitlePlaceholder")}
                  />
                </Field>

                <div>
                  <span className="mb-1.5 block text-[11px] font-medium uppercase tracking-[0.12em] text-faint">
                    {t("group.alertsScheduleLabel")}
                  </span>
                  <Segmented
                    size="sm"
                    className="w-full justify-between"
                    value={scheduleType}
                    onChange={(next) => {
                      setScheduleType(next);
                      setError("");
                    }}
                    options={[
                      { value: "once", label: t("group.alertsOnce") },
                      { value: "weekly", label: t("group.alertsWeekly") },
                      { value: "monthly", label: t("group.alertsMonthly") },
                    ]}
                  />
                </div>

                {scheduleType === "once" && (
                  <Field label={t("group.alertsDueDateLabel")}>
                    <input
                      type="date"
                      className="field num"
                      value={dueDate}
                      onChange={(event) => {
                        setDueDate(event.target.value);
                        setError("");
                      }}
                    />
                  </Field>
                )}

                {scheduleType === "weekly" && (
                  <Field label={t("group.alertsWeekdayLabel")}>
                    <select
                      className="field"
                      value={dayOfWeek}
                      onChange={(event) => setDayOfWeek(Number(event.target.value))}
                    >
                      {WEEKDAY_KEYS.map((key, index) => (
                        <option key={key} value={index}>
                          {t(key)}
                        </option>
                      ))}
                    </select>
                  </Field>
                )}

                {scheduleType === "monthly" && (
                  <Field label={t("group.alertsDayLabel")}>
                    <select
                      className="field"
                      value={day}
                      onChange={(event) => setDay(Number(event.target.value))}
                    >
                      {Array.from({ length: 28 }, (_, index) => index + 1).map((value) => (
                        <option key={value} value={value}>
                          {value}
                        </option>
                      ))}
                    </select>
                  </Field>
                )}

                {error && (
                  <p
                    role="alert"
                    className="flex items-start gap-1.5 rounded-xl border border-rose/25 bg-rose/10 px-3 py-2 text-[10.5px] leading-relaxed text-rose"
                  >
                    <TriangleAlert size={12} className="mt-0.5 shrink-0" /> {error}
                  </p>
                )}
                <button
                  type="submit"
                  disabled={saving || alerts.length >= MAX_ALERTS}
                  className="btn-primary min-h-[44px] w-full py-2.5 text-[11px]"
                >
                  <Plus size={13} /> {saving ? t("common.loading") : t("group.alertsAdd")}
                </button>
                {alerts.length >= MAX_ALERTS && (
                  <p className="text-[9.5px] text-faint">{t("group.alertsLimit", { n: MAX_ALERTS })}</p>
                )}
              </form>
            </>
          )}
        </div>
      )}
    </section>
  );
}
