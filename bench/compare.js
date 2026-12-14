/* Compare the all-deadlines profile with a lightweight per-deadline dynamic
 * program that stores just one latest feasible time per station, no witnesses. */
"use strict";
const Rail = require("../web/solver.js");
const fs = require("node:fs");
const {performance} = require("node:perf_hooks");

function cutoff(net,target,deadline,change,retry,maxRides,maxMiss) {
  const {station,train,flags,dep,arr,n,byStop}=net;
  const L = Array.from({length:maxRides+1},()=>[]);
  for(let r=1;r<=maxRides;++r) {
    for(let k=0;k<=maxMiss;++k) {
      const out=L[r][k]=new Int32Array(byStop.length).fill(-1);
      const prev=L[r-1][k], less=L[r][k-1];
      let ok=false;
      for(let i=n-1;i>=0;--i) {
        if (i===n-1 || train[i]!==train[i+1]) ok=false;
        const s=station[i];
        if (ok && (flags[i]&1) && dep[i]>out[s] && (!k || less[s]>=dep[i]+retry))
          out[s]=dep[i];
        if (flags[i]&2) {
          if (s===target && arr[i]<=deadline) ok=true;
          if (prev && prev[s]>=arr[i]+change) ok=true;
        }
      }
    }
  }
  return L[maxRides];
}

function run(file, dest, out) {
  const data=JSON.parse(fs.readFileSync(file,"utf8"));
  const net=Rail.compile(data);
  const target=data.stations.findIndex(s=>s[1]===dest);
  if(target<0) throw Error("Unknown station code");
  const deadlines=Array.from({length:144},(_,i)=>600*i+599);
  const size=data.stations.length, settings=[1200,600,3,2];
  function query(useProfile) {
    const values=new Int32Array(deadlines.length*size*3);
    const p=useProfile ? net.profile(target,...settings) : null;
    let cur=0;
    for(const time of deadlines) {
      const base=useProfile ? null : cutoff(net,target,time,...settings);
      for(let s=0;s<size;++s) {
        if(s===target) continue;
        for(let k=0;k<=2;++k)
          values[cur++]=useProfile ? (p.latest(s,time,k)?.departure ?? -1) : base[k][s];
      }
    }
    return values.subarray(0,cur);
  }
  const fast=[],base=[];
  let checks=0, feasible=0;
  for(let i=-1;i<3;++i) {
    const t=performance.now(), x=query(true), s=performance.now(), y=query(false), u=performance.now();
    if(i>=0) { fast.push(s-t); base.push(u-s); }
    checks=x.length; feasible=0;
    for(let j=0;j<x.length;++j) {
      if(x[j]!==y[j]) throw Error("Latest departure mismatch at "+j+": "+x[j]+" vs "+y[j]);
      if(x[j]>=0) feasible++;
    }
  }
  const med=times=>[...times].sort((a,b)=>a-b)[1];
  const result={source:data.sha256,day:data.day,stats:data.stats,target:dest, node:process.version,
    settings:{change:1200,retry:600,maxRides:3,maxMiss:2},deadlines:deadlines.length,
    checks,feasible,mismatches:0,profile_ms:fast,per_deadline_ms:base,
    speedup:med(base)/med(fast)};
  console.log(JSON.stringify(result));
  if(out) fs.writeFileSync(out,JSON.stringify(result,null,2)+"\n");
}
if(require.main===module) run(process.argv[2],process.argv[3]||"AOH",process.argv[4]);
module.exports=cutoff;
