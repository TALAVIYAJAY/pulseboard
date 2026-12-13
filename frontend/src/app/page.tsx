"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Bell,
  CheckCircle2,
  Clock,
  Database,
  ExternalLink,
  FastForward,
  GitBranch,
  MessageSquareText,
  Pause,
  Pencil,
  Play,
  Plus,
  Radio,
  RefreshCw,
  RotateCcw,
  Save,
  Send,
  Settings,
  Sparkles,
  Trash2,
  Users,
  X,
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

const STATUS_STYLES: Record<string, string> = {
  SENT: "bg-emerald-500/15 text-emerald-300",
  RETRIED_SENT: "bg-amber-500/15 text-amber-300",
  FALLBACK_SENT: "bg-orange-500/15 text-orange-300",
  FAILED: "bg-red-500/15 text-red-300",
};

const STEPPER_LABELS = ["Triggered", "Parent Form", "App Install", "Questions", "Done"];

function getNextActionSentence(stu: Student, maxReminders: number): string {
  if (stu.stage === "ONBOARDED") return "Complete — eligible for Stage 6 ongoing nudges.";
  if (stu.stage === "ESCALATED") return `Escalated to ${stu.cro_name} after ${stu.reminder_count} reminders.`;
  if (stu.stage === "APP_LOGGED_IN") return "Waiting for student to finish adaptive onboarding questions.";
  if (stu.is_paused) return "Automation paused by admin — no reminders will send.";
  if (stu.next_reminder_ist) {
    const nextNo = stu.reminder_count + 1;
    if (stu.reminder_count >= maxReminders) {
      return `Will auto-escalate to ${stu.cro_name} at ${stu.next_reminder_ist}.`;
    }
    return `Next: Reminder #${nextNo} at ${stu.next_reminder_ist}.`;
  }
  return stu.last_reminder_note || "Scheduled in queue.";
}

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

  // Question editor (create + inline edit)
  const [newQKey, setNewQKey] = useState("");
  const [newQPrompt, setNewQPrompt] = useState("");
  const [newQOptions, setNewQOptions] = useState("Option A, Option B");
  const [newQCondKey, setNewQCondKey] = useState("");
  const [newQCondVal, setNewQCondVal] = useState("");
  const [editingQ, setEditingQ] = useState<QuestionNode | null>(null);
  const [editingQOptions, setEditingQOptions] = useState("");
  const [editingQCondKey, setEditingQCondKey] = useState("");
  const [editingQCondVal, setEditingQCondVal] = useState("");

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 5000);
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

  async function handleRunScheduler() {
    setBusy(true);
    try {
      const res = await api.runSchedulerNow();
      showToast(`Scheduler checked: ${res.summary}`);
      await refreshAll();
      if (selectedDetail) await inspectStudent(selectedDetail.student.id);
    } finally {
      setBusy(false);
    }
  }

  async function handleAdvance(payload: { hours?: number; set_ist_hour?: number }) {
    setBusy(true);
    try {
      const res = await api.advanceClock(payload);
      const t = res.tick_result;
      showToast(
        `Demo Clock → ${res.simulated_now_ist} | Sent: ${t.reminders_sent}, Quiet-hour deferred: ${t.deferred_quiet_hours}, Escalated: ${t.escalated}`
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
      showToast(`Clock back to real IST time: ${res.simulated_now_ist}`);
      await refreshAll();
    } finally {
      setBusy(false);
    }
  }

  async function handleResetDemo() {
    if (!window.confirm("Reset all demo students, outbox, and alerts back to 2 fresh students?")) return;
    setBusy(true);
    try {
      const res = await api.resetDemoData();
      setSelectedDetail(null);
      showToast(res.message);
      await refreshAll();
    } finally {
      setBusy(false);
    }
  }

  async function handleStage6Nudge(studentId: string, nudgeType: "missed_study_log" | "missed_mentor_session") {
    setBusy(true);
    try {
      const res = await api.sendStage6Nudge(studentId, nudgeType);
      showToast(res.message);
      await refreshAll();
      if (selectedDetail?.student.id === studentId) await inspectStudent(studentId);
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
      showToast("Config saved live — applies immediately with zero redeploy.");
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

  function startEditQuestion(q: QuestionNode) {
    setEditingQ({ ...q });
    setEditingQOptions(q.options.join(", "));
    setEditingQCondKey(q.condition?.question_key || "");
    setEditingQCondVal(q.condition?.equals || "");
  }

  async function saveEditQuestion(e: React.FormEvent) {
    e.preventDefault();
    if (!editingQ?.id) return;
    setBusy(true);
    try {
      await api.updateQuestion(editingQ.id, {
        ...editingQ,
        options: editingQOptions
          .split(",")
          .map((o) => o.trim())
          .filter(Boolean),
        condition:
          editingQCondKey.trim() && editingQCondVal.trim()
            ? { question_key: editingQCondKey.trim(), equals: editingQCondVal.trim() }
            : null,
      });
      setEditingQ(null);
      showToast(`Updated question '${editingQ.key}' live.`);
      await refreshAll();
    } finally {
      setBusy(false);
    }
  }

  const maxReminders = config?.max_reminders ?? 3;

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      {/* Header */}
      <header className="sticky top-0 z-30 border-b border-slate-800 bg-slate-950/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-5 py-3">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-600 font-bold text-white shadow-lg shadow-indigo-600/20">
              P
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-base font-bold tracking-tight text-white">Pulseboard</h1>
                <span className="rounded-full border border-slate-700 bg-slate-900 px-2 py-0.5 text-[10px] font-medium text-slate-300">
                  Zero-Touch Onboarding Engine
                </span>
              </div>
              <p className="text-xs text-slate-400">
                {overview?.is_clock_simulated ? "Demo Time:" : "Current Time:"}{" "}
                <strong className={overview?.is_clock_simulated ? "text-amber-300" : "text-slate-200"}>
                  {overview?.simulated_now_ist || "Loading…"}
                </strong>
                {overview && (
                  <span
                    className={`ml-2 rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                      overview.in_quiet_hours
                        ? "bg-amber-500/20 text-amber-300"
                        : "bg-emerald-500/15 text-emerald-300"
                    }`}
                  >
                    {overview.in_quiet_hours
                      ? "QUIET HOURS — holding messages until 8 AM IST"
                      : `ACTIVE WINDOW (${overview.quiet_hours_window})`}
                  </span>
                )}
              </p>
            </div>
          </div>

          {/* Demo Time Simulator Bar */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 hidden text-[10px] font-semibold uppercase tracking-wider text-slate-500 xl:inline">
              Demo Time Simulator:
            </span>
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
            {overview?.is_clock_simulated && (
              <button
                disabled={busy}
                onClick={handleResetClock}
                className="inline-flex items-center gap-1 rounded-lg border border-amber-500/60 bg-amber-500/15 px-2.5 py-1.5 text-xs font-medium text-amber-200 hover:bg-amber-500/25"
              >
                <RotateCcw className="h-3 w-3" /> Back to Real Time
              </button>
            )}
            <button
              onClick={refreshAll}
              title="Refresh dashboard"
              className="rounded-lg border border-slate-700 bg-slate-900 p-1.5 text-slate-300 hover:bg-slate-800"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Live "What's Running Right Now" System Status Strip */}
        {overview && (
          <div className="border-t border-slate-800/80 bg-slate-900/70">
            <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-5 py-2 text-[11px]">
              <div className="flex flex-wrap items-center gap-4 text-slate-300">
                <span className="inline-flex items-center gap-1.5">
                  <Radio className="h-3.5 w-3.5 text-emerald-400" />
                  <strong>Engine:</strong>{" "}
                  {overview.runtime.mode === "vercel_serverless"
                    ? "Vercel Serverless (Cron-Ready)"
                    : `Local Auto-Loop (${overview.runtime.poll_interval_seconds}s)`}
                  <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-400">
                    {overview.runtime.commit_sha}
                  </span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Database className="h-3.5 w-3.5 text-sky-400" />
                  <strong>DB:</strong>{" "}
                  {overview.runtime.database === "postgresql" ? "Neon PostgreSQL" : "Local SQLite"}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Sparkles className={`h-3.5 w-3.5 ${overview.gemini_enabled ? "text-indigo-400" : "text-slate-500"}`} />
                  <strong>AI:</strong> {overview.gemini_enabled ? "Gemini Live" : "Deterministic Fallback"}
                </span>
                <span className="inline-flex items-center gap-1.5 text-slate-400">
                  <Clock className="h-3.5 w-3.5" />
                  <strong>Last Check:</strong>{" "}
                  {overview.runtime.last_tick_ist
                    ? `${overview.runtime.last_tick_ist} (${overview.runtime.last_tick_source})`
                    : "Not run yet — click Run Scheduler Now"}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  disabled={busy}
                  onClick={handleRunScheduler}
                  className="inline-flex items-center gap-1 rounded border border-indigo-600/50 bg-indigo-950/50 px-2.5 py-1 text-[11px] font-medium text-indigo-200 hover:bg-indigo-900/50 disabled:opacity-50"
                >
                  <Play className="h-3 w-3" /> Run Scheduler Now
                </button>
                <button
                  disabled={busy}
                  onClick={handleResetDemo}
                  className="rounded border border-slate-700 bg-slate-900 px-2.5 py-1 text-[11px] text-slate-400 hover:border-red-700/60 hover:text-red-300"
                >
                  Reset Demo
                </button>
              </div>
            </div>
          </div>
        )}
      </header>

      {toast && (
        <div className="fixed right-5 bottom-5 z-50 max-w-md rounded-xl border border-indigo-500/40 bg-slate-900 px-4 py-3 text-xs font-medium text-indigo-100 shadow-2xl">
          {toast}
        </div>
      )}

      <main className="mx-auto max-w-7xl space-y-5 px-5 py-5">
        {/* KPI Strip + Outcome Metrics */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {[
            { label: "Total Students", value: overview?.total_students ?? 0, color: "text-white" },
            { label: "Waiting Parent Form", value: overview?.by_stage.LINK_SENT ?? 0, color: "text-sky-400" },
            { label: "Waiting App Install", value: overview?.by_stage.FORM_SUBMITTED ?? 0, color: "text-indigo-400" },
            { label: "Onboarded", value: overview?.by_stage.ONBOARDED ?? 0, color: "text-emerald-400" },
            { label: "Escalated to CRO", value: overview?.by_stage.ESCALATED ?? 0, color: "text-red-400" },
            { label: "Needs Attention", value: overview?.open_attention_count ?? 0, color: "text-amber-400" },
          ].map((kpi) => (
            <div key={kpi.label} className="rounded-xl border border-slate-800 bg-slate-900/70 p-3.5">
              <p className="text-[11px] text-slate-400">{kpi.label}</p>
              <p className={`mt-1 text-2xl font-bold ${kpi.color}`}>{kpi.value}</p>
            </div>
          ))}
        </div>

        {/* Product Outcome Metrics Bar */}
        {overview && (
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-xl border border-slate-800/80 bg-slate-900/40 px-4 py-2.5 text-xs">
            <span className="inline-flex items-center gap-1.5 font-semibold text-slate-300">
              <BarChart3 className="h-3.5 w-3.5 text-indigo-400" />
              Live Health Metrics:
            </span>
            <span className="text-slate-400">
              Form Completion: <strong className="text-white">{overview.metrics.form_completion_pct}%</strong>
            </span>
            <span className="text-slate-400">
              App Install / Login: <strong className="text-white">{overview.metrics.install_completion_pct}%</strong>
            </span>
            <span className="text-slate-400">
              Fully Onboarded: <strong className="text-emerald-300">{overview.metrics.onboarded_pct}%</strong>
            </span>
            <span className="text-slate-400">
              Escalation Rate: <strong className="text-red-300">{overview.metrics.escalation_pct}%</strong>
            </span>
            <span className="text-slate-400">
              Delivery Success: <strong className="text-emerald-300">{overview.metrics.delivery_success_pct}%</strong>
            </span>
            <span className="text-slate-400">
              Fallback Used: <strong className="text-amber-300">{overview.metrics.fallback_pct}%</strong>
            </span>
          </div>
        )}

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
            { id: "config", label: "Config, Templates & Question Tree", icon: Settings },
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
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap gap-1.5">
                {[
                  { key: "ALL", label: "All" },
                  { key: "LINK_SENT", label: "Waiting Form" },
                  { key: "FORM_SUBMITTED", label: "Waiting Install" },
                  { key: "APP_LOGGED_IN", label: "In-App Qs" },
                  { key: "ONBOARDED", label: "Onboarded" },
                  { key: "ESCALATED", label: "Escalated" },
                ].map((f) => (
                  <button
                    key={f.key}
                    onClick={() => setStageFilter(f.key)}
                    className={`rounded-md px-2.5 py-1 text-[11px] font-medium ${
                      stageFilter === f.key
                        ? "bg-slate-700 text-white"
                        : "bg-slate-900 text-slate-400 hover:text-white"
                    }`}
                  >
                    {f.label}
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
                    <th className="px-4 py-3">Progress & Stage</th>
                    <th className="px-4 py-3">What Happens Next?</th>
                    <th className="px-4 py-3">Stuck</th>
                    <th className="px-4 py-3">Reminders</th>
                    <th className="px-4 py-3">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {students.map((stu) => {
                    const meta = STAGE_META[stu.stage] || {
                      label: stu.stage,
                      badge: "bg-slate-800 text-slate-300",
                      step: 1,
                    };
                    return (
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
                          <div className="text-[10px] text-slate-500">
                            {stu.trigger_source === "PAYMENT_WEBHOOK" ? "Razorpay Payment" : "Admin Trial"}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <span className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold ${meta.badge}`}>
                            {meta.label}
                          </span>
                          {stu.is_paused && (
                            <span className="ml-1.5 rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] text-amber-300">
                              PAUSED
                            </span>
                          )}
                          {/* Visual 5-step progress bar */}
                          <div className="mt-2 flex items-center gap-1" title={STEPPER_LABELS.join(" → ")}>
                            {STEPPER_LABELS.map((lbl, i) => {
                              const stepNum = i + 1;
                              const done = stu.stage === "ONBOARDED" || stepNum < meta.step;
                              const active = stu.stage !== "ONBOARDED" && stepNum === meta.step;
                              return (
                                <span
                                  key={lbl}
                                  title={lbl}
                                  className={`h-1.5 w-6 rounded-full ${
                                    stu.stage === "ESCALATED" && active
                                      ? "bg-red-500"
                                      : done
                                        ? "bg-emerald-500"
                                        : active
                                          ? "bg-indigo-400"
                                          : "bg-slate-800"
                                  }`}
                                />
                              );
                            })}
                          </div>
                        </td>
                        <td className="max-w-xs px-4 py-3 text-[11px] text-slate-300">
                          {getNextActionSentence(stu, maxReminders)}
                        </td>
                        <td className="px-4 py-3 text-slate-300">{stu.stuck_hours}h</td>
                        <td className="px-4 py-3 text-slate-300">
                          {stu.reminder_count} / {maxReminders}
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
                              {stu.is_paused ? (
                                <Play className="h-3 w-3 text-emerald-400" />
                              ) : (
                                <Pause className="h-3 w-3 text-amber-400" />
                              )}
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
                    );
                  })}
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
                      {getNextActionSentence(selectedDetail.student, maxReminders)}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      disabled={busy}
                      onClick={() => handleStage6Nudge(selectedDetail.student.id, "missed_study_log")}
                      className="rounded-lg border border-sky-700/60 bg-sky-950/40 px-2.5 py-1 text-[11px] font-medium text-sky-200 hover:bg-sky-900/40"
                    >
                      Stage 6: Missed Study Log
                    </button>
                    <button
                      disabled={busy}
                      onClick={() => handleStage6Nudge(selectedDetail.student.id, "missed_mentor_session")}
                      className="rounded-lg border border-purple-700/60 bg-purple-950/40 px-2.5 py-1 text-[11px] font-medium text-purple-200 hover:bg-purple-900/40"
                    >
                      Stage 6: Missed Mentor Session
                    </button>
                    <button
                      onClick={() => setSelectedDetail(null)}
                      className="ml-2 text-xs text-slate-400 hover:text-white"
                    >
                      Close ✕
                    </button>
                  </div>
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

        {/* TAB 5: CONFIG, MESSAGE TEMPLATES & QUESTION TREE */}
        {tab === "config" && config && (
          <div className="space-y-6">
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
                      message_templates: config.message_templates,
                    })
                  }
                  className="w-full rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500"
                >
                  Save Runtime Config & Templates
                </button>
              </div>

              {/* Adaptive Question Tree (Add + Inline Edit + Delete) */}
              <div className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
                <div className="flex items-center gap-2">
                  <GitBranch className="h-4 w-4 text-emerald-400" />
                  <h2 className="text-base font-bold text-white">Stage 5 Adaptive Question Tree</h2>
                </div>
                <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
                  {questions.map((q) => (
                    <div key={q.id || q.key} className="rounded-lg border border-slate-800 bg-slate-950/70 p-3 text-xs">
                      {editingQ?.id === q.id ? (
                        <form onSubmit={saveEditQuestion} className="space-y-2">
                          <div className="flex items-center justify-between">
                            <span className="font-mono text-[10px] text-indigo-300">Editing: {q.key}</span>
                            <button
                              type="button"
                              onClick={() => setEditingQ(null)}
                              className="text-slate-400 hover:text-white"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                          <input
                            value={editingQ?.prompt || ""}
                            onChange={(e) => setEditingQ(editingQ ? { ...editingQ, prompt: e.target.value } : null)}
                            className="w-full rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-white"
                          />
                          <input
                            value={editingQOptions}
                            onChange={(e) => setEditingQOptions(e.target.value)}
                            placeholder="Comma-separated options"
                            className="w-full rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-white"
                          />
                          <div className="grid grid-cols-2 gap-2">
                            <input
                              value={editingQCondKey}
                              onChange={(e) => setEditingQCondKey(e.target.value)}
                              placeholder="IF key (optional)"
                              className="rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 font-mono text-white"
                            />
                            <input
                              value={editingQCondVal}
                              onChange={(e) => setEditingQCondVal(e.target.value)}
                              placeholder="equals value"
                              className="rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-white"
                            />
                          </div>
                          <button
                            type="submit"
                            className="inline-flex items-center gap-1 rounded bg-emerald-600 px-3 py-1 text-[11px] font-semibold text-white hover:bg-emerald-500"
                          >
                            <Save className="h-3 w-3" /> Save Question
                          </button>
                        </form>
                      ) : (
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
                            <div className="flex items-center gap-2">
                              <button
                                title="Edit question"
                                onClick={() => startEditQuestion(q)}
                                className="text-slate-400 hover:text-indigo-300"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                              <button
                                title="Delete question"
                                onClick={async () => {
                                  await api.deleteQuestion(q.id!);
                                  showToast(`Removed question '${q.key}'.`);
                                  await refreshAll();
                                }}
                                className="text-slate-500 hover:text-red-400"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          )}
                        </div>
                      )}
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

            {/* Message Templates Editor */}
            <div className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <MessageSquareText className="h-4 w-4 text-sky-400" />
                  <h2 className="text-base font-bold text-white">Message Templates (Editable Live)</h2>
                </div>
                <button
                  disabled={busy}
                  onClick={() => handleSaveConfig({ message_templates: config.message_templates })}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500"
                >
                  <Save className="h-3.5 w-3.5" /> Save Templates
                </button>
              </div>
              <div className="grid gap-3 md:grid-cols-2">
                {Object.entries(config.message_templates).map(([key, value]) => (
                  <label key={key} className="space-y-1 text-xs">
                    <span className="font-mono text-[11px] text-sky-300">{key}</span>
                    <textarea
                      rows={3}
                      value={value}
                      onChange={(e) =>
                        setConfig({
                          ...config,
                          message_templates: {
                            ...config.message_templates,
                            [key]: e.target.value,
                          },
                        })
                      }
                      className="w-full rounded-lg border border-slate-700 bg-slate-950 p-2.5 text-slate-200 outline-none focus:border-indigo-500"
                    />
                  </label>
                ))}
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
