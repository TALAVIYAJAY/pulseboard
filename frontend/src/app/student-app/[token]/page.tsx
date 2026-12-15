"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { CheckCircle2, Smartphone, Sparkles, ArrowRight, AlertTriangle } from "lucide-react";
import { api, getErrorMessage } from "@/lib/api";
import type { QuestionNode } from "@/types";

interface AppState {
  student_name: string;
  stage: string;
  parent_form_submitted: boolean;
  parent_form_token: string;
  first_login_completed: boolean;
  onboarded: boolean;
  answered_count: number;
  total_eligible: number;
  answers: Record<string, string>;
  next_question: QuestionNode | null;
  ai_welcome_summary: string | null;
}

export default function StudentAppPage() {
  const params = useParams<{ token: string }>();
  const token = params.token;

  const [state, setState] = useState<AppState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!token) return;
    api
      .getStudentApp(token)
      .then(setState)
      .catch((err) => setError(err?.response?.data?.detail || "Invalid student app link."));
  }, [token]);

  async function handleFirstLogin() {
    setBusy(true);
    setError(null);
    try {
      await api.firstLogin(token);
      const updated = await api.getStudentApp(token);
      setState(updated);
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleAnswer(questionKey: string, answer: string) {
    setBusy(true);
    setError(null);
    try {
      const res = await api.submitAnswer(token, questionKey, answer);
      setState((prev) =>
        prev
          ? {
              ...prev,
              stage: res.stage,
              first_login_completed: true,
              onboarded: res.completed,
              answered_count: res.answered_count,
              total_eligible: res.total_eligible,
              answers: res.answers,
              next_question: res.next_question,
              ai_welcome_summary: res.ai_welcome_summary,
            }
          : prev
      );
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  if (error) {
    return (
      <main className="flex min-h-screen items-center justify-center p-6">
        <div className="max-w-sm rounded-2xl border border-red-900 bg-slate-900 p-8 text-center">
          <AlertTriangle className="mx-auto h-9 w-9 text-red-400" />
          <p className="mt-3 text-sm text-slate-300">{error}</p>
          <Link href="/" className="mt-5 inline-block text-sm text-indigo-400">
            ← Ops Console
          </Link>
        </div>
      </main>
    );
  }

  if (!state) {
    return (
      <main className="flex min-h-screen items-center justify-center p-6 text-sm text-slate-400">
        Loading student app simulator…
      </main>
    );
  }

  const pct =
    state.total_eligible > 0 ? Math.min(100, Math.round((state.answered_count / state.total_eligible) * 100)) : 0;

  return (
    <main className="flex min-h-screen flex-col items-center justify-center px-4 py-4">
      <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900 p-5 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
          <div className="flex items-center gap-2 text-indigo-400">
            <Smartphone className="h-4 w-4" />
            <span className="text-xs font-semibold uppercase tracking-wider">Student App</span>
          </div>
          <Link href="/" className="text-xs text-indigo-300 hover:text-white">
            ← Back to Dashboard
          </Link>
        </div>

        {!state.parent_form_submitted ? (
          <div className="py-6 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-500/15 text-amber-300">
              <AlertTriangle className="h-6 w-6" />
            </div>
            <h1 className="mt-3 text-lg font-bold text-white">Step 1 Required First</h1>
            <p className="mt-1.5 text-xs text-slate-400">
              {state.student_name}&apos;s parent must submit the onboarding form before the student can install and
              log in to the app.
            </p>
            <Link
              href={`/onboard/${state.parent_form_token}`}
              className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-sky-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-sky-500"
            >
              Go to Step 1: Parent Form
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        ) : !state.first_login_completed ? (
          <div className="py-8 text-center">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-indigo-600/20 text-indigo-400">
              <Smartphone className="h-7 w-7" />
            </div>
            <h1 className="mt-4 text-2xl font-bold text-white">Hey {state.student_name}!</h1>
            <p className="mt-2 text-sm text-slate-400">
              Click below to simulate installing the APK and logging in for the first time. This immediately
              stops Stage 4 install reminders.
            </p>
            <button
              onClick={handleFirstLogin}
              disabled={busy}
              className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-3 text-sm font-semibold text-white transition hover:bg-indigo-500 disabled:opacity-50"
            >
              {busy ? "Logging in…" : "Simulate Install & First Login"}
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        ) : state.onboarded ? (
          <div className="space-y-3 py-3">
            <div className="text-center">
              <CheckCircle2 className="mx-auto h-9 w-9 text-emerald-400" />
              <h1 className="mt-2 text-lg font-bold text-white">You&apos;re All Set!</h1>
              <p className="text-[11px] uppercase tracking-wider text-emerald-400">Stage: ONBOARDED</p>
            </div>

            {state.ai_welcome_summary && (
              <div className="rounded-xl border border-indigo-800/60 bg-indigo-950/40 p-3">
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-indigo-300">
                  <Sparkles className="h-3.5 w-3.5" />
                  Welcome Summary
                </div>
                <p className="mt-1 text-xs leading-relaxed text-slate-200">{state.ai_welcome_summary}</p>
              </div>
            )}

            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Saved Answers
              </p>
              <dl className="mt-2 space-y-1.5 text-xs">
                {Object.entries(state.answers ?? {}).map(([k, v]) => (
                  <div key={k} className="flex justify-between gap-3 border-b border-slate-800/60 pb-1 last:border-0 last:pb-0">
                    <dt className="font-mono text-[11px] text-slate-400">{k}</dt>
                    <dd className="text-right font-medium text-slate-100">{String(v)}</dd>
                  </div>
                ))}
              </dl>
            </div>

            <Link
              href="/"
              className="block w-full rounded-xl border border-slate-700 py-2 text-center text-xs font-medium text-slate-200 hover:bg-slate-800"
            >
              Return to Ops Console
            </Link>
          </div>
        ) : state.next_question ? (
          <div className="py-5">
            <div className="mb-4">
              <div className="flex justify-between text-xs text-slate-400">
                <span>Adaptive Onboarding</span>
                <span>
                  {state.answered_count} / {state.total_eligible} ({pct}%)
                </span>
              </div>
              <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-800">
                <div
                  className="h-full rounded-full bg-indigo-500 transition-all"
                  style={{ width: `${Math.max(10, pct)}%` }}
                />
              </div>
            </div>

            <h2 className="text-lg font-semibold leading-snug text-white">
              {state.next_question.prompt}
            </h2>
            {state.next_question.condition && (
              <p className="mt-1.5 inline-block rounded bg-amber-500/10 px-2 py-0.5 font-mono text-[11px] text-amber-300">
                Rule: {state.next_question.condition.question_key} == &quot;
                {state.next_question.condition.equals}&quot;
              </p>
            )}

            <div className="mt-5 space-y-2.5">
              {(state.next_question.options ?? []).map((option) => (
                <button
                  key={option}
                  disabled={busy}
                  onClick={() => handleAnswer(state.next_question!.key, option)}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950/70 px-4 py-3 text-left text-sm text-slate-100 transition hover:border-indigo-500 hover:bg-indigo-950/40 disabled:opacity-50"
                >
                  {option}
                </button>
              ))}
            </div>
          </div>
        ) : null}
      </div>
    </main>
  );
}
