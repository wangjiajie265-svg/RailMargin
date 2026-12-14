"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {compile,INF}=require("../web/solver.js");
const cutoff=require("../bench/compare.js");
const stations=["a","b","c","d"].map(s=>[s,s]);

test("equal departures cannot be each other's rescue",()=>{
  const net=compile({stations,trains:[
    ["one",[[0,10,10,3],[3,12,12,3]]],["two",[[0,10,10,3],[3,17,17,3]]]
  ]});
  const q=net.profile(3,1,1);
  assert.equal(q.latest(0,20,1),null);
  assert.equal(q.policy(0,20,0).worst,12);
  assert.throws(()=>net.profile(3,0,1));
  assert.throws(()=>q.latest(3,20,1));
  assert.throws(()=>q.latest(0,86400,1));
});

test("minimum waits are inclusive and a failed attempt does not consume a ride",()=>{
  const net=compile({stations,trains:[
    ["first",[[0,0,0,3],[1,10,10,3]]],
    ["connection",[[1,13,13,3],[3,20,20,3]]],
    ["rescue",[[1,15,15,3],[3,22,22,3]]],
    ["alternate",[[0,2,2,3],[3,25,25,3]]]
  ]});
  const p=net.profile(3,3,2,2).policy(0,25);
  assert.deepEqual(p.paths.map(x=>x.arrival),[20,22,25]);
  assert.equal(p.departure,0);
  assert.equal(net.profile(3,3,3).policy(0,25),null);
  assert.equal(net.profile(3,4,2).policy(0,25),null);
  assert.equal(net.profile(3,3,2).policy(0,24),null);
});

test("no forced change at a through stop; respect boarding / alighting flags",()=>{
  const net=compile({stations,trains:[
    ["express",[[0,1,1,1],[2,5,5,0],[3,9,9,2]]]
  ]});
  assert.equal(net.profile(3).latest(0,9,0,1).departure,1);
  assert.equal(net.profile(3).latest(2,9,0),null);
  assert.equal(net.profile(2).latest(0,9,0),null);
  assert.equal(net.profile(3).latest(0,8,0),null);
});

// Independent forward enumeration. At every attempt enumerate all trains and
// all downstream alightings, then branch into success or a missed boarding.
function oracle(data,target,limit,change,retry) {
  const memo=new Map();
  function solve(stop,ready,rides,k) {
    if(stop===target) return ready<=limit;
    if(!rides) return false;
    const key=[stop,ready,rides,k].join("/");
    if(memo.has(key)) return memo.get(key);
    for(const [,calls] of data.trains) {
      for(let i=0;i<calls.length-1;i++) {
        const [s,,dep,flags]=calls[i];
        if(s!==stop || dep<ready || dep>=limit || !(flags&1)) continue;
        if(k && !solve(stop,dep+retry,rides,k-1)) continue;
        for(let j=i+1;j<calls.length;j++) {
          const [to,arr,,drop]=calls[j];
          if((drop&2) && solve(to,arr+(to===target?0:change),rides-1,k)) {
            memo.set(key,true);return true;
          }
        }
      }
    }
    memo.set(key,false);return false;
  }
  return solve;
}

test("random timetables match exhaustive decisions, independent reverse scans, and witnesses",()=>{
  let seed=120340;
  const rand=n=>(seed=(Math.imul(seed,1664525)+1013904223)>>>0)%n;
  for(let sample=0;sample<48;sample++) {
    const data={stations,trains:[]};
    for(let t=0;t<11;t++) {
      const calls=[];
      let time=rand(16),s=rand(4);
      const count=2+rand(3);
      for(let i=0;i<count;i++) {
        const dep=time+rand(2);
        calls.push([s,time,dep,rand(6)<1?rand(4):3]);
        time=dep+1+rand(4);s=(s+1+rand(3))%4;
      }
      data.trains.push(["t"+t,calls]);
    }
    const net=compile(data), change=1+rand(4),retry=1+rand(4), target=rand(4);
    const q=net.profile(target,change,retry);
    for(const limit of [8,13,19,26]) {
      const can=oracle(data,target,limit,change,retry);
      const independent=cutoff(net,target,limit,change,retry,3,2);
      for(let s=0;s<4;s++) {
        if(s===target)continue;
        for(let k=0;k<=2;k++) {
          for(let r=1;r<=3;r++) {
            let expected=limit;
            while(expected>=0 && !can(s,expected,r,k)) --expected;
            const p=q.policy(s,limit,k,r);
            assert.equal(p?.departure??-1,expected);
            if(r===3) assert.equal(independent[k][s],expected);
            if(!p) continue;
            const later=q.fromReady(s,expected+1,k,r);
            assert.ok(!later || later.worst>limit);
            for(const path of p.paths) {
              let place=s,ready=p.departure,miss=0,ridden=0;
              for(const step of path.steps) {
                assert.equal(step.from,place);assert.ok(step.dep>=ready);
                if(step.missed){miss++;ready=step.dep+retry;}
                else {ridden++;place=step.to;ready=step.arr+change;}
              }
              assert.ok(miss<=k && ridden<=r);
              assert.equal(place,target);assert.ok(path.arrival<=limit);
            }
          }
        }
      }
    }
  }
});
