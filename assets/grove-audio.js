/* Presentation-only Web Audio orchestra. The game owns all decisions and saves.
 * Keep the original Pyxel mix available until a working output takes over. */
(function (host) {
  'use strict';
  const score = host.groveScore;
  const LEVELS = {master: 85, music: 80, effects: 85, voice: 85};
  const KEY = 'number-rush.audio-mix.v1';
  const scenes = ['numbers','sprint','garden','relay'];
  function levels(raw) {
    const result = {...LEVELS};
    if (raw) for (const key of Object.keys(result)) {
      if (Number.isInteger(raw[key]) && raw[key]>=0 && raw[key]<=100) result[key]=raw[key];
    }
    return result;
  }
  function describe(s) {
    const sh = s.screen==='shiritori' ? s.shiritori : null;
    const a = sh || s, phase = sh ? a.phase : s.screen;
    const battle = (sh ? a.mode : s.kind)==='battle';
    const game = sh ? (battle?'relay':'garden') : (battle?'sprint':'numbers');
    let name='menu';
    if (phase==='home') name='title';
    if (phase==='playing' || phase==='blocked') name=game;
    if (['confirm','paused','resuming'].includes(phase)) name='';
    if (phase==='review') name='rest';
    if (phase==='finished') {
      name=sh ? (a.perfect_clear ?? a.perfect) ? 'perfect'
        : a.winner==='you'?'win':a.winner==='cpu'?'loss':'rest'
        : s.perfect?'perfect':s.won?'win':'loss';
    }
    const chains=a.chain || {};
    const tier=Math.max(chains.you?.tier||0, chains.cpu?.tier||0);
    const progress=(a.completed||0)/(a.total||s.max_number||40);
    return {name,game,phase,playing:scenes.includes(name),mistakes:a.mistakes||0,
      level: Math.max(progress>=.8?2:progress>=.5?1:0,tier>=3?2:tier>=2?1:0),
      cpuCount:sh?.cpu_count, cpuChain:chains.cpu?.count || 0,
      countdown:s.countdown, turn:sh?.turn, deal:sh?.deal_id, bgm:!!s.bgm, sfx:!!s.sfx};
  }
  // A picture PERFECT is a full clear, including CPU wins and ties. Its
  // reaction must not claim a player victory. Partial results stay quiet.
  function closingLine(scene, winner) {
    if (scene.name==='perfect')return winner==='cpu'?'cpu-perfect':'you-perfect';
    if (scene.name==='win') {
      if (scene.game==='relay')return 'cpu-loss';
      return scene.game==='sprint'?'you-win':'you-clear';
    }
    if (scene.name==='loss')return scene.game==='relay'?'cpu-win':'you-loss';
    return '';
  }
  // Keep the original recordings intact on disk. Trim only
  // the silent margins and match active RMS without sacrificing peak headroom.
  function prepareVoice(buffer, owner) {
    const a=buffer.getChannelData(0), rate=buffer.sampleRate;
    let first=0,last=a.length-1;
    while(first<last && Math.abs(a[first])<.003) first++;
    while(last>first && Math.abs(a[last])<.003) last--;
    const start=Math.max(0,first/rate-.012), end=Math.min(buffer.duration,last/rate+.032);
    let power=0,peak=0;
    for(let i=first;i<=last;i++) {
      power+=a[i]*a[i];peak=Math.max(peak,Math.abs(a[i]));
    }
    const rms=Math.sqrt(power/(last-first+1));
    return {start,duration:end-start,rate:owner==='you'?1.022:.985,
      gain:Math.min(.75,.144/Math.max(.001,rms),.48/Math.max(.001,peak))};
  }
  if (typeof module!=='undefined') module.exports={describe,levels,prepareVoice};
  if (!score || !host.document) return;
  const doc=host.document, root=doc.documentElement;
  let ctx, buses, active=false, failed=false, state=null, mix=levels(), writable=true;
  let waitForGame=false;
  let tick=0, nextAt=0, timer=0, track='', layer=0, saved=null, duckUntil=0;
  let spoken=null, lastWord='', lastVoiceAt=-10, lastCue=-10;
  const alternate={you:false,cpu:false};
  const forest=()=>host.chainVoice?.bank==='forest-v1';
  const samples=new Map(), playing=new Set(), clips=new Map();
  try {
    const old=JSON.parse(host.localStorage.getItem(KEY) || '{}');
    writable=old && typeof old==='object' && !Array.isArray(old);
    mix=levels(old);
  } catch (_) { writable=false; }
  function adjust(param,value,seconds=.028) {
    const t=ctx.currentTime;
    param.cancelScheduledValues(t);
    param.setTargetAtTime(value,t,seconds);
  }
  function volume() {
    if (!buses) return;
    adjust(buses.master.gain,mix.master/100);
    adjust(buses.music.gain,state?.bgm?mix.music/100:0);
    adjust(buses.effects.gain,state?.sfx?mix.effects/100:0,.012);
    adjust(buses.voice.gain,state?.sfx?mix.voice/100:0,.012);
  }
  function setLevel(key,value) {
    if(!Object.hasOwn(LEVELS,key) || !Number.isInteger(value) || value<0 || value>100)return false;
    mix[key]=value;
    if (active) guard(()=>{
      volume();
      if (!mix.voice || !mix.master)resetVoice();
      if (!mix.effects || !mix.master) {
        clear('effects',.018);
        clear('ui',.018);
      }
    });
    if (!writable) return false;
    try {
      const stored=JSON.parse(host.localStorage.getItem(KEY)||'{}');
      if(!stored || typeof stored!=='object' || Array.isArray(stored))return false;
      host.localStorage.setItem(KEY,JSON.stringify({...stored,...mix}));
      return true;
    } catch (_) {return false;}
  }
  function release(item) {
    if (!playing.delete(item)) return;
    if (spoken===item) spoken=null;
    try { item.source.disconnect(); } catch (_) {}
    try { item.gain.disconnect(); } catch (_) {}
  }
  function stop(item,fade=0) {
    if(!item || !playing.has(item))return;
    const t=ctx.currentTime;
    try {
      if (fade>0 && item.at<t && ctx.state==='running') {
        const p=item.gain.gain;
        if (p.cancelAndHoldAtTime) p.cancelAndHoldAtTime(t);
        else {const v=p.value;p.cancelScheduledValues(t);p.setValueAtTime(v,t);}
        p.linearRampToValueAtTime(0,t+fade);
        item.source.stop(t+fade+.002);
        return;
      }
      item.source.stop();
    } catch (_) {}
    release(item);
  }
  function clear(group,fade=0) {
    for(const item of playing) if(!group || item.group===group)stop(item,fade);
  }
  function duck(seconds) {
    const now=ctx.currentTime, param=buses.duck.gain;
    duckUntil=Math.max(duckUntil,now+seconds);
    param.cancelScheduledValues(now);
    param.setTargetAtTime(.55,now,.027);
    param.setTargetAtTime(1,duckUntil,.16);
  }
  function resetVoice(fade=0) {
    clear('voice',fade);
    lastWord='';lastVoiceAt=-10;duckUntil=0;
    if(buses)adjust(buses.duck.gain,1,.07);
  }
  function play(buffer,group,at,rate,offset,duration,level,attack,tail) {
    const source=ctx.createBufferSource(), gain=ctx.createGain();
    // Bound the graph even in a stalled renderer or repeated rapid input.
    if (playing.size>=48) stop(playing.values().next().value);
    const item={source,gain,group,at,end:at+duration};
    playing.add(item);
    try {
      source.buffer=buffer;
      source.playbackRate.value=rate;
      const env=gain.gain;
      env.setValueAtTime(0,at);
      env.linearRampToValueAtTime(level,at+Math.min(attack,duration*.21));
      env.setValueAtTime(level,at+duration-Math.min(tail,duration*.46));
      env.linearRampToValueAtTime(0,at+duration);
      source.connect(gain);gain.connect(buses[group==='ui'?'effects':group]);
      source.onended=()=>release(item);
      source.start(at,offset);source.stop(at+duration+.002);
      return item;
    } catch (e) { stop(item);throw e; }
  }
  function tone(group,at,instrument,midi,level,duration) {
    const {buffer,base}=samples.get(instrument);
    const rate=2**((midi-base)/12);
    const length=Math.min(duration,buffer.duration/rate);
    play(buffer,group,at,rate,0,length,level,.003,group==='music'?.12:.045);
  }
  function musicStep(song,time,n) {
    const unit=30/song.bpm;
    score.step(song,n,layer,(voice,pitch,strength,span,delay=0)=>{
      tone('music',time+unit*delay,voice,pitch,strength,span*unit);
    });
  }
  function pump() {
    if (!track || !active || doc.hidden || ctx.state!=='running')return;
    const song=score.songs[track],interval=30/song.bpm,now=ctx.currentTime;
    // A background stall must not flush missed notes into one chord on return.
    if(nextAt<now-.015) {
      const missed=Math.ceil((now-nextAt)/interval);
      tick=(tick+missed)%(song.size*song.bars.length);
      nextAt+=missed*interval;
    }
    while(nextAt<now+.16) {
      musicStep(song,nextAt,tick);
      nextAt+=interval;
      tick=(tick+1)%(song.size*song.bars.length);
    }
  }
  function transport(name,resumable=false,delay=0) {
    if (track===name)return;
    if(track && resumable)saved={name:track,tick};
    clearInterval(timer);timer=0;
    clear('music',.085);
    track=name;
    if (!name)return;
    tick=saved?.name===name?saved.tick:0;
    saved=null;nextAt=ctx.currentTime+.025+delay;
    pump();
    timer=setInterval(()=>guard(pump),48);
  }
  const cues={
    select: [['wood',72,.09,.14,0]],
    back: [['felt',67,.088,.19,0],['wood',62,.068,.14,.063]],
    start: [['wood',62,.1,.24,0],['wood',69,.085,.19,.085],['bell',74,.064,.34,.15]],
    replay: [['wood',69,.09,.18,0],['wood',74,.077,.22,.081],['bell',78,.055,.28,.145]],
    tick: [['wood',60,.081,.11,0]],
    miss: [['felt',64,.115,.16,0],['wood',58,.078,.21,.085]],
    turn: [['felt',55,.082,.25,0],['felt',62,.065,.22,.1]],
    counter: [['reed',62,.075,.17,0],['wood',69,.09,.23,.085],['wood',71,.088,.22,.17]],
    discovery: [['wood',67,.107,.25,0],['bell',74,.074,.31,.094],['bell',78,.055,.46,.2]],
    super: [['wood',69,.115,.2,0],['bell',74,.077,.24,.07],['wood',78,.087,.23,.144],['bell',81,.051,.35,.212]],
    fever: [['bass',50,.105,.36,0],['wood',69,.123,.22,0],['bell',74,.08,.32,.077],
      ['reed',78,.075,.34,.155],['bell',81,.068,.45,.235],['felt',86,.044,.38,.32]],
    win: [['wood',65,.122,.27,0],['wood',69,.1,.23,.11],['bell',72,.095,.3,.23],
      ['reed',77,.091,.57,.375],['felt',69,.096,.68,.38],['bell',81,.057,.55,.49]],
    perfect: [['bass',41,.148,.51,0],['wood',65,.12,.26,0],['wood',69,.109,.24,.085],
      ['wood',72,.112,.24,.17],['bell',74,.086,.3,.26],['reed',77,.093,.37,.36],
      ['bell',81,.077,.36,.49],['string',69,.081,.88,.6],['wood',77,.093,.6,.67],
      ['bell',84,.079,.78,.67],['bell',81,.052,.65,.78]],
    loss: [['felt',69,.086,.34,0],['felt',64,.09,.27,.215],['wood',66,.101,.32,.42],['felt',69,.085,.5,.56]],
    rest: [['wood',64,.078,.27,0],['felt',67,.067,.42,.17]],
  };
  function cue(type) {
    if (!state?.sfx || !mix.master || !mix.effects || !cues[type])return;
    const now=ctx.currentTime;
    if(type==='select' && now-lastCue<.075)return;
    lastCue=now;
    // A menu command is followed by a state change on the next frame.
    // Let that brief confirmation finish without carrying gameplay cues over.
    const ui=['back','select','replay','start'].includes(type);
    if(ui)clear('ui',.014);
    for (const [voice,pitch,strength,length,delay] of cues[type])
      tone(ui?'ui':'effects',now+delay,voice,pitch,strength,length);
  }
  function speak(key,priority=false) {
    const entry=clips.get(key);
    if (!entry || !mix.master || !mix.voice || !state.sfx)return;
    const now=ctx.currentTime;
    if (key===lastWord && now-lastVoiceAt<2.9)return;
    if (spoken && !priority && now<spoken.end-.055)return;
    if (!priority && now-lastVoiceAt<.80)return;
    if (spoken)stop(spoken,.018);
    const {buffer,profile}=entry, length=profile.duration/profile.rate;
    duck(length+.03);
    spoken=play(buffer,'voice',now+.006,profile.rate,profile.start,length,profile.gain,.009,.028);
    lastWord=key;lastVoiceAt=now;
  }
  function answer(owner,count) {
    if(!state?.playing || !state.sfx || !mix.master || count<1)return;
    const cpu=owner==='cpu', picture=state.game==='garden'||state.game==='relay';
    const now=ctx.currentTime;
    if (count===4)cue('super');
    else if (count!==7 && mix.effects) {
      const root=score.songs[state.name].tonic;
      const note=root+[0,4,7,9,7,9,12,7,4,9,7,12][(count-1)%12]-(cpu?12:0);
      tone('effects',now,cpu?'felt':picture?'wood':'bell',note,.136,.19);
      tone('effects',now+(picture?.064:.036),cpu?'wood':picture?'bell':'wood',note+7,.079,.235);
      if(count>=2)tone('effects',now+.089,'felt',root+12,.057,.19);
      if(count>=5)tone('effects',now+.024,'seed',57,.042,.09);
    }
    // Do not queue or restart "fever" on every later tap.
    if(count>7)return;
    let level=count;
    if (forest() && count===1) {
      if (alternate[owner])level='start';
      alternate[owner]=!alternate[owner];
    }
    speak(owner+'-'+level,count===4 || count===7);
  }
  function update(s) {
    const previous=state, a=state=describe(s);
    if (s.audio_available===false) {disable();return;}
    // On return the last playing snapshot may already be paused in Python.
    // Wait for its DOM publication before scheduling any more game notes.
    if (!doc.hidden)waitForGame=false;
    layer=a.playing?a.level:0;
    if(!active)ready();
    if (!active || doc.hidden || ctx.state!=='running')return;
    if(!previous || previous.bgm!==a.bgm || previous.sfx!==a.sfx)volume();
    const changed=previous?.phase!==a.phase || (a.playing && previous?.game!==a.game) ||
      (a.playing && previous?.deal!==a.deal);
    const result=changed && a.phase==='finished' && previous?.phase!=='review';
    if (changed || (!a.sfx && previous?.sfx)) {
      clear('effects',a.sfx ? .035 : 0);
      if(!a.sfx || !a.name)clear('ui',.018);
      resetVoice(a.sfx?.018:0);
    }
    if (a.phase==='countdown' || a.phase==='intro' || a.phase==='home' || a.phase==='ready' ||
        a.phase==='finished' || (a.deal && a.deal!==previous?.deal))saved=null;
    transport(a.bgm?a.name:'',!a.name || !a.bgm,result&&a.sfx?.84:0);
    if (result) {
      cue(a.name);
      if (a.sfx) {
        if (forest()) {
          const key=closingLine(a,s.shiritori?.winner);
          if(key)speak(key,true);
        }
        // A cached pre-forest loader only knows the old non-numeric cheers.
        else if(a.name==='perfect')speak('you-5',true);
        else if(a.name==='win')speak('you-3',true);
        else if(a.name==='loss')speak('you-4',true);
      }
    } else if (changed && a.playing && !['paused','resuming','confirm'].includes(previous?.phase)) {
      cue(previous?.phase==='finished'?'replay':'start');
    }
    else if (a.playing && previous?.playing) {
      if (a.mistakes>previous.mistakes)cue('miss');
      if (a.turn==='cpu' && previous.turn==='you')cue('turn');
      // The last CPU capture can hand the turn back within the same update.
      // In that snapshot the chain is already cleared, so chain-ui has no
      // event to voice. Use the recorded capture, never infer a legal move.
      if (a.game==='relay' && a.turn==='you' && !a.cpuChain &&
          a.cpuCount>previous.cpuCount)answer('cpu',1);
    } else if (a.countdown && a.countdown!==previous?.countdown)cue('tick');
  }
  function silence() {
    if(!ctx)return;
    transport('',true);
    clear();resetVoice();
  }
  function disable() {
    failed=true;active=false;
    root.removeAttribute('data-grove-audio');
    try {silence();} catch (_) {}
    try {buses?.output.disconnect();} catch (_) {}
  }
  function guard(fn) {
    if(failed)return;
    try {return fn();} catch (_) {disable();}
  }
  function ready() {
    if (!buses || failed || doc.hidden || ctx.state!=='running')return;
    if (!state || samples.size!==10) {
      // SDL may begin before the first DOM snapshot. Reserve the mix while
      // the instrument bank is being built on an unlocked device.
      root.setAttribute('data-grove-audio','warming');
      return;
    }
    active=true;
    root.setAttribute('data-grove-audio','on');
    volume();
    if(!waitForGame && state?.bgm)transport(state.name);
  }
  // Prepare standalone PCM during the loader wait. No device, playback or
  // network access for these samples before a gesture. Older engines fill missing entries on
  // the actual context after unlock.
  const instruments=['wood','felt','flute','reed','bell','bass','string','kick','brush','seed'];
  if (typeof host.AudioBuffer==='function') {
    const factory={createBuffer(numberOfChannels,length,sampleRate) {
      return new host.AudioBuffer({numberOfChannels,length,sampleRate});
    }};
    function preload() {
      if(ctx || failed)return;
      try {
        const name=instruments[samples.size];
        samples.set(name,score.sample(factory,name));
        if(samples.size<instruments.length)setTimeout(preload,0);
      } catch (_) { /* Use context.createBuffer after unlock. */ }
    }
    setTimeout(preload,0);
  }
  function connect(context) {
    if (ctx || failed)return;
    ctx=context;
    const master=ctx.createGain(),duckBus=ctx.createGain();
    const music=ctx.createGain(),effects=ctx.createGain(),voice=ctx.createGain();
    const output=ctx.createWaveShaper(),curve=new Float32Array(4097);
    for(let i=0;i<curve.length;i++) {
      const x=i/2048-1,a=Math.abs(x);
      // The voice on its own stays below the knee at default levels.
      // Round only strong transients when it coincides with a chord or cue.
      curve[i]=a<=.36?x:Math.sign(x)*(.36+.067*Math.tanh((a-.36)/.067));
    }
    output.curve=curve;
    music.connect(duckBus);duckBus.connect(master);effects.connect(master);voice.connect(master);
    master.connect(output);output.connect(ctx.destination);
    buses={master,duck:duckBus,music,effects,voice,output};
    ctx.addEventListener('statechange',()=>guard(()=>{
      if (ctx.state==='running') ready();
      else { silence(); if(ctx.state==='closed')disable(); }
    }));
    ready();
    // Build once, outside the input handler. Each slice yields before the next
    // instrument. Release the reservation if the modern UI never starts.
    const names=instruments.filter(name=>!samples.has(name));
    function prepare() {
      guard(()=>{
        const name=names.shift();
        samples.set(name,score.sample(ctx,name));
        if(names.length)setTimeout(prepare,0);
        else ready();
      });
    }
    if(names.length)setTimeout(prepare,0);
    setTimeout(()=>{
      if(!active && !state && !failed)root.removeAttribute('data-grove-audio');
    },8000);
  }
  function event(callback) {
    if(active && !waitForGame && !doc.hidden && ctx.state==='running')guard(callback);
  }
  function hide() {
    waitForGame=!!state?.playing;
    silence();
  }
  doc.addEventListener('visibilitychange',()=>guard(doc.hidden?hide:ready));
  host.addEventListener('pagehide',()=>guard(hide));
  host.addEventListener('pageshow',()=>guard(ready));
  host.groveAudio={
    extraVoices:Object.freeze(['you-start','cpu-start','you-clear','you-win','you-loss',
      'you-perfect','cpu-win','cpu-loss','cpu-perfect']),
    connect: c=>guard(()=>connect(c)),
    register(key,buffer){guard(()=>clips.set(key,{buffer,profile:prepareVoice(buffer,key.split('-')[0])}));},
    get active(){return active;},
    update:s=>guard(()=>update(s)),
    fallback:disable,
    cue:type=>event(()=>cue(type)),
    answer:(owner,count)=>event(()=>answer(owner,count)),
    preview:()=>event(()=>{if(state?.name==='title')speak(forest()?'you-start':'you-3');}),
    stopPreview:()=>event(()=>{if(state?.name==='title')resetVoice();}),
    levels:()=>({...mix}),setLevel,
    diagnostics:()=>({active,failed,track,tick,layer,bufferCount:samples.size,voices:clips.size,
      live:playing.size,voiced:!!spoken,word:lastWord,clock:ctx?.state,timer:!!timer}),
  };
})(typeof window==='undefined'?{}:window);
