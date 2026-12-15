"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  ExternalLink,
  History,
  Pause,
  Play,
  Send,
  Sparkles,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { api, getErrorMessage } from "@/lib/api";
import type { Overview, Student, StudentDetail } from "@/types";

const STAGE_META: Record<string, { label: string; badge: string; step: number }> = {
  LINK_SENT: {
    label: "Waiting Parent Form",
    badge: "bg-sky-500/15 text-sky-300 border-sky-500/30",
    step: 2,
  },
  FORM_SUBMITTED: {
    label: "Waiting App Install",
    badge: "bg-indigo-500/15 text-indigo-300 border-indigo-500/30",
    step: 3,
  },
  APP_LOGGED_IN: {
    label: "In-App Questions",
    badge: "bg-purple-500/15 text-purple-300 border-purple-500/30",
    step: 4,
  },
  ONBOARDED: {
    label: "Onboarded",
    badge: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
    step: 5,
  },
  ESCALATED: {
    label: "Escalated to CRO",
    badge: "bg-red-500/15 text-red-300 border-red-500/30",
    step: 2,
  },
};

const STEPS = ["Triggered", "Parent Form", "App Install", "Questions", "Onboarded"];

function getFutureSummary(stu: Student, maxReminders: number): string {
  if (stu.stage === "ONBOARDED") return "Onboarding complete. Ready for Stage 6 ongoing engagement nudges.";
  if (stu.stage === "ESCALATED") return `Escalated to ${stu.cro_name} after ${stu.reminder_count} reminders. Needs manual follow-up.`;
  if (stu.stage === "APP_LOGGED_IN") return "Waiting for student to finish adaptive onboarding questions in the app.";
  if (stu.is_paused) return "Automation paused by admin — no automatic reminders will fire.";
  if (stu.next_reminder_ist) {
    if (stu.reminder_count >= maxReminders) {
      return `Will auto-escalate to ${stu.cro_name} at ${stu.next_reminder_ist}.`;
    }
    return `Reminder #${stu.reminder_count + 1} scheduled for ${stu.next_reminder_ist}.`;
  }
  return stu.last_reminder_note || "Queued in scheduler.";
}

export default function LivePipelinePage() {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [students, setStudents] = useState<Student[]>([]);
  const [selected, setSelected] = useState<StudentDetail | null>(null);
  const [stageFilter, setStageFilter] = useState("ALL");
  const [maxReminders, setMaxReminders] = useState(3);
  const [toast, setToast] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 4500);
  }, []);

  const refresh = useCallback(async () => {
    try {
      const [ov, stu, cfg] = await Promise.all([
        api.getOverview(),
        api.getStudents(stageFilter),
        api.getConfig(),
      ]);
      setOverview(ov);
      setStudents(stu);
      setMaxReminders(cfg.max_reminders);
    } catch {
      // Backend warming up
    }
  }, [stageFilter]);

  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, 30000);
    return () => clearInterval(timer);
  }, [refresh]);

  async function selectStudent(id: string) {
    try {
      const detail = await api.getStudentDetail(id);
      setSelected(detail);
    } catch (err) {
      showToast(getErrorMessage(err));
    }
  }

  async function handleRunScheduler() {
    setBusy(true);
    try {
      const res = await api.runSchedulerNow();
      showToast(`Scheduler ran: ${res.summary}`);
      await refresh();
      if (selected) await selectStudent(selected.student.id);
    } catch (err) {
      showToast(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleResetClock() {
    setBusy(true);
    try {
      const res = await api.resetClock();
      showToast(`Returned to real IST time: ${res.simulated_now_ist}`);
      await refresh();
    } catch (err) {
      showToast(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AppShell
      title="Live Onboarding Pipeline"
      subtitle="See every student's Past, Present, and Future scheduled actions at a glance."
      overview={overview}
      onRefresh={refresh}
      onRunScheduler={handleRunScheduler}
      onResetClock={handleResetClock}
      busy={busy}
    >
      {toast && (
        <div className="fixed right-5 bottom-5 z-50 max-w-md rounded-xl border border-indigo-500/40 bg-slate-900 px-4 py-3 text-xs font-medium text-indigo-100 shadow-2xl">
          {toast}
        </div>
      )}

      <div className="space-y-6">
        {/* Clean 4-Card Summary */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
            <div className="text-xs text-slate-400">Active in Pipeline</div>
            <div className="mt-1 text-2xl font-bold text-sky-400">
              {(overview?.by_stage.LINK_SENT ?? 0) +
                (overview?.by_stage.FORM_SUBMITTED ?? 0) +
                (overview?.by_stage.APP_LOGGED_IN ?? 0)}
            </div>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
            <div className="text-xs text-slate-400">Onboarded</div>
            <div className="mt-1 text-2xl font-bold text-emerald-400">
              {overview?.by_stage.ONBOARDED ?? 0} ({overview?.metrics.onboarded_pct ?? 0}%)
            </div>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
            <div className="text-xs text-slate-400">Escalated / Attention</div>
            <div className="mt-1 text-2xl font-bold text-amber-400">
              {overview?.open_attention_count ?? 0}
            </div>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
            <div className="text-xs text-slate-400">Delivery Success</div>
            <div className="mt-1 text-2xl font-bold text-white">
              {overview?.metrics.delivery_success_pct ?? 100}%
            </div>
          </div>
        </div>

        {/* Filter Bar + CTA */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-1.5">
            {[
              { key: "ALL", label: "All Students" },
              { key: "LINK_SENT", label: "Waiting Parent Form" },
              { key: "FORM_SUBMITTED", label: "Waiting App Install" },
              { key: "APP_LOGGED_IN", label: "In-App Questions" },
              { key: "ONBOARDED", label: "Onboarded" },
              { key: "ESCALATED", label: "Escalated" },
            ].map((f) => (
              <button
                key={f.key}
                onClick={() => setStageFilter(f.key)}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                  stageFilter === f.key
                    ? "bg-indigo-600 text-white"
                    : "border border-slate-800 bg-slate-900 text-slate-400 hover:text-white"
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          <Link
            href="/simulator"
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-500"
          >
            Open Demo Simulator <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        {/* Clean Student Cards */}
        <div className="space-y-3">
          {students.map((stu) => {
            const meta = STAGE_META[stu.stage] || {
              label: stu.stage,
              badge: "bg-slate-800 text-slate-300",
              step: 1,
            };
            const isSelected = selected?.student.id === stu.id;

            return (
              <div
                key={stu.id}
                onClick={() => selectStudent(stu.id)}
                className={`cursor-pointer rounded-2xl border p-4 transition ${
                  isSelected
                    ? "border-indigo-500/70 bg-indigo-950/20"
                    : "border-slate-800 bg-slate-900/60 hover:border-slate-700"
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-white">{stu.student_name}</span>
                      <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${meta.badge}`}>
                        {meta.label}
                      </span>
                      {stu.is_paused && (
                        <span className="rounded bg-amber-500/20 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
                          PAUSED
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-slate-400">
                      Parent: {stu.parent_name} ({stu.parent_phone}) · Source:{" "}
                      {stu.trigger_source === "PAYMENT_WEBHOOK" ? "Payment Webhook" : "Admin Trial"} · Stuck:{" "}
                      {stu.stuck_hours}h · Reminders: {stu.reminder_count}/{maxReminders}
                    </div>
                    <div className="text-xs text-indigo-300">{getFutureSummary(stu, maxReminders)}</div>
                  </div>

                  {/* Quick Actions */}
                  <div className="flex flex-wrap items-center gap-2" onClick={(e) => e.stopPropagation()}>
                    <Link
                      href={`/onboard/${stu.parent_form_token}`}
                      className="inline-flex items-center gap-1 rounded-lg border border-sky-700/60 bg-sky-950/40 px-3 py-1.5 text-xs font-medium text-sky-300 hover:bg-sky-900/40"
                    >
                      Parent Form <ExternalLink className="h-3 w-3" />
                    </Link>
                    <Link
                      href={`/student-app/${stu.student_app_token}`}
                      className="inline-flex items-center gap-1 rounded-lg border border-indigo-700/60 bg-indigo-950/40 px-3 py-1.5 text-xs font-medium text-indigo-300 hover:bg-indigo-900/40"
                    >
                      Student App <ExternalLink className="h-3 w-3" />
                    </Link>
                    <button
                      title={stu.is_paused ? "Resume automation" : "Pause automation"}
                      onClick={async () => {
                        try {
                          if (stu.is_paused) await api.resumeStudent(stu.id);
                          else await api.pauseStudent(stu.id);
                          await refresh();
                          if (isSelected) await selectStudent(stu.id);
                        } catch (err) {
                          showToast(getErrorMessage(err));
                        }
                      }}
                      className="rounded-lg border border-slate-700 bg-slate-900 p-2 text-slate-300 hover:bg-slate-800"
                    >
                      {stu.is_paused ? (
                        <Play className="h-3.5 w-3.5 text-emerald-400" />
                      ) : (
                        <Pause className="h-3.5 w-3.5 text-amber-400" />
                      )}
                    </button>
                    <button
                      title="Manual resend"
                      onClick={async () => {
                        try {
                          const r = await api.resendStudent(stu.id);
                          showToast(r.resent ? `Manually resent: ${r.step}` : r.message);
                          await refresh();
                          if (isSelected) await selectStudent(stu.id);
                        } catch (err) {
                          showToast(getErrorMessage(err));
                        }
                      }}
                      className="rounded-lg border border-slate-700 bg-slate-900 p-2 text-slate-300 hover:bg-slate-800"
                    >
                      <Send className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {/* Clear 5-Step Progress Bar */}
                <div className="mt-3 grid grid-cols-5 gap-1.5">
                  {STEPS.map((stepLabel, idx) => {
                    const num = idx + 1;
                    const done = stu.stage === "ONBOARDED" || num < meta.step;
                    const active = stu.stage !== "ONBOARDED" && num === meta.step;
                    return (
                      <div key={stepLabel} className="space-y-1">
                        <div
                          className={`h-1.5 rounded-full ${
                            stu.stage === "ESCALATED" && active
                              ? "bg-red-500"
                              : done
                                ? "bg-emerald-500"
                                : active
                                  ? "bg-indigo-400"
                                  : "bg-slate-800"
                          }`}
                        />
                        <div
                          className={`text-[10px] ${
                            done || active ? "font-medium text-slate-300" : "text-slate-600"
                          }`}
                        >
                          {stepLabel}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}

          {students.length === 0 && (
            <div className="rounded-2xl border border-slate-800 bg-slate-900/50 p-10 text-center text-sm text-slate-400">
              No students match this filter.{" "}
              <Link href="/simulator" className="text-indigo-400 hover:underline">
                Create one in the Demo Simulator →
              </Link>
            </div>
          )}
        </div>

        {/* PAST / PRESENT / FUTURE Inspector */}
        {selected && (
          <div className="rounded-2xl border border-slate-800 bg-slate-900/90 p-5">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
              <div>
                <h2 className="text-base font-bold text-white">
                  {selected.student.student_name} — Past / Present / Future
                </h2>
                <p className="text-xs text-slate-400">
                  Entered: {selected.student.created_ist} · CRO: {selected.student.cro_name}
                </p>
              </div>
              <button
                onClick={() => setSelected(null)}
                className="text-xs text-slate-400 hover:text-white"
              >
                Close ✕
              </button>
            </div>

            <div className="mt-5 grid gap-4 lg:grid-cols-3">
              {/* PAST */}
              <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
                <div className="mb-3 flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-300">
                  <History className="h-4 w-4 text-sky-400" />
                  Past (What Happened)
                </div>
                <div className="max-h-64 space-y-2.5 overflow-y-auto pr-1 text-xs">
                  {selected.events.map((ev) => (
                    <div key={ev.id} className="border-l-2 border-slate-700 pl-3">
                      <div className="font-mono text-[10px] text-sky-300">{ev.event_type}</div>
                      <div className="mt-0.5 text-slate-200">{ev.message}</div>
                      <div className="mt-0.5 text-[10px] text-slate-500">{ev.created_ist}</div>
                    </div>
                  ))}
                </div>
              </div>

              {/* PRESENT */}
              <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
                <div className="mb-3 flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-300">
                  <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                  Present (Current State)
                </div>
                <div className="space-y-3 text-xs">
                  <div>
                    <span className="text-slate-400">Current Stage:</span>{" "}
                    <strong className="text-white">
                      {STAGE_META[selected.student.stage]?.label || selected.student.stage}
                    </strong>
                  </div>
                  <div>
                    <span className="text-slate-400">Time in Stage:</span>{" "}
                    <strong className="text-white">{selected.student.stuck_hours} hours</strong>
                  </div>
                  <div>
                    <span className="text-slate-400">Messages Sent:</span>{" "}
                    <strong className="text-white">{selected.notifications.length}</strong>
                  </div>

                  {selected.student.ai_welcome_summary && (
                    <div className="rounded-lg border border-emerald-800/50 bg-emerald-950/30 p-3">
                      <div className="flex items-center gap-1 font-semibold text-emerald-300">
                        <Sparkles className="h-3.5 w-3.5" /> AI Welcome Summary
                      </div>
                      <p className="mt-1 text-slate-200">{selected.student.ai_welcome_summary}</p>
                    </div>
                  )}

                  {selected.student.ai_escalation_brief && (
                    <div className="rounded-lg border border-red-800/50 bg-red-950/30 p-3">
                      <div className="flex items-center gap-1 font-semibold text-red-300">
                        <AlertTriangle className="h-3.5 w-3.5" /> AI CRO Escalation Brief
                      </div>
                      <p className="mt-1 text-slate-200">{selected.student.ai_escalation_brief}</p>
                    </div>
                  )}
                </div>
              </div>

              {/* FUTURE */}
              <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
                <div className="mb-3 flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-300">
                  <CalendarClock className="h-4 w-4 text-indigo-400" />
                  Future (Next Automated Step)
                </div>
                <div className="space-y-3 text-xs">
                  <p className="leading-relaxed text-slate-200">
                    {getFutureSummary(selected.student, maxReminders)}
                  </p>
                  <div className="border-t border-slate-800 pt-3">
                    <div className="mb-2 text-[11px] font-semibold text-slate-400">
                      Test Stage 6 Ongoing Engagement Nudges:
                    </div>
                    <div className="flex flex-col gap-2">
                      <button
                        disabled={busy}
                        onClick={async () => {
                          setBusy(true);
                          try {
                            const r = await api.sendStage6Nudge(selected.student.id, "missed_study_log");
                            showToast(r.message);
                            await refresh();
                            await selectStudent(selected.student.id);
                          } catch (err) {
                            showToast(getErrorMessage(err));
                          } finally {
                            setBusy(false);
                          }
                        }}
                        className="rounded-lg border border-sky-700/60 bg-sky-950/40 px-3 py-2 text-left text-xs font-medium text-sky-200 hover:bg-sky-900/40"
                      >
                        Simulate Missed Daily Study Log →
                      </button>
                      <button
                        disabled={busy}
                        onClick={async () => {
                          setBusy(true);
                          try {
                            const r = await api.sendStage6Nudge(selected.student.id, "missed_mentor_session");
                            showToast(r.message);
                            await refresh();
                            await selectStudent(selected.student.id);
                          } catch (err) {
                            showToast(getErrorMessage(err));
                          } finally {
                            setBusy(false);
                          }
                        }}
                        className="rounded-lg border border-purple-700/60 bg-purple-950/40 px-3 py-2 text-left text-xs font-medium text-purple-200 hover:bg-purple-900/40"
                      >
                        Simulate Missed Mentor Session →
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
