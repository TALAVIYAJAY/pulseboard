"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Activity,
  AlertTriangle,
  Bell,
  CheckCircle2,
  Clock,
  ExternalLink,
  FastForward,
  GitBranch,
  Pause,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Send,
  Settings,
  Sparkles,
  Trash2,
  Users,
  Zap,
} from "lucide-react";
import { api } from "@/lib/api";
import type {
  AttentionItem,
  NotificationOutboxItem,
  Overview,
  QuestionNode,
  Student,
  StudentDetail,
  SystemConfig,
} from "@/types";

type TabKey = "pipeline" | "simulate" | "outbox" | "attention" | "config";

const STAGE_STYLES: Record<string, string> = {
  LINK_SENT: "bg-sky-500/15 text-sky-300 border-sky-500/30",
  FORM_SUBMITTED: "bg-indigo-500/15 text-indigo-300 border-indigo-500/30",
  APP_LOGGED_IN: "bg-purple-500/15 text-purple-300 border-purple-500/30",
  ONBOARDED: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
  ESCALATED: "bg-red-500/15 text-red-300 border-red-500/30",
};

const STATUS_STYLES: Record<string, string> = {
  SENT: "bg-emerald-500/15 text-emerald-300",
  RETRIED_SENT: "bg-amber-500/15 text-amber-300",
  FALLBACK_SENT: "bg-orange-500/15 text-orange-300",
  FAILED: "bg-red-500/15 text-red-300",
};

export default function AdminDashboardPage() {
  const [tab, setTab] = useState<TabKey>("pipeline");
  const [overview, setOverview] = useState<Overview | null>(null);
  const [students, setStudents] = useState<Student[]>([]);
  const [outbox, setOutbox] = useState<NotificationOutboxItem[]>([]);
  const [attention, setAttention] = useState<AttentionItem[]>([]);
  const [config, setConfig] = useState<SystemConfig | null>(null);
  const [questions, setQuestions] = useState<QuestionNode[]>([]);
  const [selectedDetail, setSelectedDetail] = useState<StudentDetail | null>(null);
  const [stageFilter, setStageFilter] = useState("ALL");
  const [toast, setToast] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Trigger simulator state
  const [whEventId, setWhEventId] = useState("evt_demo_101");
  const [whStudentName, setWhStudentName] = useState("Rohan Verma");
  const [whParentName, setWhParentName] = useState("Suresh Verma");
  const [whParentPhone, setWhParentPhone] = useState("+919876543299");
  const [whParentEmail, setWhParentEmail] = useState("suresh.verma@example.com");
  const [whStudentPhone, setWhStudentPhone] = useState("+919876500099");
  const [whGrade, setWhGrade] = useState("Grade 9");

  // Trial form state
  const [trStudentName, setTrStudentName] = useState("Kavya Iyer");
  const [trParentName, setTrParentName] = useState("Vikram Iyer");
  const [trParentPhone, setTrParentPhone] = useState("+919822211100");
  const [trParentEmail, setTrParentEmail] = useState("vikram.iyer@example.com");
  const [trGrade, setTrGrade] = useState("Grade 8");

  // New question form
  const [newQKey, setNewQKey] = useState("");
  const [newQPrompt, setNewQPrompt] = useState("");
  const [newQOptions, setNewQOptions] = useState("Option A, Option B");
  const [newQCondKey, setNewQCondKey] = useState("");
  const [newQCondVal, setNewQCondVal] = useState("");

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 4500);
  }, []);

  const refreshAll = useCallback(async () => {
    try {
      const [ov, stu, ob, att, cfg, qs] = await Promise.all([
        api.getOverview(),
        api.getStudents(stageFilter),
        api.getOutbox(),
        api.getAttention(false),
        api.getConfig(),
        api.getQuestions(),
      ]);
      setOverview(ov);
      setStudents(stu);
      setOutbox(ob);
      setAttention(att);
      setConfig(cfg);
      setQuestions(qs);
    } catch {
      // Backend still starting up
    }
  }, [stageFilter]);

  useEffect(() => {
    refreshAll();
  }, [refreshAll]);

  async function inspectStudent(id: string) {
    const detail = await api.getStudentDetail(id);
    setSelectedDetail(detail);
  }

  async function handleAdvance(payload: { hours?: number; set_ist_hour?: number }) {
    setBusy(true);
    try {
      const res = await api.advanceClock(payload);
      const t = res.tick_result;
      showToast(
        `Clock → ${res.simulated_now_ist} | Sent: ${t.reminders_sent}, Quiet-hour deferred: ${t.deferred_quiet_hours}, Escalated: ${t.escalated}`
      );
      await refreshAll();
      if (selectedDetail) await inspectStudent(selectedDetail.student.id);
    } finally {
      setBusy(false);
    }
  }

  async function handleResetClock() {
    setBusy(true);
    try {
      const res = await api.resetClock();
      showToast(`Clock reset to real time: ${res.simulated_now_ist}`);
      await refreshAll();
    } finally {
      setBusy(false);
    }
  }

  async function handleWebhook(e: React.FormEvent, customEventId?: string) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await api.triggerRazorpayWebhook({
        event_id: customEventId || whEventId,
        student_name: whStudentName,
        parent_name: whParentName,
        parent_phone: whParentPhone,
        parent_email: whParentEmail,
        student_phone: whStudentPhone,
        grade: whGrade,
      });
      showToast(res.message);
      await refreshAll();
      setTab("pipeline");
      await inspectStudent(res.student.id);
    } finally {
      setBusy(false);
    }
  }

  async function handleGrantTrial(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await api.grantTrial({
        student_name: trStudentName,
        parent_name: trParentName,
        parent_phone: trParentPhone,
        parent_email: trParentEmail,
        grade: trGrade,
      });
      showToast(res.message);
      await refreshAll();
      setTab("pipeline");
      await inspectStudent(res.student.id);
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveConfig(patch: Partial<SystemConfig>) {
    setBusy(true);
    try {
      const updated = await api.updateConfig(patch);
      setConfig(updated);
      showToast("Configuration saved — applies immediately without redeploy.");
      await refreshAll();
    } finally {
      setBusy(false);
    }
  }

  async function handleAddQuestion(e: React.FormEvent) {
    e.preventDefault();
    if (!newQKey.trim() || !newQPrompt.trim()) return;
    setBusy(true);
    try {
      await api.createQuestion({
        key: newQKey.trim().toLowerCase().replace(/\s+/g, "_"),
        order_index: questions.length + 1,
        prompt: newQPrompt.trim(),
        question_type: "single_choice",
        options: newQOptions
          .split(",")
          .map((o) => o.trim())
          .filter(Boolean),
        condition:
          newQCondKey.trim() && newQCondVal.trim()
            ? { question_key: newQCondKey.trim(), equals: newQCondVal.trim() }
            : null,
        is_active: true,
      });
      setNewQKey("");
      setNewQPrompt("");
      setNewQCondKey("");
      setNewQCondVal("");
      showToast("Question added to live Stage 5 adaptive tree.");
      await refreshAll();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      {/* Top Ops Header */}
      <header className="sticky top-0 z-30 border-b border-slate-800 bg-slate-950/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-5 py-3.5">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-600 font-bold text-white shadow-lg shadow-indigo-600/20">
              P
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base font-bold tracking-tight text-white">Pulseboard</h1>
                <span className="rounded-full border border-slate-700 bg-slate-900 px-2 py-0.5 text-[10px] font-medium text-slate-300">
                  Zero-Touch Onboarding Engine
                </span>
                {overview?.gemini_enabled && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-indigo-500/15 px-2 py-0.5 text-[10px] font-medium text-indigo-300">
                    <Sparkles className="h-3 w-3" /> Gemini Active
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-400">
                Simulated Clock:{" "}
                <strong className="text-slate-200">{overview?.simulated_now_ist || "Loading…"}</strong>
                {overview && (
                  <span
                    className={`ml-2 rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                      overview.in_quiet_hours
                        ? "bg-amber-500/20 text-amber-300"
                        : "bg-emerald-500/15 text-emerald-300"
                    }`}
                  >
                    {overview.in_quiet_hours ? "QUIET HOURS (held until 8 AM IST)" : "ACTIVE WINDOW"}
                  </span>
                )}
              </p>
            </div>
          </div>

          {/* Time Fast-Forward Controls */}
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              disabled={busy}
              onClick={() => handleAdvance({ hours: 1 })}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-medium hover:bg-slate-800 disabled:opacity-50"
            >
              <FastForward className="h-3.5 w-3.5 text-sky-400" /> +1h
            </button>
            <button
              disabled={busy}
              onClick={() => handleAdvance({ hours: 4 })}
              className="inline-flex items-center gap-1 rounded-lg border border-indigo-600/60 bg-indigo-950/60 px-2.5 py-1.5 text-xs font-medium text-indigo-200 hover:bg-indigo-900/60 disabled:opacity-50"
            >
              <FastForward className="h-3.5 w-3.5 text-indigo-400" /> +4h Reminder
            </button>
            <button
              disabled={busy}
              onClick={() => handleAdvance({ set_ist_hour: 22 })}
              className="rounded-lg border border-amber-700/60 bg-amber-950/40 px-2.5 py-1.5 text-xs font-medium text-amber-200 hover:bg-amber-900/40 disabled:opacity-50"
            >
              Jump 10 PM IST
            </button>
            <button
              disabled={busy}
              onClick={() => handleAdvance({ set_ist_hour: 8 })}
              className="rounded-lg border border-emerald-700/60 bg-emerald-950/40 px-2.5 py-1.5 text-xs font-medium text-emerald-200 hover:bg-emerald-900/40 disabled:opacity-50"
            >
              Jump 8 AM IST
            </button>
            <button
              disabled={busy}
              onClick={handleResetClock}
              title="Reset simulated clock to real time"
              className="rounded-lg border border-slate-700 bg-slate-900 p-1.5 text-slate-300 hover:bg-slate-800"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
            <button
              onClick={refreshAll}
              title="Refresh dashboard"
              className="rounded-lg border border-slate-700 bg-slate-900 p-1.5 text-slate-300 hover:bg-slate-800"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </header>

      {toast && (
        <div className="fixed right-5 bottom-5 z-50 max-w-md rounded-xl border border-indigo-500/40 bg-slate-900 px-4 py-3 text-xs font-medium text-indigo-100 shadow-2xl">
          {toast}
        </div>
      )}

      <main className="mx-auto max-w-7xl space-y-6 px-5 py-6">
        {/* KPI Row */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {[
            { label: "Total Students", value: overview?.total_students ?? 0, color: "text-white" },
            { label: "Awaiting Form", value: overview?.by_stage.LINK_SENT ?? 0, color: "text-sky-400" },
            { label: "Awaiting Install", value: overview?.by_stage.FORM_SUBMITTED ?? 0, color: "text-indigo-400" },
            { label: "Onboarded", value: overview?.by_stage.ONBOARDED ?? 0, color: "text-emerald-400" },
            { label: "Escalated", value: overview?.by_stage.ESCALATED ?? 0, color: "text-red-400" },
            { label: "Needs Attention", value: overview?.open_attention_count ?? 0, color: "text-amber-400" },
          ].map((kpi) => (
            <div key={kpi.label} className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
              <p className="text-xs text-slate-400">{kpi.label}</p>
              <p className={`mt-1 text-2xl font-bold ${kpi.color}`}>{kpi.value}</p>
            </div>
          ))}
        </div>

        {/* Navigation Tabs */}
        <div className="flex flex-wrap gap-2 border-b border-slate-800 pb-3">
          {[
            { id: "pipeline", label: "Pipeline", icon: Users },
            { id: "simulate", label: "Simulate Trigger", icon: Zap },
            { id: "outbox", label: `Outbox (${overview?.total_notifications ?? 0})`, icon: Bell },
            {
              id: "attention",
              label: `Needs Attention (${overview?.open_attention_count ?? 0})`,
              icon: AlertTriangle,
            },
            { id: "config", label: "Config & Question Tree", icon: Settings },
          ].map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                onClick={() => setTab(t.id as TabKey)}
                className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-medium transition ${
                  active
                    ? "bg-indigo-600 text-white"
                    : "border border-slate-800 bg-slate-900 text-slate-300 hover:bg-slate-800"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>

        {/* TAB 1: PIPELINE */}
        {tab === "pipeline" && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap gap-1.5">
                {["ALL", "LINK_SENT", "FORM_SUBMITTED", "APP_LOGGED_IN", "ONBOARDED", "ESCALATED"].map((s) => (
                  <button
                    key={s}
                    onClick={() => setStageFilter(s)}
                    className={`rounded-md px-2.5 py-1 text-[11px] font-medium ${
                      stageFilter === s ? "bg-slate-700 text-white" : "bg-slate-900 text-slate-400 hover:text-white"
                    }`}
                  >
                    {s}
                  </button>
                ))}
              </div>
              <button
                onClick={() => setTab("simulate")}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
              >
                <Plus className="h-3.5 w-3.5" /> New Webhook / Grant Trial
              </button>
            </div>

            <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-900/60">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-800 bg-slate-900 text-[11px] uppercase tracking-wider text-slate-400">
                  <tr>
                    <th className="px-4 py-3">Student & Parent</th>
                    <th className="px-4 py-3">Stage</th>
                    <th className="px-4 py-3">Stuck</th>
                    <th className="px-4 py-3">Reminders</th>
                    <th className="px-4 py-3">Next Reminder (IST)</th>
                    <th className="px-4 py-3">Links & Controls</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {students.map((stu) => (
                    <tr
                      key={stu.id}
                      onClick={() => inspectStudent(stu.id)}
                      className={`cursor-pointer transition hover:bg-slate-800/40 ${
                        selectedDetail?.student.id === stu.id ? "bg-indigo-950/25" : ""
                      }`}
                    >
                      <td className="px-4 py-3">
                        <div className="font-semibold text-white">{stu.student_name}</div>
                        <div className="text-[11px] text-slate-400">
                          {stu.parent_name} · {stu.parent_phone}
                        </div>
                        <div className="text-[10px] text-slate-500">{stu.trigger_source}</div>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                            STAGE_STYLES[stu.stage] || "bg-slate-800 text-slate-300"
                          }`}
                        >
                          {stu.stage}
                        </span>
                        {stu.is_paused && (
                          <span className="ml-1.5 rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] text-amber-300">
                            PAUSED
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-slate-300">{stu.stuck_hours}h</td>
                      <td className="px-4 py-3 text-slate-300">
                        {stu.reminder_count} / {config?.max_reminders ?? 3}
                      </td>
                      <td className="px-4 py-3 text-slate-300">
                        {stu.next_reminder_ist ? (
                          <span className="inline-flex items-center gap-1">
                            <Clock className="h-3 w-3 text-slate-500" />
                            {stu.next_reminder_ist}
                          </span>
                        ) : (
                          <span className="text-slate-500">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3" onClick={(e) => e.stopPropagation()}>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Link
                            href={`/onboard/${stu.parent_form_token}`}
                            className="inline-flex items-center gap-1 rounded border border-sky-700/60 bg-sky-950/40 px-2 py-1 text-[11px] text-sky-300 hover:bg-sky-900/40"
                          >
                            Form <ExternalLink className="h-2.5 w-2.5" />
                          </Link>
                          <Link
                            href={`/student-app/${stu.student_app_token}`}
                            className="inline-flex items-center gap-1 rounded border border-indigo-700/60 bg-indigo-950/40 px-2 py-1 text-[11px] text-indigo-300 hover:bg-indigo-900/40"
                          >
                            App <ExternalLink className="h-2.5 w-2.5" />
                          </Link>
                          <button
                            title={stu.is_paused ? "Resume automation" : "Pause automation"}
                            onClick={async () => {
                              if (stu.is_paused) await api.resumeStudent(stu.id);
                              else await api.pauseStudent(stu.id);
                              await refreshAll();
                            }}
                            className="rounded border border-slate-700 bg-slate-900 p-1 text-slate-300 hover:bg-slate-800"
                          >
                            {stu.is_paused ? <Play className="h-3 w-3 text-emerald-400" /> : <Pause className="h-3 w-3 text-amber-400" />}
                          </button>
                          <button
                            title="Manually resend step"
                            onClick={async () => {
                              const r = await api.resendStudent(stu.id);
                              showToast(r.resent ? `Manually resent: ${r.step}` : r.message);
                              await refreshAll();
                            }}
                            className="rounded border border-slate-700 bg-slate-900 p-1 text-slate-300 hover:bg-slate-800"
                          >
                            <Send className="h-3 w-3" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                  {students.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                        No students found for this filter.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {/* Unified Student Inspector */}
            {selectedDetail && (
              <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800 pb-4">
                  <div>
                    <h2 className="text-lg font-bold text-white">
                      Inspector: {selectedDetail.student.student_name}
                    </h2>
                    <p className="text-xs text-slate-400">
                      {selectedDetail.student.last_reminder_note || "No reminder notes yet."}
                    </p>
                  </div>
                  <button
                    onClick={() => setSelectedDetail(null)}
                    className="text-xs text-slate-400 hover:text-white"
                  >
                    Close ✕
                  </button>
                </div>

                {(selectedDetail.student.ai_welcome_summary || selectedDetail.student.ai_escalation_brief) && (
                  <div className="mt-4 grid gap-3 md:grid-cols-2">
                    {selectedDetail.student.ai_welcome_summary && (
                      <div className="rounded-xl border border-emerald-800/60 bg-emerald-950/30 p-3.5 text-xs">
                        <div className="flex items-center gap-1.5 font-semibold text-emerald-300">
                          <Sparkles className="h-3.5 w-3.5" /> Personalized Welcome Summary
                        </div>
                        <p className="mt-1.5 text-slate-200">{selectedDetail.student.ai_welcome_summary}</p>
                      </div>
                    )}
                    {selectedDetail.student.ai_escalation_brief && (
                      <div className="rounded-xl border border-red-800/60 bg-red-950/30 p-3.5 text-xs">
                        <div className="flex items-center gap-1.5 font-semibold text-red-300">
                          <AlertTriangle className="h-3.5 w-3.5" /> CRO Escalation Brief
                        </div>
                        <p className="mt-1.5 text-slate-200">{selectedDetail.student.ai_escalation_brief}</p>
                      </div>
                    )}
                  </div>
                )}

                <div className="mt-5 grid gap-5 lg:grid-cols-2">
                  <div>
                    <h3 className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-400">
                      <Bell className="h-3.5 w-3.5" /> Notification History ({selectedDetail.notifications.length})
                    </h3>
                    <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
                      {selectedDetail.notifications.map((n) => (
                        <div key={n.id} className="rounded-lg border border-slate-800 bg-slate-950/70 p-3 text-xs">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-mono text-[11px] text-indigo-300">{n.step}</span>
                            <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${STATUS_STYLES[n.status]}`}>
                              {n.status} · {n.channel}
                            </span>
                          </div>
                          <p className="mt-1.5 text-slate-300">{n.body}</p>
                          {n.error_reason && <p className="mt-1 text-[11px] text-amber-300">{n.error_reason}</p>}
                          <p className="mt-1 text-[10px] text-slate-500">
                            {n.recipient_role} ({n.recipient_contact}) · {n.created_ist}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div>
                    <h3 className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-400">
                      <Activity className="h-3.5 w-3.5" /> Lifecycle Timeline ({selectedDetail.events.length})
                    </h3>
                    <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
                      {selectedDetail.events.map((ev) => (
                        <div key={ev.id} className="rounded-lg border border-slate-800 bg-slate-950/70 p-3 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono text-[10px] text-sky-300">{ev.event_type}</span>
                            <span className="text-[10px] text-slate-500">{ev.created_ist}</span>
                          </div>
                          <p className="mt-1 text-slate-300">{ev.message}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 2: SIMULATE TRIGGER */}
        {tab === "simulate" && (
          <div className="grid gap-6 md:grid-cols-2">
            <form
              onSubmit={(e) => handleWebhook(e)}
              className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900/70 p-5"
            >
              <h2 className="text-base font-bold text-white">Simulate Razorpay Payment Webhook</h2>
              <p className="text-xs text-slate-400">
                Calls <code className="text-indigo-300">POST /api/webhooks/razorpay</code>. Fire the same{" "}
                <strong>event_id</strong> twice to verify idempotency.
              </p>
              <input
                value={whEventId}
                onChange={(e) => setWhEventId(e.target.value)}
                placeholder="event_id"
                required
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-white"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  value={whStudentName}
                  onChange={(e) => setWhStudentName(e.target.value)}
                  placeholder="Student Name"
                  required
                  className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
                />
                <input
                  value={whGrade}
                  onChange={(e) => setWhGrade(e.target.value)}
                  placeholder="Grade"
                  className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
                />
              </div>
              <input
                value={whParentName}
                onChange={(e) => setWhParentName(e.target.value)}
                placeholder="Parent Name"
                required
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  value={whParentPhone}
                  onChange={(e) => setWhParentPhone(e.target.value)}
                  placeholder="Parent Phone"
                  required
                  className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
                />
                <input
                  value={whStudentPhone}
                  onChange={(e) => setWhStudentPhone(e.target.value)}
                  placeholder="Student Phone (optional)"
                  className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
                />
              </div>
              <input
                value={whParentEmail}
                onChange={(e) => setWhParentEmail(e.target.value)}
                placeholder="Parent Email"
                required
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
              />
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  disabled={busy}
                  type="submit"
                  className="flex-1 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500"
                >
                  Fire Payment Webhook
                </button>
                <button
                  disabled={busy}
                  type="button"
                  onClick={(e) => handleWebhook(e, whEventId)}
                  className="rounded-lg border border-amber-600/60 bg-amber-950/40 px-3 py-2 text-xs font-medium text-amber-200 hover:bg-amber-900/40"
                >
                  Fire Duplicate
                </button>
              </div>
            </form>

            <form
              onSubmit={handleGrantTrial}
              className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900/70 p-5"
            >
              <h2 className="text-base font-bold text-white">Admin Grant Trial</h2>
              <p className="text-xs text-slate-400">
                Uses the exact same idempotent pipeline (<code className="text-emerald-300">POST /api/admin/trials</code>).
              </p>
              <div className="grid grid-cols-2 gap-2">
                <input
                  value={trStudentName}
                  onChange={(e) => setTrStudentName(e.target.value)}
                  placeholder="Student Name"
                  required
                  className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
                />
                <input
                  value={trGrade}
                  onChange={(e) => setTrGrade(e.target.value)}
                  placeholder="Grade"
                  className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
                />
              </div>
              <input
                value={trParentName}
                onChange={(e) => setTrParentName(e.target.value)}
                placeholder="Parent Name"
                required
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
              />
              <input
                value={trParentPhone}
                onChange={(e) => setTrParentPhone(e.target.value)}
                placeholder="Parent Phone (try '123' to test invalid)"
                required
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
              />
              <input
                value={trParentEmail}
                onChange={(e) => setTrParentEmail(e.target.value)}
                placeholder="Parent Email (try 'bounce@example.com')"
                required
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
              />
              <button
                disabled={busy}
                type="submit"
                className="mt-1 w-full rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500"
              >
                Grant Trial & Start Onboarding
              </button>
            </form>
          </div>
        )}

        {/* TAB 3: OUTBOX */}
        {tab === "outbox" && (
          <div className="space-y-3">
            {outbox.map((n) => (
              <div key={n.id} className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-white">{n.student_name}</span>
                    <span className="rounded bg-slate-800 px-2 py-0.5 font-mono text-[10px] text-indigo-300">
                      {n.step}
                    </span>
                    <span className="rounded bg-slate-800 px-2 py-0.5 text-[10px] uppercase text-slate-300">
                      {n.channel}
                    </span>
                    {n.fallback_from && (
                      <span className="text-[10px] text-amber-300">fallback from {n.fallback_from}</span>
                    )}
                  </div>
                  <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${STATUS_STYLES[n.status]}`}>
                    {n.status} (attempts: {n.attempts})
                  </span>
                </div>
                <p className="mt-2 text-slate-300">{n.body}</p>
                {n.error_reason && <p className="mt-1 text-[11px] text-red-300">{n.error_reason}</p>}
                <p className="mt-1.5 text-[10px] text-slate-500">
                  To {n.recipient_role}: {n.recipient_contact} · {n.created_ist}
                </p>
              </div>
            ))}
          </div>
        )}

        {/* TAB 4: NEEDS ATTENTION */}
        {tab === "attention" && (
          <div className="space-y-3">
            {attention.length === 0 ? (
              <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-10 text-center text-sm text-slate-400">
                <CheckCircle2 className="mx-auto mb-2 h-8 w-8 text-emerald-400" />
                Zero open issues — every delivery and student is on track!
              </div>
            ) : (
              attention.map((item) => (
                <div
                  key={item.id}
                  className="flex flex-wrap items-start justify-between gap-4 rounded-xl border border-amber-800/50 bg-slate-900/80 p-4 text-xs"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="rounded bg-amber-500/20 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
                        {item.attention_type}
                      </span>
                      <span className="font-semibold text-white">{item.student_name}</span>
                      <span className="text-slate-500">· {item.created_ist}</span>
                    </div>
                    <p className="font-medium text-slate-200">{item.title}</p>
                    <p className="text-slate-400">{item.details}</p>
                    {item.ai_brief && (
                      <p className="mt-1.5 rounded border border-indigo-800/50 bg-indigo-950/30 p-2 text-indigo-200">
                        <strong className="mr-1">AI Brief:</strong>
                        {item.ai_brief}
                      </p>
                    )}
                  </div>
                  <button
                    onClick={async () => {
                      await api.resolveAttention(item.id);
                      showToast("Marked attention item as resolved.");
                      await refreshAll();
                    }}
                    className="rounded-lg border border-emerald-700/60 bg-emerald-950/40 px-3 py-1.5 text-xs font-medium text-emerald-300 hover:bg-emerald-900/40"
                  >
                    Resolve
                  </button>
                </div>
              ))
            )}
          </div>
        )}

        {/* TAB 5: CONFIG & ADAPTIVE QUESTION TREE */}
        {tab === "config" && config && (
          <div className="grid gap-6 lg:grid-cols-2">
            <div className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
              <h2 className="text-base font-bold text-white">Scheduler & Quiet Hours Config</h2>
              <div className="grid grid-cols-2 gap-3 text-xs">
                <label className="space-y-1">
                  <span className="text-slate-400">Reminder Interval (hours)</span>
                  <input
                    type="number"
                    step="0.5"
                    value={config.reminder_interval_hours}
                    onChange={(e) => setConfig({ ...config, reminder_interval_hours: Number(e.target.value) })}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-white"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-400">Max Reminders Before Escalate</span>
                  <input
                    type="number"
                    value={config.max_reminders}
                    onChange={(e) => setConfig({ ...config, max_reminders: Number(e.target.value) })}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-white"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-400">Active Window Start (IST hour)</span>
                  <input
                    type="number"
                    value={config.quiet_hours_start_hour}
                    onChange={(e) => setConfig({ ...config, quiet_hours_start_hour: Number(e.target.value) })}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-white"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-400">Active Window End (IST hour)</span>
                  <input
                    type="number"
                    value={config.quiet_hours_end_hour}
                    onChange={(e) => setConfig({ ...config, quiet_hours_end_hour: Number(e.target.value) })}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-white"
                  />
                </label>
              </div>

              <div className="space-y-2 border-t border-slate-800 pt-4">
                <p className="text-xs font-semibold uppercase tracking-wider text-amber-300">
                  Fault-Injection Simulator (test retries & fallbacks)
                </p>
                {[
                  { key: "simulate_whatsapp_fail", label: "Simulate WhatsApp API Failure (falls back to SMS)" },
                  { key: "simulate_sms_fail", label: "Simulate SMS Gateway Failure (falls back to Email)" },
                  { key: "simulate_email_bounce", label: "Simulate Email Hard Bounce (flags Needs Attention)" },
                ].map((f) => (
                  <label key={f.key} className="flex items-center gap-2.5 text-xs text-slate-300">
                    <input
                      type="checkbox"
                      checked={Boolean(config[f.key as keyof SystemConfig])}
                      onChange={(e) => setConfig({ ...config, [f.key]: e.target.checked })}
                      className="h-4 w-4 accent-amber-500"
                    />
                    {f.label}
                  </label>
                ))}
              </div>

              <button
                disabled={busy}
                onClick={() =>
                  handleSaveConfig({
                    reminder_interval_hours: config.reminder_interval_hours,
                    max_reminders: config.max_reminders,
                    quiet_hours_start_hour: config.quiet_hours_start_hour,
                    quiet_hours_end_hour: config.quiet_hours_end_hour,
                    simulate_whatsapp_fail: config.simulate_whatsapp_fail,
                    simulate_sms_fail: config.simulate_sms_fail,
                    simulate_email_bounce: config.simulate_email_bounce,
                  })
                }
                className="w-full rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500"
              >
                Save Runtime Config
              </button>
            </div>

            <div className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
              <div className="flex items-center gap-2">
                <GitBranch className="h-4 w-4 text-emerald-400" />
                <h2 className="text-base font-bold text-white">Stage 5 Adaptive Question Tree</h2>
              </div>
              <div className="max-h-64 space-y-2 overflow-y-auto pr-1">
                {questions.map((q) => (
                  <div key={q.id || q.key} className="rounded-lg border border-slate-800 bg-slate-950/70 p-3 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="font-mono text-[10px] text-indigo-300">
                          #{q.order_index} {q.key}
                        </span>
                        <p className="mt-0.5 font-medium text-white">{q.prompt}</p>
                        <p className="mt-1 text-[10px] text-slate-400">Options: {q.options.join(" | ")}</p>
                        {q.condition && (
                          <p className="mt-1 inline-block rounded bg-amber-500/15 px-1.5 py-0.5 font-mono text-[10px] text-amber-300">
                            IF {q.condition.question_key} == &quot;{q.condition.equals}&quot;
                          </p>
                        )}
                      </div>
                      {q.id && (
                        <button
                          onClick={async () => {
                            await api.deleteQuestion(q.id!);
                            showToast(`Removed question '${q.key}'.`);
                            await refreshAll();
                          }}
                          className="text-slate-500 hover:text-red-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              <form onSubmit={handleAddQuestion} className="space-y-2 border-t border-slate-800 pt-3 text-xs">
                <p className="font-semibold text-slate-300">Add Rule-Based Question (No Deploy)</p>
                <input
                  value={newQKey}
                  onChange={(e) => setNewQKey(e.target.value)}
                  placeholder="key (e.g. mentor_style)"
                  className="w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-white"
                />
                <input
                  value={newQPrompt}
                  onChange={(e) => setNewQPrompt(e.target.value)}
                  placeholder="Question prompt"
                  className="w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-white"
                />
                <input
                  value={newQOptions}
                  onChange={(e) => setNewQOptions(e.target.value)}
                  placeholder="Comma-separated options"
                  className="w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-white"
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    value={newQCondKey}
                    onChange={(e) => setNewQCondKey(e.target.value)}
                    placeholder="IF key (optional)"
                    className="rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-white"
                  />
                  <input
                    value={newQCondVal}
                    onChange={(e) => setNewQCondVal(e.target.value)}
                    placeholder="equals value"
                    className="rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-white"
                  />
                </div>
                <button
                  disabled={busy}
                  type="submit"
                  className="w-full rounded-lg bg-emerald-600 px-3 py-1.5 font-semibold text-white hover:bg-emerald-500"
                >
                  Add Question
                </button>
              </form>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
