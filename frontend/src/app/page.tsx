"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Bell,
  CheckCircle2,
  Clock,
  ExternalLink,
  FastForward,
  HelpCircle,
  Pause,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Send,
  Settings,
  Sparkles,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { api, getErrorMessage } from "@/lib/api";
import { ProductTour, type TourStep } from "@/components/ProductTour";
import type {
  AttentionItem,
  NotificationOutboxItem,
  Overview,
  QuestionNode,
  Student,
  StudentDetail,
  SystemConfig,
} from "@/types";

type TabKey = "students" | "outbox" | "settings";

interface DemoLogStep {
  id: number;
  title: string;
  detail: string;
  status: "running" | "done" | "error";
}

const STAGE_LABEL: Record<string, { text: string; cls: string }> = {
  LINK_SENT: { text: "Waiting Form", cls: "bg-sky-500/15 text-sky-300 border-sky-500/30" },
  FORM_SUBMITTED: { text: "Waiting App", cls: "bg-indigo-500/15 text-indigo-300 border-indigo-500/30" },
  APP_LOGGED_IN: { text: "In-App Qs", cls: "bg-purple-500/15 text-purple-300 border-purple-500/30" },
  ONBOARDED: { text: "Onboarded", cls: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30" },
  ESCALATED: { text: "Escalated", cls: "bg-red-500/15 text-red-300 border-red-500/30" },
};

const STATUS_CLS: Record<string, string> = {
  SENT: "bg-emerald-500/15 text-emerald-300",
  RETRIED_SENT: "bg-amber-500/15 text-amber-300",
  FALLBACK_SENT: "bg-orange-500/15 text-orange-300",
  FAILED: "bg-red-500/15 text-red-300",
};

export default function HomePage() {
  const [tab, setTab] = useState<TabKey>("students");
  const [overview, setOverview] = useState<Overview | null>(null);
  const [students, setStudents] = useState<Student[]>([]);
  const [outbox, setOutbox] = useState<NotificationOutboxItem[]>([]);
  const [attention, setAttention] = useState<AttentionItem[]>([]);
  const [config, setConfig] = useState<SystemConfig | null>(null);
  const [questions, setQuestions] = useState<QuestionNode[]>([]);
  const [selected, setSelected] = useState<StudentDetail | null>(null);
  const [showNewModal, setShowNewModal] = useState(false);
  const [editingSettings, setEditingSettings] = useState(false);
  const [tourOpen, setTourOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [demoPanelOpen, setDemoPanelOpen] = useState(false);
  const [demoStudentName, setDemoStudentName] = useState("");
  const [demoStudentId, setDemoStudentId] = useState<string | null>(null);
  const [demoSteps, setDemoSteps] = useState<DemoLogStep[]>([]);
  const [toast, setToast] = useState<string | null>(null);

  const tourSteps: TourStep[] = [
    {
      target: "new-student",
      tab: "students",
      title: "1. Start Onboarding (Trigger)",
      description:
        "Simulates a Razorpay payment webhook or Admin Grant Trial. Duplicate events are automatically blocked.",
    },
    {
      target: "time-controls",
      tab: "students",
      title: "2. Fast-Forward Time & Quiet Hours",
      description:
        "Test 4-hour reminders without waiting. Reminders due at 10 PM IST are held safely and sent at 8:00 AM IST.",
    },
    {
      target: "students-list",
      tab: "students",
      title: "3. Strict 4-Step Pipeline",
      description:
        "Follows Form → App Login → Adaptive Questions → Done. Steps unlock strictly in order and save progress anytime.",
    },
    {
      target: "tab-outbox",
      tab: "outbox",
      title: "4. Alerts & Mocked Outbox",
      description:
        "Nothing fails silently: retries, WhatsApp → SMS → Email fallbacks, and CRO escalation briefs appear here.",
    },
    {
      target: "tab-settings",
      tab: "settings",
      title: "5. Read-Only Config & Question Tree",
      description:
        "Clean summary by default. Click Edit to change intervals, quiet hours, or Stage 5 branching rules without redeploying.",
    },
  ];
  const [busy, setBusy] = useState(false);

  // Add Student (Webhook or Trial) modal state
  const [mode, setMode] = useState<"webhook" | "trial">("webhook");
  const [eventId, setEventId] = useState("");
  const [studentName, setStudentName] = useState("");
  const [parentName, setParentName] = useState("");
  const [parentPhone, setParentPhone] = useState("");
  const [parentEmail, setParentEmail] = useState("");
  const [studentPhone, setStudentPhone] = useState("");

  function generateUniqueStudent() {
    const firstNames = ["Aryan", "Ishaan", "Riya", "Ananya", "Vihaan", "Sanya", "Karan", "Naina", "Arjun", "Meera"];
    const lastNames = ["Sharma", "Patel", "Verma", "Nair", "Mehta", "Kapoor", "Joshi", "Rao", "Gupta", "Iyer"];
    const parentFirsts = ["Rajesh", "Priya", "Suresh", "Neha", "Vikram", "Kavita", "Amit", "Sunita"];
    const existingNames = new Set(students.map((s) => s.student_name.toLowerCase()));

    let sName = "";
    let lName = "";
    for (let i = 0; i < 20; i++) {
      const f = firstNames[Math.floor(Math.random() * firstNames.length)];
      lName = lastNames[Math.floor(Math.random() * lastNames.length)];
      const candidate = `${f} ${lName}`;
      if (!existingNames.has(candidate.toLowerCase())) {
        sName = candidate;
        break;
      }
    }
    if (!sName) {
      sName = `Student ${Math.floor(100 + Math.random() * 900)}`;
      lName = "Kumar";
    }
    const pFirst = parentFirsts[Math.floor(Math.random() * parentFirsts.length)];
    const randSuffix = Math.floor(1000 + Math.random() * 9000);
    const pPhone = `+9198${Math.floor(10000000 + Math.random() * 89999999)}`;
    const sPhone = `+9197${Math.floor(10000000 + Math.random() * 89999999)}`;
    const slug = sName.toLowerCase().replace(/\s+/g, ".");

    return {
      eventId: `evt_${Date.now().toString(36)}_${randSuffix}`,
      studentName: sName,
      parentName: `${pFirst} ${lName}`,
      parentPhone: pPhone,
      studentPhone: sPhone,
      parentEmail: `${slug}.${randSuffix}@example.com`,
    };
  }

  function openNewStudentModal() {
    const s = generateUniqueStudent();
    setEventId(s.eventId);
    setStudentName(s.studentName);
    setParentName(s.parentName);
    setParentPhone(s.parentPhone);
    setStudentPhone(s.studentPhone);
    setParentEmail(s.parentEmail);
    setShowNewModal(true);
  }

  async function handleManualRefresh() {
    setRefreshing(true);
    try {
      await refresh();
      notify("Synced with database.");
    } finally {
      setTimeout(() => setRefreshing(false), 300);
    }
  }

  async function runAutoDemo() {
    if (busy) return;
    setBusy(true);
    setTab("students");
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
    const pushStep = (id: number, title: string, detail: string) => {
      setDemoSteps((prev) => [
        ...prev.map((step) => (step.status === "running" ? { ...step, status: "done" as const } : step)),
        { id, title, detail, status: "running" },
      ]);
    };

    try {
      const s = generateUniqueStudent();
      setDemoStudentName(s.studentName);
      setDemoStudentId(null);
      setDemoSteps([]);
      setDemoPanelOpen(true);

      pushStep(1, "Payment Webhook Triggered", `Created ${s.studentName} (${s.eventId}), sent Parent Form link & alerted CRO.`);
      const wh = await api.triggerRazorpayWebhook({
        event_id: s.eventId,
        student_name: s.studentName,
        parent_name: s.parentName,
        parent_phone: s.parentPhone,
        parent_email: s.parentEmail,
        student_phone: s.studentPhone,
      });
      const stu = wh.student as Student;
      setDemoStudentId(stu.id);
      await refresh();
      await wait(1100);

      pushStep(2, "Quiet Hours Check (10:00 PM IST)", "Reminder fell outside 8 AM – 8 PM IST, so it was held safely (not skipped, not sent at night).");
      await api.advanceClock({ set_ist_hour: 22 });
      await refresh();
      await wait(1100);

      pushStep(3, "Morning Release (8:00 AM IST)", "Quiet hours ended at 8:00 AM IST — held reminder automatically fired to parent & CRO.");
      await api.advanceClock({ set_ist_hour: 8 });
      await refresh();
      await wait(1100);

      pushStep(4, "Parent Submits Form → APK Sent", `${s.parentName} submitted form. Form reminders stopped & APK link sent immediately.`);
      await api.submitParentForm(stu.parent_form_token, {
        student_phone: s.studentPhone,
        school_name: "Delhi Public School",
        city: "Gurugram",
        preferred_mentor_topic: "Academic Consistency & Study Habits",
        consent_accepted: true,
      });
      await refresh();
      await wait(1100);

      pushStep(5, "App Install & First Login", `${s.studentName} logged in for the first time — Stage 4 install reminders stopped.`);
      await api.firstLogin(stu.student_app_token);
      await refresh();
      await wait(900);

      pushStep(6, "Adaptive Questions → Onboarded", "Answered 3 rule-based questions (exam branch skipped) & generated welcome summary.");
      await api.submitAnswer(stu.student_app_token, "primary_goal", "Improve my study consistency");
      await api.submitAnswer(stu.student_app_token, "preparing_exam", "No");
      await api.submitAnswer(stu.student_app_token, "daily_checkin_time", "7:00 PM - 8:00 PM");

      await api.resetClock();
      setDemoSteps((prev) => prev.map((step) => ({ ...step, status: "done" as const })));
      await refresh();
    } catch (err) {
      const msg = getErrorMessage(err);
      setDemoSteps((prev) => [
        ...prev.map((step) => (step.status === "running" ? { ...step, status: "error" as const, detail: msg } : step)),
      ]);
      notify(msg);
    } finally {
      setBusy(false);
    }
  }

  // Add Question state
  const [qPrompt, setQPrompt] = useState("");
  const [qOptions, setQOptions] = useState("Yes, No");
  const [qCondKey, setQCondKey] = useState("");
  const [qCondVal, setQCondVal] = useState("");

  const notify = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 4500);
  }, []);

  const refresh = useCallback(async () => {
    try {
      const [ov, stu, ob, att, cfg, qs] = await Promise.all([
        api.getOverview(),
        api.getStudents("ALL"),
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
      // Backend starting up
    }
  }, []);

  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, 30000);
    return () => clearInterval(timer);
  }, [refresh]);

  async function openDetail(id: string, scrollToDrawer = false) {
    try {
      setSelected(await api.getStudentDetail(id));
      if (scrollToDrawer) {
        setTimeout(() => {
          document.getElementById("student-history")?.scrollIntoView({ behavior: "smooth", block: "start" });
        }, 100);
      }
    } catch (err) {
      notify(getErrorMessage(err));
    }
  }

  async function jumpTime(payload: { hours?: number; set_ist_hour?: number }) {
    setBusy(true);
    try {
      const res = await api.advanceClock(payload);
      const t = res.tick_result;
      notify(`Clock → ${res.simulated_now_ist} (Sent: ${t.reminders_sent}, Held: ${t.deferred_quiet_hours})`);
      await refresh();
      if (selected) await openDetail(selected.student.id);
    } catch (err) {
      notify(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function resetClock() {
    setBusy(true);
    try {
      const res = await api.resetClock();
      notify(`Clock reset → ${res.simulated_now_ist}`);
      await refresh();
    } catch (err) {
      notify(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function submitTrigger(e: React.FormEvent, duplicate = false) {
    e.preventDefault();
    setBusy(true);
    try {
      const res =
        mode === "webhook"
          ? await api.triggerRazorpayWebhook({
              event_id: eventId,
              student_name: studentName,
              parent_name: parentName,
              parent_phone: parentPhone,
              parent_email: parentEmail,
              student_phone: studentPhone,
            })
          : await api.grantTrial({
              student_name: studentName,
              parent_name: parentName,
              parent_phone: parentPhone,
              parent_email: parentEmail,
              student_phone: studentPhone,
            });
      notify(res.message);
      if (!duplicate) setShowNewModal(false);
      await refresh();
      if (res.student?.id) await openDetail(res.student.id);
    } catch (err) {
      notify(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function saveConfig(patch: Partial<SystemConfig>) {
    setBusy(true);
    try {
      setConfig(await api.updateConfig(patch));
      notify("Settings saved live.");
      await refresh();
    } catch (err) {
      notify(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function addQuestion(e: React.FormEvent) {
    e.preventDefault();
    if (!qPrompt.trim()) return;
    setBusy(true);
    try {
      const baseSlug = qPrompt
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "_")
        .replace(/^_+|_+$/g, "")
        .slice(0, 28);
      const autoKey = `${baseSlug || "question"}_${Date.now().toString(36).slice(-3)}`;
      await api.createQuestion({
        key: autoKey,
        order_index: questions.length + 1,
        prompt: qPrompt.trim(),
        question_type: "single_choice",
        options: qOptions
          .split(",")
          .map((o) => o.trim())
          .filter(Boolean),
        condition: qCondKey.trim() && qCondVal.trim() ? { question_key: qCondKey.trim(), equals: qCondVal.trim() } : null,
        is_active: true,
      });
      setQPrompt("");
      setQOptions("Yes, No");
      setQCondKey("");
      setQCondVal("");
      notify("Question added.");
      await refresh();
    } catch (err) {
      notify(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const maxReminders = config?.max_reminders ?? 3;

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      {/* Clean Top Bar */}
      <header className="sticky top-0 z-20 border-b border-slate-800 bg-slate-950/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-5 py-3.5">
          <div className="flex items-center gap-3">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 text-sm font-bold text-white">
              P
            </div>
            <div>
              <h1 className="text-sm font-bold text-white">Pulseboard</h1>
              <p className="text-[11px] text-slate-400">
                {overview?.simulated_now_ist || "Loading…"}{" "}
                {overview && (
                  <span
                    className={`ml-1 rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                      overview.in_quiet_hours
                        ? "bg-amber-500/20 text-amber-300"
                        : "bg-emerald-500/15 text-emerald-300"
                    }`}
                  >
                    {overview.in_quiet_hours ? "Quiet Hours (Hold until 8 AM)" : "Sending ON"}
                  </span>
                )}
                {overview?.runtime?.last_tick_ist && (
                  <span className="ml-2 text-slate-500">
                    · Cron: <span className="text-slate-300">{overview.runtime.last_tick_ist}</span> (
                    {overview.runtime.last_tick_source})
                  </span>
                )}
              </p>
            </div>
          </div>

          <div data-tour="time-controls" className="flex flex-wrap items-center gap-1.5">
            <button
              disabled={busy}
              onClick={() => jumpTime({ hours: 4 })}
              className="inline-flex items-center gap-1 rounded-lg border border-indigo-600/50 bg-indigo-950/50 px-2.5 py-1.5 text-xs font-medium text-indigo-200 hover:bg-indigo-900/50"
            >
              <FastForward className="h-3.5 w-3.5" /> +4h
            </button>
            <button
              disabled={busy}
              onClick={() => jumpTime({ set_ist_hour: 22 })}
              className="rounded-lg border border-amber-700/50 bg-amber-950/40 px-2.5 py-1.5 text-xs font-medium text-amber-200 hover:bg-amber-900/40"
            >
              10 PM IST
            </button>
            <button
              disabled={busy}
              onClick={() => jumpTime({ set_ist_hour: 8 })}
              className="rounded-lg border border-emerald-700/50 bg-emerald-950/40 px-2.5 py-1.5 text-xs font-medium text-emerald-200 hover:bg-emerald-900/40"
            >
              8 AM IST
            </button>
            {overview?.is_clock_simulated && (
              <button
                disabled={busy}
                onClick={resetClock}
                title="Reset to real IST time"
                className="rounded-lg border border-slate-700 bg-slate-900 p-1.5 text-slate-300 hover:bg-slate-800"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            )}
            <button
              onClick={handleManualRefresh}
              disabled={refreshing}
              title="Refresh"
              className="rounded-lg border border-slate-800 bg-slate-900 p-1.5 text-slate-300 hover:bg-slate-800"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin text-indigo-400" : ""}`} />
            </button>
            <button
              disabled={busy}
              onClick={runAutoDemo}
              className="inline-flex items-center gap-1 rounded-lg border border-indigo-600/50 bg-indigo-950/50 px-2.5 py-1.5 text-xs font-medium text-indigo-200 hover:bg-indigo-900/50 disabled:opacity-50"
            >
              <Play className="h-3 w-3 text-indigo-400" /> Auto-Demo
            </button>
            <button
              onClick={() => {
                setTab("students");
                setTourOpen(true);
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
            >
              <HelpCircle className="h-3.5 w-3.5 text-indigo-400" /> Tour
            </button>
            <button
              data-tour="new-student"
              onClick={openNewStudentModal}
              className="ml-1 inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
            >
              <Plus className="h-3.5 w-3.5" /> New Student
            </button>
          </div>
        </div>
      </header>

      {toast && (
        <div className="fixed right-5 bottom-5 z-50 max-w-md rounded-xl border border-indigo-500/40 bg-slate-900 px-4 py-3 text-xs font-medium text-indigo-100 shadow-2xl">
          {toast}
        </div>
      )}

      {/* New Student Modal (Webhook / Trial) */}
      {showNewModal && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/70 p-3">
          <form
            onSubmit={(e) => submitTrigger(e, false)}
            className="max-h-[92vh] w-full max-w-md space-y-2.5 overflow-y-auto rounded-2xl border border-slate-800 bg-slate-900 p-5 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-white">Start Student Onboarding</h2>
              <button type="button" onClick={() => setShowNewModal(false)} className="text-slate-400 hover:text-white">
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2 rounded-lg bg-slate-950 p-1 text-xs">
              <button
                type="button"
                onClick={() => setMode("webhook")}
                className={`rounded-md py-1.5 font-medium ${mode === "webhook" ? "bg-indigo-600 text-white" : "text-slate-400"}`}
              >
                Razorpay Webhook
              </button>
              <button
                type="button"
                onClick={() => setMode("trial")}
                className={`rounded-md py-1.5 font-medium ${mode === "trial" ? "bg-emerald-600 text-white" : "text-slate-400"}`}
              >
                Admin Grant Trial
              </button>
            </div>

            {mode === "webhook" && (
              <input
                value={eventId}
                onChange={(e) => setEventId(e.target.value)}
                placeholder="Webhook event_id"
                required
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-white"
              />
            )}
            <input
              value={studentName}
              onChange={(e) => setStudentName(e.target.value)}
              placeholder="Student Name"
              required
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
            />
            <input
              value={parentName}
              onChange={(e) => setParentName(e.target.value)}
              placeholder="Parent Name"
              required
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                value={parentPhone}
                onChange={(e) => setParentPhone(e.target.value)}
                placeholder="Parent Phone"
                required
                className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
              />
              <input
                value={studentPhone}
                onChange={(e) => setStudentPhone(e.target.value)}
                placeholder="Student Phone"
                className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
              />
            </div>
            <input
              value={parentEmail}
              onChange={(e) => setParentEmail(e.target.value)}
              placeholder="Parent Email"
              required
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
            />

            <div className="pt-1">
              <button
                disabled={busy}
                type="submit"
                className="w-full rounded-lg bg-indigo-600 py-2 text-xs font-semibold text-white hover:bg-indigo-500"
              >
                {mode === "webhook" ? "Fire Payment Webhook" : "Grant Trial"}
              </button>
            </div>
          </form>
        </div>
      )}

      <main className="mx-auto max-w-6xl space-y-5 px-5 py-6">
        {/* 3 Simple Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
          <div className="flex gap-2">
            {[
              { key: "students", label: `Students (${students.length})`, icon: Users },
              {
                key: "outbox",
                label: `Alerts & Outbox (${overview?.open_attention_count ?? 0})`,
                icon: Bell,
              },
              { key: "settings", label: "Settings", icon: Settings },
            ].map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.key}
                  data-tour={`tab-${t.key}`}
                  onClick={() => setTab(t.key as TabKey)}
                  className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-medium transition ${
                    tab === t.key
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

          <div className="text-[11px] text-slate-400">
            Onboarded: <strong className="text-emerald-400">{overview?.metrics?.onboarded_pct ?? 0}%</strong> ·
            Delivery: <strong className="text-white">{overview?.metrics?.delivery_success_pct ?? 100}%</strong>
            {overview?.gemini_enabled && (
              <span className="ml-2 inline-flex items-center gap-1 text-indigo-300">
                <Sparkles className="h-3 w-3" /> Gemini
              </span>
            )}
          </div>
        </div>

        {/* TAB 1: STUDENTS */}
        {tab === "students" && (
          <div className="space-y-5">
            <div data-tour="students-list" className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-900/60">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-800 bg-slate-900 text-[11px] uppercase tracking-wider text-slate-400">
                  <tr>
                    <th className="px-4 py-3">Student</th>
                    <th className="px-4 py-3">Stage</th>
                    <th className="px-4 py-3">Reminders</th>
                    <th className="px-4 py-3">Next Reminder (IST)</th>
                    <th className="px-4 py-3">Portals & Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {students.map((stu) => {
                    const st = STAGE_LABEL[stu.stage] || { text: stu.stage, cls: "bg-slate-800 text-slate-300" };
                    const step1Done = Boolean(stu.parent_form_submitted_at);
                    const step2Done = Boolean(stu.first_login_at);
                    const step3Done = stu.stage === "ONBOARDED";
                    const ansCount = stu.answered_count ?? 0;
                    const totCount = stu.total_eligible ?? 0;

                    let nextHref = `/onboard/${stu.parent_form_token}`;
                    let nextLabel = "1. Complete Parent Form →";
                    let nextBtnCls = "border-sky-600/60 bg-sky-950/50 text-sky-200 hover:bg-sky-900/50";
                    if (step1Done && !step2Done) {
                      nextHref = `/student-app/${stu.student_app_token}`;
                      nextLabel = "2. Install & First Login →";
                      nextBtnCls = "border-indigo-600/60 bg-indigo-950/50 text-indigo-200 hover:bg-indigo-900/50";
                    } else if (step2Done && !step3Done) {
                      nextHref = `/student-app/${stu.student_app_token}`;
                      nextLabel = `3. Resume Questions (${ansCount}/${totCount}) →`;
                      nextBtnCls = "border-purple-600/60 bg-purple-950/50 text-purple-200 hover:bg-purple-900/50";
                    } else if (step3Done) {
                      nextHref = `/student-app/${stu.student_app_token}`;
                      nextLabel = "✓ View Summary";
                      nextBtnCls = "border-emerald-700/60 bg-emerald-950/40 text-emerald-300 hover:bg-emerald-900/40";
                    }

                    return (
                      <tr
                        key={stu.id}
                        onClick={() => openDetail(stu.id)}
                        className={`cursor-pointer transition hover:bg-slate-800/40 ${
                          selected?.student.id === stu.id ? "bg-indigo-950/25" : ""
                        }`}
                      >
                        <td className="px-4 py-3">
                          <div className="font-semibold text-white">{stu.student_name}</div>
                          <div className="text-[11px] text-slate-400">
                            {stu.parent_name} · {stu.parent_phone}
                          </div>
                          {/* Strict 4-step progress strip */}
                          <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[10px]">
                            <span className={step1Done ? "text-emerald-400" : "font-semibold text-sky-300"}>
                              {step1Done ? "✓" : "●"} 1. Form
                            </span>
                            <span className="text-slate-600">→</span>
                            <span
                              className={
                                step2Done ? "text-emerald-400" : step1Done ? "font-semibold text-indigo-300" : "text-slate-500"
                              }
                            >
                              {step2Done ? "✓" : step1Done ? "●" : "○"} 2. Login
                            </span>
                            <span className="text-slate-600">→</span>
                            <span
                              className={
                                step3Done ? "text-emerald-400" : step2Done ? "font-semibold text-purple-300" : "text-slate-500"
                              }
                            >
                              {step3Done ? "✓ 3. Qs Done" : `${step2Done ? "●" : "○"} 3. Qs (${ansCount}/${totCount})`}
                            </span>
                            <span className="text-slate-600">→</span>
                            <span className={step3Done ? "font-semibold text-emerald-400" : "text-slate-500"}>
                              {step3Done ? "✓" : "○"} 4. Done
                            </span>
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <span className={`inline-flex rounded-full border px-2.5 py-0.5 text-[10px] font-semibold ${st.cls}`}>
                            {st.text}
                          </span>
                          {stu.is_paused && (
                            <span className="ml-1.5 rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] text-amber-300">
                              PAUSED
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-slate-300">
                          {stu.reminder_count} / {maxReminders}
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
                          <Link
                            href={nextHref}
                            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-medium ${nextBtnCls}`}
                          >
                            {nextLabel} <ExternalLink className="h-2.5 w-2.5" />
                          </Link>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Clean Inspector Drawer */}
            {selected && (
              <div id="student-history" className="scroll-mt-20 rounded-2xl border border-slate-800 bg-slate-900/80 p-5">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
                  <div>
                    <h2 className="text-sm font-bold text-white">{selected.student.student_name} — History</h2>
                    <p className="text-xs text-slate-400">{selected.student.last_reminder_note}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={async () => {
                        try {
                          if (selected.student.is_paused) await api.resumeStudent(selected.student.id);
                          else await api.pauseStudent(selected.student.id);
                          await refresh();
                          await openDetail(selected.student.id);
                        } catch (err) {
                          notify(getErrorMessage(err));
                        }
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:bg-slate-800"
                    >
                      {selected.student.is_paused ? (
                        <>
                          <Play className="h-3 w-3 text-emerald-400" /> Resume
                        </>
                      ) : (
                        <>
                          <Pause className="h-3 w-3 text-amber-400" /> Pause
                        </>
                      )}
                    </button>
                    <button
                      onClick={async () => {
                        try {
                          const r = await api.resendStudent(selected.student.id);
                          notify(r.resent ? `Resent: ${r.step}` : r.message);
                          await refresh();
                          await openDetail(selected.student.id);
                        } catch (err) {
                          notify(getErrorMessage(err));
                        }
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:bg-slate-800"
                    >
                      <Send className="h-3 w-3 text-sky-400" /> Resend Link
                    </button>
                    <button onClick={() => setSelected(null)} className="ml-1 text-xs text-slate-400 hover:text-white">
                      Close ✕
                    </button>
                  </div>
                </div>

                {(selected.student.ai_welcome_summary || selected.student.ai_escalation_brief) && (
                  <div className="mt-3 rounded-xl border border-indigo-800/50 bg-indigo-950/30 p-3 text-xs text-indigo-100">
                    <Sparkles className="mr-1.5 inline h-3.5 w-3.5 text-indigo-300" />
                    {selected.student.ai_welcome_summary || selected.student.ai_escalation_brief}
                  </div>
                )}

                <div className="mt-4 grid gap-4 md:grid-cols-2">
                  <div className="space-y-2">
                    <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      Timeline ({selected.events.length})
                    </h3>
                    <div className="max-h-60 space-y-2 overflow-y-auto pr-1 text-xs">
                      {(selected.events ?? []).map((ev) => (
                        <div key={ev.id} className="rounded-lg border border-slate-800 bg-slate-950/70 p-2.5">
                          <div className="flex justify-between text-[10px] text-slate-500">
                            <span className="font-mono text-sky-300">{ev.event_type}</span>
                            <span>{ev.created_ist}</span>
                          </div>
                          <p className="mt-1 text-slate-300">{ev.message}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div className="space-y-2">
                    <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      Messages Sent ({selected.notifications.length})
                    </h3>
                    <div className="max-h-60 space-y-2 overflow-y-auto pr-1 text-xs">
                      {(selected.notifications ?? []).map((n) => (
                        <div key={n.id} className="rounded-lg border border-slate-800 bg-slate-950/70 p-2.5">
                          <div className="flex justify-between">
                            <span className="font-mono text-[10px] text-indigo-300">{n.step}</span>
                            <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${STATUS_CLS[n.status]}`}>
                              {n.status} · {n.channel}
                            </span>
                          </div>
                          <p className="mt-1 text-slate-300">{n.body}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 2: ALERTS & OUTBOX */}
        {tab === "outbox" && (
          <div className="space-y-6">
            <section className="space-y-2.5">
              <h2 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-amber-300">
                <AlertTriangle className="h-4 w-4" /> Needs Attention ({attention.length})
              </h2>
              {attention.length === 0 ? (
                <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-6 text-center text-xs text-slate-400">
                  <CheckCircle2 className="mx-auto mb-1.5 h-6 w-6 text-emerald-400" />
                  Zero open issues.
                </div>
              ) : (
                attention.map((item) => (
                  <div
                    key={item.id}
                    className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-amber-800/50 bg-slate-900/80 p-4 text-xs"
                  >
                    <div className="space-y-1">
                      <div className="font-semibold text-white">
                        {item.student_name} · <span className="text-amber-300">{item.attention_type}</span>
                      </div>
                      <p className="text-slate-300">{item.details}</p>
                      {item.ai_brief && <p className="text-indigo-200">AI Brief: {item.ai_brief}</p>}
                    </div>
                    <button
                      onClick={async () => {
                        try {
                          await api.resolveAttention(item.id);
                          notify("Resolved.");
                          await refresh();
                        } catch (err) {
                          notify(getErrorMessage(err));
                        }
                      }}
                      className="rounded-lg border border-emerald-700/60 bg-emerald-950/40 px-3 py-1 text-xs text-emerald-300"
                    >
                      Resolve
                    </button>
                  </div>
                ))
              )}
            </section>

            <section className="space-y-2.5">
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                Outbox ({outbox.length})
              </h2>
              {outbox.map((n) => (
                <div key={n.id} className="rounded-xl border border-slate-800 bg-slate-900/70 p-3.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-white">
                      {n.student_name} · <span className="font-mono text-indigo-300">{n.step}</span> ({n.channel})
                    </span>
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${STATUS_CLS[n.status]}`}>
                      {n.status}
                    </span>
                  </div>
                  <p className="mt-1.5 text-slate-300">{n.body}</p>
                  {n.error_reason && <p className="mt-1 text-[11px] text-red-300">{n.error_reason}</p>}
                </div>
              ))}
            </section>
          </div>
        )}

        {/* TAB 3: SETTINGS (Read-only by default with Edit toggle) */}
        {tab === "settings" && config && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <p className="text-xs text-slate-400">
                {editingSettings
                  ? "Editing live configuration (saves directly to database)."
                  : "Read-only summary. Click Edit to adjust rules or Stage 5 questions."}
              </p>
              <button
                onClick={() => setEditingSettings(!editingSettings)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
              >
                <Pencil className="h-3 w-3" />
                {editingSettings ? "Done Editing" : "Edit Settings"}
              </button>
            </div>

            <div className="grid gap-6 lg:grid-cols-2">
              <div className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
                <h2 className="text-sm font-bold text-white">Timing, Quiet Hours & Failure Test</h2>
                {!editingSettings ? (
                  <dl className="space-y-2.5 text-xs">
                    <div className="flex justify-between border-b border-slate-800/70 pb-2">
                      <dt className="text-slate-400">Reminder Interval</dt>
                      <dd className="font-semibold text-white">Every {config.reminder_interval_hours} hours</dd>
                    </div>
                    <div className="flex justify-between border-b border-slate-800/70 pb-2">
                      <dt className="text-slate-400">Active Sending Window</dt>
                      <dd className="font-semibold text-white">
                        {config.quiet_hours_start_hour}:00 – {config.quiet_hours_end_hour}:00 IST
                      </dd>
                    </div>
                    <div className="flex justify-between border-b border-slate-800/70 pb-2">
                      <dt className="text-slate-400">Max Reminders Before Escalate</dt>
                      <dd className="font-semibold text-white">{config.max_reminders}</dd>
                    </div>
                    <div className="flex justify-between pb-1">
                      <dt className="text-slate-400">WhatsApp Failure Simulation</dt>
                      <dd className={config.simulate_whatsapp_fail ? "font-semibold text-amber-300" : "text-slate-300"}>
                        {config.simulate_whatsapp_fail ? "ON (falling back to SMS)" : "OFF"}
                      </dd>
                    </div>
                  </dl>
                ) : (
                  <>
                    <div className="grid grid-cols-2 gap-3 text-xs">
                      <label className="space-y-1">
                        <span className="text-slate-400">Reminder Interval (hrs)</span>
                        <input
                          type="number"
                          step="0.5"
                          value={config.reminder_interval_hours}
                          onChange={(e) => setConfig({ ...config, reminder_interval_hours: Number(e.target.value) })}
                          className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-white"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="text-slate-400">Max Reminders</span>
                        <input
                          type="number"
                          value={config.max_reminders}
                          onChange={(e) => setConfig({ ...config, max_reminders: Number(e.target.value) })}
                          className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-white"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="text-slate-400">Window Start (IST hr)</span>
                        <input
                          type="number"
                          value={config.quiet_hours_start_hour}
                          onChange={(e) => setConfig({ ...config, quiet_hours_start_hour: Number(e.target.value) })}
                          className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-white"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="text-slate-400">Window End (IST hr)</span>
                        <input
                          type="number"
                          value={config.quiet_hours_end_hour}
                          onChange={(e) => setConfig({ ...config, quiet_hours_end_hour: Number(e.target.value) })}
                          className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-white"
                        />
                      </label>
                    </div>

                    <label className="flex items-center gap-2 text-xs text-amber-200">
                      <input
                        type="checkbox"
                        checked={config.simulate_whatsapp_fail}
                        onChange={(e) => setConfig({ ...config, simulate_whatsapp_fail: e.target.checked })}
                        className="h-4 w-4 accent-amber-500"
                      />
                      Simulate WhatsApp Failure (auto-falls back to SMS)
                    </label>

                    <div className="flex gap-2">
                      <button
                        disabled={busy}
                        onClick={() =>
                          saveConfig({
                            reminder_interval_hours: config.reminder_interval_hours,
                            max_reminders: config.max_reminders,
                            quiet_hours_start_hour: config.quiet_hours_start_hour,
                            quiet_hours_end_hour: config.quiet_hours_end_hour,
                            simulate_whatsapp_fail: config.simulate_whatsapp_fail,
                          })
                        }
                        className="flex-1 rounded-lg bg-indigo-600 py-2 text-xs font-semibold text-white hover:bg-indigo-500"
                      >
                        Save Settings
                      </button>
                      <button
                        disabled={busy}
                        onClick={async () => {
                          if (!window.confirm("Reset demo back to 2 fresh students?")) return;
                          setBusy(true);
                          try {
                            const r = await api.resetDemoData();
                            setSelected(null);
                            notify(r.message);
                            await refresh();
                          } catch (err) {
                            notify(getErrorMessage(err));
                          } finally {
                            setBusy(false);
                          }
                        }}
                        className="rounded-lg border border-red-700/60 bg-red-950/30 px-3 py-2 text-xs font-medium text-red-300"
                      >
                        Reset Demo
                      </button>
                    </div>
                  </>
                )}
              </div>

              <div className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
                <h2 className="text-sm font-bold text-white">Stage 5 Adaptive Questions ({questions.length})</h2>
                <div className="max-h-60 space-y-2 overflow-y-auto pr-1 text-xs">
                  {questions.map((q) => (
                    <div key={q.id || q.key} className="flex items-start justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950/70 p-2.5">
                      <div>
                        <span className="font-mono text-[10px] text-indigo-300">{q.key}</span>
                        <p className="text-white">{q.prompt}</p>
                        {q.condition && (
                          <span className="text-[10px] text-amber-300">
                            Only show when {q.condition.question_key} = &quot;{q.condition.equals}&quot;
                          </span>
                        )}
                      </div>
                      {editingSettings && q.id && (
                        <button
                          onClick={async () => {
                            try {
                              await api.deleteQuestion(q.id!);
                              notify("Deleted question.");
                              await refresh();
                            } catch (err) {
                              notify(getErrorMessage(err));
                            }
                          }}
                          className="text-slate-500 hover:text-red-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
                {editingSettings && (
                  <form onSubmit={addQuestion} className="space-y-2 border-t border-slate-800 pt-3 text-xs">
                    <input
                      value={qPrompt}
                      onChange={(e) => setQPrompt(e.target.value)}
                      placeholder="Question (e.g. Do you prefer morning study?)"
                      required
                      className="w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-white"
                    />
                    <input
                      value={qOptions}
                      onChange={(e) => setQOptions(e.target.value)}
                      placeholder="Answer choices (comma-separated, e.g. Yes, No)"
                      required
                      className="w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-white"
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <select
                        value={qCondKey}
                        onChange={(e) => setQCondKey(e.target.value)}
                        className="rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-white"
                      >
                        <option value="">Always show (no condition)</option>
                        {questions.map((item) => (
                          <option key={item.key} value={item.key}>
                            Only if {item.key} =
                          </option>
                        ))}
                      </select>
                      <input
                        value={qCondVal}
                        onChange={(e) => setQCondVal(e.target.value)}
                        disabled={!qCondKey}
                        placeholder={qCondKey ? "Expected answer (e.g. Yes)" : "No condition"}
                        className="rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-white disabled:opacity-40"
                      />
                    </div>
                    <button
                      disabled={busy}
                      type="submit"
                      className="w-full rounded-lg bg-emerald-600 py-1.5 font-semibold text-white hover:bg-emerald-500"
                    >
                      Add Question
                    </button>
                  </form>
                )}
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Persistent Side Live-Feed for Auto-Demo */}
      {demoPanelOpen && (
        <aside className="fixed top-20 right-4 bottom-4 z-30 flex w-80 flex-col rounded-2xl border border-indigo-500/40 bg-slate-900/95 p-4 shadow-2xl backdrop-blur">
          <div className="flex items-start justify-between border-b border-slate-800 pb-3">
            <div>
              <div className="flex items-center gap-1.5 text-xs font-bold text-white">
                <Sparkles className="h-3.5 w-3.5 text-indigo-400" />
                Auto-Demo Live Feed
              </div>
              <p className="mt-0.5 text-[11px] text-slate-400">
                Student: <strong className="text-slate-200">{demoStudentName}</strong>
              </p>
            </div>
            <button
              onClick={() => setDemoPanelOpen(false)}
              title="Close live feed"
              className="text-slate-400 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="mt-3 flex-1 space-y-2.5 overflow-y-auto pr-1 text-xs">
            {demoSteps.map((st) => (
              <div
                key={st.id}
                className={`rounded-xl border p-2.5 ${
                  st.status === "running"
                    ? "border-indigo-500/60 bg-indigo-950/40"
                    : st.status === "error"
                      ? "border-red-700/60 bg-red-950/40"
                      : "border-slate-800 bg-slate-950/70"
                }`}
              >
                <div className="flex items-center gap-2 font-semibold text-white">
                  {st.status === "done" ? (
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                  ) : st.status === "error" ? (
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-red-400" />
                  ) : (
                    <RefreshCw className="h-3.5 w-3.5 shrink-0 animate-spin text-indigo-400" />
                  )}
                  <span>
                    {st.id}. {st.title}
                  </span>
                </div>
                <p className="mt-1 pl-5 text-[11px] leading-relaxed text-slate-300">{st.detail}</p>
              </div>
            ))}
          </div>

          {!busy && demoStudentId && (
            <div className="mt-3 space-y-2 border-t border-slate-800 pt-3">
              <p className="text-[11px] text-slate-400">
                Click <strong className="text-slate-200">{demoStudentName}</strong> in the{" "}
                <strong className="text-slate-200">Students</strong> tab to view full timeline &amp; messages.
              </p>
              <button
                onClick={() => setDemoPanelOpen(false)}
                className="w-full rounded-lg border border-slate-700 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
              >
                Close
              </button>
            </div>
          )}
        </aside>
      )}

      <ProductTour
        open={tourOpen}
        steps={tourSteps}
        onStepChange={(s) => {
          if (s.tab) setTab(s.tab);
        }}
        onClose={() => setTourOpen(false)}
      />
    </div>
  );
}
