"""LLM client factory for AskWhy using Google GenAI and environment config."""

import os
from typing import Callable

from dotenv import load_dotenv

try:
    from google import genai
except ImportError:  # pragma: no cover
    genai = None  # type: ignore[assignment]

load_dotenv()

__all__ = ["get_llm_fn"]

_PLACEHOLDER_API_KEY = "your_api_key_here"
_DEFAULT_MODEL = "gemini-2.5-flash"


def get_llm_fn() -> Callable[[str], str] | None:
    """Return a prompt-to-text LLM callable, or None if no valid API key is set."""
    api_key = (os.getenv("LLM_API_KEY") or "").strip()
    if not api_key or api_key == _PLACEHOLDER_API_KEY:
        return None

    if genai is None:
        raise ImportError("google-genai is required when LLM_API_KEY is configured.")

    model = (os.getenv("LLM_MODEL") or "").strip() or _DEFAULT_MODEL
    client = genai.Client(api_key=api_key)

    def llm_fn(prompt: str) -> str:
        response = client.models.generate_content(model=model, contents=prompt)
        return (response.text or "").strip()

    return llm_fn
