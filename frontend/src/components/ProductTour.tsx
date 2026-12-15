"use client";

import { useEffect, useState } from "react";
import { ArrowLeft, ArrowRight, X } from "lucide-react";

export interface TourStep {
  target: string;
  title: string;
  description: string;
  tab?: "students" | "outbox" | "settings";
}

interface ProductTourProps {
  open: boolean;
  steps: TourStep[];
  onStepChange?: (step: TourStep) => void;
  onClose: () => void;
}

export function ProductTour({ open, steps, onStepChange, onClose }: ProductTourProps) {
  const [index, setIndex] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);

  useEffect(() => {
    if (open) setIndex(0);
  }, [open]);

  const step = steps[index];

  useEffect(() => {
    if (!open || !step) return;
    onStepChange?.(step);

    const measure = () => {
      const el = document.querySelector(`[data-tour="${step.target}"]`);
      if (el) {
        setRect(el.getBoundingClientRect());
      } else {
        setRect(null);
      }
    };

    const topTargets = new Set(["new-student", "time-controls", "tab-outbox", "tab-settings"]);
    if (topTargets.has(step.target)) {
      window.scrollTo({ top: 0, behavior: "smooth" });
    } else {
      const el = document.querySelector(`[data-tour="${step.target}"]`);
      el?.scrollIntoView({ behavior: "smooth", block: "center" });
    }

    const t1 = setTimeout(measure, 120);
    const t2 = setTimeout(measure, 320);
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
    };
  }, [open, index, step, onStepChange]);

  if (!open || !step) return null;

  const pad = 6;
  const vw = typeof window !== "undefined" ? window.innerWidth : 1200;
  const vh = typeof window !== "undefined" ? window.innerHeight : 800;

  const cardWidth = 330;
  let cardTop = rect ? rect.bottom + 14 : vh / 2 - 90;
  if (rect && cardTop + 190 > vh) {
    cardTop = Math.max(16, rect.top - 195);
  }
  const rawLeft = rect ? rect.left : vw / 2 - cardWidth / 2;
  const cardLeft = Math.min(Math.max(16, rawLeft), vw - cardWidth - 16);

  return (
    <div className="fixed inset-0 z-50">
      {/* Click outside to close */}
      <div className="fixed inset-0" onClick={onClose} />

      {/* Spotlight cutout */}
      {rect ? (
        <div
          className="pointer-events-none fixed rounded-xl border-2 border-indigo-400 transition-all duration-200"
          style={{
            top: rect.top - pad,
            left: rect.left - pad,
            width: rect.width + pad * 2,
            height: rect.height + pad * 2,
            boxShadow: "0 0 0 9999px rgba(2, 6, 23, 0.75), 0 0 24px rgba(99, 102, 241, 0.45)",
          }}
        />
      ) : (
        <div className="pointer-events-none fixed inset-0 bg-slate-950/75" />
      )}

      {/* Floating Tour Card */}
      <div
        className="fixed z-50 rounded-2xl border border-indigo-500/50 bg-slate-900 p-4 shadow-2xl"
        style={{ top: cardTop, left: cardLeft, width: cardWidth }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between text-[11px]">
          <span className="font-semibold text-indigo-300">
            Step {index + 1} of {steps.length}
          </span>
          <button onClick={onClose} className="text-slate-400 hover:text-white" title="Close tour">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        <h3 className="mt-1.5 text-sm font-bold text-white">{step.title}</h3>
        <p className="mt-1 text-xs leading-relaxed text-slate-300">{step.description}</p>

        <div className="mt-4 flex items-center justify-between gap-2">
          <button
            onClick={onClose}
            className="text-[11px] text-slate-400 hover:text-slate-200"
          >
            Skip
          </button>
          <div className="flex items-center gap-1.5">
            {index > 0 && (
              <button
                onClick={() => setIndex((i) => i - 1)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-2.5 py-1 text-xs text-slate-200 hover:bg-slate-800"
              >
                <ArrowLeft className="h-3 w-3" /> Back
              </button>
            )}
            {index < steps.length - 1 ? (
              <button
                onClick={() => setIndex((i) => i + 1)}
                className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1 text-xs font-semibold text-white hover:bg-indigo-500"
              >
                Next <ArrowRight className="h-3 w-3" />
              </button>
            ) : (
              <button
                onClick={onClose}
                className="rounded-lg bg-emerald-600 px-3 py-1 text-xs font-semibold text-white hover:bg-emerald-500"
              >
                Finish
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
