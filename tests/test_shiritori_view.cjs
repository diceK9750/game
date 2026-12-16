const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function harness(debug = false) {
  const doc = {activeElement: null, body: {}, documentElement: {}, events: {}, hasFocus: () => true,
    addEventListener(key, fn) { this.events[key] = fn; },
    emit(key, event = {}) { this.events[key]?.(event); }};
  class Element {
    constructor(tag, cls = '', text = '') {
      this.tagName = tag.toUpperCase(); this.className = cls; this.textContent = text; this.children = [];
      this.style = {}; this.dataset = {}; this.events = {}; this.hidden = false; this.parentElement = null;
    }
    append(...nodes) { for (const n of nodes) { n.parentElement = this; this.children.push(n); } }
    replaceChildren(...nodes) { this.children = []; this.append(...nodes); }
    setAttribute(key, val) { this[key] = val; }
    addEventListener(key, fn) { this.events[key] = fn; }
    emit(key, event = {}) { (this.events[key] || (() => {}))({preventDefault() {}, stopPropagation() {}, ...event}); }
    click() { this.emit('click'); }
    focus() { doc.activeElement = this; }
    contains(el) { return this === el || this.children.some(child => child.contains(el)); }
    closest() { for (let node = this; node; node = node.parentElement) if (node.hidden) return node; return null; }
    querySelectorAll(selector) { const all = this.children.flatMap(n => [n, ...n.querySelectorAll('*')]); return all.filter(n => selector === '*' || selector.split(',').some(s => s.trim().startsWith('.') ? n.className.split(' ').includes(s.trim().slice(1)) : n.tagName === s.trim().toUpperCase())); }
    querySelector(selector) { return this.querySelectorAll(selector)[0]; }
  }
  const E = (tag, cls, text) => new Element(tag, cls, text);
  const add = (parent, ...children) => { parent.append(...children); return parent; };
  const queue = [];
  const command = (action, value) => queue.push({action, value});
  const button = (text, action, value, cls) => { const b = E('button', cls, text); b.click = () => command(typeof action === 'function' ? action() : action, value); return b; };
  const portrait = () => { const image = E('div'); return {wrap: add(E('div'), image), image}; };
  const window = {};
  vm.runInNewContext(fs.readFileSync(require.resolve('../chain-ui.js'), 'utf8'), {window});
  window.rivalCursor=require('../rival-cursor.js').rivalCursor;
  const saved = new Map(debug ? [['number-rush.debug', '1']] : []); window.localStorage={getItem:k=>saved.get(k)||null,setItem:(k,v)=>saved.set(k,v),removeItem:k=>saved.delete(k)};
  vm.runInNewContext(fs.readFileSync(require.resolve('../shiritori-dictionary.js'), 'utf8'), {window});
  vm.runInNewContext(fs.readFileSync(require.resolve('../shiritori-ui.js'), 'utf8'), {window, document: doc});
  const view = window.createShiritoriView({section: (n, c) => E('section', c), E, add, button, portrait, command});
  const state = {phase: 'playing', turn: 'you', required: 'り', last_word: 'しりとり', remaining: 20, limit: 20,
    hints: 3, hint: null, selected: null, message: 'りからはじめよう', mistakes: 0, history: [], winner: null,
    mode:'battle', total:24, stock:0, completed:0, relinks:2, seen:[],
    catalog:[{id:'apple',icon:'🍎',words:['りんご','くだもの','たべもの']}],
    cards: Array.from({length:24}, () => ({id:'apple', icon:'🍎', words:['りんご','くだもの'], owner:null}))};
  return {view, state, queue, doc, window};
}

test('setup shares number-game hero and controls without story exposition', () => {
  const {view,state}=harness();
  view.update({...state,phase:'intro'});
  const intro=view.page.querySelector('.sh-ready');
  assert.equal(intro.hidden,false);
  assert.ok(intro.className.includes('nr-ready'));
  assert.equal(intro.querySelector('.nr-hero-cast').children.length,3);
  assert.ok(intro.querySelector('.nr-setup'));
  assert.equal(intro.querySelectorAll('.nr-segment').length,4);
  assert.ok(intro.querySelector('.nr-intro-copy').textContent.includes('読み方は自動'));
  assert.ok(!intro.querySelectorAll('*').some(e=>/そそのか|コウ/.test(e.textContent)));
  view.update({...state,phase:'playing'});
  assert.equal(intro.hidden,true);
});

test('leaving an unfinished round for setup requires confirmation',()=>{
  const {view,state,queue,doc}=harness();
  view.update({...state,phase:'paused'});
  const modeButton=view.page.querySelectorAll('button').find(b=>b.textContent==='モード選択へ');
  modeButton.click();
  assert.equal(queue.at(-1).action,'sh_pause');
  view.update({...state,phase:'paused'});
  const dialog=view.page.querySelectorAll('.nr-dialog').find(d=>d.querySelectorAll('h1').some(h=>h.textContent==='モード選択に戻りますか？'));
  assert.equal(dialog.hidden,false);
  assert.equal(doc.activeElement.textContent,'戻る', 'setup-confirm entry focuses affirmative primary');
  assert.ok(!queue.some(c=>c.action==='sh_setup'));
  dialog.querySelectorAll('button').find(b=>b.textContent==='戻る').click();
  assert.equal(queue.at(-1).action,'sh_setup');
});

test('shiritori delegates navigation to the common header and confirms restart after pausing',()=>{
  const {view,state,queue}=harness();
  view.update({...state,phase:'intro'});
  const intro=view.page.querySelector('.sh-ready');
  assert.ok(!intro.querySelectorAll('button').some(b=>b.textContent.includes('ゲーム選択')));
  view.headerAction('help'); assert.equal(view.isOverlayOpen(),true); assert.equal(intro.hidden,true);
  view.update({...state,phase:'playing'});
  assert.ok(!view.page.querySelector('.sh-stage').querySelectorAll('button').some(b=>/休憩|一時停止/.test(b.textContent)));
  view.headerAction('retry'); assert.equal(queue.at(-1).action,'sh_pause');
  assert.ok(!queue.some(c=>c.action==='sh_restart'));
  view.update({...state,phase:'paused'});
  const confirm=view.page.querySelectorAll('.nr-dialog').find(n=>n.querySelectorAll('h1').some(h=>h.textContent==='やり直しますか？'));
  assert.equal(confirm.hidden,false);
  confirm.querySelectorAll('button').find(b=>b.textContent==='やり直す').click();
  assert.equal(queue.at(-1).action,'sh_restart');
  view.update({...state,phase:'playing'}); assert.equal(confirm.hidden,true);
});

test('dictionary collects player answers only, hides undiscovered readings and returns to setup',()=>{
  const {view,state}=harness(); view.update({...state,phase:'intro',cards:[]});
  const open=view.page.querySelectorAll('.sh-dict-open')[0]; open.events.click();
  assert.equal(view.page.querySelector('.sh-dictionary').hidden,false);
  assert.equal(view.page.querySelectorAll('.sh-undiscovered').length,3);
  const back=view.page.querySelector('.sh-dict-header').querySelector('button'); back.events.click();
  assert.equal(view.page.querySelector('.sh-dictionary').hidden,true);
  view.update({...state,history:[{id:'apple',word:'くだもの',owner:'cpu',icon:'🍎'}]});
  assert.match(open.textContent,/0 \/ 3/);
  view.update({...state,history:[{id:'apple',word:'りんご',owner:'you',icon:'🍎'}]});
  assert.match(open.textContent,/1 \/ 3/);
  view.update({...state,phase:'finished',history:[{id:'apple',word:'りんご',owner:'you',icon:'🍎'}]});
  view.page.querySelectorAll('.sh-dict-open')[1].events.click();
  assert.equal(view.page.querySelectorAll('.sh-found').length,1);
  assert.equal(view.page.querySelectorAll('.sh-undiscovered').length,2);
});

test('dictionary challenge reveals each discovered word and celebrates full completion',()=>{
  const {view,state}=harness(); view.update({...state,phase:'intro',cards:[]});
  view.page.querySelectorAll('.sh-dict-open')[0].events.click();
  const challenge=view.page.querySelectorAll('button').find(b=>b.textContent==='発見チャレンジ');
  for(let i=0;i<3;i++) {
    challenge.events.click();
    const choice=view.page.querySelector('.sh-dict-choice');
    choice.events.click(); choice.events.click();
    assert.equal(view.page.querySelectorAll('.sh-found').length,i+1);
  }
  assert.match(view.page.querySelector('.sh-dict-notice').textContent,/コンプリート/);
  assert.match(view.page.querySelector('.sh-dict-progress').textContent,/100.0%/);
  assert.equal(view.page.querySelector('.sh-dict-entry').dataset.complete,'true');
});

test('one tap submits a card with no reading dialog and keeps stable 24 slots', () => {
  const {view, state, queue} = harness(); view.update(state);
  const cards = view.page.querySelectorAll('.sh-card'); assert.equal(cards.length, 24);
  cards[0].click(); assert.deepEqual(queue[0], {action:'sh_card', value:0});
  assert.equal(view.page.querySelector('.sh-overlay'), undefined);
  assert.match(cards[0]['aria-label'], /タップで自動回答/);
  view.update({...state, remaining:17, mistakes:1, message:'ちがうよ −3秒'});
  assert.equal(view.page.querySelectorAll('.sh-card')[0], cards[0]);
  assert.equal(cards[0].disabled, false);
});

test('rival tactics are separate selectable setup controls and absent in solo', () => {
  const {view,state,queue}=harness();
  view.update({...state,phase:'intro',rival_style:'chain',rival_style_label:'連鎖型'});
  const styles=view.page.querySelector('.sh-style-settings');
  const buttons=styles.querySelectorAll('button');
  assert.deepEqual(buttons.map(b=>b.textContent),['連鎖型','速攻型','反撃型']);
  assert.deepEqual(buttons.map(b=>b['aria-pressed']),['true','false','false']);
  buttons[1].click();
  assert.deepEqual(queue.at(-1),{action:'sh_rival_style',value:'speed'});
  view.update({...state,phase:'intro',rival_style:'speed',rival_style_label:'速攻型'});
  assert.deepEqual(buttons.map(b=>b['aria-pressed']),['false','true','false']);
  view.update({...state,phase:'intro',mode:'solo',rival_style:'counter'});
  assert.equal(styles.hidden,true);
  view.update({...state,phase:'intro',rival_style:'counter'});
  assert.ok(view.page.querySelector('.sh-mode-settings'));
  assert.ok(view.page.querySelector('.sh-rival-settings'));
  assert.match(view.page.querySelector('.sh-style-settings').children.at(-1).textContent,/4連鎖後の次のCPUターン/);
});

test('counter readiness and activation update rival without recurring live announcements', () => {
  const {view,state}=harness();
  const cue=view.page.querySelectorAll('.nr-sr-only')[1];
  const rival=view.page.querySelector('.sh-arena').children[2];
  const base={...state,rival_style:'counter',rival_style_label:'反撃型'};
  view.update({...base,counter_ready:true,counter_active:false,counter_event:0,
    chain:{you:{count:4,best:4,tier:2,remaining:1},cpu:{count:0,best:0,tier:0,remaining:0}}});
  assert.equal(rival.dataset.counter,'ready');
  assert.equal(rival.children.at(-1).textContent,'COUNTER READY');
  assert.equal(cue.textContent,'');
  view.update({...base,turn:'cpu',counter_ready:false,counter_active:true,counter_event:1});
  assert.equal(rival.dataset.counter,'active');
  assert.match(cue.textContent,/COUNTER!/);
  const announcement=cue.textContent;
  view.update({...base,turn:'cpu',counter_active:true,counter_event:1});
  assert.equal(cue.textContent,announcement);
  view.update({...base,phase:'paused',turn:'cpu',counter_active:true,counter_event:1});
  assert.equal(cue.textContent,'');
  view.update({...base,turn:'cpu',counter_active:true,counter_event:1});
  assert.equal(cue.textContent,'');
});

test('picture result marks actual perfect finish and keeps replay, history and cast', () => {
  const {view,state,doc}=harness();
  const history=Array.from({length:12},(_,i)=>({id:`card-${i}`,icon:'🍎',word:`ことば${i}`,owner:'you',readings:['ことば']}));
  view.update({...state,phase:'finished',mode:'solo',total:12,completed:12,winner:'you',perfect:true,history});
  const result=view.page.querySelector('.sh-result');
  assert.equal(result.dataset.perfect,'true');
  assert.equal(result.querySelector('h1').textContent,'PERFECT!');
  assert.equal(result.querySelector('.sh-log').children.length,12);
  assert.equal(result.querySelector('.sh-result-cast').children[0].children[0].dataset.pose,'victory');
  assert.equal(doc.activeElement.textContent,'もう一度遊ぶ');
  view.update({...state,phase:'finished',mode:'solo',total:12,completed:11,winner:'draw',perfect:false,history:history.slice(0,11)});
  assert.equal(result.dataset.perfect,'false');
  assert.notEqual(result.querySelector('h1').textContent,'PERFECT!');
});

test('battle PERFECT CLEAR and VICTORY keep capture winner independent', () => {
  const {view,state}=harness();
  const history=Array.from({length:12},(_,i)=>({id:`card-${i}`,icon:'🍎',word:`ことば${i}`,owner:i<7?'you':'cpu',readings:['ことば']}));
  const result=view.page.querySelector('.sh-result');
  for(const [winner,you,cpu,title] of [['you',7,5,'PERFECT VICTORY!'],['cpu',5,7,'PERFECT CLEAR'],['draw',6,6,'PERFECT CLEAR']]) {
    view.update({...state,phase:'finished',mode:'battle',total:12,completed:12,winner,perfect:true,
      perfect_clear:true,you_count:you,cpu_count:cpu,history});
    assert.equal(result.querySelector('h1').textContent,title);
    assert.match(result.querySelector('.nr-result-score').textContent,new RegExp(`YOU ${you}枚.*LUNA ${cpu}枚`));
    assert.equal(result.dataset.victory,String(winner==='you'));
    assert.match(result.querySelector('p').textContent, winner==='cpu' ? /ルナの勝利/ : winner==='draw' ? /引き分け/ : /あなたの勝利/);
  }
  assert.equal(result.querySelector('.sh-perfect-fx').children[0].children.length,18);
});

test('picture characters react to own chains, opponent high combo and miss', () => {
  const {view,state}=harness();
  const stage=view.page.querySelector('.sh-stage');
  const arena=stage.querySelector('.sh-arena');
  const [rin,koh]=[arena.children[0].children[0],arena.children[2].children[0]];
  const side=count=>({count,best:count,event:count,tier:count>=7?3:count>=4?2:count>=2?1:0,remaining:1.2,window:1.8});
  view.update({...state,chain:{you:side(2),cpu:side(0)}});
  assert.equal(rin.dataset.pose,'celebrate');
  view.update({...state,chain:{you:side(4),cpu:side(0)}});
  assert.equal(rin.dataset.pose,'celebrate');
  assert.equal(koh.dataset.pose,'frustrated');
  view.update({...state,chain:{you:side(7),cpu:side(0)}});
  assert.equal(rin.dataset.pose,'victory');
  view.update({...state,turn:'cpu',chain:{you:side(0),cpu:side(4)}});
  assert.equal(koh.dataset.pose,'celebrate');
  assert.equal(rin.dataset.pose,'frustrated');
  view.update({...state,miss_card:0,chain:{you:side(0),cpu:side(0)}});
  assert.equal(rin.dataset.pose,'hurt');
});

test('rival difficulty note stays concise without perfect-route exposition', () => {
  const {view,state}=harness();
  view.update({...state,phase:'intro'});
  const note=view.page.querySelectorAll('.sh-setting-note')
    .find(e=>e.textContent.includes('通常の回答期限'));
  assert.equal(note.textContent,
    '通常の回答期限20秒。誤答は−3秒。');
});

test('battle HUD distinguishes ordinary turn time from player and CPU combo time', () => {
  const {view, state} = harness();
  const task = view.page.querySelector('.sh-task');
  const clock = view.page.querySelector('.sh-clock');
  view.update({...state, remaining: 14});
  assert.equal(task.children[0].textContent, 'あなたの番');
  assert.equal(clock.textContent, '14.0 秒');
  view.update({...state, remaining: 0, combo_active: true, combo_owner: 'you', combo_remaining: 3.8});
  assert.equal(task.children[0].textContent, 'あなたの連鎖中！');
  assert.equal(clock.textContent, '連鎖 3.8秒');
  assert.match(view.page.querySelector('[role=status]')?.textContent || view.page.querySelector('.nr-sr-only').textContent,
    /コンボ中。続けて選べます/);
  view.update({...state, turn: 'cpu', combo_active: true, combo_owner: 'cpu', combo_remaining: 2.3});
  assert.equal(task.children[0].textContent, 'ルナの連鎖中…');
  assert.equal(clock.textContent, '連鎖 2.3秒');
  view.update({...state, turn: 'cpu', combo_active: false});
  assert.equal(task.children[0].textContent, 'ルナが考えています…');
  assert.equal(clock.textContent, '…');
});

test('shiritori rival frame follows target only on CPU turns and clears for pause',()=>{
  const {view,state}=harness(); view.update({...state,turn:'cpu',cpu_target:10,cpu_progress:1});
  const cards=view.page.querySelectorAll('.sh-card');
  assert.equal(cards.filter(c=>c.dataset.cpuSelecting==='true').length,1);
  assert.equal(cards[10].dataset.cpuSelecting,'true');
  view.update({...state,phase:'paused',cards:[]});
  assert.ok(cards.every(c=>c.dataset.cpuSelecting==='false'));
  view.update({...state,mode:'solo',cpu_target:10,cpu_progress:1});
  assert.ok(cards.every(c=>c.dataset.cpuSelecting==='false'));
});

test('12 card course hides surplus slots and 24 card course restores them', () => {
  const {view, state} = harness();
  view.update({...state, total:12, cards:state.cards.slice(0,12)});
  assert.equal(view.page.querySelectorAll('.sh-card').filter(c => !c.hidden).length, 12);
  assert.equal(view.page.querySelector('.sh-board').dataset.count, '12');
  assert.equal(view.page.querySelector('.sh-board-space').dataset.count, '12');
  view.update(state);
  assert.equal(view.page.querySelectorAll('.sh-card').filter(c => !c.hidden).length, 24);
  assert.equal(view.page.querySelector('.sh-board').dataset.count, '24');
  assert.equal(view.page.querySelector('.sh-board-space').dataset.count, '24');
});

test('hint visibly identifies exactly one panel without blocking its input and clears after use', () => {
  const {view, state, queue} = harness();
  view.update({...state, hint:5, hints:2});
  const cards = view.page.querySelectorAll('.sh-card');
  assert.equal(cards.filter(c => c.dataset.hint === 'true').length, 1);
  assert.equal(cards[5].querySelector('.sh-hint-label').hidden, false);
  assert.match(cards[5]['aria-label'], /^ヒント：/);
  assert.equal(cards[5].disabled, false);
  cards[5].click(); assert.deepEqual(queue.pop(), {action:'sh_card', value:5});
  view.update({...state, hint:null});
  assert.ok(cards.every(c => c.querySelector('.sh-hint-label').hidden));
  assert.ok(cards.every(c => c.dataset.hint === 'false'));
});

test('pause conceals cards, CPU turn disables input, result exposes replay and history', () => {
  const {view, state} = harness();
  view.update({...state, turn:'cpu'});
  assert.ok(view.page.querySelectorAll('.sh-card').every(c => c.disabled));
  view.update({...state, phase:'paused', cards:[]});
  assert.equal(view.page.querySelector('.sh-stage').hidden, true);
  assert.equal(view.page.querySelector('.sh-overlay'), undefined);
  view.update({...state, phase:'finished', winner:'you', history:[{word:'りんご', icon:'🍎', owner:'you'}]});
  assert.equal(view.page.querySelector('.sh-log').children.length, 1);
  assert.ok(view.page.querySelectorAll('button').some(b => b.textContent === 'もう一度遊ぶ'));
});

test('finished focuses replay and Enter retries without breaking mode/dict', () => {
  const {view, state, queue, doc} = harness();
  view.update(state);
  const cards = view.page.querySelectorAll('.sh-card');
  cards[0].focus();
  assert.equal(doc.activeElement, cards[0]);

  view.update({...state, phase:'finished', winner:'you', history:[{word:'りんご', icon:'🍎', owner:'you', readings:['りんご']}]});
  const retry = view.page.querySelectorAll('button').find(b => b.textContent === 'もう一度遊ぶ');
  const setup = view.page.querySelectorAll('button').find(b => b.textContent === 'モード選択');
  const dict = view.page.querySelectorAll('.sh-dict-open')[1];
  assert.ok(retry && setup && dict, 'result actions stay available');
  assert.equal(doc.activeElement, retry, 'result entry focuses primary replay');

  const before = queue.length;
  view.page.emit('keydown', {key: 'Enter', repeat: false});
  assert.equal(queue.length, before, 'focused replay button keeps native activation (no double command)');

  // Non-button focus still offers a one-key retry path (parity with number-rush #17).
  const resultHeading = view.page.querySelectorAll('h1').find(h => h.textContent === 'あなたの勝利！');
  assert.ok(resultHeading, 'finished result title is present');
  resultHeading.focus();
  view.page.emit('keydown', {key: 'Enter', repeat: false});
  assert.equal(queue.at(-1).action, 'sh_start');

  const afterRetry = queue.length;
  setup.focus();
  view.page.emit('keydown', {key: ' ', repeat: false});
  assert.equal(queue.length, afterRetry, 'mode-select button keeps its own activation path');

  dict.focus();
  view.page.emit('keydown', {key: 'Enter', repeat: false});
  assert.equal(queue.length, afterRetry, 'dictionary button keeps native activation');

  // Re-entering finished from intro also restores replay focus.
  view.update({...state, phase:'intro', cards:[]});
  view.update({...state, phase:'finished', winner:'draw', history:[{word:'りんご', icon:'🍎', owner:'you', readings:['りんご']}]});
  assert.equal(doc.activeElement, retry, 'intro→result also restores replay focus');
});

test('new mode is shipped in Pages and loaded before its host renderer', () => {
  const html = fs.readFileSync(require.resolve('../player.html'), 'utf8');
  assert.ok(html.indexOf('shiritori-ui.js') < html.indexOf('modern-ui.js'));
  const workflow = fs.readFileSync(require.resolve('../.github/workflows/pages.yml'), 'utf8');
  for (const name of ['shiritori.py', 'shiritori-ui.js', 'shiritori-ui.css']) assert.ok(workflow.includes(name));
});

test('solo setup offers deck counts, hides CPU, and permits immediate replacement selection', () => {
  const {view,state,queue} = harness();
  const solo = {...state, mode:'solo', total:48, stock:24, phase:'intro'};
  view.update(solo);
  const counts = view.page.querySelector('.sh-counts').querySelectorAll('button');
  assert.deepEqual(counts.map(b => b.textContent), ['12枚','24枚','36枚','48枚']);
  counts[3].click(); assert.deepEqual(queue.pop(), {action:'sh_total', value:48});
  assert.equal(view.page.querySelector('.sh-level-settings').hidden, true);
  solo.phase = 'playing'; view.update(solo);
  const card = view.page.querySelectorAll('.sh-card')[0];
  solo.cards[0] = {id:'cat',icon:'🐈',words:['ねこ','こねこ'],owner:null};
  solo.stock = 23; solo.completed = 1; solo.refilled = 0; solo.revision = 1;
  view.update(solo);
  assert.equal(view.page.querySelectorAll('.sh-card')[0], card);
  assert.equal(card.disabled, false);
  assert.equal(card.children[1].textContent, 'NEW');
  assert.equal(card.dataset.refilled, 'true');
  assert.match(card['aria-label'] || '', /NEW補充/);
  assert.equal(view.page.querySelectorAll('.sh-card')[1].dataset.refilled, 'false');
  assert.equal(view.page.querySelector('.sh-stock').textContent, '山札 23枚');
  // Cleared after next take / when refilled index moves away.
  solo.refilled = null;
  view.update(solo);
  assert.equal(card.dataset.refilled, 'false');
  assert.equal(card.children[1].textContent, '');
});

test('blocked solo exposes rescue without any reading choices', () => {
  const {view,state} = harness();
  view.update(state);
  assert.equal(view.page.querySelector('.sh-choices'), undefined);
  view.update({...state, mode:'solo', phase:'blocked', relinks:2});
  const rescue = view.page.querySelectorAll('button').find(b => b.textContent === 'つなぎ直す あと2回');
  assert.equal(rescue.hidden, false);
  assert.ok(view.page.querySelectorAll('.sh-card').every(b => b.disabled));
});

test('blocked entry focuses rescue primary; overlays and play-start spared', () => {
  const {view, state, doc} = harness();
  const cards12 = Array.from({length: 12}, () => ({
    id: 'apple', icon: '🍎', words: ['りんご'], owner: null
  }));
  const btn = (root, text) => root.querySelectorAll('button').find(b => b.textContent === text);

  // playing → blocked: land on 「つなぎ直す」 (nr-primary), not HUD heading / disabled cards.
  view.update({...state, mode: 'solo', total: 12, cards: cards12, phase: 'playing', turn: 'you'});
  const cards = view.page.querySelectorAll('.sh-card').filter(c => !c.hidden);
  assert.equal(doc.activeElement, cards[0], 'play start still focuses first playable (#35)');
  cards[3].focus();
  view.update({...state, mode: 'solo', total: 12, cards: cards12, phase: 'blocked', turn: 'you', relinks: 2});
  const rescue = btn(view.page, 'つなぎ直す あと2回');
  assert.ok(rescue && String(rescue.className).includes('nr-primary'));
  assert.equal(rescue.hidden, false);
  assert.equal(doc.activeElement, rescue, 'blocked entry focuses つなぎ直す');
  assert.ok(cards.every(c => c.disabled), 'all cards disabled while blocked');

  // Same-phase blocked updates leave mouse/keyboard focus alone.
  const prompt = view.page.querySelector('.sh-prompt');
  prompt.focus();
  view.update({...state, mode: 'solo', total: 12, cards: cards12, phase: 'blocked', turn: 'you', relinks: 2, message: 'still blocked'});
  assert.equal(doc.activeElement, prompt, 'blocked→blocked keeps current focus');

  // blocked → playing (after relink): restore play-start first-playable focus (#35).
  view.update({...state, mode: 'solo', total: 12, cards: cards12, phase: 'playing', turn: 'you', relinks: 1});
  assert.equal(doc.activeElement, cards[0], 'blocked→playing restores first playable (#35)');

  // Pause overlay still wins entry focus (#44); no rescue steal while paused.
  view.update({...state, mode: 'solo', total: 12, cards: cards12, phase: 'blocked', turn: 'you', relinks: 1});
  assert.equal(doc.activeElement, btn(view.page, 'つなぎ直す あと1回'), 're-blocked focuses rescue again');
  view.update({...state, mode: 'solo', total: 12, cards: [], phase: 'paused'});
  assert.equal(doc.activeElement, btn(view.page, 'プレイを続ける'), 'pause entry still focuses resume (#44)');

  // Dictionary overlay: keep back-button focus (no rescue steal) (#44/#46).
  view.update({...state, mode: 'solo', phase: 'intro', cards: []});
  const open = view.page.querySelectorAll('.sh-dict-open')[0];
  open.events.click();
  const dictFocus = doc.activeElement;
  assert.equal(dictFocus && dictFocus.textContent, '← 絵しりとりに戻る', 'dict entry focuses back');
  view.update({...state, mode: 'solo', total: 12, cards: cards12, phase: 'blocked', turn: 'you', relinks: 2});
  assert.equal(view.isOverlayOpen(), true);
  assert.equal(doc.activeElement, dictFocus, 'open dictionary keeps focus (no rescue steal)');
});

test('blocked Tab stays on rescue つなぎ直す and does not escape (parity help #46)', () => {
  const {view, state, queue, doc} = harness();
  const cards12 = Array.from({length: 12}, (_, i) => ({
    id: 'apple', icon: '🍎', words: ['りんご'], owner: null
  }));
  const btn = (root, text) => root.querySelectorAll('button').find(b => b.textContent === text);

  view.update({...state, mode: 'solo', total: 12, cards: cards12, phase: 'playing', turn: 'you', hints: 2});
  view.update({...state, mode: 'solo', total: 12, cards: cards12, phase: 'blocked', turn: 'you', relinks: 2, hints: 2});
  const rescue = btn(view.page, 'つなぎ直す あと2回');
  assert.equal(doc.activeElement, rescue, 'blocked entry still focuses rescue (#60)');

  // Single enabled play-action: Tab / Shift+Tab stay on rescue (no escape to setup/dict).
  view.page.emit('keydown', {key: 'Tab', shiftKey: false});
  assert.equal(doc.activeElement, rescue, 'blocked Tab stays on つなぎ直す');
  view.page.emit('keydown', {key: 'Tab', shiftKey: true});
  assert.equal(doc.activeElement, rescue, 'blocked Shift+Tab stays on つなぎ直す');

  // Hint remains disabled and out of the ring; cards stay disabled.
  const hint = view.page.querySelectorAll('button').find(b => /^ヒント/.test(b.textContent || ''));
  assert.ok(hint && hint.disabled, 'hint stays disabled while blocked');
  assert.ok(view.page.querySelectorAll('.sh-card').filter(c => !c.hidden).every(b => b.disabled),
    'visible cards stay disabled while blocked');

  // Esc still requests pause (#16 family) while blocked.
  const beforeEsc = queue.length;
  view.page.emit('keydown', {key: 'Escape'});
  assert.equal(queue.length, beforeEsc + 1);
  assert.equal(queue.at(-1).action, 'sh_pause', 'Esc on blocked still pauses');

  // Playing: Tab is still not trapped (cards keep native order / no cycle).
  view.update({...state, mode: 'solo', total: 12, cards: cards12, phase: 'playing', turn: 'you', hints: 2});
  const first = view.page.querySelectorAll('.sh-card').filter(c => !c.hidden)[0];
  first.focus();
  view.page.emit('keydown', {key: 'Tab', shiftKey: false});
  assert.equal(doc.activeElement, first, 'playing leaves Tab alone (no preventDefault cycle)');
});


test('shiritori deal motion respects reduced-motion and data-reduced', () => {
  const css = fs.readFileSync(require.resolve('../shiritori-ui.css'), 'utf8');
  assert.match(css, /#modern-app\[data-reduced='true'\] \.sh-icon \{ animation: none/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{ \.sh-card\[data-dealt\] \.sh-icon \{ animation: none/);
});

test('sh-card keyboard focus uses ::before ring so hint/CPU outlines stay visible', () => {
  const modern = fs.readFileSync(require.resolve('../modern-ui.css'), 'utf8');
  const css = fs.readFileSync(require.resolve('../shiritori-ui.css'), 'utf8');
  // Cards excluded from shell outline; inset ::before ring leaves outline free for hint/CPU.
  assert.match(modern, /#modern-app button:not\(\.nr-cell\):not\(\.sh-card\):not\(\.nr-game-card\):focus-visible/);
  assert.match(modern, /#modern-app \.nr-cell:focus-visible, #modern-app \.sh-card:focus-visible, #modern-app \.nr-game-card:focus-visible \{ outline: none; \}/);
  assert.match(modern, /#modern-app \.nr-cell:focus-visible::before, #modern-app \.sh-card:focus-visible::before,[\s\S]*?#modern-app \.nr-game-card:focus-visible::before \{[^}]*box-shadow: inset 0 0 0 3px #f9d58a/);
  // Hint + CPU-selecting carry #modern-app so they beat focus outline:none when both apply.
  assert.match(css, /#modern-app \.sh-card\[data-hint='true'\]/);
  assert.match(modern, /#modern-app \.sh-card\[data-cpu-selecting='true'\]/);
  const contrastIdx = modern.indexOf('@media (prefers-contrast: more)');
  assert.match(modern.slice(contrastIdx), /prefers-contrast: more[\s\S]*?\.sh-card:focus-visible::before[\s\S]*?box-shadow: inset 0 0 0 4px #c9a227/);
  assert.match(modern.slice(contrastIdx), /prefers-contrast: more[\s\S]*?\.sh-card\[data-hint='true'\][\s\S]*?outline: 4px solid #a07000/);
  assert.match(modern.slice(contrastIdx), /prefers-contrast: more[\s\S]*?\.sh-card\[data-cpu-selecting='true'\][\s\S]*?outline: 4px solid #b01878/);
  const forcedIdx = modern.indexOf('@media (forced-colors: active)');
  assert.match(modern.slice(forcedIdx), /forced-colors: active[\s\S]*?\.sh-card:focus-visible::before[\s\S]*?box-shadow: inset 0 0 0 4px Highlight/);
  assert.match(modern.slice(forcedIdx), /forced-colors: active[\s\S]*?\.sh-card\[data-hint='true'\][^{]*\{[^}]*outline: 4px solid Highlight/);
  assert.match(modern.slice(forcedIdx), /forced-colors: active[\s\S]*?\.sh-card\[data-cpu-selecting='true'\][\s\S]*?outline: 4px solid ButtonText/);
});


test('nextShCell wraps within rows/cols for variable shiritori boards', () => {
  const {nextShCell, nextPlayableShCard} = require('../shiritori-ui.js');
  // 4×3 board (12 cards).
  assert.equal(nextShCell(0, 'ArrowRight', 4, 12), 1);
  assert.equal(nextShCell(3, 'ArrowRight', 4, 12), 0);
  assert.equal(nextShCell(0, 'ArrowLeft', 4, 12), 3);
  assert.equal(nextShCell(0, 'ArrowDown', 4, 12), 4);
  assert.equal(nextShCell(0, 'ArrowUp', 4, 12), 8);
  // Incomplete final row (10 cards / 4 cols): col1 down from row2 lands on row0 col1.
  assert.equal(nextShCell(9, 'ArrowDown', 4, 10), 1);
  // 8-col / 24-card board mirrors number-rush row wrap.
  assert.equal(nextShCell(7, 'ArrowRight', 8, 24), 0);
  assert.equal(nextShCell(8, 'ArrowLeft', 8, 24), 15);
  const available = Array(12).fill(false); available[1] = true; available[6] = true;
  assert.equal(nextPlayableShCard(available, 0, 'ArrowRight', 4), 1);
  assert.equal(nextPlayableShCard(available, 1, 'ArrowDown', 4), 1); // 1→5 disabled →9 disabled → wrap to 1
  assert.equal(nextPlayableShCard(available, 1, 'ArrowLeft', 4), 1);
  assert.equal(nextPlayableShCard(Array(12).fill(false), 0, 'ArrowRight', 4), -1);
});

test('arrow keys move among playable sh-cards and skip owned; Enter/Space stay native', () => {
  const {view, state, queue, doc} = harness();
  // total 12 → fallback cols=4 when getComputedStyle is absent.
  const cards12 = Array.from({length: 12}, (_, i) => ({id: 'apple', icon: '🍎', words: ['りんご'], owner: i === 1 ? 'you' : null}));
  view.update({...state, total: 12, cards: cards12, phase: 'playing', turn: 'you'});
  const cards = view.page.querySelectorAll('.sh-card').filter(c => !c.hidden);
  assert.equal(cards.length, 12);
  assert.equal(cards[1].disabled, true, 'owned card is disabled');
  assert.equal(cards[0].disabled, false);

  cards[0].focus();
  assert.equal(doc.activeElement, cards[0]);
  view.page.emit('keydown', {key: 'ArrowRight'});
  // Skip owned index 1 → land on 2.
  assert.equal(doc.activeElement, cards[2], 'ArrowRight skips owned card');

  view.page.emit('keydown', {key: 'ArrowLeft'});
  assert.equal(doc.activeElement, cards[0], 'ArrowLeft skips owned card back to 0');

  cards[0].focus();
  view.page.emit('keydown', {key: 'ArrowDown'});
  assert.equal(doc.activeElement, cards[4], 'ArrowDown moves one row in 4-col grid');

  // Enter/Space must not synthesize sh_card when a card already has focus (native click path).
  const before = queue.length;
  view.page.emit('keydown', {key: 'Enter', repeat: false});
  view.page.emit('keydown', {key: ' ', repeat: false});
  assert.equal(queue.length, before, 'Enter/Space do not double-fire card commands');

  // Mouse path still works.
  cards[2].click();
  assert.deepEqual(queue.at(-1), {action: 'sh_card', value: 2});
});

test('arrow keys are inert outside playing and when no playable cards remain', () => {
  const {view, state, doc} = harness();
  view.update({...state, phase: 'intro', cards: []});
  const introFocus = doc.activeElement;
  view.page.emit('keydown', {key: 'ArrowRight'});
  assert.equal(doc.activeElement, introFocus, 'arrows ignored on intro');

  const owned = Array.from({length: 12}, () => ({id: 'apple', icon: '🍎', words: ['りんご'], owner: 'you'}));
  view.update({...state, total: 12, cards: owned, phase: 'playing', turn: 'you'});
  const cards = view.page.querySelectorAll('.sh-card').filter(c => !c.hidden);
  cards[0].focus();
  view.page.emit('keydown', {key: 'ArrowRight'});
  assert.equal(doc.activeElement, cards[0], 'no move when every card is disabled');
});

test('play start focuses first playable sh-card for arrow nav; overlays and CPU turn spared', () => {
  const {view, state, queue, doc} = harness();
  const cards12 = Array.from({length: 12}, (_, i) => ({
    id: 'apple', icon: '🍎', words: ['りんご'], owner: i === 0 ? 'you' : null
  }));

  // intro → playing: skip owned card 0, land on first playable (index 1).
  view.update({...state, phase: 'intro', cards: []});
  view.update({...state, total: 12, cards: cards12, phase: 'playing', turn: 'you'});
  const cards = view.page.querySelectorAll('.sh-card').filter(c => !c.hidden);
  assert.equal(cards[0].disabled, true);
  assert.equal(cards[1].disabled, false);
  assert.equal(doc.activeElement, cards[1], 'play start focuses first playable card');

  // Arrow nav continues from that origin without Tab.
  view.page.emit('keydown', {key: 'ArrowRight'});
  assert.equal(doc.activeElement, cards[2], 'arrows work from auto-focused start card');

  // Same-phase updates must not yank focus (mouse/touch users mid-board).
  cards[5].focus();
  view.update({...state, total: 12, cards: cards12, phase: 'playing', turn: 'you', remaining: 19});
  assert.equal(doc.activeElement, cards[5], 'playing→playing keeps current focus');

  // Mouse path still queues sh_card.
  const before = queue.length;
  cards[2].click();
  assert.equal(queue.length, before + 1);
  assert.deepEqual(queue.at(-1), {action: 'sh_card', value: 2});

  // CPU turn: no playable cards → fall back to HUD prompt (do not leave focus nowhere).
  view.update({...state, phase: 'paused'});
  view.update({...state, total: 12, cards: cards12, phase: 'playing', turn: 'cpu'});
  assert.equal(doc.activeElement, view.page.querySelector('.sh-prompt'), 'CPU turn falls back to HUD prompt');

  // finished still prefers replay (do not steal with card focus).
  view.update({...state, phase: 'finished', winner: 'you', history: [], cards: cards12});
  assert.equal(doc.activeElement, view.page.querySelectorAll('button').find(b => b.textContent === 'もう一度遊ぶ'));

  // Dictionary overlay: entry focuses back; keep that focus (no card steal).
  view.update({...state, phase: 'intro', cards: []});
  const open = view.page.querySelectorAll('.sh-dict-open')[0];
  open.events.click();
  const dictFocus = doc.activeElement;
  assert.equal(dictFocus && dictFocus.textContent, '← 絵しりとりに戻る', 'dict entry focuses back');
  // Force playing while dictionary still open (overlay guard).
  view.update({...state, total: 12, cards: cards12, phase: 'playing', turn: 'you'});
  assert.equal(view.isOverlayOpen(), true);
  assert.equal(doc.activeElement, dictFocus, 'open dictionary keeps focus (no card steal)');
});


test('shiritori overlay entry focuses primary dialog control (parity with numbers #43)', () => {
  const {view, state, queue, doc} = harness();
  const cards12 = Array.from({length: 12}, (_, i) => ({
    id: 'apple', icon: '🍎', words: ['りんご'], owner: null
  }));
  const btn = (root, text) => root.querySelectorAll('button').find(b => b.textContent === text);

  // playing → pause: land on プレイを続ける (nr-primary), not the dialog title.
  view.update({...state, total: 12, cards: cards12, phase: 'playing', turn: 'you'});
  const cards = view.page.querySelectorAll('.sh-card').filter(c => !c.hidden);
  cards[2].focus();
  view.update({...state, total: 12, cards: [], phase: 'paused'});
  const resume = btn(view.page, 'プレイを続ける');
  assert.ok(resume && String(resume.className).includes('nr-primary'));
  assert.equal(doc.activeElement, resume, 'pause entry focuses プレイを続ける');

  // Same-phase pause updates leave mouse/keyboard focus alone.
  const extras = btn(view.page, '新しい配置でやり直す');
  extras.focus();
  view.update({...state, total: 12, cards: [], phase: 'paused', message: 'still paused'});
  assert.equal(doc.activeElement, extras, 'paused→paused keeps current focus');

  // Restart confirm (from header retry): affirmative primary, not the h1 title.
  view.update({...state, total: 12, cards: cards12, phase: 'playing', turn: 'you'});
  view.headerAction('retry');
  assert.equal(queue.at(-1).action, 'sh_pause');
  view.update({...state, total: 12, cards: [], phase: 'paused'});
  const confirm = view.page.querySelectorAll('.nr-dialog').find(n =>
    n.querySelectorAll('h1').some(h => h.textContent === 'やり直しますか？'));
  assert.equal(confirm.hidden, false);
  const yes = btn(confirm, 'やり直す');
  assert.ok(yes && String(yes.className).includes('nr-primary'));
  assert.equal(doc.activeElement, yes, 'restart entry focuses affirmative primary');

  // Mode-select confirm from pause extras: affirmative 戻る primary.
  view.update({...state, total: 12, cards: cards12, phase: 'playing', turn: 'you'});
  view.update({...state, total: 12, cards: [], phase: 'paused'});
  assert.equal(doc.activeElement, resume, 're-pause focuses resume again');
  btn(view.page, 'モード選択へ').click();
  view.update({...state, total: 12, cards: [], phase: 'paused'});
  const setupConfirm = view.page.querySelectorAll('.nr-dialog').find(n =>
    n.querySelectorAll('h1').some(h => h.textContent === 'モード選択に戻りますか？'));
  assert.equal(setupConfirm.hidden, false);
  const setupYes = btn(setupConfirm, '戻る');
  assert.equal(doc.activeElement, setupYes, 'setup-confirm entry focuses affirmative 戻る');

  // Help overlay already lands on 戻る primary (kept). Esc wiring unchanged (#16 family).
  view.update({...state, phase: 'intro', cards: []});
  view.headerAction('help');
  const helpBack = view.page.querySelectorAll('button').find(b => b.textContent === '戻る' && String(b.className).includes('nr-primary'));
  assert.equal(doc.activeElement, helpBack, 'help entry focuses 戻る');
});


test('shiritori overlay Tab cycles dialog controls and does not escape (parity #45)', () => {
  const {view, state, queue, doc} = harness();
  const cards12 = Array.from({length: 12}, (_, i) => ({
    id: 'apple', icon: '🍎', words: ['りんご'], owner: null
  }));
  const btn = (root, text) => root.querySelectorAll('button').find(b => b.textContent === text);
  const stopsOf = (root) => {
    const stops = [];
    (function visit(node) {
      if (!node || node.hidden) return;
      if (node.tagName === 'BUTTON' && !node.disabled) stops.push(node);
      for (const child of node.children || []) visit(child);
    })(root);
    return stops;
  };

  // Pause: entry resume (#44); Tab cycles pause controls only; Shift+Tab wraps.
  view.update({...state, total: 12, cards: cards12, phase: 'playing', turn: 'you'});
  const cards = view.page.querySelectorAll('.sh-card').filter(c => !c.hidden);
  cards[0].focus();
  view.update({...state, total: 12, cards: [], phase: 'paused'});
  const pause = view.page.querySelectorAll('.nr-dialog').find(n =>
    n.querySelectorAll('h1').some(h => h.textContent === 'ひと休みしよう'));
  assert.equal(pause.hidden, false);
  const resume = btn(pause, 'プレイを続ける');
  assert.equal(doc.activeElement, resume, 'pause entry still focuses resume (#44)');
  const pauseStops = stopsOf(pause);
  assert.ok(pauseStops.length >= 3, 'pause exposes multiple tab stops');
  assert.equal(pauseStops[0], resume);
  assert.ok(!pauseStops.includes(cards[0]), 'playable cards stay outside the trap');
  for (let i = 0; i < pauseStops.length; i++) {
    const expected = pauseStops[(i + 1) % pauseStops.length];
    view.page.emit('keydown', {key: 'Tab', shiftKey: false});
    assert.equal(doc.activeElement, expected, `pause Tab step ${i + 1} stays in dialog`);
  }
  resume.focus();
  view.page.emit('keydown', {key: 'Tab', shiftKey: true});
  assert.equal(doc.activeElement, pauseStops[pauseStops.length - 1], 'Shift+Tab wraps inside pause');

  // Esc on pause still requests pause→resume path via playing Esc (#16 family).
  // (While already paused, Esc is inert in shiritori page; cancel is for restart confirm.)
  view.update({...state, total: 12, cards: cards12, phase: 'playing', turn: 'you'});
  const beforeEsc = queue.length;
  view.page.emit('keydown', {key: 'Escape'});
  assert.equal(queue.at(-1).action, 'sh_pause');
  assert.equal(queue.length, beforeEsc + 1);

  // Restart confirm: affirmative primary entry; Tab cycles yes/cancel only.
  view.headerAction('retry');
  view.update({...state, total: 12, cards: [], phase: 'paused'});
  const confirm = view.page.querySelectorAll('.nr-dialog').find(n =>
    n.querySelectorAll('h1').some(h => h.textContent === 'やり直しますか？'));
  assert.equal(confirm.hidden, false);
  const yes = btn(confirm, 'やり直す');
  assert.equal(doc.activeElement, yes, 'restart entry still focuses affirmative (#44)');
  const confirmStops = stopsOf(confirm);
  assert.deepEqual(confirmStops.map(b => b.textContent), ['やり直す', 'キャンセル']);
  view.page.emit('keydown', {key: 'Tab', shiftKey: false});
  assert.equal(doc.activeElement, confirmStops[1], 'restart Tab moves to キャンセル');
  view.page.emit('keydown', {key: 'Tab', shiftKey: false});
  assert.equal(doc.activeElement, confirmStops[0], 'restart Tab wraps to やり直す');
  // Esc cancels restart confirm without accepting.
  const beforeCancel = queue.length;
  view.page.emit('keydown', {key: 'Escape'});
  assert.equal(queue.at(-1).action, 'sh_resume', 'Esc on restart confirm still cancels');
  assert.equal(queue.length, beforeCancel + 1);

  // Dictionary: entry back (#44); Tab cycles dict chrome (quiz hidden → no choices).
  view.update({...state, phase: 'intro', cards: []});
  view.page.querySelectorAll('.sh-dict-open')[0].events.click();
  const dict = view.page.querySelector('.sh-dictionary');
  assert.equal(dict.hidden, false);
  const dictBack = btn(dict, '← 絵しりとりに戻る');
  assert.equal(doc.activeElement, dictBack, 'dict entry still focuses back (#44)');
  const dictStops = stopsOf(dict);
  assert.ok(dictStops.includes(dictBack));
  assert.ok(dictStops.length >= 2, 'dict exposes back + actions');
  for (let i = 0; i < dictStops.length; i++) {
    view.page.emit('keydown', {key: 'Tab', shiftKey: false});
    assert.equal(doc.activeElement, dictStops[(i + 1) % dictStops.length], `dict Tab step ${i + 1}`);
  }
  // Esc dismisses dict via close()/back (parity help Esc / numbers help #63).
  // Re-land on back then Esc; Tab trap (#46) + entry (#44) stay intact above.
  dictBack.focus();
  const dictOpenBtn = view.page.querySelectorAll('.sh-dict-open')[0];
  view.page.emit('keydown', {key: 'Escape'});
  assert.equal(dict.hidden, true, 'Esc closes dictionary via close()/back');
  assert.equal(view.isOverlayOpen(), false, 'Esc clears dictionary overlay flag');
  assert.equal(doc.activeElement, dictOpenBtn, 'Esc restores intro 読み方ずかん focus (onClose)');
  // Re-open for help section independence.
  dictOpenBtn.events.click();
  assert.equal(dict.hidden, false);
  dictBack.events.click();

  // Help: entry 戻る; single-stop Tab stays on 戻る (no escape to intro setup).
  view.headerAction('help');
  const helpPage = view.page.querySelector('.nr-help-card');
  assert.equal(helpPage.hidden, false);
  const helpBack = btn(helpPage, '戻る');
  assert.equal(doc.activeElement, helpBack, 'help entry still focuses 戻る (#44)');
  const helpStops = stopsOf(helpPage);
  assert.equal(helpStops.length, 1);
  view.page.emit('keydown', {key: 'Tab', shiftKey: false});
  assert.equal(doc.activeElement, helpBack, 'help Tab stays on 戻る');
  const startBtn = btn(view.page, 'はじめる');
  assert.notEqual(doc.activeElement, startBtn, 'help Tab must not escape to setup');

  // Playing: Tab is not trapped (cards keep native order / no cycle).
  view.update({...state, total: 12, cards: cards12, phase: 'playing', turn: 'you'});
  const first = view.page.querySelectorAll('.sh-card').filter(c => !c.hidden)[0];
  first.focus();
  assert.equal(doc.activeElement, first, 'play start still focuses first playable (#35)');
  view.page.emit('keydown', {key: 'Tab', shiftKey: false});
  assert.equal(doc.activeElement, first, 'playing leaves Tab alone (no preventDefault cycle)');
});


test('closing help returns focus to its available invoker or a setup control', () => {
  const {view,state,doc}=harness();
  view.update({...state,phase:'intro',cards:[]});
  const invoker=view.page.querySelector('.sh-ready').querySelectorAll('button')[0];
  const fallback=view.page.querySelector('.sh-ready').querySelectorAll('button')[1];
  const helpPage=view.page.querySelector('.nr-help-card');
  const back=helpPage.querySelectorAll('button').find(b=>b.textContent==='戻る');
  view.headerAction('help',invoker);
  assert.equal(doc.activeElement,back);
  view.page.emit('keydown',{key:'Escape'});
  assert.equal(helpPage.hidden,true);
  assert.equal(doc.activeElement,invoker,'Escape returns to the invoker');
  view.headerAction('help',invoker);
  back.click();
  assert.equal(doc.activeElement,invoker,'back returns to the invoker');
  view.headerAction('help',invoker);
  invoker.disabled=true;
  back.click();
  assert.equal(doc.activeElement,fallback,'unavailable invoker falls back to an enabled setup control');
});

test('intro allows native Tab while overlays retain their trap', () => {
  const {view,state,doc}=harness();
  for(const mode of ['battle','solo']) {
    view.update({...state,phase:'intro',mode,cards:[]});
    for(const control of view.page.querySelectorAll('button')) for(const shiftKey of [false,true]) {
      control.focus(); let prevented=false;
      view.page.emit('keydown',{key:'Tab',shiftKey,preventDefault(){prevented=true;}});
      assert.equal(prevented,false); assert.equal(doc.activeElement,control);
      assert.equal(view.trapOverlayTab({key:'Tab',shiftKey,preventDefault(){throw Error('setup trap');}}),false);
    }
  }
  view.headerAction('help');
  const back=view.page.querySelector('.nr-help-card').querySelectorAll('button').find(b=>b.textContent==='戻る');
  for(const shiftKey of [false,true]) {
    let prevented=false;
    view.page.emit('keydown',{key:'Tab',shiftKey,preventDefault(){prevented=true;}});
    assert.equal(prevented,true); assert.equal(doc.activeElement,back);
  }
});

test('container-selected columns drive arrows and CPU cursor, including rotation before update', () => {
  const {view,state,doc,window}=harness();
  let columns=6, observed;
  window.getComputedStyle=element=>({getPropertyValue:key=>{
    assert.equal(element.className,'sh-board');
    assert.equal(key,'--board-cols');
    return String(columns);
  }});
  window.rivalCursor=(count,cols)=>{observed=cols;return null;};
  view.update(state);
  const cards=view.page.querySelectorAll('.sh-card');
  cards[0].focus();view.page.emit('keydown',{key:'ArrowDown'});
  assert.equal(doc.activeElement,cards[6]);
  columns=4; // CSS orientation/container change, no new engine snapshot yet.
  cards[0].focus();view.page.emit('keydown',{key:'ArrowDown'});
  assert.equal(doc.activeElement,cards[4]);
  view.update({...state,turn:'cpu'});
  assert.equal(observed,4);
});

test('finished result Tab cycles replay/mode/history/dict and does not escape (parity #48/#58)', () => {
  const {view, state, queue, doc} = harness();
  const collectStops = (root) => {
    const stops = [];
    (function visit(node) {
      if (!node || node.hidden) return;
      if (node.tagName === 'BUTTON' && !node.disabled) stops.push(node);
      else if (node.tagName === 'SUMMARY') stops.push(node);
      for (const child of node.children || []) visit(child);
    })(root);
    return stops;
  };

  // Battle result: entry replay (#19); Tab cycles retry/mode/history summary/dict.
  view.update({...state, phase: 'playing'});
  view.update({
    ...state,
    phase: 'finished',
    winner: 'you',
    history: [{id: 'apple', word: 'りんご', icon: '🍎', owner: 'you', readings: ['りんご']}],
  });
  const result = view.page.querySelector('.sh-result');
  assert.ok(result && result.hidden === false, 'result screen is visible');
  const retry = result.querySelectorAll('button').find(b => b.textContent === 'もう一度遊ぶ');
  const setup = result.querySelectorAll('button').find(b => b.textContent === 'モード選択');
  const dict = result.querySelector('.sh-dict-open');
  const history = result.querySelector('.sh-result-history');
  const historySummary = history && history.querySelector('summary');
  assert.ok(retry && setup && dict, 'result actions stay available');
  assert.ok(history && historySummary, 'result history <details>/<summary> is present');
  assert.equal(historySummary.textContent, 'ことばと別の読み方を振り返る');
  assert.equal(doc.activeElement, retry, 'result entry still focuses primary replay (#19)');

  const finishedStops = collectStops(result);
  assert.deepEqual(finishedStops, [retry, setup, historySummary, dict], 'finished exposes retry/mode/history/dict');
  // Intro dict (outside result) must not join the ring.
  const introDict = view.page.querySelectorAll('.sh-dict-open')[0];
  assert.ok(introDict && introDict !== dict);
  assert.ok(!finishedStops.includes(introDict), 'intro 読み方ずかん stays outside result trap');

  for (let i = 0; i < finishedStops.length; i++) {
    const expected = finishedStops[(i + 1) % finishedStops.length];
    view.page.emit('keydown', {key: 'Tab', shiftKey: false});
    assert.equal(doc.activeElement, expected, `finished Tab step ${i + 1} stays in result`);
    assert.notEqual(doc.activeElement, introDict, 'Tab must not escape to intro dict');
  }
  retry.focus();
  view.page.emit('keydown', {key: 'Tab', shiftKey: true});
  assert.equal(doc.activeElement, finishedStops[finishedStops.length - 1], 'Shift+Tab wraps inside finished');

  // Focus already outside ring (heading): Tab pulls back onto replay (first stop).
  const heading = result.querySelectorAll('h1').find(h => h.textContent === 'あなたの勝利！');
  assert.ok(heading, 'finished result title is present');
  heading.focus();
  view.page.emit('keydown', {key: 'Tab', shiftKey: false});
  assert.equal(doc.activeElement, retry, 'Tab from heading re-enters result on replay');

  // #19 Enter/Space retry still works when focus is not on a visible button/summary.
  heading.focus();
  const beforeEnter = queue.length;
  view.page.emit('keydown', {key: 'Enter', repeat: false});
  assert.equal(queue.at(-1).action, 'sh_start', 'Enter still retries from non-button focus (#19)');
  assert.equal(queue.length, beforeEnter + 1);
  setup.focus();
  const afterSetup = queue.length;
  view.page.emit('keydown', {key: ' ', repeat: false});
  assert.equal(queue.length, afterSetup, 'mode-select button keeps native Space activation');

  // History <summary>: Enter/Space must NOT steal into replay (#19); leave native toggle.
  historySummary.focus();
  const beforeSummary = queue.length;
  view.page.emit('keydown', {key: 'Enter', repeat: false});
  assert.equal(queue.length, beforeSummary, 'Enter on history summary does not retry');
  view.page.emit('keydown', {key: ' ', repeat: false});
  assert.equal(queue.length, beforeSummary, 'Space on history summary does not retry');

  // Solo finished: same four stops (history summary stays in the ring).
  view.update({...state, phase: 'intro', mode: 'solo', cards: []});
  view.update({
    ...state,
    phase: 'finished',
    mode: 'solo',
    winner: 'you',
    history: [{id: 'apple', word: 'りんご', icon: '🍎', owner: 'you', readings: ['りんご']}],
  });
  assert.equal(doc.activeElement, retry, 'solo result still focuses replay (#19)');
  const soloStops = collectStops(result);
  assert.deepEqual(soloStops, [retry, setup, historySummary, dict], 'solo finished keeps retry/mode/history/dict');
  view.page.emit('keydown', {key: 'Tab', shiftKey: false});
  assert.equal(doc.activeElement, setup, 'solo Tab moves to モード選択');
  view.page.emit('keydown', {key: 'Tab', shiftKey: false});
  assert.equal(doc.activeElement, historySummary, 'solo Tab moves to history summary');
  view.page.emit('keydown', {key: 'Tab', shiftKey: false});
  assert.equal(doc.activeElement, dict, 'solo Tab moves to 読み方ずかん');
  view.page.emit('keydown', {key: 'Tab', shiftKey: false});
  assert.equal(doc.activeElement, retry, 'solo Tab wraps to replay');

  // Overlay trap still wins when dictionary opens from result (#46 regression).
  dict.events.click();
  assert.equal(view.isOverlayOpen(), true, 'dictionary opens from result');
  const dictBack = view.page.querySelector('.sh-dict-header').querySelector('button');
  assert.equal(doc.activeElement, dictBack, 'dict entry still focuses back (#44)');
  view.page.emit('keydown', {key: 'Tab', shiftKey: false});
  assert.notEqual(doc.activeElement, retry, 'dict Tab must not escape to result replay');
  assert.ok(
    view.page.querySelector('.sh-dictionary').contains(doc.activeElement),
    'dict Tab stays inside dictionary overlay'
  );
  // Close dict so later playing check is not still trapped in the overlay.
  dictBack.events.click();
  assert.equal(view.isOverlayOpen(), false, 'dictionary closes back to result');
  assert.equal(doc.activeElement, dict, 'dict close restores result 読み方ずかん focus');

  // Playing: Tab is not trapped (no result trap bleed).
  const cards12 = Array.from({length: 12}, () => ({id: 'apple', icon: '🍎', words: ['りんご'], owner: null}));
  view.update({...state, total: 12, cards: cards12, phase: 'playing', turn: 'you'});
  const first = view.page.querySelectorAll('.sh-card').filter(c => !c.hidden)[0];
  first.focus();
  view.page.emit('keydown', {key: 'Tab', shiftKey: false});
  assert.equal(doc.activeElement, first, 'playing leaves Tab alone (no result trap bleed)');
});

test('result history details summary is in Tab ring and keeps 44px hit target', () => {
  const sh = fs.readFileSync(require.resolve('../shiritori-ui.js'), 'utf8');
  const css = fs.readFileSync(require.resolve('../shiritori-ui.css'), 'utf8');
  const mobile = fs.readFileSync(require.resolve('../mobile-layout.css'), 'utf8');
  assert.match(sh, /sh-result-history/);
  assert.match(sh, /else if \(node\.tagName === 'SUMMARY'\)/);
  assert.match(sh, /onHistorySummary/);
  assert.match(css, /\.sh-result-history summary \{[^}]*min-height: 44px/);
  // #78 densifies padding/log height but must not drop the 44px hit target.
  assert.match(mobile, /\.sh-result-history summary \{[\s\S]*?min-height: 44px/);
});

test('dictionary Esc dismisses via close()/back path (parity help Esc / #63)', () => {
  const {view, state, queue, doc} = harness();
  const btn = (root, text) => root.querySelectorAll('button').find(b => b.textContent === text);

  // Intro: open dict (entry #44 on back), Esc closes via same onClose as ←戻る.
  view.update({...state, phase: 'intro', cards: []});
  const introDict = view.page.querySelectorAll('.sh-dict-open')[0];
  introDict.events.click();
  const dict = view.page.querySelector('.sh-dictionary');
  assert.equal(dict.hidden, false);
  assert.equal(view.isOverlayOpen(), true);
  const dictBack = btn(dict, '← 絵しりとりに戻る');
  assert.equal(doc.activeElement, dictBack, 'dict entry still focuses back (#44)');

  // Tab trap still works before Esc (#46 regression guard).
  view.page.emit('keydown', {key: 'Tab', shiftKey: false});
  assert.ok(dict.contains(doc.activeElement), 'dict Tab stays inside before Esc');
  assert.notEqual(doc.activeElement, introDict, 'Tab must not escape to intro dict button');

  const beforeEsc = queue.length;
  view.page.emit('keydown', {key: 'Escape'});
  assert.equal(dict.hidden, true, 'Esc hides dictionary page');
  assert.equal(view.isOverlayOpen(), false, 'Esc clears dictionaryOpen');
  assert.equal(doc.activeElement, introDict, 'Esc restores intro 読み方ずかん via onClose');
  assert.equal(queue.length, beforeEsc, 'Esc on dict does not enqueue game commands');

  // Finished: same Esc→close()/back path restores result dict button.
  view.update({
    ...state,
    phase: 'finished',
    winner: 'you',
    history: [{id: 'apple', word: 'りんご', icon: '🍎', owner: 'you', readings: ['りんご']}],
  });
  const resultDict = view.page.querySelectorAll('.sh-dict-open')[1];
  resultDict.events.click();
  assert.equal(dict.hidden, false);
  assert.equal(doc.activeElement, dictBack, 'result dict entry focuses back (#44)');
  view.page.emit('keydown', {key: 'Escape'});
  assert.equal(dict.hidden, true, 'Esc closes dictionary from result');
  assert.equal(view.isOverlayOpen(), false);
  assert.equal(doc.activeElement, resultDict, 'Esc restores result 読み方ずかん focus');

  // Help Esc still works (parity / no regression).
  view.update({...state, phase: 'intro', cards: []});
  view.headerAction('help');
  const helpPage = view.page.querySelector('.nr-help-card');
  assert.equal(helpPage.hidden, false);
  view.page.emit('keydown', {key: 'Escape'});
  assert.equal(helpPage.hidden, true, 'help Esc still dismisses via 戻る');
});


test('wrong miss_card paints durable feedback outline on that sh-card', () => {
  const {view, state} = harness();
  view.update({...state, miss_card: 3, message: 'この絵は「り」につながらないよ'});
  const cards = view.page.querySelectorAll('.sh-card');
  assert.equal(cards[3].dataset.feedback, 'wrong');
  assert.equal(cards[0].dataset.feedback, '');
  assert.match(cards[3]['aria-label'] || '', /ミス/);
  // Cleared when miss_card is null (TTL expired / correct take).
  view.update({...state, miss_card: null});
  assert.equal(cards[3].dataset.feedback, '');
  // Non-live phases drop the cue even if a stale index arrives.
  view.update({...state, phase: 'finished', winner: 'you', miss_card: 3, history: []});
  assert.equal(cards[3].dataset.feedback, '');
});

test('shiritori miss outline CSS mirrors numbers durable wrong feedback', () => {
  const sh = fs.readFileSync(require.resolve('../shiritori-ui.css'), 'utf8');
  const modern = fs.readFileSync(require.resolve('../modern-ui.css'), 'utf8');
  const player = fs.readFileSync(require.resolve('../player.html'), 'utf8');
  assert.match(sh, /#modern-app \.sh-card\[data-feedback='wrong'\]/);
  assert.match(sh, /#modern-app \.sh-card\[data-feedback='wrong'\]::after/);
  assert.match(sh, /content: 'ミス'/);
  const contrastIdx = modern.indexOf('@media (prefers-contrast: more)');
  assert.match(modern.slice(contrastIdx), /prefers-contrast: more[\s\S]*?\.sh-card\[data-feedback='wrong'\][\s\S]*?outline: 4px solid #d0181c/);
  const forcedIdx = modern.indexOf('@media (forced-colors: active)');
  assert.match(modern.slice(forcedIdx), /forced-colors: active[\s\S]*?\.sh-card\[data-feedback='wrong'\][\s\S]*?outline: 4px solid LinkText/);
  assert.match(player, /shiritori-ui\.css\?v=sh-solo-cast-84-1/);
  assert.match(player, /shiritori-ui\.js\?v=shared-arena-114-2/);
  assert.match(player, /modern-ui\.css\?v=count-tap-110-1/);
});

test('polite live region announces durable miss guidance; visual status stays non-live', () => {
  const {view, state} = harness();
  const live = view.page.querySelector('.nr-sr-only');
  const status = view.page.querySelector('.sh-status');
  assert.ok(live, 'polite status live region present');
  assert.equal(live.role, 'status');
  assert.equal(live['aria-live'], 'polite');
  assert.equal(live['aria-atomic'], 'true');
  // Visual strip must stay non-live so SR hear one channel (#98 parity; #65 outline separate).
  assert.equal(status.role, undefined);
  assert.equal(status['aria-live'], undefined);
  view.update({...state, required: 'り', completed: 2, mistakes: 0, miss_card: null,
    message: '「り」から始まる絵をさがそう。'});
  assert.match(live.textContent, /次は「り」/);
  assert.match(live.textContent, /2枚つながった/);
  assert.doesNotMatch(live.textContent, /ちがう絵/);
  view.update({...state, required: 'り', completed: 2, mistakes: 1, miss_card: 3,
    message: 'この絵は「り」につながらないよ（使用済み・ん終わりも不可）。 −3秒'});
  assert.match(status.textContent, /この絵は「り」につながらないよ/);
  assert.match(live.textContent, /ちがう絵！お題を確認して、すぐ押し直そう/);
  assert.match(live.textContent, /ミス1回/);
  assert.equal(view.page.querySelectorAll('.sh-card')[3].dataset.feedback, 'wrong');
  // Cleared miss_card drops guidance from live; outline TTL path covered elsewhere.
  view.update({...state, required: 'り', completed: 2, mistakes: 1, miss_card: null,
    message: '「り」から始まる絵をさがそう。'});
  assert.doesNotMatch(live.textContent, /ちがう絵/);
  assert.match(live.textContent, /次は「り」/);
  // Combo miss hands off to CPU: keep brief miss cue without "すぐ押し直そう".
  view.update({...state, turn: 'cpu', required: 'り', completed: 3, mistakes: 2, miss_card: 3,
    message: 'この絵は「り」につながらないよ。連鎖終了、ルナの番。'});
  assert.match(live.textContent, /ルナの番/);
  assert.match(live.textContent, /ちがう絵！/);
  assert.doesNotMatch(live.textContent, /すぐ押し直そう/);
});

test('battle turn changes are announced once without changing solo or paused results', () => {
  const {view, state} = harness();
  const live = view.page.querySelector('.nr-sr-only');
  let text = live.textContent, writes = 0;
  Object.defineProperty(live, 'textContent', {get: () => text, set: value => { writes++; text = value; }});
  const active = {...state, required:'り', completed:2, mistakes:1};
  view.update(active);
  assert.match(text, /^あなたの番。次は「り」。2枚つながった。ミス1回。/);
  assert.equal(writes, 1);
  view.update({...active, remaining: 19});
  assert.equal(writes, 1, 'timer updates do not reannounce');
  view.update({...active, turn:'cpu'});
  assert.match(text, /^ルナの番。次は「り」/);
  assert.equal(writes, 2, 'CPU handoff announces once');
  view.update({...active, turn:'cpu', remaining: 17});
  assert.equal(writes, 2, 'unchanged CPU handoff is not reannounced');
  view.update({...active, turn:'you'});
  assert.match(text, /^あなたの番。/);
  assert.equal(writes, 3, 'player handoff announces once');
  view.update({...active, miss_card:3});
  assert.match(text, /ちがう絵！/);
  view.update({...active, phase:'paused'});
  assert.equal(text, '', 'pause clears play announcement');
  view.update(active);
  assert.match(text, /^あなたの番。/, 'resume repeats current state');
  view.update({...active, phase:'finished', winner:'cpu'});
  assert.equal(text, 'ルナの勝利！', 'results do not include a turn');
  view.update({...active, mode:'solo'});
  assert.match(text, /^次は「り」/);
  assert.doesNotMatch(text, /あなたの番|ルナの番/);
  const soloWrites = writes;
  view.update({...active, mode:'solo', turn:'cpu', remaining:4});
  assert.equal(writes, soloWrites, 'solo ignores a rival turn');
});

test('wrong-card miss outline stays non-live while statusLive carries guidance (#65/#98)', () => {
  const {view, state} = harness();
  view.update({...state, miss_card: 1, mistakes: 1, message: 'この絵は「り」につながらないよ'});
  const card = view.page.querySelectorAll('.sh-card')[1];
  const live = view.page.querySelector('.nr-sr-only');
  assert.equal(card.dataset.feedback, 'wrong');
  assert.equal(card['aria-live'], undefined);
  assert.equal(card.role, undefined);
  assert.match(live.textContent, /ちがう絵！お題を確認して、すぐ押し直そう/);
  const player = fs.readFileSync(require.resolve('../player.html'), 'utf8');
  const index = fs.readFileSync(require.resolve('../index.html'), 'utf8');
  assert.match(player, /shiritori-ui\.js\?v=shared-arena-114-2/);
  assert.match(index, /player\.html\?v=shared-arena-114-2/);
});

test('NEW refill badge CSS is gold-distinct with contrast/forced-colors', () => {
  const sh = fs.readFileSync(require.resolve('../shiritori-ui.css'), 'utf8');
  const modern = fs.readFileSync(require.resolve('../modern-ui.css'), 'utf8');
  const player = fs.readFileSync(require.resolve('../player.html'), 'utf8');
  assert.match(sh, /#modern-app \.sh-card\[data-refilled='true'\]/);
  assert.match(sh, /#modern-app \.sh-card\[data-refilled='true'\] small/);
  assert.match(sh, /@keyframes sh-refill-glow/);
  assert.match(sh, /prefers-reduced-motion: reduce[\s\S]*?data-refilled='true'[\s\S]*?animation: none/);
  assert.match(sh, /max-width: 600px[\s\S]*?data-refilled='true'\] small[\s\S]*?font-size: 11px/);
  const contrastIdx = modern.indexOf('@media (prefers-contrast: more)');
  assert.match(modern.slice(contrastIdx), /prefers-contrast: more[\s\S]*?\.sh-card\[data-refilled='true'\][\s\S]*?outline: 4px solid #a07000/);
  const forcedIdx = modern.indexOf('@media (forced-colors: active)');
  assert.match(modern.slice(forcedIdx), /forced-colors: active[\s\S]*?\.sh-card\[data-refilled='true'\][\s\S]*?outline: 4px solid Highlight/);
  assert.match(player, /shiritori-ui\.css\?v=sh-solo-cast-84-1/);
  assert.match(player, /shiritori-ui\.js\?v=shared-arena-114-2/);
  assert.match(player, /modern-ui\.css\?v=count-tap-110-1/);
});

test('shiritori HUD required cue CSS pulses on change and stays static under reduced-motion', () => {
  const css = fs.readFileSync(require.resolve('../shiritori-ui.css'), 'utf8');
  const modern = fs.readFileSync(require.resolve('../modern-ui.css'), 'utf8');
  assert.match(css, /\.sh-task\[data-cue='true'\]\[data-pulse='0'\]/);
  assert.match(css, /\.sh-task\[data-cue='true'\]\[data-pulse='1'\]/);
  assert.match(css, /@keyframes sh-task-cue-a/);
  assert.match(css, /@keyframes sh-task-cue-b/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{[\s\S]*?\.sh-task\[data-cue='true'\][\s\S]*?animation: none !important/);
  assert.match(css, /#modern-app\[data-reduced='true'\] \.sh-task\[data-cue='true'\][\s\S]*?animation: none !important/);
  const contrastIdx = modern.indexOf('@media (prefers-contrast: more)');
  assert.match(modern.slice(contrastIdx), /prefers-contrast: more[\s\S]*?\.sh-task\[data-cue='true'\]/);
  const forcedIdx = modern.indexOf('forced-colors LAST');
  assert.match(modern.slice(forcedIdx), /forced-colors: active[\s\S]*?\.sh-task\[data-cue='true'\]/);
});

test('shiritori HUD flashes cue when required changes; animationend clears; leave live clears', () => {
  const {view, state} = harness();
  view.update({...state, phase: 'intro', cards: []});
  const wrap = view.page.querySelector('.sh-task');
  assert.ok(wrap, 'sh-task mounted');
  assert.equal(wrap.dataset.cue, 'false');

  view.update({...state, phase: 'playing', required: 'り', last_word: 'しりとり'});
  assert.equal(wrap.dataset.cue, 'true', 'entering live cues initial required');
  const pulseEnter = wrap.dataset.pulse;
  const prompt = view.page.querySelector('.sh-prompt');
  assert.match(prompt.textContent, /「り」/);

  // Same required re-render: no pulse flip / stay cued until animationend.
  view.update({...state, phase: 'playing', required: 'り', last_word: 'しりとり', remaining: 19});
  assert.equal(wrap.dataset.pulse, pulseEnter, 'identical required does not restart pulse');

  wrap.emit('animationend', {target: wrap});
  assert.equal(wrap.dataset.cue, 'false');

  view.update({...state, phase: 'playing', required: 'ん', last_word: 'りんご', completed: 1});
  assert.equal(wrap.dataset.cue, 'true', 'required change re-cues');
  assert.match(prompt.textContent, /「ん」/);
  assert.notEqual(wrap.dataset.pulse, pulseEnter, 'pulse flips to restart CSS animation');
  const pulseChange = wrap.dataset.pulse;

  view.update({...state, phase: 'playing', required: 'ご', last_word: 'りんご', completed: 2});
  assert.equal(wrap.dataset.cue, 'true');
  assert.match(prompt.textContent, /「ご」/);
  assert.notEqual(wrap.dataset.pulse, pulseChange);

  view.update({...state, phase: 'paused', required: 'ご'});
  assert.equal(wrap.dataset.cue, 'false', 'leaving live clears cue');
});

test('shiritori HUD reduced-motion keeps static cue until next required or leave live', () => {
  const {view, state} = harness();
  view.update({...state, phase: 'playing', required: 'あ', last_word: 'スタート'});
  const wrap = view.page.querySelector('.sh-task');
  assert.equal(wrap.dataset.cue, 'true');
  // No animationend under reduced — cue stays until next change.
  view.update({...state, phase: 'playing', required: 'あ', last_word: 'スタート', remaining: 18});
  assert.equal(wrap.dataset.cue, 'true');
  view.update({...state, phase: 'playing', required: 'か', last_word: 'あか'});
  assert.equal(wrap.dataset.cue, 'true');
  assert.match(view.page.querySelector('.sh-prompt').textContent, /「か」/);
  view.update({...state, phase: 'finished', required: 'か', winner: 'you', history: []});
  assert.equal(wrap.dataset.cue, 'false');
});

test('shiritori HUD required cue wiring lives in shiritori-ui.js with animationend dismiss', () => {
  const js = fs.readFileSync(require.resolve('../shiritori-ui.js'), 'utf8');
  const player = fs.readFileSync(require.resolve('../player.html'), 'utf8');
  assert.match(js, /flashRequiredCue/);
  assert.match(js, /clearRequiredCue/);
  assert.match(js, /prevRequiredKey/);
  assert.match(js, /dataset\.cue/);
  assert.match(js, /taskWrap\.addEventListener\('animationend'/);
  assert.doesNotMatch(js, /setTimeout|setInterval|innerHTML|fetch\(/);
  assert.match(player, /shiritori-ui\.css\?v=sh-solo-cast-84-1/);
  assert.match(player, /shiritori-ui\.js\?v=shared-arena-114-2/);
  assert.match(player, /modern-ui\.css\?v=count-tap-110-1/);
});


test('shiritori finished splits primary score vs secondary stats (hierarchy #73)', () => {
  const {view, state, doc} = harness();
  view.update({
    ...state,
    phase: 'finished',
    mode: 'solo',
    winner: 'you',
    total: 24,
    mistakes: 2,
    hints: 1,
    relinks: 1,
    history: [
      {word: 'りんご', icon: '🍎', owner: 'you', readings: ['りんご']},
      {word: 'ゴリラ', icon: '🦍', owner: 'you', readings: ['ごりら']},
    ],
    chain: {you: {best: 3, bonus: 1}, cpu: {best: 1, bonus: 0}},
  });
  const result = view.page.querySelector('.sh-result');
  assert.ok(result && result.hidden === false, 'result visible');
  const score = result.querySelector('.nr-result-score');
  const secondary = result.querySelector('.sh-result-secondary');
  assert.ok(score, 'primary score element present');
  assert.ok(secondary, 'secondary stats element present');
  assert.equal(score.textContent, '2 / 24');
  assert.equal(secondary.tagName, 'DIV', 'secondary is packed container (#77)');
  const stats = secondary.querySelectorAll('.nr-stat');
  assert.equal(stats.length, 3, 'three packed secondary stats');
  // Harness textContent is per-node (no child rollup) — read label/value kids.
  assert.equal(stats[0].children[0].textContent, 'ミス');
  assert.equal(stats[0].children[1].textContent, '2回');
  assert.equal(stats[1].children[0].textContent, 'ヒント');
  assert.equal(stats[1].children[1].textContent, '2回');
  assert.equal(stats[2].children[0].textContent, 'つなぎ直し');
  assert.equal(stats[2].children[1].textContent, '1回');
  const chain = secondary.querySelector('.nr-muted');
  assert.ok(chain, 'chain summary muted wrap present');
  assert.match(chain.textContent, /最大3連鎖/);
  // Aggregated secondary must still omit primary score string.
  const secondaryBlob = [stats[0], stats[1], stats[2], chain].flatMap(n => [n, ...n.children]).map(n => n.textContent).join('');
  assert.ok(!secondaryBlob.includes('2 / 24'), 'secondary omits primary score');
  const retry = result.querySelectorAll('button').find(b => b.textContent === 'もう一度遊ぶ');
  assert.equal(doc.activeElement, retry, 'result entry focuses primary replay (#19)');
});

test('shiritori result score hierarchy CSS + cache-bust (#73)', () => {
  const sh = fs.readFileSync(require.resolve('../shiritori-ui.css'), 'utf8');
  const js = fs.readFileSync(require.resolve('../shiritori-ui.js'), 'utf8');
  const player = fs.readFileSync(require.resolve('../player.html'), 'utf8');
  assert.match(js, /nr-result-score/);
  assert.match(js, /sh-result-secondary/);
  assert.match(js, /shStat\(/);
  assert.match(sh, /\.sh-result-secondary \{/);
  assert.match(sh, /\.sh-result-cast > \.nr-result-score/);
  assert.match(sh, /\.sh-result-secondary \.nr-stat > strong/);
  assert.match(player, /shiritori-ui\.css\?v=sh-solo-cast-84-1/);
  assert.match(player, /shiritori-ui\.js\?v=shared-arena-114-2/);
  assert.match(player, /modern-ui\.css\?v=count-tap-110-1/);
});

test('shiritori finished packs secondary stats denser on short landscape (#77)', () => {
  const {view, state, doc} = harness();
  view.update({
    ...state,
    phase: 'finished',
    mode: 'solo',
    winner: 'you',
    total: 24,
    mistakes: 1,
    hints: 2,
    relinks: 0,
    history: [{word: 'りんご', icon: '🍎', owner: 'you', readings: ['りんご']}],
    chain: {you: {best: 4, bonus: 2}, cpu: {best: 0, bonus: 0}},
  });
  const secondary = view.page.querySelector('.sh-result-secondary');
  assert.ok(secondary);
  assert.equal(secondary.querySelectorAll('.nr-stat').length, 3);
  assert.match(secondary.querySelector('.nr-muted').textContent, /最大4連鎖/);
  // Battle swaps third packed label to 最大連鎖 (relink N/A).
  view.update({
    ...state,
    phase: 'finished',
    mode: 'battle',
    winner: 'you',
    total: 24,
    mistakes: 0,
    hints: 3,
    relinks: 2,
    history: [{word: 'りんご', icon: '🍎', owner: 'you', readings: ['りんご']}],
    chain: {you: {best: 5, bonus: 1}, cpu: {best: 2, bonus: 0}},
  });
  const battleSecondary = view.page.querySelector('.sh-result-secondary');
  const stats = battleSecondary.querySelectorAll('.nr-stat');
  assert.equal(stats[2].children[0].textContent, '最大連鎖');
  assert.equal(stats[2].children[1].textContent, '5');
  assert.match(battleSecondary.querySelector('.nr-muted').textContent, /CPU最大2連鎖/);
  const retry = [...view.page.querySelector('.sh-result').querySelectorAll('button')].find(b => b.textContent === 'もう一度遊ぶ');
  assert.equal(doc.activeElement, retry, 'replay focus kept (#19)');
});


test('shiritori solo result-cast denser RIN+score after LUNA hide (#84 parity #82)', () => {
  const sh = fs.readFileSync(require.resolve('../shiritori-ui.css'), 'utf8');
  const mobile = fs.readFileSync(require.resolve('../mobile-layout.css'), 'utf8');
  const js = fs.readFileSync(require.resolve('../shiritori-ui.js'), 'utf8');
  const player = fs.readFileSync(require.resolve('../player.html'), 'utf8');
  const index = fs.readFileSync(require.resolve('../index.html'), 'utf8');

  // Score nested in cast (numbers .nr-result-duo order: rin, score, koh).
  assert.match(js, /add\(E\('div', 'sh-result-cast'\), resultRin\.wrap, resultScore, resultKoh\.wrap\)/);
  // Solo denser gap + centered (desktop + mobile).
  assert.match(sh, /\.sh-result-cast:has\(> \.nr-koh\[hidden\]\) \{ gap: 12px; justify-content: center; \}/);
  assert.match(mobile, /\.sh-result-cast:has\(> \.nr-koh\[hidden\]\) \{ gap: 6px; justify-content: center; \}/);
  // Short-height / short-ls keep score; hide portraits only (not whole cast).
  assert.match(sh, /\.sh-result-cast \.nr-character \{ display: none; \}/);
  assert.ok(!/\.sh-result-cast \{ display: none; \}/.test(sh), 'shiritori-ui no longer hides whole cast on short height');
  assert.match(mobile, /\.sh-result-cast \.nr-character \{ display: none; \}/);
  assert.ok(!/@media \(orientation: landscape\) and \(max-height: 500px\)[\s\S]*?\.sh-result-cast \{ display: none; \}/.test(mobile),
    'short-ls no longer hides whole cast');
  // #80 hide still wired; #19 replay focus target still present.
  assert.match(js, /resultKoh\.wrap\.hidden = solo/);
  assert.match(js, /もう一度遊ぶ/);

  assert.match(player, /shiritori-ui\.css\?v=sh-solo-cast-84-1/);
  assert.match(player, /shiritori-ui\.js\?v=shared-arena-114-2/);
  assert.match(player, /mobile-layout\.css\?v=shared-arena-114-2/);
  assert.match(index, /player\.html\?v=shared-arena-114-2/);

  const {view, state, doc} = harness();
  view.update({
    ...state,
    phase: 'finished',
    mode: 'solo',
    winner: 'you',
    total: 24,
    mistakes: 0,
    hints: 0,
    relinks: 0,
    history: [{word: 'りんご', icon: '🍎', owner: 'you', readings: ['りんご']}],
    chain: {you: {best: 1, bonus: 0}, cpu: {best: 0, bonus: 0}},
  });
  const result = view.page.querySelector('.sh-result');
  const cast = result.querySelector('.sh-result-cast');
  const score = cast.querySelector('.nr-result-score');
  assert.ok(cast, 'result cast present');
  assert.ok(score, 'primary score nested inside cast');
  assert.equal(score.parentElement, cast, 'score is direct cast child');
  // Harness portrait() mock has no nr-rin/nr-koh class — identify by order.
  assert.equal(cast.children.length, 3, 'cast has rin + score + koh');
  const rin = cast.children[0];
  const koh = cast.children[2];
  assert.equal(cast.children[1], score, 'score middle (numbers duo parity)');
  assert.equal(koh.hidden, true, 'solo hides LUNA (#80)');
  assert.equal(rin.hidden, false, 'solo keeps RIN');
  const retry = [...result.querySelectorAll('button')].find(b => b.textContent === 'もう一度遊ぶ');
  assert.equal(doc.activeElement, retry, 'result entry focuses replay (#19)');

  view.update({
    ...state,
    phase: 'finished',
    mode: 'battle',
    winner: 'you',
    total: 24,
    mistakes: 0,
    hints: 0,
    relinks: 0,
    history: [{word: 'りんご', icon: '🍎', owner: 'you', readings: ['りんご']}],
    chain: {you: {best: 2, bonus: 0}, cpu: {best: 1, bonus: 0}},
  });
  const battleCast = view.page.querySelector('.sh-result-cast');
  assert.equal(battleCast.children[2].hidden, false, 'battle still shows LUNA');
});


test('shiritori solo keeps shared arena slots and hides only its absent rival', () => {
  const layout = fs.readFileSync(require.resolve('../character-layout.css'), 'utf8');
  const js = fs.readFileSync(require.resolve('../shiritori-ui.js'), 'utf8');
  const player = fs.readFileSync(require.resolve('../player.html'), 'utf8');
  const index = fs.readFileSync(require.resolve('../index.html'), 'utf8');

  assert.ok(layout.includes('grid-template-columns: var(--cast-lane) minmax(0, 1fr) var(--cast-lane)'));
  assert.ok(layout.includes('[data-arena] > .nr-rin { grid-row: 3; }'));
  assert.ok(layout.includes('[data-arena] > .nr-koh { grid-row: 1; }'));
  assert.match(js, /koh\.wrap\.hidden = solo/);
  assert.match(player, /character-layout\.css\?v=shared-arena-114-2/);
  assert.match(index, /player\.html\?v=shared-arena-114-2/);

  const {view, state} = harness();
  view.update({
    ...state,
    phase: 'playing',
    mode: 'solo',
    cards: state.cards || [],
  });
  const arena = view.page.querySelector('.sh-arena');
  assert.ok(arena, 'play arena present');
  // Harness portrait() mocks lack nr-koh class — last arena child is koh.
  const koh = arena.children[arena.children.length - 1];
  assert.equal(koh.hidden, true, 'solo play hides LUNA (#80)');
  const rin = arena.children[0];
  assert.equal(rin.hidden, false, 'solo play keeps RIN');

  view.update({
    ...state,
    phase: 'playing',
    mode: 'battle',
    cards: state.cards || [],
  });
  const battleArena = view.page.querySelector('.sh-arena');
  const battleKoh = battleArena.children[battleArena.children.length - 1];
  assert.equal(battleKoh.hidden, false, 'battle play still shows LUNA');
});


test('shiritori solo hides LUNA+VS on ready hero-cast (parity #86 numbers; #88)', () => {
  const js = fs.readFileSync(require.resolve('../shiritori-ui.js'), 'utf8');
  assert.match(js, /heroRival\.wrap\.hidden = solo;\s*heroVersus\.hidden = solo;/);
  assert.match(js, /koh\.wrap\.hidden = solo;\s*resultKoh\.wrap\.hidden = solo/);
  const player = fs.readFileSync(require.resolve('../player.html'), 'utf8');
  const index = fs.readFileSync(require.resolve('../index.html'), 'utf8');
  assert.match(player, /shiritori-ui\.js\?v=shared-arena-114-2/);
  assert.match(index, /player\.html\?v=shared-arena-114-2/);

  const {view, state, doc} = harness();
  const heroCast = () => view.page.querySelector('.nr-hero-cast');
  // Harness portrait() mocks lack nr-rin/nr-koh — cast children: rin, VS, koh.
  const rinIn = (cast) => cast.children[0];
  const versusIn = (cast) => cast.children[1];
  const kohIn = (cast) => cast.children[2];

  view.update({...state, phase: 'intro', mode: 'battle', cards: []});
  assert.equal(kohIn(heroCast()).hidden, false, 'battle ready shows LUNA');
  assert.equal(versusIn(heroCast()).hidden, false, 'battle ready shows VS');
  assert.equal(rinIn(heroCast()).hidden, false, 'battle ready shows RIN');
  assert.equal(versusIn(heroCast()).className, 'nr-versus', 'middle cast child is VS');

  view.update({...state, phase: 'intro', mode: 'solo', cards: []});
  assert.equal(kohIn(heroCast()).hidden, true, 'solo ready hides LUNA');
  assert.equal(versusIn(heroCast()).hidden, true, 'solo ready hides VS');
  assert.equal(rinIn(heroCast()).hidden, false, 'solo ready keeps RIN');

  // Play+result hide still wired; intro entry focus still heading h1 (#56).
  view.update({...state, phase: 'playing', mode: 'solo', cards: state.cards || []});
  const arena = view.page.querySelector('.sh-arena');
  assert.equal(arena.children[arena.children.length - 1].hidden, true, 'solo play still hides LUNA');
  view.update({
    ...state,
    phase: 'finished',
    mode: 'solo',
    winner: 'you',
    total: 24,
    mistakes: 0,
    hints: 0,
    relinks: 0,
    history: [{word: 'りんご', icon: '🍎', owner: 'you', readings: ['りんご']}],
    chain: {you: {best: 1, bonus: 0}, cpu: {best: 0, bonus: 0}},
  });
  const resultCast = view.page.querySelector('.sh-result-cast');
  assert.equal(resultCast.children[2].hidden, true, 'solo result still hides LUNA');

  // Leave finished → intro so entry focus runs (same-phase keeps focus).
  view.update({...state, phase: 'intro', mode: 'solo', cards: []});
  const introHeading = view.page.querySelector('.sh-ready').querySelector('h1');
  assert.equal(doc.activeElement, introHeading, 'solo intro still focuses heading h1');
});


test('shiritori ready solo hero-cast denser/centered after LUNA+VS hide (parity #82/#84; #89)', () => {
  const modern = fs.readFileSync(require.resolve('../modern-ui.css'), 'utf8');
  const mobile = fs.readFileSync(require.resolve('../mobile-layout.css'), 'utf8');
  const character = fs.readFileSync(require.resolve('../character-layout.css'), 'utf8');
  const player = fs.readFileSync(require.resolve('../player.html'), 'utf8');
  const index = fs.readFileSync(require.resolve('../index.html'), 'utf8');
  // Desktop + short-height + mobile denser/center (parity result solo-cast #82/#84).
  assert.match(modern, /\.nr-hero-cast:has\(> \.nr-koh\[hidden\]\) \{ gap: 12px; justify-content: center; \}/);
  assert.match(modern, /\.nr-hero-cast:has\(> \.nr-koh\[hidden\]\) \.nr-character \{ width: min\(56%, 280px\); \}/);
  assert.match(modern, /\.nr-hero-cast:has\(> \.nr-koh\[hidden\]\) \{ gap: 6px; justify-content: center; \}/);
  assert.match(mobile, /\.nr-hero-cast:has\(> \.nr-koh\[hidden\]\) \{ gap: 2px; justify-content: center; \}/);
  assert.match(mobile, /\.nr-hero-cast:has\(> \.nr-koh\[hidden\]\) \.nr-character \{ width: clamp\(48px, 14dvh, 96px\); \}/);
  assert.match(character, /\.nr-ready \.nr-hero-cast:has\(> \.nr-koh\[hidden\]\) \{ gap: 12px; justify-content: center; \}/);
  assert.match(character, /\.nr-ready \.nr-hero-cast:has\(> \.nr-koh\[hidden\]\) \.nr-character \{ width: min\(56cqw, calc\(100cqh - 18px\), 320px\); \}/);
  // Cache-bust CSS + iframe; JS hide from #88 unchanged.
  assert.match(player, /modern-ui\.css\?v=count-tap-110-1/);
  assert.match(player, /mobile-layout\.css\?v=shared-arena-114-2/);
  assert.match(player, /character-layout\.css\?v=shared-arena-114-2/);
  assert.match(player, /shiritori-ui\.js\?v=shared-arena-114-2/);
  assert.match(index, /player\.html\?v=shared-arena-114-2/);
  assert.match(fs.readFileSync(require.resolve('../shiritori-ui.js'), 'utf8'),
    /heroRival\.wrap\.hidden = solo;\s*heroVersus\.hidden = solo;/);

  const {view, state, doc} = harness();
  const heroCast = () => view.page.querySelector('.nr-hero-cast');
  const rinIn = (cast) => cast.children[0];
  const versusIn = (cast) => cast.children[1];
  const kohIn = (cast) => cast.children[2];

  view.update({...state, phase: 'intro', mode: 'battle', cards: []});
  assert.equal(kohIn(heroCast()).hidden, false, 'battle ready still shows LUNA');
  assert.equal(versusIn(heroCast()).hidden, false, 'battle ready still shows VS');
  assert.equal(rinIn(heroCast()).hidden, false, 'battle ready still shows RIN');

  view.update({...state, phase: 'intro', mode: 'solo', cards: []});
  assert.equal(kohIn(heroCast()).hidden, true, 'solo ready still hides LUNA (#88)');
  assert.equal(versusIn(heroCast()).hidden, true, 'solo ready still hides VS (#88)');
  assert.equal(rinIn(heroCast()).hidden, false, 'solo ready keeps RIN');

  // Intro entry focus still heading h1 (#56); leave finished → intro.
  view.update({
    ...state, phase: 'finished', mode: 'solo', winner: 'you', total: 24,
    mistakes: 0, hints: 0, relinks: 0,
    history: [{word: 'りんご', icon: '🍎', owner: 'you', readings: ['りんご']}],
    chain: {you: {best: 1, bonus: 0}, cpu: {best: 0, bonus: 0}},
  });
  view.update({...state, phase: 'intro', mode: 'solo', cards: []});
  const introHeading = view.page.querySelector('.sh-ready').querySelector('h1');
  assert.equal(doc.activeElement, introHeading, 'solo intro still focuses heading h1');
});

test('shiritori solo help/pause omits phantom rival/CPU; battle keeps them (#111)', () => {
  const js = fs.readFileSync(require.resolve('../shiritori-ui.js'), 'utf8');
  // Kind-aware assignment: solo drops 相手/CPU/両者/ライバル; battle keeps.
  assert.match(js, /guideMode\.textContent = solo\s*\n\s*\? '一人用は時間無制限。詰まったら2回つなぎ直せます。ヒントを使って、自分のペースで最後までつなごう。'/);
  assert.match(js, /guideBoard\.textContent = solo\s*\n\s*\? '画面は最大24枚。36・48枚では使った場所に新しい札が登場。開始時には必ず全札をつなぐルートがあります。途中の選び方によっては行き詰まるため、ヒントも活用しよう。'/);
  assert.match(js, /guideChain\.textContent = solo\s*\n\s*\? '正解後、連鎖ゲージがなくなる前に次も正解すると自動で連鎖！猶予は4\.5秒から徐々に短くなり、最短1\.2秒。ミスで終了します。'/);
  assert.match(js, /pauseCopy\.textContent = solo\s*\n\s*\? '札を隠して休憩中。設定変更・ゲーム選択へ戻ると現在のプレイは終了します。'/);
  assert.match(js, /: '札を隠して休憩中。ライバルも止まっています。設定変更・ゲーム選択へ戻ると現在のプレイは終了します。'/);

  const player = fs.readFileSync(require.resolve('../player.html'), 'utf8');
  const index = fs.readFileSync(require.resolve('../index.html'), 'utf8');
  assert.match(player, /shiritori-ui\.js\?v=shared-arena-114-2/);
  assert.match(index, /player\.html\?v=shared-arena-114-2/);

  const {view, state} = harness();
  const guidePs = () => view.page.querySelector('.sh-guide').querySelectorAll('p');
  const pauseP = () => {
    const pause = view.page.querySelectorAll('.nr-dialog').find(d =>
      d.querySelectorAll('h1').some(h => h.textContent === 'ひと休みしよう'));
    return pause.querySelector('p');
  };

  view.update({...state, phase: 'intro', mode: 'battle', cards: []});
  view.headerAction('help');
  const battleGuide = [...guidePs()].map(p => p.textContent).join('\n');
  assert.match(battleGuide, /連鎖ゲージが残る間は同じ側が続けて回答/, 'battle help explains repeated turns');
  assert.match(battleGuide, /ゲージが切れると相手の番/, 'battle help explains handoff');
  assert.match(battleGuide, /連鎖中の誤答でも手番交代/, 'battle help explains combo miss handoff');
  assert.match(battleGuide, /両者共通/, 'battle help keeps shared-stock clause');
  assert.match(battleGuide, /CPUも同じ条件で連鎖/, 'battle help keeps CPU chain clause');
  assert.match(battleGuide, /4連鎖後、次のCPUターンだけ強化/);
  assert.match(battleGuide, /取得枚数で勝敗を判定/);
  assert.ok(!battleGuide.includes('つながる札がないと負け'));

  view.update({...state, phase: 'intro', mode: 'solo', cards: []});
  view.headerAction('help');
  const soloGuide = [...guidePs()].map(p => p.textContent).join('\n');
  assert.match(soloGuide, /一人用は時間無制限/, 'solo help keeps unlimited-time mode');
  assert.match(soloGuide, /自分のペース/, 'solo help is pace-focused');
  assert.doesNotMatch(soloGuide, /対戦|時間切れ|相手の番|CPU|両者/, 'solo help must not invent rivalry/CPU');

  view.update({...state, phase: 'paused', mode: 'battle', cards: []});
  assert.match(pauseP().textContent, /ライバルも止まっています/, 'battle pause mentions rival stopped');

  view.update({...state, phase: 'paused', mode: 'solo', cards: []});
  const soloPause = pauseP().textContent;
  assert.match(soloPause, /札を隠して休憩中/, 'solo pause keeps hide-board copy');
  assert.doesNotMatch(soloPause, /ライバル|CPU/, 'solo pause must not invent rival/CPU');
});


test('distinct local picture art is shared by board, dictionary and result history', () => {
  const {view, state} = harness();
  const entries = [
    {id:'top', icon:'🌀', words:['こま','スピニングトップ','おもちゃ'], owner:null},
    {id:'ramune', icon:'🍾', words:['ラムネ','のみもの','たんさん'], owner:null},
    {id:'zucchini', icon:'🥒', words:['ズッキーニ','たべもの','やさい'], owner:null},
    {id:'daruma', icon:'🔴', words:['だるま','えんぎもの','にんぎょう'], owner:null},
    {id:'medaka', icon:'🐟', words:['めだか','さかな','こざかな'], owner:null},
    {id:'snow_crab', icon:'🦀', words:['ズワイガニ','かに','シーフード'], owner:null},
    {id:'blocks', icon:'🧱', words:['つみき','ブロック','おもちゃ'], owner:null},
    {id:'parsley', icon:'🌿', words:['パセリ','ハーブ','やさい'], owner:null},
    {id:'mushroom', icon:'🍄', words:['きのこ','マッシュルーム','しょくざい'], owner:null},
    {id:'paint', icon:'🎨', words:['ペンキ','とりょう','パレット'], owner:null}
  ];
  const cards = [...entries, ...state.cards.slice(entries.length)];
  view.update({...state, cards, catalog:entries});
  let icons=view.page.querySelectorAll('.sh-card').slice(0,entries.length).map(c=>c.querySelector('.sh-icon'));
  for (let i=0;i<entries.length;i++) {
    assert.equal(icons[i].dataset.piece, entries[i].id);
    assert.ok(icons[i].className.includes(`sh-art-${entries[i].id}`));
    assert.equal(icons[i].textContent, '');
    assert.equal(icons[i]['aria-hidden'], 'true');
  }
  // A reused slot must not keep its old art after stock replenishment.
  cards[0]={id:'apple',icon:'🍎',words:['りんご'],owner:null};
  view.update({...state,cards});
  icons=view.page.querySelectorAll('.sh-card').slice(0,entries.length).map(c=>c.querySelector('.sh-icon'));
  assert.equal(icons[0].textContent,'🍎');
  assert.equal(icons[0].dataset.piece, 'apple');
  assert.ok(!icons[0].className.includes('sh-art-top'));
  view.update({...state,phase:'intro',cards:[],catalog:entries});
  view.page.querySelectorAll('.sh-dict-open')[0].events.click();
  const dictIcons=view.page.querySelectorAll('.sh-dict-icon');
  assert.deepEqual(dictIcons.map(icon=>icon.dataset.piece), entries.map(entry=>entry.id));
  for (const entry of entries) assert.ok(dictIcons.some(icon=>icon.className.includes(`sh-art-${entry.id}`)));
  view.update({...state,phase:'finished',history:entries.map(entry=>({id:entry.id,icon:entry.icon,word:entry.words[0],readings:entry.words,owner:'you'}))});
  const history=view.page.querySelector('.sh-log');
  assert.deepEqual(history.querySelectorAll('.sh-history-icon').map(icon=>icon.dataset.piece), entries.map(entry=>entry.id));
  for (const entry of entries) assert.ok(history.querySelectorAll('.sh-history-icon').some(icon=>icon.className.includes(`sh-art-${entry.id}`)));
});

test('local picture files are available to Pages without external dependencies', () => {
  const path=require('node:path');
  const css=fs.readFileSync(require.resolve('../shiritori-ui.css'),'utf8');
  const workflow=fs.readFileSync(require.resolve('../.github/workflows/pages.yml'),'utf8');
  assert.match(workflow,/cp -r assets\/\{[^}]*\bshiritori\b[^}]*\} _site\/assets\//);
  for(const name of ['top','ramune','zucchini','medaka','snow_crab','blocks','parsley','mushroom','paint']) {
    assert.ok(css.includes(`assets/shiritori/${name}.svg`));
    const svg=fs.readFileSync(path.join(__dirname,'..','assets','shiritori',`${name}.svg`),'utf8');
    assert.match(svg,/<svg\s/); assert.doesNotMatch(svg,/(?:https?:)?\/\/(?!www\.w3\.org)/i);
  }
});


test('debug support is absent by default and enabled only by local developer opt-in', () => {
  const regular = harness(); regular.view.update(regular.state);
  assert.equal(regular.view.page.querySelectorAll('button').some(b => b.textContent === 'DEBUG 完走サポート'), false);
  const debug = harness(true); debug.view.update(debug.state);
  const support = debug.view.page.querySelectorAll('button').find(b => b.textContent === 'DEBUG 完走サポート');
  assert.ok(support); support.click();
  assert.deepEqual(debug.queue.slice(-2), [{action:'sh_debug_mode', value:true}, {action:'sh_debug_hint', value:undefined}]);
  debug.view.update({...debug.state, turn:'cpu'}); assert.equal(support.disabled, true);
  debug.view.update({...debug.state, phase:'paused'}); assert.equal(support.disabled, true);
});

test('hint remains available at zero when the same state has a repeatable hint', () => {
  const {view,state}=harness();
  view.update({...state,hints:0,hint_repeatable:true});
  const hint=view.page.querySelectorAll('button').find(b=>b.textContent==='ヒント 0回');
  assert.equal(hint.disabled,false);
  view.update({...state,hints:0,hint_repeatable:false});
  assert.equal(hint.disabled,true);
});


test('debug mode switches in the live view and is reversible', () => {
  const {view,state,queue,window}=harness();
  view.update({...state,phase:'intro'});
  assert.equal(view.page.querySelectorAll('button').some(b=>b.textContent==='DEBUG 完走サポート'),false);
  assert.equal(view.toggleDebug(),true);
  assert.equal(window.localStorage.getItem('number-rush.debug'),'1');
  const support=view.page.querySelectorAll('button').find(b=>b.textContent==='DEBUG 完走サポート');
  assert.ok(support && !support.hidden);
  view.update(state); support.click();
  assert.deepEqual(queue.slice(-2),[{action:'sh_debug_mode',value:true},{action:'sh_debug_hint',value:undefined}]);
  view.update({...state,phase:'intro'});
  assert.equal(view.toggleDebug(),false);
  assert.equal(window.localStorage.getItem('number-rush.debug'),null);
  view.update(state);
  assert.equal(support.hidden,true);
  assert.deepEqual(queue.at(-1),{action:'sh_debug_mode',value:false});
});

test('debug toggle works for this session if browser storage is blocked', () => {
  const {view,state,window}=harness();
  window.localStorage.setItem=()=>{throw new Error('blocked')};
  window.localStorage.removeItem=()=>{throw new Error('blocked')};
  view.update({...state,phase:'intro'});
  assert.equal(view.toggleDebug(),true);
  assert.equal(view.page.querySelectorAll('button').find(b=>b.textContent==='DEBUG 完走サポート').hidden,false);
  assert.equal(view.toggleDebug(),false);
  assert.equal(view.page.querySelectorAll('button').find(b=>b.textContent==='DEBUG 完走サポート').hidden,true);
});


test('dictionary write failure is visible during play, announced once, and clears on recovery', () => {
  const {view,state,window,queue}=harness();
  view.update({...state,phase:'intro'});
  const normalWrite=window.localStorage.setItem;
  window.localStorage.setItem=()=>{throw new Error('storage blocked')};
  const saveLive=view.page.querySelectorAll('.nr-sr-only')[2];
  assert.equal(saveLive['aria-live'],'polite');
  let liveText=saveLive.textContent, writes=0;
  Object.defineProperty(saveLive,'textContent',{get:()=>liveText,set:value=>{writes++;liveText=value}});
  const first={id:'apple',word:'りんご',owner:'you'};
  const play={...state,history:[first]};
  view.update(play);
  const status=view.page.querySelector('.sh-status');
  assert.equal(status.dataset.saveWarning,'true');
  assert.equal(status.textContent,'⚠ 図鑑を保存できません');
  assert.match(saveLive.textContent,/ページを閉じると失われます/);
  assert.equal(writes,1);
  view.update({...play,remaining:19});
  view.update({...play,remaining:18,message:'次の絵をさがそう'});
  assert.equal(writes,1,'ordinary play frames do not repeat the warning');
  view.page.querySelectorAll('.sh-card')[0].click();
  assert.equal(queue.at(-1).action,'sh_card','warning does not intercept card input');
  window.localStorage.setItem=normalWrite;
  const second={id:'apple',word:'くだもの',owner:'you'};
  view.update({...play,history:[first,second]});
  assert.equal(status.dataset.saveWarning,'false');
  assert.match(status.textContent,/ずかんに新登録：くだもの/);
  assert.match(saveLive.textContent,/保存が復旧/);
  assert.equal(writes,2);
  view.update({...play,history:[first,second],remaining:17});
  assert.equal(writes,2,'recovery is announced once');
  const saved=JSON.parse(window.localStorage.getItem('number-rush.shiritori.dictionary.v1'));
  assert.equal(saved.found.length,2,'both in-memory discoveries survive the retry');
  assert.match(view.page.querySelectorAll('.sh-dict-open')[0].textContent,/2 \/ 3/);
});


test('keyboard card focus returns after CPU and same-turn claimed cards, respecting intentional navigation', () => {
  const {view, state, doc} = harness();
  const keyboard = () => doc.emit('keydown', {key:'Enter'});
  const render = (turn, cards=state.cards) => view.update({...state, turn, cards});
  render('you');
  const cards = view.page.querySelectorAll('.sh-card');
  const loseFocusWhenDisabled = card => {
    let disabled = false;
    Object.defineProperty(card, 'disabled', {configurable:true, get:()=>disabled,
      set(value) { disabled=value; if (value && doc.activeElement===card) doc.activeElement=doc.body; }});
  };
  cards.forEach(loseFocusWhenDisabled);
  cards[2].focus(); keyboard(); render('cpu');
  assert.equal(doc.activeElement, doc.body, 'disabled focused card loses focus');
  render('you'); assert.equal(doc.activeElement, cards[2], 'CPU return restores original available card');
  const claimed = state.cards.map((c,i)=>i===2 ? {...c, owner:'you'} : c);
  keyboard(); render('you', claimed);
  assert.equal(doc.activeElement, cards[3], 'same-turn claimed card moves focus to the next available card');
  cards[3].focus(); keyboard(); render('cpu');
  const header = {tagName:'BUTTON'}; doc.activeElement=header; doc.emit('focusin',{target:header});
  render('you'); assert.equal(doc.activeElement, header, 'explicit header focus is respected');
  cards[3].focus(); keyboard(); render('cpu');
  doc.emit('pointerdown',{}); render('you');
  assert.equal(doc.activeElement, doc.body, 'pointer interaction cancels restoration');
  cards[3].focus(); keyboard(); render('cpu');
  view.update({...state, phase:'paused', turn:'cpu'});
  const paused = doc.activeElement;
  view.update({...state, phase:'intro', turn:'you'});
  assert.notEqual(doc.activeElement, cards[3], 'old round does not regain focus');
});

test('picture hint announces the visible card once and repeats only on request', () => {
  const {view,state,queue} = harness();
  const live = view.page.querySelector('.sh-hint-live');
  const cards = view.page.querySelectorAll('.sh-card');
  let writes = 0, text = live.textContent;
  Object.defineProperty(live, 'textContent', {get() { return text; }, set(value) { text = value; writes++; }});
  view.update(state);
  assert.equal(text, '');
  const hinted = {...state, hint:3};
  view.update(hinted);
  assert.equal(text, 'ヒントは左上から4番目の絵札、りんごです。');
  assert.match(cards[3]['aria-label'], /ヒント：絵札4/);
  const firstWrites = writes;
  view.update({...hinted, remaining:19});
  assert.equal(writes, firstWrites, 'timer changes must not repeat the announcement');
  const hint = view.page.querySelectorAll('button').find(b => /^ヒント/.test(b.textContent));
  hint.click();
  assert.equal(queue.at(-1).action, 'sh_hint');
  assert.equal(text, '');
  view.update(hinted);
  assert.equal(text, 'ヒントは左上から4番目の絵札、りんごです。');
  view.update({...hinted, turn:'cpu'}); assert.equal(text, '');
  view.update(hinted); assert.match(text, /4番目/);
  view.update({...hinted, phase:'paused'}); assert.equal(text, '');
  view.update(hinted); assert.match(text, /4番目/);
  view.update({...hinted, hint:null}); assert.equal(text, '');
  view.update({...hinted, hint:-1}); assert.equal(text, '');
  view.update({...hinted, hint:24}); assert.equal(text, '');
  const taken = state.cards.map((card, i) => i === 3 ? {...card, owner:'cpu'} : card);
  view.update({...hinted, cards:taken}); assert.equal(text, '');
  const replacement = state.cards.map((card, i) => i === 3 ? {...card, words:['メロン']} : card);
  view.update({...hinted, cards:replacement, mode:'solo'}); assert.match(text, /メロン/);
  view.update({...hinted, mode:'solo', phase:'blocked'}); assert.equal(text, '');
  view.update({...hinted, mode:'solo'}); assert.match(text, /4番目/, 'relink highlight is announced when play resumes');
  view.update({...hinted, phase:'finished'}); assert.equal(text, '');
});


test('picture pointer activation rejects a replaced card or changed turn without blocking ordinary input', () => {
  const {view,state,queue,doc}=harness();
  const base={...state,deal_id:7,cards:state.cards.map(c=>({...c}))};
  const render = patch => view.update({...base,...patch});
  render({}); const card=view.page.querySelectorAll('.sh-card')[0];
  const down=id=>card.emit('pointerdown',{pointerId:id,button:0});
  const up=id=>card.emit('pointerup',{pointerId:id,button:0});
  const activate=id=>card.emit('click',{pointerId:id,detail:1});
  down(1);render({remaining:19});up(1);activate(1);
  assert.equal(queue.length,1,'unchanged picture permits ordinary tap');
  down(2);const replacement=base.cards.map(c=>({...c}));replacement[0]={id:'bird',icon:'🐦',words:['とり'],owner:null};
  render({cards:replacement});up(2);activate(2);
  assert.equal(queue.length,1,'refill while held does not select replacement');
  render({});down(3);render({turn:'cpu'});render({turn:'you'});up(3);activate(3);
  assert.equal(queue.length,1,'a handoff invalidates the old press even with the same picture');
  down(4);render({deal_id:8});up(4);activate(4);
  assert.equal(queue.length,1,'new deal invalidates the old press');
  render({});down(5);card.emit('pointercancel',{pointerId:5});activate(5);
  assert.equal(queue.length,1,'cancelled pointer cannot trigger a stale click');
  down(6);up(6);activate(6);assert.equal(queue.length,2,'cancel does not block a new pointer');
  down(7);render({turn:'cpu'});render({turn:'you'});activate(7);
  assert.equal(queue.length,2,'missing pointerup cannot bypass the stale-press guard');
  down(8);up(9);activate(9);assert.equal(queue.length,2,'a different pointerup cannot validate the press');
  card.emit('pointercancel',{pointerId:8});
  down(9);doc.emit('pointerup',{pointerId:9,target:doc.body});activate(9);
  assert.equal(queue.length,2,'a pointer released outside cannot activate the card');
  down(10);down(11);up(11);activate(11);up(10);activate(10);
  assert.equal(queue.length,4,'distinct ordinary pointers remain independent');
  down(12);up(12);card.emit('click',{detail:1});
  assert.equal(queue.length,5,'pointer clicks without pointerId work');
  down(13);card.emit('pointercancel',{pointerId:13});card.emit('click',{detail:1});
  assert.equal(queue.length,5,'cancelled pointer is rejected even without click pointerId');
  down(14);up(14);card.emit('click',{detail:1});
  assert.equal(queue.length,6,'a fresh pointer works after a cancel');
  card.emit('click',{detail:0});assert.equal(queue.length,7,'keyboard and assistive click stays available');
});

test('touch release followed by a WebKit mouse click keeps all stale-card protections',()=>{
  const {view,state,queue}=harness();
  view.update(state);
  const card=view.page.querySelectorAll('.sh-card')[0];
  const touch={pointerType:'touch',pointerId:0,clientX:45.5,clientY:23.5,timeStamp:100};
  const mouse={pointerType:'mouse',pointerId:1,detail:1,clientX:46,clientY:23,timeStamp:103,isTrusted:true};
  const press=()=>{card.emit('pointerdown',touch);card.emit('pointerup',touch);};
  press();card.emit('click',mouse);
  assert.equal(queue.length,1);
  for(const patch of [{clientX:100},{timeStamp:620},{isTrusted:false},{pointerType:'pen'}]){
    press();card.emit('click',{...mouse,...patch});
  }
  press();view.update({...state,turn:'cpu'});view.update(state);card.emit('click',mouse);
  press();view.update({...state,deal_id:19});card.emit('click',mouse);
  press();card.emit('pointercancel',touch);card.emit('click',mouse);
  assert.equal(queue.length,1);
});
