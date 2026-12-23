"use strict";
function createArm(){
  const modes=["手動","ON/OFF","P","PI","PD","PID"];
  const rad=Math.PI/180, dt=.02;
  const limit=(x,v)=>Math.max(-v,Math.min(v,x));
  let s,arms;
  function reset(){
    s={mode:s?.mode??"デモ",paused:true,t:0,target:90,load:.5,friction:.55,
      kp:32,ki:14,kd:6,torque:0,maxTorque:14,noise:0,blackout:false,push:false};
    arms=modes.map(mode=>({mode,angle:0,velocity:0,integral:0,torque:0,
      energy:0,within:0,history:[[0,0,90,0]]}));
  }
  function sensor(a){
    return a.angle+s.noise*Math.sin(s.t*17.31);
  }
  function step(){
    const inertia=.8*.6*.6/3+s.load*.6*.6;
    for(const a of arms){
      const error=(s.target-sensor(a))*rad;
      const mode=a.mode;
      let command=0;
      if(s.blackout) a.integral=0;
      else if(mode==="手動") command=s.torque;
      else if(mode==="ON/OFF") command=Math.sign(error)*s.maxTorque;
      else{
        command=s.kp*error-(mode.includes("D")?s.kd*a.velocity*rad:0);
        if(mode.includes("I") && s.ki){
          const next=limit(a.integral+dt*error,s.maxTorque/s.ki);
          if((command+s.ki*next)*Math.sign(error)<=s.maxTorque) a.integral=next;
          command+=s.ki*a.integral;
        }else a.integral=0;
      }
      a.torque=limit(command,s.maxTorque);
      // A 0.6 m uniform link plus a point mass, angle measured from downward.
      let q=a.angle*rad, w=a.velocity*rad;
      if(s.push) w-=.65/inertia;
      for(let i=0;i<5;i++){
        const gravity=9.81*(.8*.3+s.load*.6)*Math.sin(q);
        w+=(a.torque-gravity-s.friction*w)/inertia*dt/5;
        q+=w*dt/5;
        if(q<0 || q>Math.PI){
          q=Math.max(0,Math.min(Math.PI,q));
          w=0;
        }
        a.energy+=(Math.max(0,a.torque*w)+.12*a.torque**2)*dt/5;
      }
      a.angle=q/rad;
      a.velocity=w/rad;
      if(Math.abs(a.angle-s.target)<=2) a.within++;
      if((s.t+1)%5===0){
        a.history.push([(s.t+1)*dt,a.angle,s.target,a.torque]);
        if(a.history.length>101) a.history.shift();
      }
    }
    s.push=false;
    s.t++;
  }
  function update(values){
    const ranges={target:[0,180],load:[0,2],friction:[0,4],kp:[0,80],ki:[0,60],kd:[0,20],
      torque:[-20,20],maxTorque:[1,20],noise:[0,2]};
    for(const [key,v] of Object.entries(values)){
      let ok=false;
      if(Object.hasOwn(ranges,key)){
        const [min,max]=ranges[key];
        ok=Number.isFinite(v)&&v>=min&&v<=max;
      }else if(key==="mode") ok=[...modes,"デモ"].includes(v);
      else if(["paused","blackout","push"].includes(key)) ok=typeof v==="boolean";
      if(!ok){
        if(Object.hasOwn(ranges,key)) throw Error(key+" は "+ranges[key].join("〜")+" の数値で指定してください。");
        throw Error(key+" の設定名または値が正しくありません。APIの設定一覧を確認してください。");
      }
    }
    Object.assign(s,values);
  }
  function snapshot(){
    const comparison=arms.map(a=>({...a,history:a.history.slice(),sensor:sensor(a),
      accuracy:s.t?100*a.within/s.t:0,error:s.target-a.angle}));
    const active=comparison.find(a=>a.mode===s.mode)??comparison.at(-1);
    return {...s,...active,mode:s.mode,activeMode:active.mode,seconds:s.t*dt,
      manualTorque:s.torque,comparison};
  }
  reset();
  return {reset,update,step,snapshot,tick(){if(!s.paused) step()}};
}
if(typeof module!=="undefined") module.exports=createArm;
