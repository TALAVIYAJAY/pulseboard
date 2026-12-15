"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  AlertTriangle,
  Bell,
  Clock,
  Database,
  FlaskConical,
  LayoutDashboard,
  Play,
  Radio,
  RefreshCw,
  RotateCcw,
  Settings,
  Sparkles,
} from "lucide-react";
import type { Overview } from "@/types";

interface AppShellProps {
  overview: Overview | null;
  onRefresh: () => void;
  onRunScheduler?: () => void;
  onResetClock?: () => void;
  busy?: boolean;
  title: string;
  subtitle: string;
  children: React.ReactNode;
}

export function AppShell({
  overview,
  onRefresh,
  onRunScheduler,
  onResetClock,
  busy = false,
  title,
  subtitle,
  children,
}: AppShellProps) {
  const pathname = usePathname();

  const navItems = [
    { href: "/", label: "Live Pipeline", icon: LayoutDashboard },
    { href: "/simulator", label: "Demo Simulator", icon: FlaskConical },
    {
      href: "/outbox",
      label: "Outbox & Alerts",
      icon: Bell,
      badge: overview?.open_attention_count || 0,
    },
    { href: "/settings", label: "Rules & Questions", icon: Settings },
  ];

  return (
    <div className="flex min-h-screen flex-col bg-slate-950 text-slate-100 lg:flex-row">
      {/* Left Sidebar */}
      <aside className="w-full shrink-0 border-b border-slate-800/80 bg-slate-900/50 lg:w-64 lg:border-r lg:border-b-0">
        <div className="flex items-center gap-3 border-b border-slate-800/80 px-5 py-4">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-600 font-bold text-white shadow-lg shadow-indigo-600/20">
            P
          </div>
          <div>
            <div className="text-sm font-bold tracking-tight text-white">Pulseboard</div>
            <div className="text-[11px] text-slate-400">Onboarding Engine</div>
          </div>
        </div>

        <nav className="flex flex-row gap-1 overflow-x-auto p-3 lg:flex-col">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex shrink-0 items-center justify-between gap-2 rounded-xl px-3.5 py-2.5 text-xs font-medium transition ${
                  active
                    ? "bg-indigo-600 text-white shadow-sm"
                    : "text-slate-300 hover:bg-slate-800/70 hover:text-white"
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="h-4 w-4" />
                  {item.label}
                </span>
                {item.badge !== undefined && item.badge > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold text-amber-300">
                    <AlertTriangle className="h-2.5 w-2.5" />
                    {item.badge}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>

        {/* System Health Card in Sidebar */}
        {overview?.runtime && (
          <div className="hidden space-y-2.5 border-t border-slate-800/80 p-4 text-[11px] text-slate-400 lg:block">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
              System Status
            </div>
            <div className="flex items-center gap-2 text-slate-300">
              <Radio className="h-3.5 w-3.5 text-emerald-400" />
              <span>
                {overview.runtime.mode === "vercel_serverless"
                  ? "Always-On (Vercel + Cron)"
                  : `Local Auto-Loop (${overview.runtime.poll_interval_seconds}s)`}
              </span>
            </div>
            <div className="flex items-center gap-2 text-slate-300">
              <Database className="h-3.5 w-3.5 text-sky-400" />
              <span>
                {overview.runtime.database === "postgresql" ? "Neon PostgreSQL" : "Local SQLite"}
              </span>
            </div>
            <div className="flex items-center gap-2 text-slate-300">
              <Sparkles
                className={`h-3.5 w-3.5 ${overview.gemini_enabled ? "text-indigo-400" : "text-slate-500"}`}
              />
              <span>{overview.gemini_enabled ? "Gemini AI Active" : "Deterministic Fallback"}</span>
            </div>
            <div className="pt-1 text-[10px] text-slate-500">
              <div>
                Last check:{" "}
                <span className="text-slate-300">{overview.runtime.last_tick_ist || "Not run yet"}</span>
              </div>
              <div className="mt-0.5 font-mono">Build: {overview.runtime.commit_sha || "local"}</div>
            </div>
          </div>
        )}
      </aside>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 border-b border-slate-800/80 bg-slate-950/95 px-6 py-4 backdrop-blur">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4">
            <div>
              <h1 className="text-lg font-bold text-white">{title}</h1>
              <p className="text-xs text-slate-400">{subtitle}</p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {overview && (
                <div className="flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-900 px-3 py-1.5 text-xs">
                  <Clock className="h-3.5 w-3.5 text-slate-400" />
                  <span className={overview.is_clock_simulated ? "font-semibold text-amber-300" : "text-slate-200"}>
                    {overview.simulated_now_ist}
                  </span>
                  {overview.is_clock_simulated && (
                    <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
                      DEMO TIME
                    </span>
                  )}
                  <span
                    className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                      overview.in_quiet_hours
                        ? "bg-amber-500/20 text-amber-300"
                        : "bg-emerald-500/15 text-emerald-300"
                    }`}
                  >
                    {overview.in_quiet_hours ? "Quiet Hours (Hold)" : "Sending ON"}
                  </span>
                </div>
              )}

              {overview?.is_clock_simulated && onResetClock && (
                <button
                  disabled={busy}
                  onClick={onResetClock}
                  className="inline-flex items-center gap-1 rounded-lg border border-amber-600/60 bg-amber-950/40 px-2.5 py-1.5 text-xs font-medium text-amber-200 hover:bg-amber-900/40"
                >
                  <RotateCcw className="h-3.5 w-3.5" /> Real Time
                </button>
              )}

              {onRunScheduler && (
                <button
                  disabled={busy}
                  onClick={onRunScheduler}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-600/50 bg-indigo-950/50 px-3 py-1.5 text-xs font-medium text-indigo-200 hover:bg-indigo-900/50 disabled:opacity-50"
                >
                  <Play className="h-3 w-3" /> Check Due Reminders
                </button>
              )}

              <button
                onClick={onRefresh}
                title="Refresh"
                className="rounded-lg border border-slate-800 bg-slate-900 p-2 text-slate-300 hover:bg-slate-800"
              >
                <RefreshCw className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 p-6">{children}</main>
      </div>
    </div>
  );
}
