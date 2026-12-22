"use strict";
const $=id=>document.getElementById(id), put=(id,v)=>$(id).textContent=v;
const R=Rescue, ctx=$('map').getContext('2d'), colors=['#42edcb','#66baff','#e1a3ff','#ffdb67','#ff8799','#90ea73','#ffa36b','#b0c6ff'];
const X=p=>p%32*40+20,Y=p=>Math.floor(p/32)*40+20;
let g,timer,rows=[],busy=false;
function box(x,y,w,h,color,r=4){
  ctx.fillStyle=color;ctx.beginPath();ctx.roundRect(x,y,w,h,r);ctx.fill();
}
function line(ps,color,dash=[],width=4){
  ctx.beginPath();ctx.setLineDash(dash);ctx.strokeStyle=color;ctx.lineWidth=width;
  for(const p of ps) ctx.lineTo(X(p),Y(p));
  ctx.stroke();ctx.setLineDash([]);
}
function draw(){
  const s=g.stats(), full=$('truth').checked;
  ctx.fillStyle='#0d2030';ctx.fillRect(0,0,1280,880);
  for(let p=0;p<704;p++){
    const x=X(p)-19,y=Y(p)-19;
    box(x,y,38,38,g.known[p]?'#21565b':'#152d3e',2);
    if((full||g.known[p])&&g.map.wall[p]){
      box(x,y,38,38,g.known[p]?'#81979e':'#455d70');
      box(x+2,y+1,34,4,'#ffffff24');
    }
  }
  for(const b of g.bots){
    const col=colors[b.id];
    for(const p of R.view[b.p])if(!g.map.wall[p])box(X(p)-19,Y(p)-19,38,38,col+'24');
    line(b.trail,col+'a0',[],5);
    if(b.goal!==b.p){
      line([b.p,b.goal],col,[5,8],2);
      box(X(b.goal)-7,Y(b.goal)-7,14,14,col,7);
    }
  }
  for(const [i,j] of s.links)line([g.bots[i].trail[s.t-1],g.bots[j].trail[s.t-1]],'#fff',[10,7],4);
  ctx.textAlign='center';ctx.textBaseline='middle';
  for(const p of g.map.targets){
    if(!full&&!g.known[p])continue;
    const saved=g.saved.has(p);
    box(X(p)-16,Y(p)-16,32,32,saved?'#128575':'#ff823e',8);
    ctx.fillStyle='white';ctx.font='bold 28px Arial';ctx.fillText(saved?'✓':'+',X(p),Y(p)+1);
  }
  const team=[];
  for(const b of g.bots){
    const col=colors[b.id],x=X(b.p),y=Y(b.p),q=b.goal;
    box(x-20,y-20,40,40,'#081f2b',20);box(x-17,y-17,34,34,col,17);
    ctx.fillStyle='#112737';ctx.font='bold 23px Arial';ctx.fillText(b.id+1,x,y+2);
    const task=s.events.includes(b.id)?'救援成功':!s.t?'待命':b.mem[q]===3?'前往救援':q===b.p?'等待':'探索';
    team.push('<div><i style="background:'+col+'"></i>R0'+(b.id+1)+'　'+task+'<small>目标 ('+q%32+', '+Math.floor(q/32)+')</small></div>');
  }
  $('team').innerHTML=team.join('');
  put('links',s.links.length+' 条链路');put('rescued',s.rescued+' / 8');put('steps',s.t+' / 180');
  put('coverage',s.coverage.toFixed(1)+'%');put('repeat',s.repeat.toFixed(1)+'%');put('bytes',(s.bytes/1024).toFixed(1)+' KiB');
  put('status',s.success?'全部获救':g.done()?'已超时':timer?'搜救中':s.t?'已暂停':'准备就绪');
  put('play',timer?'Ⅱ 暂停':g.done()?'重新演示':s.t?'▶ 继续':'▶ 开始搜救');
  $('step').disabled=!!timer||g.done();
}
function stop(){clearInterval(timer);timer=null}
function reset(){
  stop();
  const c={};
  for(const key of ['mode','seed','count','range','period'])c[key]=Number($(key).value);
  c.seed=Math.min(999999,Math.max(0,Math.floor(c.seed)));$('seed').value=c.seed;
  $('range').disabled=$('period').disabled=c.mode!==3;
  put('num',c.count+' 台');put('rad',c.mode===3?c.range+' 格':'关闭');put('per',c.mode===3?c.period+' 步':'关闭');
  g=R.game(c,models[c.mode]);draw();clearResults();
}
function tick(){g.step();if(g.done())stop();draw()}
function start(){if(g.done())reset();timer=setInterval(tick,+$('speed').value);draw()}
$('play').onclick=()=>{if(timer){stop();draw()}else start()};
$('reset').onclick=reset;$('step').onclick=tick;$('truth').onchange=draw;
$('speed').onchange=()=>{if(timer){stop();start()}};
$('shuffle').onclick=()=>{$('seed').value=Math.floor(Math.random()*1000000);reset()};
for(const key of ['mode','seed','count','range','period'])$(key).onchange=reset;
for(const key of ['count','range','period'])$(key).oninput=reset;
function showLab(on){
  stop();draw();$('sim').hidden=on;$('lab').hidden=!on;
  $('live').classList.toggle('active',!on);$('compare').classList.toggle('active',on);
}
$('live').onclick=()=>showLab(false);$('compare').onclick=()=>showLab(true);
function clearResults(){
  const c=g.c;
  put('config','起始种子 '+c.seed+'　·　'+c.count+' 台机器人　·　协同组半径 '+c.range+' 格，每 '+c.period+' 步通信一次');
  rows=[];$('csv').disabled=true;put('results','');put('progress','点击「运行实验」开始配对测试。');
}
$('samples').onchange=clearResults;
$('run').onclick=async()=>{
  if(busy)return;
  clearResults();busy=true;
  $('run').disabled=$('live').disabled=$('samples').disabled=true;
  const n=+$('samples').value;
  try{
    for(let i=0;i<n;i++){
      rows.push(...R.batch({...g.c,seed:g.c.seed+i},models,1));
      $('results').innerHTML=R.names.map((name,j)=>{
        const a=rows.filter(r=>r.mode===j),win=a.filter(r=>r.success);
        const avg=(k,list=a)=>list.reduce((s,r)=>s+r[k],0)/list.length;
        const values=[name,(100*avg('success')).toFixed(1)+'%',win.length?avg('t',win).toFixed(1):'—',avg('rescued').toFixed(2),avg('coverage').toFixed(1)+'%',avg('repeat').toFixed(1)+'%',(avg('bytes')/1024).toFixed(2)];
        return '<tr><td>'+values.join('</td><td>')+'</td></tr>';
      }).join('');
      put('progress','已完成 '+(i+1)+' / '+n+' 张地图，共 '+rows.length+' 局。');
      await new Promise(resolve=>setTimeout(resolve,0));
    }
    $('csv').disabled=false;
  }finally{busy=false;$('run').disabled=$('live').disabled=$('samples').disabled=false}
};
$('csv').onclick=()=>{
  const a=document.createElement('a');
  const data=[Object.keys(rows[0]),...rows.map(Object.values)].map(r=>r.join(',')).join('\n');
  a.href=URL.createObjectURL(new Blob(['\ufeff'+data],{type:'text/csv'}));a.download='rescue-'+g.c.seed+'.csv';a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),1000);
};
reset();
