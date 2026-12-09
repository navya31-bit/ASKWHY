"""In-memory session store and request payload validation for AskWhy."""

from threading import Lock
from typing import Any
import uuid

__all__ = [
    "get_or_create_session",
    "reset_session",
    "validate_chat_payload",
]

_SESSIONS: dict[str, dict[str, Any]] = {}
_LOCK = Lock()
MAX_SESSION_ID_LEN = 128
MAX_USER_MESSAGE_LEN = 4000

def _new_state() -> dict[str, Any]:
    """Create a fresh session state dictionary."""
    return {"history": []}


def _normalize_session_id(session_id: str | None) -> str:
    """Return a trimmed session ID, or generate a UUID string if missing/empty."""
    if isinstance(session_id, str) and session_id.strip():
        return session_id.strip()
    return str(uuid.uuid4())


def get_or_create_session(session_id: str | None) -> tuple[str, dict[str, Any]]:
    """Return `(session_id, state_dict)` for an existing or newly created session."""
    sid = _normalize_session_id(session_id)
    with _LOCK:
        if sid not in _SESSIONS:
            _SESSIONS[sid] = _new_state()
        return sid, _SESSIONS[sid]


def reset_session(session_id: str) -> dict[str, Any]:
    """Reset the session for `session_id` and return a fresh state dict."""
    sid = _normalize_session_id(session_id)
    with _LOCK:
        _SESSIONS[sid] = _new_state()
        return _SESSIONS[sid]


def validate_chat_payload(payload: dict[str, Any]) -> tuple[bool, str | None, dict[str, Any]]:
    """Validate and normalize an incoming `/api/chat` payload.

    Returns `(is_valid, error_message, normalized_dict)` where `normalized_dict`
    contains `session_id`, `user_message`, and `force_summary`.
    """
    if not isinstance(payload, dict):
        return False, "Payload must be a JSON object.", {}

    raw_force = payload.get("forceSummary")
    if raw_force is None and "force_summary" in payload:
        raw_force = payload.get("force_summary")
    if raw_force is not None and not isinstance(raw_force, bool):
        return False, "'forceSummary' must be a boolean.", {}
    force_summary = bool(raw_force)

    raw_sid = payload.get("sessionId") if "sessionId" in payload else payload.get("session_id")
    if raw_sid is not None and not isinstance(raw_sid, str):
        return False, "'sessionId' must be a string.", {}
    session_id = raw_sid.strip() or None if isinstance(raw_sid, str) else None

    if "userMessage" in payload and payload["userMessage"] is not None:
        raw_message = payload["userMessage"]
    else:
        raw_message = payload.get("message")

    if force_summary:
        if raw_message is None:
            user_message = ""
        elif not isinstance(raw_message, str):
            return False, "'userMessage' must be a string.", {}
        else:
            user_message = raw_message.strip()
    else:
        if not isinstance(raw_message, str) or not raw_message.strip():
            return False, "'userMessage' must be a non-empty string.", {}
        user_message = raw_message.strip()

    return (
        True,
        None,
        {
            "session_id": session_id,
            "user_message": user_message,
            "force_summary": force_summary,
        },
    )
