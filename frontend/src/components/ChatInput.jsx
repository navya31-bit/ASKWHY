import { Send, FileText, RotateCcw } from 'lucide-react';

export default function ChatInput({
  value,
  onChange,
  onSend,
  onSummarizeNow,
  onNewSession,
  isLoading,
  hasStarted,
  step,
  isComplete,
}) {
  const showSummarize = hasStarted && step >= 1 && !isComplete;

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (!isLoading && value.trim() && !isComplete) {
        onSend();
      }
    }
  };

  return (
    <footer className="shrink-0 border-t border-stone-200/80 bg-white/95 backdrop-blur-md">
      <div className="mx-auto w-full max-w-2xl px-4 py-3">
        {isComplete ? (
          <div className="flex flex-col items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/60 px-4 py-2.5 sm:flex-row">
            <p className="text-xs font-medium text-emerald-900 sm:text-sm">
              Your Clarity Brief is ready. Want to untangle another dilemma?
            </p>
            <button
              type="button"
              onClick={onNewSession}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-indigo-700 cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Start New Session</span>
            </button>
          </div>
        ) : (
          <div>
            <div className="flex items-end gap-2 rounded-2xl border border-stone-200 bg-stone-50/70 p-2 focus-within:border-indigo-400 focus-within:bg-white focus-within:ring-2 focus-within:ring-indigo-100 transition-all">
              <textarea
                rows={1}
                value={value}
                onChange={(e) => onChange(e.target.value)}
                onKeyDown={handleKeyDown}
                disabled={isLoading}
                placeholder={
                  hasStarted
                    ? 'Share your honest answer…'
                    : 'Describe a decision or dilemma on your mind…'
                }
                className="max-h-32 min-h-[38px] flex-1 resize-none bg-transparent px-2.5 py-2 text-sm text-stone-900 placeholder:text-stone-400 focus:outline-none disabled:opacity-60"
              />

              <div className="flex shrink-0 items-center gap-1.5">
                {showSummarize && (
                  <button
                    type="button"
                    onClick={onSummarizeNow}
                    disabled={isLoading}
                    title="Jump straight to your Clarity Brief"
                    className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-stone-200 bg-white px-2.5 text-xs font-medium text-stone-700 shadow-2xs transition-colors hover:border-indigo-300 hover:bg-indigo-50/70 hover:text-indigo-700 cursor-pointer disabled:opacity-50"
                  >
                    <FileText className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">Summarize Now</span>
                    <span className="sm:hidden">Summarize</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={onSend}
                  disabled={isLoading || !value.trim()}
                  aria-label="Send message"
                  className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-xs transition-colors hover:bg-indigo-700 disabled:bg-stone-300 disabled:text-stone-500 cursor-pointer disabled:cursor-not-allowed"
                >
                  <Send className="h-4 w-4" />
                </button>
              </div>
            </div>

            <p className="mt-1.5 px-1 text-[11px] text-stone-400">
              Press <kbd className="rounded bg-stone-100 px-1 py-0.5 font-sans text-stone-500">Enter</kbd> to send ·{' '}
              <kbd className="rounded bg-stone-100 px-1 py-0.5 font-sans text-stone-500">Shift+Enter</kbd> for new line
            </p>
          </div>
        )}
      </div>
    </footer>
  );
}
