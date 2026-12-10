import { runMockChat, resetMockSession } from './mockEngine.js';
import {
  localCreateProject,
  localDeleteProject,
  localDeleteSession,
  localGetSessionDetail,
  localListProjects,
  localListSessions,
  localSaveSessionTurn,
  localUpdateProject,
  localUpdateSession,
} from './workspaceStore.js';

const API_BASE_URL = import.meta.env?.VITE_API_URL || 'http://localhost:8000';
const BASE = API_BASE_URL.replace(/\/$/, '');
const CHAT_ENDPOINT = `${BASE}/api/chat`;

function normalizeResponse(data) {
  return {
    sessionId: data.sessionId ?? null,
    track: data.track ?? 'Clarity Session',
    step: typeof data.step === 'number' ? data.step : 1,
    maxSteps: typeof data.maxSteps === 'number' ? data.maxSteps : 4,
    dimension: data.dimension ?? 'Reflection',
    isComplete: Boolean(data.isComplete),
    botMessage: data.botMessage ?? '',
    clarityBrief: data.clarityBrief ?? null,
  };
}

async function parseErrorMessage(response) {
  let detail = '';
  try {
    const errData = await response.json();
    detail = errData?.detail || errData?.message || errData?.error || '';
  } catch {
    detail = response.statusText;
  }
  return detail
    ? `API error (${response.status}): ${detail}`
    : `API request failed with status ${response.status}`;
}

async function requestWithFallback(url, options, fallbackFn) {
  let response;
  try {
    response = await fetch(url, options);
  } catch {
    return fallbackFn();
  }

  if (!response.ok) {
    throw new Error(await parseErrorMessage(response));
  }

  return response.json();
}

/**
 * Sends a turn to AskWhy following CONTRACT.md:
 * Request:  { sessionId, userMessage, forceSummary }
 * Response: { sessionId, track, step, maxSteps, dimension, isComplete, botMessage, clarityBrief }
 *
 * Calls the real POST /api/chat backend first and seamlessly falls back
 * to the local mock engine if the backend is unreachable (network error).
 */
export async function sendChatTurn({
  sessionId,
  userMessage,
  forceSummary = false,
  style,
  rewindToTurn,
  projectId,
}) {
  const payload = {
    sessionId,
    userMessage,
    forceSummary,
    ...(style ? { style } : {}),
    ...(typeof rewindToTurn === 'number' ? { rewindToTurn } : {}),
    ...(projectId ? { projectId } : {}),
  };

  let response;
  try {
    response = await fetch(CHAT_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });
  } catch {
    const mockRes = await runMockChat(payload);
    localSaveSessionTurn({
      sessionId,
      projectId,
      userMessage,
      forceSummary,
      rewindToTurn,
      style,
      response: mockRes,
    });
    return { ...mockRes, sessionId };
  }

  if (!response.ok) {
    throw new Error(await parseErrorMessage(response));
  }

  const data = await response.json();
  return normalizeResponse(data);
}

export function clearSessionState(sessionId) {
  resetMockSession(sessionId);
}

// --- Projects CRUD ---

export async function fetchProjects() {
  const data = await requestWithFallback(
    `${BASE}/api/projects`,
    { method: 'GET' },
    () => ({ projects: localListProjects() })
  );
  return Array.isArray(data?.projects) ? data.projects : [];
}

export async function createProjectApi(name, description = '') {
  return requestWithFallback(
    `${BASE}/api/projects`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, description }),
    },
    () => localCreateProject(name, description)
  );
}

export async function updateProjectApi(projectId, updates) {
  return requestWithFallback(
    `${BASE}/api/projects/${encodeURIComponent(projectId)}`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(updates),
    },
    () => localUpdateProject(projectId, updates)
  );
}

export async function deleteProjectApi(projectId) {
  return requestWithFallback(
    `${BASE}/api/projects/${encodeURIComponent(projectId)}`,
    { method: 'DELETE' },
    () => ({ deleted: localDeleteProject(projectId), id: projectId })
  );
}

// --- Sessions / Chat History CRUD ---

export async function fetchSessions({ projectId, search } = {}) {
  const params = new URLSearchParams();
  if (projectId) params.set('projectId', projectId);
  if (search && search.trim()) params.set('search', search.trim());
  const qs = params.toString();
  const url = `${BASE}/api/sessions${qs ? `?${qs}` : ''}`;

  const data = await requestWithFallback(
    url,
    { method: 'GET' },
    () => ({ sessions: localListSessions({ projectId, search }) })
  );
  return Array.isArray(data?.sessions) ? data.sessions : [];
}

export async function fetchSessionDetail(sessionId) {
  return requestWithFallback(
    `${BASE}/api/sessions/${encodeURIComponent(sessionId)}`,
    { method: 'GET' },
    () => localGetSessionDetail(sessionId)
  );
}

export async function updateSessionApi(sessionId, updates) {
  return requestWithFallback(
    `${BASE}/api/sessions/${encodeURIComponent(sessionId)}`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(updates),
    },
    () => localUpdateSession(sessionId, updates)
  );
}

export async function deleteSessionApi(sessionId) {
  return requestWithFallback(
    `${BASE}/api/sessions/${encodeURIComponent(sessionId)}`,
    { method: 'DELETE' },
    () => {
      resetMockSession(sessionId);
      return { deleted: localDeleteSession(sessionId), id: sessionId };
    }
  );
}

export { CHAT_ENDPOINT };
