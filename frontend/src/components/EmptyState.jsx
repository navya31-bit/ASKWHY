import { MessageSquarePlus, ArrowRight } from 'lucide-react';

export const STARTER_DILEMMAS = [
  "I don't know whether to take a job or do my master's",
  "I'm torn between two project ideas for my final semester",
  'I feel burned out balancing college and side projects',
];

export default function EmptyState({ onSelectDilemma, disabled }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center px-4 py-4 sm:py-6">
      <div className="mx-auto w-full max-w-2xl text-center">
        <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 border border-indigo-100">
          <MessageSquarePlus className="h-5 w-5" />
        </div>

        <h1 className="text-xl font-semibold tracking-tight text-stone-900 sm:text-2xl">
          Think through what matters most.
        </h1>
        <p className="mx-auto mt-1.5 max-w-lg text-sm leading-relaxed text-stone-600">
          Share a dilemma below or choose a starting point. AskWhy guides you through 4
          focused Socratic questions to produce a clear, actionable Clarity Brief.
        </p>

        <div className="mt-5 text-left">
          <p className="mb-2 text-center text-[11px] font-semibold uppercase tracking-wider text-stone-400">
            Starter Dilemmas
          </p>
          <div className="flex flex-col gap-2">
            {STARTER_DILEMMAS.map((dilemma) => (
              <button
                key={dilemma}
                type="button"
                disabled={disabled}
                onClick={() => onSelectDilemma(dilemma)}
                className="group flex w-full items-center justify-between gap-3 rounded-xl border border-stone-200 bg-white px-4 py-2.5 text-left text-sm font-medium text-stone-700 shadow-2xs transition-all hover:border-indigo-300 hover:bg-indigo-50/40 hover:text-stone-950 cursor-pointer disabled:opacity-50"
              >
                <span>“{dilemma}”</span>
                <ArrowRight className="h-4 w-4 shrink-0 text-stone-400 transition-transform group-hover:translate-x-0.5 group-hover:text-indigo-600" />
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
