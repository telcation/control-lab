"""node server.js を起動し、python robot.py で実行します。"""
import math
import time
from lab_client import request_lab, run_lesson

BASE = "http://127.0.0.1:8765/robot/api/"


def api(action="state", **values):
    return request_lab(BASE, action, values)


def controller(state):
    # 角度と角速度をラジアン単位に変換してPD制御します。
    error = math.radians(state["target"] - state["sensor"])
    velocity = math.radians(state["velocity"])
    return max(-14, min(14, 32 * error - 6 * velocity))


def main():
    api("reset")
    state = api("settings", mode="手動", target=90)
    for i in range(500):
        events = {150: {"load": 1}, 300: {"push": True}, 400: {"load": 0}}
        state = api("step", torque=controller(state), **events.get(i, {}))
        if i % 10 == 9:
            print(f'{state["seconds"]:5.2f} s  {state["angle"]:6.2f} deg  {state["torque"]:6.2f} Nm')
        time.sleep(0.02)


if __name__ == "__main__":
    run_lesson(main)
