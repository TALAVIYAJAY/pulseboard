"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { CheckCircle2, Clock, ShieldCheck, Smartphone, AlertTriangle, ArrowRight } from "lucide-react";
import { api } from "@/lib/api";

interface ParentFormData {
  student_name: string;
  parent_name: string;
  grade: string | null;
  student_phone: string | null;
  cro_name: string;
  already_submitted: boolean;
  expired: boolean;
  expires_ist: string;
  student_app_token: string | null;
  apk_download_url: string;
}

export default function ParentOnboardingPage() {
  const params = useParams<{ token: string }>();
  const token = params.token;

  const [data, setData] = useState<ParentFormData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const [studentPhone, setStudentPhone] = useState("");
  const [schoolName, setSchoolName] = useState("");
  const [city, setCity] = useState("");
  const [topic, setTopic] = useState("Academic Consistency & Study Habits");
  const [consent, setConsent] = useState(true);
  const [submittedResult, setSubmittedResult] = useState<{
    apk_download_url: string;
    student_app_token: string;
    message: string;
  } | null>(null);

  useEffect(() => {
    if (!token) return;
    api
      .getParentForm(token)
      .then((res) => {
        setData(res);
        setStudentPhone(res.student_phone || "");
      })
      .catch((err) => {
        setError(err?.response?.data?.detail || "This onboarding link is invalid or unavailable.");
      })
      .finally(() => setLoading(false));
  }, [token]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const res = await api.submitParentForm(token, {
        student_phone: studentPhone,
        school_name: schoolName,
        city,
        preferred_mentor_topic: topic,
        consent_accepted: consent,
      });
      setSubmittedResult(res);
      setData((prev) =>
        prev
          ? {
              ...prev,
              already_submitted: true,
              student_app_token: res.student_app_token,
            }
          : prev
      );
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail ||
        "Could not submit form.";
      setError(msg);
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return (
      <main className="flex min-h-screen items-center justify-center p-6">
        <div className="text-sm text-slate-400">Verifying secure onboarding link…</div>
      </main>
    );
  }

  if (error && !data) {
    return (
      <main className="flex min-h-screen items-center justify-center p-6">
        <div className="max-w-md rounded-2xl border border-red-900/60 bg-slate-900 p-8 text-center">
          <AlertTriangle className="mx-auto h-10 w-10 text-red-400" />
          <h1 className="mt-4 text-xl font-semibold text-white">Invalid Onboarding Link</h1>
          <p className="mt-2 text-sm text-slate-400">{error}</p>
          <Link href="/" className="mt-6 inline-block text-sm text-indigo-400 hover:text-indigo-300">
            ← Back to Ops Console
          </Link>
        </div>
      </main>
    );
  }

  if (!data) return null;

  const isDone = data.already_submitted || Boolean(submittedResult);
  const appToken = submittedResult?.student_app_token || data.student_app_token;
  const apkUrl = submittedResult?.apk_download_url || data.apk_download_url;

  return (
    <main className="flex min-h-screen flex-col items-center justify-center px-4 py-4">
      <div className="w-full max-w-lg rounded-2xl border border-slate-800 bg-slate-900/90 p-5 shadow-2xl">
        <div className="flex items-center justify-between gap-4 border-b border-slate-800 pb-3">
          <div className="flex items-center gap-2 text-emerald-400">
            <ShieldCheck className="h-5 w-5" />
            <span className="text-xs font-medium uppercase tracking-wider">Secure Parent Link</span>
          </div>
          <Link href="/" className="text-xs text-indigo-300 hover:text-white">
            ← Back to Dashboard
          </Link>
        </div>

        {data.expired && !isDone ? (
          <div className="mt-8 text-center">
            <Clock className="mx-auto h-10 w-10 text-amber-400" />
            <h1 className="mt-4 text-2xl font-bold text-white">Link Expired</h1>
            <p className="mt-2 text-sm text-slate-400">
              This link expired at {data.expires_ist}. Please contact {data.cro_name} for a fresh link.
            </p>
          </div>
        ) : isDone ? (
          <div className="mt-6 space-y-5">
            <div className="flex items-start gap-3 rounded-xl border border-emerald-800/60 bg-emerald-950/40 p-4">
              <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0 text-emerald-400" />
              <div>
                <h1 className="text-lg font-semibold text-white">Onboarding Form Received!</h1>
                <p className="mt-1 text-sm text-slate-300">
                  We immediately sent the app download link (APK) to{" "}
                  <strong>{data.parent_name}</strong>
                  {studentPhone ? ` and ${data.student_name} (${studentPhone})` : ""}.
                </p>
              </div>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
              <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-wider text-slate-400">
                <Smartphone className="h-4 w-4 text-indigo-400" />
                Stage 4 — App Download (Mocked APK)
              </div>
              <p className="mt-2 break-all rounded bg-slate-900 px-3 py-2 font-mono text-xs text-indigo-300">
                {apkUrl}
              </p>
              {appToken && (
                <Link
                  href={`/student-app/${appToken}`}
                  className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-indigo-500"
                >
                  Open Simulated Student App (First Login)
                  <ArrowRight className="h-4 w-4" />
                </Link>
              )}
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            <div>
              <h1 className="text-2xl font-bold text-white">
                Welcome, {data.parent_name}
              </h1>
              <p className="mt-1 text-sm text-slate-400">
                Complete {data.student_name}&apos;s onboarding to unlock app access. Assigned CRO:{" "}
                <span className="text-slate-200">{data.cro_name}</span>.
              </p>
              <p className="mt-1 text-xs text-slate-500">Expires: {data.expires_ist}</p>
            </div>

            {error && (
              <div className="rounded-lg border border-red-800 bg-red-950/50 p-3 text-sm text-red-300">
                {error}
              </div>
            )}

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">
                Student&apos;s Mobile Number (optional — receives APK link too)
              </label>
              <input
                type="text"
                value={studentPhone}
                onChange={(e) => setStudentPhone(e.target.value)}
                placeholder="+919876500001"
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white outline-none focus:border-indigo-500"
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-300">School Name</label>
                <input
                  type="text"
                  required
                  value={schoolName}
                  onChange={(e) => setSchoolName(e.target.value)}
                  placeholder="Delhi Public School"
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white outline-none focus:border-indigo-500"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-300">City</label>
                <input
                  type="text"
                  required
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  placeholder="Gurugram"
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white outline-none focus:border-indigo-500"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">
                Primary Focus for 1:1 Mentorship
              </label>
              <select
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white outline-none focus:border-indigo-500"
              >
                <option>Academic Consistency & Study Habits</option>
                <option>Launching a Real Business / Project</option>
                <option>Career Exploration & Communication</option>
                <option>Health, Focus & Deep Work</option>
              </select>
            </div>

            <label className="flex items-start gap-2.5 pt-1 text-xs text-slate-300">
              <input
                type="checkbox"
                checked={consent}
                onChange={(e) => setConsent(e.target.checked)}
                required
                className="mt-0.5 h-4 w-4 rounded border-slate-600 bg-slate-950 accent-indigo-600"
              />
              <span>
                I give consent for {data.student_name} to join the program and receive onboarding updates via
                WhatsApp, SMS, or Email (IST 8 AM–8 PM only).
              </span>
            </label>

            <button
              type="submit"
              disabled={submitting}
              className="mt-2 w-full rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-500 disabled:opacity-50"
            >
              {submitting ? "Submitting…" : "Submit Form & Send App Download Link"}
            </button>
          </form>
        )}
      </div>
    </main>
  );
}
