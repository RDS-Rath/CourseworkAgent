import io
import json
import os
import tempfile
import time
import unittest
from contextlib import redirect_stderr
from pathlib import Path

from coursework_agent.adapters.memory import InMemoryKnowledgeStore
from coursework_agent.application.grants import GrantSigner
from coursework_agent.application.knowledge import KnowledgeService
from coursework_agent.application.mcp import McpSession
from coursework_agent.entrypoints.mcp_stdio import main, serve

A1 = "11111111-1111-4111-8111-111111111111"
SECRET = b"s" * 32
BRIEF = b"<p>Build a marmalade classifier.</p>\n<p>Report on oranges.</p>"
INIT = {"protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "test", "version": "1"}}


class Clock:
    now = 1_000_000

    def __call__(self):
        return self.now


class McpTests(unittest.TestCase):
    def setUp(self):
        self.clock = Clock()
        self.signer = GrantSigner(SECRET, self.clock)
        self.service = KnowledgeService(InMemoryKnowledgeStore(), self.signer)
        self.service.ingest("alice", A1, "run1", "b.html", BRIEF)
        self.service.ingest("bob", A1, "run1", "b.txt", b"bob only text about plums")
        self.session = self.session_for("alice")
        self.next_id = 0

    def token(self, owner="alice", tools=("knowledge.search", "knowledge.open"), ttl=60):
        return self.signer.issue(owner, A1, "run1", tools, ttl)

    def session_for(self, owner, **kwargs):
        return McpSession(self.service, self.token(owner, **kwargs))

    def call(self, method, params=None, session=None):
        self.next_id += 1
        message = {"jsonrpc": "2.0", "id": self.next_id, "method": method}
        if params is not None:
            message["params"] = params
        response = (session or self.session).handle(message)
        self.assertEqual(response["id"], self.next_id)
        return response

    def start(self, session=None):
        session = session or self.session
        self.assertIn("result", self.call("initialize", INIT, session))
        self.assertIsNone(session.handle({"jsonrpc": "2.0", "method": "notifications/initialized"}))
        return session

    def tool(self, name, arguments=None, session=None):
        params = {"name": name}
        if arguments is not None:
            params["arguments"] = arguments
        return self.call("tools/call", params, session)

    def assertError(self, response, code):
        self.assertEqual(response["error"]["code"], code, response)

    def test_lifecycle(self):
        self.assertEqual(self.call("ping"), {"jsonrpc": "2.0", "id": 1, "result": {}})
        self.assertError(self.call("tools/list"), -32002)
        init = self.call("initialize", INIT)["result"]
        self.assertEqual(init["protocolVersion"], "2025-06-18")
        self.assertEqual(init["capabilities"], {"tools": {"listChanged": False}})
        self.assertEqual(init["serverInfo"]["name"], "coursework-agent-knowledge")
        self.assertError(self.call("tools/list"), -32002)
        self.assertError(self.call("initialize", INIT), -32600)
        self.assertIsNone(self.session.handle({"jsonrpc": "2.0", "method": "notifications/initialized"}))
        tools = self.call("tools/list")["result"]["tools"]
        self.assertEqual([t["name"] for t in tools], ["knowledge.open", "knowledge.search"])
        self.assertTrue(all(t["inputSchema"]["additionalProperties"] is False for t in tools))

    def test_initialized_notification_before_initialize_does_not_open_session(self):
        self.session.handle({"jsonrpc": "2.0", "method": "notifications/initialized"})
        self.assertError(self.call("tools/list"), -32002)

    def test_protocol_version_negotiation_and_initialize_validation(self):
        old = self.call("initialize", dict(INIT, protocolVersion="2024-11-05"))
        self.assertEqual(old["result"]["protocolVersion"], "2024-11-05")
        unknown = self.session_for("alice")
        self.assertEqual(self.call("initialize", dict(INIT, protocolVersion="1999-01-01"), unknown)["result"]["protocolVersion"], "2025-06-18")
        for params in ({}, dict(INIT, protocolVersion=5), dict(INIT, capabilities=[]), {"protocolVersion": "x", "capabilities": {}, "clientInfo": {}}):
            with self.subTest(params=params):
                self.assertError(self.call("initialize", params, self.session_for("alice")), -32602)

    def test_search_and_open(self):
        self.start()
        found = self.tool("knowledge.search", {"query": "marmalade", "limit": 3})["result"]
        self.assertFalse(found["isError"])
        data = found["structuredContent"]
        self.assertEqual(json.loads(found["content"][0]["text"]), data)
        self.assertEqual([h["line"] for h in data["hits"]], [1])
        opened = self.tool("knowledge.open", {"id": data["hits"][0]["id"]})["result"]
        self.assertEqual(opened["structuredContent"]["text"], "Build a marmalade classifier.")
        self.assertTrue(opened["structuredContent"]["next"].endswith("#L2.0"))
        missing = self.tool("knowledge.open", {"id": "0" * 64 + "#L1.0"})["result"]
        self.assertTrue(missing["isError"])
        self.assertEqual(missing["content"][0]["text"], "chunk not found")

    def test_malformed_tool_calls(self):
        self.start()
        cases = [
            ("tools/call", {}),
            ("tools/call", {"name": 5}),
            ("tools/call", {"name": "shell.exec", "arguments": {}}),
            ("tools/call", {"name": "knowledge.search"}),
            ("tools/call", {"name": "knowledge.search", "arguments": []}),
            ("tools/call", {"name": "knowledge.search", "arguments": {"query": "x", "extra": 1}}),
            ("tools/call", {"name": "knowledge.search", "arguments": {"query": 5}}),
            ("tools/call", {"name": "knowledge.search", "arguments": {"query": ""}}),
            ("tools/call", {"name": "knowledge.search", "arguments": {"query": "x", "limit": True}}),
            ("tools/call", {"name": "knowledge.search", "arguments": {"query": "x", "limit": 99}}),
            ("tools/call", {"name": "knowledge.search", "arguments": {"owner": "bob", "query": "x"}}),
            ("tools/call", {"name": "knowledge.open", "arguments": {"id": "../etc"}}),
            ("tools/call", {"name": "knowledge.open", "arguments": {}}),
            ("tools/call", {"name": "knowledge.search", "arguments": {"query": "x"}, "scope": "bob"}),
            ("tools/list", {"cursor": 5}),
            ("tools/list", {"other": 1}),
            ("tools/call", []),
        ]
        for method, params in cases:
            with self.subTest(params=params):
                self.assertError(self.call(method, params), -32602)

    def test_invalid_messages(self):
        for message in ([], [{"jsonrpc": "2.0", "id": 1, "method": "ping"}], "x", 5, None):
            self.assertError(self.session.handle(message), -32600)
        for bad in (
            {"id": 1, "method": "ping"},
            {"jsonrpc": "1.0", "id": 1, "method": "ping"},
            {"jsonrpc": "2.0", "id": 1},
            {"jsonrpc": "2.0", "id": 1, "method": 7},
            {"jsonrpc": "2.0", "id": True, "method": "ping"},
            {"jsonrpc": "2.0", "id": None, "method": "ping"},
            {"jsonrpc": "2.0", "id": [1], "method": "ping"},
        ):
            with self.subTest(bad=bad):
                self.assertError(self.session.handle(bad), -32600)
        self.assertError(self.call("nope"), -32601)
        self.assertError(self.call("notifications/initialized"), -32601)
        self.assertIsNone(self.session.handle({"jsonrpc": "2.0", "method": "nope"}))
        self.assertIsNone(self.session.handle({"jsonrpc": "2.0", "method": 5}))
        self.assertEqual(self.session.handle({"jsonrpc": "2.0", "id": "abc", "method": "ping"})["id"], "abc")

    def test_json_parsing(self):
        for line in ("{", "", "not json", '{"jsonrpc":"2.0","id":1,"method":"ping","params":NaN}'):
            reply = json.loads(self.session.handle_line(line))
            self.assertEqual((reply["id"], reply["error"]["code"]), (None, -32700))
        self.assertIsNone(self.session.handle_line('{"jsonrpc":"2.0","method":"notifications/initialized"}'))
        self.assertIn('"result":{}', self.session.handle_line('{"jsonrpc":"2.0","id":1,"method":"ping"}'))

    def test_grants_are_enforced_on_every_call(self):
        self.start()
        self.clock.now += 61
        self.assertError(self.call("tools/list"), -32001)
        self.assertError(self.tool("knowledge.search", {"query": "marmalade"}), -32001)

    def test_expiry_between_calls(self):
        session = self.session_for("alice", ttl=10)
        self.start(session)
        self.assertFalse(self.tool("knowledge.search", {"query": "marmalade"}, session)["result"]["isError"])
        self.clock.now += 10
        self.assertError(self.tool("knowledge.search", {"query": "marmalade"}, session), -32001)

    def test_tool_scoped_grant(self):
        session = self.start(self.session_for("alice", tools=["knowledge.search"]))
        self.assertEqual([t["name"] for t in self.call("tools/list", None, session)["result"]["tools"]], ["knowledge.search"])
        hit = self.tool("knowledge.search", {"query": "oranges"}, session)["result"]["structuredContent"]["hits"][0]["id"]
        self.assertError(self.tool("knowledge.open", {"id": hit}, session), -32001)

    def test_forged_grant_is_denied(self):
        forged = GrantSigner(b"t" * 32, self.clock).issue("alice", A1, "run1", ["knowledge.search"], 60)
        session = self.start(McpSession(self.service, forged))
        self.assertError(self.call("tools/list", None, session), -32001)
        self.assertError(self.tool("knowledge.search", {"query": "marmalade"}, session), -32001)

    def test_tenant_isolation_over_the_wire(self):
        alice, bob = self.start(), self.start(self.session_for("bob"))
        alice_hit = self.tool("knowledge.search", {"query": "marmalade"}, alice)["result"]["structuredContent"]["hits"][0]["id"]
        self.assertEqual(self.tool("knowledge.search", {"query": "marmalade"}, bob)["result"]["structuredContent"]["hits"], [])
        self.assertTrue(self.tool("knowledge.open", {"id": alice_hit}, bob)["result"]["isError"])
        self.assertEqual(self.tool("knowledge.search", {"query": "plums"}, alice)["result"]["structuredContent"]["hits"], [])
        self.assertEqual(len(self.tool("knowledge.search", {"query": "plums"}, bob)["result"]["structuredContent"]["hits"]), 1)

    def test_unindexed_run_is_a_tool_error(self):
        other = McpSession(self.service, self.signer.issue("alice", A1, "run9", ["knowledge.search"], 60))
        self.start(other)
        result = self.tool("knowledge.search", {"query": "marmalade"}, other)["result"]
        self.assertTrue(result["isError"])
        self.assertEqual(result["content"][0]["text"], "knowledge not found")


class StdioTests(unittest.TestCase):
    def setUp(self):
        self.signer = GrantSigner(SECRET)
        self.service = KnowledgeService(InMemoryKnowledgeStore(), self.signer)
        self.service.ingest("alice", A1, "run1", "b.html", BRIEF)
        token = self.signer.issue("alice", A1, "run1", ["knowledge.search", "knowledge.open"], 60)
        self.session = McpSession(self.service, token)

    def run_serve(self, lines, **kwargs):
        out = io.StringIO()
        serve(self.session, io.StringIO("".join(line + "\n" for line in lines)), out, **kwargs)
        return [json.loads(line) for line in out.getvalue().splitlines()]

    def messages(self):
        return [
            json.dumps({"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": INIT}),
            json.dumps({"jsonrpc": "2.0", "method": "notifications/initialized"}),
            "",
            json.dumps({"jsonrpc": "2.0", "id": 2, "method": "tools/call",
                        "params": {"name": "knowledge.search", "arguments": {"query": "oranges"}}}),
        ]

    def test_serve_round_trip(self):
        replies = self.run_serve(self.messages())
        self.assertEqual([r["id"] for r in replies], [1, 2])
        self.assertEqual(replies[1]["result"]["structuredContent"]["hits"][0]["line"], 2)

    def test_serve_rejects_oversized_and_malformed_lines(self):
        lines = ["x" * 500, "{bad"] + self.messages()
        replies = self.run_serve(lines, max_bytes=300)
        self.assertEqual(replies[0]["error"]["code"], -32600)
        self.assertEqual(replies[1]["error"]["code"], -32700)
        self.assertEqual([r["id"] for r in replies[2:]], [1, 2])

    def test_main_serves_a_brief_with_a_grant(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "brief.html"
            path.write_bytes(BRIEF)
            signer = GrantSigner(SECRET)
            env = {
                "KNOWLEDGE_GRANT_SECRET": SECRET.decode(),
                "KNOWLEDGE_GRANT": signer.issue("alice", A1, "run1", ["knowledge.search"], 60),
            }
            out = io.StringIO()
            stdin = io.StringIO("".join(line + "\n" for line in self.messages()))
            self.assertEqual(main(["--brief", str(path)], env, stdin, out), 0)
            replies = [json.loads(line) for line in out.getvalue().splitlines()]
            self.assertEqual(replies[1]["result"]["structuredContent"]["hits"][0]["line"], 2)
            for bad in (
                dict(env, KNOWLEDGE_GRANT="garbage"),
                dict(env, KNOWLEDGE_GRANT_SECRET="short"),
                {},
                dict(env, KNOWLEDGE_GRANT=GrantSigner(SECRET, lambda: time.time() - 7200).issue("a", A1, "r", ["knowledge.open"], 60)),
            ):
                with self.subTest(env=sorted(bad)), redirect_stderr(io.StringIO()):
                    self.assertEqual(main(["--brief", str(path)], bad, io.StringIO(), io.StringIO()), 2)
            with redirect_stderr(io.StringIO()):
                self.assertEqual(main(["--brief", str(Path(folder) / "missing.txt")], env, io.StringIO(), io.StringIO()), 2)
                path.write_bytes(b"\x00\x01")
                self.assertEqual(main(["--brief", str(path)], env, io.StringIO(), io.StringIO()), 2)


if __name__ == "__main__":
    unittest.main()
