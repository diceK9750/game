/* Two local journals. No changes to personal bests, the word book or audio. */
(() => {
  'use strict';
  const key = 'number-rush.trail.v1.';
  const names = ['りんご', 'みかん'];
  const games = ['数字さがし', '絵しりとり'];
  const natural = n => Number.isSafeInteger(n) && n >= 0;
  function result(state) {
    const sh = state.shiritori;
    const picture = state.screen === 'shiritori' && sh?.phase === 'finished';
    if (!picture && state.screen !== 'finished') return null;
    const s = picture ? sh : state, battle = (picture ? s.mode : s.kind) === 'battle';
    const total = picture ? s.total : s.max_number;
    const hits = picture ? s.you_count : battle ? s.player_points : s.completed;
    if (!natural(hits) || !natural(total) || !total || hits > total || !natural(s.mistakes)) return null;
    const won = picture ? battle ? s.winner === 'you' : s.completed === total : s.won;
    const assisted = picture ? s.hints < 3 || s.relinks < 2 : s.hint_used;
    const clean = !!won && hits > 0 && !s.mistakes && !assisted;
    const entry = {hits, total, misses:s.mistakes, won:!!won, clean, daily:!!s.daily, battle,
      day:new Date().toLocaleDateString('ja-JP'), difficulty:battle ? s.difficulty : null};
    if (picture) {
      entry.style = battle ? s.rival_style_label : '';
      entry.easy = !battle && total === 12 && s.solo_easy;
      entry.chain = s.chain?.you?.best || 0;
      entry.weak = Object.entries(s.missed_heads || {}).sort((a,b) => b[1]-a[1])[0]?.[0] || '';
      entry.hints = 3 - s.hints;
      entry.links = 2 - s.relinks;
    } else {
      entry.time = s.elapsed;
      entry.combo = s.max_streak;
      entry.random = s.mode === 'random';
      entry.slow = s.slowest;
      entry.ghost = s.ghost_time;
      entry.hint = s.hint_used;
    }
    return entry;
  }

  function journal(store, slot) {
    const empty = () => ({rounds:0, wins:0, clean:0, daily:0, rows:[]});
    let value = [empty(), empty()], raw = null, writable = false;
    function read() {
      if (!store) return;
      const text = store.getItem(key + slot);
      if (text !== null) {
        const data = JSON.parse(text);
        if (!Array.isArray(data) || data.length !== 2 || !data.every(d =>
          [d.rounds,d.wins,d.clean,d.daily].every(natural) &&
          Array.isArray(d.rows) && d.rows.length <= 40 && d.rows.every(r =>
            r && typeof r.day === 'string' && typeof r.won === 'boolean' &&
            (r.time === undefined || Number.isFinite(r.time)) &&
            Object.values(r).every(v => v == null || ['string','number','boolean'].includes(typeof v)) &&
            natural(r.hits) && natural(r.misses) && natural(r.total) && r.hits <= r.total))) return;
        value = data;
      }
      raw = text;
      writable = true;
    }
    try { read(); } catch { /* Keep inaccessible or newer records intact. */ }
    return {
      value,
      saved:() => writable,
      record(game, entry) {
        const d = value[game];
        d.rounds++;
        if (entry.won) d.wins++;
        if (entry.clean) d.clean++;
        if (entry.daily && entry.won) d.daily++;
        d.rows = [entry, ...d.rows].slice(0,40);
        if (!writable) return;
        try {
          // Don't replace a different tab's changes or a damaged store.
          if (store.getItem(key + slot) !== raw) { writable = false; return; }
          const json = JSON.stringify(value);
          store.setItem(key + slot, json);
          writable = store.getItem(key + slot) === json;
          raw = json;
        } catch { writable = false; }
      }
    };
  }

  function coaching(rows, picture) {
    if (!rows.length) return 'ひと勝負すると、ここにコツが出ます。';
    const recent = rows.slice(0,5);
    if (picture) {
      const miss = recent.find(r => r.weak);
      if (miss) return '最近まよった「' + miss.weak + '」。図鑑で別の読みも見てみよう。';
      if (recent.some(r => r.links)) return 'つなぎ直しを使ったね。次の絵まで考えてみよう。';
    } else {
      const miss = recent.find(r => r.slow && r.misses);
      if (miss) return 'ミスのあった練習で、一番時間がかかったのは「' + miss.slow + '」。次は先に場所を覚えよう。';
      if (recent.some(r => r.battle && !r.won)) return '対戦で先を越されたね。小さい範囲で速さをみがこう。';
    }
    return recent[0].clean ? '自力でノーミス！ 次は少し数を増やしてみよう。'
      : '次はミスなしで、ヒントを残せるかな？';
  }

  function summary(r, picture) {
    const level = {easy:'ゆったり',normal:'ふつう',hard:'てごわい'}[r.difficulty] || '';
    const mode = r.battle ? '対戦 ' + level : r.daily ? '日替わり' : '練習';
    const score = r.hits + '/' + r.total + (picture ? '枚' : '個');
    const run = r.easy ? ' 初級' : Number.isFinite(r.ghost) ? ' 再挑戦' : '';
    const accuracy = r.hits + r.misses ? Math.round(100*r.hits/(r.hits+r.misses)) + '%' : '未回答';
    const detail = picture ? '最大' + r.chain + '連鎖・ヒント' + r.hints + '回' + (r.battle ? ' ' + r.style : '・つなぎ直し' + r.links + '回')
      : (r.random ? 'ランダム ' : '順番 ') + r.time + '秒・最大' + r.combo + '連続' + (r.hint ? '・ヒント使用' : '');
    return [r.day + '　' + mode + run + '　' + score, detail + '　ミス' + r.misses + '回・' + accuracy];
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {journal, result, coaching, summary};
    return;
  }
  window.createTrail = bar => {
    if (!window.HTMLDialogElement?.prototype.showModal) return;
    let store, slot = 0, game = 0, recorded = false, selectionSaved = true;
    try {
      store = window.localStorage;
      const saved = store.getItem(key + 'slot');
      if (saved === '1') slot = 1;
      else if (saved !== null && saved !== '0') selectionSaved = false;
    } catch { selectionSaved = false; }
    const profiles = names.map((_,i) => journal(store, i));
    const el = (tag, text, cls) => {
      const n = document.createElement(tag);
      if (text) n.textContent = text;
      if (cls) n.className = cls;
      return n;
    };
    const button = (text, fn, cls) => {
      const b = el('button',text,cls); b.type = 'button'; b.addEventListener('click',fn);
      return b;
    };
    const dialog = el('dialog', '', 'trail-book');
    const open = button('', () => { render(); dialog.showModal(); dialog.scrollTop = 0; }, 'nr-button trail-open');
    open.hidden = true;
    open.setAttribute('aria-haspopup','dialog');
    bar.prepend(open);
    const title = el('h2','成長ノート');
    title.id = 'trail-title';
    dialog.setAttribute('aria-labelledby',title.id);
    const head = el('div','','trail-row');
    head.append(title,button('とじる',() => dialog.close()));
    const pick = el('div','','trail-row'), tabs = el('div','','trail-row');
    pick.setAttribute('role','group'); pick.setAttribute('aria-label','記録する人');
    names.forEach((name,i) => {
      const b = button(name, () => {
        slot = i;
        if (selectionSaved) {
          try { store.setItem(key+'slot',String(i)); } catch { selectionSaved = false; }
        }
        render();
      });
      const icon = el('i'); icon.dataset.piece = i ? 'orange' : 'apple'; icon.setAttribute('aria-hidden','true');
      b.prepend(icon); pick.append(b);
    });
    games.forEach((name,i) => tabs.append(button(name, () => { game = i; render(); })));
    const body = el('div'); body.setAttribute('aria-live','polite');
    dialog.append(head,pick,el('p','成績は人ごとに記録。図鑑・ベスト・設定は共通です。'),tabs,body);
    document.body.append(dialog);
    for (const event of ['keydown','keyup','keypress']) {
      dialog.addEventListener(event,e => e.stopPropagation());
    }
    function label() {
      open.textContent = names[slot] + 'の記録' + (profiles[slot].saved() && selectionSaved ? '' : ' ※');
    }
    function render() {
      label();
      [pick,tabs].forEach((group,i) => Array.from(group.children).forEach((btn,j) =>
        btn.setAttribute('aria-pressed',String(j === (i ? game : slot)))));
      const profile = profiles[slot], d = profile.value[game];
      body.replaceChildren();
      if (!profile.saved() || !selectionSaved) body.append(el('p','※ 保存できない項目は、この画面を閉じて再読み込みすると消えます。','trail-warning'));
      const count = game ? '完走・勝利' : 'クリア・勝利';
      body.append(el('h3',d.rounds + '局　' + count + ' ' + d.wins + '回'));
      const badges = el('div','','trail-badges');
      for (const [earned, name] of [[d.wins,'初成功'],[d.clean,'自力ノーミス'],[d.daily,'日替わり成功']]) {
        const item = el('span',(earned ? '★ ' : '☆ ') + name);
        item.dataset.earned = String(!!earned); badges.append(item);
      }
      body.append(badges,el('p',coaching(d.rows,game),'trail-tip'));
      if (d.rows.length) {
        const hits = d.rows.reduce((a,r) => a + r.hits,0);
        const attempts = d.rows.reduce((a,r) => a + r.hits + r.misses,0);
        body.append(el('h3','直近' + d.rows.length + '局　正答率 ' + (attempts ? Math.round(hits * 100 / attempts) + '%' : '未回答')));
        for (const row of d.rows) {
          const [line,note] = summary(row,game);
          const item = el('div','','trail-entry');
          item.append(el('strong',line),el('p',note));
          body.append(item);
        }
      }
    }
    label();
    return {update(state) {
      open.hidden = state.screen !== 'home';
      if (open.hidden && dialog.open) dialog.close();
      if (state.screen === 'playing' || state.shiritori?.phase === 'playing') recorded = false;
      if (recorded) return;
      const entry = result(state);
      if (!entry) return;
      recorded = true;
      game = Number(state.screen === 'shiritori');
      profiles[slot].record(game,entry);
      label();
    }};
  };
})();
