import { useState } from 'react';
import { AlertCircle, X } from 'lucide-react';
import { sendChatTurn, clearSessionState } from './api/chatApi';
import ProgressHeader from './components/ProgressHeader';
import EmptyState from './components/EmptyState';
import ChatFeed from './components/ChatFeed';
import ChatInput from './components/ChatInput';

function createSessionId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `session-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export default function App() {
  const [sessionId, setSessionId] = useState(() => createSessionId());
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);

  const [track, setTrack] = useState('');
  const [step, setStep] = useState(0);
  const [maxSteps, setMaxSteps] = useState(4);
  const [dimension, setDimension] = useState('');
  const [isComplete, setIsComplete] = useState(false);
  const [clarityBrief, setClarityBrief] = useState(null);

  const hasStarted = messages.length > 0;

  const submitTurn = async (rawText, { forceSummary = false } = {}) => {
    if (isLoading || isComplete) return;

    const trimmed = (rawText || '').trim();
    if (!forceSummary && !trimmed) return;

    setError(null);

    if (forceSummary) {
      if (trimmed) {
        setInput('');
        setMessages((prev) => [
          ...prev,
          { id: `${Date.now()}-user`, role: 'user', content: trimmed },
          { id: `${Date.now()}-notice`, role: 'notice', content: 'Requested Clarity Brief' },
        ]);
      } else {
        setMessages((prev) => [
          ...prev,
          { id: `${Date.now()}-notice`, role: 'notice', content: 'Requested Clarity Brief' },
        ]);
      }
    } else {
      setInput('');
      setMessages((prev) => [
        ...prev,
        { id: `${Date.now()}-user`, role: 'user', content: trimmed },
      ]);
    }

    setIsLoading(true);
    try {
      const payloadText =
        trimmed || 'Please summarize our conversation into a Clarity Brief.';
      const res = await sendChatTurn({
        sessionId,
        userMessage: payloadText,
        forceSummary,
      });

      setTrack(res.track);
      setStep(res.step);
      setMaxSteps(res.maxSteps);
      setDimension(res.dimension);
      setIsComplete(res.isComplete);
      setClarityBrief(res.clarityBrief);

      if (res.botMessage) {
        setMessages((prev) => [
          ...prev,
          {
            id: `${Date.now()}-bot`,
            role: 'bot',
            content: res.botMessage,
            step: res.step,
            dimension: res.dimension,
            isComplete: res.isComplete,
          },
        ]);
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to complete your request. Please try again.'
      );
    } finally {
      setIsLoading(false);
    }
  };

  const handleNewSession = () => {
    if (isLoading) return;
    clearSessionState(sessionId);
    setSessionId(createSessionId());
    setMessages([]);
    setInput('');
    setError(null);
    setTrack('');
    setStep(0);
    setMaxSteps(4);
    setDimension('');
    setIsComplete(false);
    setClarityBrief(null);
  };

  return (
    <div className="flex h-dvh flex-col bg-stone-50 text-stone-900">
      <ProgressHeader
        track={track}
        step={step}
        maxSteps={maxSteps}
        dimension={dimension}
        isComplete={isComplete}
        hasStarted={hasStarted}
        onNewSession={handleNewSession}
        isLoading={isLoading}
      />

      {error && (
        <div className="mx-auto mt-3 w-full max-w-2xl px-4">
          <div
            role="alert"
            className="flex items-start justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-800 sm:text-sm"
          >
            <div className="flex items-start gap-2.5">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
              <p className="font-medium">{error}</p>
            </div>
            <button
              type="button"
              onClick={() => setError(null)}
              aria-label="Dismiss error"
              className="rounded-md p-1 text-rose-500 hover:bg-rose-100 hover:text-rose-700 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      <main className="flex flex-1 flex-col overflow-hidden">
        {!hasStarted ? (
          <EmptyState
            onSelectDilemma={(dilemma) => submitTurn(dilemma)}
            disabled={isLoading}
          />
        ) : (
          <ChatFeed
            messages={messages}
            isLoading={isLoading}
            isComplete={isComplete}
            clarityBrief={clarityBrief}
            track={track}
          />
        )}
      </main>

      <ChatInput
        value={input}
        onChange={setInput}
        onSend={() => submitTurn(input)}
        onSummarizeNow={() => submitTurn(input, { forceSummary: true })}
        onNewSession={handleNewSession}
        isLoading={isLoading}
        hasStarted={hasStarted}
        step={step}
        isComplete={isComplete}
      />
    </div>
  );
}
