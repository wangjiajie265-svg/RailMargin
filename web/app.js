"use strict";
(() => {
  const $=id=>document.getElementById(id);
  const data=JSON.parse($("data").textContent);
  const graph=RailMargin.compile(data);
  const name=i=>data.stations[i][0];
  const code=i=>data.stations[i][1];
  const pad=n=>String(n).padStart(2,"0");
  const time=t=>pad(Math.floor(t/3600))+":"+pad(Math.floor(t/60)%60)+(t%60?":"+pad(t%60):"");
  const duration=t=>(t>=3600?Math.floor(t/3600)+" 小时 ":"")+
    (!t || t%3600>=60 ? Math.floor(t/60)%60+" 分钟":"")+(t%60? t%60+" 秒":"");
  const put=(parent,tag,cl,text)=>{
    const el=document.createElement(tag);
    if (cl) el.className=cl;
    if (text!==undefined) el.textContent=text;
    parent.append(el);return el;
  };
  function icon(parent,name) {
    const svg=document.createElementNS("http://www.w3.org/2000/svg","svg");
    svg.setAttribute("class","ico");svg.setAttribute("aria-hidden","true");
    const ref=document.createElementNS(svg.namespaceURI,"use");
    ref.setAttribute("href","#ic-"+name);
    svg.append(ref);parent.prepend(svg);
  }
  const names=new Map(), ids=new Map();
  data.stations.forEach(([s,id],i)=>{
    names.set(s,names.has(s)?-1:i);
    ids.set(id,i);
  });
  const label=i=>names.get(name(i))<0 ? name(i)+" · "+code(i):name(i);
  const labels=new Map();
  for(let i=0;i<data.stations.length;i++) {
    labels.set(label(i),i);
    const item=put($("stations"),"option");
    item.value=label(i);item.label=code(i);
  }
  const resolve=id=>{
    const text=$(id).value.trim();
    return labels.get(text) ?? ids.get(text.toUpperCase());
  };
  const demo=data.trains[0][1];
  $("from").value=label(ids.get("AIU")??demo[0][0]);
  $("to").value=label(ids.get("AOH")??demo.at(-1)[0]);
  $("day").textContent=data.day+"　时刻表快照";
  $("footnote").textContent=data.day+" · 离线时刻表模拟。未核验余票、改签与晚点，出行请查实际运营信息。";
  const st=data.stats;
  put($("source"),"div","",st.stations+" 站 · "+st.trains+" 趟列车 · "+(st.overnight_instances||0)+" 趟跨日接续 · 跳过 "+
    ((st.invalid_order||0)+(st.invalid_time||0)+(st.invalid_sequence||0))+" 项异常记录");
  const credit=put($("source"),data.link?"a":"div","",data.credit);
  if(data.link){credit.href=data.link;credit.target="_blank";credit.rel="noopener"}
  put($("source"),"div","","本页按日期筛选并转换了停站时刻，未包含线路形状或坐标。");
  if(data.link) {
    const licence=put($("source"),"a","","数据许可 CC BY 4.0");
    licence.href="https://creativecommons.org/licenses/by/4.0/";
  }

  let k=1, cache="", profile, plan, origin, dest, deadline, rides, retry, change, alternatives;
  function show(index) {
    const path=plan.paths[index];
    Array.from($("choices").children).forEach((el,i)=>{
      el.classList.toggle("on",i===index);
      el.setAttribute("aria-pressed",String(i===index));
    });
    const errors=path.steps.filter(x=>x.missed);
    $("scenarioName").textContent=errors.length?"改乘方案 · "+errors.map(s=>s.train).join("、")+" 未赶上":"按原计划上车";
    $("slack").textContent=path.arrival===deadline?"恰好按时抵达":"提前 "+duration(deadline-path.arrival)+"抵达";
    $("legs").replaceChildren();
    let last=null;
    for(const s of path.steps) {
      if(last && !last.missed) put($("legs"),"div","wait",label(s.from)+" 换乘　·　间隔 "+duration(s.dep-last.arr));
      if(s.missed) {
        put($("legs"),"div","missed",time(s.dep)+" 在"+label(s.from)+"错过 "+s.train+"，"+time(s.dep+retry)+" 后可重新上车（含该时刻）");
      } else {
        const group=put($("legs"),"div","leg");
        const train=put(group,"div","train");
        put(train,"b","",s.train);put(train,"small","",last?.missed?"改乘":"乘车");
        for (const [to,t,stop] of [[false,s.dep,s.from],[true,s.arr,s.to]]) {
          if(to) {
            const line=put(group,"div","line",duration(s.arr-s.dep));
            icon(line,"train");put(line,"i","endpoints");
          }
          const place=put(group,"div","place"+(to?" end":""));
          put(place,"b","",time(t));put(place,"span","",label(stop));
        }
      }
      last=s;
    }
    for(const el of $("legs").querySelectorAll(".wait,.missed"))
      icon(el,el.classList.contains("wait")?"swap":"repeat");
    const taken=path.steps.filter(s=>!s.missed);
    $("explain").textContent="实际乘坐 "+taken.length+" 趟车　·　"+time(path.arrival)+" 抵达"+label(dest)+
      "　·　从首次计划上车起共 "+duration(path.arrival-plan.departure);
  }
  function draw() {
    const X=m=>43+365*m/1439, Y=t=>141-125*t/86400;
    const lines=['<defs><linearGradient id="wash" x2="0" y2="1"><stop stop-color="#53c69b" stop-opacity=".38"/><stop offset="1" stop-color="#53c69b" stop-opacity=".02"/></linearGradient></defs>'];
    for(let hour=0;hour<=24;hour+=6){
      const x=X(Math.min(1439,hour*60)), y=Y(hour*3600);
      lines.push('<path d="M43 '+y+'H408" stroke="#dae5dd" stroke-dasharray="4 4"/>',
        '<text x="0" y="'+(y+4)+'">'+pad(hour)+':00</text>',
        '<text x="'+x+'" y="160" text-anchor="middle">'+pad(hour)+'</text>');
    }
    for(const mode of new Set([0,k])) {
      let d="",last=-1,firstX;
      for(let m=0;m<1440;m+=5) {
        const p=profile.latest(origin,m*60,mode,rides);
        if(!p || last===p.departure)continue;
        if(last<0)firstX=X(m);
        d+=(last<0?"M":"H")+X(m)+(last<0?" ":"V")+Y(p.departure);
        last=p.departure;
      }
      if(!d) continue;
      if(mode===k) lines.push('<path d="'+d+'H408V141H'+firstX+'Z" fill="url(#wash)"/>');
      lines.push('<path d="'+d+'H408" fill="none" stroke="'+(mode===k?"#087565":"#9cb1ae")+'" stroke-width="2.6" stroke-linejoin="round"/>');
    }
    const x=X(deadline/60);
    lines.push('<path d="M'+x+' 10V141" stroke="#d56931" stroke-width="1.5" stroke-dasharray="3 3"/>');
    if(plan) {
      const y=Y(plan.departure);
      lines.push('<circle cx="'+x+'" cy="'+y+'" r="10" fill="#f28842" opacity=".2"/>',
        '<circle cx="'+x+'" cy="'+y+'" r="5.4" fill="#ed742d" stroke="white" stroke-width="2"/>');
    }
    $("plot").innerHTML=lines.join("");
    $("limit").textContent="截至 "+time(deadline)+"　·　曲线每 5 分钟采样";
  }
  function render() {
    const valid=origin!==undefined && dest!==undefined && origin!==dest && Number.isInteger(deadline) && deadline>=0 && deadline<86400;
    $("view").hidden=!valid;
    $("error").hidden=valid;
    $("export").disabled=true;
    if(!valid) {
      $("error").textContent="请选择不同的出发站与到达站，并填写抵达期限。可按站名或站码查找。";
      return;
    }
    const key=[dest,change,retry,rides].join("/");
    if(cache!==key) {
      profile=graph.profile(dest,change,retry,rides,2);
      cache=key;
    }
    alternatives=[0,1,2].map(a=>profile.latest(origin,deadline,a,rides));
    plan=profile.policy(origin,deadline,k,rides);
    $("heading").textContent=label(origin)+"　→　"+label(dest);
    $("status").textContent=time(deadline)+" 前抵达（含）　·　最多换乘 "+(rides-1)+" 次";
    $("budget").textContent=k?"可错过任意 "+k+" 次上车":"不预留误车机会";
    $("leave").textContent=plan?time(plan.departure):"—";
    $("cost").textContent=plan?(k?"需提前 "+duration(alternatives[0].departure-plan.departure):"无误车余量"):"暂无可行预案";
    $("outcome").textContent=plan?"正常抵达 "+time(plan.nominal)+"　 /　最迟抵达 "+time(plan.worst):"可尝试放宽期限或降低误车次数";
    $("compare").replaceChildren();
    alternatives.forEach((p,i)=>{
      const b=put($("compare"),"button",i===k?"on":"",["不误车","容许 1 次","容许 2 次"][i]);
      b.setAttribute("aria-pressed",String(i===k));
      put(b,"strong","",p?time(p.departure):"—");
      b.onclick=()=>{k=i;render();$("compare").children[i].focus({preventScroll:true});};
    });
    draw();
    $("route").hidden=!plan;
    $("empty").hidden=!!plan;
    $("proof").parentElement.hidden=!plan;
    $("planTitle").hidden=!plan;
    if(!plan) {
      $("empty").textContent="从当天 00:00 开始查找，在当前条件下没有覆盖全部指定情形的方案。";
      return;
    }
    $("export").disabled=false;
    const next=profile.fromReady(origin,plan.departure+1,k,rides);
    const later=graph.first(origin,plan.departure+1);
    const cutoff=k?alternatives[k-1]:null;
    let why;
    if (later<0) why="该站当天已无更晚的发车记录。";
    else if (cutoff && graph.dep[later]+retry>cutoff.departure && graph.dep[later]+retry<86400) {
      why="下一班最早 "+time(graph.dep[later])+" 发车，若没赶上，最早 "+time(graph.dep[later]+retry)+
        " 才能重新上车，已过"+(k===1?"不再误车":"再留一次误车机会")+"时的末班界限 "+time(cutoff.departure)+"。";
    } else why="排除 "+time(plan.departure)+" 及之前的车次后，"+
      (next?"即使选择最优后续方案，也要把抵达期限放宽到 "+time(next.worst)+"，比设定时间晚 "+duration(next.worst-deadline)+"。":
        "当天已没有能覆盖所选情形的方案。");
    $("proof").replaceChildren();
    put($("proof"),"strong","","为什么不能再晚？");
    $("proof").append(why);
    $("planTitle").textContent=plan.paths.length+" 种情形";
    $("detail").textContent="换乘至少 "+duration(change)+"　·　错过后至少等 "+duration(retry);
    $("choices").replaceChildren();
    plan.paths.forEach((path,i)=>{
      const b=put($("choices"),"button");
      put(b,"span","num",pad(i+1));
      const errors=path.steps.filter(s=>s.missed);
      const box=put(b,"div");
      put(box,"b","",!i?"全部赶上":"错过 "+errors.map(s=>s.train).join("、"));
      put(box,"small","",!i?"原计划":errors.map(s=>label(s.from)).join(" → "));
      const t=put(b,"span","when",time(path.arrival));
      if(plan.paths.length>1 && path.arrival===plan.worst) put(t,"span","late","最迟");
      b.onclick=()=>show(i);
    });
    $("choices").scrollTop=0;$("choices").scrollLeft=0;show(0);
  }
  function refresh() {
    origin=resolve("from");dest=resolve("to");
    deadline=$("deadline").valueAsNumber/1000;
    change=parseInt($("change").value,10)*60;retry=parseInt($("retry").value,10)*60;
    rides=parseInt($("transfers").value,10)+1;
    if(Number.isInteger(deadline)) $("scrub").value=deadline/60;
    render();
  }
  for (const id of ["from","to","change","retry","transfers","deadline"]) $(id).onchange=refresh;
  for (const id of ["from","to"]) $(id).onfocus=()=>$(id).select();
  $("scrub").oninput=()=>{$("deadline").value=time(+$("scrub").value*60);refresh()};
  $("plot").onclick=e=>{
    const rect=$("plot").getBoundingClientRect();
    $("scrub").value=Math.round(((e.clientX-rect.left)*420/rect.width-43)*1439/365);
    $("scrub").oninput();
  };
  $("swap").onclick=()=>{const a=$("from"),b=$("to");[a.value,b.value]=[b.value,a.value];refresh()};
  $("export").onclick=()=>{
    if(!plan) return;
    const lines=["余程 RailMargin · "+data.day,$("heading").textContent+" · "+$("status").textContent,
      $("budget").textContent+" · "+$("detail").textContent,$("outcome").textContent,$("proof").textContent];
    plan.paths.forEach(({steps,arrival},i)=>{
      lines.push("","\u25a0 "+(i+1)+"  /  "+time(arrival)+" 抵达");
      for(const s of steps) lines.push(time(s.dep)+" "+label(s.from)+" "+(s.missed?"错过 "+s.train:
        s.train+" → "+time(s.arr)+" "+label(s.to)));
    });
    lines.push("",$("footnote").textContent,data.credit,data.link);
    const a=document.createElement("a");
    a.href=URL.createObjectURL(new Blob(["\ufeff"+lines.join("\r\n")],{type:"text/plain;charset=utf-8"}));
    a.download="RailMargin-"+data.day+".txt";
    a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000);
  };
  refresh();
})();
