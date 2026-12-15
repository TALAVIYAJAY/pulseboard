"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, FastForward, RotateCcw, ShieldAlert, Trash2, Zap } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { api, getErrorMessage } from "@/lib/api";
import type { Overview, SystemConfig } from "@/types";

export default function SimulatorPage() {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [config, setConfig] = useState<SystemConfig | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [whEventId, setWhEventId] = useState("evt_demo_101");
  const [whStudentName, setWhStudentName] = useState("Rohan Verma");
  const [whParentName, setWhParentName] = useState("Suresh Verma");
  const [whParentPhone, setWhParentPhone] = useState("+919876543299");
  const [whParentEmail, setWhParentEmail] = useState("suresh.verma@example.com");
  const [whStudentPhone, setWhStudentPhone] = useState("+919876500099");
  const [whGrade, setWhGrade] = useState("Grade 9");

  const [trStudentName, setTrStudentName] = useState("Kavya Iyer");
  const [trParentName, setTrParentName] = useState("Vikram Iyer");
  const [trParentPhone, setTrParentPhone] = useState("+919822211100");
  const [trParentEmail, setTrParentEmail] = useState("vikram.iyer@example.com");
  const [trGrade, setTrGrade] = useState("Grade 8");

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 5000);
  }, []);

  const refresh = useCallback(async () => {
    try {
      const [ov, cfg] = await Promise.all([api.getOverview(), api.getConfig()]);
      setOverview(ov);
      setConfig(cfg);
    } catch {
      // Backend warming up
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  async function handleAdvance(payload: { hours?: number; set_ist_hour?: number }) {
    setBusy(true);
    try {
      const res = await api.advanceClock(payload);
      const t = res.tick_result;
      showToast(
        `Demo Clock → ${res.simulated_now_ist} | Sent: ${t.reminders_sent}, Quiet-hour deferred: ${t.deferred_quiet_hours}, Escalated: ${t.escalated}`
      );
      await refresh();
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

  async function handleWebhook(e: React.FormEvent, customId?: string) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await api.triggerRazorpayWebhook({
        event_id: customId || whEventId,
        student_name: whStudentName,
        parent_name: whParentName,
        parent_phone: whParentPhone,
        parent_email: whParentEmail,
        student_phone: whStudentPhone,
        grade: whGrade,
      });
      showToast(res.message);
      await refresh();
    } catch (err) {
      showToast(getErrorMessage(err));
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
      await refresh();
    } catch (err) {
      showToast(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function toggleFault(key: "simulate_whatsapp_fail" | "simulate_sms_fail" | "simulate_email_bounce", val: boolean) {
    if (!config) return;
    setBusy(true);
    try {
      const updated = await api.updateConfig({ [key]: val });
      setConfig(updated);
      showToast("Fault simulation updated.");
    } catch (err) {
      showToast(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleResetDemo() {
    if (!window.confirm("Reset all demo students, outbox, and alerts back to 2 fresh students?")) return;
    setBusy(true);
    try {
      const res = await api.resetDemoData();
      showToast(res.message);
      await refresh();
    } catch (err) {
      showToast(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AppShell
      title="Demo & Testing Simulator"
      subtitle="Test webhooks, duplicate protection, fast-forward time, quiet hours, and failure fallbacks."
      overview={overview}
      onRefresh={refresh}
      onResetClock={handleResetClock}
      busy={busy}
    >
      {toast && (
        <div className="fixed right-5 bottom-5 z-50 max-w-md rounded-xl border border-indigo-500/40 bg-slate-900 px-4 py-3 text-xs font-medium text-indigo-100 shadow-2xl">
          {toast}
        </div>
      )}

      <div className="space-y-6">
        {/* Step 1: Time Fast-Forward & Quiet Hours */}
        <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-white">1. Fast-Forward Time & Quiet Hours (IST)</h2>
              <p className="text-xs text-slate-400">
                Jump forward without waiting 4 hours. Reminders due between 8 PM – 8 AM IST shift to 8:00 AM IST.
              </p>
            </div>
            <Link href="/" className="inline-flex items-center gap-1 text-xs text-indigo-400 hover:underline">
              View Result in Pipeline <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <button
              disabled={busy}
              onClick={() => handleAdvance({ hours: 1 })}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-xs font-medium hover:bg-slate-800"
            >
              <FastForward className="h-3.5 w-3.5 text-sky-400" /> +1 Hour
            </button>
            <button
              disabled={busy}
              onClick={() => handleAdvance({ hours: 4 })}
              className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-600/60 bg-indigo-950/60 px-3.5 py-2 text-xs font-medium text-indigo-200 hover:bg-indigo-900/60"
            >
              <FastForward className="h-3.5 w-3.5 text-indigo-400" /> +4 Hours (Fire Reminder)
            </button>
            <button
              disabled={busy}
              onClick={() => handleAdvance({ set_ist_hour: 22 })}
              className="rounded-xl border border-amber-700/60 bg-amber-950/40 px-3.5 py-2 text-xs font-medium text-amber-200 hover:bg-amber-900/40"
            >
              Jump to 10:00 PM IST (Night)
            </button>
            <button
              disabled={busy}
              onClick={() => handleAdvance({ set_ist_hour: 8 })}
              className="rounded-xl border border-emerald-700/60 bg-emerald-950/40 px-3.5 py-2 text-xs font-medium text-emerald-200 hover:bg-emerald-900/40"
            >
              Jump to 8:00 AM IST (Morning)
            </button>
            {overview?.is_clock_simulated && (
              <button
                disabled={busy}
                onClick={handleResetClock}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800"
              >
                <RotateCcw className="h-3.5 w-3.5" /> Reset to Real Time
              </button>
            )}
          </div>
        </section>

        {/* Step 2: Triggers */}
        <section className="grid gap-6 md:grid-cols-2">
          <form
            onSubmit={(e) => handleWebhook(e)}
            className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900/70 p-5"
          >
            <div className="flex items-center gap-2">
              <Zap className="h-4 w-4 text-indigo-400" />
              <h2 className="text-sm font-bold text-white">2A. Simulate Razorpay Payment Webhook</h2>
            </div>
            <p className="text-xs text-slate-400">
              Click <strong>Fire Duplicate</strong> with the same <code className="text-indigo-300">event_id</code> to
              prove idempotency.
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
                placeholder="Student Phone"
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
            <div className="flex gap-2 pt-1">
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
            <h2 className="text-sm font-bold text-white">2B. Admin Grant Trial</h2>
            <p className="text-xs text-slate-400">
              Enters the exact same idempotent pipeline. Try phone <code className="text-amber-300">123</code> or email{" "}
              <code className="text-amber-300">bounce@example.com</code> to test Needs Attention.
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
              placeholder="Parent Phone"
              required
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
            />
            <input
              value={trParentEmail}
              onChange={(e) => setTrParentEmail(e.target.value)}
              placeholder="Parent Email"
              required
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
            />
            <button
              disabled={busy}
              type="submit"
              className="w-full rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500"
            >
              Grant Trial & Start Onboarding
            </button>
          </form>
        </section>

        {/* Step 3: Fault Injection & Reset */}
        {config && (
          <section className="flex flex-wrap items-start justify-between gap-6 rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
            <div className="space-y-2.5">
              <div className="flex items-center gap-2 text-sm font-bold text-amber-300">
                <ShieldAlert className="h-4 w-4" />
                3. Fault-Injection Toggles (Test Retries & Fallback)
              </div>
              {[
                { key: "simulate_whatsapp_fail" as const, label: "Simulate WhatsApp Failure (falls back to SMS)" },
                { key: "simulate_sms_fail" as const, label: "Simulate SMS Failure (falls back to Email)" },
                { key: "simulate_email_bounce" as const, label: "Simulate Email Hard Bounce (flags Needs Attention)" },
              ].map((f) => (
                <label key={f.key} className="flex items-center gap-2.5 text-xs text-slate-300">
                  <input
                    type="checkbox"
                    checked={Boolean(config[f.key])}
                    onChange={(e) => toggleFault(f.key, e.target.checked)}
                    className="h-4 w-4 accent-amber-500"
                  />
                  {f.label}
                </label>
              ))}
            </div>

            <div className="space-y-2">
              <div className="text-xs font-semibold text-slate-300">Clean Slate for Demo Recording</div>
              <button
                disabled={busy}
                onClick={handleResetDemo}
                className="inline-flex items-center gap-1.5 rounded-xl border border-red-700/60 bg-red-950/30 px-4 py-2 text-xs font-semibold text-red-300 hover:bg-red-900/40"
              >
                <Trash2 className="h-3.5 w-3.5" /> Reset Demo Data (2 Fresh Students)
              </button>
            </div>
          </section>
        )}
      </div>
    </AppShell>
  );
}
