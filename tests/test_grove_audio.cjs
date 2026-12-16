const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const score = require('../assets/grove-score.js');
const {describe, levels, prepareVoice} = require('../assets/grove-audio.js');

function buffer(channels, length, rate) {
  assert.equal(channels, 1);
  const data = new Float32Array(length);
  return {sampleRate:rate, duration:length/rate, getChannelData:()=>data};
}
function state(screen, extra={}) {
  return {screen, bgm:true, sfx:true, kind:'solo', ...extra};
}
function picture(phase, extra={}) {
  return state('shiritori', {shiritori:{mode:'battle',phase,...extra}});
}

test('score wraps exactly and every scheduled note fits a real sample', () => {
  const instruments = new Map(), signatures = new Set();
  for (const song of Object.values(score.songs)) {
    const bar = n => {
      const notes=[];
      for (let i=0; i<song.size; i++) {
        score.step(song,n*song.size+i,2,(instrument,pitch,level,length,offset=0)=>{
          if (!instruments.has(instrument)) {
            const {buffer:b} = score.sample({createBuffer:buffer},instrument);
            const pcm=b.getChannelData(0);
            assert.ok(pcm.every(x=>Number.isFinite(x) && Math.abs(x)<=1));
            assert.ok(pcm.some(x=>Math.abs(x)>.95));
            assert.equal(pcm[0],0);
            assert.ok(Math.abs(pcm.at(-1))<.002);
            instruments.set(instrument,b);
          }
          assert.ok(pitch>=30 && pitch<=96 && level>0 && level<=.15);
          assert.ok(length>0 && offset>=0 && offset<1);
          notes.push([i,instrument,pitch,level,length,offset]);
        });
      }
      return notes;
    };
    assert.deepEqual(bar(0),bar(song.bars.length));
    for(let i=0;i<song.bars.length;i++)assert.ok(bar(i).length>0);
    signatures.add(JSON.stringify([song.bpm,bar(0),bar(8)]));
  }
  assert.equal(instruments.size,10);
  assert.equal(signatures.size,10);
});

test('music follows authoritative game scenes, including explicit non-perfect results', () => {
  for (const [s,name] of [
    [state('home'),'title'], [state('ready'),'menu'], [state('playing'),'numbers'],
    [state('playing',{kind:'battle'}),'sprint'], [picture('playing'),'relay'],
    [picture('playing',{mode:'solo'}),'garden'], [picture('paused'),''],
    [state('confirm'),''], [state('resuming'),''], [state('review'),'rest'],
    [state('finished',{perfect:true}),'perfect'], [picture('finished',{winner:'cpu'}),'loss'],
    [picture('finished',{winner:'you',perfect:true,perfect_clear:false}),'win'],
    [picture('finished',{winner:'draw'}),'rest']
  ]) assert.equal(describe(s).name,name);
  assert.equal(describe(picture('playing',{completed:39,total:48})).level,2);
  assert.equal(describe(state('playing',{completed:5,max_number:10})).level,1);
  assert.equal(describe(state('playing',{chain:{cpu:{tier:3}}})).level,2);
});

test('voice profiles keep speech margins, headroom and untouched PCM', () => {
  for(const rate of [22050,44100,48000]) {
    const b=buffer(1,rate,rate),pcm=b.getChannelData(0);
    pcm.fill(.25,rate*.1,rate*.8);pcm[rate/2]=.99;
    const original=pcm.slice(), you=prepareVoice(b,'you'), cpu=prepareVoice(b,'cpu');
    assert.ok(you.start>.08 && you.start<.1 && you.start+you.duration>.80 && you.duration<.78);
    assert.ok(you.gain*.99<=.481 && you.rate>cpu.rate);
    assert.deepEqual(pcm,original);
    assert.ok(Number.isFinite(prepareVoice(buffer(1,12,rate),'cpu').gain));
  }
});

// Deterministic audio clock. A real ended event can also arrive after stop().
function fixture(raw=null,AudioBuffer) {
  let count=0;
  const tasks=[], events={}, intervals=new Map(), nodes=new Set(), faces={}, history=[];
  const param=()=>({value:1,cancelScheduledValues(){},cancelAndHoldAtTime(){},
    setTargetAtTime(v){history.push(v);},setValueAtTime(){},linearRampToValueAtTime(){}});
  const node=()=>({connect(){},disconnect(){},gain:param()});
  const ctx={currentTime:1,state:'running',createBuffer:buffer,createGain:node,createWaveShaper:node,
    addEventListener:(name,fn)=>{events[name]=fn;},
    createBufferSource(){
      return {...node(),playbackRate:param(),start(at,offset){this.at=at;this.offset=offset;nodes.add(this);count++;},
        stop(at=0){this.end=at;},disconnect(){nodes.delete(this);}};
    }};
  const doc={hidden:false,documentElement:{
    setAttribute(k,v){faces[k]=v;},removeAttribute(k){delete faces[k];}},
    addEventListener:(name,fn)=>{events[name]=fn;}};
  const win={AudioBuffer,document:doc,groveScore:score,addEventListener:(name,fn)=>{events[name]=fn;},
    localStorage:{getItem(){return raw;},setItem(k,v){assert.equal(k,'number-rush.audio-mix.v1');raw=v;}}};
  vm.runInNewContext(fs.readFileSync(require.resolve('../assets/grove-audio.js'),'utf8'),{
    window:win, setTimeout(fn,ms){if(!ms)tasks.push(fn);},
    setInterval(fn){intervals.set(fn,fn);return fn;},clearInterval(fn){intervals.delete(fn);}
  });
  const a=win.groveAudio;
  const step=t=>{
    ctx.currentTime+=t;
    for (const n of nodes) if (n.end<=ctx.currentTime)n.onended();
    for (const fn of intervals.values())fn();
  };
  const start=()=>{
    a.connect(ctx);a.update(state('home'));
    assert.equal(faces['data-grove-audio'],'warming');
    while(tasks.length)tasks.shift()();
    assert.equal(a.active,true);
  };
  return {a,ctx,doc,win,events,faces,intervals,nodes,history,start,step,tasks,raw:()=>raw,count:()=>count};
}

test('mixer levels accept explicit zero and protect invalid or future settings', () => {
  assert.deepEqual(levels({voice:'0',effects:101,music:-1,master:0}),{voice:85,effects:85,music:80,master:0});
  const f=fixture('{"unknown":9,"effects":5}');
  assert.equal(f.a.setLevel('voice',50),true);
  assert.equal(JSON.parse(f.raw()).unknown,9);
  assert.equal(f.a.levels().effects,5);
  for (const [k,v] of [['master',-5],['music',101],['__proto__',0],['voice',NaN]])assert.equal(f.a.setLevel(k,v),false);
  for(const raw of ['{','[]','0','null']){
    const broken=fixture(raw);
    assert.equal(broken.a.setLevel('voice',0),false);
    assert.equal(broken.raw(),raw);
    assert.equal(broken.a.levels().voice,0);
  }
});

test('one scheduler, bounded rapid input, no queued speech on pause or interruption', () => {
  const {a,ctx,doc,events,faces,intervals,nodes,history,start,step,count}=fixture();
  start();
  for(let i=1;i<=7;i++)a.register('you-'+i,buffer(1,22050,22050));
  for(let i=0;i<30;i++)a.update(state('playing'));
  assert.equal(intervals.size,1);
  a.answer('you',1);assert.ok(history.includes(.55));
  for(let i=2;i<=100;i++)a.answer('you',i);
  assert.equal(a.diagnostics().word,'you-7');
  assert.ok(nodes.size<=48);
  step(.08);a.update(state('confirm'));step(.2);
  assert.equal(nodes.size,0);assert.equal(intervals.size,0);
  a.update(state('playing'));step(.35);assert.equal(a.diagnostics().voiced,false);
  const before=count();step(90);assert.ok(count()-before<20);
  a.answer('you',2);ctx.state='suspended';events.statechange();
  assert.equal(nodes.size,0);assert.equal(intervals.size,0);
  ctx.state='running';events.statechange();assert.equal(intervals.size,1);assert.equal(a.diagnostics().voiced,false);
  doc.hidden=true;events.visibilitychange();a.answer('you',7);a.cue('fever');
  assert.equal(nodes.size,0);assert.equal(intervals.size,0);
  doc.hidden=false;events.visibilitychange();events.pageshow();a.answer('you',7);
  assert.equal(intervals.size,0);
  assert.equal(nodes.size,0);
  a.update(state('confirm'));assert.equal(intervals.size,0);
  a.update(state('playing'));assert.equal(intervals.size,1);
  assert.equal(a.diagnostics().voiced,false);
  a.update(state('playing',{sfx:false,bgm:false}));step(.2);
  a.answer('you',1);a.cue('win');assert.equal(nodes.size,0);
  a.fallback();assert.equal(faces['data-grove-audio'],undefined);
});

test('result is played once, supersedes last tap, and never replays from review', () => {
  const {a,start,step,count}=fixture();start();
  a.register('you-5',buffer(1,24000,24000));
  a.update(state('playing'));step(.5);
  const win=state('finished',{perfect:true});
  a.update(win);const n=count();a.answer('you',7);a.update(win);
  assert.equal(count(),n);assert.equal(a.diagnostics().word,'you-5');
  a.update(state('review'));step(.3);a.update(win);
  assert.equal(a.diagnostics().voiced,false);
  assert.equal(a.diagnostics().track,'perfect');
});

test('failed sample allocation releases the reservation for Pyxel', () => {
  const {a,ctx,faces}=fixture();
  ctx.createGain=()=>{throw Error('device failure');};
  a.connect(ctx);a.update(state('home'));
  assert.equal(a.active,false);assert.equal(a.diagnostics().failed,true);
  assert.equal(faces['data-grove-audio'],undefined);
});

test('a picture capture and immediate handoff get one Luna reply, not a replay', () => {
  const {a,start,count,step}=fixture();start();
  a.register('cpu-1',buffer(1,22050,22050));
  a.update(picture('playing',{turn:'cpu',cpu_count:0,deal_id:6}));
  step(.5);
  const handoff=picture('playing',{turn:'you',cpu_count:1,deal_id:6});
  a.update(handoff);
  assert.equal(a.diagnostics().word,'cpu-1');
  const n=count();
  a.update(handoff);
  assert.equal(count(),n);
  a.update(picture('playing',{turn:'you',cpu_count:2,deal_id:7}));
  assert.equal(a.diagnostics().word,'');
});

test('loading can precompute PCM without a device and recover if allocation fails', () => {
  for(const failAt of [3,11]){
    let n=0;
    const f=fixture(null,function({numberOfChannels,length,sampleRate}){
      if(++n===failAt)throw Error('constructor unsupported');
      return buffer(numberOfChannels,length,sampleRate);
    });
    while(f.tasks.length)f.tasks.shift()();
    assert.equal(f.a.diagnostics().bufferCount,Math.min(failAt-1,10));
    assert.equal(f.nodes.size,0);
    assert.equal(f.intervals.size,0);
    f.a.connect(f.ctx);f.a.update(state('home'));
    while(f.tasks.length)f.tasks.shift()();
    assert.equal(f.a.diagnostics().bufferCount,10);
    assert.equal(f.a.diagnostics().track,'title');
    assert.equal(f.intervals.size,1);
  }
});

function forestBank(skip='') {
  const f=fixture();
  f.win.chainVoice={bank:'forest-v1'};
  f.start();
  const keys=['you','cpu'].flatMap(owner=>Array.from({length:7},(_,n)=>owner+'-'+(n+1)));
  for (const key of keys.concat(f.a.extraVoices)) {
    if (key!==skip)f.a.register(key,buffer(1,12000,22050));
  }
  return f;
}

test('forest voices announce only the actual level, FEVER once and priority over rapid answers',()=>{
  for(const owner of ['you','cpu']){
    const {a,step}=forestBank();
    assert.equal(a.diagnostics().voices,23);
    a.update(picture('playing'));
    for(let i=1;i<=9;i++) {
      a.answer(owner,i);
      assert.equal(a.diagnostics().word,owner+'-'+Math.min(i,7));
      step(1);
    }
    a.answer(owner,1);
    assert.equal(a.diagnostics().word,owner+'-start');
    for(let i=2;i<=40;i++) {
      a.answer(owner,i);
      assert.equal(a.diagnostics().word,owner+'-'+(i<4?'start':i<7?4:7));
    }
    a.setLevel('voice',0);
    assert.equal(a.diagnostics().voiced,false);
    a.setLevel('voice',85);step(2);
    assert.equal(a.diagnostics().word,'');
  }
});

test('forest closing line uses the game result, including a CPU or tied full clear',()=>{
  const {a,step,count}=forestBank();
  for(const [result,key] of [
    [state('finished',{won:true}),'you-clear'],
    [state('finished',{kind:'battle',won:true}),'you-win'],
    [state('finished',{kind:'battle',won:false}),'you-loss'],
    [state('finished',{kind:'battle',perfect:true,won:true}),'you-perfect'],
    [picture('finished',{winner:'you',perfect_clear:false,perfect:true}),'cpu-loss'],
    [picture('finished',{winner:'cpu'}),'cpu-win'],
    [picture('finished',{winner:'cpu',perfect_clear:true}),'cpu-perfect'],
    [picture('finished',{winner:'draw',perfect_clear:true}),'you-perfect'],
    [picture('finished',{winner:'draw'}),'']
  ]){
    a.update(state('playing'));step(1);
    a.answer('you',7);a.update(result);step(.06);
    assert.equal(a.diagnostics().word,key);
    const n=count();a.answer('cpu',7);a.update(result);
    assert.equal(count(),n);
    a.update(state('review'));step(.1);a.update(result);
    assert.equal(a.diagnostics().voiced,false);
  }
});

test('a missing result clip cannot substitute a number or start late',()=>{
  const {a,step}=forestBank('you-perfect');
  a.update(state('playing'));a.answer('you',4);
  const result=state('finished',{perfect:true});
  a.update(result);step(.15);
  a.register('you-perfect',buffer(1,22050,22050));
  a.update(result);step(1);
  assert.equal(a.diagnostics().word,'');
  assert.equal(a.diagnostics().voiced,false);
});

test('peak rounding preserves normal voice samples and keeps even combined peaks in bounds',()=>{
  const f=fixture();
  let output;
  const create=f.ctx.createWaveShaper;
  f.ctx.createWaveShaper=()=>output=create();
  f.start();
  const a=output.curve;
  assert.ok(a.at(-1)<.429 && a.at(-1)>.41);
  for(let i=0;i<a.length;i++){
    const input=2*i/(a.length-1)-1;
    if(Math.abs(input)<.36)assert.equal(a[i],input);
    if(i>0)assert.ok(a[i]>=a[i-1]);
    assert.equal(a[i]+a[a.length-1-i],0);
  }
});
