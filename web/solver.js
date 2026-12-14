/* RailMargin: a discrete minimax earliest-arrival profile for an entire rail day.
 * Times are seconds in the feed's local civil day. 86400 denotes unreachable. */
"use strict";
const RailMargin = (() => {
  const INF = 86400;

  function compile(data) {
    const byStop = data.stations.map(() => []);
    const n = data.trains.reduce((sum, [,calls]) => sum + calls.length, 0);
    const station = new Int32Array(n), arr = new Int32Array(n), dep = new Int32Array(n);
    const train = new Int32Array(n), flags = new Uint8Array(n);
    let e = 0;
    data.trains.forEach(([,calls], t) => {
      calls.forEach(([s,a,d,f],i) => {
        if (!byStop[s] || a<0 || a>d || d>=INF || (i && dep[e-1]>=a))
          throw Error("Invalid station or timetable order");
        station[e]=s; arr[e]=a; dep[e]=d; flags[e]=f; train[e]=t;
        if (i+1<calls.length && (f&1)) byStop[s].push(e);
        ++e;
      });
    });
    for (const xs of byStop) xs.sort((a,b) => dep[a]-dep[b] || a-b);

    function first(s, time) {
      const xs = byStop[s];
      let lo=0, hi=xs.length;
      while (lo<hi) {
        const mid = (lo+hi)>>>1;
        if (dep[xs[mid]] < time) lo=mid+1; else hi=mid;
      }
      return lo===xs.length ? -1 : xs[lo];
    }

    function profile(target, change=1200, retry=600, maxRides=3, maxMiss=2) {
      if (!Number.isInteger(target) || !byStop[target] ||
          ![change,retry,maxRides,maxMiss].every(Number.isInteger) ||
          change<1 || retry<1 || maxRides<1 || maxRides>4 || maxMiss<0 || maxMiss>2)
        throw Error("Invalid routing settings");
      const connect = new Int32Array(n), again = new Int32Array(n);
      for (let i=0; i<n; ++i) {
        connect[i]=first(station[i],arr[i]+change);
        again[i]=first(station[i],dep[i]+retry);
      }
      const table = Array.from({length:maxRides+1},()=>[]);
      for (let r=1; r<=maxRides; ++r) {
        for (let k=0; k<=maxMiss; ++k) {
          const down=table[r-1][k], prior=table[r][k-1];
          // The same event indexes both a particular train call and a suffix
          // of the station departure list. Keep a witness for each decision.
          const alight = new Int32Array(n).fill(-1);
          const board = new Int32Array(n).fill(-1);
          const value = new Int32Array(n).fill(INF);
          const normal = new Int32Array(n).fill(INF);
          const legs = new Uint8Array(n);
          const layer = {alight,board,value,normal,legs};
          table[r][k]=layer;

          // First scan: choose a downstream drop-off. Continuous riding never
          // consumes an additional boarding or creates a missed-boarding branch.
          let worst=INF, usual=INF, count=0, exit=-1;
          for (let i=n-1; i>=0; --i) {
            const j=i+1;
            if (j===n || train[i]!==train[j]) {
              worst=usual=INF; count=0; exit=-1; continue;
            }
            if (flags[j]&2) {
              const end=station[j]===target, next=connect[j];
              const reachable = r>1 && next>=0 && down.value[next]<INF;
              if (end || reachable) {
                const w=end ? arr[j] : down.value[next];
                const u=end ? arr[j] : down.normal[next];
                const c=end ? 1 : down.legs[next]+1;
                if (w<worst || (w===worst && (u<usual || (u===usual && c<count)))) {
                  worst=w; usual=u; count=c; exit=j;
                }
              }
            }
            if (worst===INF || !(flags[i]&1)) continue;
            const other = !k ? 0 : again[i]<0 ? INF : prior.value[again[i]];
            if (other===INF) continue;
            value[i]=Math.max(worst,other);
            normal[i]=usual; legs[i]=count;
            alight[i]=exit; board[i]=i;
          }
          // Second scan: allow waiting for a later departure. The value on a
          // station suffix is monotone, enabling binary search over all deadlines.
          for (const xs of byStop) {
            let b=-1;
            for (let p=xs.length-1;p>=0;--p) {
              const i=xs[p];
              if (value[i]===INF && b===-1) continue;
              if (b===-1 || value[i]<value[b] ||
                  (value[i]===value[b] && (normal[i]<normal[b] ||
                  (normal[i]===normal[b] && legs[i]<legs[b])))) b=i;
              else {
                board[i]=board[b]; value[i]=value[b];
                normal[i]=normal[b]; legs[i]=legs[b];
              }
            }
          }
        }
      }

      function latest(origin,deadline,k=1,r=maxRides) {
        if (!byStop[origin] || !table[r]?.[k] || !Number.isInteger(deadline) ||
            deadline<0 || deadline>=INF || origin===target) throw Error("Invalid query");
        const xs=byStop[origin], L=table[r][k];
        let lo=0, hi=xs.length;
        while (lo<hi) {
          const mid=(lo+hi)>>>1;
          if (L.value[xs[mid]]<=deadline) lo=mid+1; else hi=mid;
        }
        if (!lo) return null;
        // Among all feasible choices departing at that second choose the
        // suffix witness with the earliest guaranteed arrival.
        const e=first(origin,dep[xs[lo-1]]);
        return {event:e, departure:dep[e], worst:L.value[e], nominal:L.normal[e]};
      }

      function policy(origin,deadline,k=1,r=maxRides) {
        const root=latest(origin,deadline,k,r);
        if (!root) return null;
        const paths=[];
        function visit(event,rides,misses,steps) {
          const layer=table[rides][misses], i=layer.board[event], j=layer.alight[i];
          if (i<0 || j<=i) throw Error("Missing route witness");
          const step={event:i,train:data.trains[train[i]][0], from:station[i], dep:dep[i]};
          const take=steps.concat({...step, to:station[j], arr:arr[j], exit:j, missed:false});
          if (station[j]===target) paths.push({steps:take,arrival:arr[j]});
          else visit(connect[j],rides-1,misses,take);
          if (misses>0) visit(again[i],rides,misses-1,steps.concat({...step,missed:true}));
        }
        visit(root.event,r,k,[]);
        if (paths[0].arrival!==root.nominal || Math.max(...paths.map(p=>p.arrival))!==root.worst)
          throw Error("Contingency witness disagrees with profile");
        return {...root, paths};
      }
      function fromReady(origin,ready,k=1,r=maxRides) {
        if (!byStop[origin] || !table[r]?.[k] || !Number.isInteger(ready) ||
            ready<0 || ready>INF || origin===target) throw Error("Invalid ready-time query");
        const i=first(origin,ready), L=table[r][k];
        if (i<0 || L.value[i]===INF) return null;
        return {departure:dep[L.board[i]], worst:L.value[i], nominal:L.normal[i]};
      }
      return {latest,policy,fromReady};
    }
    return {profile,station,arr,dep,train,flags,byStop,first,n};
  }
  return {compile,INF};
})();
if (typeof module!=="undefined") module.exports=RailMargin;
