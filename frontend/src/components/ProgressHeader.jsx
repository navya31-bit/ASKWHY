import { Compass, RotateCcw, PanelLeftOpen } from 'lucide-react';

export default function ProgressHeader({
  track,
  step,
  maxSteps,
  dimension,
  isComplete,
  hasStarted,
  onNewSession,
  isLoading,
  isSidebarOpen,
  onOpenSidebar,
}) {
  const safeMax = maxSteps || 4;
  const clampedStep = Math.max(0, Math.min(step, safeMax));
  const showProgress = hasStarted && clampedStep > 0;
  const displayStep = isComplete ? safeMax : clampedStep;
  const displayDimension = isComplete ? dimension || 'Clarity Brief' : dimension || 'Reflecting';

  return (
    <header className="sticky top-0 z-20 shrink-0 border-b border-stone-200/80 bg-white/90 backdrop-blur-md">
      <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
        {/* Left: Sidebar Toggle + Brand Logo */}
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={onOpenSidebar}
            aria-label="Open sidebar"
            title="Open sidebar"
            className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border border-stone-200 bg-white text-stone-600 transition-colors hover:bg-stone-100 hover:text-stone-900 cursor-pointer ${
              isSidebarOpen ? 'lg:hidden' : ''
            }`}
          >
            <PanelLeftOpen className="h-4 w-4" />
          </button>

          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 text-white shadow-xs">
            <Compass className="h-4 w-4" />
          </div>
          <span className="text-sm font-semibold tracking-tight text-stone-900 sm:text-base">
            AskWhy
          </span>
        </div>

        {/* Center: Inline Progress Indicator (only visible once a chat starts) */}
        {showProgress ? (
          <div
            className="flex min-w-0 items-center gap-2.5 rounded-full border border-stone-200/80 bg-stone-50/90 px-3 py-1"
            title={track ? `${track} — Step ${displayStep} of ${safeMax}: ${displayDimension}` : undefined}
          >
            {/* 4-dot progress bar */}
            <div
              className="flex shrink-0 items-center gap-1"
              aria-label={`Step ${displayStep} of ${safeMax}`}
            >
              {Array.from({ length: safeMax }, (_, index) => {
                const dotStep = index + 1;
                const isFilled = isComplete || dotStep <= clampedStep;
                const isCurrent = !isComplete && dotStep === clampedStep;

                return (
                  <span
                    key={dotStep}
                    className={`h-2 w-2 rounded-full transition-all duration-300 ${
                      isComplete
                        ? 'bg-emerald-500'
                        : isCurrent
                          ? 'bg-indigo-600 ring-2 ring-indigo-200'
                          : isFilled
                            ? 'bg-indigo-500'
                            : 'bg-stone-300'
                    }`}
                  />
                );
              })}
            </div>

            <span className="truncate text-xs font-medium text-stone-700">
              <span className="tabular-nums">
                Step {displayStep} of {safeMax}
              </span>
              <span className="mx-1.5 text-stone-300">·</span>
              <span className={isComplete ? 'font-semibold text-emerald-700' : 'text-indigo-700'}>
                {displayDimension}
              </span>
            </span>

            {track && (
              <span className="hidden rounded-full bg-white px-2 py-0.5 text-[11px] font-medium text-stone-500 border border-stone-200/70 md:inline-block shrink-0">
                {track}
              </span>
            )}
          </div>
        ) : (
          <div />
        )}

        {/* Right: New Session Button */}
        <button
          type="button"
          onClick={onNewSession}
          disabled={isLoading}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs font-medium text-stone-700 shadow-2xs transition-colors hover:bg-stone-100 hover:text-stone-900 cursor-pointer disabled:opacity-50"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          <span>New Session</span>
        </button>
      </div>
    </header>
  );
}
