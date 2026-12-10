"""FastAPI application for the AskWhy Socratic clarity coach."""

import logging
import uuid
from typing import Any

from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from engine import process_turn, rewind_session
from server.llm import get_llm_fn
from server.sessions import (
    DEFAULT_STYLE,
    create_project,
    create_session,
    delete_project,
    delete_session,
    get_or_create_session,
    get_session_detail,
    list_projects,
    list_sessions,
    reset_session,
    save_session,
    update_project,
    update_session,
    validate_chat_payload,
)

logger = logging.getLogger(__name__)


class ComparisonOptionSchema(BaseModel):
    """Single option row in an option-vs-option comparison matrix."""

    option: str
    upside: str
    tradeOff: str
    bestWhen: str


class ClarityBriefSchema(BaseModel):
    """Structured Clarity Brief returned when a conversation completes."""

    goal: str
    tension: str
    nextSteps: list[str]
    comparison: list[ComparisonOptionSchema] = Field(default_factory=list)


class ChatResponseSchema(BaseModel):
    """CONTRACT.md response schema for `POST /api/chat`."""

    sessionId: str
    track: str
    step: int
    maxSteps: int
    dimension: str
    isComplete: bool
    botMessage: str
    clarityBrief: ClarityBriefSchema | None = None


class ProjectCreateSchema(BaseModel):
    """Request body for creating a project."""

    name: str
    description: str = ""


class ProjectUpdateSchema(BaseModel):
    """Request body for updating a project."""

    name: str | None = None
    description: str | None = None


class SessionCreateSchema(BaseModel):
    """Request body for explicitly creating a session."""

    sessionId: str | None = None
    projectId: str | None = None
    title: str | None = None


app = FastAPI(title="AskWhy API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/health")
def health() -> dict[str, str]:
    """Return service health status."""
    return {"status": "ok"}


@app.post("/api/chat", response_model=ChatResponseSchema)
async def chat(request: Request) -> ChatResponseSchema:
    """Process one AskWhy conversation turn and return the CONTRACT.md response."""
    try:
        payload = await request.json()
    except Exception as exc:
        raise HTTPException(status_code=400, detail="Invalid JSON request body.") from exc

    is_valid, error_message, normalized = validate_chat_payload(payload)
    if not is_valid:
        raise HTTPException(status_code=400, detail=error_message or "Invalid request payload.")

    session_id = normalized["session_id"]
    project_id = normalized["project_id"]
    if payload.get("reset") is True:
        session_id = session_id or str(uuid.uuid4())
        session_state = reset_session(session_id)
    else:
        session_id, session_state = get_or_create_session(session_id, project_id=project_id)

    if normalized["rewind_to_turn"] is not None:
        rewind_session(session_state, normalized["rewind_to_turn"])

    if normalized["style"] is not None:
        session_state["style"] = normalized["style"]
    else:
        session_state.setdefault("style", DEFAULT_STYLE)

    try:
        llm_fn = get_llm_fn()
    except Exception as exc:
        logger.warning("Failed to resolve LLM client; using fallback mode: %s", exc)
        llm_fn = None

    try:
        result = await run_in_threadpool(
            process_turn,
            session_state,
            normalized["user_message"],
            force_summary=normalized["force_summary"],
            llm_fn=llm_fn,
            style=session_state["style"],
        )
        save_session(
            session_id,
            session_state,
            project_id=project_id,
            turn_result=result,
        )
        return ChatResponseSchema.model_validate({"sessionId": session_id, **result})
    except HTTPException:
        raise
    except Exception as exc:
        logger.exception("Unhandled error while processing /api/chat turn.")
        raise HTTPException(
            status_code=500,
            detail="Unable to process chat turn right now.",
        ) from exc


# --- Projects CRUD ---


@app.get("/api/projects")
def api_list_projects() -> dict[str, Any]:
    """List all persisted projects with their session counts."""
    return {"projects": list_projects()}


@app.post("/api/projects", status_code=201)
def api_create_project(body: ProjectCreateSchema) -> dict[str, Any]:
    """Create a new project."""
    try:
        return create_project(body.name, body.description)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.patch("/api/projects/{project_id}")
def api_update_project(project_id: str, body: ProjectUpdateSchema) -> dict[str, Any]:
    """Rename or update a project."""
    kwargs: dict[str, Any] = {}
    if body.name is not None:
        kwargs["name"] = body.name
    if body.description is not None:
        kwargs["description"] = body.description
    if not kwargs:
        raise HTTPException(status_code=400, detail="No fields provided to update.")
    try:
        updated = update_project(project_id, **kwargs)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    if updated is None:
        raise HTTPException(status_code=404, detail="Project not found.")
    return updated


@app.delete("/api/projects/{project_id}")
def api_delete_project(project_id: str) -> dict[str, Any]:
    """Delete a project (keeping any chats as unassigned)."""
    if not delete_project(project_id):
        raise HTTPException(status_code=404, detail="Project not found.")
    return {"deleted": True, "id": project_id}


# --- Sessions / Chat History CRUD ---


@app.get("/api/sessions")
def api_list_sessions(
    projectId: str | None = Query(default=None),
    search: str | None = Query(default=None),
) -> dict[str, Any]:
    """List persisted chat sessions, optionally filtered by projectId or search query."""
    return {"sessions": list_sessions(project_id=projectId, search=search)}


@app.post("/api/sessions", status_code=201)
def api_create_session(body: SessionCreateSchema) -> dict[str, Any]:
    """Create a new empty persisted chat session."""
    try:
        return create_session(
            session_id=body.sessionId,
            project_id=body.projectId,
            title=body.title,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get("/api/sessions/{session_id}")
def api_get_session(session_id: str) -> dict[str, Any]:
    """Fetch a persisted session with its full message history and Clarity Brief."""
    detail = get_session_detail(session_id)
    if detail is None:
        raise HTTPException(status_code=404, detail="Session not found.")
    return detail


@app.patch("/api/sessions/{session_id}")
async def api_update_session(session_id: str, request: Request) -> dict[str, Any]:
    """Rename a session and/or move it into or out of a project."""
    try:
        payload = await request.json()
    except Exception as exc:
        raise HTTPException(status_code=400, detail="Invalid JSON request body.") from exc

    if not isinstance(payload, dict):
        raise HTTPException(status_code=400, detail="Payload must be a JSON object.")

    kwargs: dict[str, Any] = {}
    if "title" in payload:
        kwargs["title"] = payload["title"]
    if "projectId" in payload:
        kwargs["project_id"] = payload["projectId"]
    elif "project_id" in payload:
        kwargs["project_id"] = payload["project_id"]

    if not kwargs:
        raise HTTPException(status_code=400, detail="No fields provided to update.")

    try:
        updated = update_session(session_id, **kwargs)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    if updated is None:
        raise HTTPException(status_code=404, detail="Session not found.")
    return updated


@app.delete("/api/sessions/{session_id}")
def api_delete_session(session_id: str) -> dict[str, Any]:
    """Delete a persisted session and all of its messages."""
    if not delete_session(session_id):
        raise HTTPException(status_code=404, detail="Session not found.")
    return {"deleted": True, "id": session_id}
