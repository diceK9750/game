/* Lantern Festival — original miniature scores. Each note is an eighth-note
 * position, not a game frame. + raises a degree one octave, _ sustains, . rests.
 * The same four-note call (3 5 6 2) returns in different meters and answers. */
(function (host) {
  'use strict';
  const parts = {
    lantern: [
      '1 3_562_5.', '5 2_3_5_..', '6 6_1+_7_5.', '4 4_32_1..',
      '2 2_346_4.', '1 3_561+_..', '4 6_54_3_2', '5 5___..25',
    ],
    river: [
      '4 6_51+_65.', '3 7_5_32_3', '2 4_2_64_2', '1 3___..35',
      '6 1+_7_65_3', '2 42_6_4_2', '5 5_6_7_2+_', '1 1+___.532',
    ],
    skip: [
      '1 3.561+_5.', '6 6.53_.12', '4 4.631+_6.', '5 7.5_2_..',
      '1 3.5_6.1+2+', '3 3+_2+_7.53', '2 4.6_4.32', '5 5_.27_..',
    ],
    dash: [
      '6 6_1+2+3+.1+.', '4 6.541_46', '1 5_3+_2+_1+.', '5 7_52.35.',
      '6 6.71+3+_2+.', '4 1+_645.43', '2 2_64.234', '5 5___..25',
    ],
    stroll: [
      '1 3_5.6_5.', '3 7__53_..', '4 6_54__32', '1 3___..12',
      '2 4__2.46.', '6 5_31+__65', '4 4_2_1_2.', '5 5___..2.',
    ],
    meadow: [
      '4 6__5.31.', '1 3_2.5_..', '6 1+_7.6_5.', '3 3___....',
      '2 4__6.42.', '1 3__5.31.', '5 2_57_6_5', '1 1___..12',
    ],
    sway: [
      '1 3_565_', '6 1+__653', '4 4_6_1+_', '5 7__5..',
      '3 3_5.7_', '6 6_31+__', '2 4_32_4', '5 5___..',
    ],
    waltz: [
      '4 6_1+2+1+6', '1 5__3_1', '2 2_46_4', '3 5___..',
      '4 6__413', '2 2__46_', '5 7_52+_7', '1 1+__..5',
    ],
    ribbon: [
      '1 3.561+5', '5 7_52_5', '6 6531+_6', '4 4__1.2',
      '2 4.64_2', '3 5_37_5', '4 6_51+_6', '5 7__5.2',
    ],
    spark: [
      '6 6_71+3+_', '3 2+_7_5.', '4 1+_6461+', '1 5__3..',
      '2 4.6_2+_', '6 1+_6_3.', '5 5_27_5', '1 1+__5_2',
    ],
    crown: [
      '1 1_35_61+_', '4 6_1+_3+_..', '1 2+_1+_5_3.', '5 7_52_3_5',
      '6 1+_3+_2+1+_6', '4 6_543_1.', '5 2_57_2+_7', '1 1+___..5.',
    ],
    shelter: [
      '6 3__65_', '4 4__3_1', '1 3_21__', '5 2___..',
      '2 4__2_4', '3 5__3_5', '4 6_54_2', '1 3_1_..',
    ],
  };
  const settings = {
    // BPM, tonic (MIDI), eighths/bar, lead, bass motion, percussion, form
    title:   [116, 65, 8, 'flute', 2, 1, 'lantern river lantern crown'],
    menu:    [ 94, 62, 6, 'wood',  1, 0, 'sway waltz'],
    numbers: [106, 62, 8, 'wood',  1, 1, 'stroll meadow stroll river'],
    sprint:  [138, 64, 8, 'reed',  2, 2, 'skip dash skip lantern'],
    garden:  [ 88, 60, 6, 'flute', 0, 0, 'waltz sway waltz spark'],
    relay:   [122, 62, 6, 'wood',  2, 1, 'ribbon spark ribbon waltz'],
    win:     [114, 65, 8, 'reed',  2, 1, 'crown river'],
    perfect: [132, 65, 8, 'bell',  2, 2, 'crown skip river lantern'],
    loss:    [ 87, 62, 6, 'felt',  0, 0, 'shelter sway'],
    rest:    [ 80, 60, 6, 'wood',  0, 0, 'sway shelter'],
  };
  const scale = [0, 2, 4, 5, 7, 9, 11];
  const pitch = degree => 12 * Math.floor((degree - 1) / 7) + scale[(degree - 1) % 7];
  function bar(text, size) {
    const [chord, line] = text.split(' ');
    const steps = [];
    let last;
    for (const ch of line) {
      if (ch === '+') { last.pitch += 12; continue; }
      if (ch === '_') last.length++;
      if (ch === '.' || ch === '_') steps.push(null);
      else {
        last = {pitch: pitch(Number(ch)), length: 1};
        steps.push(last);
      }
    }
    if (steps.length !== size) throw Error('Bar length: ' + text);
    return {root: Number(chord), steps};
  }
  const songs = {};
  for (const [key, [bpm, tonic, size, lead, motion, pulse, form]] of Object.entries(settings)) {
    const bars = form.split(' ').flatMap(name => parts[name].map(text => bar(text, size)));
    songs[key] = {bpm, tonic, size, lead, motion, pulse, bars};
  }

  // One compact sample per instrument. Inharmonic transients for the mallets,
  // a delayed vibrato and breath for the flute, and a separate brushed kit.
  const specs = {
    wood:  [67, .88, .003, 5.2, [[1,1,0],[3.98,.23,19],[9.16,.045,40],[2,.11,10]]],
    felt:  [60, 1.65, .009, 2.6, [[1,1,0],[2.001,.38,2],[3.008,.13,4],[4.02,.055,10]]],
    bell:  [79, 1.28, .006, 3.5, [[1,1,0],[2.007,.27,4],[2.76,.055,8],[4.075,.10,13]]],
    flute: [69, 1.56, .049, .51, [[1,1,0],[2,.17,2],[3,.065,2]]],
    reed:  [68, 1.25, .023, .89, [[1,1,0],[2,.23,1],[3,.15,2],[5,.032,6]]],
    string:[60, 2.9, .14, .52, [[.997,.42,0],[1.003,.5,0],[2,.26,1],[3.01,.105,2]]],
    bass:  [39, 1.28, .013, 3.6, [[1,1,0],[2,.46,3],[3,.18,7],[6,.06,28]]],
    kick:  [36, .34, .006, 15, [[1,1,0],[2,.15,15]]],
    brush: [60, .2, .008, 28, []],
    seed:  [60, .11, .004, 48, []],
  };
  function sample(ctx, instrument) {
    const [base, length, attack, decay, harmonics] = specs[instrument];
    const rate = 24000, size = Math.round(length * rate);
    const buffer = ctx.createBuffer(1, size, rate), a = buffer.getChannelData(0);
    const hz = 440 * 2 ** ((base-69)/12);
    let seed = 47873, low = 0, phase = 0, peak = 0;
    for (let i=0; i<size; i++) {
      const t=i/rate;
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const noise = seed/2147483648 - 1;
      low += (noise-low) * .42;
      const vibrato = instrument === 'flute' || instrument === 'reed'
        ? .004 * Math.sin(32*t) * Math.min(1,t*4) : 0;
      const bend = instrument === 'kick' ? 1.78*Math.exp(-34*t) : 0;
      phase += 2*Math.PI*hz*(1+vibrato+bend)/rate;
      let x = 0;
      for (const [ratio, amp, damp] of harmonics) x += amp*Math.sin(phase*ratio)*Math.exp(-damp*t);
      if (instrument === 'brush') x=low;
      if (instrument === 'seed') x=noise-low;
      if (instrument === 'flute') x+=low*(.032+.13*Math.exp(-28*t));
      if (instrument === 'wood') x+=low*.115*Math.exp(-80*t);
      a[i]=x*Math.min(1,t/attack,(length-t)/.06)*Math.exp(-decay*t);
      peak = Math.max(peak, Math.abs(a[i]));
    }
    for(let i=0; i<size; i++) a[i]/=peak;
    return {buffer,base};
  }

  // Schedule one eighth on the audio clock. Layers change only with the
  // published state (progress, chain tier); no additional game rules here.
  function step(song, tick, level, note) {
    const {bars, size, tonic, lead, motion, pulse}=song;
    const number=Math.floor(tick/size)%bars.length, i=tick%size;
    const {root,steps}=bars[number], head=steps[i];
    const three=size===6, beat=three?3:2, section=Math.floor(number/8);
    const reply=section%2===1, lift=level>=1, rush=level>=2;
    const part = reply ? (lead==='flute'?'felt':'flute') : lead;
    const chord = [0,2,4].map(n => tonic+pitch(root+n));
    const bass=tonic+pitch(root)-24;
    const hook=number%4===0 || number%8===7;
    const swing=(!three && motion<2 && i%2)?.055:0;
    if (head) {
      const duration=head.length;
      const sustained=part==='flute'||part==='reed';
      note(part, tonic+head.pitch, (sustained?.072:.115)*(i%beat===0?1:.88),
        duration*(sustained?.93:1.35),swing);
      if ((section===2 || rush || (hook && i===0 && lead!=='bell')) && i%beat===0)
        note('bell',tonic+head.pitch+12,.031,1.33,.038);
    }
    if (i===0 || (i===size/2 && (motion || lift))) {
      note('bass',bass+(i && number%4!==3 ? 7:0),.091,i?1.5:2.45);
      if (!i && (reply || motion===0 || lift)) {
        note('string',chord[0]-12,.029,size*.94);
        note('string',chord[1]-12,.026,size*.90,.05);
      }
    }
    if (i%beat===1 || (motion===2 && i===size-2)) {
      const j=(number+Math.floor(i/beat))%3;
      note('felt',chord[j]-12,.051,1.61,.036);
      if (motion || lift) note('wood',chord[(j+1)%3] - (j===2?0:12),.034,.98,.067);
    }
    if ((pulse || lift) && (i===0 || (i===size/2 && (pulse===2 || lift))))
      note('kick',36,.083,1.14);
    if ((pulse || rush) && (i===(three?3:2) || (!three && i===6)))
      note('brush',58,.033,.77);
    if (pulse===2 || lift || (i===size-1 && pulse))
      note('seed',i%2?59:63,i%beat?.021:.013,.47,.028);
    if ((rush || (section===3 && hook)) && (i%2 || i===size-2))
      note('wood',chord[(i+number)%3],.044,1.15,.04);
    if (rush && i===size-1) note('seed',66,.025,.37,.53);
  }
  const api={songs,sample,step};
  if(typeof module!=='undefined')module.exports=api;
  else host.groveScore=api;
})(typeof window==='undefined'?{}:window);
