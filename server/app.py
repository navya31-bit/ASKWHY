"""FastAPI application for the AskWhy Socratic clarity coach."""

import uuid
from typing import Any

from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware

from engine import process_turn
from server.llm import get_llm_fn
from server.sessions import get_or_create_session, reset_session, validate_chat_payload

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


@app.post("/api/chat")
async def chat(request: Request) -> dict[str, Any]:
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

    result = process_turn(
        session_state,
        normalized["user_message"],
        force_summary=normalized["force_summary"],
        llm_fn=get_llm_fn(),
    )
    return {"sessionId": session_id, **result}
