"""先に node server.js を起動してください。Python 3 の標準ライブラリのみ使用。"""
import time
from lab_client import request_lab, run_lesson

BASE = "http://127.0.0.1:8765/api/"


def api(action="state", **values):
    return request_lab(BASE, action, values)


def controller(temp, target):
    # ここを自分の制御方法に変更する。暖房出力は 0～100 %。
    return min(100, max(0, 20 * (target - temp)))


def main():
    api("reset")
    api("settings", mode="手動", direction=1, target=24, outside=15)
    events = {
        20: {"open": True}, 35: {"open": False},
        50: {"blackout": True}, 60: {"blackout": False},
        75: {"away": True}, 85: {"away": False},
    }
    for i in range(110):
        state = api()
        command = controller(state["sensor"], state["target"])
        result = api("step", manual=command, **events.get(i, {}))
        print(f'{result["t"]:3}  {result["temp"]:5.2f} ℃  '
              f'指令 {command:5.1f}%  出力 {result["power"]:5.1f}%')
        time.sleep(0.3)  # ブラウザで観察するための待ち時間


if __name__ == "__main__":
    run_lesson(main)
