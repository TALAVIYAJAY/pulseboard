"use client";

import { useCallback, useEffect, useState } from "react";
import { GitBranch, MessageSquareText, Pencil, Save, Trash2, X } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { api, getErrorMessage } from "@/lib/api";
import type { Overview, QuestionNode, SystemConfig } from "@/types";

export default function SettingsPage() {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [config, setConfig] = useState<SystemConfig | null>(null);
  const [questions, setQuestions] = useState<QuestionNode[]>([]);
  const [toast, setToast] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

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
    setTimeout(() => setToast(null), 4500);
  }, []);

  const refresh = useCallback(async () => {
    try {
      const [ov, cfg, qs] = await Promise.all([
        api.getOverview(),
        api.getConfig(),
        api.getQuestions(),
      ]);
      setOverview(ov);
      setConfig(cfg);
      setQuestions(qs);
    } catch {
      // Backend warming up
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  async function handleSaveConfig(patch: Partial<SystemConfig>) {
    setBusy(true);
    try {
      const updated = await api.updateConfig(patch);
      setConfig(updated);
      showToast("Saved live — applies immediately with zero redeploy.");
      await refresh();
    } catch (err) {
      showToast(getErrorMessage(err));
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
      showToast("Question added to live Stage 5 tree.");
      await refresh();
    } catch (err) {
      showToast(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  function startEditQuestion(q: QuestionNode) {
    setEditingQ({ ...q });
    setEditingQOptions((q.options ?? []).join(", "));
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
      showToast(`Updated '${editingQ.key}' live.`);
      await refresh();
    } catch (err) {
      showToast(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AppShell
      title="Rules, Templates & Question Tree"
      subtitle="Configure reminder intervals, IST quiet hours, message templates, and Stage 5 branching without a deploy."
      overview={overview}
      onRefresh={refresh}
      busy={busy}
    >
      {toast && (
        <div className="fixed right-5 bottom-5 z-50 rounded-xl border border-indigo-500/40 bg-slate-900 px-4 py-3 text-xs font-medium text-indigo-100 shadow-2xl">
          {toast}
        </div>
      )}

      {config && (
        <div className="space-y-6">
          <div className="grid gap-6 lg:grid-cols-2">
            {/* Scheduler & Quiet Hours */}
            <div className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
              <h2 className="text-sm font-bold text-white">Reminder & Quiet Hours Rules</h2>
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
              <button
                disabled={busy}
                onClick={() =>
                  handleSaveConfig({
                    reminder_interval_hours: config.reminder_interval_hours,
                    max_reminders: config.max_reminders,
                    quiet_hours_start_hour: config.quiet_hours_start_hour,
                    quiet_hours_end_hour: config.quiet_hours_end_hour,
                  })
                }
                className="w-full rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500"
              >
                Save Timing Rules
              </button>
            </div>

            {/* Stage 5 Adaptive Question Tree */}
            <div className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
              <div className="flex items-center gap-2">
                <GitBranch className="h-4 w-4 text-emerald-400" />
                <h2 className="text-sm font-bold text-white">Stage 5 Adaptive Question Tree</h2>
              </div>
              <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
                {questions.map((q) => (
                  <div key={q.id || q.key} className="rounded-lg border border-slate-800 bg-slate-950/70 p-3 text-xs">
                    {editingQ?.id === q.id ? (
                      <form onSubmit={saveEditQuestion} className="space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="font-mono text-[10px] text-indigo-300">Editing: {q.key}</span>
                          <button type="button" onClick={() => setEditingQ(null)} className="text-slate-400 hover:text-white">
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
                          <p className="mt-1 text-[10px] text-slate-400">Options: {(q.options ?? []).join(" | ")}</p>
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
                                try {
                                  await api.deleteQuestion(q.id!);
                                  showToast(`Removed question '${q.key}'.`);
                                  await refresh();
                                } catch (err) {
                                  showToast(getErrorMessage(err));
                                }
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
                <p className="font-semibold text-slate-300">Add New Rule-Based Question</p>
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

          {/* Message Templates */}
          <div className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <MessageSquareText className="h-4 w-4 text-sky-400" />
                <h2 className="text-sm font-bold text-white">Message Templates</h2>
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
    </AppShell>
  );
}
