"use strict";
const Rescue = (() => {
  const W=32,H=22,N=W*H, dirs=[1,-1,W,-W];
  const defaults={seed:42,count:4,range:10,period:3,mode:3,limit:180};
  const names=['随机搜索','贪心探索','独立强化学习','协同强化学习'];
  const dist=(a,b)=>Math.hypot(a%W-b%W,Math.floor(a/W)-Math.floor(b/W));
  function rng(seed){
    let s=seed>>>0;
    return ()=>((s=Math.imul(1664525,s)+1013904223>>>0)/4294967296);
  }
  const base=11*W+16, starts=[base-1,base+1,base-W,base+W,base-W-1,base+W+1,base-W+1,base+W-1];
  function terrain(seed){
    const rand=rng(seed), wall=new Uint8Array(N);
    for(let p=0;p<N;p++) wall[p]=+(p<W||p>=N-W||p%W===0||p%W===W-1);
    for(let i=0;i<49;i++){
      const x=1+Math.floor(rand()*29),y=1+Math.floor(rand()*19);
      const w=1+Math.floor(rand()*4),h=1+Math.floor(rand()*3);
      for(let j=y;j<Math.min(y+h,H-1);j++)
        for(let k=x;k<Math.min(x+w,W-1);k++) if(dist(j*W+k,base)>3) wall[j*W+k]=1;
    }
    const open=[base],seen=new Set(open);
    for(const p of open) for(const d of dirs) if(!wall[p+d]&&!seen.has(p+d)){seen.add(p+d);open.push(p+d)}
    if(open.length<300) return terrain(seed+1);
    for(let i=0;i<N;i++) if(!seen.has(i)) wall[i]=1;
    const pool=open.filter(p=>dist(p,base)>5), targets=[];
    while(targets.length<8) targets.push(pool.splice(Math.floor(rand()*pool.length),1)[0]);
    return {wall,targets,total:open.length};
  }
  // Square sensor footprint, clipped at the boundary.
  const view=Array.from({length:N},(_,p)=>{
    const cells=[];
    for(let y=-2;y<=2;y++)for(let x=-2;x<=2;x++){
      const q=p+y*W+x;
      if(q>=0&&q<N&&p%W+x>=0&&p%W+x<W) cells.push(q);
    }
    return cells;
  });
  function game(config={},model=[],epsilon=0){
    const c={...defaults,...config}, map=terrain(c.seed), rand=rng(c.seed^0x91ac45);
    const {wall,targets,total}=map, visited=new Set(), saved=new Set(),known=new Uint8Array(N);
    const bots=starts.slice(0,c.count).map((p,id)=>({p,id,mem:new Uint8Array(N),peers:new Map(),
      goal:p,trail:[p],seen:0,action:0,credit:0,table:model[c.mode===3?0:id]||{}}));
    let t=0,cover=0,bytes=0,links=[],moves=0,repeat=0,events=[];
    function sense(b){
      for(const q of view[b.p]){
        const val=wall[q]?2:targets.includes(q)&&!saved.has(q)?3:1;
        if(!known[q]&&!wall[q]) cover++;
        if(!b.mem[q]&&!wall[q]) b.seen++;
        known[q]=b.mem[q]=val;
      }
    }
    for(const b of bots){visited.add(b.p);sense(b)}
    // Synchronous one-hop exchange. A packet contains a two-bit grid and 8 bytes of metadata.
    function share(){
      links=[];
      if(c.mode!==3||!c.range||t%c.period) return;
      const packets=bots.map(b=>({id:b.id,p:b.p,goal:b.goal,time:t,mem:b.mem.slice()}));
      for(const b of bots) for(const m of packets) if(b.id!==m.id&&dist(b.p,m.p)<=c.range){
        b.peers.set(m.id,m);
        if(m.id>b.id) links.push([b.id,m.id]);
        bytes+=N/4+8;
        for(let i=0;i<N;i++) if(m.mem[i]){
          if(!b.mem[i]&&m.mem[i]!==2)b.seen++;
          // A cleared target stays cleared even when an older report arrives.
          if(!b.mem[i]||m.mem[i]===1)b.mem[i]=m.mem[i];
        }
      }
    }
    function update(b,next){
      if(!epsilon||!b.row)return;
      const a=b.action;
      b.row[a]+=.16*(b.credit+.92*next-b.row[a]);
    }
    function decide(b){
      const peers=[...b.peers.values()].filter(m=>t-m.time<=Math.max(5,c.period));
      const key=Number(b.seen>N*.42)+'/'+Math.min(2,peers.length)+'/'+Number(b.goal===b.p);
      const row=b.table[key]??=[0,0,0,0];
      update(b,Math.max(...row));
      b.action=rand()<epsilon?Math.floor(rand()*4):row.indexOf(Math.max(...row));
      b.row=row;b.credit=0;
    }
    // BFS on the robot's own known free cells. Q actions change frontier ranking.
    function plan(b){
      const {p,mem,id}=b;
      if(c.mode===0){
        const options=dirs.map(d=>p+d).filter(q=>mem[q]!==2);
        return b.goal=options[Math.floor(rand()*options.length)];
      }
      const peers=[...b.peers.values()].filter(m=>t-m.time<=Math.max(5,c.period));
      const queue=[p],first=new Int16Array(N),depth=new Int16Array(N);
      first[p]=p;
      let best=-Infinity,next=p,goal=p;
      for(const q of queue){
        const d=depth[q];
        let gain=0;
        if(q!==p){
          for(const i of view[q]) if(!mem[i])gain++;
          if(gain||mem[q]===3){
            let score=-d;
            if(b.action===1)score+=.65*gain;
            if(b.action===2)score+=.25*gain+.32*dist(q,base);
            if(b.action===3)score+=.35*gain+.55*dist(q,starts[id])+(q===b.goal?3:0);
            if(mem[q]===3) score=1000-d;
            for(const m of peers){
              if(mem[q]===3){
                if((m.goal===q||view[m.p].includes(q))&&(dist(m.p,q)<dist(p,q)||dist(m.p,q)===dist(p,q)&&m.id<id))score-=1500;
              }else{
                const gap=Math.min(dist(m.goal,q),dist(m.p,q));
                score-=Math.max(0,6-gap)*(b.action===2?3:1.5);
              }
            }
            if(score>best){best=score;next=first[q];goal=q}
          }
        }
        for(let k=0;k<4;k++){
          const r=q+dirs[(k+id)%4];
          if(mem[r]&&mem[r]!==2&&!first[r]){
            first[r]=q===p?r:first[q];depth[r]=d+1;queue.push(r);
          }
        }
      }
      b.goal=goal;return next;
    }
    function step(){
      if(done())return;
      const before=cover,old=saved.size;
      events=[];share();
      if(c.mode>=2&&t%5===0)for(const b of bots)decide(b);
      const next=bots.map(plan);
      t++;
      for(const b of bots){
        const prior=b.seen;
        b.p=next[b.id]; b.trail.push(b.p);
        moves++;if(visited.has(b.p))repeat++;visited.add(b.p);
        const hit=targets.includes(b.p)&&!saved.has(b.p);
        if(hit){saved.add(b.p);events.push(b.id)}
        sense(b);
        b.credit+=.12*(b.seen-prior)+6*Number(hit)-.25;
      }
      for(const b of bots){
        if(c.mode===3)b.credit+=((cover-before)*.18+10*(saved.size-old))/bots.length;
        if(done())update(b,0);
      }
    }
    function done(){return t>=c.limit||saved.size===targets.length}
    function stats(){return {t,success:+(saved.size===8),rescued:saved.size,coverage:100*cover/total,
      repeat:moves?100*repeat/moves:0,bytes,links,events}}
    return {c,map,bots,known,saved,step,done,stats};
  }
  function run(c,model,eps){
    const g=game(c,model,eps);while(!g.done())g.step();return g.stats();
  }
  function batch(c,models,n){
    const rows=[];
    for(let mode=0;mode<4;mode++){
      for(let i=0;i<n;i++){
        const seed=c.seed+i;
        const {links,events,...result}=run({...c,mode,seed},models[mode]);
        rows.push({mode,seed,count:c.count,range:mode===3?c.range:0,period:mode===3?c.period:0,...result});
      }
    }
    return rows;
  }
  return {W,H,defaults,names,game,run,batch,view,dist};
})();
if(typeof module!=='undefined') module.exports=Rescue;
