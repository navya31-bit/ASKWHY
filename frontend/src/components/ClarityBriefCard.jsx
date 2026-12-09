import { useState } from 'react';
import { Check, Copy, Target, Scale, ListChecks, Sparkles } from 'lucide-react';

export default function ClarityBriefCard({ brief, track }) {
  const [copied, setCopied] = useState(false);

  if (!brief) return null;

  const nextSteps = Array.isArray(brief.nextSteps) ? brief.nextSteps : [];

  const handleCopy = async () => {
    const lines = [
      `ASKWHY CLARITY BRIEF${track ? ` — ${track}` : ''}`,
      '',
      `GOAL`,
      brief.goal || '',
      '',
      `CORE TENSION`,
      brief.tension || '',
      '',
      `NEXT STEPS`,
      ...nextSteps.map((step, i) => `${i + 1}. ${step}`),
    ];

    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback for restricted clipboard contexts
      const textarea = document.createElement('textarea');
      textarea.value = lines.join('\n');
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  return (
    <section
      aria-label="Clarity Brief"
      className="mt-4 overflow-hidden rounded-2xl border border-emerald-200 bg-white shadow-sm"
    >
      {/* Card Header */}
      <div className="flex items-center justify-between gap-3 border-b border-emerald-100 bg-emerald-50/70 px-5 py-3.5">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-600 text-white">
            <Sparkles className="h-4 w-4" />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-emerald-950">Clarity Brief</h3>
            {track && <p className="text-xs text-emerald-700">{track}</p>}
          </div>
        </div>

        <button
          type="button"
          onClick={handleCopy}
          className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-all cursor-pointer ${
            copied
              ? 'border-emerald-300 bg-emerald-600 text-white'
              : 'border-emerald-200 bg-white text-emerald-800 hover:bg-emerald-100/70'
          }`}
        >
          {copied ? (
            <>
              <Check className="h-3.5 w-3.5" />
              <span>Copied!</span>
            </>
          ) : (
            <>
              <Copy className="h-3.5 w-3.5" />
              <span>Copy Brief</span>
            </>
          )}
        </button>
      </div>

      {/* Card Body */}
      <div className="space-y-5 p-5">
        {/* Goal */}
        <div>
          <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-stone-400">
            <Target className="h-3.5 w-3.5 text-indigo-500" />
            <span>Goal</span>
          </div>
          <p className="mt-1.5 text-sm leading-relaxed text-stone-800 font-medium">
            {brief.goal}
          </p>
        </div>

        {/* Tension */}
        <div className="rounded-xl border border-stone-200/80 bg-stone-50/80 p-3.5">
          <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-stone-400">
            <Scale className="h-3.5 w-3.5 text-amber-600" />
            <span>Core Tension</span>
          </div>
          <p className="mt-1.5 text-sm leading-relaxed text-stone-700">
            {brief.tension}
          </p>
        </div>

        {/* 3 Next Steps */}
        <div>
          <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-stone-400">
            <ListChecks className="h-3.5 w-3.5 text-emerald-600" />
            <span>Next Steps</span>
          </div>
          <ol className="mt-2.5 space-y-2.5">
            {nextSteps.map((stepText, idx) => (
              <li key={idx} className="flex items-start gap-3">
                <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-indigo-50 text-xs font-semibold text-indigo-700 border border-indigo-200/80">
                  {idx + 1}
                </span>
                <span className="text-sm leading-relaxed text-stone-700">{stepText}</span>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}
