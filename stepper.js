"use strict";
// スライダーの両側に「−」「＋」ボタンを付ける。押し続けると連続で変わる。
function addStepper(input,amount,name){
  const digits=(String(amount).split(".")[1]||"").length;
  function move(direction){
    const next=Math.min(+input.max,Math.max(+input.min,+input.value+direction*amount));
    input.value=next.toFixed(digits);
    input.dispatchEvent(new Event("input",{bubbles:true}));
  }
  function button(text,direction,word){
    const b=document.createElement("button");
    let delay,repeat,held=false;
    b.type="button";
    b.className="stepBtn";
    b.textContent=text;
    b.setAttribute("aria-label",name+"を"+word);
    const stop=()=>{clearTimeout(delay);clearInterval(repeat)};
    b.onpointerdown=()=>{
      stop();
      held=false;
      delay=setTimeout(()=>{held=true;repeat=setInterval(()=>move(direction),90)},450);
    };
    b.onpointerup=b.onpointerleave=b.onpointercancel=stop;
    b.oncontextmenu=e=>e.preventDefault();
    b.onclick=()=>{
      stop();
      if(!held) move(direction);
      held=false;
    };
    return b;
  }
  const label=input.parentElement;
  label.classList.add("slider");
  label.htmlFor=input.id; // 項目名を押したときにボタンが反応しないようにする
  input.before(button("−",-1,"下げる"));
  input.after(button("＋",1,"上げる"));
}
