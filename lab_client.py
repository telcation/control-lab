"""3つの実験室で共通の、ローカルサーバー専用クライアント。"""
import json
from urllib.error import HTTPError, URLError
from urllib.request import ProxyHandler, Request, build_opener

# 学校の外部接続用プロキシを、このPC内の通信だけで除外する。
_local = build_opener(ProxyHandler({}))


class LabError(ValueError):
    """実験室への接続またはAPIの入力に関するエラー。"""


def request_lab(base, action, values):
    body = None if action == "state" else json.dumps(values, allow_nan=False).encode()
    request = Request(base + action, data=body, headers={"Content-Type": "application/json"})
    try:
        with _local.open(request, timeout=5) as response:
            return json.load(response)
    except HTTPError as exc:
        try:
            message = json.load(exc)["error"]
        except (ValueError, TypeError, KeyError):
            message = "ポート8765で制御体験ラボが起動しているか確認してください。"
        raise LabError(f"{message}（HTTP {exc.code}）") from None
    except (URLError, OSError):
        raise LabError("サーバーに接続できません。教材フォルダで node server.js を起動し、別のターミナルで再実行してください。") from None
    except ValueError:
        raise LabError("制御体験ラボの応答を読み取れません。サーバーの起動先を確認してください。") from None


def run_lesson(main):
    try:
        main()
    except LabError as exc:
        raise SystemExit(f"実験を停止しました。{exc}") from None
    except KeyboardInterrupt:
        raise SystemExit("実験を中断しました。") from None
