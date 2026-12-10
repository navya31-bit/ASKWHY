const PROJECTS_KEY = 'askwhy_mock_projects_v1';
const SESSIONS_KEY = 'askwhy_mock_sessions_v1';

function readJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors in restricted environments
  }
}

function deriveTitle(text, fallback = 'New Conversation') {
  const clean = (text || '').trim().replace(/\s+/g, ' ');
  if (!clean) return fallback;
  if (clean.length <= 52) return clean;
  const clipped = clean.slice(0, 51).split(' ').slice(0, -1).join(' ').trim();
  return `${clipped || clean.slice(0, 51)}…`;
}

export function localListProjects() {
  const projects = readJson(PROJECTS_KEY, []);
  const sessions = readJson(SESSIONS_KEY, {});
  const counts = {};
  Object.values(sessions).forEach((s) => {
    if (s.projectId) {
      counts[s.projectId] = (counts[s.projectId] || 0) + 1;
    }
  });
  return projects
    .map((p) => ({ ...p, sessionCount: counts[p.id] || 0 }))
    .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
}

export function localCreateProject(name, description = '') {
  const projects = readJson(PROJECTS_KEY, []);
  const now = new Date().toISOString();
  const project = {
    id: `proj-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name: name.trim(),
    description: (description || '').trim(),
    sessionCount: 0,
    createdAt: now,
    updatedAt: now,
  };
  writeJson(PROJECTS_KEY, [project, ...projects]);
  return project;
}

export function localUpdateProject(projectId, updates) {
  const projects = readJson(PROJECTS_KEY, []);
  const idx = projects.findIndex((p) => p.id === projectId);
  if (idx === -1) return null;
  const updated = {
    ...projects[idx],
    ...(updates.name !== undefined ? { name: updates.name.trim() } : {}),
    ...(updates.description !== undefined ? { description: updates.description.trim() } : {}),
    updatedAt: new Date().toISOString(),
  };
  projects[idx] = updated;
  writeJson(PROJECTS_KEY, projects);
  return localListProjects().find((p) => p.id === projectId) || updated;
}

export function localDeleteProject(projectId) {
  const projects = readJson(PROJECTS_KEY, []);
  const next = projects.filter((p) => p.id !== projectId);
  if (next.length === projects.length) return false;
  writeJson(PROJECTS_KEY, next);

  const sessions = readJson(SESSIONS_KEY, {});
  Object.keys(sessions).forEach((sid) => {
    if (sessions[sid].projectId === projectId) {
      sessions[sid].projectId = null;
    }
  });
  writeJson(SESSIONS_KEY, sessions);
  return true;
}

export function localListSessions({ projectId, search } = {}) {
  const sessions = Object.values(readJson(SESSIONS_KEY, {}));
  const filtered = sessions.filter((s) => {
    if (projectId === '__unassigned__' && s.projectId) return false;
    if (projectId && projectId !== '__unassigned__' && s.projectId !== projectId) return false;
    if (search && search.trim()) {
      const q = search.trim().toLowerCase();
      const titleMatch = (s.title || '').toLowerCase().includes(q);
      const trackMatch = (s.track || '').toLowerCase().includes(q);
      if (!titleMatch && !trackMatch) return false;
    }
    return true;
  });

  return filtered
    .map((s) => ({
      id: s.id,
      projectId: s.projectId || null,
      title: s.title || 'New Conversation',
      track: s.track || '',
      step: s.step || 0,
      maxSteps: s.maxSteps || 4,
      dimension: s.dimension || '',
      style: s.style || 'warm_friend',
      isComplete: Boolean(s.isComplete),
      messageCount: Array.isArray(s.messages) ? s.messages.length : 0,
      createdAt: s.createdAt,
      updatedAt: s.updatedAt,
    }))
    .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
}

export function localGetSessionDetail(sessionId) {
  const sessions = readJson(SESSIONS_KEY, {});
  const found = sessions[sessionId];
  if (!found) return null;
  return {
    ...found,
    messageCount: Array.isArray(found.messages) ? found.messages.length : 0,
  };
}

export function localSaveSessionTurn({
  sessionId,
  projectId,
  userMessage,
  forceSummary,
  rewindToTurn,
  style,
  response,
}) {
  const sessions = readJson(SESSIONS_KEY, {});
  const now = new Date().toISOString();
  const existing = sessions[sessionId] || {
    id: sessionId,
    projectId: projectId || null,
    title: 'New Conversation',
    customTitle: false,
    messages: [],
    createdAt: now,
  };

  let nextMessages = Array.isArray(existing.messages) ? [...existing.messages] : [];
  if (typeof rewindToTurn === 'number' && rewindToTurn >= 0) {
    let seen = 0;
    const cutIdx = nextMessages.findIndex((m) => {
      if (m.role !== 'user') return false;
      if (seen === rewindToTurn) return true;
      seen += 1;
      return false;
    });
    if (cutIdx !== -1) {
      nextMessages = nextMessages.slice(0, cutIdx);
    }
  }

  const trimmedUser = (userMessage || '').trim();
  if (trimmedUser && !forceSummary) {
    nextMessages.push({
      id: `${Date.now()}-u`,
      role: 'user',
      content: trimmedUser,
      createdAt: now,
    });
  } else if (forceSummary && trimmedUser && nextMessages.length === 0) {
    nextMessages.push({
      id: `${Date.now()}-u`,
      role: 'user',
      content: trimmedUser,
      createdAt: now,
    });
  }

  if (response?.botMessage) {
    nextMessages.push({
      id: `${Date.now()}-b`,
      role: 'bot',
      content: response.botMessage,
      step: response.step,
      dimension: response.dimension,
      isComplete: response.isComplete,
      createdAt: now,
    });
  }

  const nextTitle =
    !existing.customTitle && existing.title === 'New Conversation' && trimmedUser && !forceSummary
      ? deriveTitle(trimmedUser)
      : existing.title;

  sessions[sessionId] = {
    ...existing,
    projectId: existing.projectId ?? projectId ?? null,
    title: nextTitle,
    track: response?.track ?? existing.track ?? '',
    step: response?.step ?? existing.step ?? 0,
    maxSteps: response?.maxSteps ?? existing.maxSteps ?? 4,
    dimension: response?.dimension ?? existing.dimension ?? '',
    style: style || existing.style || 'warm_friend',
    isComplete: Boolean(response?.isComplete),
    clarityBrief: response?.clarityBrief ?? null,
    messages: nextMessages,
    updatedAt: now,
  };

  writeJson(SESSIONS_KEY, sessions);
}

export function localUpdateSession(sessionId, updates) {
  const sessions = readJson(SESSIONS_KEY, {});
  const existing = sessions[sessionId];
  if (!existing) return null;

  const updated = {
    ...existing,
    ...(updates.title !== undefined
      ? { title: updates.title.trim(), customTitle: true }
      : {}),
    ...(updates.projectId !== undefined ? { projectId: updates.projectId || null } : {}),
    updatedAt: new Date().toISOString(),
  };
  sessions[sessionId] = updated;
  writeJson(SESSIONS_KEY, sessions);

  return {
    id: updated.id,
    projectId: updated.projectId || null,
    title: updated.title,
    track: updated.track || '',
    step: updated.step || 0,
    maxSteps: updated.maxSteps || 4,
    dimension: updated.dimension || '',
    style: updated.style || 'warm_friend',
    isComplete: Boolean(updated.isComplete),
    messageCount: Array.isArray(updated.messages) ? updated.messages.length : 0,
    createdAt: updated.createdAt,
    updatedAt: updated.updatedAt,
  };
}

export function localDeleteSession(sessionId) {
  const sessions = readJson(SESSIONS_KEY, {});
  if (!sessions[sessionId]) return false;
  delete sessions[sessionId];
  writeJson(SESSIONS_KEY, sessions);
  return true;
}
