"""FastAPI application for the AskWhy Socratic clarity coach."""

import logging
import uuid
from typing import Any

from fastapi import FastAPI, HTTPException, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from engine import process_turn, rewind_session
from server.llm import get_llm_fn
from server.sessions import DEFAULT_STYLE, get_or_create_session, reset_session, validate_chat_payload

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
    if payload.get("reset") is True:
        session_id = session_id or str(uuid.uuid4())
        session_state = reset_session(session_id)
    else:
        session_id, session_state = get_or_create_session(session_id)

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
        return ChatResponseSchema.model_validate({"sessionId": session_id, **result})
    except HTTPException:
        raise
    except Exception as exc:
        logger.exception("Unhandled error while processing /api/chat turn.")
        raise HTTPException(
            status_code=500,
            detail="Unable to process chat turn right now.",
        ) from exc
