"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, Bell, CheckCircle2 } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { api, getErrorMessage } from "@/lib/api";
import type { AttentionItem, NotificationOutboxItem, Overview } from "@/types";

const STATUS_STYLES: Record<string, string> = {
  SENT: "bg-emerald-500/15 text-emerald-300",
  RETRIED_SENT: "bg-amber-500/15 text-amber-300",
  FALLBACK_SENT: "bg-orange-500/15 text-orange-300",
  FAILED: "bg-red-500/15 text-red-300",
};

export default function OutboxPage() {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [attention, setAttention] = useState<AttentionItem[]>([]);
  const [outbox, setOutbox] = useState<NotificationOutboxItem[]>([]);
  const [toast, setToast] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 4000);
  }, []);

  const refresh = useCallback(async () => {
    try {
      const [ov, att, ob] = await Promise.all([
        api.getOverview(),
        api.getAttention(false),
        api.getOutbox(),
      ]);
      setOverview(ov);
      setAttention(att);
      setOutbox(ob);
    } catch {
      // Backend warming up
    }
  }, []);

  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, 30000);
    return () => clearInterval(timer);
  }, [refresh]);

  return (
    <AppShell
      title="Outbox & Needs Attention"
      subtitle="Nothing fails silently — view every WhatsApp, SMS, Email, and CRO alert plus failures."
      overview={overview}
      onRefresh={refresh}
      busy={busy}
    >
      {toast && (
        <div className="fixed right-5 bottom-5 z-50 rounded-xl border border-indigo-500/40 bg-slate-900 px-4 py-3 text-xs font-medium text-indigo-100 shadow-2xl">
          {toast}
        </div>
      )}

      <div className="space-y-8">
        {/* Needs Attention */}
        <section className="space-y-3">
          <h2 className="flex items-center gap-2 text-sm font-bold text-amber-300">
            <AlertTriangle className="h-4 w-4" />
            Needs Attention ({attention.length})
          </h2>

          {attention.length === 0 ? (
            <div className="rounded-2xl border border-slate-800 bg-slate-900/50 p-6 text-center text-xs text-slate-400">
              <CheckCircle2 className="mx-auto mb-2 h-7 w-7 text-emerald-400" />
              No open issues — every delivery and student is healthy.
            </div>
          ) : (
            <div className="space-y-2.5">
              {attention.map((item) => (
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
                        <strong className="mr-1">AI CRO Brief:</strong>
                        {item.ai_brief}
                      </p>
                    )}
                  </div>
                  <button
                    disabled={busy}
                    onClick={async () => {
                      setBusy(true);
                      try {
                        await api.resolveAttention(item.id);
                        showToast("Marked as resolved.");
                        await refresh();
                      } catch (err) {
                        showToast(getErrorMessage(err));
                      } finally {
                        setBusy(false);
                      }
                    }}
                    className="rounded-lg border border-emerald-700/60 bg-emerald-950/40 px-3 py-1.5 text-xs font-medium text-emerald-300 hover:bg-emerald-900/40"
                  >
                    Resolve
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Outbox */}
        <section className="space-y-3">
          <h2 className="flex items-center gap-2 text-sm font-bold text-white">
            <Bell className="h-4 w-4 text-indigo-400" />
            Mocked Delivery Outbox ({outbox.length})
          </h2>

          <div className="space-y-2.5">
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
        </section>
      </div>
    </AppShell>
  );
}
