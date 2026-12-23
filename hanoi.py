"""先に node server.js を起動します。Python標準ライブラリのみ使用。"""
import time
from lab_client import request_lab, run_lesson, LabError

BASE = "http://127.0.0.1:8765/hanoi/api/"


def api(action="state", **values):
    return request_lab(BASE, action, values)


def reset(disks=3):
    return api("reset", disks=disks)


def move(src, dst):
    """搬送が終わるまで待ち、更新後の状態を返します。"""
    state = api("move", src=src, dst=dst)
    expected = len(state["moves"]) + 1
    while state["motion"]:
        time.sleep(0.05)
        state = api()
    if len(state["moves"]) != expected or state["moves"][-1]["dst"] != dst:
        raise LabError("搬送中に実験が変更されました。")
    return state


def hanoi(n, src, dst, tmp):
    if n <= 0:
        return
    hanoi(n - 1, src, tmp, dst)
    state = move(src, dst)
    print(len(state["moves"]), src, "→", dst, state["pegs"])
    hanoi(n - 1, tmp, dst, src)


def main():
    disks = 3
    reset(disks)
    hanoi(disks, "A", "C", "B")


if __name__ == "__main__":
    run_lesson(main)
