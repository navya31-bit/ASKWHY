"""Automated verification tests for the AskWhy FastAPI server."""

import json
import os
import unittest
from types import SimpleNamespace
from unittest.mock import patch

from fastapi.testclient import TestClient

from server import llm as llm_module
from server import sessions as sessions_module
from server.app import app

CONTRACT_KEYS = {
    "sessionId",
    "track",
    "step",
    "maxSteps",
    "dimension",
    "isComplete",
    "botMessage",
    "clarityBrief",
}


class AskWhyServerTests(unittest.TestCase):
    """Verify validation, session cap, forceSummary, schema, CORS, and resilience."""

    def setUp(self) -> None:
        sessions_module.clear_sessions()
        self.client = TestClient(app)

    def tearDown(self) -> None:
        sessions_module.clear_sessions()

    def _assert_contract_response(self, data: dict, *, expected_complete: bool) -> None:
        self.assertEqual(set(data.keys()), CONTRACT_KEYS)
        self.assertIsInstance(data["sessionId"], str)
        self.assertTrue(data["sessionId"])
        self.assertIsInstance(data["track"], str)
        self.assertTrue(data["track"])
        self.assertIsInstance(data["step"], int)
        self.assertIsInstance(data["maxSteps"], int)
        self.assertGreaterEqual(data["step"], 1)
        self.assertLessEqual(data["step"], data["maxSteps"])
        self.assertIsInstance(data["dimension"], str)
        self.assertTrue(data["dimension"])
        self.assertIs(data["isComplete"], expected_complete)
        self.assertIsInstance(data["botMessage"], str)
        self.assertTrue(data["botMessage"])

        if expected_complete:
            brief = data["clarityBrief"]
            self.assertIsInstance(brief, dict)
            self.assertEqual(set(brief.keys()), {"goal", "tension", "nextSteps", "comparison"})
            self.assertIsInstance(brief["goal"], str)
            self.assertTrue(brief["goal"])
            self.assertIsInstance(brief["tension"], str)
            self.assertTrue(brief["tension"])
            self.assertIsInstance(brief["nextSteps"], list)
            self.assertGreaterEqual(len(brief["nextSteps"]), 1)
            for item in brief["nextSteps"]:
                self.assertIsInstance(item, str)
                self.assertTrue(item)
            self.assertIsInstance(brief["comparison"], list)
            for row in brief["comparison"]:
                self.assertIsInstance(row, dict)
                self.assertEqual(set(row.keys()), {"option", "upside", "tradeOff", "bestWhen"})
                for val in row.values():
                    self.assertIsInstance(val, str)
                    self.assertTrue(val)
        else:
            self.assertIsNone(data["clarityBrief"])

    def test_health_endpoint(self) -> None:
        response = self.client.get("/health")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"status": "ok"})

    @patch.dict(os.environ, {"LLM_API_KEY": ""}, clear=False)
    def test_multiturn_conversation_and_session_persistence(self) -> None:
        # Turn 1 (no sessionId -> server generates one)
        r1 = self.client.post(
            "/api/chat",
            json={
                "userMessage": "I don't know whether to take a job or do my master's.",
                "forceSummary": False,
            },
        )
        self.assertEqual(r1.status_code, 200)
        d1 = r1.json()
        self._assert_contract_response(d1, expected_complete=False)
        self.assertEqual(d1["track"], "Career Decision")
        self.assertEqual(d1["step"], 1)
        self.assertEqual(d1["maxSteps"], 6)
        sid = d1["sessionId"]

        # Turn 2: first high-clarity answer keeps probing and preserves sessionId
        r2 = self.client.post(
            "/api/chat",
            json={
                "sessionId": sid,
                "userMessage": "Immediate income matters, but I want deeper AI specialization.",
                "forceSummary": False,
            },
        )
        self.assertEqual(r2.status_code, 200)
        d2 = r2.json()
        self._assert_contract_response(d2, expected_complete=False)
        self.assertEqual(d2["sessionId"], sid)
        self.assertEqual(d2["track"], "Career Decision")
        self.assertEqual(d2["step"], 2)

        # Turn 3: second consecutive high-clarity answer triggers early Clarity Brief before maxSteps
        r3 = self.client.post(
            "/api/chat",
            json={
                "sessionId": sid,
                "userMessage": "I might regret skipping grad school if I get stuck in generic work.",
                "forceSummary": False,
            },
        )
        self.assertEqual(r3.status_code, 200)
        d3 = r3.json()
        self._assert_contract_response(d3, expected_complete=True)
        self.assertEqual(d3["sessionId"], sid)
        self.assertEqual(d3["track"], "Career Decision")
        self.assertEqual(d3["step"], 3)
        self.assertLess(d3["step"], d3["maxSteps"])
        self.assertEqual(d3["dimension"], "Clarity Brief")
        self.assertGreaterEqual(len(d3["clarityBrief"]["comparison"]), 2)

    @patch.dict(os.environ, {"LLM_API_KEY": ""}, clear=False)
    def test_vague_replies_continue_questions_instead_of_ending_early(self) -> None:
        vague_replies = [
            "idk",
            "maybe",
            "not sure",
            "hard to say",
            "it depends",
            "not really",
        ]
        sid = "vague-depth-session"
        for expected_step, reply in enumerate(vague_replies, start=1):
            resp = self.client.post(
                "/api/chat",
                json={"sessionId": sid, "userMessage": reply, "forceSummary": False},
            )
            self.assertEqual(resp.status_code, 200)
            data = resp.json()
            self._assert_contract_response(data, expected_complete=False)
            self.assertEqual(data["sessionId"], sid)
            self.assertEqual(data["step"], expected_step)
            self.assertEqual(data["maxSteps"], 6)

        # Turn 7 exceeds maxSteps (6) and transitions to the Clarity Brief
        r7 = self.client.post(
            "/api/chat",
            json={"sessionId": sid, "userMessage": "still unsure", "forceSummary": False},
        )
        self.assertEqual(r7.status_code, 200)
        d7 = r7.json()
        self._assert_contract_response(d7, expected_complete=True)
        self.assertEqual(d7["step"], 6)
        self.assertEqual(d7["dimension"], "Clarity Brief")

    @patch.dict(os.environ, {"LLM_API_KEY": ""}, clear=False)
    def test_early_force_summary_empty_and_trigger_phrase_fallback_mode(self) -> None:
        # Case A: empty userMessage with forceSummary: true after 1 turn
        r1 = self.client.post(
            "/api/chat",
            json={"sessionId": "force-empty", "userMessage": "Should I launch my side project now?"},
        )
        self.assertEqual(r1.status_code, 200)
        r2 = self.client.post(
            "/api/chat",
            json={"sessionId": "force-empty", "userMessage": "", "forceSummary": True},
        )
        self.assertEqual(r2.status_code, 200)
        d2 = r2.json()
        self._assert_contract_response(d2, expected_complete=True)
        self.assertEqual(d2["track"], "Goal/Project Planning")
        self.assertEqual(d2["clarityBrief"]["comparison"], [])

        # Case B: trigger phrase should not pollute Clarity Brief goal
        trigger = "Summarize what we have so far."
        r3 = self.client.post(
            "/api/chat",
            json={"sessionId": "force-trigger", "userMessage": "I am weighing a job offer vs startup."},
        )
        self.assertEqual(r3.status_code, 200)
        r4 = self.client.post(
            "/api/chat",
            json={"sessionId": "force-trigger", "userMessage": trigger, "forceSummary": True},
        )
        self.assertEqual(r4.status_code, 200)
        d4 = r4.json()
        self._assert_contract_response(d4, expected_complete=True)
        self.assertNotIn("Summarize what we have so far", d4["clarityBrief"]["goal"])

    def test_force_summary_passes_prior_history_without_trigger_to_llm(self) -> None:
        captured_prompts: list[str] = []

        class FakeModels:
            def generate_content(self, model: str, contents: str):
                captured_prompts.append(contents)
                if "Return ONLY valid JSON" in contents:
                    return SimpleNamespace(
                        text=json.dumps(
                            {
                                "goal": "Decide between a full-time job offer and pursuing a master's degree.",
                                "tension": "Balancing near-term salary stability against deeper academic specialization.",
                                "nextSteps": [
                                    "List your financial runway for two years of grad school.",
                                    "Ask the hiring manager about internal ML rotation options.",
                                    "Speak with one recent alumnus from your target program.",
                                ],
                            }
                        )
                    )
                return SimpleNamespace(text="What timeline constraint matters most right now?")

        fake_genai = SimpleNamespace(Client=lambda api_key, **kwargs: SimpleNamespace(models=FakeModels()))

        with (
            patch.dict(os.environ, {"LLM_API_KEY": "fake-live-key", "LLM_MODEL": "gemini-2.5-flash"}, clear=False),
            patch.object(llm_module, "genai", fake_genai),
        ):
            r1 = self.client.post(
                "/api/chat",
                json={
                    "sessionId": "llm-force",
                    "userMessage": "I don't know whether to take a job or do my master's.",
                },
            )
            self.assertEqual(r1.status_code, 200)
            self._assert_contract_response(r1.json(), expected_complete=False)

            r2 = self.client.post(
                "/api/chat",
                json={
                    "sessionId": "llm-force",
                    "userMessage": "Summarize what we have so far.",
                    "forceSummary": True,
                },
            )
            self.assertEqual(r2.status_code, 200)
            d2 = r2.json()
            self._assert_contract_response(d2, expected_complete=True)
            self.assertEqual(len(captured_prompts), 2)
            brief_prompt = captured_prompts[1]
            self.assertIn("take a job or do my master's", brief_prompt)
            self.assertNotIn("Summarize what we have so far", brief_prompt)

    @patch.dict(os.environ, {"LLM_API_KEY": ""}, clear=False)
    def test_validation_edge_cases_and_short_inputs(self) -> None:
        # Empty / whitespace userMessage when forceSummary is false -> 400 JSON
        for bad_msg in ("", "   \n\t  "):
            resp = self.client.post("/api/chat", json={"userMessage": bad_msg, "forceSummary": False})
            self.assertEqual(resp.status_code, 400)
            self.assertIn("detail", resp.json())

        # userMessage > 4,000 chars -> 400 JSON
        resp_long_msg = self.client.post(
            "/api/chat",
            json={"userMessage": "x" * 4001, "forceSummary": False},
        )
        self.assertEqual(resp_long_msg.status_code, 400)
        self.assertIn("4000", resp_long_msg.json()["detail"])

        # userMessage == 4,000 chars -> 200 OK
        resp_max_msg = self.client.post(
            "/api/chat",
            json={"userMessage": "x" * 4000, "forceSummary": False},
        )
        self.assertEqual(resp_max_msg.status_code, 200)
        self._assert_contract_response(resp_max_msg.json(), expected_complete=False)

        # sessionId > 128 chars -> 400 JSON
        resp_long_sid = self.client.post(
            "/api/chat",
            json={"sessionId": "s" * 129, "userMessage": "hello"},
        )
        self.assertEqual(resp_long_sid.status_code, 400)
        self.assertIn("128", resp_long_sid.json()["detail"])

        # sessionId == 128 chars -> 200 OK
        resp_max_sid = self.client.post(
            "/api/chat",
            json={"sessionId": "s" * 128, "userMessage": "hello"},
        )
        self.assertEqual(resp_max_sid.status_code, 200)
        self.assertEqual(resp_max_sid.json()["sessionId"], "s" * 128)

        # Invalid JSON body -> 400 JSON
        resp_bad_json = self.client.post(
            "/api/chat",
            content="{not-json",
            headers={"Content-Type": "application/json"},
        )
        self.assertEqual(resp_bad_json.status_code, 400)
        self.assertIn("detail", resp_bad_json.json())

        # Short / ambiguous replies pass cleanly
        for short_reply in ("idk", "maybe"):
            resp_short = self.client.post("/api/chat", json={"userMessage": short_reply})
            self.assertEqual(resp_short.status_code, 200)
            data = resp_short.json()
            self._assert_contract_response(data, expected_complete=False)
            self.assertEqual(data["track"], "General")

    def test_cors_preflight_from_localhost_5173(self) -> None:
        response = self.client.options(
            "/api/chat",
            headers={
                "Origin": "http://localhost:5173",
                "Access-Control-Request-Method": "POST",
                "Access-Control-Request-Headers": "content-type",
            },
        )
        self.assertEqual(response.status_code, 200)
        allow_origin = response.headers.get("access-control-allow-origin")
        self.assertIn(allow_origin, {"*", "http://localhost:5173"})

    def test_session_store_evicts_oldest_above_cap(self) -> None:
        total = sessions_module.MAX_SESSIONS + 5
        for idx in range(total):
            _, state = sessions_module.get_or_create_session(f"sess-{idx}")
            state["marker"] = f"m-{idx}"

        self.assertEqual(sessions_module.get_session_count(), sessions_module.MAX_SESSIONS)
        # Most recent session should still be retained
        _, state_latest = sessions_module.get_or_create_session(f"sess-{total - 1}")
        self.assertEqual(state_latest.get("marker"), f"m-{total - 1}")
        # Oldest session (sess-0) should have been evicted
        _, state_evicted = sessions_module.get_or_create_session("sess-0")
        self.assertEqual(state_evicted, {"history": []})

    def test_gemini_timeout_and_api_errors_degrade_to_fallback(self) -> None:
        class FailingModels:
            def generate_content(self, model: str, contents: str):
                raise TimeoutError("Gemini API timed out")

        fake_genai = SimpleNamespace(Client=lambda api_key, **kwargs: SimpleNamespace(models=FailingModels()))

        with (
            patch.dict(os.environ, {"LLM_API_KEY": "fake-live-key"}, clear=False),
            patch.object(llm_module, "genai", fake_genai),
        ):
            r_turn = self.client.post(
                "/api/chat",
                json={"sessionId": "timeout-test", "userMessage": "Should I switch jobs?"},
            )
            self.assertEqual(r_turn.status_code, 200)
            self._assert_contract_response(r_turn.json(), expected_complete=False)

            r_brief = self.client.post(
                "/api/chat",
                json={"sessionId": "timeout-test", "userMessage": "", "forceSummary": True},
            )
            self.assertEqual(r_brief.status_code, 200)
            self._assert_contract_response(r_brief.json(), expected_complete=True)

        # Missing google-genai package also degrades cleanly instead of raising ImportError
        with (
            patch.dict(os.environ, {"LLM_API_KEY": "fake-live-key"}, clear=False),
            patch.object(llm_module, "genai", None),
        ):
            self.assertIsNone(llm_module.get_llm_fn())

    @patch.dict(os.environ, {"LLM_API_KEY": ""}, clear=False)
    def test_rewind_to_turn_edits_earlier_answer_and_recomputes(self) -> None:
        sid = "rewind-session"
        r1 = self.client.post(
            "/api/chat",
            json={"sessionId": sid, "userMessage": "I don't know whether to take a job or do my master's."},
        )
        self.assertEqual(r1.status_code, 200)
        self.assertEqual(r1.json()["step"], 1)

        r2 = self.client.post(
            "/api/chat",
            json={"sessionId": sid, "userMessage": "Immediate income matters, but I want deeper AI specialization."},
        )
        self.assertEqual(r2.status_code, 200)
        self.assertEqual(r2.json()["step"], 2)

        r3 = self.client.post(
            "/api/chat",
            json={"sessionId": sid, "userMessage": "I might regret skipping grad school if I get stuck in generic work."},
        )
        self.assertEqual(r3.status_code, 200)
        self.assertTrue(r3.json()["isComplete"])

        # Rewind back to turn_index=1 (2nd user turn) with a low-clarity edit -> resets isComplete and continues from step 2
        r_rewind = self.client.post(
            "/api/chat",
            json={"sessionId": sid, "userMessage": "not sure", "rewindToTurn": 1, "style": "direct_crisp"},
        )
        self.assertEqual(r_rewind.status_code, 200)
        d_rewind = r_rewind.json()
        self._assert_contract_response(d_rewind, expected_complete=False)
        self.assertEqual(d_rewind["step"], 2)
        self.assertEqual(d_rewind["track"], "Career Decision")

        _, state = sessions_module.get_or_create_session(sid)
        self.assertEqual(len(state["history"]), 4)
        self.assertEqual(state["history"][2]["content"], "not sure")
        self.assertEqual(state["style"], "direct_crisp")

        # Invalid rewindToTurn -> 400 JSON
        r_bad = self.client.post(
            "/api/chat",
            json={"sessionId": sid, "userMessage": "hello", "rewindToTurn": -1},
        )
        self.assertEqual(r_bad.status_code, 400)
        self.assertIn("detail", r_bad.json())


if __name__ == "__main__":
    unittest.main()
