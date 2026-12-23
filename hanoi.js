"use strict";
const $=id=>document.getElementById(id);
const online=location.protocol!=="file:"&&location.port==="8765"&&location.pathname==="/hanoi.html";
const lab=createHanoi();
let state=lab.snapshot(), selected="", message="", synced=performance.now(), last=synced;
const X={A:190,B:450,C:710};
const colors=["","#f8ca61","#5fdbc1","#89b9ff","#f79484","#c6a0ef"];
const width=n=>72+n*26;
const level=i=>546-28*i;
const attr=(id,key,value)=>$(id).setAttribute(key,value);
for(const [key,x] of Object.entries(X)){
  $("towers").innerHTML+='<rect x="'+(x-8)+'" y="400" width="16" height="160" rx="8" fill="url(#steel)"/><text x="'+x+'" y="615" font-size="25" font-weight="bold" fill="'+(key==="C"?"#66efcc":"#d9e8ec")+'" text-anchor="middle">'+key+'</text>';
  $("hit").innerHTML+='<rect data-peg="'+key+'" x="'+(x-125)+'" y="376" width="250" height="254" fill="transparent"/>';
}
function choose(peg){
  if(state.motion)return;
  message="";
  if(!selected){
    if(!state.pegs[peg].length)message="円盤のある柱を選んでください。";
    else selected=peg;
  }else if(selected===peg)selected="";
  else{
    const src=selected;
    selected="";
    send("move",{src,dst:peg});
  }
  controls();
}
document.querySelectorAll("[data-peg]").forEach(b=>b.onclick=()=>choose(b.dataset.peg));
const disks={};
for(let n=1;n<=5;n++){
  const g=document.createElementNS("http://www.w3.org/2000/svg","g");
  g.innerHTML='<rect x="'+(-width(n)/2)+'" y="-13" width="'+width(n)+'" height="26" rx="9" fill="'+colors[n]+'"/><text text-anchor="middle" y="6" font-weight="bold" font-size="18" fill="#16334a">'+n+'</text>';
  $("disks").append(g);
  disks[n]=g;
}
function ease(t){
  t=Math.min(1,Math.max(0,t));
  return t*t*(3-2*t);
}
function draw(now){
  const m=state.motion;
  let x=X[state.arm],y=337,gap=55,phase=state.solved?"完成":"待機中";
  const t=m?Math.min(3,m.time+(online&&!state.paused?Math.max(0,Math.min(130,now-synced))*state.speed/1000:0)):0;
  if(m){
    const src=X[m.src],dst=X[m.dst];
    const a=level(m.sourceLevel),b=level(m.destLevel);
    x=X[m.from]+(src-X[m.from])*ease(t/.45)+(dst-src)*ease((t-1.45)/.55);
    y+=(a-337)*(ease((t-.45)/.4)-ease((t-1)/.45))+(b-337)*(ease((t-2)/.45)-ease((t-2.6)/.4));
    gap=width(m.disk)/2+6+14*(1-ease((t-.85)/.15)+ease((t-2.45)/.15));
    phase=t<.85?"接近":t<1?"把持":t<1.45?"持ち上げ":t<2?"水平移動":t<2.45?"下降":t<2.6?"解放":"退避";
  }
  for(let n=1;n<=5;n++)disks[n].style.display=n<=state.disks?"":"none";
  for(const [peg,stack] of Object.entries(state.pegs)){
    stack.forEach((n,i)=>{
      let px=X[peg],py=level(i);
      if(m&&n===m.disk&&t>=1){
        px=x;
        py=t>=2.45?level(m.destLevel):y;
      }
      disks[n].setAttribute("transform","translate("+px+" "+py+")");
    });
  }
  // Intersect two equal-radius circles for the elbow-up inverse solution.
  const dx=x-450,dy=y-56-118,d=Math.hypot(dx,dy);
  const h=Math.sqrt(236**2-d*d/4);
  const ex=450+dx/2-dy*h/d,ey=118+dy/2+dx*h/d;
  for(const id of ["upper","inset"])attr(id,"d","M450 118L"+ex+" "+ey);
  for(const id of ["lower","stripe"])attr(id,"d","M"+ex+" "+ey+"L"+x+" "+(y-56));
  attr("joint","cx",ex);attr("joint","cy",ey);
  attr("hand","transform","translate("+x+" "+y+")");
  attr("claw","d","M"+(-gap)+" 6V-26H"+gap+"V6");
  const angle=Math.atan2(ey-118,ex-450)*180/Math.PI;
  $("q1").textContent="肩 "+((angle+360)%360).toFixed(1)+"°";
  $("q2").textContent="肘 "+(2*Math.acos(d/472)*180/Math.PI).toFixed(1)+"°";
  $("phase").textContent=state.paused?"一時停止":phase;
  $("elapsed").textContent=(state.elapsed+(m?t-m.time:0)).toFixed(1)+" 秒";
}
function controls(){
  draw(performance.now());
  const m=state.motion;
  $("count").value=state.disks;
  $("speed").value=state.speed;
  $("steps").textContent=state.moves.length;
  $("best").textContent=state.minimum;
  $("solve").disabled=!!m||state.solved;
  $("pause").disabled=!m;
  $("pause").textContent=state.paused?"▶ 再開":"一時停止";
  document.querySelectorAll("button[data-peg]").forEach(b=>{
    b.disabled=!!m;
    b.setAttribute("aria-pressed",b.dataset.peg===selected);
  });
  $("note").textContent=message||(m?"円盤 "+m.disk+"　"+m.src+" → "+m.dst+"　残り "+state.remaining+" 手":
    selected?selected+" からの移動先を選んでください。":state.solved?
    (state.moves.length===state.minimum?"最少手数で完成！":"完成！ "+state.moves.length+" 手で搬送しました。"):"移動元と移動先を順に選んでください。");
  $("log").innerHTML=state.moves.slice(-100).reverse().map((v,i)=>"<li><span>"+(state.moves.length-i)+" 手目</span><span>円盤 "+v.disk+"</span><b>"+v.src+" → "+v.dst+"</b></li>").join("")||"まだ搬送していません。";
}
let requests=Promise.resolve(),pending=0;
function send(action,data={}){
  if(action!=="state"){message="";selected=""}
  if(!online){
    try{lab.command(action,data);state=lab.snapshot()}catch(e){message=e.message}
    controls();
    return;
  }
  pending++;
  requests=requests.then(async()=>{
    const options=action==="state"?{}:{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data)};
    const res=await fetch("/hanoi/api/"+action,{...options,signal:AbortSignal.timeout(3000)});
    const result=await res.json();
    if(!res.ok){message=result.error;return}
    if(result.motion||result.moves.length!==state.moves.length||result.disks!==state.disks){selected="";message=""}
    state=result;
    synced=performance.now();
    $("connection").textContent="API 接続中";
  }).catch(()=>{$("connection").textContent="API 通信エラー"}).finally(()=>{pending--;controls()});
}
$("reset").onclick=()=>send("reset");
$("count").onchange=e=>send("reset",{disks:+e.target.value});
$("speed").onchange=e=>send("speed",{speed:+e.target.value});
$("solve").onclick=()=>send("solve");
$("pause").onclick=()=>send("pause",{paused:!state.paused});
$("connection").textContent=online?"接続中":location.protocol==="file:"?"単独版":"Web版";
if(online){send("state");setInterval(()=>{if(!pending)send("state")},100)}
function frame(now){
  if(!online&&state.motion&&!state.paused){
    lab.advance(Math.min(.1,(now-last)/1000));
    const count=state.moves.length;
    state=lab.snapshot();
    if(state.moves.length!==count)controls();
  }
  last=now;
  if(state.motion&&!state.paused)draw(now);
  requestAnimationFrame(frame);
}
controls();
draw(last);
requestAnimationFrame(frame);
