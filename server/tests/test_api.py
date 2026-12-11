"""Automated verification tests for the AskWhy FastAPI server."""

import json
import os
from pathlib import Path
import tempfile
import unittest
from types import SimpleNamespace
from unittest.mock import patch

from fastapi.testclient import TestClient

from engine.prompts import buildQuestionPrompt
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

    @classmethod
    def setUpClass(cls) -> None:
        cls._tmpdir = tempfile.TemporaryDirectory()
        cls._db_path = Path(cls._tmpdir.name) / "test_askwhy.db"
        sessions_module.set_db_path(cls._db_path)

    @classmethod
    def tearDownClass(cls) -> None:
        sessions_module.set_db_path(None)
        cls._tmpdir.cleanup()

    def setUp(self) -> None:
        sessions_module.clear_sessions()
        sessions_module.clear_projects()
        self.client = TestClient(app)

    def tearDown(self) -> None:
        sessions_module.clear_sessions()
        sessions_module.clear_projects()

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

    @patch.dict(os.environ, {"LLM_API_KEY": ""}, clear=False)
    def test_projects_and_sessions_crud_with_sqlite_persistence(self) -> None:
        # 1. Create two projects
        p1_resp = self.client.post("/api/projects", json={"name": "Career 2027", "description": "Job vs grad school"})
        self.assertEqual(p1_resp.status_code, 201)
        p1 = p1_resp.json()
        self.assertEqual(p1["name"], "Career 2027")
        self.assertEqual(p1["sessionCount"], 0)

        p2_resp = self.client.post("/api/projects", json={"name": "Semester Capstone"})
        self.assertEqual(p2_resp.status_code, 201)
        p2 = p2_resp.json()

        # 2. Start chats inside project 1 and unassigned
        c1 = self.client.post(
            "/api/chat",
            json={
                "sessionId": "proj-chat-1",
                "projectId": p1["id"],
                "userMessage": "I don't know whether to take a job or do my master's.",
            },
        )
        self.assertEqual(c1.status_code, 200)

        c2 = self.client.post(
            "/api/chat",
            json={
                "sessionId": "proj-chat-2",
                "projectId": p1["id"],
                "userMessage": "Should I negotiate equity or base salary?",
            },
        )
        self.assertEqual(c2.status_code, 200)
        c2_summary = self.client.post(
            "/api/chat",
            json={"sessionId": "proj-chat-2", "userMessage": "", "forceSummary": True},
        )
        self.assertEqual(c2_summary.status_code, 200)
        self.assertTrue(c2_summary.json()["isComplete"])

        c3 = self.client.post(
            "/api/chat",
            json={
                "sessionId": "unassigned-chat",
                "userMessage": "I feel burned out balancing college and side projects.",
            },
        )
        self.assertEqual(c3.status_code, 200)

        # 3. Verify project session counts & filtering
        projects_list = self.client.get("/api/projects").json()["projects"]
        counts = {item["id"]: item["sessionCount"] for item in projects_list}
        self.assertEqual(counts[p1["id"]], 2)
        self.assertEqual(counts[p2["id"]], 0)

        p1_sessions = self.client.get(f"/api/sessions?projectId={p1['id']}").json()["sessions"]
        self.assertEqual({s["id"] for s in p1_sessions}, {"proj-chat-1", "proj-chat-2"})

        unassigned = self.client.get("/api/sessions?projectId=__unassigned__").json()["sessions"]
        self.assertEqual([s["id"] for s in unassigned], ["unassigned-chat"])

        # 4. Rename project and rename/move session
        p1_upd = self.client.patch(f"/api/projects/{p1['id']}", json={"name": "Career Decisions"})
        self.assertEqual(p1_upd.status_code, 200)
        self.assertEqual(p1_upd.json()["name"], "Career Decisions")

        s_upd = self.client.patch(
            "/api/sessions/proj-chat-1",
            json={"title": "Job vs Master's Deep Dive", "projectId": p2["id"]},
        )
        self.assertEqual(s_upd.status_code, 200)
        self.assertEqual(s_upd.json()["title"], "Job vs Master's Deep Dive")
        self.assertEqual(s_upd.json()["projectId"], p2["id"])

        # 5. Simulate server restart by resetting SQLite connection + clearing in-memory cache
        sessions_module.set_db_path(self._db_path)

        # Verify persisted projects, sessions, messages, and clarityBrief survive restart
        all_sessions = self.client.get("/api/sessions").json()["sessions"]
        self.assertEqual(len(all_sessions), 3)

        detail_complete = self.client.get("/api/sessions/proj-chat-2").json()
        self.assertTrue(detail_complete["isComplete"])
        self.assertIsNotNone(detail_complete["clarityBrief"])
        self.assertGreaterEqual(len(detail_complete["messages"]), 4)

        detail_renamed = self.client.get("/api/sessions/proj-chat-1").json()
        self.assertEqual(detail_renamed["title"], "Job vs Master's Deep Dive")
        self.assertEqual(detail_renamed["projectId"], p2["id"])

        # Continuing a hydrated session after restart advances from step 1 -> step 2
        cont = self.client.post(
            "/api/chat",
            json={
                "sessionId": "proj-chat-1",
                "userMessage": "Maybe I want more time to decide.",
            },
        )
        self.assertEqual(cont.status_code, 200)
        self.assertEqual(cont.json()["step"], 2)

        # 6. Delete a project (chats become unassigned) and delete a session
        del_proj = self.client.delete(f"/api/projects/{p2['id']}")
        self.assertEqual(del_proj.status_code, 200)
        after_proj_del = self.client.get("/api/sessions/proj-chat-1").json()
        self.assertIsNone(after_proj_del["projectId"])

        del_sess = self.client.delete("/api/sessions/unassigned-chat")
        self.assertEqual(del_sess.status_code, 200)
        self.assertEqual(self.client.get("/api/sessions/unassigned-chat").status_code, 404)

    def test_question_prompt_encourages_warm_non_repetitive_followups(self) -> None:
        prompt = buildQuestionPrompt(
            track="Career Decision",
            step=2,
            maxSteps=6,
            dimension="Core Trade-offs",
            dimensionGoal="Identify what feels hardest to sacrifice.",
            history=[
                {"role": "user", "content": "I am torn between a job offer and a master's degree."},
                {"role": "assistant", "content": "What deadline or constraint feels hardest to ignore right now?"},
            ],
            userMessage="I have to reply to the job offer by Friday, and I feel anxious about losing income.",
            style="warm_friend",
        )
        self.assertIn("NEVER repeat", prompt)
        self.assertIn("warm", prompt.lower())
        self.assertIn("Friday", prompt)

    @patch.dict(os.environ, {"LLM_API_KEY": ""}, clear=False)
    def test_topic_aware_fallback_adapts_to_user_topic_without_repetition(self) -> None:
        sid = "trip-spot-fallback"
        r1 = self.client.post(
            "/api/chat",
            json={
                "sessionId": sid,
                "userMessage": "I'm choosing a trip spot between Goa or Pondicherry for December.",
            },
        )
        self.assertEqual(r1.status_code, 200)
        q1 = r1.json()["botMessage"]
        self.assertTrue("Goa" in q1 and "Pondicherry" in q1)

        r2 = self.client.post(
            "/api/chat",
            json={
                "sessionId": sid,
                "userMessage": "maybe",
            },
        )
        self.assertEqual(r2.status_code, 200)
        q2 = r2.json()["botMessage"]
        self.assertNotEqual(q1, q2)
        self.assertTrue("Goa" in q2 and "Pondicherry" in q2)

    def test_llm_recovers_from_retired_model_404_and_logs_warning(self) -> None:
        calls: list[str] = []

        class RetiredThenWorkingModels:
            def generate_content(self, model: str, contents: str):
                calls.append(model)
                if model == "gemini-2.5-flash-lite":
                    raise RuntimeError("404 NOT_FOUND. This model models/gemini-2.5-flash-lite is no longer available.")
                return SimpleNamespace(text="What kind of trip vibe sounds best to you right now?")

        fake_genai = SimpleNamespace(
            Client=lambda api_key, **kwargs: SimpleNamespace(models=RetiredThenWorkingModels())
        )

        with (
            patch.dict(
                os.environ,
                {"LLM_API_KEY": "fake-live-key", "LLM_MODEL": "gemini-2.5-flash-lite"},
                clear=False,
            ),
            patch.object(llm_module, "genai", fake_genai),
            self.assertLogs(llm_module.logger, level="WARNING") as captured_logs,
        ):
            fn = llm_module.get_llm_fn()
            self.assertIsNotNone(fn)
            reply = fn("hello")
            self.assertEqual(reply, "What kind of trip vibe sounds best to you right now?")

        self.assertEqual(calls, ["gemini-2.5-flash-lite", "gemini-3.5-flash-lite"])
        self.assertTrue(any("404" in msg for msg in captured_logs.output))


if __name__ == "__main__":
    unittest.main()
