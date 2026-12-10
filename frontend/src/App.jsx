import { useCallback, useEffect, useState } from 'react';
import { AlertCircle, X, SlidersHorizontal, Loader2, RefreshCw } from 'lucide-react';
import {
  sendChatTurn,
  clearSessionState,
  fetchProjects,
  createProjectApi,
  updateProjectApi,
  deleteProjectApi,
  fetchSessions,
  fetchSessionDetail,
  updateSessionApi,
  deleteSessionApi,
} from './api/chatApi';
import Sidebar from './components/Sidebar';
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
  const [isLoadingSession, setIsLoadingSession] = useState(false);
  const [error, setError] = useState(null);
  const [lastFailedAction, setLastFailedAction] = useState(null);
  const [coachingStyle, setCoachingStyle] = useState('warm_friend');

  const [track, setTrack] = useState('');
  const [step, setStep] = useState(0);
  const [maxSteps, setMaxSteps] = useState(6);
  const [dimension, setDimension] = useState('');
  const [isComplete, setIsComplete] = useState(false);
  const [clarityBrief, setClarityBrief] = useState(null);

  // Sidebar & Projects state
  const [isSidebarOpen, setIsSidebarOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true
  );
  const [projects, setProjects] = useState([]);
  const [sessions, setSessions] = useState([]);
  const [selectedProjectId, setSelectedProjectId] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [isLoadingList, setIsLoadingList] = useState(false);
  const [sidebarError, setSidebarError] = useState(null);

  const hasStarted = messages.length > 0;
  const activeProjectForNewChat =
    selectedProjectId && selectedProjectId !== '__unassigned__'
      ? selectedProjectId
      : null;

  const refreshSidebar = useCallback(
    async ({ silent = false } = {}) => {
      if (!silent) setIsLoadingList(true);
      setSidebarError(null);
      try {
        const [projList, sessList] = await Promise.all([
          fetchProjects(),
          fetchSessions({ projectId: selectedProjectId, search: searchQuery }),
        ]);
        setProjects(projList);
        setSessions(sessList);
      } catch (err) {
        setSidebarError(
          err instanceof Error
            ? err.message
            : 'Could not load projects and chat history.'
        );
      } finally {
        if (!silent) setIsLoadingList(false);
      }
    },
    [selectedProjectId, searchQuery]
  );

  useEffect(() => {
    refreshSidebar();
  }, [refreshSidebar]);

  const resetCurrentConversation = () => {
    clearSessionState(sessionId);
    setSessionId(createSessionId());
    setMessages([]);
    setInput('');
    setError(null);
    setLastFailedAction(null);
    setTrack('');
    setStep(0);
    setMaxSteps(6);
    setDimension('');
    setIsComplete(false);
    setClarityBrief(null);
  };

  const submitTurn = async (rawText, { forceSummary = false } = {}) => {
    if (isLoading || isLoadingSession || isComplete) return;

    const trimmed = (rawText || '').trim();
    if (!forceSummary && !trimmed) return;

    const snapshot = { messages, input };
    setError(null);
    setLastFailedAction(null);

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
        projectId: activeProjectForNewChat,
      });

      if (res.sessionId && res.sessionId !== sessionId) {
        setSessionId(res.sessionId);
      }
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

      refreshSidebar({ silent: true });
    } catch (err) {
      setMessages(snapshot.messages);
      setInput(snapshot.input);
      setLastFailedAction(() => () => submitTurn(rawText, { forceSummary }));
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
    if (isLoading || isLoadingSession) return;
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
    setLastFailedAction(null);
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
        projectId: activeProjectForNewChat,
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

      refreshSidebar({ silent: true });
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

  const handleSelectSession = async (targetSessionId) => {
    if (isLoading || isLoadingSession || targetSessionId === sessionId) return;
    setError(null);
    setLastFailedAction(null);
    setIsLoadingSession(true);
    try {
      const detail = await fetchSessionDetail(targetSessionId);
      if (!detail) {
        throw new Error('This conversation could not be found.');
      }
      setSessionId(detail.id);
      setMessages(Array.isArray(detail.messages) ? detail.messages : []);
      setTrack(detail.track || '');
      setStep(detail.step || 0);
      setMaxSteps(detail.maxSteps || 6);
      setDimension(detail.dimension || '');
      setCoachingStyle(detail.style || 'warm_friend');
      setIsComplete(Boolean(detail.isComplete));
      setClarityBrief(detail.clarityBrief || null);
      setInput('');
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to load conversation.'
      );
    } finally {
      setIsLoadingSession(false);
    }
  };

  const handleNewSession = () => {
    if (isLoading || isLoadingSession) return;
    resetCurrentConversation();
  };

  // --- Sidebar CRUD handlers ---

  const handleCreateProject = async (name) => {
    setSidebarError(null);
    try {
      const created = await createProjectApi(name);
      if (created?.id) {
        setSelectedProjectId(created.id);
      }
      await refreshSidebar({ silent: true });
    } catch (err) {
      setSidebarError(
        err instanceof Error ? err.message : 'Failed to create project.'
      );
    }
  };

  const handleRenameProject = async (projectId, name) => {
    setSidebarError(null);
    try {
      await updateProjectApi(projectId, { name });
      await refreshSidebar({ silent: true });
    } catch (err) {
      setSidebarError(
        err instanceof Error ? err.message : 'Failed to rename project.'
      );
    }
  };

  const handleDeleteProject = async (projectId) => {
    setSidebarError(null);
    try {
      await deleteProjectApi(projectId);
      if (selectedProjectId === projectId) {
        setSelectedProjectId(null);
      }
      await refreshSidebar({ silent: true });
    } catch (err) {
      setSidebarError(
        err instanceof Error ? err.message : 'Failed to delete project.'
      );
    }
  };

  const handleRenameSession = async (targetId, title) => {
    setSidebarError(null);
    try {
      await updateSessionApi(targetId, { title });
      await refreshSidebar({ silent: true });
    } catch (err) {
      setSidebarError(
        err instanceof Error ? err.message : 'Failed to rename chat.'
      );
    }
  };

  const handleMoveSessionToProject = async (targetId, projectId) => {
    setSidebarError(null);
    try {
      await updateSessionApi(targetId, { projectId });
      await refreshSidebar({ silent: true });
    } catch (err) {
      setSidebarError(
        err instanceof Error ? err.message : 'Failed to move chat to project.'
      );
    }
  };

  const handleDeleteSession = async (targetId) => {
    setSidebarError(null);
    try {
      await deleteSessionApi(targetId);
      if (targetId === sessionId) {
        resetCurrentConversation();
      }
      await refreshSidebar({ silent: true });
    } catch (err) {
      setSidebarError(
        err instanceof Error ? err.message : 'Failed to delete chat.'
      );
    }
  };

  return (
    <div className="flex h-dvh overflow-hidden bg-stone-50 text-stone-900">
      <Sidebar
        isOpen={isSidebarOpen}
        onClose={() => setIsSidebarOpen(false)}
        projects={projects}
        sessions={sessions}
        selectedProjectId={selectedProjectId}
        onSelectProject={setSelectedProjectId}
        activeSessionId={sessionId}
        onSelectSession={handleSelectSession}
        onNewChat={handleNewSession}
        onCreateProject={handleCreateProject}
        onRenameProject={handleRenameProject}
        onDeleteProject={handleDeleteProject}
        onRenameSession={handleRenameSession}
        onMoveSessionToProject={handleMoveSessionToProject}
        onDeleteSession={handleDeleteSession}
        isLoadingList={isLoadingList}
        sidebarError={sidebarError}
        onRetryLoad={() => refreshSidebar()}
        onDismissError={() => setSidebarError(null)}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <ProgressHeader
          track={track}
          step={step}
          maxSteps={maxSteps}
          dimension={dimension}
          isComplete={isComplete}
          hasStarted={hasStarted}
          onNewSession={handleNewSession}
          isLoading={isLoading || isLoadingSession}
          isSidebarOpen={isSidebarOpen}
          onOpenSidebar={() => setIsSidebarOpen(true)}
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
                    disabled={isLoading || isLoadingSession}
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
                <div>
                  <p className="font-medium">{error}</p>
                  {lastFailedAction && (
                    <button
                      type="button"
                      onClick={() => lastFailedAction()}
                      className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-rose-900 underline underline-offset-2 hover:text-rose-700 cursor-pointer"
                    >
                      <RefreshCw className="h-3 w-3" />
                      <span>Retry</span>
                    </button>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setLastFailedAction(null);
                }}
                aria-label="Dismiss error"
                className="rounded-md p-1 text-rose-500 hover:bg-rose-100 hover:text-rose-700 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}

        <main className="flex flex-1 flex-col overflow-hidden">
          {isLoadingSession ? (
            <div
              className="flex flex-1 flex-col items-center justify-center gap-2.5 px-4 text-stone-500"
              role="status"
              aria-label="Loading conversation"
            >
              <Loader2 className="h-6 w-6 animate-spin text-indigo-600" />
              <p className="text-sm font-medium">Loading conversation…</p>
            </div>
          ) : !hasStarted ? (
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
          isLoading={isLoading || isLoadingSession}
          hasStarted={hasStarted}
          step={step}
          isComplete={isComplete}
        />
      </div>
    </div>
  );
}
