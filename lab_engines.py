"""3つの実験室の計算部分。server.py が使います。演習で書き換える必要はありません。

ブラウザ版の engine.js、arm-engine.js、hanoi-engine.js と同じ計算です。
計算式や初期値を変えるときは、両方を同じ内容に変更してください。
"""
import math


def clamp(value, low, high):
    return min(high, max(low, value))


def is_number(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)


def check(values, ranges, choices, flags):
    """設定名と値を確認する。1つでも誤りがあれば何も変更しない。"""
    for key, value in values.items():
        if key in ranges:
            low, high = ranges[key]
            if not is_number(value) or not low <= value <= high:
                raise ValueError(f"{key} は {low} から {high} の数値で指定してください。")
        elif key in choices:
            if isinstance(value, bool) or value not in choices[key]:
                raise ValueError(f"{key} の値が正しくありません。APIの設定一覧を確認してください。")
        elif key not in flags or not isinstance(value, bool):
            raise ValueError(f"{key} の設定名または値が正しくありません。APIの設定一覧を確認してください。")


# ---------------------------------------------------------------- 空調

def operating_watts(power, inverter):
    load = power / 100
    return 1200 * load * (1 - 0.8 * load * (1 - load) if inverter else 1)


def int32(value):
    value &= 0xFFFFFFFF
    return value - 0x100000000 if value & 0x80000000 else value


def sensor_noise(minute):
    """全方式で同じ時刻に同じ値になる、-1以上1未満の測定誤差。"""
    n = int32(minute * 0x9E3779B1)
    n = int32(int32(n ^ ((n & 0xFFFFFFFF) >> 16)) * 0x45D9F3B)
    return n / 2147483648


class RoomUnit:
    """1つの制御方式で動く、1つの部屋。"""

    RANGES = {"price": (0, 1000), "startWh": (0, 100), "target": (16, 30), "outside": (-5, 40),
              "kp": (0, 30), "ki": (0, 5), "kd": (0, 20), "band": (0.1, 3), "manual": (0, 100)}
    CHOICES = {"direction": (-1, 0, 1), "mode": ("ON/OFF", "ヒステリシス", "P", "PI", "PID", "手動")}
    FLAGS = ("paused", "open", "away", "blackout", "inverter")

    def __init__(self):
        self.reset()

    def reset(self):
        self.s = {
            "manual": 100, "last": 1, "temp": 18, "target": 24, "outside": 15, "mode": "PID",
            "kp": 24, "ki": 0.4, "kd": 16, "band": 1, "direction": 1, "open": False,
            "blackout": False, "away": False, "paused": True, "t": 0, "inverter": True,
            "comfortMinutes": 0, "sensor": 18, "thermalPower": 0, "runMinutes": 0, "startupWh": 0,
            "errorSum": 0, "starts": 0, "lastPower": 0, "runKwh": 0, "startKwh": 0, "price": 31,
            "startWh": 5, "cost": 0, "startCost": 0,
        }
        self.history = [[18, 24]]
        self.costs = [0]
        self.powers = [0]
        self.thermal = [0]
        self.restart()

    def restart(self):
        self.s.update(integral=0, previous=None, on=False)

    def control(self, advance):
        s = self.s
        if not s["direction"] or s["blackout"] or s["away"]:
            return 0
        mode = s["mode"]
        if mode == "手動":
            return s["manual"]
        error = s["direction"] * (s["target"] - s["sensor"])
        if mode == "ON/OFF":
            return 100 if error > 0 else 0
        if mode == "ヒステリシス":
            on = error >= s["band"] or (error > -s["band"] and s["on"])
            if advance:
                s["on"] = on
            return 100 if on else 0
        if mode == "P":
            return clamp(s["kp"] * error, 0, 100)
        d = 0 if s["previous"] is None else error - s["previous"]
        integral = clamp(s["integral"] + error, 0, 100 / s["ki"]) if s["ki"] else 0
        if advance:
            s["integral"] = integral
            s["previous"] = error
        return clamp(s["kp"] * error + s["ki"] * integral + (s["kd"] * d if mode == "PID" else 0), 0, 100)

    def step(self):
        """仮想の1分だけ進める。"""
        s = self.s
        power = self.control(True)
        running = operating_watts(power, s["inverter"]) / 60000
        if power > 0 and s["lastPower"] == 0:
            s["starts"] += 1
        s["runMinutes"] = s["runMinutes"] + 1 if power > 0 else 0
        s["startupWh"] = s["startWh"] * {1: 0.6, 2: 0.3, 3: 0.1}.get(s["runMinutes"], 0)
        startup = s["startupWh"] / 1000
        s["runKwh"] += running
        s["startKwh"] += startup
        s["startCost"] += startup * s["price"]
        s["cost"] += (running + startup) * s["price"]
        s["lastPower"] = power
        # 冷暖房の効果は指令より遅れて変わり、停止後も余熱が残る。
        s["thermalPower"] += (s["direction"] * power - s["thermalPower"]) * 0.28
        s["temp"] += ((s["outside"] - s["temp"]) * (0.07 if s["open"] else 0.012)
                      + s["thermalPower"] * 0.0024)
        deviation = abs(s["temp"] - s["target"])
        s["errorSum"] += deviation
        if deviation <= 0.5:
            s["comfortMinutes"] += 1
        s["t"] += 1
        s["sensor"] = s["temp"] + 0.15 * sensor_noise(s["t"])
        for log, value in ((self.history, [s["temp"], s["target"]]), (self.costs, s["cost"]),
                           (self.powers, power), (self.thermal, s["thermalPower"])):
            log.append(value)
            if len(log) > 121:
                log.pop(0)

    def update(self, values, keep_manual=False):
        check(values, self.RANGES, self.CHOICES, self.FLAGS)
        s = self.s
        changed = any(k in values and values[k] != s[k] for k in ("mode", "direction", "away", "blackout"))
        entering_manual = values.get("mode") == "手動" and s["mode"] != "手動"
        s.update(values)
        if (s["mode"] == "手動" and "manual" not in values
                and (entering_manual or (values.get("direction") and not keep_manual))):
            s["manual"] = 100
        if s["direction"]:
            s["last"] = s["direction"]
        if changed:
            self.restart()

    def snapshot(self):
        s = self.s
        power = self.control(False)
        return {
            **s, "iTerm": s["ki"] * s["integral"],
            "comfortRate": 100 * s["comfortMinutes"] / s["t"] if s["t"] else None,
            "watts": operating_watts(power, s["inverter"]), "kwh": s["runKwh"] + s["startKwh"],
            "power": power, "history": self.history[:], "costHistory": self.costs[:],
            "powerHistory": self.powers[:], "thermalHistory": self.thermal[:],
        }


class Room:
    """操作する部屋と、同じ条件で並行運転する6方式の部屋。"""

    COMPARED = ("mode", "starts", "cost", "startCost", "iTerm", "comfortRate", "comfortMinutes", "temp",
                "lastPower", "sensor", "thermalPower", "powerHistory", "thermalHistory", "history", "costHistory")

    def __init__(self):
        self.main = RoomUnit()
        self.demo = True
        self.trials = [(mode, RoomUnit()) for mode in ("ON/OFF", "ヒステリシス", "PID", "P", "手動", "PI")]
        self.reset()

    @property
    def paused(self):
        return self.main.s["paused"]

    def reset(self):
        mode = self.main.s["mode"]
        self.main.reset()
        self.main.update({"mode": mode})
        for mode, unit in self.trials:
            unit.reset()
            unit.update({"mode": mode})

    def update(self, values):
        shared = {k: v for k, v in values.items() if k != "mode"}
        to_demo = values.get("mode") == "デモ"
        self.main.update(shared if to_demo else values, to_demo if "mode" in values else self.demo)
        if "mode" in values:
            self.demo = to_demo
        automatic = {k: v for k, v in shared.items() if k != "manual"}
        for mode, unit in self.trials:
            unit.update({**shared, "manual": self.main.s["manual"]} if mode == "手動" else automatic)

    def step(self):
        self.main.step()
        for _, unit in self.trials:
            unit.step()

    def snapshot(self):
        comparison = []
        for _, unit in self.trials:
            state = unit.snapshot()
            row = {key: state[key] for key in self.COMPARED}
            row["meanError"] = state["errorSum"] / state["t"] if state["t"] else 0
            comparison.append(row)
        state = self.main.snapshot()
        return {**state, "activeMode": state["mode"], "mode": "デモ" if self.demo else state["mode"],
                "comparison": comparison}


# ---------------------------------------------------------------- ロボットアーム

class Arm:
    MODES = ("手動", "ON/OFF", "P", "PI", "PD", "PID")
    RANGES = {"target": (0, 180), "load": (0, 2), "friction": (0, 4), "kp": (0, 80), "ki": (0, 60),
              "kd": (0, 20), "torque": (-20, 20), "maxTorque": (1, 20), "noise": (0, 2)}
    CHOICES = {"mode": MODES + ("デモ",)}
    FLAGS = ("paused", "blackout", "push")
    RAD = math.pi / 180
    DT = 0.02

    def __init__(self):
        self.s = {"mode": "デモ"}
        self.reset()

    @property
    def paused(self):
        return self.s["paused"]

    def reset(self):
        self.s = {"mode": self.s["mode"], "paused": True, "t": 0, "target": 90, "load": 0.5,
                  "friction": 0.55, "kp": 32, "ki": 14, "kd": 6, "torque": 0, "maxTorque": 14,
                  "noise": 0, "blackout": False, "push": False}
        self.arms = [{"mode": mode, "angle": 0, "velocity": 0, "integral": 0, "torque": 0,
                      "energy": 0, "within": 0, "history": [[0, 0, 90, 0]]} for mode in self.MODES]

    def sensor(self, arm):
        return arm["angle"] + self.s["noise"] * math.sin(self.s["t"] * 17.31)

    def command(self, arm):
        s, mode = self.s, arm["mode"]
        error = (s["target"] - self.sensor(arm)) * self.RAD
        sign = (error > 0) - (error < 0)
        if s["blackout"]:
            arm["integral"] = 0
            return 0
        if mode == "手動":
            return s["torque"]
        if mode == "ON/OFF":
            return sign * s["maxTorque"]
        command = s["kp"] * error - (s["kd"] * arm["velocity"] * self.RAD if "D" in mode else 0)
        if "I" in mode and s["ki"]:
            limit = s["maxTorque"] / s["ki"]
            following = clamp(arm["integral"] + self.DT * error, -limit, limit)
            # 出力が上限に達しているときは積分を増やさない。
            if (command + s["ki"] * following) * sign <= s["maxTorque"]:
                arm["integral"] = following
            return command + s["ki"] * arm["integral"]
        arm["integral"] = 0
        return command

    def step(self):
        """20ミリ秒だけ進める。"""
        s, dt = self.s, self.DT
        inertia = 0.8 * 0.6 * 0.6 / 3 + s["load"] * 0.6 * 0.6
        weight = 9.81 * (0.8 * 0.3 + s["load"] * 0.6)
        for arm in self.arms:
            torque = arm["torque"] = clamp(self.command(arm), -s["maxTorque"], s["maxTorque"])
            q = arm["angle"] * self.RAD
            w = arm["velocity"] * self.RAD
            if s["push"]:
                w -= 0.65 / inertia
            for _ in range(5):
                w += (torque - weight * math.sin(q) - s["friction"] * w) / inertia * dt / 5
                q += w * dt / 5
                if q < 0 or q > math.pi:
                    q = clamp(q, 0, math.pi)
                    w = 0
                arm["energy"] += (max(0, torque * w) + 0.12 * torque ** 2) * dt / 5
            arm["angle"] = q / self.RAD
            arm["velocity"] = w / self.RAD
            if abs(arm["angle"] - s["target"]) <= 2:
                arm["within"] += 1
            if (s["t"] + 1) % 5 == 0:
                arm["history"].append([(s["t"] + 1) * dt, arm["angle"], s["target"], torque])
                if len(arm["history"]) > 101:
                    arm["history"].pop(0)
        s["push"] = False
        s["t"] += 1

    def update(self, values):
        check(values, self.RANGES, self.CHOICES, self.FLAGS)
        self.s.update(values)

    def snapshot(self):
        s = self.s
        comparison = [{**arm, "history": arm["history"][:], "sensor": self.sensor(arm),
                       "accuracy": 100 * arm["within"] / s["t"] if s["t"] else 0,
                       "error": s["target"] - arm["angle"]} for arm in self.arms]
        active = next((arm for arm in comparison if arm["mode"] == s["mode"]), comparison[-1])
        return {**s, **active, "mode": s["mode"], "activeMode": active["mode"], "seconds": s["t"] * self.DT,
                "manualTorque": s["torque"], "comparison": comparison}


# ---------------------------------------------------------------- ハノイの塔

class Hanoi:
    PEGS = ("A", "B", "C")

    def __init__(self):
        self.s = {"speed": 1}
        self.reset(3)

    def reset(self, disks):
        if not is_number(disks) or disks not in (3, 4, 5):
            raise ValueError("円盤は3〜5枚です。")
        disks = int(disks)
        self.s = {"disks": disks, "pegs": {"A": list(range(disks, 0, -1)), "B": [], "C": []},
                  "speed": self.s["speed"], "paused": False, "elapsed": 0, "arm": "B", "motion": None,
                  "moves": [], "solved": False}
        self.queue = []

    def begin(self, src, dst):
        s = self.s
        if src not in self.PEGS or dst not in self.PEGS or src == dst:
            raise ValueError("異なる2本の柱を選んでください。")
        source, target = s["pegs"][src], s["pegs"][dst]
        if not source:
            raise ValueError("移動元に円盤がありません。")
        if target and target[-1] < source[-1]:
            raise ValueError("小さい円盤の上に大きい円盤は置けません。")
        s["motion"] = {"src": src, "dst": dst, "disk": source[-1], "from": s["arm"],
                       "sourceLevel": len(source) - 1, "destLevel": len(target), "time": 0}
        s["paused"] = False
        s["solved"] = False

    def solve(self):
        position = {disk: peg for peg in self.PEGS for disk in self.s["pegs"][peg]}

        def place(n, dst):
            if n == 0:
                return
            src = position[n]
            if src != dst:
                spare = next(p for p in self.PEGS if p not in (src, dst))
                place(n - 1, spare)
                self.queue.append((src, dst))
                position[n] = dst
            place(n - 1, dst)

        place(self.s["disks"], "C")
        if self.queue:
            self.begin(*self.queue.pop(0))

    def advance(self, seconds):
        s = self.s
        if s["paused"]:
            return
        dt = seconds * s["speed"]
        while s["motion"] and dt > 0:
            motion = s["motion"]
            used = min(dt, 3 - motion["time"])
            motion["time"] += used
            dt -= used
            s["elapsed"] += used
            if motion["time"] < 3:
                break
            s["pegs"][motion["dst"]].append(s["pegs"][motion["src"]].pop())
            s["arm"] = motion["dst"]
            s["moves"].append({key: motion[key] for key in ("src", "dst", "disk")})
            s["motion"] = None
            s["solved"] = len(s["pegs"]["C"]) == s["disks"]
            if self.queue:
                self.begin(*self.queue.pop(0))

    def command(self, action, data):
        s = self.s
        if action == "reset":
            self.reset(data.get("disks", s["disks"]))
        elif action == "speed":
            speed = data.get("speed")
            if not is_number(speed) or speed not in (0.5, 1, 2, 4):
                raise ValueError("速度が範囲外です。")
            s["speed"] = speed
        elif action == "pause":
            if not s["motion"] or not isinstance(data.get("paused"), bool):
                raise ValueError("搬送中に操作してください。")
            s["paused"] = data["paused"]
        elif action in ("move", "solve"):
            if s["motion"]:
                raise ValueError("搬送が終了するまでお待ちください。")
            if action == "move":
                self.begin(data.get("src"), data.get("dst"))
            else:
                self.solve()
        else:
            raise ValueError("操作が不明です。")

    def snapshot(self):
        s = self.s
        return {**s, "minimum": 2 ** s["disks"] - 1, "remaining": len(self.queue) + bool(s["motion"])}
