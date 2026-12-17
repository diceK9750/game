const {chromium}=require('playwright'); const assert=require('node:assert/strict');
(async()=>{const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_BINARY,args:['--no-sandbox']});
try {const p=await browser.newPage({viewport:{width:900,height:650}});await p.goto(process.argv[2] || 'http://127.0.0.1:8765/tests/browser-layout.html');await p.locator('#fixture').evaluate(el=>{el.style.width='892px';el.style.height='642px'});const f=p.frames().find(x=>x.url().includes('layout-fixture'));
// Home is a normal page: browser Tab must reach the visible BGM control.
const homeState=await p.evaluate(()=>snapshot('numbers','solo','setup'));
await f.evaluate(s=>document.documentElement.setAttribute('data-modern-state',JSON.stringify(s)),homeState);
homeState.screen='home';await f.evaluate(s=>document.documentElement.setAttribute('data-modern-state',JSON.stringify(s)),homeState);
await p.waitForTimeout(60);
const picture=f.locator('.nr-picture-game'), numbers=f.locator('.nr-number-game'), sound=f.getByRole('button',{name:'BGMのオン・オフ'});
await picture.focus();await p.keyboard.press('Shift+Tab');assert.equal(await f.evaluate(()=>document.activeElement.getAttribute('aria-label')),'BGMのオン・オフ','Shift+Tab reaches BGM');
await p.keyboard.press('Tab');assert.equal(await f.evaluate(()=>document.activeElement.classList.contains('nr-picture-game')),true,'Tab returns to picture game');
await sound.focus();await picture.evaluate(el=>{el.disabled=true});await p.keyboard.press('Tab');assert.equal(await f.evaluate(()=>document.activeElement.classList.contains('nr-number-game')),true,'native Tab skips disabled game');
await picture.evaluate(el=>{el.disabled=false});await numbers.focus();await p.keyboard.press('Tab');assert.notEqual(await f.evaluate(()=>document.activeElement.classList.contains('nr-game-card')),true,'Tab can leave the two game cards');
homeState.audio_available=false;await f.evaluate(s=>document.documentElement.setAttribute('data-modern-state',JSON.stringify(s)),homeState);await p.waitForTimeout(60);assert.equal(await sound.isDisabled(),true,'unavailable audio disables BGM');await picture.focus();await p.keyboard.press('Shift+Tab');assert.notEqual(await f.evaluate(()=>document.activeElement.getAttribute('aria-label')),'BGMのオン・オフ','native Tab skips disabled BGM');
// Number practice exposes hint position without reannouncing every frame.
const numberState=await p.evaluate(()=>snapshot('numbers','solo','play'));
numberState.target=numberState.cells[3].n; numberState.hint_index=null;
async function renderNumber() { await f.evaluate(s=>document.documentElement.setAttribute('data-modern-state',JSON.stringify(s)),numberState); await p.waitForTimeout(60); }
await renderNumber();
const numberHintLive=f.locator('#modern-app > .nr-sr-only').nth(1);
assert.equal(await numberHintLive.textContent(),'');
await f.evaluate(()=>{window.numberHintWrites=0;window.numberHintObserver=new MutationObserver(()=>window.numberHintWrites++);window.numberHintObserver.observe(document.querySelectorAll('#modern-app > .nr-sr-only')[1],{childList:true,characterData:true,subtree:true});});
numberState.hint_index=3; await renderNumber();
assert.equal(await numberHintLive.textContent(),'ヒントは1行4列です。');
assert.match(await f.locator('.nr-cell').nth(3).getAttribute('aria-label'),/ヒント 1行4列/);
const hintWrites=await f.evaluate(()=>window.numberHintWrites); await renderNumber();
assert.equal(await f.evaluate(()=>window.numberHintWrites),hintWrites,'unchanged state does not reannounce');
await f.locator('.nr-hint').click(); assert.equal(await numberHintLive.textContent(),'');
numberState.ack=(numberState.ack||0)+1;await renderNumber();assert.equal(await numberHintLive.textContent(),'ヒントは1行4列です。','repeated hint reannounces');
numberState.hint_index=null;await renderNumber();assert.equal(await numberHintLive.textContent(),'');
assert.doesNotMatch(await f.locator('.nr-cell').nth(3).getAttribute('aria-label'),/ヒント/);
numberState.kind='battle';numberState.hint_index=3;await renderNumber();assert.equal(await numberHintLive.textContent(),'');
await f.evaluate(()=>window.numberHintObserver.disconnect());
// A still-open dictionary must not reannounce identical progress on every frame.
const dictionaryState=await p.evaluate(()=>snapshot('shiritori','solo','setup'));
dictionaryState.shiritori.catalog.push({id:'cat',icon:'🐈',words:['ねこ']});
dictionaryState.shiritori.discoveries=[];
async function renderDictionary(){dictionaryState.ack++;await f.evaluate(s=>document.documentElement.setAttribute('data-modern-state',JSON.stringify(s)),dictionaryState);await p.waitForTimeout(40)}
await renderDictionary();
// Help closes back onto its invoking header control, for both Escape and click.
const helpButton=f.getByRole('button',{name:'遊び方'}), helpBack=f.locator('.nr-help-card').getByRole('button',{name:'戻る'});
await helpButton.focus();await p.keyboard.press('Enter');assert.equal(await helpBack.evaluate(el=>el===document.activeElement),true);
await p.keyboard.press('Escape');assert.equal(await helpButton.evaluate(el=>el===document.activeElement),true,'Escape restores help invoker');
await p.keyboard.press('Shift+Tab');assert.equal(await sound.evaluate(el=>el===document.activeElement),true,'Shift+Tab reaches previous header button');
await p.keyboard.press('Tab');assert.equal(await helpButton.evaluate(el=>el===document.activeElement),true,'Tab returns to help button');
await p.keyboard.press('Enter');await helpBack.click();assert.equal(await helpButton.evaluate(el=>el===document.activeElement),true,'back restores help invoker');
// If an invoker cannot receive focus, a visible setup control works even when the intro is hidden.
await p.locator('#fixture').evaluate(el=>{el.style.width='667px';el.style.height='300px'});
await helpButton.click();await helpButton.evaluate(el=>{el.focus=()=>{}});await helpBack.click();
assert.equal(await f.evaluate(()=>document.activeElement.closest('.sh-mode-settings')!==null),true,'compact fallback lands on a visible mode control');
await helpButton.evaluate(el=>{delete el.focus});await p.locator('#fixture').evaluate(el=>{el.style.width='892px';el.style.height='642px'});
await f.locator('.sh-dict-open').first().click();
const dictNotice=f.locator('.sh-dict-notice'), resultDiscovery=f.locator('.sh-discovery');
await f.evaluate(()=>{window.dictNoticeWrites=0;window.resultDiscoveryWrites=0;window.dictNoticeObserver=new MutationObserver(records=>window.dictNoticeWrites+=records.length);window.resultDiscoveryObserver=new MutationObserver(records=>window.resultDiscoveryWrites+=records.length);window.dictNoticeObserver.observe(document.querySelector('.sh-dict-notice'),{childList:true,characterData:true,subtree:true});window.resultDiscoveryObserver.observe(document.querySelector('.sh-discovery'),{childList:true,characterData:true,subtree:true});});
for(let i=0;i<5;i++)await renderDictionary();
assert.equal(await f.evaluate(()=>window.dictNoticeWrites),0,'unchanged dictionary progress must not reannounce');
assert.equal(await f.evaluate(()=>window.resultDiscoveryWrites),0,'hidden result status must not reannounce');
await f.evaluate(()=>{window.savedRandom=Math.random;Math.random=()=>0;});
await f.getByRole('button',{name:'発見チャレンジ'}).click();
await f.evaluate(()=>{window.quizWrongWrites=0;window.quizWrongObserver=new MutationObserver(records=>window.quizWrongWrites+=records.length);window.quizWrongObserver.observe(document.querySelector('.sh-dict-quiz p[role=status]'),{childList:true,characterData:true,subtree:true});});
await f.getByRole('button',{name:'チャレンジの絵 ねこ'}).click();await p.waitForTimeout(40);
await f.getByRole('button',{name:'チャレンジの絵 ねこ'}).click();await p.waitForTimeout(40);
assert.equal(await f.evaluate(()=>window.quizWrongWrites),2,'intentional repeated wrong answers are still announced');
await f.evaluate(()=>{Math.random=window.savedRandom;window.quizWrongObserver.disconnect()});
dictionaryState.shiritori.discoveries=[{id:'apple',word:'りんご',owner:'you'}];await renderDictionary();
assert.match(await dictNotice.textContent(),/あと3種類/,'new discovery updates progress');
const afterDiscovery=await f.evaluate(()=>window.dictNoticeWrites);assert.ok(afterDiscovery>0);
await renderDictionary();assert.equal(await f.evaluate(()=>window.dictNoticeWrites),afterDiscovery,'unchanged progress stays silent after discovery');
await f.getByRole('button',{name:'← 絵しりとりに戻る'}).click();
dictionaryState.shiritori.phase='finished';await renderDictionary();
assert.match(await resultDiscovery.textContent(),/ずかんに新登録：りんご/,'result announces new discovery on entry');
let resultWrites=await f.evaluate(()=>window.resultDiscoveryWrites);assert.ok(resultWrites>0);
await renderDictionary();assert.equal(await f.evaluate(()=>window.resultDiscoveryWrites),resultWrites,'result does not repeat unchanged discovery');
dictionaryState.shiritori.phase='intro';await renderDictionary();await f.locator('.sh-dict-open').first().click();
const afterReopen=await f.evaluate(()=>window.dictNoticeWrites);
await f.getByRole('button',{name:'未完成の絵だけ表示'}).click();await p.waitForTimeout(40);
assert.equal(await f.evaluate(()=>window.dictNoticeWrites),afterReopen,'filtering does not reannounce unchanged progress');
await f.evaluate(()=>{window.originalStorage=window.localStorage;window.storageBlocked=true;Object.defineProperty(window,'localStorage',{configurable:true,get(){if(window.storageBlocked)throw Error('blocked');return window.originalStorage;}});});
dictionaryState.shiritori.discoveries.push({id:'apple',word:'くだもの',owner:'you'});await renderDictionary();
assert.match(await f.locator('.sh-dict-warning').textContent(),/保存/,'storage failure remains visible');
await f.getByRole('button',{name:'← 絵しりとりに戻る'}).click();
dictionaryState.shiritori.phase='finished';await renderDictionary();
assert.match(await resultDiscovery.textContent(),/保存/,'result announces storage warning on entry');
resultWrites=await f.evaluate(()=>window.resultDiscoveryWrites);await renderDictionary();
assert.equal(await f.evaluate(()=>window.resultDiscoveryWrites),resultWrites,'unchanged result warning stays silent');
dictionaryState.shiritori.phase='intro';await renderDictionary();await f.locator('.sh-dict-open').first().click();
await f.evaluate(()=>{window.storageBlocked=false});await f.getByRole('button',{name:'保存を再試行'}).click();await renderDictionary();
assert.equal(await f.locator('.sh-dict-warning').isHidden(),true,'retry clears recovered warning');
dictionaryState.shiritori.discoveries.push({id:'apple',word:'たべもの',owner:'you'},{id:'cat',word:'ねこ',owner:'you'});await renderDictionary();
assert.match(await dictNotice.textContent(),/全読み方コンプリート/,'completion remains announced');
await f.getByRole('button',{name:'← 絵しりとりに戻る'}).click();
dictionaryState.shiritori.phase='finished';await renderDictionary();
assert.match(await resultDiscovery.textContent(),/コンプリート/,'result announces completion on entry');
resultWrites=await f.evaluate(()=>window.resultDiscoveryWrites);assert.ok(resultWrites>0);
for(let i=0;i<3;i++)await renderDictionary();assert.equal(await f.evaluate(()=>window.resultDiscoveryWrites),resultWrites,'unchanged result status remains silent');
await f.evaluate(()=>{window.dictNoticeObserver.disconnect();window.resultDiscoveryObserver.disconnect();delete window.localStorage;});
const state=await p.evaluate(()=>snapshot('shiritori','battle','play'));
async function render(){await f.evaluate(s=>document.documentElement.setAttribute('data-modern-state',JSON.stringify(s)),state);await p.waitForTimeout(60)}
await render();const cards=f.locator('.sh-card');
// Observe actual live-region mutations across a battle handoff, including unchanged snapshots.
await f.evaluate(()=>{const live=document.querySelector('.sh-page .nr-sr-only');window.turnLiveWrites=0;window.turnLiveObserver=new MutationObserver(()=>window.turnLiveWrites++);window.turnLiveObserver.observe(live,{childList:true,characterData:true,subtree:true});});
const live=f.locator('.sh-page .nr-sr-only').first();
assert.match(await live.textContent(),/あなたの番。/);
state.shiritori.turn='cpu';await render();assert.match(await live.textContent(),/ルナの番。/);
const cpuWrites=await f.evaluate(()=>window.turnLiveWrites);assert.ok(cpuWrites>0,'CPU handoff updates live region');
await render();assert.equal(await f.evaluate(()=>window.turnLiveWrites),cpuWrites,'same state does not reannounce');
state.shiritori.turn='you';await render();assert.match(await live.textContent(),/あなたの番。/);
assert.ok(await f.evaluate(()=>window.turnLiveWrites)>cpuWrites,'player handoff updates live region');
await f.evaluate(()=>window.turnLiveObserver.disconnect());
// Picture hints expose the same card as the visible marker without flooding live output.
const pictureHintLive=f.locator('.sh-hint-live'), pictureHintButton=f.locator('.sh-play-actions button').first();
assert.equal(await pictureHintLive.textContent(),'');
await f.evaluate(()=>{window.pictureHintWrites=0;window.pictureHintObserver=new MutationObserver(()=>window.pictureHintWrites++);window.pictureHintObserver.observe(document.querySelector('.sh-hint-live'),{childList:true,characterData:true,subtree:true});});
state.shiritori.hint=3;await render();
const hintText=await pictureHintLive.textContent();
assert.match(hintText,/左上から4番目の絵札/);assert.ok(hintText.includes(state.shiritori.cards[3].words[0]));
assert.equal(await cards.nth(3).getAttribute('data-hint'),'true');
const pictureHintWrites=await f.evaluate(()=>window.pictureHintWrites);await render();
assert.equal(await f.evaluate(()=>window.pictureHintWrites),pictureHintWrites,'same state does not reannounce picture hint');
await pictureHintButton.click();assert.equal(await pictureHintLive.textContent(),'');await render();assert.equal(await pictureHintLive.textContent(),hintText,'repeat hint reannounces');
state.shiritori.turn='cpu';await render();assert.equal(await pictureHintLive.textContent(),'','CPU turn hides hint announcement');
state.shiritori.turn='you';await render();assert.equal(await pictureHintLive.textContent(),hintText);
state.shiritori.phase='paused';await render();assert.equal(await pictureHintLive.textContent(),'');
state.shiritori.phase='playing';await render();assert.equal(await pictureHintLive.textContent(),hintText);
state.shiritori.hint=null;await render();assert.equal(await pictureHintLive.textContent(),'');
await f.evaluate(()=>window.pictureHintObserver.disconnect());
await f.evaluate(()=>{window.testClicks=0;document.querySelector('.sh-card').addEventListener('click',()=>window.testClicks++);document.addEventListener('keypress',e=>e.preventDefault());});
await cards.nth(0).focus();await p.keyboard.press('Enter');assert.equal(await f.evaluate(()=>window.testClicks),1,'Enter sends one click');
await p.keyboard.press('Space');assert.equal(await f.evaluate(()=>window.testClicks),2,'Space sends one native click');
await cards.nth(0).click();assert.equal(await f.evaluate(()=>window.testClicks),3,'pointer sends one click');
const hint=f.locator('.sh-play-actions button').first();
await f.evaluate(()=>{window.hintClicks=0;document.querySelector('.sh-play-actions button').addEventListener('click',()=>window.hintClicks++);});
await hint.focus();await p.keyboard.press('Enter');assert.equal(await f.evaluate(()=>window.hintClicks),1,'other button keeps native Enter');
await f.evaluate(()=>{const input=document.createElement('input');input.id='focus-test-input';document.getElementById('modern-app').append(input);});
await f.locator('#focus-test-input').focus();await p.keyboard.type('a');assert.equal(await f.locator('#focus-test-input').inputValue(),'a','form input retains native typing');
await cards.nth(2).focus();await p.keyboard.press('ArrowRight');assert.equal(await f.evaluate(()=>Array.from(document.querySelectorAll('.sh-card')).indexOf(document.activeElement)),3);
state.shiritori.turn='cpu';await render();assert.equal(await f.evaluate(()=>document.activeElement.tagName),'BODY');state.shiritori.turn='you';await render();assert.equal(await f.evaluate(()=>Array.from(document.querySelectorAll('.sh-card')).indexOf(document.activeElement)),3);
await p.keyboard.press('Enter');state.shiritori.cards[3].owner='you';await render();assert.equal(await f.evaluate(()=>Array.from(document.querySelectorAll('.sh-card')).indexOf(document.activeElement)),4);
await cards.nth(2).focus();await p.keyboard.press('ArrowRight');state.shiritori.turn='cpu';await render();await f.evaluate(()=>{let b=document.createElement('button');b.id='external-test';document.body.append(b);b.focus()});state.shiritori.turn='you';await render();assert.equal(await f.evaluate(()=>document.activeElement.id),'external-test');
await cards.nth(1).focus();await p.keyboard.press('ArrowRight');state.shiritori.turn='cpu';await render();await f.evaluate(()=>document.body.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true})));state.shiritori.turn='you';await render();assert.equal(await f.evaluate(()=>document.activeElement.tagName),'BODY');
state.shiritori.mode='solo';state.reduced=true;await render();await cards.nth(5).focus();await p.keyboard.press('ArrowRight');
const refillIndex=await f.evaluate(()=>Array.from(document.querySelectorAll('.sh-card')).indexOf(document.activeElement));
state.shiritori.cards[refillIndex]={id:'new-card',icon:'🍊',words:['みかん'],owner:null};await render();
assert.equal(await f.evaluate(()=>Array.from(document.querySelectorAll('.sh-card')).indexOf(document.activeElement)),refillIndex,'refill keeps focused slot in solo reduced-motion');
state.shiritori.mode='battle';state.shiritori.turn='you';await render();await cards.nth(5).focus();await p.keyboard.press('ArrowRight');
state.shiritori.turn='cpu';await render();state.shiritori.phase='paused';await render();
assert.notEqual(await f.evaluate(()=>document.activeElement.tagName),'BODY','pause takes focus');
const paused=await f.evaluate(()=>document.activeElement.textContent);state.shiritori.phase='intro';state.shiritori.turn='you';await render();
assert.notEqual(await f.evaluate(()=>document.activeElement.className),'sh-card','old game does not reclaim focus after leaving');
// A real touch held across a CPU handoff must not choose a refilled picture.
state.shiritori.phase='playing';state.shiritori.mode='battle';state.shiritori.turn='you';state.shiritori.deal_id=9;
state.shiritori.cards[0]={id:'apple',icon:'🍎',words:['りんご'],owner:null};await render();
await f.evaluate(()=>document.documentElement.setAttribute('data-modern-commands','[]'));
const cdp=await p.context().newCDPSession(p);await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:2});
const touchAt=async (index,type,id)=>{const r=await cards.nth(index).boundingBox();await cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'||type==='touchCancel'?[]:[{x:r.x+r.width/2,y:r.y+r.height/2,id}]});};
const readCommands=()=>f.evaluate(()=>JSON.parse(document.documentElement.getAttribute('data-modern-commands')||'[]'));
await touchAt(0,'touchStart',10);state.shiritori.turn='cpu';await render();
state.shiritori.cards[0]={id:'bird',icon:'🐦',words:['とり'],owner:null};await render();
state.shiritori.turn='you';await render();await touchAt(0,'touchEnd',10);await p.waitForTimeout(60);
assert.equal((await readCommands()).filter(x=>x.action==='sh_card').length,0,'held touch cannot choose CPU-refilled picture');
await touchAt(0,'touchStart',11);await touchAt(0,'touchEnd',11);await p.waitForTimeout(60);
let pointerCommands=(await readCommands()).filter(x=>x.action==='sh_card');assert.equal(pointerCommands.length,1,'ordinary touch works');assert.equal(pointerCommands[0].card_id,'bird');
await touchAt(1,'touchStart',12);await touchAt(1,'touchCancel',12);await p.waitForTimeout(60);
assert.equal((await readCommands()).filter(x=>x.action==='sh_card').length,1,'touchcancel does not activate');
await cards.nth(1).focus();await p.keyboard.press('Enter');
pointerCommands=(await readCommands()).filter(x=>x.action==='sh_card');assert.equal(pointerCommands.length,2,'keyboard remains available');
await cdp.detach();
// The actual UI stops keydown bubbling before it reaches document.  Audio
// resume must run in capture without cancelling Tab or Enter's default action.
const audioPage=await browser.newPage();
try {
  await audioPage.setContent('<div id="app"><button id="first">first</button><button id="second">second</button></div>');
  await audioPage.evaluate(()=>{
    window.resumeCalls=0; window.clickCalls=0;
    window.AudioContext=class {constructor(){this.sampleRate=48000;this.state='suspended';}createBuffer(){return {};}resume(){window.resumeCalls++;return Promise.resolve();}};
    document.querySelector('#app').addEventListener('keydown',e=>e.stopPropagation());
    document.querySelector('#second').addEventListener('click',()=>window.clickCalls++);
  });
  await audioPage.addScriptTag({path:'assets/audio-boot.js'});
  await audioPage.evaluate(()=>window.numberRushAudio.prepare({}));
  await audioPage.locator('#first').focus(); await audioPage.keyboard.press('Tab');
  assert.equal(await audioPage.evaluate(()=>document.activeElement.id),'second','Tab keeps native behavior');
  await audioPage.keyboard.press('Enter');
  assert.equal(await audioPage.evaluate(()=>window.clickCalls),1,'Enter keeps native activation');
  assert.equal(await audioPage.evaluate(()=>window.resumeCalls),3,'audio receives both keyboard gestures despite bubbling stop');
  await audioPage.locator('#second').click();
  assert.equal(await audioPage.evaluate(()=>window.resumeCalls),4,'pointer still resumes audio');
} finally { await audioPage.close(); }
// Small 24-slot boards used to wrap the hint over the picture or clip it.
const compact = await p.evaluate(() => snapshot('shiritori', 'solo', 'play'));
compact.shiritori.hint = 2;
for (const [width, height] of [[320, 568], [390, 844], [568, 320], [844, 390]]) {
  await p.locator('#fixture').evaluate((el, [w, h]) => {
    el.style.width = (w - 8) + 'px';
    el.style.height = (h - 8) + 'px';
  }, [width, height]);
  await f.evaluate(s => document.documentElement.dataset.modernState = JSON.stringify(s), compact);
  const hinted = f.locator('.sh-card[data-hint=true]');
  await hinted.waitFor();
  await f.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  assert.equal(await hinted.evaluate(card => {
    const label = card.querySelector('.sh-hint-label');
    const box = card.getBoundingClientRect(), rect = label.getBoundingClientRect();
    const range = new Range();
    range.selectNodeContents(label);
    return label.textContent.includes('ヒント') && range.getClientRects().length === 1 &&
      rect.width > 0 && rect.left >= box.left && rect.right <= box.right &&
      rect.top >= box.top && rect.bottom <= box.bottom && rect.height < box.height / 2 &&
      card.contains(document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2));
  }), true, 'unclipped, tappable single-line hint at ' + width + 'x' + height);
}
await cards.nth(0).focus();
const clicks = await f.evaluate(() => window.testClicks);
await p.keyboard.down('Enter');
await p.keyboard.down('Enter');
await p.keyboard.up('Enter');
assert.equal(await f.evaluate(() => window.testClicks), clicks + 1, 'holding Enter activates only once');
console.log('PASS real DOM: compact picture hints and held Enter');
console.log('PASS real DOM: CPU recovery, same-turn claimed, intentional focus, pointer cancellation, stale touch, solo refill/reduced-motion, pause/navigation');
}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1});
