"""SQLite-backed session and project store and payload validation for AskWhy."""

from collections import OrderedDict
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import re
import sqlite3
from threading import Lock
from typing import Any
import uuid

from engine.prompts import DEFAULT_STYLE, normalize_style

__all__ = [
    "DEFAULT_STYLE",
    "MAX_PROJECT_NAME_LEN",
    "MAX_SESSIONS",
    "MAX_SESSION_ID_LEN",
    "MAX_USER_MESSAGE_LEN",
    "clear_projects",
    "clear_sessions",
    "create_project",
    "create_session",
    "delete_project",
    "delete_session",
    "get_db_path",
    "get_or_create_session",
    "get_session_count",
    "get_session_detail",
    "list_projects",
    "list_sessions",
    "reset_session",
    "save_session",
    "set_db_path",
    "update_project",
    "update_session",
    "validate_chat_payload",
]

_SESSIONS: OrderedDict[str, dict[str, Any]] = OrderedDict()
_LOCK = Lock()
_CONN: sqlite3.Connection | None = None
_DB_PATH_OVERRIDE: Path | None = None
_ACCESS_SEQ = 0

MAX_SESSION_ID_LEN = 128
MAX_USER_MESSAGE_LEN = 4000
MAX_SESSIONS = 500
MAX_PROJECT_NAME_LEN = 80
MAX_TITLE_LEN = 120

_UNSET = object()
_DEFAULT_TITLE = "New Conversation"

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


def _utc_now_iso() -> str:
    """Return an ISO-8601 UTC timestamp string."""
    return datetime.now(timezone.utc).isoformat()


def _next_seq(conn: sqlite3.Connection) -> int:
    """Return a monotonically increasing sequence number for LRU eviction."""
    global _ACCESS_SEQ
    if _ACCESS_SEQ == 0:
        row = conn.execute("SELECT COALESCE(MAX(last_accessed_seq), 0) FROM sessions").fetchone()
        _ACCESS_SEQ = int(row[0]) if row else 0
    _ACCESS_SEQ += 1
    return _ACCESS_SEQ


def get_db_path() -> Path:
    """Resolve the active SQLite database file path."""
    if _DB_PATH_OVERRIDE is not None:
        return _DB_PATH_OVERRIDE
    env_path = (os.getenv("ASKWHY_DB_PATH") or "").strip()
    if env_path:
        return Path(env_path)
    return Path(__file__).resolve().parent.parent / "askwhy.db"


def set_db_path(path: str | Path | None) -> None:
    """Override the SQLite database path (primarily for testing) and reset state."""
    global _CONN, _DB_PATH_OVERRIDE, _ACCESS_SEQ
    with _LOCK:
        if _CONN is not None:
            _CONN.close()
            _CONN = None
        _SESSIONS.clear()
        _ACCESS_SEQ = 0
        _DB_PATH_OVERRIDE = Path(path) if path is not None else None


def _ensure_db() -> sqlite3.Connection:
    """Return an initialized SQLite connection (caller must hold `_LOCK`)."""
    global _CONN
    if _CONN is not None:
        return _CONN

    db_path = get_db_path()
    if str(db_path) != ":memory:":
        db_path.parent.mkdir(parents=True, exist_ok=True)

    conn = sqlite3.connect(str(db_path), check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    conn.execute("PRAGMA journal_mode = WAL")
    conn.execute("PRAGMA synchronous = NORMAL")

    conn.executescript(
        """
        CREATE TABLE IF NOT EXISTS projects (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            description TEXT NOT NULL DEFAULT '',
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS sessions (
            id TEXT PRIMARY KEY,
            project_id TEXT NULL REFERENCES projects(id) ON DELETE SET NULL,
            title TEXT NOT NULL DEFAULT 'New Conversation',
            custom_title INTEGER NOT NULL DEFAULT 0,
            track TEXT NOT NULL DEFAULT '',
            step INTEGER NOT NULL DEFAULT 0,
            max_steps INTEGER NOT NULL DEFAULT 6,
            dimension TEXT NOT NULL DEFAULT '',
            style TEXT NOT NULL DEFAULT 'warm_friend',
            is_complete INTEGER NOT NULL DEFAULT 0,
            clarity_brief_json TEXT NULL,
            high_clarity_streak INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            last_accessed_seq INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS messages (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
            seq INTEGER NOT NULL,
            role TEXT NOT NULL,
            content TEXT NOT NULL,
            step INTEGER NULL,
            dimension TEXT NULL,
            is_complete INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_sessions_project ON sessions(project_id);
        CREATE INDEX IF NOT EXISTS idx_sessions_updated ON sessions(updated_at DESC);
        CREATE INDEX IF NOT EXISTS idx_sessions_lru ON sessions(last_accessed_seq ASC);
        CREATE INDEX IF NOT EXISTS idx_messages_session_seq ON messages(session_id, seq ASC);
        """
    )
    conn.commit()
    _CONN = conn
    return conn


def _new_state() -> dict[str, Any]:
    """Create a fresh session state dictionary."""
    return {"history": []}


def _normalize_session_id(session_id: str | None) -> str:
    """Return a trimmed session ID, or generate a UUID string if missing/empty."""
    if isinstance(session_id, str) and session_id.strip():
        return session_id.strip()
    return str(uuid.uuid4())


def _derive_title(text: str, fallback: str = _DEFAULT_TITLE) -> str:
    """Derive a concise chat title from the user's opening dilemma."""
    cleaned = re.sub(r"\s+", " ", (text or "").strip())
    if not cleaned:
        return fallback
    max_len = 52
    if len(cleaned) <= max_len:
        return cleaned
    clipped = cleaned[: max_len - 1].rsplit(" ", 1)[0].strip()
    return f"{clipped or cleaned[: max_len - 1]}…"


def _evict_oldest_if_needed(conn: sqlite3.Connection) -> None:
    """Evict oldest sessions while the persistent store is at or above `MAX_SESSIONS`."""
    count_row = conn.execute("SELECT COUNT(*) AS cnt FROM sessions").fetchone()
    total = int(count_row["cnt"]) if count_row else 0
    excess = total - MAX_SESSIONS + 1
    if excess > 0:
        rows = conn.execute(
            "SELECT id FROM sessions ORDER BY last_accessed_seq ASC LIMIT ?",
            (excess,),
        ).fetchall()
        victim_ids = [row["id"] for row in rows]
        if victim_ids:
            placeholders = ",".join("?" for _ in victim_ids)
            conn.execute(f"DELETE FROM sessions WHERE id IN ({placeholders})", victim_ids)
            for vid in victim_ids:
                _SESSIONS.pop(vid, None)
            conn.commit()

    while len(_SESSIONS) >= MAX_SESSIONS:
        _SESSIONS.popitem(last=False)


def _is_summary_trigger(message: str) -> bool:
    """Return True if `message` is a generic summary trigger phrase."""
    canonical = re.sub(r"[.!?\s]+$", "", message.strip().lower())
    return canonical in _SUMMARY_TRIGGER_PHRASES


def _hydrate_state_from_db(conn: sqlite3.Connection, row: sqlite3.Row) -> dict[str, Any]:
    """Reconstruct an in-memory engine state dict from SQLite `sessions` + `messages`."""
    sid = row["id"]
    msg_rows = conn.execute(
        "SELECT role, content FROM messages WHERE session_id = ? ORDER BY seq ASC",
        (sid,),
    ).fetchall()
    history = [{"role": m["role"], "content": m["content"]} for m in msg_rows]

    state: dict[str, Any] = {"history": history}
    if row["track"]:
        state["track"] = row["track"]
    if row["step"]:
        state["step"] = int(row["step"])
    if row["style"]:
        state["style"] = row["style"]
    if row["is_complete"]:
        state["isComplete"] = bool(row["is_complete"])
    if row["clarity_brief_json"]:
        try:
            state["clarityBrief"] = json.loads(row["clarity_brief_json"])
        except json.JSONDecodeError:
            state["clarityBrief"] = None
    if row["high_clarity_streak"]:
        state["highClarityStreak"] = int(row["high_clarity_streak"])
    return state


def _row_to_project_dict(row: sqlite3.Row) -> dict[str, Any]:
    """Serialize a `projects` row (with optional `session_count`) for API output."""
    return {
        "id": row["id"],
        "name": row["name"],
        "description": row["description"] or "",
        "sessionCount": int(row["session_count"]) if "session_count" in row.keys() else 0,
        "createdAt": row["created_at"],
        "updatedAt": row["updated_at"],
    }


def _row_to_session_summary(row: sqlite3.Row) -> dict[str, Any]:
    """Serialize a `sessions` row (with optional `message_count`) for API output."""
    return {
        "id": row["id"],
        "projectId": row["project_id"],
        "title": row["title"],
        "track": row["track"] or "",
        "step": int(row["step"]),
        "maxSteps": int(row["max_steps"]),
        "dimension": row["dimension"] or "",
        "style": row["style"] or DEFAULT_STYLE,
        "isComplete": bool(row["is_complete"]),
        "messageCount": int(row["message_count"]) if "message_count" in row.keys() else 0,
        "createdAt": row["created_at"],
        "updatedAt": row["updated_at"],
    }


def get_session_count() -> int:
    """Return the current number of persisted sessions."""
    with _LOCK:
        conn = _ensure_db()
        row = conn.execute("SELECT COUNT(*) AS cnt FROM sessions").fetchone()
        return int(row["cnt"]) if row else 0


def clear_sessions() -> None:
    """Remove all sessions and messages from both memory and SQLite."""
    with _LOCK:
        conn = _ensure_db()
        _SESSIONS.clear()
        conn.execute("DELETE FROM messages")
        conn.execute("DELETE FROM sessions")
        conn.commit()


def clear_projects() -> None:
    """Remove all projects from SQLite (unassigning any remaining sessions)."""
    with _LOCK:
        conn = _ensure_db()
        conn.execute("DELETE FROM projects")
        conn.commit()


def get_or_create_session(
    session_id: str | None,
    *,
    project_id: str | None = None,
) -> tuple[str, dict[str, Any]]:
    """Return `(session_id, state_dict)` for an existing or newly created session."""
    sid = _normalize_session_id(session_id)
    with _LOCK:
        conn = _ensure_db()
        seq = _next_seq(conn)

        if sid in _SESSIONS:
            _SESSIONS.move_to_end(sid)
            conn.execute(
                "UPDATE sessions SET last_accessed_seq = ? WHERE id = ?",
                (seq, sid),
            )
            conn.commit()
            return sid, _SESSIONS[sid]

        row = conn.execute("SELECT * FROM sessions WHERE id = ?", (sid,)).fetchone()
        if row is not None:
            state = _hydrate_state_from_db(conn, row)
            _SESSIONS[sid] = state
            _SESSIONS.move_to_end(sid)
            conn.execute(
                "UPDATE sessions SET last_accessed_seq = ? WHERE id = ?",
                (seq, sid),
            )
            conn.commit()
            return sid, state

        _evict_oldest_if_needed(conn)
        valid_project_id = _resolve_valid_project_id(conn, project_id)
        now = _utc_now_iso()
        conn.execute(
            """
            INSERT INTO sessions (
                id, project_id, title, custom_title, track, step, max_steps,
                dimension, style, is_complete, clarity_brief_json, high_clarity_streak,
                created_at, updated_at, last_accessed_seq
            ) VALUES (?, ?, ?, 0, '', 0, 6, '', ?, 0, NULL, 0, ?, ?, ?)
            """,
            (sid, valid_project_id, _DEFAULT_TITLE, DEFAULT_STYLE, now, now, seq),
        )
        conn.commit()

        state = _new_state()
        _SESSIONS[sid] = state
        return sid, state


def _resolve_valid_project_id(conn: sqlite3.Connection, project_id: str | None) -> str | None:
    """Return `project_id` if it exists in `projects`, else None."""
    if not isinstance(project_id, str) or not project_id.strip():
        return None
    pid = project_id.strip()
    row = conn.execute("SELECT id FROM projects WHERE id = ?", (pid,)).fetchone()
    return pid if row is not None else None


def reset_session(session_id: str) -> dict[str, Any]:
    """Reset the session for `session_id` and return a fresh state dict."""
    sid = _normalize_session_id(session_id)
    with _LOCK:
        conn = _ensure_db()
        seq = _next_seq(conn)
        now = _utc_now_iso()

        existing = conn.execute("SELECT id FROM sessions WHERE id = ?", (sid,)).fetchone()
        if existing is not None:
            conn.execute("DELETE FROM messages WHERE session_id = ?", (sid,))
            conn.execute(
                """
                UPDATE sessions
                SET title = ?, custom_title = 0, track = '', step = 0, max_steps = 6,
                    dimension = '', style = ?, is_complete = 0, clarity_brief_json = NULL,
                    high_clarity_streak = 0, updated_at = ?, last_accessed_seq = ?
                WHERE id = ?
                """,
                (_DEFAULT_TITLE, DEFAULT_STYLE, now, seq, sid),
            )
            conn.commit()
        else:
            _evict_oldest_if_needed(conn)
            conn.execute(
                """
                INSERT INTO sessions (
                    id, project_id, title, custom_title, track, step, max_steps,
                    dimension, style, is_complete, clarity_brief_json, high_clarity_streak,
                    created_at, updated_at, last_accessed_seq
                ) VALUES (?, NULL, ?, 0, '', 0, 6, '', ?, 0, NULL, 0, ?, ?, ?)
                """,
                (sid, _DEFAULT_TITLE, DEFAULT_STYLE, now, now, seq),
            )
            conn.commit()

        state = _new_state()
        _SESSIONS[sid] = state
        _SESSIONS.move_to_end(sid)
        return state


def save_session(
    session_id: str,
    state: dict[str, Any],
    *,
    project_id: str | None | object = _UNSET,
    turn_result: dict[str, Any] | None = None,
) -> None:
    """Persist `state`, messages, and metadata for `session_id` to SQLite."""
    sid = _normalize_session_id(session_id)
    with _LOCK:
        conn = _ensure_db()
        now = _utc_now_iso()
        seq = _next_seq(conn)

        row = conn.execute("SELECT * FROM sessions WHERE id = ?", (sid,)).fetchone()
        if row is None:
            _evict_oldest_if_needed(conn)
            resolved_pid = _resolve_valid_project_id(
                conn, None if project_id is _UNSET else project_id
            )
            conn.execute(
                """
                INSERT INTO sessions (
                    id, project_id, title, custom_title, track, step, max_steps,
                    dimension, style, is_complete, clarity_brief_json, high_clarity_streak,
                    created_at, updated_at, last_accessed_seq
                ) VALUES (?, ?, ?, 0, '', 0, 6, '', ?, 0, NULL, 0, ?, ?, ?)
                """,
                (sid, resolved_pid, _DEFAULT_TITLE, DEFAULT_STYLE, now, now, seq),
            )
            row = conn.execute("SELECT * FROM sessions WHERE id = ?", (sid,)).fetchone()

        history: list[dict[str, Any]] = list(state.get("history") or [])

        # Preserve prior per-message metadata when rewriting message history
        existing_meta_rows = conn.execute(
            "SELECT seq, step, dimension, is_complete, created_at FROM messages WHERE session_id = ? ORDER BY seq ASC",
            (sid,),
        ).fetchall()
        prior_meta = {
            int(m["seq"]): {
                "step": m["step"],
                "dimension": m["dimension"],
                "is_complete": int(m["is_complete"]),
                "created_at": m["created_at"],
            }
            for m in existing_meta_rows
        }

        conn.execute("DELETE FROM messages WHERE session_id = ?", (sid,))
        for idx, entry in enumerate(history):
            role = str(entry.get("role", "user"))
            content = str(entry.get("content", ""))
            is_last_assistant = (idx == len(history) - 1) and role == "assistant" and turn_result is not None
            if is_last_assistant:
                msg_step = turn_result.get("step")
                msg_dim = turn_result.get("dimension")
                msg_complete = 1 if turn_result.get("isComplete") else 0
                msg_created = now
            else:
                meta = prior_meta.get(idx, {})
                msg_step = meta.get("step")
                msg_dim = meta.get("dimension")
                msg_complete = meta.get("is_complete", 0)
                msg_created = meta.get("created_at") or now

            conn.execute(
                """
                INSERT INTO messages (session_id, seq, role, content, step, dimension, is_complete, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (sid, idx, role, content, msg_step, msg_dim, msg_complete, msg_created),
            )

        # Auto-title from first non-empty user message unless user set a custom title
        title = row["title"]
        if not row["custom_title"] and (not title or title == _DEFAULT_TITLE):
            first_user = next(
                (str(m.get("content", "")).strip() for m in history if m.get("role") == "user" and str(m.get("content", "")).strip()),
                "",
            )
            if first_user:
                title = _derive_title(first_user)

        if project_id is not _UNSET and project_id is not None and row["project_id"] is None:
            resolved_project_id = _resolve_valid_project_id(conn, project_id)
        else:
            resolved_project_id = row["project_id"]

        track = (turn_result.get("track") if turn_result else None) or state.get("track") or row["track"] or ""
        step = int(turn_result["step"]) if turn_result and "step" in turn_result else int(state.get("step", row["step"] or 0))
        max_steps = int(turn_result["maxSteps"]) if turn_result and "maxSteps" in turn_result else int(row["max_steps"] or 6)
        dimension = (turn_result.get("dimension") if turn_result else None) or row["dimension"] or ""
        style = str(state.get("style") or row["style"] or DEFAULT_STYLE)
        is_complete = 1 if (turn_result.get("isComplete") if turn_result else state.get("isComplete")) else 0
        clarity_brief = turn_result.get("clarityBrief") if turn_result else state.get("clarityBrief")
        if clarity_brief is not None:
            state["clarityBrief"] = clarity_brief
        brief_json = json.dumps(clarity_brief) if clarity_brief is not None else None
        high_clarity_streak = int(state.get("highClarityStreak", 0))

        conn.execute(
            """
            UPDATE sessions
            SET project_id = ?, title = ?, track = ?, step = ?, max_steps = ?,
                dimension = ?, style = ?, is_complete = ?, clarity_brief_json = ?,
                high_clarity_streak = ?, updated_at = ?, last_accessed_seq = ?
            WHERE id = ?
            """,
            (
                resolved_project_id,
                title,
                track,
                step,
                max_steps,
                dimension,
                style,
                is_complete,
                brief_json,
                high_clarity_streak,
                now,
                seq,
                sid,
            ),
        )
        conn.commit()


def create_session(
    *,
    session_id: str | None = None,
    project_id: str | None = None,
    title: str | None = None,
) -> dict[str, Any]:
    """Explicitly create a new persisted session and return its summary."""
    sid = _normalize_session_id(session_id)
    with _LOCK:
        conn = _ensure_db()
        existing = conn.execute(
            """
            SELECT s.*, COUNT(m.id) AS message_count
            FROM sessions s
            LEFT JOIN messages m ON m.session_id = s.id
            WHERE s.id = ?
            GROUP BY s.id
            """,
            (sid,),
        ).fetchone()
        if existing is not None:
            return _row_to_session_summary(existing)

        _evict_oldest_if_needed(conn)
        valid_pid = _resolve_valid_project_id(conn, project_id)
        if project_id and valid_pid is None:
            raise ValueError("Project not found.")

        clean_title = (title or "").strip()[:MAX_TITLE_LEN] or _DEFAULT_TITLE
        custom_title = 1 if (title and title.strip()) else 0
        now = _utc_now_iso()
        seq = _next_seq(conn)

        conn.execute(
            """
            INSERT INTO sessions (
                id, project_id, title, custom_title, track, step, max_steps,
                dimension, style, is_complete, clarity_brief_json, high_clarity_streak,
                created_at, updated_at, last_accessed_seq
            ) VALUES (?, ?, ?, ?, '', 0, 6, '', ?, 0, NULL, 0, ?, ?, ?)
            """,
            (sid, valid_pid, clean_title, custom_title, DEFAULT_STYLE, now, now, seq),
        )
        conn.commit()
        _SESSIONS[sid] = _new_state()
        row = conn.execute(
            """
            SELECT s.*, 0 AS message_count
            FROM sessions s
            WHERE s.id = ?
            """,
            (sid,),
        ).fetchone()
        return _row_to_session_summary(row)


def list_sessions(
    *,
    project_id: str | None = None,
    search: str | None = None,
) -> list[dict[str, Any]]:
    """List persisted chat sessions ordered by most recently updated."""
    with _LOCK:
        conn = _ensure_db()
        clauses: list[str] = []
        params: list[Any] = []

        if project_id == "__unassigned__":
            clauses.append("s.project_id IS NULL")
        elif project_id:
            clauses.append("s.project_id = ?")
            params.append(project_id)

        if search and search.strip():
            term = f"%{search.strip()}%"
            clauses.append("(s.title LIKE ? OR s.track LIKE ?)")
            params.extend([term, term])

        where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
        rows = conn.execute(
            f"""
            SELECT s.*, COUNT(m.id) AS message_count
            FROM sessions s
            LEFT JOIN messages m ON m.session_id = s.id
            {where_sql}
            GROUP BY s.id
            ORDER BY s.updated_at DESC, s.last_accessed_seq DESC
            """,
            params,
        ).fetchall()
        return [_row_to_session_summary(r) for r in rows]


def get_session_detail(session_id: str) -> dict[str, Any] | None:
    """Return full session record including messages and clarityBrief, or None."""
    sid = (session_id or "").strip()
    if not sid:
        return None
    with _LOCK:
        conn = _ensure_db()
        row = conn.execute(
            """
            SELECT s.*, COUNT(m.id) AS message_count
            FROM sessions s
            LEFT JOIN messages m ON m.session_id = s.id
            WHERE s.id = ?
            GROUP BY s.id
            """,
            (sid,),
        ).fetchone()
        if row is None:
            return None

        msg_rows = conn.execute(
            """
            SELECT id, role, content, step, dimension, is_complete, created_at
            FROM messages
            WHERE session_id = ?
            ORDER BY seq ASC
            """,
            (sid,),
        ).fetchall()

        clarity_brief = None
        if row["clarity_brief_json"]:
            try:
                clarity_brief = json.loads(row["clarity_brief_json"])
            except json.JSONDecodeError:
                clarity_brief = None

        summary = _row_to_session_summary(row)
        summary["clarityBrief"] = clarity_brief
        summary["messages"] = [
            {
                "id": f"{sid}-{m['id']}",
                "role": "bot" if m["role"] == "assistant" else m["role"],
                "content": m["content"],
                "step": m["step"],
                "dimension": m["dimension"],
                "isComplete": bool(m["is_complete"]),
                "createdAt": m["created_at"],
            }
            for m in msg_rows
        ]
        return summary


def update_session(
    session_id: str,
    *,
    title: str | object = _UNSET,
    project_id: str | None | object = _UNSET,
) -> dict[str, Any] | None:
    """Update a session's title and/or project assignment. Returns None if not found."""
    sid = (session_id or "").strip()
    if not sid:
        return None
    with _LOCK:
        conn = _ensure_db()
        row = conn.execute("SELECT * FROM sessions WHERE id = ?", (sid,)).fetchone()
        if row is None:
            return None

        new_title = row["title"]
        new_custom_title = int(row["custom_title"])
        if title is not _UNSET:
            if not isinstance(title, str) or not title.strip():
                raise ValueError("Session title must be a non-empty string.")
            new_title = title.strip()[:MAX_TITLE_LEN]
            new_custom_title = 1

        new_project_id = row["project_id"]
        if project_id is not _UNSET:
            if project_id is None or (isinstance(project_id, str) and not project_id.strip()):
                new_project_id = None
            elif isinstance(project_id, str):
                valid_pid = _resolve_valid_project_id(conn, project_id)
                if valid_pid is None:
                    raise ValueError("Target project not found.")
                new_project_id = valid_pid
            else:
                raise ValueError("'projectId' must be a string or null.")

        now = _utc_now_iso()
        conn.execute(
            """
            UPDATE sessions
            SET title = ?, custom_title = ?, project_id = ?, updated_at = ?
            WHERE id = ?
            """,
            (new_title, new_custom_title, new_project_id, now, sid),
        )
        conn.commit()

        updated = conn.execute(
            """
            SELECT s.*, COUNT(m.id) AS message_count
            FROM sessions s
            LEFT JOIN messages m ON m.session_id = s.id
            WHERE s.id = ?
            GROUP BY s.id
            """,
            (sid,),
        ).fetchone()
        return _row_to_session_summary(updated)


def delete_session(session_id: str) -> bool:
    """Delete a session and its messages from memory and SQLite."""
    sid = (session_id or "").strip()
    if not sid:
        return False
    with _LOCK:
        conn = _ensure_db()
        _SESSIONS.pop(sid, None)
        cur = conn.execute("DELETE FROM sessions WHERE id = ?", (sid,))
        conn.commit()
        return cur.rowcount > 0


def list_projects() -> list[dict[str, Any]]:
    """Return all projects ordered by creation time descending, with chat counts."""
    with _LOCK:
        conn = _ensure_db()
        rows = conn.execute(
            """
            SELECT p.*, COUNT(s.id) AS session_count
            FROM projects p
            LEFT JOIN sessions s ON s.project_id = p.id
            GROUP BY p.id
            ORDER BY p.created_at DESC
            """
        ).fetchall()
        return [_row_to_project_dict(r) for r in rows]


def create_project(name: str, description: str = "") -> dict[str, Any]:
    """Create a new project in SQLite and return it."""
    if not isinstance(name, str) or not name.strip():
        raise ValueError("Project name must be a non-empty string.")
    clean_name = name.strip()[:MAX_PROJECT_NAME_LEN]
    clean_desc = (description or "").strip()[:300] if isinstance(description, str) else ""
    pid = str(uuid.uuid4())
    now = _utc_now_iso()

    with _LOCK:
        conn = _ensure_db()
        conn.execute(
            """
            INSERT INTO projects (id, name, description, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?)
            """,
            (pid, clean_name, clean_desc, now, now),
        )
        conn.commit()
        row = conn.execute(
            "SELECT *, 0 AS session_count FROM projects WHERE id = ?",
            (pid,),
        ).fetchone()
        return _row_to_project_dict(row)


def update_project(
    project_id: str,
    *,
    name: str | object = _UNSET,
    description: str | object = _UNSET,
) -> dict[str, Any] | None:
    """Update a project's name or description. Returns None if not found."""
    pid = (project_id or "").strip()
    if not pid:
        return None
    with _LOCK:
        conn = _ensure_db()
        row = conn.execute("SELECT * FROM projects WHERE id = ?", (pid,)).fetchone()
        if row is None:
            return None

        new_name = row["name"]
        if name is not _UNSET:
            if not isinstance(name, str) or not name.strip():
                raise ValueError("Project name must be a non-empty string.")
            new_name = name.strip()[:MAX_PROJECT_NAME_LEN]

        new_desc = row["description"]
        if description is not _UNSET:
            if description is None:
                new_desc = ""
            elif isinstance(description, str):
                new_desc = description.strip()[:300]
            else:
                raise ValueError("Project description must be a string.")

        now = _utc_now_iso()
        conn.execute(
            "UPDATE projects SET name = ?, description = ?, updated_at = ? WHERE id = ?",
            (new_name, new_desc, now, pid),
        )
        conn.commit()
        updated = conn.execute(
            """
            SELECT p.*, COUNT(s.id) AS session_count
            FROM projects p
            LEFT JOIN sessions s ON s.project_id = p.id
            WHERE p.id = ?
            GROUP BY p.id
            """,
            (pid,),
        ).fetchone()
        return _row_to_project_dict(updated)


def delete_project(project_id: str) -> bool:
    """Delete a project (sessions remain unassigned). Returns True if deleted."""
    pid = (project_id or "").strip()
    if not pid:
        return False
    with _LOCK:
        conn = _ensure_db()
        cur = conn.execute("DELETE FROM projects WHERE id = ?", (pid,))
        conn.commit()
        return cur.rowcount > 0


def validate_chat_payload(payload: dict[str, Any]) -> tuple[bool, str | None, dict[str, Any]]:
    """Validate and normalize an incoming `/api/chat` payload.

    Returns `(is_valid, error_message, normalized_dict)` where `normalized_dict`
    contains `session_id`, `user_message`, `force_summary`, `style`, `rewind_to_turn`,
    and `project_id`.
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

    raw_pid = payload.get("projectId") if "projectId" in payload else payload.get("project_id")
    if raw_pid is not None and not isinstance(raw_pid, str):
        return False, "'projectId' must be a string.", {}
    if isinstance(raw_pid, str):
        if len(raw_pid) > MAX_SESSION_ID_LEN:
            return False, f"'projectId' must be at most {MAX_SESSION_ID_LEN} characters.", {}
        project_id = raw_pid.strip() or None
    else:
        project_id = None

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
            "project_id": project_id,
            "user_message": user_message,
            "force_summary": force_summary,
            "style": style,
            "rewind_to_turn": rewind_to_turn,
        },
    )
