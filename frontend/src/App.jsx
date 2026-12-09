import { useState } from 'react';
import { AlertCircle, X, SlidersHorizontal } from 'lucide-react';
import { sendChatTurn, clearSessionState } from './api/chatApi';
import ProgressHeader from './components/ProgressHeader';
import EmptyState from './components/EmptyState';
import ChatFeed from './components/ChatFeed';
import ChatInput from './components/ChatInput';

const COACHING_STYLES = [
  { id: 'warm_friend', label: 'Warm Friend' },
  { id: 'direct_crisp', label: 'Direct & Crisp' },
  { id: 'deep_reflector', label: 'Deep Reflector' },
];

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
  const [coachingStyle, setCoachingStyle] = useState('warm_friend');

  const [track, setTrack] = useState('');
  const [step, setStep] = useState(0);
  const [maxSteps, setMaxSteps] = useState(6);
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
        style: coachingStyle,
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

  const handleEditTurn = async (turnIndex, editedText) => {
    if (isLoading) return;
    const trimmed = (editedText || '').trim();
    if (!trimmed) return;

    let seenUserTurns = 0;
    const targetIdx = messages.findIndex((msg) => {
      if (msg.role !== 'user') return false;
      if (seenUserTurns === turnIndex) return true;
      seenUserTurns += 1;
      return false;
    });
    if (targetIdx === -1) return;

    const prevSnapshot = {
      messages,
      track,
      step,
      maxSteps,
      dimension,
      isComplete,
      clarityBrief,
    };

    const truncated = messages.slice(0, targetIdx);
    setError(null);
    setIsComplete(false);
    setClarityBrief(null);
    setMessages([
      ...truncated,
      { id: `${Date.now()}-user`, role: 'user', content: trimmed },
    ]);

    setIsLoading(true);
    try {
      const res = await sendChatTurn({
        sessionId,
        userMessage: trimmed,
        forceSummary: false,
        style: coachingStyle,
        rewindToTurn: turnIndex,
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
      setMessages(prevSnapshot.messages);
      setTrack(prevSnapshot.track);
      setStep(prevSnapshot.step);
      setMaxSteps(prevSnapshot.maxSteps);
      setDimension(prevSnapshot.dimension);
      setIsComplete(prevSnapshot.isComplete);
      setClarityBrief(prevSnapshot.clarityBrief);
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to rewind and update your answer. Please try again.'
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
    setMaxSteps(6);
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

      {/* Compact Coaching Style Selector */}
      <div className="border-b border-stone-200/70 bg-stone-50/90 px-4 py-2">
        <div className="mx-auto flex w-full max-w-2xl flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-medium text-stone-500">
            <SlidersHorizontal className="h-3.5 w-3.5 text-indigo-500" />
            <span>Coaching Style</span>
          </div>
          <div
            role="group"
            aria-label="Coaching Style"
            className="inline-flex items-center rounded-xl border border-stone-200 bg-white p-0.5 shadow-2xs"
          >
            {COACHING_STYLES.map((option) => {
              const active = coachingStyle === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  disabled={isLoading}
                  aria-pressed={active}
                  onClick={() => setCoachingStyle(option.id)}
                  className={`rounded-lg px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer disabled:opacity-50 ${
                    active
                      ? 'bg-indigo-600 text-white shadow-2xs'
                      : 'text-stone-600 hover:bg-stone-100 hover:text-stone-900'
                  }`}
                >
                  {option.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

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
            onEditTurn={handleEditTurn}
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
