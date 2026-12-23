"use strict";
function createHanoi(){
  const pegs=["A","B","C"];
  let s,queue;
  function reset(disks=3){
    if(![3,4,5].includes(disks)) throw Error("円盤は3〜5枚です。");
    s={disks,pegs:{A:Array.from({length:disks},(_,i)=>disks-i),B:[],C:[]},
      speed:s?.speed??1,paused:false,elapsed:0,arm:"B",motion:null,moves:[],solved:false};
    queue=[];
  }
  function begin(src,dst){
    if(!pegs.includes(src)||!pegs.includes(dst)||src===dst) throw Error("異なる2本の柱を選んでください。");
    const disk=s.pegs[src].at(-1);
    if(!disk) throw Error("移動元に円盤がありません。");
    if(s.pegs[dst].at(-1)<disk) throw Error("小さい円盤の上に大きい円盤は置けません。");
    s.motion={src,dst,disk,from:s.arm,sourceLevel:s.pegs[src].length-1,
      destLevel:s.pegs[dst].length,time:0};
    s.paused=false;
    s.solved=false;
  }
  function solve(){
    // Place the largest outstanding disk, then rebuild the smaller tower.
    const position=[];
    for(const peg of pegs) for(const disk of s.pegs[peg]) position[disk]=peg;
    function place(n,dst){
      if(!n)return;
      const src=position[n];
      if(src!==dst){
        const spare=pegs.find(p=>p!==src&&p!==dst);
        place(n-1,spare);
        queue.push([src,dst]);
        position[n]=dst;
      }
      place(n-1,dst);
    }
    place(s.disks,"C");
    if(queue.length) begin(...queue.shift());
  }
  function advance(seconds){
    if(s.paused)return;
    let dt=seconds*s.speed;
    while(s.motion&&dt>0){
      const m=s.motion;
      const used=Math.min(dt,3-m.time);
      m.time+=used;
      dt-=used;
      s.elapsed+=used;
      if(m.time<3)break;
      s.pegs[m.src].pop();
      s.pegs[m.dst].push(m.disk);
      s.arm=m.dst;
      s.moves.push({src:m.src,dst:m.dst,disk:m.disk});
      s.motion=null;
      s.solved=s.pegs.C.length===s.disks;
      if(queue.length) begin(...queue.shift());
    }
  }
  function command(action,data={}){
    if(action==="reset") reset(data.disks===undefined?s.disks:data.disks);
    else if(action==="speed"){
      if(![.5,1,2,4].includes(data.speed))throw Error("速度が範囲外です。");
      s.speed=data.speed;
    }else if(action==="pause"){
      if(!s.motion||typeof data.paused!=="boolean")throw Error("搬送中に操作してください。");
      s.paused=data.paused;
    }else if(action==="move"||action==="solve"){
      if(s.motion)throw Error("搬送が終了するまでお待ちください。");
      if(action==="move")begin(data.src,data.dst);
      else solve();
    }else throw Error("操作が不明です。");
  }
  function snapshot(){
    return {...s,motion:s.motion&&{...s.motion},pegs:{A:[...s.pegs.A],B:[...s.pegs.B],C:[...s.pegs.C]},
      moves:s.moves.slice(),minimum:2**s.disks-1,remaining:queue.length+Number(!!s.motion)};
  }
  reset();
  return {command,advance,snapshot};
}
if(typeof module!=="undefined")module.exports=createHanoi;
