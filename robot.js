"use strict";
const $=id=>document.getElementById(id);
const online=location.protocol!=="file:" && location.port==="8765" && location.pathname==="/robot.html";
const robot=createArm();
let state, busy=false, pending={};
const fields={
  target:["目標角度",0,180,1,"°"], load:["荷重",0,2,.1," kg"],
  torque:["手動トルク",-20,20,.1," Nm"],kp:["Kp",0,80,1,""],ki:["Ki",0,60,1,""],kd:["Kd",0,20,.1,""],
  friction:["摩擦",0,4,.05,""],noise:["センサー誤差",0,2,.1,"°"],maxTorque:["出力上限",1,20,.5," Nm"]
};
for(const [key,[name,min,max,step]] of Object.entries(fields)){
  const label=document.createElement("label");
  label.innerHTML="<span>"+name+"</span><input type='range'><output></output>";
  const input=label.querySelector("input");
  Object.assign(input,{id:key,min,max,step});
  input.oninput=()=>change({[key]:+input.value});
  addStepper(input,step,name);
  $("inputs").append(label);
}
for(let deg=0;deg<=180;deg+=15){
  const r=deg*Math.PI/180,x=Math.sin(r),y=Math.cos(r);
  $("marks").innerHTML+='<path stroke="#bed9df" stroke-width="2" d="M'+x*190+' '+y*190+' L'+x*199+' '+y*199+'"/>';
  if(deg%30===0) $("marks").innerHTML+='<text fill="#bdd5de" text-anchor="middle" x="'+x*219+'" y="'+(y*219+5)+'">'+deg+'°</text>';
}
function draw(canvas,a){
  const w=canvas.clientWidth,h=170,d=window.devicePixelRatio||1;
  canvas.width=w*d;
  canvas.height=h*d;
  const ctx=canvas.getContext("2d");
  ctx.scale(d,d);
  const x=t=>48+(t-Math.max(0,Math.floor(state.t/5)/10-10))*(w-67)/10;
  const angle=v=>85-v*.4,torque=v=>124-v*1.1;
  ctx.font="14px sans-serif";
  for(const [y,title] of [[13,"180°"],[49,"90°"],[85,"0°"],[102,"20"],[124,"0 Nm"],[146,"−20"]]){
    ctx.fillStyle="#52717c";ctx.fillText(title,0,y+3);
    ctx.fillStyle="#deeaec";ctx.fillRect(48,y,w-67,1);
  }
  const start=Math.max(0,Math.floor(state.t/5)/10-10);
  ctx.fillStyle="#52717c";ctx.textAlign="center";
  for(let t=0;t<=10;t+=2)ctx.fillText((start+t).toFixed(1),x(start+t),164,34);
  for(const [k,axis,color] of [[2,angle,"#cf7523"],[1,angle,"#167a68"],[3,torque,"#6f49ac"]]){
    ctx.beginPath();ctx.strokeStyle=color;ctx.lineWidth=1.8;
    ctx.setLineDash(k===2?[5,3]:[]);
    for(const row of a.history) ctx.lineTo(x(row[0]),axis(row[k]));
    ctx.lineTo(Math.min(w-13,x(state.seconds)),axis([0,a.angle,state.target,a.torque][k]));
    ctx.stroke();
  }
}
function display(s){
  state=s;
  const text=(key,value)=>$(key).textContent=value;
  const r=s.angle*Math.PI/180;
  $("link").setAttribute("transform","rotate("+(-s.angle)+")");
  $("goal").setAttribute("transform","rotate("+(-s.target)+")");
  $("weight").setAttribute("transform","translate("+180*Math.sin(r)+" "+180*Math.cos(r)+")");
  $("weight").style.opacity=s.load?1:0;
  text("mass",s.load.toFixed(1));
  text("active",s.activeMode+"　/　"+s.load.toFixed(1)+" kg");
  text("angle",s.angle.toFixed(1)+"°");
  text("targetLabel","目標 "+s.target+"°");
  text("speed",s.velocity.toFixed(1)+" °/s");
  text("force",s.torque.toFixed(2)+" Nm");
  text("accuracy",s.t?s.accuracy.toFixed(1)+" %":"—");
  text("clock",s.seconds.toFixed(2)+" 秒");
  text("pause",s.paused?"▶ 再開":"Ⅱ 一時停止");
  text("blackout",s.blackout?"復電":"停電");
  text("push",s.push?"押す（予約済み）":"押す");
  text("connection",online?"API 接続中":location.protocol==="file:"?"単独版":"Web版");
  text("status",(s.blackout?"停電中・駆動停止　":"")+(s.paused?"一時停止中。再開または1ステップで進みます。":"運転中　センサー "+s.sensor.toFixed(2)+"°"));
  $("advance").disabled=!s.paused;
  $("blackout").setAttribute("aria-pressed",s.blackout);
  $("mode").value=s.mode;
  for(const [key,[,,,step,unit]] of Object.entries(fields)){
    const v=key==="torque"?s.manualTorque:s[key];
    if(!(key in pending)) $(key).value=v;
    $(key).parentElement.querySelector("output").textContent=Number($(key).value)+unit;
    const modes={kp:["P","PI","PD","PID"],ki:["PI","PID"],kd:["PD","PID"],torque:["手動"]};
    $(key).parentElement.style.display=s.mode==="デモ"||!modes[key]||modes[key].includes(s.mode)?"":"none";
  }
  const rows=s.mode==="デモ"?s.comparison:[s];
  const grid=$("cards");
  if(grid.children.length!==rows.length){
    grid.replaceChildren();
    for(const row of rows){
      const card=document.createElement("article");
      card.innerHTML='<div class="cardHead"></div><canvas></canvas><div></div>';
      grid.append(card);
    }
  }
  rows.forEach((a,i)=>{
    const card=grid.children[i];
    card.firstChild.textContent=a.mode+"　"+a.angle.toFixed(1)+"°　"+a.torque.toFixed(1)+" Nm";
    card.lastChild.textContent="±2°滞在率 "+(s.t?a.accuracy.toFixed(1)+"%":"—")+"　消費 "+a.energy.toFixed(1)+" J";
    draw(card.children[1],a);
  });
}
function change(values){
  if(!online){robot.update(values);display(robot.snapshot());return}
  Object.assign(pending,values);
  sync();
}
const actions=[];
function action(name){
  if(!online){robot[name]();display(robot.snapshot());return}
  actions.push(name);
  sync();
}
async function sync(){
  if(busy)return;
  busy=true;
  const values=pending;
  pending={};
  const name=Object.keys(values).length?"settings":actions.shift()||"state";
  try{
    const options=name==="state"?{}:{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(values)};
    const response=await fetch("/robot/api/"+name,{...options,signal:AbortSignal.timeout(2500)});
    if(!response.ok) throw Error(response.status);
    display(await response.json());
  }catch{ $("connection").textContent="API 通信エラー"; }
  finally{busy=false}
  if(actions.length||Object.keys(pending).length)sync();
}
$("mode").onchange=e=>change({mode:e.target.value});
$("pause").onclick=()=>change({paused:!state.paused});
$("reset").onclick=()=>action("reset");
$("advance").onclick=()=>action("step");
$("add").onclick=()=>change({load:Math.min(2,state.load+.5)});
$("drop").onclick=()=>change({load:0});
$("push").onclick=()=>change({push:true});
$("blackout").onclick=()=>change({blackout:!state.blackout});
display(robot.snapshot());
window.onresize=()=>display(state);
if(online){sync();setInterval(sync,100)}
else{
  let last=performance.now(),rest=0;
  function frame(now){
    // 実時間に合わせて20 msずつ進め、描画は1フレーム1回にする。
    rest=state.paused?0:rest+Math.min(250,now-last);
    last=now;
    let moved=false;
    while(rest>=20){robot.tick();rest-=20;moved=true}
    if(moved)display(robot.snapshot());
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}
