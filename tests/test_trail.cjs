const {test} = require('node:test');
const assert = require('node:assert/strict');
const {result, journal, coaching, summary} = require('../assets/trail.js');

function memory() {
  const data = new Map();
  return {getItem:key => data.get(key) ?? null, setItem:(key,value) => data.set(key,value)};
}
const numbers = {screen:'finished', kind:'practice', won:true, completed:10, max_number:10,
  mistakes:1, max_streak:7, elapsed:12.34, daily:true, slowest:8, mode:'random'};
const pictures = {screen:'shiritori', shiritori:{mode:'solo', phase:'finished', total:12,
  completed:12, you_count:12, mistakes:0, hints:3, relinks:2, missed_heads:{}}};

test('only final outcomes, never an in-progress run or review, produce a record', () => {
  for (const screen of ['playing','review','confirm','home']) assert.equal(result({...numbers,screen}),null);
  assert.equal(result({screen:'shiritori',shiritori:{phase:'paused'}}),null);
  assert.equal(result({...numbers,completed:11}),null);
  assert.equal(result({...numbers,mistakes:-1}),null);
});

test('two independent journals and games survive a reload without writing to legacy saves', () => {
  const storage = memory();
  storage.setItem('number-rush-progress-v1','opaque');
  const a = journal(storage,0), b = journal(storage,1);
  a.record(0,result(numbers));
  b.record(1,result(pictures));
  assert.equal(storage.getItem('number-rush-progress-v1'),'opaque');
  assert.deepEqual(journal(storage,0).value.map(d=>d.rounds),[1,0]);
  assert.deepEqual(journal(storage,1).value.map(d=>d.rounds),[0,1]);
  assert.equal(b.value[1].clean,1);
  assert.equal(a.value[0].daily,1);
  assert.equal(a.value[0].clean,0);
});

test('accuracies use player attempts only and tips refer to real results', () => {
  const entry = result(numbers);
  assert.match(summary(entry,0)[1],/91%/);
  assert.match(coaching([entry],0),/「8」/);
  const cpu = result({...numbers,kind:'battle',player_points:3,won:false});
  assert.match(summary(cpu,0)[1],/75%/);
  const battle = result({...numbers,kind:'battle',player_points:0,mistakes:0,won:false});
  assert.match(summary(battle,0)[1],/未回答/);
  const sh = result({...pictures,shiritori:{...pictures.shiritori,mistakes:3,missed_heads:{あ:1,み:2}}});
  assert.match(coaching([sh],1),/「み」/);
});

test('no unassisted medal for a paid hint or relink', () => {
  assert.equal(result({...numbers,mistakes:0,hint_used:true}).clean,false);
  for (const data of [{hints:2},{relinks:1}]) {
    assert.equal(result({...pictures,shiritori:{...pictures.shiritori,...data}}).clean,false);
  }
});

test('corrupt, inaccessible, and concurrently modified records cannot be replaced', () => {
  const store = memory(), key = 'number-rush.trail.v1.0';
  for (const bad of ['{','null','{}','[1,2]']) {
    store.setItem(key,bad);
    const p = journal(store,0);
    p.record(0,result(numbers));
    assert.equal(p.saved(),false);
    assert.equal(store.getItem(key),bad);
  }
  const store2 = memory();
  const p = journal(store2,0);
  store2.setItem(key,'newer');
  p.record(0,result(numbers));
  assert.equal(store2.getItem(key),'newer');
  const denied = journal({getItem(){throw Error('blocked');}},0);
  denied.record(0,result(numbers));
  assert.equal(denied.value[0].rounds,1);
  assert.equal(denied.saved(),false);
});

test('the history is bounded and cumulative achievements are retained', () => {
  const store = memory(), p = journal(store,0);
  for (let i=0;i<45;i++) p.record(0,result({...numbers,elapsed:45-i}));
  const d = journal(store,0).value[0];
  assert.equal(d.rows.length,40);
  assert.equal(d.rows[0].time,1);
  assert.equal(d.rounds,45);
  assert.equal(d.daily,45);
});
