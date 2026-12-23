"use strict";
const $ = id => document.getElementById(id);
let s;
function parameters(){
  $("params").replaceChildren();
  const keys={"デモ":["band","kp","ki","kd","manual"],"手動":["manual"],"ON/OFF":[],"ヒステリシス":["band"],P:["kp"],PI:["kp","ki"],PID:["kp","ki","kd"]};
  for(const key of keys[s.mode]){
    const [name,min,max]=({manual:["手動出力 %",0,100],kp:["Kp",0,30],ki:["Ki",0,5],kd:["Kd",0,20],band:["幅 ±",.1,3]})[key];
    const label=document.createElement("label");
    label.innerHTML='<span>'+name+'</span><input type="range" step="0.1"><output></output>';
    const input=label.querySelector("input");
    Object.assign(input,{min,max,step:key==="ki" ? 0.05 : 0.1,value:s[key]});
    input.id="param-"+key;
    addStepper(input,{ki:.05,band:.1}[key]??1,name);
    const show=()=>label.lastElementChild.textContent=s[key]+(key==="band"?" ℃":"");
    input.oninput=()=>{change({[key]:+input.value})};
    show();
    $("params").append(label);
  }
  if(s.mode==="ON/OFF") $("params").textContent="設定温度を境に運転と停止を切り替えます。";
}
const yen=value=>(Math.round(value*100+1e-8)/100).toFixed(2);
const demoOrder=["手動","ON/OFF","ヒステリシス","P","PI","PID"];
const comparisonRows=demoOrder.map(()=>{
  const tr=$("results").insertRow();
  const cells=Array.from({length:6},()=>tr.insertCell());
  const bar=document.createElement("div");
  bar.className="costBar";
  const amount=document.createElement("strong");
  cells[5].append(amount,bar);
  return {cells,bar,amount,value:0};
});
let comparisonFrame,previousMinute=-1,previousLoss;
function comfortLabel(r){return r.comfortRate==null?"—":r.comfortRate.toFixed(1)+"%"}
function compare(){
  const include=$("loss").checked;
  $("compareTime").textContent=(s.paused?"一時停止":"比較中")+" ・ "+s.t+" 分経過";
  if(previousMinute===s.t && previousLoss===include && !s.paused) return;
  cancelAnimationFrame(comparisonFrame);
  const smooth=!s.paused && previousMinute>=0 && s.t===previousMinute+1 &&
    previousLoss===include && !matchMedia("(prefers-reduced-motion: reduce)").matches;
  previousMinute=s.t;
  previousLoss=include;
  const before=comparisonRows.map(row=>row.value);
  const totals=s.comparison.map(r=>Math.max(0,include?r.cost:r.cost-r.startCost));
  const max=Math.max(1,...totals);
  s.comparison.forEach((r,i)=>{
    const {cells,bar}=comparisonRows[i];
    cells[0].textContent=r.mode;
    cells[1].textContent=r.starts+"回";
    cells[2].textContent=s.t?r.meanError.toFixed(2)+"℃":"—";
    cells[3].textContent=comfortLabel(r);
    cells[4].textContent=include?yen(r.startCost)+"円":"—";
    bar.style.width=(100*totals[i]/max)+"%";
  });
  const start=performance.now();
  function draw(now){
    const progress=smooth?clamp((now-start)/450,0,1):1;
    comparisonRows.forEach((row,i)=>{
      row.value=progress===1?totals[i]:before[i]+(totals[i]-before[i])*progress;
      row.amount.textContent=yen(row.value)+"円";
    });
    const shownCost=mode=>Number(yen(comparisonRows[demoOrder.indexOf(mode)].value));
    const delta=shownCost("ON/OFF")-shownCost("PID");
    $("difference").textContent=!delta?"ON/OFFとPIDの電気代は同額です。":
      "ON/OFFはPIDより "+yen(Math.abs(delta))+" 円"+(delta>0?"高く":"安く")+"なっています。";
    if(progress<1) comparisonFrame=requestAnimationFrame(draw);
  }
  draw(start);
}
$("loss").onchange=compare;
let displayedCost=0, targetCost=0, billFrame;
function updateMeter(){
  const watts=s.watts;
  $("watts").textContent=Math.round(watts)+" W";
  $("rate").textContent=yen(watts*s.price/1000)+" 円/h";
  $("loadBar").style.width=(watts/1200*100)+"%";
  $("meterState").textContent="累計電気代 · "+(s.paused?"一時停止":watts?"積算中":"空調停止中");
  $("startBill").textContent=yen(s.startCost)+" 円";
  if(s.cost===targetCost && !s.paused && $("bill").textContent) return;
  cancelAnimationFrame(billFrame);
  targetCost=s.cost;
  const from=displayedCost, start=performance.now();
  const smooth=!s.paused && targetCost>from && targetCost-from<2 &&
    !matchMedia("(prefers-reduced-motion: reduce)").matches;
  function draw(now){
    const progress=smooth?clamp((now-start)/450,0,1):1;
    displayedCost=progress===1?targetCost:from+(targetCost-from)*progress;
    $("bill").textContent=yen(displayedCost)+" 円";
    if(progress<1) billFrame=requestAnimationFrame(draw);
  }
  draw(start);
}
function render(){
  const power=s.power;
  const text=(id,value)=>$(id).textContent=value;
  const active=(id,value)=>$(id).setAttribute("aria-pressed",value);
  $("inverter").checked=s.inverter;
  text("comfort","快適率（±0.5℃） "+comfortLabel(s));
  text("sensorRead","センサー "+s.sensor.toFixed(2)+" ℃　冷暖房効果 "+Math.abs(s.thermalPower).toFixed(0)+" %");
  text("temp",s.temp.toFixed(1)+" ℃");
  text("set",s.target+" ℃");
  text("out",s.outside+" ℃");
  text("power",Math.round(power)+" %");
  text("clock",s.t+" 分");
  updateMeter();
  text("energy",s.kwh.toFixed(3)+" kWh");
  text("starts",s.starts+" 回");
  text("breakdown","運転 "+yen((s.cost-s.startCost))+" 円 ＋ 起動 "+yen(s.startCost)+" 円 ｜ "+s.price+" 円/kWh ・ 起動 "+s.startWh+" Wh/回（3分間の合計）");
  text("pause",s.paused?"▶ 再開":"Ⅱ 一時停止");
  text("windowBtn",s.open?"窓を閉める":"窓を開ける");
  text("glass",s.open?"窓を閉める":"窓を開ける");
  text("blackout",s.blackout?"復電する":"停電させる");
  text("away",s.away?"帰宅する":"外出する");
  active("heat",s.direction===1);
  active("cool",s.direction===-1);
  active("off",!s.direction);
  active("glass",s.open);
  active("blackout",s.blackout);
  active("away",s.away);
  const mode=s.direction===1?"暖房":"冷房";
  text("ac",s.direction?"⏻ "+mode+"を切る":"⏻ 運転する");
  text("display",s.direction&&!s.blackout&&!s.away?s.target+"°":"");
  $("pane").style.opacity=s.open?0:1;
  $("person").style.opacity=s.away?0:1;
  $("dark").style.opacity=s.blackout ? .57:s.away ? .14:0;
  $("wind").style.stroke=s.direction===1?"#ea8137":"#219ad4";
  $("wind").style.opacity=power ? .4+.006*power:0;
  $("wind").style.animationPlayState=s.paused?"paused":"running";
  const status=[s.blackout&&"停電中",s.away&&"外出中"].filter(Boolean);
  text("note",(s.mode==="デモ"?"デモ中のリビングとメーターは"+s.activeMode+"制御。":"")+(status.length?status.join("・")+"のため空調停止":!s.direction?"空調停止":mode+(power?"運転中":"待機中"))+"。"+(s.open?"窓が開いているため、外気の影響が強くなります。":"窓は閉まっています。"));
  plot();
}
function plot(){
  const demo=s.mode==="デモ";
  const series=demo?s.comparison:[s];
  const grid=$("plots");
  $("graphTitle").textContent=demo?"デモ ｜ 6方式の温度と電気代":"温度と電気代の推移";
  if(grid.children.length!==series.length){
    grid.replaceChildren();
    grid.classList.toggle("demo",demo);
    for(const r of series){
      const card=document.createElement("div");
      card.innerHTML="<div class='chartHead'></div><canvas></canvas>";
      grid.append(card);
    }
  }
  const temps=series.flatMap(r=>r.history.flat());
  const lo=Math.floor((Math.min(...temps)-1)/5)*5;
  const hi=Math.ceil((Math.max(...temps)+1)/5)*5;
  const minCost=Math.min(...series.map(r=>r.costHistory[0]));
  const maxCost=Math.max(...series.map(r=>r.cost));
  const step=Math.max(1,Math.ceil((maxCost-minCost)/5));
  const base=Math.floor(minCost/step)*step;
  const top=Math.max(base+step*4,Math.ceil(maxCost/step)*step);
  series.forEach((r,index)=>{
    const card=grid.children[index];
    const caption=card.firstChild;
    caption.textContent=(demo?r.mode:"現在の部屋")+"　"+r.temp.toFixed(1)+" ℃　"+yen(r.cost)+" 円　快適率 "+comfortLabel(r);
    if(["PI","PID"].includes(r.mode)) caption.textContent+="　I項 "+r.iTerm.toFixed(1)+"%";
    const canvas=card.lastChild;
    canvas.setAttribute("aria-label",caption.textContent);
    const w=canvas.clientWidth,h=canvas.clientHeight,ratio=window.devicePixelRatio||1;
    canvas.width=w*ratio;
    canvas.height=h*ratio;
    const ctx=canvas.getContext("2d");
    ctx.scale(ratio,ratio);
    const left=46,right=w-56,height=h-118;
    const x=i=>left+i*(right-left)/120;
    const y=v=>12+(hi-v)/(hi-lo)*height;
    const money=v=>12+(top-v)/(top-base)*height;
    ctx.font="14px sans-serif";
    ctx.textAlign="right";
    for(let v=lo;v<=hi;v+=hi-lo>30?10:5){
      ctx.fillStyle="#14796d";
      ctx.fillText(v+"°",left-6,y(v)+4);
      ctx.fillStyle="#e3eae6";
      ctx.fillRect(left,y(v),right-left,1);
    }
    ctx.fillStyle="#6246bb";
    ctx.textAlign="left";
    for(let v=base;v<=top;v+=step) ctx.fillText(v+"円",right+4,money(v)+4,51);
    ctx.textAlign="center";
    ctx.fillStyle="#627972";
    for(let i=0;i<=120;i+=30) ctx.fillText(Math.max(0,s.t-120)+i,x(i),h-4,40);
    function line(values,axis,color,dashed=false){
      ctx.beginPath();
      ctx.strokeStyle=ctx.fillStyle=color;
      ctx.lineWidth=dashed?1.5:2.4;
      ctx.setLineDash(dashed?[5,4]:[]);
      values.forEach((v,i)=>ctx.lineTo(x(i),axis(v)));
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x(values.length-1),axis(values.at(-1)),2.7,0,Math.PI*2);
      ctx.fill();
    }
    line(r.history.map(row=>row[1]),y,"#d16a32",true);
    line(r.history.map(row=>row[0]),y,"#14796d");
    line(r.costHistory,money,"#6246bb");

    const bottom=h-25, outputY=v=>bottom-v*.55;
    ctx.fillStyle="#eff5f8";
    ctx.fillRect(left,outputY(100),right-left,55);
    ctx.font="14px sans-serif";
    ctx.textAlign="right";
    ctx.fillStyle="#285f95";
    ctx.fillText("100%",left-4,outputY(100)+4);
    ctx.fillText("0%",left-4,bottom);
    ctx.fillText("起動 "+r.starts+"回",right,outputY(100)-7);
    ctx.strokeStyle="#285f95";
    ctx.lineWidth=1.6;
    ctx.beginPath();
    // Each sample applies to the minute ending at that point.
    for(let i=1;i<r.powerHistory.length;i++){
      const level=outputY(r.powerHistory[i]);
      ctx.lineTo(x(i-1),level);
      ctx.lineTo(x(i),level);
    }
    ctx.stroke();
    line(r.thermalHistory.map(Math.abs),outputY,"#c44264");
  });
}

const online=location.protocol!=="file:" && location.pathname==="/living.html" && location.port==="8765";
const room=createRoom();
let pending=0, queue=Promise.resolve();
function display(data){
  const rebuild=!s||s.mode!==data.mode;
  s={...data,comparison:demoOrder.map(mode=>data.comparison.find(row=>row.mode===mode))};
  compare();

  $("outside").value=s.outside;
  $("mode").value=s.mode;
  if(rebuild) parameters();
  for(const input of $("params").querySelectorAll("input")){
    const key=input.id.slice(6);
    input.value=s[key];
    input.parentElement.querySelector("output").textContent=s[key]+(key==="band"?" ℃":"");
  }
  render();
  $("advance").disabled=!s.paused;
  $("connection").textContent=online?"API 接続中":location.protocol==="file:"?"単独版":"Web版";
}
function request(action,values={}){
  if(!online){
    if(action==="reset") room.reset();
    else if(action==="step") room.step();
    else if(action==="settings") room.update(values);
    display(room.snapshot());
    return;
  }
  pending++;
  queue=queue.then(async()=>{
    const options=action==="state"?{}:{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(values)};
    const response=await fetch("/api/"+action,{...options,signal:AbortSignal.timeout(3000)});
    if(!response.ok) throw Error(response.status);
    display(await response.json());
  }).catch(()=>{$("connection").textContent="API 通信エラー"}).finally(()=>pending--);
}
function change(values){request("settings",values)}
$("heat").onclick=()=>change({direction:1});
$("cool").onclick=()=>change({direction:-1});
$("off").onclick=()=>change({direction:0});
$("ac").onclick=()=>change({direction:s.direction?0:s.last});
for(const [id,key] of [["glass","open"],["away","away"],["blackout","blackout"],["pause","paused"]]){
  $(id).onclick=()=>change({[key]:!s[key]});
}
$("windowBtn").onclick=$("glass").onclick;
$("inverter").onchange=e=>change({inverter:e.target.checked});
$("outside").oninput=e=>change({outside:+e.target.value});
addStepper($("outside"),1,"外気温");
$("mode").onchange=e=>change({mode:e.target.value});
for(const [id,n] of [["minus",-1],["plus",1]]){
  $(id).onclick=()=>change({target:clamp(s.target+n,16,30)});
}
$("reset").onclick=()=>request("reset");
$("advance").onclick=()=>request("step");
window.onresize=()=>{if(s)plot()};
display(room.snapshot());
if(online){
  request("state");
  setInterval(()=>{if(!pending)request("state")},250);
}else setInterval(()=>{room.tick();display(room.snapshot())},500);
