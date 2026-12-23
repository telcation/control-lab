# 空調実験室 ｜ 受講者向けAPI

各自のPCで1つの部屋を動かします。ブラウザとPythonは同じ部屋を操作します。複数のタブやプログラムを開くと設定を共有します。外部への公開や実機との通信は行いません。

## 準備と起動

1. ZIPを展開し、Node.js 22以上とPython 3.10以上が使える環境で、展開先のターミナルから `node server.js` を実行します。追加パッケージは不要です。
2. ブラウザで http://127.0.0.1:8765/living.html を開き、「API 接続中」を確認します。サーバー起動時はデモで一時停止しています。初期化では選択中の方式を保持します。接続済みの実験はページを開き直しても継続します。HTMLを直接開くとAPIと同期しない単独版になります。
3. もう一つのターミナルで同じフォルダから `python lesson.py` を実行します。現在の実験を初期化し、暖房中に開窓、停電、外出を順番に発生させます。実行中はブラウザの再開ボタンを押さずに観察します。
4. lesson.py の controller を書き換えて再実行します。例えば `return 100 if temp < target else 0` にするとON/OFF制御になります。終了時はサーバー側で Ctrl+C を押します。状態は終了時に消えます。

## Pythonで独自の実験を作る

lesson.py と同じ場所に別の .py ファイルを作ります。次の例では冷房を使い、30ステップ後に窓を開けます。

```python
from lesson import api

api("reset")
s = api("settings", mode="手動", direction=-1, outside=34, target=25)
for i in range(60):
    power = min(100, max(0, 15 * (s["temp"] - s["target"])))
    s = api("step", manual=power, open=i >= 30)
    print(s["t"], s["temp"], s["power"])
```

ブラウザが閉じていても実行できます。高速実行時は途中の画面更新が省略されます。実験後にグラフを確認してください。

## HTTP仕様

基点は `http://127.0.0.1:8765/api/` です。POST は Content-Type を application/json にしてJSONオブジェクトを送ります。成功時はすべて最新状態をJSONで返します。

|操作|Python|動作|
|---|---|---|
|GET state|api()|現在の状態を取得|
|POST reset|api("reset")|空オブジェクトを送信。mode と activeMode を保ち、他の設定・履歴を初期化して一時停止|
|POST settings|api("settings", paused=False)|指定項目だけを変更。自動運転では0.5秒に1回更新|
|POST step|api("step", manual=60, count=5)|一時停止中に設定を反映して1〜1000ステップ進める。count省略時は1。pausedは指定不可|

|設定項目|値|
|---|---|
|mode|手動、ON/OFF、ヒステリシス、P、PI、PID、デモ|
|direction|1 暖房、0 停止、-1 冷房|
|manual|手動モードの出力指令 0〜100 %。手動への切り替え時と手動で暖房・冷房を指示したときは100%。デモでは暖房・冷房を変更しても指定中の手動出力を維持します。同時にmanualを指定するとその値を優先します。|
|target / outside|設定温度 16〜30 ℃ / 外気温 -5〜40 ℃|
|open / blackout / away|開窓 / 停電 / 外出。各 true で発生、false で解除|
|paused|true で一時停止、false で自動進行|
|kp / ki / kd / band|比例 0〜30 / 積分 0〜5 / 微分 0〜20 / ヒステリシス片幅 0.1〜3 ℃|

応答には設定のほか、temp（室温）、t（経過ステップ）、power（現在の条件で次に適用する出力 %）、history（直近最大121点の [室温, 設定温度]）が含まれます。停電・外出・停止中は手動指令に関係なく出力がゼロになります。paused は時間の進行だけを止めます。

入力不正は400、自動進行中のstepは409、JSON以外の形式は415です。409の場合は先に `api("settings", paused=True)` を実行します。

## 仮想電気代の演習

1ステップを仮想の1分とし、出力100%で1.2 kW、50%で標準0.48 kW（効率補正オフで0.6 kW）と仮定します。停止から出力が正になったステップ（初回を含む）から連続運転の最初の3分間に startWh の60%、30%、10%を順に加算します。途中停止時は残りを加算せず、再起動で最初から計算します。停止中の消費はゼロです。制御方式に関係なく同じ計算を使います。

- 1分の料金（円）＝（運転電力 W ÷ 60000 ＋ startupWh ÷ 1000）× price。出力率は0〜1です。
- price は仮想単価（初期値31円/kWh、範囲0〜1000）、startWh は起動時の追加消費（初期値5 Wh、範囲0〜100）。settings または step で変更でき、変更後のステップに適用されます。
- cost は累計料金（円）、startCost はそのうちの起動料金、kwh は累計電力量、runKwh と startKwh は運転分と起動分、starts は起動回数、lastPower は直前に適用した出力（%）です。reset で累計と設定を初期化します。
- comparison はON/OFF・ヒステリシス・PID・P・手動・PIの並行実験結果です。実験開始から同じ時間、外乱、設定温度、運転方向、単価を使い、各方式の室温と料金を独立に計算します。ゲインや幅の変更は該当方式に反映されます。手動出力は手動の比較グラフに反映します。各要素の meanError は開始からの平均絶対温度差です。比較表のチェックを外すと表示額から起動分を除きます。初期化で全方式が同時にリセットされます。

次の例では現在の部屋を初期化して各方式を比較します。起動時消費を0と5で変え、温度のずれも一緒に確認してください。起動時消費は教材用の仮定であり、実機での節約額を示しません。

```python
from lesson import api

for wh in [0, 5]:
    for mode in ["ON/OFF", "ヒステリシス", "P", "PI", "PID"]:
        api("reset")
        r = api("step", mode=mode, startWh=wh, count=120)
        error = sum(abs(t - goal) for t, goal in r["history"][1:]) / 120
        print(wh, mode, r["starts"], round(r["cost"] + 1e-10, 2), round(error, 2))
```

## デモとグラフ

「制御方式」で「デモ」を選ぶか、Pythonで `api("settings", mode="デモ")` を実行します。一時停止中は「再開」または「1ステップ」で進めます。デモは表示の切り替えです。リビングとその累計メーターは切り替え前の制御方式（activeMode）を継続します。各比較グラフは初期化時から独立して動く6方式の履歴を表示します。

室温と設定温度は左軸、起動分込みの累計電気代は右軸です。history と costHistory は同じ時刻の直近最大121点で、各 comparison 要素にも含まれます。起動分のチェックは表のみに適用されます。

## 熱慣性とセンサー

temp は真の室温、sensor は全方式で同じ時刻に同じ誤差（±0.15℃以内）を加えた測定値です。初期化すると同じ系列を再現します。自動制御と lesson.py は sensor を使い、温度グラフと平均温度差は temp を使います。

powerHistory は適用した出力（%）、thermalHistory は実際の冷暖房効果（暖房が正、冷房が負）の履歴です。グラフは効果の絶対値を表示します。thermalPower は最新の効果、startupWh は直前の1分間の追加電力量です。余熱に電気代はかかりません。各係数は実機の測定値ではなく演習用です。

## PI制御の演習

制御方式で「PI」を選ぶと Kp と Ki を調整できます。P・PI・PIDで Kp、PI・PIDで Ki を共有し、Kd はPIDだけに適用します。デモでは下段の3方式を見比べてください。APIの comparison は既存の並びの末尾にPIを追加しています。

```python
from lesson import api

api("reset")
state = api("step", mode="PI", kp=24, ki=0.4, count=120)
for row in state["comparison"]:
    if row["mode"] in ("P", "PI", "PID"):
        print(row["mode"], row["temp"], row["comfortRate"], row["cost"])
```

Kdを0にして初期化直後から比較すると、同じ条件のPIとPIDは同じ応答になります。

PIとPIDの iTerm は積分による出力指令（%）です。積分値に Ki を掛けた値で、制限前の出力にはP項やD項も加わります。
