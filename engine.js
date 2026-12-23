"use strict";
const clamp = (x,min,max) => Math.min(max,Math.max(min,x));
// Teaching model: identical part-load curve for all control methods.
function operatingWatts(power,inverter){
  const load=power/100;
  return 1200*load*(inverter ? 1-.8*load*(1-load) : 1);
}
function createUnit(){
  let s, historyData, costs, powers, thermal;
  function reset(){
    s={manual:100,last:1,temp:18,target:24,outside:15,mode:"PID",kp:24,ki:.4,kd:16,band:1,
       direction:1,open:false,blackout:false,away:false,paused:true,t:0,
       inverter:true,comfortMinutes:0,sensor:18,thermalPower:0,runMinutes:0,startupWh:0,errorSum:0,starts:0,lastPower:0,runKwh:0,startKwh:0,price:31,startWh:5,cost:0,startCost:0};
    historyData=[[18,24]];
    costs=[0];
    powers=[0];
    thermal=[0];
    restart();
  }
  function restart(){
    s.integral=0;
    s.previous=null;
    s.on=false;
  }
  function control(advance){
    if(!s.direction || s.blackout || s.away) return 0;
    if(s.mode==="手動") return s.manual;
    const error=s.direction*(s.target-s.sensor);
    if(s.mode==="ON/OFF") return error>0 ? 100 : 0;
    if(s.mode==="ヒステリシス"){
      const on=error>=s.band || (error>-s.band && s.on);
      if(advance) s.on=on;
      return on ? 100 : 0;
    }
    if(s.mode==="P") return clamp(s.kp*error,0,100);
    const d=error-(s.previous??error);
    const integral=s.ki ? clamp(s.integral+error,0,100/s.ki) : 0;
    if(advance){
      s.integral=integral;
      s.previous=error;
    }
    return clamp(s.kp*error+s.ki*integral+(s.mode==="PID"?s.kd*d:0),0,100);
  }
  function step(){

    const power=control(true);
    // 1 step = 1 virtual minute. Charge only for applied power.
    const running=operatingWatts(power,s.inverter)/60000;
    const started=power>0 && s.lastPower===0;
    s.runMinutes=power>0?s.runMinutes+1:0;
    // Startup overhead decays over the first three powered minutes.
    s.startupWh=s.startWh*([0,.6,.3,.1][s.runMinutes]??0);
    const startup=s.startupWh/1000;
    if(started) s.starts++;
    s.runKwh+=running;
    s.startKwh+=startup;
    s.startCost+=startup*s.price;
    s.cost+=(running+startup)*s.price;
    s.lastPower=power;
    // Signed heat delivery lags the electrical command, even after switch-off.
    s.thermalPower+=(s.direction*power-s.thermalPower)*.28;
    s.temp+=(s.outside-s.temp)*(s.open ? .07:.012)+s.thermalPower*.0024;
    const deviation=Math.abs(s.temp-s.target);
    s.errorSum+=deviation;
    if(deviation<=.5) s.comfortMinutes++;
    s.t++;
    // Same reproducible sensor error for every room at the same minute.
    let n=Math.imul(s.t,0x9e3779b1);
    n=Math.imul(n^(n>>>16),0x45d9f3b);
    s.sensor=s.temp+.15*(n/2147483648);
    historyData.push([s.temp,s.target]);
    costs.push(s.cost);
    powers.push(power);
    thermal.push(s.thermalPower);
    if(historyData.length>121){
      historyData.shift(); costs.shift(); powers.shift(); thermal.shift();
    }
  }

  function update(values,keepManual=false){
    const ranges={price:[0,1000],startWh:[0,100],target:[16,30],outside:[-5,40],kp:[0,30],ki:[0,5],kd:[0,20],band:[.1,3],manual:[0,100]};
    for(const [key,v] of Object.entries(values)){
      let valid=false;
      if(Object.hasOwn(ranges,key)){
        const [min,max]=ranges[key];
        valid=Number.isFinite(v)&&v>=min&&v<=max;
      }else if(key==="direction") valid=[-1,0,1].includes(v);
      else if(key==="mode") valid=["ON/OFF","ヒステリシス","P","PI","PID","手動"].includes(v);
      else if(["paused","open","away","blackout","inverter"].includes(key)) valid=typeof v==="boolean";
      if(!valid){
        if(Object.hasOwn(ranges,key)) throw Error(key+" は "+ranges[key].join("〜")+" の数値で指定してください。");
        throw Error(key+" の設定名または値が正しくありません。APIの設定一覧を確認してください。");
      }
    }
    const changed=["mode","direction","away","blackout"].some(k=>Object.hasOwn(values,k)&&values[k]!==s[k]);
    const enteringManual=values.mode==="手動" && s.mode!=="手動";
    Object.assign(s,values);
    if(s.mode==="手動" && (enteringManual || (values.direction && !keepManual)) && !Object.hasOwn(values,"manual")){
      s.manual=100;
    }
    if(s.direction) s.last=s.direction;
    if(changed) restart();
  }
  function snapshot(){
    const power=control(false);
    const comfortRate=s.t?100*s.comfortMinutes/s.t:null;
    return {...s,iTerm:s.ki*s.integral,comfortRate,watts:operatingWatts(power,s.inverter),kwh:s.runKwh+s.startKwh,power,history:historyData.slice(),costHistory:costs.slice(),powerHistory:powers.slice(),thermalHistory:thermal.slice()};
  }
  reset();
  return {reset,step,update,snapshot,tick(){if(!s.paused) step()}};
}
// Step reference rooms here so API batches and browser refreshes preserve every event.
function createRoom(){
  const main=createUnit();
  let demo=true;
  const trials=["ON/OFF","ヒステリシス","PID","P","手動","PI"].map(mode=>({mode,unit:createUnit()}));
  function reset(){
    const {mode}=main.snapshot();
    main.reset();
    main.update({mode});
    for(const {mode,unit} of trials){
      unit.reset();
      unit.update({mode});
    }
  }
  function update(values){
    const {mode,...shared}=values;
    main.update(mode==="デモ"?shared:values, mode===undefined?demo:mode==="デモ");
    if(mode!==undefined) demo=mode==="デモ";
    const {manual,...automatic}=shared;
    for(const trial of trials){
      if(trial.mode==="手動"){
        // Follow the displayed command, including a manual-mode restart at 100%.
        trial.unit.update({...shared,manual:main.snapshot().manual});
      }else trial.unit.update(automatic);
    }
  }
  function step(){
    main.step();
    for(const {unit} of trials) unit.step();
  }
  function snapshot(){
    const comparison=trials.map(({unit})=>{
      const {mode,starts,cost,startCost,iTerm,comfortRate,comfortMinutes,errorSum,t,temp,lastPower,sensor,thermalPower,powerHistory,thermalHistory,history,costHistory}=unit.snapshot();
      return {mode,starts,cost,startCost,iTerm,comfortRate,comfortMinutes,temp,lastPower,sensor,thermalPower,powerHistory,thermalHistory,history,costHistory,meanError:t?errorSum/t:0};
    });
    const state=main.snapshot();
    return {...state,activeMode:state.mode,mode:demo?"デモ":state.mode,comparison};
  }
  reset();
  return {reset,update,step,snapshot,tick(){
    main.tick();
    for(const {unit} of trials) unit.tick();
  }};
}
if(typeof module!=="undefined") module.exports=createRoom;
