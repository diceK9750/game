const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

test('the launch screen, browser titles and player URL match the game release', () => {
  const version = read('game.py').match(/^# version: (\d+\.\d+(?:\.\d+)?)$/m)[1];
  const label = 'Ver. ' + version;
  const index = read('index.html');
  const player = read('player.html');
  for (const page of [index, player]) {
    assert.ok(page.includes('<title>数字さがし＆絵しりとり ' + label + '</title>'));
  }
  const src = index.match(/src="(player\.html\?[^"]+)"/)[1].replaceAll('&amp;', '&');
  assert.equal(new URL(src, 'https://example.org/game/').searchParams.get('release'), version);
  assert.ok(player.includes('<small id="game-version">' + label + '</small>'));
});

test('fixture and production both ship the same local art and type', () => {
  for (const page of ['player.html', 'tests/layout-fixture.html']) {
    const html = read(page);
    for (const file of ['pieces.css', 'festival.css', 'festival.js']) {
      assert.ok(html.includes('assets/festival/' + file));
    }
  }
  const css = read('assets/festival/festival.css');
  for (const [,file] of css.matchAll(/url\('([^']+)'\)/g)) {
    assert.ok(fs.statSync(path.join(__dirname, '../assets/festival',file)).size > 0, file);
  }
  assert.match(css, /data-pieces='ready'/);
  assert.match(css, /prefers-reduced-motion/);
});

test('an incomplete atlas never disables the fallback and the logo loads independently', async () => {
  for (const mode of ['rejected','invalid','valid']) {
    const dataset = {};
    class Image {
      decode() {
        this.naturalWidth = mode === 'valid' ? 1728 : 100;
        this.naturalHeight = 1296;
        return mode === 'rejected' && this.src.endsWith('pieces.webp') ? Promise.reject() : Promise.resolve();
      }
    }
    const document = {currentScript:{src:'https://example.org/game/assets/festival/festival.js'},documentElement:{dataset}};
    vm.runInNewContext(read('assets/festival/festival.js'), {Image, document, URL});
    await Promise.resolve();
    assert.equal(dataset.pieces, mode === 'valid' ? 'ready' : undefined);
    assert.equal(dataset.festivalLogo, 'ready');
  }
});

test('legacy scenery is fetched once and only if the fallback scene is requested', async () => {
  const images = [];
  class Image {
    set src(value) {
      images.push(value);
      this.naturalWidth = 1536;
      this.naturalHeight = 1024;
      this.onload();
    }
  }
  let notify, state, ready, modern = 'true';
  class MutationObserver {
    constructor(callback) { notify = callback; }
    observe() {}
  }
  const elements = {};
  const document = {
    documentElement:{getAttribute:key=>key === 'data-modern-ready' ? modern : state, setAttribute:(key,value)=>{ready=value;}},
    getElementById:id=>elements[id] ??= {style:{}, dataset:{}}, addEventListener() {}, hidden:false
  };
  const window = {matchMedia:()=>({matches:false,addEventListener(){}})};
  vm.runInNewContext(read('character-layer.js'), {Image, MutationObserver, window, document});
  assert.equal(images.length,0);
  state = JSON.stringify({screen:'playing'});
  notify();
  assert.equal(images.length,0,'first frame already belongs to the modern renderer');
  modern = 'false';
  notify();
  notify();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(ready,'true');
  assert.equal(images.length,3);
  assert.equal(elements['character-layer'].hidden,false);
});
