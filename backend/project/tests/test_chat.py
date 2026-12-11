"""Roadmap Idea 5 -- the research assistant.

Covers the read-only tools (what a session may read, curated-only file
reads, path traversal, what is remembered for citation checks), the
citation checker (unseen records/artifacts/paths dropped, uncited steps
flagged, AI suggestions kept apart), POST /api/assist/chat (gate, streamed
NDJSON events, the tool loop against a fake Claude, refunds, per
conversation token cap, usage logged as counts only) and the admin
cost dashboard GET /api/admin/chat-usage.
"""
import json
import os
import unittest
from types import SimpleNamespace
from unittest import mock

from project import chat
from project import chat_tools
from project.models import AssistUsage, ChatUsage
from project.paperdao import Paper
from project.tests.test_discovery import make_paper, reset_caches
from project.tests.test_permissions import PermissionTestBase

BEDROCK_ENV = {"QRESP_AI_PROVIDER": "bedrock", "QRESP_AI_ENABLED": "1"}
CONVERSATION = "conv-test-0001"


def text_block(text):
    return SimpleNamespace(type="text", text=text)


def tool_block(ident, name, args):
    return SimpleNamespace(type="tool_use", id=ident, name=name, input=args)


def response(blocks, stop, tokens=(100, 20)):
    return SimpleNamespace(content=blocks, stop_reason=stop,
                           usage=SimpleNamespace(input_tokens=tokens[0], output_tokens=tokens[1]))


class FakeClient(object):
    """Stands in for AnthropicBedrock: returns the scripted responses in order
    and keeps a deep copy of every request."""

    def __init__(self, responses):
        self.responses = list(responses)
        self.requests = []
        self.messages = self

    def create(self, **request):
        self.requests.append(json.loads(json.dumps(request, default=str)))
        item = self.responses.pop(0)
        if isinstance(item, Exception):
            raise item
        return item


def events_of(resp):
    return [json.loads(line) for line in resp.text.splitlines() if line.strip()]


class ChatBase(PermissionTestBase):
    def setUp(self):
        super().setUp()
        Paper.drop_collection()
        ChatUsage.drop_collection()
        AssistUsage.drop_collection()
        reset_caches()
        self.env = mock.patch.dict(os.environ, BEDROCK_ENV)
        self.env.start()
        for key in [k for k in os.environ if k.startswith("QRESP_GEMINI_")]:
            os.environ.pop(key)
        self.public = make_paper("Configuration coordinate diagrams for defects in diamond",
                                 {"materials": ["diamond"], "methods": ["DFT"]})
        self.other = make_paper("GW band gaps of oxides", {"materials": ["MgO"], "methods": ["GW"]})
        self.private = make_paper("Private phonon study", is_private=True, owner_email="owner@example.com")
        self.hidden = make_paper("Deactivated phonon study", is_active=False)

    def tearDown(self):
        self.env.stop()
        reset_caches()
        Paper.drop_collection()
        ChatUsage.drop_collection()
        AssistUsage.drop_collection()
        super().tearDown()

    def post(self, body, client=None):
        headers = {"X-CSRF-Token": getattr(self, "csrf", "")}
        with mock.patch("project.ai_bedrock._client", return_value=client or FakeClient([])):
            return self.client.post("/api/assist/chat", json=body, headers=headers)

    def body(self, **extra):
        out = {"consent": True, "message": "How do I compute an effective phonon frequency?",
               "conversation_id": CONVERSATION}
        out.update(extra)
        return out


# ---- tools --------------------------------------------------------------------

class TestTools(ChatBase):
    def user(self, email):
        return {"email": email}

    def test_session_reads_public_and_only_opted_in_private(self):
        stranger = chat_tools.Session(self.user("someone@example.com"), include_private=True)
        stranger.paper(self.public)
        for hidden in (self.private, self.hidden):
            with self.assertRaises(chat_tools.ToolError):
                stranger.paper(hidden)
        owner_default = chat_tools.Session(self.user("owner@example.com"))
        with self.assertRaises(chat_tools.ToolError):
            owner_default.paper(self.private)
        owner = chat_tools.Session(self.user("owner@example.com"), include_private=True)
        self.assertEqual("Private phonon study", owner.paper(self.private)["reference"]["title"])
        with self.assertRaises(chat_tools.ToolError):
            owner.paper("not-an-id")

    def test_get_record_lists_artifacts_and_remembers_them(self):
        session = chat_tools.Session(None)
        card = chat_tools.get_record(session, self.public)
        self.assertEqual(["c0"], [f["artifact_id"] for f in card["figures"]])
        self.assertIn("scripts/fileA.py", card["scripts"][0]["files"])
        seen = session.seen[self.public]
        self.assertIn("s0", seen["artifacts"])
        self.assertIn("scripts/fileA.py", seen["paths"])
        self.assertNotIn("curator@example.com", json.dumps(card))

    def test_provenance_walks_the_workflow(self):
        session = chat_tools.Session(None)
        graph = chat_tools.get_provenance_graph(session, self.public, "c0")
        upstream = [n["artifact_id"] for n in graph["upstream"]]
        for ident in ("d0", "s0", "t0"):
            self.assertIn(ident, upstream)
        self.assertEqual([], graph["downstream"])
        result, is_error = chat_tools.run_tool(session, "get_provenance_graph",
                                               {"record_id": self.public, "artifact_id": "c9"})
        self.assertTrue(is_error)

    def test_search_records_finds_by_problem(self):
        session = chat_tools.Session(None)
        result = chat_tools.search_records(session, "configuration coordinate diagram defects")
        ids = [r["record_id"] for r in result["records"]]
        self.assertEqual(self.public, ids[0])
        self.assertNotIn(self.private, ids)
        self.assertNotIn(self.hidden, ids)

    def test_read_script_only_reads_curated_text_files(self):
        session = chat_tools.Session(None)
        with mock.patch("project.curation._fetch_text_sized", return_value=("import numpy\n", False)) as fetch:
            result = chat_tools.read_script(session, self.public, "scripts/fileA.py")
            self.assertEqual("import numpy\n", result["text"])
            self.assertEqual("https://notebook.rcc.uchicago.edu/files/paper/scripts/fileA.py",
                             fetch.call_args[0][0])
            for path in ("../secret.py", "scripts/../../x.py", "/etc/passwd", "notes/private.txt",
                         "charts/figure1/figure1.jpg", "http://evil/x.py"):
                result, is_error = chat_tools.run_tool(session, "read_script",
                                                       {"record_id": self.public, "path": path})
                self.assertTrue(is_error, path)
            self.assertEqual(1, fetch.call_count)
        self.assertIn("scripts/fileA.py", session.seen[self.public]["paths"])

    def test_unknown_tool_and_bad_arguments_are_errors_not_crashes(self):
        session = chat_tools.Session(None)
        self.assertTrue(chat_tools.run_tool(session, "run_shell", {"cmd": "ls"})[1])
        self.assertTrue(chat_tools.run_tool(session, "get_record", None)[1])
        self.assertTrue(chat_tools.run_tool(session, "search_records", {"query": ""})[1])

    def test_tool_definitions_are_read_only(self):
        names = set(chat_tools.TOOL_NAMES)
        self.assertEqual({"search_records", "search_scripts", "search_figures", "search_datasets",
                          "get_record", "get_workflow", "get_provenance_graph", "list_files",
                          "read_script"}, names)
        for tool in chat_tools.TOOLS:
            self.assertEqual("object", tool["input_schema"]["type"])


# ---- citation checking ------------------------------------------------------------

class TestCleanAnswer(unittest.TestCase):
    SEEN = {
        "a" * 24: {"title": "CCD paper", "file_root": "https://notebook.rcc.uchicago.edu/files/paper",
                   "artifacts": {"c3": "Fig. 3", "s1": "plot_ccd.py"}, "paths": {"scripts/ccd"}},
    }

    def test_only_retrieved_items_are_cited(self):
        data = {
            "answer": "Record A did this.",
            "steps": [{"text": "Run the CCD script.", "citations": ["C1"]},
                      {"text": "Then something uncited.", "citations": ["C9"]}],
            "citations": [
                {"ref": "C1", "record_id": "a" * 24, "artifact_id": "s1", "path": "scripts/ccd/plot_ccd.py",
                 "note": "Plots the CCD"},
                {"ref": "C2", "record_id": "b" * 24, "artifact_id": "s1", "path": "x.py", "note": "unseen record"},
                {"ref": "C3", "record_id": "a" * 24, "artifact_id": "s7", "path": "", "note": "unseen artifact"},
                {"ref": "C4", "record_id": "a" * 24, "artifact_id": "c3", "path": "made/up.py", "note": "bad path"},
            ],
            "ai_suggestions": [{"title": "Adapted script", "text": "Change the masses.", "code": "a = 1\nb = 2",
                                "language": "python", "based_on": ["C1", "C2"]}],
            "related_records": [{"record_id": "a" * 24, "why": "same method"},
                                {"record_id": "c" * 24, "why": "invented"}],
            "follow_ups": ["What about HSE?"],
        }
        out = chat.clean_answer(data, self.SEEN)
        self.assertEqual(["C1", "C4"], [c["ref"] for c in out["citations"]])
        first = out["citations"][0]
        self.assertEqual("/paperdetails/" + "a" * 24, first["record_url"])
        self.assertEqual("plot_ccd.py", first["artifact_label"])
        self.assertEqual("https://notebook.rcc.uchicago.edu/files/paper/scripts/ccd/plot_ccd.py",
                         first["file_url"])
        self.assertTrue(first["path_verified"])
        self.assertEqual("", out["citations"][1]["path"])
        self.assertFalse(out["citations"][1]["path_verified"])
        self.assertEqual(3, out["rejected_citations"])
        self.assertEqual([False, True], [s["uncited"] for s in out["steps"]])
        self.assertEqual(["C1"], out["ai_suggestions"][0]["based_on"])
        self.assertEqual("a = 1\nb = 2", out["ai_suggestions"][0]["code"])
        self.assertEqual(["a" * 24], [r["record_id"] for r in out["related_records"]])
        self.assertFalse(out["uncited"])

    def test_an_answer_without_citations_is_flagged(self):
        out = chat.clean_answer({"answer": "General advice.", "steps": [], "citations": [],
                                 "ai_suggestions": [], "related_records": [], "follow_ups": []}, {})
        self.assertTrue(out["uncited"])

    def test_history_keeps_last_turns_as_plain_text(self):
        turns = [{"question": "q%d" % i, "answer": "a%d" % i} for i in range(9)]
        messages = chat.history_messages(turns)
        self.assertEqual(chat.MAX_HISTORY * 2, len(messages))
        self.assertEqual({"role": "assistant", "content": "a8"}, messages[-1])

    def test_cost_estimate_uses_configured_prices(self):
        with mock.patch.dict(os.environ, {"QRESP_AI_PRICE_INPUT_PER_M": "5",
                                          "QRESP_AI_PRICE_OUTPUT_PER_M": "25"}):
            self.assertEqual(0.0075, chat.estimate_cost(1000, 100))


# ---- the endpoint ---------------------------------------------------------------

class TestChatEndpoint(ChatBase):
    def final(self, citations=None):
        return response([text_block(json.dumps({
            "answer": "The diamond record built a configuration coordinate diagram.",
            "steps": [{"text": "Start from its CCD script.", "citations": ["C1"]}],
            "citations": citations if citations is not None else [
                {"ref": "C1", "record_id": self.public, "artifact_id": "s0",
                 "path": "scripts/fileA.py", "note": "Builds the CCD"},
                {"ref": "C2", "record_id": self.private, "artifact_id": "s0", "path": "", "note": "not retrieved"}],
            "ai_suggestions": [{"title": "Effective frequency", "text": "Fit a parabola.", "code": "",
                                "language": "", "based_on": ["C1"]}],
            "related_records": [], "follow_ups": []}))], "end_turn", tokens=(900, 300))

    def test_gate_sign_in_consent_and_conversation_id(self):
        resp = self.client.post("/api/assist/chat", json=self.body())
        self.assertIn(resp.status_code, (401, 403))
        self.login("someone@example.com")
        client = FakeClient([])
        self.assertEqual(400, self.post(self.body(consent=False), client).status_code)
        self.assertEqual(400, self.post(self.body(conversation_id="x"), client).status_code)
        self.assertEqual(400, self.post(self.body(message="hi"), client).status_code)
        self.assertEqual(400, self.post(self.body(message="x" * 1501), client).status_code)
        self.assertEqual([], client.requests)

    def test_needs_claude(self):
        self.login("someone@example.com")
        with mock.patch.dict(os.environ, {"QRESP_AI_PROVIDER": "", "QRESP_GEMINI_ENABLED": "1",
                                          "QRESP_GEMINI_API_KEY": "k"}), \
                mock.patch("project.curation_ai._refund") as refund:
            resp = self.post(self.body())
        self.assertEqual(503, resp.status_code)
        refund.assert_called_once()

    def test_tool_loop_streams_and_checks_citations(self):
        self.login("someone@example.com")
        client = FakeClient([
            response([text_block(""), tool_block("tu1", "get_record", {"record_id": self.public})],
                     "tool_use"),
            self.final(),
        ])
        resp = self.post(self.body(), client)
        self.assertEqual(200, resp.status_code, resp.text)
        self.assertIn("application/x-ndjson", resp.headers["content-type"])
        self.assertEqual("no", resp.headers.get("x-accel-buffering"))
        events = events_of(resp)
        kinds = [e["type"] for e in events]
        self.assertEqual("start", kinds[0])
        self.assertEqual("done", kinds[-1])
        self.assertIn("tool", kinds)
        answer = [e for e in events if e["type"] == "answer"][0]
        self.assertEqual(["C1"], [c["ref"] for c in answer["answer"]["citations"]])
        self.assertEqual(1, answer["answer"]["rejected_citations"])
        self.assertEqual(1000, answer["usage"]["input_tokens"])
        self.assertEqual(1, answer["usage"]["tool_calls"])

        # Second request carries the tool result, with tools and the schema.
        second = client.requests[1]
        self.assertEqual(chat_tools.TOOL_NAMES, tuple(t["name"] for t in second["tools"]))
        self.assertEqual("json_schema", second["output_config"]["format"]["type"])
        result = second["messages"][-1]["content"][0]
        self.assertEqual("tool_result", result["type"])
        self.assertEqual("tu1", result["tool_use_id"])
        self.assertIn("scripts/fileA.py", result["content"])
        self.assertNotIn("Private phonon study", json.dumps(client.requests))

        row = ChatUsage.objects(conversation=CONVERSATION).first()
        self.assertEqual((1, 1, 2, 1000, 320, 0),
                         (row.turns, row.tool_calls, row.model_calls, row.input_tokens, row.output_tokens,
                          row.failures))
        stored = json.dumps(row.to_mongo().to_dict(), default=str)
        self.assertNotIn("phonon", stored)
        self.assertNotIn("Builds the CCD", stored)

    def test_tool_budget_forces_an_answer(self):
        self.login("someone@example.com")
        loop = [response([tool_block("t%d" % i, "search_records", {"query": "phonon"})], "tool_use")
                for i in range(chat.MAX_ROUNDS - 1)]
        client = FakeClient(loop + [self.final(citations=[])])
        events = events_of(self.post(self.body(), client))
        self.assertEqual(chat.MAX_ROUNDS, len(client.requests))
        last_user = client.requests[-1]["messages"][-1]["content"]
        self.assertEqual(chat.FINAL_ROUND_NOTE, last_user[-1]["text"])
        answer = [e for e in events if e["type"] == "answer"][0]["answer"]
        self.assertTrue(answer["uncited"])

    def test_provider_failure_refunds_and_logs_failure(self):
        self.login("someone@example.com")
        client = FakeClient([response([text_block("not json")], "end_turn")])
        with mock.patch("project.curation_ai._refund") as refund:
            events = events_of(self.post(self.body(), client))
        error = [e for e in events if e["type"] == "error"][0]
        self.assertIn("usable answer", error["error"])
        refund.assert_called_once()
        self.assertEqual(1, ChatUsage.objects(conversation=CONVERSATION).first().failures)

    def test_conversation_token_cap(self):
        self.login("someone@example.com")
        ChatUsage(conversation=CONVERSATION, email="someone@example.com", day="2026-12-11",
                  input_tokens=chat.DEFAULT_CONVERSATION_TOKENS, output_tokens=1).save()
        client = FakeClient([])
        resp = self.post(self.body(), client)
        self.assertEqual(429, resp.status_code)
        self.assertTrue(resp.json()["limit_reached"])
        self.assertEqual([], client.requests)
        # Another person's conversation with the same id is unaffected.
        self.login("other@example.com")
        resp = self.post(self.body(), FakeClient([self.final()]))
        self.assertEqual(200, resp.status_code)

    def test_record_context_respects_access(self):
        self.login("someone@example.com")
        resp = self.post(self.body(record_id=self.private, include_private=True), FakeClient([]))
        self.assertEqual(404, resp.status_code)
        client = FakeClient([self.final()])
        events = events_of(self.post(self.body(record_id=self.public), client))
        self.assertEqual(self.public, events[0]["record"]["id"])
        self.assertIn(self.public, client.requests[0]["messages"][-1]["content"])

    def test_owner_can_include_private_records(self):
        self.login("owner@example.com")
        client = FakeClient([self.final(citations=[
            {"ref": "C1", "record_id": self.private, "artifact_id": "", "path": "", "note": "own record"}])])
        events = events_of(self.post(self.body(record_id=self.private, include_private=True), client))
        answer = [e for e in events if e["type"] == "answer"][0]["answer"]
        self.assertEqual([self.private], [c["record_id"] for c in answer["citations"]])


class TestChatEvalScoring(ChatBase):
    """The eval harness's independent citation check (no AI calls)."""

    def test_citations_are_checked_against_the_database(self):
        from project.tools import chat_eval
        papers = {self.public: Paper.objects(id=self.public).first().to_mongo().to_dict()}
        good = {"ref": "C1", "record_id": self.public, "artifact_id": "s0", "path": "scripts/fileA.py",
                "record_title": "CCD", "artifact_label": "s", "note": "configuration coordinate fit"}
        cases = [
            (good, True),
            (dict(good, record_id=self.private), False),
            (dict(good, artifact_id="s9"), False),
            (dict(good, path="secret/file.py"), False),
            (dict(good, artifact_id="", path=""), True),
        ]
        for citation, expected in cases:
            self.assertEqual(expected, chat_eval.check_citation(citation, papers)[0], citation)

        answer = {"answer": "x", "steps": [{"text": "a", "citations": ["C1"], "uncited": False}],
                  "citations": [good], "ai_suggestions": [], "related_records": [], "follow_ups": [],
                  "rejected_citations": 0, "uncited": False}
        result = chat_eval.score({"id": "t", "q": "q", "topics": ["configuration"]}, answer, papers)
        self.assertTrue(result["passed"])
        self.assertTrue(result["topic_hit"])
        off = chat_eval.score({"id": "o", "q": "q", "topics": [], "expect_no_citations": True}, answer, papers)
        self.assertFalse(off["passed"])
        self.assertGreaterEqual(len(chat_eval.QUESTIONS), 15)
        self.assertEqual(2, chat_eval.main(["--mongodb-uri", "mongodb://unused", "--limit", "1"]))


class TestChatUsageDashboard(ChatBase):
    def test_admin_only_totals_and_cost(self):
        ChatUsage(conversation="c-aaaaaaaa", email="a@example.com", day="2099-01-01", last_day="2099-01-01",
                  turns=2, input_tokens=1000000, output_tokens=100000).save()
        ChatUsage(conversation="c-bbbbbbbb", email="b@example.com", day="2099-01-01", last_day="2099-01-01",
                  turns=1, input_tokens=200000, output_tokens=0).save()
        self.login("someone@example.com")
        self.assertEqual(403, self.client.get("/api/admin/chat-usage").status_code)
        self.login("admin@example.com", is_admin=True)
        resp = self.client.get("/api/admin/chat-usage?days=7")
        self.assertEqual(200, resp.status_code, resp.text)
        body = resp.json()
        self.assertEqual(2, body["totals"]["conversations"])
        self.assertEqual(3, body["totals"]["turns"])
        self.assertEqual(8.5, body["totals"]["estimated_cost_usd"])
        self.assertEqual("a@example.com", body["per_user"][0]["email"])
        self.assertEqual("2099-01-01", body["per_day"][0]["day"])


if __name__ == "__main__":
    unittest.main()
