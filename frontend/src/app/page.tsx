export default function HomePage() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center p-8 text-center">
      <div className="max-w-lg rounded-2xl border border-slate-800 bg-slate-900/70 p-8 shadow-xl">
        <span className="inline-flex items-center gap-2 rounded-full bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-400">
          <span className="h-2 w-2 rounded-full bg-emerald-400" />
          Pulseboard Online
        </span>
        <h1 className="mt-4 text-3xl font-bold tracking-tight text-white">
          Zero-Touch Onboarding Engine
        </h1>
        <p className="mt-3 text-sm text-slate-400">
          Next.js frontend and FastAPI backend are deployed on Vercel Services.
          Full pipeline console coming next.
        </p>
        <a
          href="/api/health"
          className="mt-6 inline-block rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-indigo-500"
        >
          Check /api/health
        </a>
      </div>
    </main>
  );
}
