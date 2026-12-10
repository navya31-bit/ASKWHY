import { useState } from 'react';
import {
  Folder,
  FolderPlus,
  MessageSquare,
  Plus,
  Pencil,
  Trash2,
  Check,
  X,
  PanelLeftClose,
  Search,
  Loader2,
  AlertCircle,
  FolderInput,
} from 'lucide-react';

export default function Sidebar({
  isOpen,
  onClose,
  projects,
  sessions,
  selectedProjectId,
  onSelectProject,
  activeSessionId,
  onSelectSession,
  onNewChat,
  onCreateProject,
  onRenameProject,
  onDeleteProject,
  onRenameSession,
  onMoveSessionToProject,
  onDeleteSession,
  isLoadingList,
  sidebarError,
  onRetryLoad,
  onDismissError,
  searchQuery,
  onSearchChange,
}) {
  const [creatingProject, setCreatingProject] = useState(false);
  const [newProjectName, setNewProjectName] = useState('');
  const [editingProjectId, setEditingProjectId] = useState(null);
  const [projectDraft, setProjectDraft] = useState('');

  const [editingSessionId, setEditingSessionId] = useState(null);
  const [sessionDraft, setSessionDraft] = useState('');
  const [movingSessionId, setMovingSessionId] = useState(null);

  const [busyActionId, setBusyActionId] = useState(null);

  const projectNameMap = Object.fromEntries(projects.map((p) => [p.id, p.name]));

  const handleCreateProjectSubmit = async (e) => {
    e?.preventDefault();
    const trimmed = newProjectName.trim();
    if (!trimmed || busyActionId) return;
    setBusyActionId('create-project');
    try {
      await onCreateProject(trimmed);
      setNewProjectName('');
      setCreatingProject(false);
    } finally {
      setBusyActionId(null);
    }
  };

  const handleRenameProjectSubmit = async (projectId) => {
    const trimmed = projectDraft.trim();
    if (!trimmed || busyActionId) return;
    setBusyActionId(projectId);
    try {
      await onRenameProject(projectId, trimmed);
      setEditingProjectId(null);
      setProjectDraft('');
    } finally {
      setBusyActionId(null);
    }
  };

  const handleRenameSessionSubmit = async (sessionId) => {
    const trimmed = sessionDraft.trim();
    if (!trimmed || busyActionId) return;
    setBusyActionId(sessionId);
    try {
      await onRenameSession(sessionId, trimmed);
      setEditingSessionId(null);
      setSessionDraft('');
    } finally {
      setBusyActionId(null);
    }
  };

  const handleMoveSession = async (sessionId, targetProjectId) => {
    setBusyActionId(sessionId);
    try {
      await onMoveSessionToProject(sessionId, targetProjectId || null);
      setMovingSessionId(null);
    } finally {
      setBusyActionId(null);
    }
  };

  const sidebarContent = (
    <aside
      aria-label="Workspace Sidebar"
      className="flex h-full w-72 flex-col border-r border-stone-200/90 bg-white text-stone-900"
    >
      {/* Top Bar */}
      <div className="flex items-center justify-between gap-2 border-b border-stone-200/80 px-3.5 py-2.5">
        <button
          type="button"
          onClick={() => {
            onNewChat();
            if (window.innerWidth < 1024) onClose();
          }}
          className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white shadow-2xs transition-colors hover:bg-indigo-700 cursor-pointer"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>New Chat</span>
        </button>

        <button
          type="button"
          onClick={onClose}
          aria-label="Collapse sidebar"
          title="Collapse sidebar"
          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-stone-200 bg-white text-stone-500 transition-colors hover:bg-stone-100 hover:text-stone-800 cursor-pointer"
        >
          <PanelLeftClose className="h-4 w-4" />
        </button>
      </div>

      {/* Sidebar Error Banner */}
      {sidebarError && (
        <div className="mx-3 mt-2.5 rounded-lg border border-rose-200 bg-rose-50 p-2.5 text-xs text-rose-800">
          <div className="flex items-start gap-2">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-600" />
            <div className="flex-1 min-w-0">
              <p className="font-medium leading-snug">{sidebarError}</p>
              <div className="mt-1.5 flex items-center gap-2">
                <button
                  type="button"
                  onClick={onRetryLoad}
                  className="font-semibold underline underline-offset-2 hover:text-rose-950 cursor-pointer"
                >
                  Retry
                </button>
                <button
                  type="button"
                  onClick={onDismissError}
                  className="text-rose-600 hover:text-rose-900 cursor-pointer"
                >
                  Dismiss
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <div className="flex-1 overflow-y-auto px-3 py-3 space-y-5">
        {/* Projects Section */}
        <section aria-label="Projects">
          <div className="mb-1.5 flex items-center justify-between px-1">
            <h2 className="text-[11px] font-semibold uppercase tracking-wider text-stone-400">
              Projects
            </h2>
            <button
              type="button"
              onClick={() => {
                setCreatingProject((v) => !v);
                setNewProjectName('');
              }}
              title="Create Project"
              className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium text-indigo-600 hover:bg-indigo-50 cursor-pointer"
            >
              <FolderPlus className="h-3.5 w-3.5" />
              <span>New</span>
            </button>
          </div>

          {creatingProject && (
            <form onSubmit={handleCreateProjectSubmit} className="mb-2 flex items-center gap-1">
              <input
                type="text"
                autoFocus
                value={newProjectName}
                onChange={(e) => setNewProjectName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    setCreatingProject(false);
                    setNewProjectName('');
                  }
                }}
                placeholder="Project name…"
                aria-label="New project name"
                className="min-w-0 flex-1 rounded-lg border border-indigo-300 bg-white px-2.5 py-1 text-xs text-stone-900 focus:outline-none focus:ring-2 focus:ring-indigo-100"
              />
              <button
                type="submit"
                disabled={!newProjectName.trim() || busyActionId === 'create-project'}
                aria-label="Save project"
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-indigo-600 text-white hover:bg-indigo-700 disabled:bg-stone-300 cursor-pointer"
              >
                <Check className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setCreatingProject(false);
                  setNewProjectName('');
                }}
                aria-label="Cancel creating project"
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-stone-200 text-stone-500 hover:bg-stone-100 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </form>
          )}

          <div className="space-y-0.5">
            <button
              type="button"
              onClick={() => onSelectProject(null)}
              className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs font-medium transition-colors cursor-pointer ${
                selectedProjectId === null
                  ? 'bg-indigo-50 text-indigo-700'
                  : 'text-stone-600 hover:bg-stone-100 hover:text-stone-900'
              }`}
            >
              <span className="truncate">All Chats</span>
            </button>

            <button
              type="button"
              onClick={() => onSelectProject('__unassigned__')}
              className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs font-medium transition-colors cursor-pointer ${
                selectedProjectId === '__unassigned__'
                  ? 'bg-indigo-50 text-indigo-700'
                  : 'text-stone-600 hover:bg-stone-100 hover:text-stone-900'
              }`}
            >
              <span className="truncate">Unassigned</span>
            </button>

            {projects.map((project) => {
              const isSelected = selectedProjectId === project.id;
              const isEditing = editingProjectId === project.id;

              if (isEditing) {
                return (
                  <div key={project.id} className="flex items-center gap-1 py-0.5">
                    <input
                      type="text"
                      autoFocus
                      value={projectDraft}
                      onChange={(e) => setProjectDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') handleRenameProjectSubmit(project.id);
                        if (e.key === 'Escape') {
                          setEditingProjectId(null);
                          setProjectDraft('');
                        }
                      }}
                      aria-label="Rename project"
                      className="min-w-0 flex-1 rounded-md border border-indigo-300 bg-white px-2 py-1 text-xs text-stone-900 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => handleRenameProjectSubmit(project.id)}
                      disabled={!projectDraft.trim() || busyActionId === project.id}
                      aria-label="Save project name"
                      className="inline-flex h-6 w-6 items-center justify-center rounded bg-indigo-600 text-white hover:bg-indigo-700 cursor-pointer"
                    >
                      <Check className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingProjectId(null);
                        setProjectDraft('');
                      }}
                      aria-label="Cancel project rename"
                      className="inline-flex h-6 w-6 items-center justify-center rounded border border-stone-200 text-stone-500 hover:bg-stone-100 cursor-pointer"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                );
              }

              return (
                <div
                  key={project.id}
                  className={`group flex items-center justify-between gap-1 rounded-lg px-2.5 py-1.5 text-xs transition-colors ${
                    isSelected
                      ? 'bg-indigo-50 text-indigo-700 font-medium'
                      : 'text-stone-700 hover:bg-stone-100'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onSelectProject(project.id)}
                    className="flex min-w-0 flex-1 items-center gap-2 text-left cursor-pointer"
                  >
                    <Folder
                      className={`h-3.5 w-3.5 shrink-0 ${
                        isSelected ? 'text-indigo-600' : 'text-stone-400'
                      }`}
                    />
                    <span className="truncate">{project.name}</span>
                  </button>

                  <div className="flex shrink-0 items-center gap-1">
                    <span className="text-[11px] tabular-nums text-stone-400 group-hover:hidden">
                      {project.sessionCount ?? 0}
                    </span>
                    <div className="hidden items-center gap-0.5 group-hover:flex">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingProjectId(project.id);
                          setProjectDraft(project.name);
                        }}
                        aria-label={`Rename project ${project.name}`}
                        title="Rename project"
                        className="rounded p-1 text-stone-400 hover:bg-white hover:text-stone-700 cursor-pointer"
                      >
                        <Pencil className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteProject(project.id)}
                        aria-label={`Delete project ${project.name}`}
                        title="Delete project"
                        className="rounded p-1 text-stone-400 hover:bg-white hover:text-rose-600 cursor-pointer"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Chat History Section */}
        <section aria-label="Chat History">
          <div className="mb-2 flex items-center justify-between px-1">
            <h2 className="text-[11px] font-semibold uppercase tracking-wider text-stone-400">
              Chats
            </h2>
            {isLoadingList && (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-500" aria-label="Loading chats" />
            )}
          </div>

          {/* Search input */}
          <div className="relative mb-2.5">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-stone-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search chats…"
              aria-label="Search chat history"
              className="w-full rounded-lg border border-stone-200 bg-stone-50/70 py-1.5 pl-8 pr-2.5 text-xs text-stone-800 placeholder:text-stone-400 focus:border-indigo-300 focus:bg-white focus:outline-none"
            />
          </div>

          {!isLoadingList && sessions.length === 0 ? (
            <div className="rounded-xl border border-dashed border-stone-200 bg-stone-50/50 px-3 py-4 text-center">
              <p className="text-xs text-stone-500">
                {searchQuery.trim()
                  ? 'No chats match your search.'
                  : selectedProjectId
                    ? 'No chats in this project yet.'
                    : 'Your conversations will appear here.'}
              </p>
            </div>
          ) : (
            <div className="space-y-1">
              {sessions.map((session) => {
                const isActive = session.id === activeSessionId;
                const isEditing = editingSessionId === session.id;
                const isMoving = movingSessionId === session.id;
                const projectLabel = session.projectId ? projectNameMap[session.projectId] : null;

                if (isEditing) {
                  return (
                    <div
                      key={session.id}
                      className="rounded-lg border border-indigo-300 bg-indigo-50/40 p-1.5"
                    >
                      <input
                        type="text"
                        autoFocus
                        value={sessionDraft}
                        onChange={(e) => setSessionDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') handleRenameSessionSubmit(session.id);
                          if (e.key === 'Escape') {
                            setEditingSessionId(null);
                            setSessionDraft('');
                          }
                        }}
                        aria-label="Rename chat"
                        className="w-full rounded-md border border-indigo-200 bg-white px-2 py-1 text-xs text-stone-900 focus:outline-none"
                      />
                      <div className="mt-1.5 flex justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingSessionId(null);
                            setSessionDraft('');
                          }}
                          className="rounded px-2 py-0.5 text-[11px] text-stone-600 hover:bg-stone-200/70 cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRenameSessionSubmit(session.id)}
                          disabled={!sessionDraft.trim() || busyActionId === session.id}
                          className="rounded bg-indigo-600 px-2 py-0.5 text-[11px] font-medium text-white hover:bg-indigo-700 cursor-pointer"
                        >
                          Save
                        </button>
                      </div>
                    </div>
                  );
                }

                return (
                  <div
                    key={session.id}
                    className={`group rounded-lg border transition-colors ${
                      isActive
                        ? 'border-indigo-200 bg-indigo-50/70'
                        : 'border-transparent hover:border-stone-200/80 hover:bg-stone-50'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-1.5 px-2.5 py-2">
                      <button
                        type="button"
                        onClick={() => {
                          onSelectSession(session.id);
                          if (window.innerWidth < 1024) onClose();
                        }}
                        className="flex min-w-0 flex-1 items-start gap-2 text-left cursor-pointer"
                      >
                        <MessageSquare
                          className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${
                            isActive ? 'text-indigo-600' : 'text-stone-400'
                          }`}
                        />
                        <div className="min-w-0 flex-1">
                          <p
                            className={`truncate text-xs font-medium ${
                              isActive ? 'text-indigo-950' : 'text-stone-800'
                            }`}
                          >
                            {session.title || 'New Conversation'}
                          </p>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-stone-400">
                            {session.isComplete ? (
                              <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                                Brief ready
                              </span>
                            ) : (
                              <span>
                                {session.step > 0
                                  ? `Step ${session.step}/${session.maxSteps || 6}`
                                  : 'Draft'}
                              </span>
                            )}
                            {projectLabel && selectedProjectId === null && (
                              <span className="truncate rounded bg-stone-100 px-1.5 py-0.2 text-[10px] text-stone-600">
                                {projectLabel}
                              </span>
                            )}
                          </div>
                        </div>
                      </button>

                      {/* Chat actions */}
                      <div className="flex shrink-0 items-center gap-0.5 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
                        <button
                          type="button"
                          onClick={() =>
                            setMovingSessionId(isMoving ? null : session.id)
                          }
                          aria-label={`Assign project for ${session.title}`}
                          title="Move to project"
                          className="rounded p-1 text-stone-400 hover:bg-white hover:text-indigo-600 cursor-pointer"
                        >
                          <FolderInput className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingSessionId(session.id);
                            setSessionDraft(session.title || 'New Conversation');
                          }}
                          aria-label={`Rename chat ${session.title}`}
                          title="Rename chat"
                          className="rounded p-1 text-stone-400 hover:bg-white hover:text-stone-700 cursor-pointer"
                        >
                          <Pencil className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteSession(session.id)}
                          aria-label={`Delete chat ${session.title}`}
                          title="Delete chat"
                          className="rounded p-1 text-stone-400 hover:bg-white hover:text-rose-600 cursor-pointer"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </div>

                    {isMoving && (
                      <div className="border-t border-stone-200/70 px-2.5 py-1.5">
                        <label className="block text-[10px] font-semibold uppercase tracking-wider text-stone-400 mb-1">
                          Project
                        </label>
                        <select
                          value={session.projectId || ''}
                          onChange={(e) => handleMoveSession(session.id, e.target.value)}
                          disabled={busyActionId === session.id}
                          aria-label="Select project for chat"
                          className="w-full rounded-md border border-stone-200 bg-white px-2 py-1 text-xs text-stone-800 focus:border-indigo-400 focus:outline-none"
                        >
                          <option value="">Unassigned</option>
                          {projects.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </aside>
  );

  if (!isOpen) return null;

  return (
    <>
      {/* Mobile Drawer Overlay */}
      <div
        className="fixed inset-0 z-30 bg-stone-900/30 backdrop-blur-[1px] lg:hidden"
        onClick={onClose}
        aria-hidden="true"
      />
      <div className="fixed inset-y-0 left-0 z-40 lg:static lg:z-auto lg:h-full">
        {sidebarContent}
      </div>
    </>
  );
}
