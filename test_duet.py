#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Автотесты локального моста «Дуэта».

Запуск:
    py -3 test_duet.py

Тесты поднимают фейковый сервер OpenCode и настоящий мост на свободных портах
localhost. Реальный OpenCode, сеть и токены не используются.
"""

import base64
import json
import os
import queue
import re
import sys
import tempfile
import threading
import unittest
import urllib.error
import urllib.parse
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HERE = os.path.dirname(os.path.abspath(__file__))
if HERE not in sys.path:
    sys.path.insert(0, HERE)

import server as duet  # noqa: E402

PASSWORD = "test-secret"
AUTH = "Basic " + base64.b64encode(("opencode:" + PASSWORD).encode("ascii")).decode("ascii")
OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))


class FakeOpenCode(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True

    def __init__(self, address):
        super().__init__(address, FakeOpenCodeHandler)
        self.lock = threading.Lock()
        self.stop_event = threading.Event()
        self.sse_clients = []
        self.session_payloads = []
        self.prompt_payloads = {}
        self.permission_replies = []
        self.interrupted = []
        self.deleted = []
        self.pending_permission = None
        self.seq = 0

    def publish(self, session_id, event):
        payload = dict(event)
        data = dict(payload.get("data") or {})
        data.setdefault("sessionID", session_id)
        payload["data"] = data
        with self.lock:
            clients = list(self.sse_clients)
        for client_queue in clients:
            client_queue.put(payload)

    def publish_many(self, session_id, events):
        for event in events:
            self.publish(session_id, event)


class FakeOpenCodeHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.0"

    def log_message(self, fmt, *args):
        pass

    @property
    def state(self):
        return self.server

    def _send_json(self, status, obj):
        data = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        try:
            self.wfile.write(data)
        except OSError:
            pass

    def _check_auth(self):
        if self.headers.get("Authorization") == AUTH:
            return True
        self._send_json(401, {"error": {"message": "Unauthorized"}})
        return False

    def _read_json(self):
        try:
            length = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            length = 0
        if length <= 0:
            return {}
        return json.loads(self.rfile.read(length).decode("utf-8"))

    def do_GET(self):
        if not self._check_auth():
            return
        path = urllib.parse.urlsplit(self.path).path
        host, port = self.state.server_address
        if path == "/api/info":
            self._send_json(
                200,
                {"version": "test-1.0", "urls": ["http://%s:%d" % (host, port)], "pid": os.getpid()},
            )
        elif path == "/api/agent":
            self._send_json(
                200,
                {
                    "location": {"directory": HERE},
                    "data": [
                        {"id": "build", "name": "Build", "description": "Build agent", "mode": "primary", "hidden": False},
                        {"id": "plan", "name": "Plan", "description": "Plan agent", "mode": "primary", "hidden": False},
                        {"id": "general", "name": "General", "description": "General agent", "mode": "subagent", "hidden": False},
                        {"id": "internal", "name": "Internal", "description": "Hidden", "mode": "primary", "hidden": True},
                    ],
                },
            )
        elif path == "/api/model/default":
            self._send_json(
                200,
                {"data": {"id": "model-default", "modelID": "model-default", "providerID": "fake", "name": "Default Model"}},
            )
        elif path == "/api/model":
            self._send_json(
                200,
                {
                    "data": [
                        {
                            "id": "model-default",
                            "modelID": "model-default",
                            "providerID": "fake",
                            "name": "Default Model",
                            "enabled": True,
                            "type": "chat",
                            "variants": [{"id": "low"}, {"id": "high"}],
                            "cost": [{"input": 0.15, "output": 0.6}],
                        },
                        {
                            "id": "free-model",
                            "modelID": "free-model",
                            "providerID": "fake",
                            "name": "Free Model",
                            "enabled": True,
                            "type": "chat",
                            "variants": [],
                            "cost": [{"input": 0, "output": 0}],
                        },
                        {
                            "id": "image-model",
                            "modelID": "image-model",
                            "providerID": "fake",
                            "name": "Image Model",
                            "enabled": True,
                            "type": "image",
                            "cost": [],
                        },
                        {
                            "id": "disabled-model",
                            "modelID": "disabled-model",
                            "providerID": "fake",
                            "name": "Disabled Model",
                            "enabled": False,
                            "type": "chat",
                            "cost": [],
                        },
                    ]
                },
            )
        elif path == "/api/location":
            self._send_json(200, {"directory": HERE, "project": {"id": "p1", "directory": HERE, "canonical": HERE}})
        elif path == "/api/event":
            self._serve_events()
        else:
            self._send_json(404, {"error": {"message": "Not found"}})

    def _serve_events(self):
        client_queue = queue.Queue()
        with self.state.lock:
            self.state.sse_clients.append(client_queue)
        try:
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream")
            self.send_header("Cache-Control", "no-cache")
            self.end_headers()

            def send_event(obj):
                payload = ("data: " + json.dumps(obj, ensure_ascii=False) + "\n\n").encode("utf-8")
                self.wfile.write(payload)
                self.wfile.flush()

            send_event({"type": "server.connected", "data": {"stream": "test"}})
            while not self.state.stop_event.is_set():
                try:
                    event = client_queue.get(timeout=0.15)
                except queue.Empty:
                    continue
                send_event(event)
        except OSError:
            pass
        finally:
            with self.state.lock:
                if client_queue in self.state.sse_clients:
                    self.state.sse_clients.remove(client_queue)

    def do_POST(self):
        if not self._check_auth():
            return
        path = urllib.parse.urlsplit(self.path).path
        if path == "/api/session":
            payload = self._read_json()
            with self.state.lock:
                self.state.seq += 1
                session_id = "ses_test_%d" % self.state.seq
                self.state.session_payloads.append(payload)
            directory = ((payload.get("location") or {}).get("directory")) or HERE
            self._send_json(
                200,
                {
                    "data": {
                        "id": session_id,
                        "agent": payload.get("agent"),
                        "title": payload.get("title") or "Дуэт",
                        "model": payload.get("model"),
                        "location": {"directory": directory},
                    }
                },
            )
            return

        match = re.match(r"^/api/session/([^/]+)/prompt$", path)
        if match:
            session_id = urllib.parse.unquote(match.group(1))
            payload = self._read_json()
            self.state.prompt_payloads[session_id] = payload
            self._send_json(
                200,
                {
                    "data": {
                        "id": "msg_user_1",
                        "sessionID": session_id,
                        "type": "user",
                        "payload": {"text": payload.get("text", "")},
                        "delivery": "steer",
                    }
                },
            )
            self._publish_turn_events(session_id, payload)
            return

        match = re.match(r"^/api/session/([^/]+)/permission/([^/]+)/reply$", path)
        if match:
            session_id = urllib.parse.unquote(match.group(1))
            request_id = urllib.parse.unquote(match.group(2))
            payload = self._read_json()
            self.state.permission_replies.append((session_id, request_id, payload))
            self._send_json(200, {"ok": True})
            pending = self.state.pending_permission
            if pending and pending["session"] == session_id and pending["request"] == request_id:
                self.state.pending_permission = None
                self.state.publish(
                    session_id,
                    {
                        "type": "permission.replied",
                        "data": {"sessionID": session_id, "requestID": request_id, "reply": payload.get("decision")},
                    },
                )
                self.state.publish(
                    session_id,
                    {
                        "type": "session.text.delta",
                        "data": {
                            "sessionID": session_id,
                            "assistantMessageID": "msg_2",
                            "ordinal": 0,
                            "delta": "Доступ разрешён",
                        },
                    },
                )
                self.state.publish(
                    session_id,
                    {"type": "session.execution.succeeded", "data": {"sessionID": session_id}},
                )
            return

        match = re.match(r"^/api/session/([^/]+)/interrupt$", path)
        if match:
            session_id = urllib.parse.unquote(match.group(1))
            self.state.interrupted.append(session_id)
            self._read_json()
            self._send_json(200, {"interrupted": True})
            return

        self._send_json(404, {"error": {"message": "Not found"}})

    def _publish_turn_events(self, session_id, payload):
        text = str(payload.get("text") or "")
        if "permission" in text.lower():
            self.state.pending_permission = {"session": session_id, "request": "per_1"}
            self.state.publish(
                session_id,
                {
                    "type": "permission.asked",
                    "data": {
                        "sessionID": session_id,
                        "id": "per_1",
                        "action": "read",
                        "resources": ["note.txt"],
                        "message": "Нужно прочитать файл",
                    },
                },
            )
            return

        events = [
            {
                "type": "session.step.started",
                "data": {
                    "sessionID": session_id,
                    "agent": payload.get("agent", "plan"),
                    "model": {"id": "model-default", "providerID": "fake"},
                    "assistantMessageID": "msg_1",
                },
            },
            {
                "type": "session.reasoning.delta",
                "data": {"sessionID": session_id, "assistantMessageID": "msg_1", "ordinal": 0, "delta": "Думаю"},
            },
            {
                "type": "session.tool.input.started",
                "data": {"sessionID": session_id, "assistantMessageID": "msg_1", "id": "tool_1", "name": "read"},
            },
            {
                "type": "session.tool.called",
                "data": {"sessionID": session_id, "assistantMessageID": "msg_1", "id": "tool_1", "input": {}, "executed": True},
            },
            {
                "type": "session.tool.success",
                "data": {
                    "sessionID": session_id,
                    "assistantMessageID": "msg_1",
                    "id": "tool_1",
                    "content": [{"type": "text", "text": "ok"}],
                    "executed": True,
                },
            },
            {
                "type": "session.text.delta",
                "data": {"sessionID": session_id, "assistantMessageID": "msg_1", "ordinal": 0, "delta": "Привет, "},
            },
            {
                "type": "session.text.delta",
                "data": {"sessionID": session_id, "assistantMessageID": "msg_1", "ordinal": 0, "delta": "мир!"},
            },
            {"type": "session.execution.succeeded", "data": {"sessionID": session_id}},
        ]
        self.state.publish_many(session_id, events)

    def do_DELETE(self):
        if not self._check_auth():
            return
        path = urllib.parse.urlsplit(self.path).path
        match = re.match(r"^/api/session/([^/]+)$", path)
        if match:
            session_id = urllib.parse.unquote(match.group(1))
            self.state.deleted.append(session_id)
            self.send_response(204)
            self.end_headers()
            return
        self._send_json(404, {"error": {"message": "Not found"}})


class DuetBridgeTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temp_dir = tempfile.TemporaryDirectory()
        cls.fake = FakeOpenCode(("127.0.0.1", 0))
        fake_port = cls.fake.server_address[1]
        cls.fake_url = "http://127.0.0.1:%d" % fake_port
        threading.Thread(target=cls.fake.serve_forever, daemon=True).start()

        cls.state_path = os.path.join(cls.temp_dir.name, "service.json")
        with open(cls.state_path, "w", encoding="utf-8") as handle:
            json.dump({"url": cls.fake_url, "password": PASSWORD, "version": "test-1.0"}, handle)

        cls.old_state = os.environ.get("DUET_OPENCODE_STATE")
        os.environ["DUET_OPENCODE_STATE"] = cls.state_path
        duet.OC.invalidate()

        cls.bridge = duet.DuetServer(("127.0.0.1", 0), duet.DuetHandler)
        cls.bridge_port = cls.bridge.server_address[1]
        cls.bridge_url = "http://127.0.0.1:%d" % cls.bridge_port
        threading.Thread(target=cls.bridge.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.fake.stop_event.set()
        cls.bridge.shutdown()
        cls.bridge.server_close()
        cls.fake.shutdown()
        cls.fake.server_close()
        if cls.old_state is None:
            os.environ.pop("DUET_OPENCODE_STATE", None)
        else:
            os.environ["DUET_OPENCODE_STATE"] = cls.old_state
        duet.OC.invalidate()
        cls.temp_dir.cleanup()

    def request(self, method, path, body=None, headers=None):
        data = None if body is None else json.dumps(body, ensure_ascii=False).encode("utf-8")
        request_headers = {}
        if body is not None:
            request_headers["Content-Type"] = "application/json"
        if headers:
            request_headers.update(headers)
        request = urllib.request.Request(self.bridge_url + path, data=data, method=method, headers=request_headers)
        try:
            with OPENER.open(request, timeout=20) as response:
                raw = response.read()
                content_type = response.headers.get("Content-Type", "")
                if "application/json" in content_type and raw.strip():
                    payload = json.loads(raw.decode("utf-8"))
                else:
                    payload = raw.decode("utf-8", "replace")
                return response.status, payload, dict(response.headers)
        except urllib.error.HTTPError as error:
            raw = error.read().decode("utf-8", "replace")
            try:
                payload = json.loads(raw)
            except Exception:
                payload = raw
            return error.code, payload, dict(error.headers)

    def create_session(self, agent="plan", title="Тестовая сессия", model=None):
        body = {"agent": agent, "title": title}
        if model:
            body["model"] = model
        status, data, _ = self.request("POST", "/api/opencode/session", body)
        self.assertEqual(status, 200, data)
        return data["id"]

    def open_turn(self, payload):
        request = urllib.request.Request(
            self.bridge_url + "/api/opencode/turn",
            data=json.dumps(payload, ensure_ascii=False).encode("utf-8"),
            method="POST",
            headers={"Content-Type": "application/json"},
        )
        return OPENER.open(request, timeout=20)

    @staticmethod
    def read_event(response):
        for raw_line in response:
            line = raw_line.decode("utf-8", "replace").strip()
            if not line.startswith("data:"):
                continue
            payload = line[5:].strip()
            if payload:
                return json.loads(payload)
        return None

    def test_error_text_extraction(self):
        self.assertEqual(duet._extract_error_text('{"error":{"message":"Bad key"}}'), "Bad key")
        self.assertEqual(duet._extract_error_text('{"message":"Oops"}'), "Oops")
        self.assertEqual(duet._extract_error_text("plain error"), "plain error")

    def test_status_filters_agents_and_models(self):
        status, data, headers = self.request("GET", "/api/opencode/status", headers={"Origin": "null"})
        self.assertEqual(status, 200)
        self.assertEqual(data["service"], "duet-bridge")
        self.assertTrue(data["available"])
        self.assertEqual(data["version"], "test-1.0")
        self.assertEqual([agent["id"] for agent in data["agents"]], ["build", "plan", "general"])
        self.assertEqual(data["defaultModel"]["id"], "model-default")
        model_ids = [model["id"] for model in data["models"]]
        self.assertEqual(model_ids, ["model-default", "free-model"])
        by_id = {model["id"]: model for model in data["models"]}
        self.assertFalse(by_id["model-default"]["free"])
        self.assertTrue(by_id["free-model"]["free"])
        self.assertEqual(by_id["model-default"]["variants"], ["low", "high"])
        self.assertEqual(headers.get("Access-Control-Allow-Origin"), "null")
        self.assertTrue(duet._is_duet_running("127.0.0.1", self.bridge_port))

    def test_cors_rejects_foreign_origin(self):
        status, data, _ = self.request("GET", "/api/opencode/status", headers={"Origin": "https://evil.example"})
        self.assertEqual(status, 403)
        self.assertIn("error", data)

        status, data, _ = self.request("POST", "/api/opencode/session", {"agent": "plan"}, headers={"Origin": "https://evil.example"})
        self.assertEqual(status, 403)

        request = urllib.request.Request(
            self.bridge_url + "/api/opencode/status",
            method="OPTIONS",
            headers={
                "Origin": "http://127.0.0.1:12345",
                "Access-Control-Request-Method": "POST",
                "Access-Control-Request-Headers": "content-type",
            },
        )
        with OPENER.open(request, timeout=10) as response:
            self.assertEqual(response.status, 204)
            self.assertEqual(response.headers.get("Access-Control-Allow-Origin"), "http://127.0.0.1:12345")

    def test_static_files_and_path_traversal(self):
        status, html, _ = self.request("GET", "/")
        self.assertEqual(status, 200)
        self.assertIn("Дуэт", html)
        self.assertIn("helpModal", html)

        status, js, _ = self.request("GET", "/app.js")
        self.assertEqual(status, 200)
        self.assertIn("createElement", js)

        status, data, _ = self.request("GET", "/..%2fserver.py")
        self.assertEqual(status, 403)
        self.assertIsInstance(data, dict)

    def test_session_create_with_model_and_delete(self):
        self.fake.session_payloads.clear()
        session_id = self.create_session(
            agent="general",
            title="Дуэт · тест",
            model={"providerID": "fake", "id": "free-model"},
        )
        self.assertTrue(session_id.startswith("ses_test_"))
        payload = self.fake.session_payloads[-1]
        self.assertEqual(payload["agent"], "general")
        self.assertEqual(payload["model"], {"providerID": "fake", "id": "free-model"})
        self.assertEqual(payload["permissions"], [{"action": "question", "resource": "*", "effect": "deny"}])
        self.assertIn("Дуэт · тест", payload["title"])

        status, data, _ = self.request("POST", "/api/opencode/session", {"title": "no agent"})
        self.assertEqual(status, 400)

        status, data, _ = self.request("POST", "/api/opencode/session/delete", {"sessionID": session_id})
        self.assertEqual(status, 200)
        self.assertEqual(data, {"ok": True})
        self.assertIn(session_id, self.fake.deleted)

    def test_turn_streams_events_and_forwards_only_data_attachments(self):
        session_id = self.create_session(agent="plan")
        self.fake.prompt_payloads.clear()
        data_url = "data:text/plain;base64," + base64.b64encode("код: лимон".encode("utf-8")).decode("ascii")
        with self.open_turn(
            {
                "sessionID": session_id,
                "text": "Прочитай вложение",
                "files": [
                    {"uri": data_url, "name": "note.txt"},
                    {"uri": "file:///etc/passwd", "name": "secret.txt"},
                ],
            }
        ) as response:
            self.assertEqual(response.status, 200)
            self.assertIn("text/event-stream", response.headers.get("Content-Type", ""))
            events = []
            while True:
                event = self.read_event(response)
                if event is None:
                    break
                events.append(event)

        types = [event["type"] for event in events]
        self.assertEqual(types[0], "accepted")
        self.assertIn("start", types)
        self.assertIn("thinking", types)
        self.assertIn("tool", types)
        self.assertEqual(types[-1], "done")
        self.assertTrue(events[-1]["ok"])
        text = "".join(event["text"] for event in events if event["type"] == "delta")
        self.assertEqual(text, "Привет, мир!")
        start = next(event for event in events if event["type"] == "start")
        self.assertEqual(start["model"]["id"], "model-default")
        tool_statuses = [event["status"] for event in events if event["type"] == "tool"]
        self.assertEqual(tool_statuses, ["started", "called", "success"])

        forwarded = self.fake.prompt_payloads[session_id]
        self.assertEqual(forwarded["text"], "Прочитай вложение")
        self.assertEqual(forwarded["files"], [{"uri": data_url, "name": "note.txt"}])

    def test_permission_request_and_reply(self):
        session_id = self.create_session(agent="build")
        self.fake.permission_replies.clear()
        events = []
        with self.open_turn({"sessionID": session_id, "text": "Нужно permission на чтение"}) as response:
            while True:
                event = self.read_event(response)
                if event is None:
                    break
                events.append(event)
                if event["type"] == "permission":
                    request = event["request"]
                    self.assertEqual(request["id"], "per_1")
                    self.assertEqual(request["action"], "read")
                    self.assertEqual(request["resources"], ["note.txt"])
                    status, data, _ = self.request(
                        "POST",
                        "/api/opencode/permission",
                        {"sessionID": session_id, "requestID": "per_1", "decision": "once"},
                    )
                    self.assertEqual(status, 200)
                    self.assertTrue(data["ok"])

        types = [event["type"] for event in events]
        self.assertIn("permission", types)
        self.assertIn("permission_resolved", types)
        self.assertEqual(types[-1], "done")
        text = "".join(event["text"] for event in events if event["type"] == "delta")
        self.assertEqual(text, "Доступ разрешён")
        self.assertEqual(self.fake.permission_replies[-1], (session_id, "per_1", {"decision": "once"}))

        status, data, _ = self.request(
            "POST",
            "/api/opencode/permission",
            {"sessionID": session_id, "requestID": "per_1", "decision": "bad"},
        )
        self.assertEqual(status, 400)

    def test_interrupt_endpoint(self):
        session_id = self.create_session(agent="plan")
        self.fake.interrupted.clear()
        status, data, _ = self.request("POST", "/api/opencode/interrupt", {"sessionID": session_id})
        self.assertEqual(status, 200)
        self.assertEqual(data, {"interrupted": True})
        self.assertIn(session_id, self.fake.interrupted)

    def test_turn_validation(self):
        status, data, _ = self.request("POST", "/api/opencode/turn", {"sessionID": "", "text": ""})
        self.assertEqual(status, 400)
        self.assertIn("error", data)


if __name__ == "__main__":
    unittest.main(verbosity=2)
