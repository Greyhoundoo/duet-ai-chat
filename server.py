#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Локальный мост между чатом «Дуэт» и запущенным OpenCode.

Сервер отдаёт статические файлы чата и проксирует запросы к HTTP API OpenCode:
список агентов, создание/удаление сессий, потоковый диалог (SSE), прерывание
и ответы на запросы разрешений.

Запуск:
    python server.py --open
    python server.py --port 8787
"""

import argparse
import base64
import glob
import json
import mimetypes
import os
import shutil
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

APP_DIR = os.path.dirname(os.path.abspath(__file__))
LOCAL_OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))
VALID_DECISIONS = ("once", "always", "reject")
MAX_BODY_BYTES = 2 * 1024 * 1024
MAX_TURN_BODY_BYTES = 40 * 1024 * 1024


def log(*parts):
    try:
        print(*parts, flush=True)
    except Exception:
        pass


# ===== Ошибки =====


class OpenCodeUnavailable(Exception):
    pass


class OpenCodeError(Exception):
    def __init__(self, status, message):
        super().__init__(message)
        self.status = status
        self.message = message


class ClientGone(Exception):
    pass


# ===== Обнаружение сервиса OpenCode =====


def _basic_auth(password):
    token = base64.b64encode(("opencode:" + password).encode("utf-8")).decode("ascii")
    return "Basic " + token


def _state_file_candidates():
    home = os.path.expanduser("~")
    paths = []
    env_path = os.environ.get("DUET_OPENCODE_STATE")
    if env_path:
        paths.append(env_path)
    xdg_state = os.environ.get("XDG_STATE_HOME")
    if xdg_state:
        paths.append(os.path.join(xdg_state, "opencode", "service.json"))
    paths.append(os.path.join(home, ".local", "state", "opencode", "service.json"))
    return paths


def _config_file_candidates():
    home = os.path.expanduser("~")
    paths = []
    xdg_config = os.environ.get("XDG_CONFIG_HOME")
    if xdg_config:
        paths.append(os.path.join(xdg_config, "opencode", "service.json"))
    paths.append(os.path.join(home, ".config", "opencode", "service.json"))
    return paths


def _read_json_file(path):
    try:
        with open(path, "r", encoding="utf-8-sig") as f:
            return json.load(f)
    except Exception:
        return None


def _read_password_from_config():
    for path in _config_file_candidates():
        data = _read_json_file(path)
        if isinstance(data, dict) and isinstance(data.get("password"), str):
            return data["password"]
    return ""


def _find_opencode_cli():
    for name in ("opencode", "opencode-cli", "opencode.exe", "opencode-cli.exe"):
        found = shutil.which(name)
        if found:
            return found
    appdata = os.environ.get("APPDATA") or ""
    patterns = []
    if appdata:
        patterns.append(os.path.join(appdata, "ai.opencode.desktop", "cli", "*", "opencode-cli.exe"))
    localappdata = os.environ.get("LOCALAPPDATA") or ""
    if localappdata:
        patterns.append(os.path.join(localappdata, "Programs", "opencode", "*", "opencode.exe"))
    for pattern in patterns:
        matches = sorted(glob.glob(pattern))
        if matches:
            return matches[-1]
    return None


def _probe_info(url, password, timeout=2.0):
    if not url or not password:
        return None
    try:
        req = urllib.request.Request(
            url.rstrip("/") + "/api/info",
            headers={"Authorization": _basic_auth(password), "Accept": "application/json"},
        )
        with LOCAL_OPENER.open(req, timeout=timeout) as resp:
            raw = resp.read()
            data = json.loads(raw.decode("utf-8-sig"))
            if isinstance(data, dict):
                return data
    except Exception:
        return None
    return None


class OpenCodeDiscovery(object):
    def __init__(self):
        self._lock = threading.Lock()
        self._cached = None
        self._cached_at = 0.0

    def invalidate(self):
        with self._lock:
            self._cached = None
            self._cached_at = 0.0

    def discover(self, force=False):
        with self._lock:
            if not force and self._cached and (time.time() - self._cached_at) < 2.0:
                return dict(self._cached)

        found = self._discover_uncached()
        with self._lock:
            self._cached = dict(found)
            self._cached_at = time.time()
        return dict(found)

    def _discover_uncached(self):
        candidates = []
        seen_urls = set()

        def add_candidate(url, password, version=""):
            if not url or not password:
                return
            url = url.rstrip("/")
            if url in seen_urls:
                return
            seen_urls.add(url)
            candidates.append((url, password, version))

        env_url = os.environ.get("OPENCODE_SERVER_URL") or os.environ.get("DUET_OPENCODE_URL")
        env_password = os.environ.get("OPENCODE_SERVER_PASSWORD") or os.environ.get("DUET_OPENCODE_PASSWORD")
        if env_url:
            add_candidate(env_url, env_password or _read_password_from_config(), "")

        for path in _state_file_candidates():
            data = _read_json_file(path)
            if isinstance(data, dict):
                add_candidate(data.get("url"), data.get("password"), data.get("version") or "")

        for url, password, version in candidates:
            info = _probe_info(url, password)
            if info:
                return {
                    "url": url,
                    "password": password,
                    "version": info.get("version") or version,
                    "info": info,
                }

        # Запасной путь: спросить CLI OpenCode, который сам знает адрес сервиса.
        cli = _find_opencode_cli()
        if cli:
            try:
                kwargs = {}
                if os.name == "nt":
                    kwargs["creationflags"] = getattr(subprocess, "CREATE_NO_WINDOW", 0)
                proc = subprocess.run(
                    [cli, "api", "get", "/api/info"],
                    stdout=subprocess.PIPE,
                    stderr=subprocess.PIPE,
                    timeout=15,
                    **kwargs
                )
                text = proc.stdout.decode("utf-8-sig", "replace").strip()
                info = json.loads(text)
                password = env_password or _read_password_from_config()
                urls = info.get("urls") if isinstance(info, dict) else None
                if isinstance(urls, list):
                    for url in urls:
                        if url and password:
                            probed = _probe_info(url, password)
                            if probed:
                                return {
                                    "url": url.rstrip("/"),
                                    "password": password,
                                    "version": probed.get("version") or info.get("version") or "",
                                    "info": probed,
                                }
            except Exception:
                pass

        raise OpenCodeUnavailable(
            "Сервис OpenCode не найден. Убедитесь, что приложение OpenCode запущено."
        )


OC = OpenCodeDiscovery()


def _extract_error_text(raw, fallback="Ошибка OpenCode"):
    text = (raw or "").strip()
    if not text:
        return fallback
    try:
        data = json.loads(text)
    except Exception:
        return text[:500]
    if isinstance(data, dict):
        for key in ("error", "message", "detail"):
            value = data.get(key)
            if isinstance(value, str) and value.strip():
                return value.strip()[:500]
            if isinstance(value, dict):
                msg = value.get("message")
                if isinstance(msg, str) and msg.strip():
                    return msg.strip()[:500]
                return json.dumps(value, ensure_ascii=False)[:500]
        inner = data.get("data")
        if isinstance(inner, dict):
            msg = inner.get("message")
            if isinstance(msg, str) and msg.strip():
                return msg.strip()[:500]
            name = data.get("name") or inner.get("name")
            if isinstance(name, str):
                return name
        name = data.get("name")
        if isinstance(name, str) and name.strip():
            return name.strip()
        return json.dumps(data, ensure_ascii=False)[:500]
    return text[:500]


def oc_request(method, path, body=None, timeout=30):
    payload = None
    if body is not None:
        payload = json.dumps(body, ensure_ascii=False).encode("utf-8")
    last_transport_error = None

    for attempt in (0, 1):
        try:
            state = OC.discover(force=(attempt == 1))
        except OpenCodeUnavailable:
            raise
        url = state["url"] + path
        headers = {
            "Authorization": _basic_auth(state["password"]),
            "Accept": "application/json",
        }
        if payload is not None:
            headers["Content-Type"] = "application/json; charset=utf-8"
        req = urllib.request.Request(url, data=payload, method=method, headers=headers)
        try:
            with LOCAL_OPENER.open(req, timeout=timeout) as resp:
                raw = resp.read()
                if not raw or not raw.strip():
                    return None
                return json.loads(raw.decode("utf-8-sig"))
        except urllib.error.HTTPError as e:
            raw = ""
            try:
                raw = e.read().decode("utf-8", "replace")
            except Exception:
                pass
            if e.code == 401 and attempt == 0:
                OC.invalidate()
                continue
            raise OpenCodeError(e.code, _extract_error_text(raw, "HTTP %s" % e.code))
        except (urllib.error.URLError, OSError, TimeoutError) as e:
            last_transport_error = e
            OC.invalidate()
            if attempt == 0:
                continue
            reason = getattr(e, "reason", e)
            raise OpenCodeUnavailable("Нет связи с сервисом OpenCode: %s" % reason)

    raise OpenCodeUnavailable("Нет связи с сервисом OpenCode: %s" % last_transport_error)


def open_oc_event_stream():
    last_error = None
    for attempt in (0, 1):
        try:
            state = OC.discover(force=(attempt == 1))
        except OpenCodeUnavailable:
            raise
        req = urllib.request.Request(
            state["url"] + "/api/event",
            headers={
                "Authorization": _basic_auth(state["password"]),
                "Accept": "text/event-stream",
                "Cache-Control": "no-cache",
            },
        )
        try:
            return LOCAL_OPENER.open(req, timeout=900)
        except urllib.error.HTTPError as e:
            raw = ""
            try:
                raw = e.read().decode("utf-8", "replace")
            except Exception:
                pass
            if e.code == 401 and attempt == 0:
                OC.invalidate()
                continue
            raise OpenCodeError(e.code, _extract_error_text(raw, "HTTP %s" % e.code))
        except (urllib.error.URLError, OSError, TimeoutError) as e:
            last_error = e
            OC.invalidate()
            if attempt == 0:
                continue
            raise OpenCodeUnavailable("Нет связи с сервисом OpenCode: %s" % getattr(e, "reason", e))
    raise OpenCodeUnavailable("Нет связи с сервисом OpenCode: %s" % getattr(last_error, "reason", last_error))


def _read_oc_event(resp):
    """Читает из SSE-потока OpenCode одно событие (data: {...}) и возвращает dict."""
    for raw in resp:
        try:
            line = raw.decode("utf-8", "replace").strip()
        except Exception:
            continue
        if not line or line.startswith(":"):
            continue
        if line.startswith("data:"):
            payload = line[5:].strip()
            if not payload:
                continue
            try:
                return json.loads(payload)
            except Exception:
                continue
    return None


# ===== HTTP-сервер моста =====


def get_agent_list():
    response = oc_request("GET", "/api/agent")
    items = response.get("data") if isinstance(response, dict) else None
    result = []
    if isinstance(items, list):
        for item in items:
            if not isinstance(item, dict) or item.get("hidden"):
                continue
            agent_id = item.get("id")
            if not agent_id:
                continue
            result.append(
                {
                    "id": agent_id,
                    "name": item.get("name") or agent_id,
                    "description": item.get("description") or "",
                    "mode": item.get("mode") or "primary",
                }
            )
    return result


def get_model_list():
    response = oc_request("GET", "/api/model")
    items = response.get("data") if isinstance(response, dict) else None
    models = []
    if not isinstance(items, list):
        return models
    for item in items:
        if not isinstance(item, dict):
            continue
        if item.get("enabled") is False:
            continue
        if (item.get("type") or "chat") != "chat":
            continue
        provider_id = item.get("providerID")
        model_id = item.get("id") or item.get("modelID")
        if not provider_id or not model_id:
            continue
        cost = item.get("cost") if isinstance(item.get("cost"), list) else []
        cost_entries = [c for c in cost if isinstance(c, dict)]
        is_free = bool(cost_entries) and all(
            (c.get("input") or 0) <= 0 and (c.get("output") or 0) <= 0 for c in cost_entries
        )
        variants = []
        for variant in item.get("variants") or []:
            if isinstance(variant, dict) and variant.get("id"):
                variants.append(variant.get("id"))
        models.append(
            {
                "id": str(model_id),
                "modelID": str(item.get("modelID") or model_id),
                "providerID": str(provider_id),
                "name": str(item.get("name") or model_id),
                "variants": variants,
                "free": is_free,
            }
        )
    return models


class DuetHandler(BaseHTTPRequestHandler):
    server_version = "DuetBridge/1.0"

    def log_message(self, fmt, *args):
        # Не засоряем консоль каждым запросом; ошибки логируем отдельно.
        pass

    # ----- Вспомогательное -----

    def _origin_allowed(self, origin):
        if origin is None:
            return True
        # "null"/file:// — локальный файл, about:blank и oc-preview:// — встроенный предпросмотр.
        if origin in ("null", "about:blank"):
            return True
        for prefix in (
            "file://",
            "oc-preview://",
            "http://127.0.0.1",
            "http://localhost",
        ):
            if origin.startswith(prefix):
                return True
        return False

    def _request_allowed(self):
        origin = self.headers.get("Origin")
        if self.command in ("GET", "HEAD", "OPTIONS"):
            return self._origin_allowed(origin)
        return self._origin_allowed(origin)

    def _send_cors(self):
        origin = self.headers.get("Origin")
        if origin and self._origin_allowed(origin):
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Vary", "Origin")

    def _send_json(self, status, obj):
        data = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self._send_cors()
        self.end_headers()
        try:
            self.wfile.write(data)
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError, OSError):
            pass

    def _send_error_json(self, status, message):
        self._send_json(status, {"error": message})

    def _read_json_body(self, max_bytes=MAX_BODY_BYTES):
        length_header = self.headers.get("Content-Length")
        try:
            length = int(length_header or "0")
        except ValueError:
            length = 0
        if length <= 0:
            return {}
        if length > max_bytes:
            raise ValueError("Слишком большой запрос")
        raw = self.rfile.read(length)
        if not raw:
            return {}
        data = json.loads(raw.decode("utf-8"))
        if not isinstance(data, dict):
            raise ValueError("Ожидался JSON-объект")
        return data

    def _serve_static(self, raw_path):
        path = urllib.parse.unquote(urllib.parse.urlsplit(raw_path).path)
        if path in ("", "/"):
            path = "/index.html"
        rel = path.lstrip("/").replace("\\", "/")
        parts = rel.split("/")
        if any(part in ("..", "") for part in parts):
            self._send_error_json(403, "Запрещено")
            return
        full = os.path.abspath(os.path.join(APP_DIR, *parts))
        if not (full == APP_DIR or full.startswith(APP_DIR + os.sep)):
            self._send_error_json(403, "Запрещено")
            return
        if not os.path.isfile(full):
            self._send_error_json(404, "Файл не найден")
            return
        content_type = mimetypes.guess_type(full)[0] or "application/octet-stream"
        if content_type.startswith("text/") or content_type in (
            "application/javascript",
            "application/json",
            "image/svg+xml",
        ):
            content_type += "; charset=utf-8"
        try:
            with open(full, "rb") as f:
                data = f.read()
        except OSError:
            self._send_error_json(500, "Не удалось прочитать файл")
            return
        self.send_response(200)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        try:
            self.wfile.write(data)
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError, OSError):
            pass

    # ----- HTTP-методы -----

    def do_OPTIONS(self):
        if not self._origin_allowed(self.headers.get("Origin")):
            self._send_error_json(403, "Источник не разрешён")
            return
        self.send_response(204)
        self._send_cors()
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Access-Control-Max-Age", "600")
        self.send_header("Content-Length", "0")
        self.end_headers()

    def do_GET(self):
        path = urllib.parse.urlsplit(self.path).path
        if path.startswith("/api/opencode/"):
            if not self._origin_allowed(self.headers.get("Origin")):
                self._send_error_json(403, "Источник не разрешён")
                return
            if path == "/api/opencode/status":
                self._handle_status()
                return
            self._send_error_json(404, "Неизвестный метод API")
            return
        if path.startswith("/api/"):
            self._send_error_json(404, "Неизвестный метод API")
            return
        self._serve_static(self.path)

    def do_HEAD(self):
        path = urllib.parse.urlsplit(self.path).path
        if path.startswith("/api/"):
            self.send_response(405)
            self.end_headers()
            return
        # Для простоты HEAD отдаёт те же заголовки без тела не критичен — используем GET-обработчик.
        self._serve_static(self.path)

    def do_POST(self):
        path = urllib.parse.urlsplit(self.path).path
        if not path.startswith("/api/opencode/"):
            self._send_error_json(404, "Неизвестный метод API")
            return
        if not self._origin_allowed(self.headers.get("Origin")):
            self._send_error_json(403, "Источник не разрешён")
            return
        try:
            max_bytes = MAX_TURN_BODY_BYTES if path == "/api/opencode/turn" else MAX_BODY_BYTES
            body = self._read_json_body(max_bytes)
        except Exception as e:
            self._send_error_json(400, "Некорректный запрос: %s" % e)
            return

        try:
            if path == "/api/opencode/session":
                self._handle_session_create(body)
            elif path == "/api/opencode/session/delete":
                self._handle_session_delete(body)
            elif path == "/api/opencode/turn":
                self._handle_turn(body)
            elif path == "/api/opencode/interrupt":
                self._handle_interrupt(body)
            elif path == "/api/opencode/permission":
                self._handle_permission(body)
            else:
                self._send_error_json(404, "Неизвестный метод API")
        except Exception as e:  # последняя линия защиты
            log("[duet] internal error:", repr(e))
            try:
                self._send_error_json(500, "Внутренняя ошибка моста: %s" % e)
            except Exception:
                pass

    # ----- Обработчики API -----

    def _handle_status(self):
        try:
            state = OC.discover()
            agents = get_agent_list()
            default_model = None
            try:
                response = oc_request("GET", "/api/model/default")
                model = response.get("data") if isinstance(response, dict) else None
                if isinstance(model, dict):
                    default_model = {
                        "id": model.get("id") or model.get("modelID"),
                        "providerID": model.get("providerID"),
                        "name": model.get("name") or model.get("id"),
                    }
            except Exception:
                default_model = None
            models = []
            try:
                models = get_model_list()
            except Exception:
                models = []
            default_directory = None
            try:
                loc = oc_request("GET", "/api/location")
                if isinstance(loc, dict):
                    default_directory = loc.get("directory")
            except Exception:
                default_directory = None
            self._send_json(
                200,
                {
                    "service": "duet-bridge",
                    "available": True,
                    "version": state.get("version") or "",
                    "agents": agents,
                    "models": models,
                    "defaultModel": default_model,
                    "defaultDirectory": default_directory,
                },
            )
        except Exception as e:
            self._send_json(200, {"service": "duet-bridge", "available": False, "error": str(e)})

    def _handle_session_create(self, body):
        agent_id = str(body.get("agent") or "").strip()
        if not agent_id:
            self._send_error_json(400, "Не указан агент OpenCode")
            return
        title = str(body.get("title") or "").strip() or "Дуэт"
        directory = str(body.get("directory") or "").strip()
        payload = {
            "agent": agent_id,
            "title": title[:120],
            # В чате агент не должен блокироваться интерактивной формой вопроса —
            # уточнения он может задать обычным текстом.
            "permissions": [{"action": "question", "resource": "*", "effect": "deny"}],
        }
        if directory:
            payload["location"] = {"directory": directory}
        raw_model = body.get("model")
        if isinstance(raw_model, dict):
            model_provider = str(raw_model.get("providerID") or "").strip()
            model_id = str(raw_model.get("id") or "").strip()
            model_variant = str(raw_model.get("variant") or "").strip()
            if model_provider and model_id:
                model_ref = {"providerID": model_provider, "id": model_id}
                if model_variant:
                    model_ref["variant"] = model_variant
                payload["model"] = model_ref
        try:
            response = oc_request("POST", "/api/session", payload)
            data = response.get("data") if isinstance(response, dict) else None
            if not isinstance(data, dict) or not data.get("id"):
                raise OpenCodeError(502, "OpenCode не вернул идентификатор сессии")
            location = data.get("location") if isinstance(data.get("location"), dict) else {}
            session_model = data.get("model") if isinstance(data.get("model"), dict) else None
            self._send_json(
                200,
                {
                    "id": data.get("id"),
                    "agent": data.get("agent") or agent_id,
                    "title": data.get("title") or title,
                    "directory": location.get("directory") or directory or None,
                    "model": session_model,
                },
            )
        except OpenCodeUnavailable as e:
            self._send_error_json(503, str(e))
        except OpenCodeError as e:
            self._send_error_json(502, e.message)

    def _handle_session_delete(self, body):
        session_id = str(body.get("sessionID") or "").strip()
        if not session_id:
            self._send_error_json(400, "Не указан sessionID")
            return
        try:
            oc_request("DELETE", "/api/session/%s" % urllib.parse.quote(session_id, safe=""))
            self._send_json(200, {"ok": True})
        except OpenCodeError as e:
            # Сессия уже удалена — для клиента это успех.
            if e.status == 404:
                self._send_json(200, {"ok": True})
            else:
                self._send_error_json(502, e.message)
        except OpenCodeUnavailable as e:
            self._send_error_json(503, str(e))

    def _handle_interrupt(self, body):
        session_id = str(body.get("sessionID") or "").strip()
        if not session_id:
            self._send_error_json(400, "Не указан sessionID")
            return
        try:
            response = oc_request(
                "POST",
                "/api/session/%s/interrupt" % urllib.parse.quote(session_id, safe=""),
                {},
                timeout=10,
            )
            interrupted = bool(response.get("interrupted")) if isinstance(response, dict) else False
            self._send_json(200, {"interrupted": interrupted})
        except OpenCodeUnavailable as e:
            self._send_error_json(503, str(e))
        except OpenCodeError as e:
            self._send_error_json(502 if e.status != 404 else 404, e.message)

    def _handle_permission(self, body):
        session_id = str(body.get("sessionID") or "").strip()
        request_id = str(body.get("requestID") or "").strip()
        decision = str(body.get("decision") or "").strip()
        if not session_id or not request_id:
            self._send_error_json(400, "Не указан sessionID или requestID")
            return
        if decision not in VALID_DECISIONS:
            self._send_error_json(400, "Недопустимое решение")
            return
        try:
            response = oc_request(
                "POST",
                "/api/session/%s/permission/%s/reply"
                % (urllib.parse.quote(session_id, safe=""), urllib.parse.quote(request_id, safe="")),
                {"decision": decision},
                timeout=15,
            )
            self._send_json(200, {"ok": True, "result": response})
        except OpenCodeUnavailable as e:
            self._send_error_json(503, str(e))
        except OpenCodeError as e:
            self._send_error_json(502 if e.status not in (400, 404) else e.status, e.message)

    # ----- Потоковый ход диалога -----

    def _sse_begin(self):
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream; charset=utf-8")
        self.send_header("Cache-Control", "no-cache, no-transform")
        self.send_header("X-Accel-Buffering", "no")
        self._send_cors()
        self.end_headers()

    def _sse_send(self, obj):
        payload = "data: " + json.dumps(obj, ensure_ascii=False) + "\n\n"
        try:
            self.wfile.write(payload.encode("utf-8"))
            self.wfile.flush()
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError, OSError):
            raise ClientGone()

    def _handle_turn(self, body):
        session_id = str(body.get("sessionID") or "").strip()
        text = body.get("text")
        if not session_id or not isinstance(text, str) or not text.strip():
            self._send_error_json(400, "Не указан sessionID или текст")
            return

        raw_files = body.get("files")
        prompt_files = []
        if isinstance(raw_files, list):
            for item in raw_files[:8]:
                if not isinstance(item, dict):
                    continue
                uri = item.get("uri")
                # Принимаем только data:-URL от браузера, чтобы нельзя было
                # подсунуть агенту произвольный локальный путь.
                if not isinstance(uri, str) or not uri.startswith("data:"):
                    continue
                if len(uri) > 32 * 1024 * 1024:
                    self._send_error_json(400, "Вложение слишком большое")
                    return
                entry = {"uri": uri}
                name = item.get("name")
                if isinstance(name, str) and name.strip():
                    entry["name"] = name.strip()[:200]
                prompt_files.append(entry)
        prompt_payload = {"text": text}
        if prompt_files:
            prompt_payload["files"] = prompt_files

        self._sse_begin()
        event_stream = None
        done_sent = False
        prompt_accepted = False
        interrupted_needed = False
        seen_text = set()
        seen_reasoning = set()
        tool_names = {}

        def send(obj):
            self._sse_send(obj)

        try:
            # 1. Подписываемся на события OpenCode и ждём подтверждения подключения.
            event_stream = open_oc_event_stream()
            first = _read_oc_event(event_stream)
            if first is None:
                raise OpenCodeUnavailable("Поток событий OpenCode недоступен")

            # 2. Отправляем сообщение в сессию.
            quoted = urllib.parse.quote(session_id, safe="")
            oc_request("POST", "/api/session/%s/prompt" % quoted, prompt_payload, timeout=120)
            prompt_accepted = True
            send({"type": "accepted"})

            # 3. Пересылаем события этой сессии, пока выполнение не завершится.
            while True:
                event = _read_oc_event(event_stream)
                if event is None:
                    raise OpenCodeUnavailable("Поток событий OpenCode завершился неожиданно")
                etype = event.get("type")
                data = event.get("data") if isinstance(event.get("data"), dict) else {}
                if data.get("sessionID") != session_id:
                    continue

                if etype == "session.step.started":
                    send(
                        {
                            "type": "start",
                            "agent": data.get("agent"),
                            "model": data.get("model") if isinstance(data.get("model"), dict) else None,
                            "assistantMessageID": data.get("assistantMessageID"),
                        }
                    )
                elif etype == "session.text.delta":
                    delta = data.get("delta") or ""
                    if delta:
                        seen_text.add((data.get("assistantMessageID"), data.get("ordinal")))
                        send({"type": "delta", "text": delta})
                elif etype == "session.text.ended":
                    key = (data.get("assistantMessageID"), data.get("ordinal"))
                    full_text = data.get("text") or ""
                    if full_text and key not in seen_text:
                        send({"type": "delta", "text": full_text})
                elif etype == "session.reasoning.delta":
                    delta = data.get("delta") or ""
                    if delta:
                        seen_reasoning.add((data.get("assistantMessageID"), data.get("ordinal")))
                        send({"type": "thinking", "text": delta})
                elif etype == "session.reasoning.ended":
                    key = (data.get("assistantMessageID"), data.get("ordinal"))
                    full_text = data.get("text") or ""
                    if full_text and key not in seen_reasoning:
                        send({"type": "thinking", "text": full_text})
                elif etype == "session.tool.input.started":
                    tool_id = data.get("id") or ""
                    name = data.get("name") or "инструмент"
                    tool_names[tool_id] = name
                    send({"type": "tool", "id": tool_id, "name": name, "status": "started"})
                elif etype == "session.tool.called":
                    tool_id = data.get("id") or ""
                    send(
                        {
                            "type": "tool",
                            "id": tool_id,
                            "name": tool_names.get(tool_id, "инструмент"),
                            "status": "called",
                        }
                    )
                elif etype == "session.tool.success":
                    tool_id = data.get("id") or ""
                    send(
                        {
                            "type": "tool",
                            "id": tool_id,
                            "name": tool_names.get(tool_id, "инструмент"),
                            "status": "success",
                        }
                    )
                elif etype == "session.tool.failed":
                    tool_id = data.get("id") or ""
                    error = data.get("error") if isinstance(data.get("error"), dict) else {}
                    send(
                        {
                            "type": "tool",
                            "id": tool_id,
                            "name": tool_names.get(tool_id, "инструмент"),
                            "status": "failed",
                            "error": error.get("message") or "",
                        }
                    )
                elif etype == "session.retry.scheduled":
                    error = data.get("error") if isinstance(data.get("error"), dict) else {}
                    attempt = data.get("attempt")
                    message = "Повторная попытка"
                    if attempt:
                        message += " %s" % attempt
                    if error.get("message"):
                        message += ": %s" % error.get("message")
                    send({"type": "status", "message": message})
                elif etype == "permission.asked":
                    send(
                        {
                            "type": "permission",
                            "request": {
                                "id": data.get("id"),
                                "sessionID": data.get("sessionID"),
                                "action": data.get("action") or "",
                                "resources": data.get("resources") or [],
                                "message": data.get("message") or "",
                            },
                        }
                    )
                elif etype == "permission.replied":
                    send({"type": "permission_resolved", "requestID": data.get("requestID")})
                elif etype == "session.execution.succeeded":
                    send({"type": "done", "ok": True, "aborted": False})
                    done_sent = True
                    break
                elif etype == "session.execution.failed":
                    error = data.get("error") if isinstance(data.get("error"), dict) else {}
                    send(
                        {
                            "type": "done",
                            "ok": False,
                            "aborted": False,
                            "error": error.get("message") or "Ошибка выполнения в OpenCode",
                        }
                    )
                    done_sent = True
                    break
                elif etype == "session.execution.interrupted":
                    send({"type": "done", "ok": False, "aborted": True})
                    done_sent = True
                    break
                elif etype == "session.idle":
                    # Страховка, если терминальное событие выполнения не пришло.
                    send({"type": "done", "ok": True, "aborted": False})
                    done_sent = True
                    break

        except ClientGone:
            if prompt_accepted and not done_sent:
                interrupted_needed = True
        except OpenCodeUnavailable as e:
            log("[duet] turn unavailable:", e)
            try:
                send({"type": "done", "ok": False, "aborted": False, "error": str(e)})
            except ClientGone:
                interrupted_needed = prompt_accepted
            done_sent = True
        except OpenCodeError as e:
            log("[duet] turn error:", e.status, e.message)
            try:
                send({"type": "done", "ok": False, "aborted": False, "error": e.message})
            except ClientGone:
                interrupted_needed = prompt_accepted
            done_sent = True
        except Exception as e:
            log("[duet] turn unexpected error:", repr(e))
            try:
                send({"type": "done", "ok": False, "aborted": False, "error": "Внутренняя ошибка моста: %s" % e})
            except ClientGone:
                pass
            done_sent = True
        finally:
            if event_stream is not None:
                try:
                    event_stream.close()
                except Exception:
                    pass
            if prompt_accepted and not done_sent:
                interrupted_needed = True
            if interrupted_needed:
                try:
                    oc_request(
                        "POST",
                        "/api/session/%s/interrupt" % urllib.parse.quote(session_id, safe=""),
                        {},
                        timeout=5,
                    )
                except Exception:
                    pass


class DuetServer(ThreadingHTTPServer):
    daemon_threads = True
    # На Windows SO_REUSEADDR позволяет двум серверам занять один порт,
    # поэтому там переиспользование адреса отключаем.
    allow_reuse_address = os.name != "nt"


def _is_duet_running(host, port):
    probe_host = host
    if probe_host in ("", "0.0.0.0", "::"):
        probe_host = "127.0.0.1"
    if ":" in probe_host and not probe_host.startswith("["):
        probe_host = "[%s]" % probe_host
    try:
        req = urllib.request.Request(
            "http://%s:%d/api/opencode/status" % (probe_host, port),
            headers={"Accept": "application/json"},
        )
        with LOCAL_OPENER.open(req, timeout=2.0) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            return isinstance(data, dict) and data.get("service") == "duet-bridge"
    except Exception:
        return False


def main():
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
        sys.stderr.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass

    parser = argparse.ArgumentParser(description="Локальный мост чата «Дуэт» к OpenCode")
    parser.add_argument("--host", default="127.0.0.1", help="Адрес прослушивания (по умолчанию 127.0.0.1)")
    parser.add_argument("--port", type=int, default=int(os.environ.get("DUET_PORT", "8787")), help="Порт (по умолчанию 8787)")
    parser.add_argument("--open", action="store_true", help="Открыть чат в браузере после запуска")
    args = parser.parse_args()

    url = "http://127.0.0.1:%d/" % args.port
    if args.host not in ("127.0.0.1", "localhost", "0.0.0.0"):
        url = "http://%s:%d/" % (args.host, args.port)

    try:
        server = DuetServer((args.host, args.port), DuetHandler)
    except OSError as e:
        if _is_duet_running(args.host, args.port):
            log("Мост «Дуэт» уже запущен: %s" % url)
            log("Открываю чат в браузере — второй экземпляр не нужен.")
            if args.open:
                try:
                    webbrowser.open(url)
                except Exception:
                    pass
            return 0
        log("Не удалось запустить мост на %s: %s" % (url, e))
        log(
            "Порт %d уже занят другой программой. Запустите с другим портом: python server.py --port %d"
            % (args.port, args.port + 1)
        )
        return 1

    log("Дуэт запущен: %s" % url)
    log("Мост OpenCode работает на %s:%d. Остановить: Ctrl+C." % (args.host, args.port))

    if args.open:
        threading.Timer(0.6, lambda: webbrowser.open(url)).start()

    try:
        server.serve_forever()
    except KeyboardInterrupt:
        log("\nОстановка моста…")
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
