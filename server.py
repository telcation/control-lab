"""機械を動かして学ぶ制御とアルゴリズムのサーバー。PyCharmでこのファイルを右クリックして「実行」します。

Pythonの標準ライブラリだけで動きます。演習で書き換える必要はありません。
"""
import errno
import json
import os
import socket
import socketserver
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler
from pathlib import Path

from lab_engines import Arm, Hanoi, Room

HOST = "127.0.0.1"
PORT = 8765
BASE = f"http://{HOST}:{PORT}"
FOLDER = Path(__file__).resolve().parent
TYPES = {".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8",
         ".js": "text/javascript; charset=utf-8", ".png": "image/png"}
# ブラウザに渡すファイル。ここにないファイルは公開しない。
FILES = {"index.html", "guide.html", "python.html", "living.html", "robot.html", "hanoi.html",
         "lab.css", "room.css", "hanoi.css", "engine.js", "arm-engine.js", "hanoi-engine.js",
         "room.js", "robot.js", "hanoi.js", "stepper.js", "class_logo.png"}
MAX_BODY = 4096
UNKNOWN = "APIのURLと操作名を確認してください。"

lock = threading.Lock()
room, arm, hanoi = Room(), Arm(), Hanoi()
hanoi_clock = time.perf_counter()


class ApiError(Exception):
    def __init__(self, status, message):
        super().__init__(message)
        self.status = status


def sync_hanoi():
    global hanoi_clock
    now = time.perf_counter()
    hanoi.advance(now - hanoi_clock)
    hanoi_clock = now


def run_clock():
    """「再開」中の空調を0.5秒ごと、アームを0.02秒ごとに進める。"""
    clocks = [[room, 0.5, 0.0], [arm, 0.02, 0.0]]
    last = time.perf_counter()
    while True:
        time.sleep(0.01)
        now = time.perf_counter()
        passed, last = min(1.0, now - last), now
        with lock:
            for clock in clocks:
                lab, interval, rest = clock
                rest = 0.0 if lab.paused else rest + passed
                while rest >= interval:
                    lab.step()
                    rest -= interval
                clock[2] = rest


def step_lab(lab, data):
    settings = dict(data)
    count = settings.pop("count", 1)
    if isinstance(count, bool) or not isinstance(count, (int, float)) or count != int(count) or not 1 <= count <= 1000:
        raise ApiError(400, "count は 1 から 1000 の整数で指定してください。")
    if not lab.paused or "paused" in settings:
        raise ApiError(409, "自動運転中はステップ実行できません。ブラウザで「一時停止」を押してから再実行してください。"
                            "step には paused を指定しないでください。")
    lab.update(settings)
    for _ in range(int(count)):
        lab.step()


def call_api(method, path, data):
    """APIを1回実行し、最新の状態を返す。"""
    if path.startswith("/hanoi/api/"):
        action = path.removeprefix("/hanoi/api/")
        sync_hanoi()
        if method == "POST":
            hanoi.command(action, data)
        elif action != "state":
            raise ApiError(404, UNKNOWN)
        return hanoi.snapshot()
    if path.startswith("/robot/api/"):
        lab, action = arm, path.removeprefix("/robot/api/")
    elif path.startswith("/api/"):
        lab, action = room, path.removeprefix("/api/")
    else:
        raise ApiError(404, UNKNOWN)
    if (method, action) == ("POST", "settings"):
        lab.update(data)
    elif (method, action) == ("POST", "reset"):
        if data:
            raise ApiError(400, "初期化には空のオブジェクト {} を送ってください。")
        lab.reset()
    elif (method, action) == ("POST", "step"):
        step_lab(lab, data)
    elif (method, action) != ("GET", "state"):
        raise ApiError(404, UNKNOWN)
    return lab.snapshot()


def reject_constant(name):
    raise ValueError(name)


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    disable_nagle_algorithm = True

    def reply(self, status, body, content_type="application/json; charset=utf-8"):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Frame-Options", "DENY")
        self.end_headers()
        self.wfile.write(body)

    def reply_json(self, status, value):
        self.reply(status, json.dumps(value, ensure_ascii=False).encode())

    def read_body(self):
        try:
            length = int(self.headers.get("Content-Length", 0))
        except ValueError:
            length = -1
        if not 0 <= length <= MAX_BODY:
            self.close_connection = True
            raise ApiError(413, "送信データが大きすぎるか、長さが不明です。")
        return self.rfile.read(length)

    def check_source(self):
        """このPCで開いた教材の画面とPython以外からの操作を断る。"""
        origin = self.headers.get("Origin")
        if self.headers.get("Host") != f"{HOST}:{PORT}" or origin not in (None, BASE):
            raise ApiError(403, f"{BASE}/ を開いてください。")

    def handle_request(self, method):
        try:
            body = self.read_body()
            self.check_source()
            name = self.path.lstrip("/") or "index.html"
            if method == "GET" and name in FILES:
                self.send_page(name)
                return
            data = {}
            if method == "POST":
                if self.headers.get("Content-Type", "").split(";")[0].strip() != "application/json":
                    raise ApiError(415, "Content-Type を application/json にしてください。")
                try:
                    data = json.loads(body, parse_constant=reject_constant)
                except ValueError:
                    raise ApiError(400, "JSONの書き方が正しくありません。") from None
                if not isinstance(data, dict):
                    raise ApiError(400, "JSONオブジェクトを送ってください。")
            with lock:
                state = call_api(method, self.path, data)
                answer = json.dumps(state, ensure_ascii=False).encode()
            self.reply(200, answer)
        except ApiError as exc:
            self.reply_json(exc.status, {"error": str(exc)})
        except ValueError as exc:
            self.reply_json(400, {"error": str(exc)})
        except ConnectionError:
            self.close_connection = True  # ブラウザやPythonが途中で閉じた場合

    def send_page(self, name):
        try:
            content = (FOLDER / name).read_bytes()
        except OSError:
            message = f"{name} を読み込めません。教材をクローンし直してください。"
            print(message)
            raise ApiError(404, message) from None
        self.reply(200, content, TYPES[Path(name).suffix])

    def do_GET(self):
        self.handle_request("GET")

    def do_POST(self):
        self.handle_request("POST")

    def log_message(self, *args):
        pass  # 通信のたびに表示が流れないようにする


class LabServer(socketserver.ThreadingTCPServer):
    daemon_threads = True
    # Windowsでは二重起動を検出できるように、ポートの共有を許可しない。
    allow_reuse_address = os.name != "nt"
    allow_reuse_port = False

    def server_bind(self):
        if os.name == "nt":
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        super().server_bind()

    def handle_error(self, request, client_address):
        if not isinstance(sys.exc_info()[1], (ConnectionError, TimeoutError)):
            super().handle_error(request, client_address)


def main():
    try:
        server = LabServer((HOST, PORT), Handler)
    except OSError as exc:
        if exc.errno in (errno.EADDRINUSE, errno.EACCES):
            raise SystemExit(f"ポート{PORT}は使用中です。すでに起動している場合は {BASE}/ を開いてください。"
                             "起動し直す場合は、先に動いているサーバーを停止してください。") from None
        raise SystemExit(f"サーバーを起動できませんでした。{exc}") from None
    threading.Thread(target=run_clock, daemon=True).start()
    print(f"サーバーを起動しました。ブラウザで {BASE}/ を開いてください。")
    print("終了するときは、PyCharmの停止ボタン（赤い四角）を押します。")
    with server:
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            print("サーバーを停止しました。")


if __name__ == "__main__":
    main()
