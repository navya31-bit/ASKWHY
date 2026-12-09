"""Lightweight turn state machine for the AskWhy Socratic clarity coach."""

import json
import re
from pathlib import Path
from typing import Any, Callable

try:
    from .prompts import buildClarityBriefPrompt, buildQuestionPrompt, normalize_style
except ImportError:
    from prompts import buildClarityBriefPrompt, buildQuestionPrompt, normalize_style

__all__ = ["route_track", "process_turn"]

_CONFIG_PATH = Path(__file__).resolve().with_name("tracks.config.json")
_DEFAULT_TRACK = "General"
_DEFAULT_MAX_STEPS = 6

_LOW_CLARITY_PHRASES = (
    "idk",
    "i don't know",
    "i dont know",
    "not sure",
    "unsure",
    "maybe",
    "no idea",
    "hard to say",
    "it depends",
    "i guess",
    "not really",
)

_HIGH_CLARITY_SIGNALS = re.compile(
    r"\b(budget|deadline|timeline|month|months|week|weeks|year|years|salary|income|cost|"
    r"priority|priorities|constraint|constraints|prefer|must|cannot|can't|goal|need|want|"
    r"matter|matters|regret|risk|afford|save|spend|balance|focus|limit)\b"
)


def _is_high_clarity(user_message: str) -> bool:
    """Return True when `user_message` is a specific, multi-phrase answer with clear goals/constraints."""
    text = (user_message or "").strip()
    if not text:
        return False

    words = re.findall(r"[a-zA-Z0-9'$%]+", text)
    if len(words) <= 3:
        return False

    lower = text.lower()
    has_concrete_detail = bool(re.search(r"(\d+|[$%])", lower) or _HIGH_CLARITY_SIGNALS.search(lower))

    if len(words) < 10 and any(phrase in lower for phrase in _LOW_CLARITY_PHRASES) and not has_concrete_detail:
        return False

    has_multi_phrase = bool(
        re.search(r"[,.;:!?—-]", text[:-1])
        or re.search(r"\b(because|since|but|while|although|however|unless|though|and|or|so|if|vs|versus)\b", lower)
    )
    return len(words) >= 8 and has_multi_phrase and has_concrete_detail


def _load_tracks() -> list[dict[str, Any]]:
    """Load questioning track definitions from tracks.config.json."""
    data = json.loads(_CONFIG_PATH.read_text(encoding="utf-8"))
    return list(data.get("tracks", []))


def _get_track_config(track_name: str, tracks: list[dict[str, Any]]) -> dict[str, Any]:
    """Return the matching track config, falling back to General or the first track."""
    by_name = {track["name"]: track for track in tracks}
    if track_name in by_name:
        return by_name[track_name]
    if _DEFAULT_TRACK in by_name:
        return by_name[_DEFAULT_TRACK]
    return tracks[0]


def _get_dimension(track_config: dict[str, Any], step: int) -> dict[str, Any]:
    """Select the dimension matching `step`, clamped to available dimensions."""
    dimensions = track_config.get("dimensions", [])
    for dim in dimensions:
        if dim.get("step") == step:
            return dim
    index = max(0, min(step - 1, len(dimensions) - 1))
    return dimensions[index]


def route_track(user_message: str) -> str:
    """Match `user_message` (case-insensitive) to a track keyword, defaulting to General."""
    text = (user_message or "").strip().lower()
    if not text:
        return _DEFAULT_TRACK

    tracks = _load_tracks()
    best_track = _DEFAULT_TRACK
    best_score = 0

    for track in tracks:
        keywords = track.get("keywords", [])
        if not keywords:
            continue
        score = sum(
            1
            for kw in keywords
            if re.search(rf"\b{re.escape(kw.lower())}", text)
        )
        if score > best_score:
            best_score = score
            best_track = track["name"]

    return best_track


def _parse_clarity_brief(raw: Any) -> dict[str, Any] | None:
    """Parse and validate an LLM Clarity Brief response into the contract schema."""
    parsed: Any = raw
    if isinstance(raw, str):
        cleaned = raw.strip()
        fence_match = re.search(r"```(?:json)?\s*([\s\S]*?)\s*```", cleaned)
        if fence_match:
            cleaned = fence_match.group(1).strip()
        try:
            parsed = json.loads(cleaned)
        except json.JSONDecodeError:
            obj_match = re.search(r"\{[\s\S]*\}", cleaned)
            if not obj_match:
                return None
            try:
                parsed = json.loads(obj_match.group(0))
            except json.JSONDecodeError:
                return None

    if not isinstance(parsed, dict):
        return None

    goal = str(parsed.get("goal", "")).strip()
    tension = str(parsed.get("tension", "")).strip()
    raw_steps = parsed.get("nextSteps")
    if not goal or not tension or not isinstance(raw_steps, list):
        return None

    next_steps = [str(item).strip() for item in raw_steps if str(item).strip()]
    if not next_steps:
        return None

    return {
        "goal": goal,
        "tension": tension,
        "nextSteps": next_steps[:3],
    }


def _fallback_clarity_brief(track_name: str, user_message: str) -> dict[str, Any]:
    """Return a safe fallback Clarity Brief when the LLM is unavailable or fails."""
    topic = (user_message or "").strip()
    focus = f"your {track_name.lower()} decision" if not topic else f"\"{topic[:100]}\""
    return {
        "goal": f"Gain clear direction on {focus} without rushing into an unexamined choice.",
        "tension": "Balancing immediate constraints and certainty against longer-term priorities and growth.",
        "nextSteps": [
            "Write down the single constraint that feels truly non-negotiable right now.",
            "Identify one assumption you have not directly tested yet.",
            "Take one small, reversible action or conversation within the next 48 hours.",
        ],
    }


def _generate_question(
    prompt: str,
    fallback_question: str,
    llm_fn: Callable[[str], Any] | None,
) -> str:
    """Invoke `llm_fn` for a follow-up question, falling back cleanly on error."""
    if llm_fn is None:
        return fallback_question
    try:
        response = llm_fn(prompt)
        text = str(response or "").strip()
        return text or fallback_question
    except Exception:
        return fallback_question


def _generate_clarity_brief(
    prompt: str,
    track_name: str,
    user_message: str,
    llm_fn: Callable[[str], Any] | None,
) -> dict[str, Any]:
    """Invoke `llm_fn` for a Clarity Brief JSON dict, falling back cleanly on error."""
    if llm_fn is None:
        return _fallback_clarity_brief(track_name, user_message)
    try:
        raw = llm_fn(prompt)
        brief = _parse_clarity_brief(raw)
        return brief if brief is not None else _fallback_clarity_brief(track_name, user_message)
    except Exception:
        return _fallback_clarity_brief(track_name, user_message)


def process_turn(
    session_state: dict[str, Any],
    user_message: str,
    force_summary: bool = False,
    llm_fn: Callable[[str], Any] | None = None,
    style: str | None = None,
) -> dict[str, Any]:
    """Advance one conversation turn and return the CONTRACT.md response payload."""
    tracks = _load_tracks()
    history: list[dict[str, str]] = session_state.setdefault("history", [])

    if style is not None:
        resolved_style = normalize_style(style)
    else:
        resolved_style = normalize_style(session_state.get("style"))
    session_state["style"] = resolved_style

    if not session_state.get("track"):
        session_state["track"] = route_track(user_message)

    track_config = _get_track_config(session_state["track"], tracks)
    track_name = track_config["name"]
    session_state["track"] = track_name

    max_steps = int(track_config.get("maxSteps", _DEFAULT_MAX_STEPS))
    next_step = int(session_state.get("step", 0)) + 1

    is_high_clarity = _is_high_clarity(user_message)
    high_clarity_streak = int(session_state.get("highClarityStreak", 0))
    high_clarity_streak = high_clarity_streak + 1 if is_high_clarity else 0
    session_state["highClarityStreak"] = high_clarity_streak

    adaptive_complete = next_step >= 2 and high_clarity_streak >= 2
    is_complete = bool(
        force_summary
        or session_state.get("isComplete")
        or next_step > max_steps
        or adaptive_complete
    )
    effective_step = min(next_step, max_steps)
    dimension_cfg = _get_dimension(track_config, effective_step)

    prior_history = list(history)

    if is_complete:
        prompt = buildClarityBriefPrompt(
            track=track_name,
            history=prior_history,
            userMessage=user_message,
            style=resolved_style,
        )
        clarity_brief = _generate_clarity_brief(prompt, track_name, user_message, llm_fn)
        bot_message = "Here is your Clarity Brief based on what you shared."
        dimension_name = "Clarity Brief"
    else:
        prompt = buildQuestionPrompt(
            track=track_name,
            step=effective_step,
            maxSteps=max_steps,
            dimension=dimension_cfg["name"],
            dimensionGoal=dimension_cfg["goal"],
            history=prior_history,
            userMessage=user_message,
            style=resolved_style,
        )
        bot_message = _generate_question(prompt, dimension_cfg["fallbackQuestion"], llm_fn)
        clarity_brief = None
        dimension_name = dimension_cfg["name"]

    session_state["step"] = effective_step
    session_state["isComplete"] = is_complete
    history.append({"role": "user", "content": user_message})
    history.append({"role": "assistant", "content": bot_message})

    return {
        "track": track_name,
        "step": effective_step,
        "maxSteps": max_steps,
        "dimension": dimension_name,
        "isComplete": is_complete,
        "botMessage": bot_message,
        "clarityBrief": clarity_brief,
    }
