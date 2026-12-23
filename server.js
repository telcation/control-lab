"use strict";
const http=require("node:http");
const fs=require("node:fs");
const path=require("node:path");
const living=require("./engine")();
const robot=require("./arm-engine")();
const hanoi=require("./hanoi-engine")();
let lastHanoi=performance.now();
function syncHanoi(){
  const now=performance.now();
  hanoi.advance((now-lastHanoi)/1000);
  lastHanoi=now;
}
const host="127.0.0.1";
const port=8765;
const base="http://"+host+":"+port;
const files=new Map([
  ["/",["index.html","text/html"]],
  ["/hanoi.html",["hanoi.html","text/html"]],
  ["/hanoi.css",["hanoi.css","text/css"]],
  ["/hanoi-engine.js",["hanoi-engine.js","text/javascript"]],
  ["/hanoi.js",["hanoi.js","text/javascript"]],
  ["/index.html",["index.html","text/html"]],
  ["/class_logo.png",["class_logo.png","image/png"]],
  ["/guide.html",["guide.html","text/html"]],
  ["/stepper.js",["stepper.js","text/javascript"]],
  ["/living.html",["living.html","text/html"]],
  ["/robot.html",["robot.html","text/html"]],
  ["/robot.js",["robot.js","text/javascript"]],
  ["/arm-engine.js",["arm-engine.js","text/javascript"]],
  ["/lab.css",["lab.css","text/css"]],
  ["/room.css",["room.css","text/css"]],
  ["/room.js",["room.js","text/javascript"]],
  ["/engine.js",["engine.js","text/javascript"]]
]);
const server=http.createServer(async(req,res)=>{
  res.setHeader("Cache-Control","no-store");
  res.setHeader("Content-Type","application/json; charset=utf-8");
  res.setHeader("X-Frame-Options","DENY");
  function error(status,message){
    res.writeHead(status);
    res.end(JSON.stringify({error:message}));
  }
  if(req.headers.host!==host+":"+port || (req.headers.origin && req.headers.origin!==base))
    return error(403,"Use "+base);
  if(req.method==="GET" && files.has(req.url)){
    const [name,type]=files.get(req.url);
    try{
      const body=await fs.promises.readFile(path.join(__dirname,name));
      res.setHeader("Content-Type",type+"; charset=utf-8");
      return res.end(body);
    }catch(e){
      const message=name+" を読み込めません。教材のZIPをすべて展開し直してください。";
      console.error(message);
      return error(e.code==="ENOENT"?404:500,message);
    }
  }
  const isHanoi=req.url.startsWith("/hanoi/api/");
  if(isHanoi && req.method==="GET" && req.url==="/hanoi/api/state"){
    syncHanoi();
    return res.end(JSON.stringify(hanoi.snapshot()));
  }
  const isRobot=req.url.startsWith("/robot/api/");
  const room=isRobot?robot:living;
  const route=isRobot?req.url.slice(6):req.url;
  if(req.method==="POST"){
    if(req.headers["content-type"]?.split(";")[0]!=="application/json")
      return error(415,"Expected application/json");
    try{
      let raw="";
      req.setEncoding("utf8");
      for await(const chunk of req){
        raw+=chunk;
        if(raw.length>4096) return error(413,"Body too large");
      }
      const data=JSON.parse(raw);
      if(!data || typeof data!=="object" || Array.isArray(data)) throw Error("JSONオブジェクトを送ってください。");
      if(isHanoi){
        syncHanoi();
        hanoi.command(req.url.slice("/hanoi/api/".length),data);
        return res.end(JSON.stringify(hanoi.snapshot()));
      }
      if(route==="/api/settings") room.update(data);
      else if(route==="/api/reset"){
        if(Object.keys(data).length) throw Error("初期化には空のオブジェクト {} を送ってください。");
        room.reset();
      }else if(route==="/api/step"){
        const {count=1,...settings}=data;
        if(!Number.isInteger(count)||count<1||count>1000) throw Error("count は1〜1000の整数で指定してください。");
        if(!room.snapshot().paused || Object.hasOwn(settings,"paused"))
          return error(409,"自動運転中はステップ実行できません。ブラウザで「一時停止」を押してから再実行してください。step には paused を指定しないでください。");
        room.update(settings);
        for(let i=0;i<count;i++) room.step();
      }else return error(404,"APIのURLと操作名を確認してください。");
    }catch(e){return error(400,e.message)}
  }else if(req.method!=="GET" || route!=="/api/state") return error(404,"APIのURLと操作名を確認してください。");
  res.end(JSON.stringify(room.snapshot()));
});
server.on("error",e=>{
  console.error(e.code==="EADDRINUSE"
    ? "ポート8765は使用中です。すでに起動した場合は "+base+"/ を開いてください。再起動する場合は元の画面で Ctrl+C を押してください。"
    : "サーバーを起動できませんでした。"+e.message);
  process.exitCode=1;
});
server.listen(port,host,()=>{
  console.log("Control lab  "+base+"  (Ctrl+C to stop)");
  setInterval(living.tick,500);
  setInterval(robot.tick,20);
});
