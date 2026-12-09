"""In-memory session store and request payload validation for AskWhy."""

from collections import OrderedDict
import re
from threading import Lock
from typing import Any
import uuid

from engine.prompts import DEFAULT_STYLE, normalize_style

__all__ = [
    "DEFAULT_STYLE",
    "MAX_SESSIONS",
    "MAX_SESSION_ID_LEN",
    "MAX_USER_MESSAGE_LEN",
    "clear_sessions",
    "get_or_create_session",
    "get_session_count",
    "reset_session",
    "validate_chat_payload",
]

_SESSIONS: OrderedDict[str, dict[str, Any]] = OrderedDict()
_LOCK = Lock()
MAX_SESSION_ID_LEN = 128
MAX_USER_MESSAGE_LEN = 4000
MAX_SESSIONS = 500

_SUMMARY_TRIGGER_PHRASES = frozenset(
    {
        "summarize",
        "summarize what we have so far",
        "summarize what we've discussed",
        "summarize our conversation",
        "summarize the conversation",
        "summary",
        "give me a summary",
        "generate summary",
        "clarity brief",
        "generate clarity brief",
        "get clarity brief",
        "show clarity brief",
        "force summary",
    }
)


def _new_state() -> dict[str, Any]:
    """Create a fresh session state dictionary."""
    return {"history": []}


def _normalize_session_id(session_id: str | None) -> str:
    """Return a trimmed session ID, or generate a UUID string if missing/empty."""
    if isinstance(session_id, str) and session_id.strip():
        return session_id.strip()
    return str(uuid.uuid4())


def _evict_oldest_if_needed() -> None:
    """Evict oldest sessions while the store is at or above `MAX_SESSIONS`."""
    while len(_SESSIONS) >= MAX_SESSIONS:
        _SESSIONS.popitem(last=False)


def _is_summary_trigger(message: str) -> bool:
    """Return True if `message` is a generic summary trigger phrase."""
    canonical = re.sub(r"[.!?\s]+$", "", message.strip().lower())
    return canonical in _SUMMARY_TRIGGER_PHRASES


def get_session_count() -> int:
    """Return the current number of active in-memory sessions."""
    with _LOCK:
        return len(_SESSIONS)


def clear_sessions() -> None:
    """Remove all sessions from the in-memory store."""
    with _LOCK:
        _SESSIONS.clear()


def get_or_create_session(session_id: str | None) -> tuple[str, dict[str, Any]]:
    """Return `(session_id, state_dict)` for an existing or newly created session."""
    sid = _normalize_session_id(session_id)
    with _LOCK:
        if sid in _SESSIONS:
            _SESSIONS.move_to_end(sid)
            return sid, _SESSIONS[sid]
        _evict_oldest_if_needed()
        state = _new_state()
        _SESSIONS[sid] = state
        return sid, state


def reset_session(session_id: str) -> dict[str, Any]:
    """Reset the session for `session_id` and return a fresh state dict."""
    sid = _normalize_session_id(session_id)
    with _LOCK:
        if sid in _SESSIONS:
            _SESSIONS.move_to_end(sid)
        else:
            _evict_oldest_if_needed()
        state = _new_state()
        _SESSIONS[sid] = state
        return state


def validate_chat_payload(payload: dict[str, Any]) -> tuple[bool, str | None, dict[str, Any]]:
    """Validate and normalize an incoming `/api/chat` payload.

    Returns `(is_valid, error_message, normalized_dict)` where `normalized_dict`
    contains `session_id`, `user_message`, `force_summary`, `style`, and `rewind_to_turn`.
    """
    if not isinstance(payload, dict):
        return False, "Payload must be a JSON object.", {}

    raw_force = payload.get("forceSummary")
    if raw_force is None and "force_summary" in payload:
        raw_force = payload.get("force_summary")
    if raw_force is not None and not isinstance(raw_force, bool):
        return False, "'forceSummary' must be a boolean.", {}
    force_summary = bool(raw_force)

    raw_reset = payload.get("reset")
    if raw_reset is not None and not isinstance(raw_reset, bool):
        return False, "'reset' must be a boolean.", {}

    raw_sid = payload.get("sessionId") if "sessionId" in payload else payload.get("session_id")
    if raw_sid is not None and not isinstance(raw_sid, str):
        return False, "'sessionId' must be a string.", {}
    if isinstance(raw_sid, str):
        if len(raw_sid) > MAX_SESSION_ID_LEN:
            return False, f"'sessionId' must be at most {MAX_SESSION_ID_LEN} characters.", {}
        session_id = raw_sid.strip() or None
    else:
        session_id = None

    if "userMessage" in payload and payload["userMessage"] is not None:
        raw_message = payload["userMessage"]
    else:
        raw_message = payload.get("message")

    if force_summary:
        if raw_message is None:
            user_message = ""
        elif not isinstance(raw_message, str):
            return False, "'userMessage' must be a string.", {}
        elif len(raw_message) > MAX_USER_MESSAGE_LEN:
            return False, f"'userMessage' must be at most {MAX_USER_MESSAGE_LEN} characters.", {}
        else:
            trimmed = raw_message.strip()
            user_message = "" if not trimmed or _is_summary_trigger(trimmed) else trimmed
    else:
        if not isinstance(raw_message, str):
            return False, "'userMessage' must be a non-empty string.", {}
        if len(raw_message) > MAX_USER_MESSAGE_LEN:
            return False, f"'userMessage' must be at most {MAX_USER_MESSAGE_LEN} characters.", {}
        user_message = raw_message.strip()
        if not user_message:
            return False, "'userMessage' must be a non-empty string.", {}

    raw_style = payload.get("style")
    style = normalize_style(raw_style) if raw_style is not None else None

    raw_rewind = (
        payload.get("rewindToTurn")
        if "rewindToTurn" in payload
        else payload.get("rewind_to_turn")
    )
    if raw_rewind is not None:
        if isinstance(raw_rewind, bool) or not isinstance(raw_rewind, int) or raw_rewind < 0:
            return False, "'rewindToTurn' must be a non-negative integer.", {}
        rewind_to_turn: int | None = raw_rewind
    else:
        rewind_to_turn = None

    return (
        True,
        None,
        {
            "session_id": session_id,
            "user_message": user_message,
            "force_summary": force_summary,
            "style": style,
            "rewind_to_turn": rewind_to_turn,
        },
    )
