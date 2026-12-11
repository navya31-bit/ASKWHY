"""LLM client factory for AskWhy using Google GenAI and environment config."""

import logging
import os
from pathlib import Path
import sys
from typing import Any, Callable

from dotenv import load_dotenv

try:
    from google import genai
    from google.genai import types as genai_types
except ImportError:  # pragma: no cover
    genai = None  # type: ignore[assignment]
    genai_types = None  # type: ignore[assignment]

_ENV_PATH = Path(__file__).resolve().parent.parent / ".env"
load_dotenv(dotenv_path=_ENV_PATH, override=False)

__all__ = ["get_llm_fn"]

logger = logging.getLogger(__name__)
if not logger.handlers:
    _handler = logging.StreamHandler(sys.stderr)
    _handler.setFormatter(logging.Formatter("%(levelname)s [%(name)s] %(message)s"))
    logger.addHandler(_handler)
    logger.setLevel(logging.INFO)
    logger.propagate = False

_PLACEHOLDER_API_KEY = "your_api_key_here"
_DEFAULT_MODEL = "gemini-3.5-flash-lite"
_DEFAULT_TIMEOUT_MS = 30000


def _is_model_unavailable_error(exc: Exception) -> bool:
    """Return True when Gemini rejects a model name as 404/not-found/retired."""
    msg = str(exc).lower()
    return (
        "404" in msg
        or "not_found" in msg
        or "not found" in msg
        or "no longer available" in msg
    )


def _resolve_timeout_ms() -> int:
    """Resolve the Gemini HTTP timeout in milliseconds from environment config."""
    raw_ms = (os.getenv("LLM_TIMEOUT_MS") or "").strip()
    if raw_ms:
        try:
            return max(1000, int(raw_ms))
        except ValueError:
            logger.warning("Invalid LLM_TIMEOUT_MS=%r; using default %dms.", raw_ms, _DEFAULT_TIMEOUT_MS)

    raw_seconds = (os.getenv("LLM_TIMEOUT_SECONDS") or "").strip()
    if raw_seconds:
        try:
            return max(1000, int(float(raw_seconds) * 1000))
        except ValueError:
            logger.warning(
                "Invalid LLM_TIMEOUT_SECONDS=%r; using default %dms.",
                raw_seconds,
                _DEFAULT_TIMEOUT_MS,
            )

    return _DEFAULT_TIMEOUT_MS


def _create_client(api_key: str, timeout_ms: int) -> Any | None:
    """Create a Google GenAI client with timeout options, degrading gracefully on error."""
    if genai is None:
        logger.warning("google-genai is unavailable; falling back to offline mode.")
        return None

    if genai_types is not None and hasattr(genai_types, "HttpOptions"):
        try:
            return genai.Client(
                api_key=api_key,
                http_options=genai_types.HttpOptions(timeout=timeout_ms),
            )
        except TypeError:
            # Allow simple test doubles whose Client(api_key=...) omits http_options.
            pass
        except Exception as exc:
            logger.error("Failed to initialize Gemini client; falling back to offline mode: %s", exc)
            return None

    try:
        return genai.Client(api_key=api_key)
    except Exception as exc:
        logger.error("Failed to initialize Gemini client; falling back to offline mode: %s", exc)
        return None


def get_llm_fn() -> Callable[[str], str] | None:
    """Return a prompt-to-text LLM callable, or None if no valid API key is set."""
    if _ENV_PATH.exists():
        load_dotenv(dotenv_path=_ENV_PATH, override=False)

    api_key = (os.getenv("LLM_API_KEY") or "").strip()
    if not api_key or api_key == _PLACEHOLDER_API_KEY:
        logger.info("LLM_API_KEY is not configured; using offline fallback mode.")
        return None

    active_model = (os.getenv("LLM_MODEL") or "").strip() or _DEFAULT_MODEL
    timeout_ms = _resolve_timeout_ms()
    client = _create_client(api_key, timeout_ms)
    if client is None:
        return None

    def llm_fn(prompt: str) -> str:
        nonlocal active_model
        try:
            response = client.models.generate_content(model=active_model, contents=prompt)
            text = (getattr(response, "text", None) or "").strip()
            if not text:
                logger.warning("Gemini returned an empty response for model=%s.", active_model)
            return text
        except Exception as exc:
            if active_model != _DEFAULT_MODEL and _is_model_unavailable_error(exc):
                logger.warning(
                    "Configured LLM_MODEL=%r is unavailable (%s). Retrying with %r.",
                    active_model,
                    exc,
                    _DEFAULT_MODEL,
                )
                active_model = _DEFAULT_MODEL
                try:
                    response = client.models.generate_content(model=active_model, contents=prompt)
                    text = (getattr(response, "text", None) or "").strip()
                    if not text:
                        logger.warning("Gemini returned an empty response for model=%s.", active_model)
                    return text
                except Exception as retry_exc:
                    logger.error(
                        "Gemini API request failed with fallback model %r: %s",
                        active_model,
                        retry_exc,
                    )
                    return ""

            logger.error(
                "Gemini API request failed (model=%s); falling back to offline response: %s",
                active_model,
                exc,
            )
            return ""

    return llm_fn
