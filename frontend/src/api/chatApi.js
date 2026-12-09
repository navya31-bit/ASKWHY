import { runMockChat, resetMockSession } from './mockEngine.js';

const API_BASE_URL = import.meta.env?.VITE_API_URL || 'http://localhost:8000';
const CHAT_ENDPOINT = `${API_BASE_URL.replace(/\/$/, '')}/api/chat`;

function normalizeResponse(data) {
  return {
    track: data.track ?? 'Clarity Session',
    step: typeof data.step === 'number' ? data.step : 1,
    maxSteps: typeof data.maxSteps === 'number' ? data.maxSteps : 4,
    dimension: data.dimension ?? 'Reflection',
    isComplete: Boolean(data.isComplete),
    botMessage: data.botMessage ?? '',
    clarityBrief: data.clarityBrief ?? null,
  };
}

/**
 * Sends a turn to AskWhy following CONTRACT.md:
 * Request:  { sessionId, userMessage, forceSummary }
 * Response: { track, step, maxSteps, dimension, isComplete, botMessage, clarityBrief }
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
}) {
  const payload = {
    sessionId,
    userMessage,
    forceSummary,
    ...(style ? { style } : {}),
    ...(typeof rewindToTurn === 'number' ? { rewindToTurn } : {}),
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
    // Server unreachable (network error / connection refused) — fall back seamlessly to mock engine
    return runMockChat(payload);
  }

  if (!response.ok) {
    let detail = '';
    try {
      const errData = await response.json();
      detail = errData?.detail || errData?.message || errData?.error || '';
    } catch {
      detail = response.statusText;
    }
    throw new Error(
      detail ? `API error (${response.status}): ${detail}` : `API request failed with status ${response.status}`
    );
  }

  const data = await response.json();
  return normalizeResponse(data);
}

export function clearSessionState(sessionId) {
  resetMockSession(sessionId);
}

export { CHAT_ENDPOINT };
