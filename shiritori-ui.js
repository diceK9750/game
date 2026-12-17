/* Mobile-first view only; Python owns cards, stock, timers, and decisions. */
(function () {
  'use strict';

  // Grid arrow math for .sh-card boards (variable column count). Mirrors
  // modern-ui nextCell/nextPlayable so keyboard users are not Tab-only.
  function nextShCell(index, key, cols, count) {
    if (!count) return index;
    cols = Math.max(1, cols | 0);
    const row = Math.floor(index / cols), col = index % cols;
    const rows = Math.ceil(count / cols);
    if (key === 'ArrowRight' || key === 'ArrowLeft') {
      const rowStart = row * cols;
      const rowCount = Math.min(cols, count - rowStart);
      if (rowCount <= 0) return index;
      const delta = key === 'ArrowRight' ? 1 : rowCount - 1;
      return rowStart + (col + delta) % rowCount;
    }
    if (key === 'ArrowDown' || key === 'ArrowUp') {
      const step = key === 'ArrowDown' ? 1 : rows - 1;
      for (let n = 1; n <= rows; n++) {
        const nextRow = (row + step * n) % rows;
        const rowStart = nextRow * cols;
        const rowCount = Math.min(cols, count - rowStart);
        if (rowCount <= 0) continue;
        return rowStart + Math.min(col, rowCount - 1);
      }
    }
    return index;
  }
  function nextPlayableShCard(available, index, key, cols) {
    const count = available.length;
    if (!count) return -1;
    let next = nextShCell(Math.max(0, Math.min(index, count - 1)), key, cols, count);
    for (let n = 0; n < count; n++) {
      if (available[next]) return next;
      next = nextShCell(next, key, cols, count);
    }
    return available.findIndex(Boolean);
  }
  if (typeof module !== 'undefined') module.exports = {nextShCell, nextPlayableShCard};
  if (typeof window === 'undefined') return;
  window.createShiritoriView = function ({section, E, add, button, portrait, command, settingsControls, onNavigationChange = () => {}}) {
    const page = section('shiritori', 'sh-page');
    const intro = E('div', 'nr-ready sh-ready');
    const hero = E('div', 'nr-intro');
    const heroRin = portrait('rin', 'RIN / あなた'), heroRival = portrait('koh', 'LUNA / ライバル');
    const heroVersus = E('span', 'nr-versus', 'VS');
    add(hero, E('span', 'nr-eyebrow', 'PICTURE WORD CHALLENGE'), E('h1', '', '絵を見つけて、つなごう。'),
      E('p', 'nr-intro-copy', 'お題の文字につながる絵をタップ。読み方は自動で選択。\nどの枚数でも、全札をつなげられる配置でスタート！'),
      add(E('div', 'nr-hero-cast'), heroRin.wrap, heroVersus, heroRival.wrap));
    const setup = E('div', 'nr-setup nr-surface sh-ready-settings');
    const modeButtons = [button('CPUと対戦', 'sh_mode', 'battle'), button('ひとりで練習', 'sh_mode', 'solo')];
    const modeGroup = add(E('div', 'nr-segment sh-actions sh-modes'), ...modeButtons);
    const modeHint = E('p', 'sh-setting-note');
    const counts = [12,24,36,48];
    const countButtons = counts.map(n => button(`${n}枚`, 'sh_total', n));
    const countGroup = add(E('div', 'nr-segment sh-actions sh-counts'), ...countButtons);
    const countHint = E('p', 'sh-setting-note');
    const levels = E('div', 'sh-level-settings');
    const levelButtons = [['easy','ゆったり'],['normal','ふつう'],['hard','てごわい']].map(([v,label]) => button(label, 'sh_difficulty', v));
    const limit = E('p', 'sh-setting-note');
    add(levels, E('h2', 'nr-field-label', 'ライバルの強さ'), add(E('div', 'nr-segment sh-actions sh-levels'), ...levelButtons), limit);
    const styles = E('div', 'sh-style-settings');
    const styleValues = ['chain', 'speed', 'counter'];
    const styleButtons = [['chain','連鎖型'],['speed','速攻型'],['counter','反撃型']].map(([v,label]) => button(label, 'sh_rival_style', v));
    const styleHint = E('p', 'sh-setting-note');
    add(styles, E('h2', 'nr-field-label', 'ライバル戦術'), add(E('div', 'nr-segment sh-actions sh-styles'), ...styleButtons), styleHint);
    // Named so update can swap kind-aware help (solo must not invent 相手/CPU/両者; parity numbers #90/#94/#95).
    const guideMode = E('p', '', '対戦では正解後も連鎖ゲージが残る間は同じ側が続けて回答。ゲージが切れると相手の番です。全札完走・読み詰みは取得枚数で勝敗を決定。回答期限切れは敗北です。');
    const guideBoard = E('p', '', '画面は最大24枚。36・48枚では使った場所に新しい札が登場。開始時には必ず全札をつなぐルートがあります。途中の選び方によっては行き詰まるため、ヒントも活用しよう。山札の補充条件は両者共通です。');
    const guideChain = E('p', '', '正解後、連鎖ゲージがなくなる前に次も正解すると自動で連鎖！猶予は4.5秒から徐々に短くなり、最短1.2秒。ミスで終了します。CPUも同じ条件で連鎖します。連鎖型は連続回答、速攻型は速さを重視。反撃型はあなたの4連鎖後、次のCPUターンだけ強化されます。');
    function example(id, icon, word) {
      const art = E('span', '', icon);
      art.dataset.piece = id;
      art.setAttribute('aria-hidden', 'true');
      return add(E('strong'), art, E('span', '', word));
    }
    const guide = add(E('details', 'sh-guide'), E('summary', '', '遊び方・読み方のルール'),
      add(E('div', 'festival-example'), example('apple', '🍎', 'りんご'), E('span', '', '→'),
        example('gorilla', '🦍', 'ごりら'), E('span', '', '→'), example('trumpet', '🎺', 'らっぱ')),
      E('p', '', '絵をタップで自動回答。各絵に頭文字の違う読みが3種類以上！ りんごなら「くだもの」などの連想語も。「ん」終わりは自動で除外。'),
      guideMode, guideBoard,
      E('p', '', 'ヒントは3回。小さい文字は大きく（ちゃ→や）、長音は直前の文字（ぎたー→た）。濁点は区別。札とことばの再使用はできません。'),
      guideChain);
    const start = button('はじめる', 'sh_start', undefined, 'nr-primary');
    const daily = button('日替わり', 'sh_daily', undefined, 'trail-daily');
    const openings = [button('初級', 'sh_solo_easy', true), button('ふつう', 'sh_solo_easy', false)];
    const soloChoice = add(E('div', 'trail-opening'),
      E('h2', 'nr-field-label', 'はじめの一手'),
      add(E('div', 'sh-actions'), ...openings),
      E('p', 'sh-setting-note', '初級は最初の一手を選びやすく。'));
    const startGroup = add(E('div', 'sh-actions sh-start-actions'), start, daily);
    add(setup, E('div', 'nr-setup-heading', '絵しりとりのチャレンジ'),
      add(E('div', 'sh-config sh-mode-settings'), E('h2', 'nr-field-label', '遊び方'), modeGroup, modeHint,
        E('h2', 'nr-field-label', '絵の総枚数'), countGroup, countHint),
      add(E('div', 'sh-config sh-rival-settings'), levels, styles, soloChoice),
      startGroup);
    add(intro, hero, setup);
    if (settingsControls) setup.append(settingsControls());
    const stage = E('div', 'sh-stage');
    stage.dataset.gameLayout = 'true';
    const rin = portrait('rin', 'RIN / あなた'), koh = portrait('koh', 'LUNA / CPU');
    const hud = E('div', 'sh-hud nr-surface');
    const prompt = E('strong', 'sh-prompt'), turn = E('span'), clock = E('strong', 'sh-clock');
    const taskWrap = add(E('div', 'sh-task'), turn, prompt);
    add(hud, taskWrap, clock);
    // Required-kana change cue: pulse HUD when 「required」 flips so players notice the new start.
    // Full motion uses CSS animationend (no timer APIs); reduced keeps static until next change / leave live.
    taskWrap.dataset.cue = 'false';
    taskWrap.dataset.pulse = '0';
    let prevRequiredKey = null;
    function clearRequiredCue() {
      taskWrap.dataset.cue = 'false';
    }
    function flashRequiredCue() {
      taskWrap.dataset.cue = 'true';
      taskWrap.dataset.pulse = taskWrap.dataset.pulse === '0' ? '1' : '0';
    }
    taskWrap.addEventListener('animationend', (event) => {
      if (event.target !== taskWrap) return;
      clearRequiredCue();
    });
    // Visual status strip stays non-live (#98 parity); polite sr-only region announces miss guidance.
    const status = E('p', 'sh-status');
    const statusLive = E('div', 'nr-sr-only');
    statusLive.setAttribute('role', 'status');
    statusLive.setAttribute('aria-live', 'polite');
    statusLive.setAttribute('aria-atomic', 'true');
    const counterLive = E('div', 'nr-sr-only');
    counterLive.setAttribute('role', 'status');
    counterLive.setAttribute('aria-live', 'polite');
    counterLive.setAttribute('aria-atomic', 'true');
    const dictionarySaveLive = E('div', 'nr-sr-only');
    dictionarySaveLive.setAttribute('role', 'status');
    dictionarySaveLive.setAttribute('aria-live', 'polite');
    dictionarySaveLive.setAttribute('aria-atomic', 'true');
    const hintLive = E('div', 'nr-sr-only sh-hint-live');
    hintLive.setAttribute('role', 'status');
    hintLive.setAttribute('aria-live', 'polite');
    hintLive.setAttribute('aria-atomic', 'true');
    let hintAnnouncement = '';
    const stock = E('span', 'sh-stock'), completed = E('span');
    const board = E('div', 'sh-board'); board.setAttribute('role', 'group'); board.setAttribute('aria-label', 'しりとりの絵札');
    const boardSpace = add(E('div', 'sh-board-space'), board);
    boardSpace.dataset.boardSpace = 'true';
    // Read the same container-selected columns as the rendered cards. Reading
    // at input time also covers rotation between two engine snapshots.
    const renderedColumns = () => Number(window.getComputedStyle?.(board).getPropertyValue('--board-cols')) || boardCols;
    // A held pointer belongs to the picture and turn where it went down, not
    // a different picture that may be refilled before the native click fires.
    let interactionEpoch = 0;
    const pointerOwners = new Map();
    // A release outside its original button cannot validate a later click.
    document.addEventListener?.('pointerup', event => {
      const owner = pointerOwners.get(event.pointerId);
      if (owner && !owner.card.contains(event.target)) {
        owner.cancel(event.pointerId); pointerOwners.delete(event.pointerId);
      }
    }, true);
    document.addEventListener?.('pointercancel', event => {
      const owner = pointerOwners.get(event.pointerId);
      if (owner) { owner.cancel(event.pointerId); pointerOwners.delete(event.pointerId); }
    }, true);
    const slots = Array.from({length:24}, (_, i) => {
      const card = E('button', 'nr-button sh-card'); card.type = 'button';
      const presses = new Map(); let released = null;
      const cancelPress = id => { presses.delete(id); released = {pointerId:id, invalid:true}; };
      card.addEventListener('pointerdown', event => {
        pointerOwners.get(event.pointerId)?.cancel(event.pointerId);
        released = null;
        presses.set(event.pointerId, {pointerId:event.pointerId, type:event.pointerType, epoch:interactionEpoch,
          id:latest?.cards?.[i]?.id, deal:latest?.deal_id});
        pointerOwners.set(event.pointerId, {card, cancel:cancelPress});
      });
      card.addEventListener('pointerup', event => {
        const press = presses.get(event.pointerId);
        released = press ? {...press, ended:true, time:event.timeStamp, x:event.clientX, y:event.clientY} : {pointerId:event.pointerId, invalid:true};
        presses.delete(event.pointerId); pointerOwners.delete(event.pointerId);
      });
      card.addEventListener('pointercancel', event => {
        cancelPress(event.pointerId); pointerOwners.delete(event.pointerId);
      });
      card.addEventListener('click', event => {
        // Keyboard and assistive clicks commonly have detail=0. Preserve
        // those, plus genuinely untracked assistive clicks, without guessing.
        if (event.detail) {
          const knownId = Number.isInteger(event.pointerId) && event.pointerId >= 0;
          // WebKit can follow touch pointerup with a mouse click using a new ID.
          // Match only a trusted, nearby release on this button. The original
          // turn, deal and card identity are still checked below.
          const touchClick = event.isTrusted && event.pointerType === 'mouse' &&
            released?.type === 'touch' && !presses.size &&
            event.timeStamp >= released.time && event.timeStamp - released.time < 500 &&
            Math.hypot(event.clientX - released.x, event.clientY - released.y) <= 4;
          const releasedHere = released && (!knownId || released.pointerId === event.pointerId || touchClick);
          const activePress = knownId ? presses.get(event.pointerId) :
            presses.size === 1 ? presses.values().next().value : null;
          const tracked = releasedHere ? released : activePress;
          const evidence = released || presses.size;
          released = null;
          if ((evidence && !tracked) || (tracked && (!tracked.ended || tracked.invalid ||
              tracked.epoch !== interactionEpoch || tracked.id !== latest?.cards?.[i]?.id ||
              tracked.deal !== latest?.deal_id))) return;
        }
        command('sh_card', i);
      });
      const icon = E('span', 'sh-icon'), mark = E('small'); icon.setAttribute('aria-hidden', 'true');
      const hintLabel = E('span', 'sh-hint-label', 'ヒント'); hintLabel.hidden = true; hintLabel.setAttribute('aria-hidden', 'true');
      add(card, icon, mark, hintLabel); board.append(card); return {card, icon, mark, hintLabel, identity:null};
    });
    const hint = button('ヒント', () => {
      // Explicitly repeating the same paid hint should announce it again.
      if (latest?.phase === 'playing' && latest.turn === 'you' && !hint.disabled && Number.isInteger(latest.hint)) {
        hintAnnouncement = '';
        hintLive.textContent = '';
      }
      return 'sh_hint';
    });
    const timedChain = window.createTimedChainView?.({E, add, portraits:[rin,koh]});
    const relink = button('つなぎ直す', 'sh_relink', undefined, 'nr-primary');
    const toolbar = add(E('div', 'sh-actions sh-play-actions'), hint, relink);
    // Debug is an optional local preference, not an access control mechanism.
    let debugSupport = null, debugEnabled = false;
    function setDebugEnabled(enabled, save = true) {
      debugEnabled = !!enabled;
      if (save) {
        try {
          if (debugEnabled) window.localStorage?.setItem('number-rush.debug', '1');
          else window.localStorage?.removeItem('number-rush.debug');
        } catch { /* Keep this session usable even if storage is unavailable. */ }
      }
      if (debugEnabled && !debugSupport) {
        debugSupport = button('DEBUG 完走サポート', () => {
          command('sh_debug_mode', true);
          return 'sh_debug_hint';
        });
        toolbar.append(debugSupport);
      }
      if (debugSupport) debugSupport.hidden = !debugEnabled;
      if (save && !debugEnabled) command('sh_debug_mode', false);
      return debugEnabled;
    }
    try { debugEnabled = window.localStorage?.getItem('number-rush.debug') === '1'; }
    catch { /* Storage may be unavailable; normal play is unaffected. */ }
    if (debugEnabled) setDebugEnabled(true, false);
    const arena = add(E('div', 'sh-arena'), rin.wrap, boardSpace, koh.wrap);
    const rivalBadge = E('span', 'sh-rival-badge');
    rivalBadge.setAttribute('aria-hidden', 'true');
    koh.wrap.append(rivalBadge);
    arena.dataset.arena = 'true';
    const information = add(E('div', 'game-information'), hud, add(E('div', 'sh-progress'), completed, stock), status);
    const auxiliary = add(E('div', 'game-auxiliary'), toolbar);
    if (timedChain) auxiliary.append(timedChain.root);
    add(stage, add(E('div', 'game-hud'), information, auxiliary), arena);
    const pause = E('div', 'sh-intro nr-dialog nr-surface');
    const endSolo = button('ここまでの結果を見る', 'sh_end');
    const pauseResume = button('プレイを続ける', 'sh_resume', undefined, 'nr-primary');
    // Named so update can swap kind-aware pause (solo must not invent ライバル/CPU; parity numbers #90).
    const pauseCopy = E('p', '', '札を隠して休憩中。ライバルも止まっています。設定変更・ゲーム選択へ戻ると現在のプレイは終了します。');
    add(pause, E('h1', '', 'ひと休みしよう'), pauseCopy,
      add(E('div', 'nr-dialog-actions'), pauseResume),
      add(E('div', 'nr-pause-extras'), button('新しい配置でやり直す', () => { restartRequested='sh_restart'; return 'sh_pause'; }), button('モード選択へ', () => { restartRequested='sh_setup'; return 'sh_pause'; })), endSolo);
    if (settingsControls) pause.append(settingsControls());
    const result = E('div', 'sh-intro sh-result nr-surface');
    const perfectFx = E('div', 'sh-perfect-fx');
    perfectFx.setAttribute('aria-hidden', 'true');
    const confetti = E('div', 'sh-perfect-confetti');
    for (let i = 0; i < 18; i++) {
      const piece = E('i'); piece.style.cssText = `--piece-left:${8 + i * 4.6}%;--piece-delay:${i * 35}ms`; confetti.append(piece);
    }
    perfectFx.append(confetti);
    const resultTitle = E('h1'), reason = E('p');
    // Primary score (shared .nr-result-score) vs quieter secondary stats (#73 hierarchy).
    // Secondary is packed .nr-stat cells (numbers #76 parity) + muted chain wrap.
    const resultScore = E('strong', 'nr-result-score');
    const resultSecondary = E('div', 'sh-result-secondary');
    const resultMiss = E('strong'), resultHint = E('strong'), resultThird = E('strong');
    const secondaryThirdLabel = E('span', '', 'つなぎ直し');
    function shStat(label, value) {
      if (typeof label === 'string') return add(E('div', 'nr-stat'), E('span', '', label), value);
      return add(E('div', 'nr-stat'), label, value);
    }
    add(resultSecondary,
      shStat('ミス', resultMiss),
      shStat('ヒント', resultHint),
      shStat(secondaryThirdLabel, resultThird),
      E('p', 'nr-muted'));
    const chainSummary = resultSecondary.querySelector('.nr-muted');
    const resultRin = portrait('rin', 'RIN'), resultKoh = portrait('koh', 'LUNA');
    const log = E('ol', 'sh-log');
    const resultRetry = button('もう一度遊ぶ', 'sh_start', undefined, 'nr-primary');
    const resultSetup = button('モード選択', 'sh_setup', undefined, 'nr-secondary');
    add(result, perfectFx, resultTitle, add(E('div', 'sh-result-cast'), resultRin.wrap, resultScore, resultKoh.wrap), reason, resultSecondary,
      add(E('div', 'nr-result-actions'), resultRetry, resultSetup),
      add(E('details', 'sh-result-history'), E('summary', '', 'ことばと別の読み方を振り返る'), log));
    add(page, statusLive, counterLive, dictionarySaveLive, hintLive, intro, stage, pause, result);
    let lastPhase = '', historyKey = '', latest = null, helpOpen=false, restartRequested=false, keyboardCard = 0, boardCols = 4;
    // Remember keyboard ownership before a card becomes disabled. A pointer,
    // explicit focus change, window blur, or leaving play cancels recovery.
    let keyboardInput = false, pendingCardFocus = null;
    document.addEventListener?.('keydown', () => { keyboardInput = true; }, true);
    document.addEventListener?.('pointerdown', () => { keyboardInput = false; pendingCardFocus = null; }, true);
    document.addEventListener?.('focusin', event => {
      if (pendingCardFocus !== null && event.target !== document.body &&
          event.target !== document.documentElement && !slots.some(item => item.card === event.target)) pendingCardFocus = null;
    }, true);
    window.addEventListener?.('blur', () => { pendingCardFocus = null; });
    document.addEventListener?.('visibilitychange', () => { if (document.hidden) pendingCardFocus = null; });
    let announcement = '', announcedCounterEvent = 0, hadLiveDictionaryWarning = false;
    const helpPage=E('div','sh-intro nr-help-card nr-surface');
    const closeHelp=E('button','nr-button nr-primary','戻る'); closeHelp.type='button';
    let helpInvoker = null;
    closeHelp.addEventListener('click',()=>{
      helpOpen=false; helpPage.hidden=true; intro.hidden=false; onNavigationChange();
      const invoker = helpInvoker; helpInvoker = null;
      if (invoker && invoker.isConnected !== false && !invoker.disabled && !invoker.closest('[hidden]')) {
        invoker.focus({preventScroll:true});
      }
      if (document.activeElement !== invoker) {
        // The intro heading is hidden in compact layouts; use a visible setup control.
        const fallback = modeButtons.find(item => !item.disabled && !item.closest('[hidden]') &&
          (!item.getClientRects || item.getClientRects().length));
        fallback?.focus({preventScroll:true});
      }
    });
    guide.open=true;
    add(helpPage,E('span','nr-eyebrow','HOW TO PLAY'),E('h1','','遊び方'),guide,closeHelp);
    const restartPage=E('div','sh-intro nr-dialog nr-surface');
    const cancelRestart=E('button','nr-button nr-secondary','キャンセル'); cancelRestart.type='button';
    cancelRestart.addEventListener('click',()=>{restartRequested=false; command('sh_resume');});
    const confirmTitle=E('h1','','やり直しますか？'), confirmCopy=E('p');
    const confirmAction=button('やり直す',()=>restartRequested || 'sh_restart',undefined,'nr-primary');
    add(restartPage,confirmTitle,confirmCopy,add(E('div','nr-dialog-actions'),confirmAction,cancelRestart));
    helpPage.hidden=restartPage.hidden=true; page.append(helpPage,restartPage);
    let dictionaryOpen = false, catalogLoaded = false, discoveryHistory = '', newFind = '';
    const dictionary = window.createShiritoriDictionary?.({E, add, onClose() {
      dictionaryOpen=false; intro.hidden=latest?.phase!=='intro'; result.hidden=latest?.phase!=='finished';
      onNavigationChange();
      (latest?.phase==='finished'?dictResult:dictIntro).focus();
    }});
    function dictionaryButton() {
      const b=E('button','nr-button sh-dict-open','読み方ずかん'); b.type='button';
      b.addEventListener('click',()=>{
        if (!dictionary || !['intro','finished'].includes(latest?.phase)) return;
        dictionaryOpen=true; intro.hidden=result.hidden=true; dictionary.open(); page.scrollTop=0;
        onNavigationChange();
      });
      return b;
    }
    const dictIntro=dictionaryButton(), dictResult=dictionaryButton();
    const discovery=E('p','sh-discovery'); discovery.setAttribute('role','status');
    if (dictionary) { setup.append(dictIntro); result.append(dictResult); page.append(dictionary.page); }
    result.append(discovery);
    const poseFrames = {idle:'0% 0%',celebrate:'50% 0%',victory:'100% 0%',hurt:'0% 100%',frustrated:'50% 100%',defeat:'100% 100%'};
    function pose(p, name) {
      p.image.style.backgroundPosition = poseFrames[name] || poseFrames.idle;
      p.image.dataset.pose = name;
    }
    function pressed(buttons, values, value) { buttons.forEach((b,i) => b.setAttribute('aria-pressed', String(values[i] === value))); }
    // Visible buttons inside an open overlay only (#46 / numbers #45 parity).
    function dialogTabStops(root) {
      const stops = [];
      (function visit(node) {
        if (!node || node.hidden) return;
        if (node.tagName === 'BUTTON' && !node.disabled) stops.push(node);
        const kids = node.children || [];
        for (let i = 0; i < kids.length; i++) visit(kids[i]);
      })(root);
      return stops;
    }
    function activeOverlayRoot() {
      if (dictionaryOpen && dictionary && !dictionary.page.hidden) return dictionary.page;
      if (helpOpen && !helpPage.hidden) return helpPage;
      if (!restartPage.hidden) return restartPage;
      if (latest?.phase === 'paused' && !pause.hidden) return pause;
      return null;
    }
    // Finished result Tab ring (#48/#58): もう一度遊ぶ / モード選択 / history
    // <summary> / 読み方ずかん. Header ♪ chrome stays outside (reclaim via
    // modern-ui). Overlays (#46) win when dict/help/restart/pause are open.
    // Entry replay focus (#19) intact. History summary joins the ring so
    // keyboard users can open/close「ことばと別の読み方を振り返る」without
    // escaping the trap (pointer/touch unchanged).
    function resultTabStops() {
      if (latest?.phase !== 'finished' || dictionaryOpen || helpOpen) return [];
      const stops = [];
      (function visit(node) {
        if (!node || node.hidden) return;
        if (node.tagName === 'BUTTON' && !node.disabled) stops.push(node);
        else if (node.tagName === 'SUMMARY') stops.push(node);
        const kids = node.children || [];
        for (let i = 0; i < kids.length; i++) visit(kids[i]);
      })(result);
      return stops;
    }
    function cycleTabStops(event, stops) {
      if (!stops.length) return false;
      event.preventDefault();
      const active = document.activeElement;
      let idx = stops.indexOf(active);
      if (event.shiftKey) idx = idx <= 0 ? stops.length - 1 : idx - 1;
      else idx = (idx < 0 || idx === stops.length - 1) ? 0 : idx + 1;
      stops[idx].focus({preventScroll: true});
      return true;
    }
    // Blocked rescue Tab ring (#60 follow-up): cycle enabled play-actions only
    // (つなぎ直す; hint stays disabled). Cards stay disabled. Esc still pauses
    // (#16 family). Header ♪ / 一時停止 / やり直す stay outside (reclaim via
    // modern-ui). Entry rescue focus (#60) intact.
    function blockedTabStops() {
      if (latest?.phase !== 'blocked' || dictionaryOpen || helpOpen) return [];
      return dialogTabStops(toolbar);
    }
    function trapOverlayTab(event) {
      if (event.key !== 'Tab') return false;
      const root = activeOverlayRoot();
      if (root) return cycleTabStops(event, dialogTabStops(root));
      // Finished result when no overlay: reclaim from ♪ chrome (#48 / #19).
      if (latest?.phase === 'finished') return cycleTabStops(event, resultTabStops());
      // Blocked rescue when no overlay: reclaim from ♪ chrome onto つなぎ直す.
      if (latest?.phase === 'blocked') return cycleTabStops(event, blockedTabStops());
      // Setup is not modal. Preserve native Tab/Shift+Tab through every control,
      // including the shared header, settings and dictionary.
      return false;
    }
    page.addEventListener('keydown', event => {
      if (event.key === 'Escape') {
        // Dismiss dictionary via close()/back path (parity help Esc / numbers help #63).
        // Tab trap (#46) and entry focus on ←戻る (#44) stay intact.
        if (dictionaryOpen && dictionary) { dictionary.close(); event.preventDefault(); return; }
        if (helpOpen) { closeHelp.click(); event.preventDefault(); return; }
        if (restartRequested && latest?.phase==='paused') { cancelRestart.click(); event.preventDefault(); return; }
        if (['playing','blocked'].includes(latest?.phase)) command('sh_pause');
        return;
      }
      // Overlay Tab trap (#46) + finished result (#48 parity)
      // + blocked rescue (#60 follow-up): cycle dialog / result / rescue
      // controls only. Entry (#44 overlays / intro h1 / #19 replay / #60 rescue),
      // Esc, and play-start card focus (#35) stay unchanged.
      if (trapOverlayTab(event)) return;
      // Arrow keys move among playable .sh-card buttons (parity with number-rush nextPlayable).
      // Enter/Space stay native button activation; mouse/touch paths unchanged.
      if (latest?.phase === 'playing' && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) {
        event.preventDefault();
        const cards = slots.map(item => item.card);
        const visible = Math.min(cards.length, latest.cards?.length || cards.filter(c => !c.hidden).length);
        const available = cards.slice(0, visible).map(c => !c.disabled && !c.hidden);
        const focused = cards.findIndex(c => c === document.activeElement);
        const next = nextPlayableShCard(available, focused >= 0 ? focused : keyboardCard, event.key, renderedColumns());
        if (next >= 0) { keyboardCard = next; cards[next].focus({preventScroll: true}); }
        return;
      }
      if (latest?.phase === 'finished' && (event.key === 'Enter' || event.key === ' ') && !event.repeat) {
        // Match number-rush #17: primary replay path; keep mode/dict/header and
        // history <summary> (native details toggle) on native activation.
        const active = document.activeElement;
        const onVisibleButton = active?.tagName === 'BUTTON' && page.contains(active) && !active.closest('[hidden]');
        const onHistorySummary = active?.tagName === 'SUMMARY' && page.contains(active) && !active.closest('[hidden]');
        if (!onVisibleButton && !onHistorySummary) { event.preventDefault(); command('sh_start'); }
      }
    });
    return {page, isOverlayOpen:()=>dictionaryOpen || helpOpen, trapOverlayTab,
      toggleDebug() { return setDebugEnabled(!debugEnabled); },
      headerAction(action, invoker) {
        if (action==='help' && latest?.phase==='intro' && !dictionaryOpen) { helpInvoker=invoker || null; helpOpen=true; intro.hidden=true; helpPage.hidden=false; closeHelp.focus(); }
        if (action==='retry' && ['playing','blocked'].includes(latest?.phase)) { restartRequested='sh_restart'; command('sh_pause'); }
      }, update(s) {
      if (!s) return;
      const previous = latest;
      if (previous && (s.phase !== previous.phase || s.turn !== previous.turn || s.deal_id !== previous.deal_id)) interactionEpoch++;
      if (s.phase !== 'playing' || previous?.phase !== 'playing' || s.mode !== previous?.mode) pendingCardFocus = null;
      const focusedIndex = slots.findIndex(item => item.card === document.activeElement);
      if (previous?.phase === 'playing' && s.phase === 'playing' && keyboardInput && focusedIndex >= 0) {
        const nextCard = s.cards?.[focusedIndex];
        if (!nextCard || nextCard.owner || (s.mode !== 'solo' && s.turn !== 'you')) pendingCardFocus = focusedIndex;
      }
      latest = s;
      let nextDiscovery = '';
      if (dictionary) {
        if (!catalogLoaded && s.catalog?.length) { dictionary.collection.configure(s.catalog); catalogLoaded=true; }
        const earned=s.discoveries || s.history;
        const history=JSON.stringify(earned);
        if (discoveryHistory!==history) {
          discoveryHistory=history;
          for (const row of earned) if (row.owner==='you' && dictionary.collection.discover(row.id,row.word)) newFind=`ずかんに新登録：${row.word}`;
        }
        if (s.phase==='intro' && lastPhase!=='intro') newFind='';
        const c=dictionary.collection;
        dictIntro.textContent=dictResult.textContent=`読み方ずかん ${c.count} / ${c.total}`;
        nextDiscovery=s.phase==='finished' && !dictionaryOpen
          ? c.warning || (c.total&&c.count===c.total?'🏆 読み方ずかんコンプリート！':newFind) : '';
        if (dictionaryOpen) dictionary.refresh();
      }
      const solo = s.mode === 'solo', live = ['playing','blocked'].includes(s.phase);
      // Solo has no rival — help/pause must not invent 相手/CPU/両者/ライバル (parity numbers #90/#94/#95).
      guideMode.textContent = solo
        ? '一人用は時間無制限。詰まったら2回つなぎ直せます。ヒントを使って、自分のペースで最後までつなごう。'
        : '対戦では正解後も連鎖ゲージが残る間は同じ側が続けて回答。ゲージが切れると相手の番です（連鎖中の誤答でも手番交代）。通常の回答期限切れは敗北。全札完走・つながる札がない場合は取得枚数で勝敗を判定。';
      guideBoard.textContent = solo
        ? '画面は最大24枚。36・48枚では使った場所に新しい札が登場。開始時には必ず全札をつなぐルートがあります。途中の選び方によっては行き詰まるため、ヒントも活用しよう。'
        : '画面は最大24枚。36・48枚では使った場所に新しい札が登場。開始時には必ず全札をつなぐルートがあります。途中の選び方によっては行き詰まるため、ヒントも活用しよう。山札の補充条件は両者共通です。';
      guideChain.textContent = solo
        ? '正解後、連鎖ゲージがなくなる前に次も正解すると自動で連鎖！猶予は4.5秒から徐々に短くなり、最短1.2秒。ミスで終了します。'
        : '正解後、連鎖ゲージがなくなる前に次も正解すると自動で連鎖！猶予は4.5秒から徐々に短くなり、最短1.2秒。連鎖中に誤答すると連鎖が終わり相手の番へ交代します。CPUも同じ条件で連鎖します。連鎖型は連続回答、速攻型は速さを重視。反撃型はあなたの4連鎖後、次のCPUターンだけ強化されます。';
      pauseCopy.textContent = solo
        ? '札を隠して休憩中。設定変更・ゲーム選択へ戻ると現在のプレイは終了します。'
        : '札を隠して休憩中。ライバルも止まっています。設定変更・ゲーム選択へ戻ると現在のプレイは終了します。';
      page.dataset.layout = dictionaryOpen || helpOpen ? 'document' : live ? 'play' :
        s.phase === 'intro' ? 'setup' : s.phase === 'finished' ? 'result' : 'dialog';
      intro.hidden = s.phase !== 'intro'; stage.hidden = !live;
      pause.hidden = s.phase !== 'paused'; result.hidden = s.phase !== 'finished';
      if (s.phase!=='intro') helpOpen=false;
      if (!['paused','playing','blocked'].includes(s.phase) || (lastPhase==='paused' && s.phase!=='paused')) restartRequested=false;
      helpPage.hidden=!helpOpen;
      const wasConfirmHidden=restartPage.hidden;
      restartPage.hidden=!(restartRequested && s.phase==='paused');
      confirmTitle.textContent=restartRequested==='sh_setup'?'モード選択に戻りますか？':'やり直しますか？';
      confirmCopy.textContent=restartRequested==='sh_setup'?'現在のプレイを終了します。':'現在のプレイを終了し、新しい配置で始めます。';
      confirmAction.textContent=restartRequested==='sh_setup'?'戻る':'やり直す';
      // Restart confirm entry: land on affirmative primary (やり直す/戻る), parity with numbers #43.
      if (wasConfirmHidden && !restartPage.hidden) confirmAction.focus({preventScroll: true});
      if (!restartPage.hidden) pause.hidden=true;
      if (dictionaryOpen || helpOpen) intro.hidden=result.hidden=true;
      // Announce when the result is visible, then only on actual changes.
      if (discovery.textContent !== nextDiscovery) discovery.textContent=nextDiscovery;
      pressed(modeButtons, ['battle','solo'], s.mode); pressed(countButtons, counts, s.total); pressed(levelButtons, ['easy','normal','hard'], s.difficulty);
      pressed(styleButtons, styleValues, s.rival_style || 'chain');
      modeHint.textContent = solo ? '時間無制限。自分のペースで最後までつなごう。' : '正解後は連鎖ゲージが切れるまで同じ側が続けて回答！';
      countHint.textContent = s.total > 24 ? `画面24枚＋山札${s.total - 24}枚。使った場所に補充。` : `${s.total}枚を並べてスタート。補充なし。`;
      daily.hidden = !solo || typeof s.solo_easy !== 'boolean';
      soloChoice.hidden = daily.hidden || s.total !== 12;
      pressed(openings, [true, false], s.solo_easy);
      if (solo && !daily.hidden) {
        guideMode.textContent += ' 日替わりは同じ日・枚数・難しさで同じ並び。';
      }
      levels.hidden = solo;
      styles.hidden = solo;
      limit.textContent = `通常の回答期限${s.limit}秒。誤答は−3秒。`;
      styleHint.textContent = {chain:'連続回答を狙うバランス型', speed:'回答が速い。連鎖はやや控えめ', counter:'4連鎖後の次のCPUターンで反撃'}[s.rival_style] || '連続回答を狙うバランス型';
      start.textContent = solo ? '一人でスタート' : '対戦スタート';
      const mine = s.turn === 'you';
      // Use reading-order card numbers: responsive columns can change on rotation.
      const hintedCard = s.phase === 'playing' && mine && Number.isInteger(s.hint) &&
        s.hint >= 0 && s.hint < slots.length ? s.cards?.[s.hint] : null;
      const hintName = !hintedCard?.owner && typeof hintedCard?.words?.[0] === 'string' ? hintedCard.words[0] : '';
      const nextHintAnnouncement = hintName ? `ヒントは左上から${s.hint + 1}番目の絵札、${hintName}です。` : '';
      if (nextHintAnnouncement !== hintAnnouncement) {
        hintAnnouncement = nextHintAnnouncement;
        hintLive.textContent = hintAnnouncement;
      }
      turn.textContent = solo ? '一人でじっくり' : s.combo_active ? mine ? 'あなたの連鎖中！' : 'ルナの連鎖中…' : mine ? 'あなたの番' : 'ルナが考えています…';
      prompt.textContent = `${s.last_word} →「${s.required}」`;
      const requiredKey = String(s.required ?? '');
      if (live) {
        if (prevRequiredKey !== requiredKey) {
          // First enter live or required change — visual cue.
          flashRequiredCue();
          prevRequiredKey = requiredKey;
        }
      } else {
        if (prevRequiredKey !== null || taskWrap.dataset.cue === 'true') clearRequiredCue();
        prevRequiredKey = null;
      }
      clock.textContent = solo ? '時間無制限' : s.combo_active ? `連鎖 ${s.combo_remaining.toFixed(1)}秒` : mine ? `${s.remaining.toFixed(1)} 秒` : '…';
      clock.dataset.urgent = String(!solo && mine && (s.combo_active ? s.combo_remaining < 1.5 : s.remaining < 5));
      // A failed dictionary write must be visible before a player leaves the game.
      const liveDictionaryWarning = Boolean(live && dictionary?.collection.warning);
      status.dataset.saveWarning = String(liveDictionaryWarning);
      status.textContent = liveDictionaryWarning ? '⚠ 図鑑を保存できません' : s.message + (newFind ? ` · ${newFind}` : '');
      if (liveDictionaryWarning !== hadLiveDictionaryWarning) {
        dictionarySaveLive.textContent = liveDictionaryWarning
          ? '図鑑を保存できません。保存されていない発見は、ページを閉じると失われます。'
          : live ? '図鑑の保存が復旧しました。' : '';
        hadLiveDictionaryWarning = liveDictionaryWarning;
      }
      // Durable miss guidance feeds polite live region so SR hear「ちがう絵」even when
      // short-landscape .sh-status ellipsizes; visual strip + #65 outline stay non-live (#98).
      const missGuidance = live && s.miss_card != null
        ? (!solo && !mine ? 'ちがう絵！' : 'ちがう絵！お題を確認して、すぐ押し直そう。')
        : '';
      const perfect = !!(s.perfect_clear ?? s.perfect);
      const winnerCopy = s.winner === 'you' ? 'あなたの勝利！' : s.winner === 'cpu' ? 'ルナの勝利！' : '引き分け！';
      const outcomeTitle = perfect
        ? solo ? 'PERFECT!' : s.winner === 'you' ? 'PERFECT VICTORY!' : 'PERFECT CLEAR'
        : solo ? s.winner === 'you' ? 'ぜんぶつながった！' : '今回のチャレンジ結果' : winnerCopy;
      const nextAnnouncement = live
        ? `${solo ? '' : mine ? 'あなたの番。' : 'ルナの番。'}次は「${s.required}」。${s.completed || 0}枚つながった。ミス${s.mistakes || 0}回。${s.combo_active && mine ? 'コンボ中。続けて選べます。' : ''}${missGuidance}`
        : s.phase === 'finished'
          ? perfect ? `${outcomeTitle} ${solo ? '' : winnerCopy} すべての絵をつないだ！` : outcomeTitle
          : '';
      if (nextAnnouncement !== announcement) {
        announcement = nextAnnouncement;
        statusLive.textContent = announcement;
      }
      const counterEvent = Number(s.counter_event) || 0;
      if (!solo && live && s.counter_active && counterEvent !== announcedCounterEvent) {
        counterLive.textContent = 'COUNTER! ルナが反撃します。';
        window.chainVoice?.counterCue?.();
      } else if (!live || !s.counter_active) {
        counterLive.textContent = '';
      }
      announcedCounterEvent = counterEvent;
      stock.textContent = `山札 ${s.stock || 0}枚`; completed.textContent = `${s.completed || 0} / ${s.total || 24}枚 つながった`;
      hint.textContent = `ヒント ${s.hints}回`; hint.disabled = !mine || (!s.hints && !s.hint_repeatable) || s.phase !== 'playing';
      if (debugSupport) debugSupport.disabled = !mine || s.phase !== 'playing';
      relink.hidden = s.phase !== 'blocked'; relink.textContent = `つなぎ直す あと${s.relinks}回`;
      // Solo has no rival — hide LUNA on ready hero-cast + play arena + result cast (parity #80/#86).
      heroRival.wrap.hidden = solo; heroVersus.hidden = solo;
      endSolo.hidden = !solo; koh.wrap.hidden = solo; resultKoh.wrap.hidden = solo;
      const last = s.history[s.history.length - 1];
      pose(rin, live && s.miss_card != null ? 'hurt' : last?.owner === 'you' ? 'celebrate' : 'idle');
      pose(koh, s.counter_active ? 'victory' : s.counter_ready ? 'frustrated' : last?.owner === 'cpu' ? 'celebrate' : 'idle');
      koh.wrap.dataset.rivalStyle = s.rival_style || 'chain';
      koh.wrap.dataset.counter = s.counter_active ? 'active' : s.counter_ready ? 'ready' : 'none';
      koh.wrap.dataset.speedAccent = s.rival_style === 'speed' && last?.owner === 'cpu' && live ? String(s.history.length % 2) : 'off';
      rivalBadge.textContent = s.counter_active ? 'COUNTER!' : s.counter_ready ? 'COUNTER READY' : `ルナ・${s.rival_style_label || '連鎖型'}`;
      timedChain?.update(s.chain, !solo, live, s.phase === 'finished');
      board.dataset.count = String(Math.min(s.total || 24, 24));
      boardSpace.dataset.count = board.dataset.count;
      board.setAttribute('aria-label', `しりとりの絵札 ${Math.min(s.total || 24, 24)}枚`);
      slots.forEach((item, i) => {
        item.card.hidden = i >= s.cards.length;
        if (!live || solo || mine) item.card.dataset.cpuSelecting = 'false';
        if (!live) item.card.dataset.feedback = '';
      });
      boardCols = s.total>12?8:4;
      const columns=renderedColumns();
      boardCols = columns;
      const cpuCursor=!solo && live && !mine ? window.rivalCursor?.(s.cards.length,columns,s.cpu_target,s.cpu_progress) : null;
      s.cards.forEach((data, i) => {
        const item = slots[i], {card, icon, mark} = item;
        if (item.identity !== data.id) {
          const replaced = item.identity != null;
          item.identity = data.id;
          item.dealFlip = !item.dealFlip;
          const custom = ['daruma', 'top', 'ramune', 'zucchini', 'medaka', 'snow_crab', 'blocks', 'parsley', 'mushroom', 'paint'].includes(data.id);
          icon.dataset.piece = data.id;
          icon.textContent = custom ? '' : data.icon;
          icon.className = `sh-icon${data.id === 'daruma' ? ' sh-daruma' : ''}${custom ? ` sh-art-${data.id}` : ''}`;
          card.dataset.dealt = replaced ? String(Number(item.dealFlip)) : '';
        }
        // NEW refill chip: distinct from owner marks so mobile stock swaps stay readable.
        const refilled = live && !data.owner && s.refilled === i;
        mark.textContent = data.owner === 'you' ? 'YOU ✓' : data.owner === 'cpu' ? 'CPU ✓' : refilled ? 'NEW' : '';
        card.disabled = !mine || !!data.owner || s.phase !== 'playing';
        const hinted = live && s.hint === i && !data.owner;
        // Durable miss outline (#18 parity): status truncates on short landscape.
        const missed = live && s.miss_card === i && !data.owner;
        card.dataset.owner = data.owner || ''; card.dataset.hint = String(hinted);
        card.dataset.feedback = missed ? 'wrong' : '';
        card.dataset.refilled = String(refilled);
        item.hintLabel.hidden = !hinted;
        card.dataset.cpuSelecting = String(i===cpuCursor);
        card.setAttribute('aria-label', `${hinted ? 'ヒント：' : missed ? 'ミス：' : refilled ? 'NEW補充：' : ''}絵札${i + 1} ${data.words[0]}${data.owner ? ' 使用済み' : ' タップで自動回答'}`);
      });
      // Only reclaim focus that disappeared when this view disabled a card.
      // Wait until the player can act; never override another focused control.
      if (pendingCardFocus !== null && (page.closest('[hidden]') || document.hidden ||
          (document.hasFocus && !document.hasFocus()))) pendingCardFocus = null;
      if (pendingCardFocus !== null && s.phase === 'playing' && mine &&
          !dictionaryOpen && !helpOpen && restartPage.hidden) {
        const active = document.activeElement;
        if (active === document.body || active === document.documentElement || active === slots[pendingCardFocus]?.card) {
          const available = slots.map(item => !item.card.hidden && !item.card.disabled);
          // Follow the reading order across row boundaries rather than jumping
          // to the board start when the selected card was at the row end.
          let index = available[pendingCardFocus] ? pendingCardFocus : -1;
          for (let step = 1; index < 0 && step <= available.length; step++) {
            const candidate = (pendingCardFocus + step) % available.length;
            if (available[candidate]) index = candidate;
          }
          pendingCardFocus = null;
          if (index >= 0) { keyboardCard = index; slots[index].card.focus({preventScroll:true}); }
        } else pendingCardFocus = null;
      }
      resultTitle.textContent = outcomeTitle;
      result.dataset.celebrate = String(solo ? s.history.length === s.total : s.winner === 'you');
      result.dataset.perfect = String(perfect);
      result.dataset.victory = String(!solo && perfect && s.winner === 'you');
      result.dataset.mode = solo ? 'solo' : 'battle';
      reason.textContent = solo ? s.message : `${winnerCopy} ${s.history.length}/${s.total || 24}枚 · ${s.message}`;
      // Primary: cards cleared. Secondary: packed miss/hint/(relink|chain) + muted wrap (#73/#77).
      resultScore.textContent = solo ? `${s.history.length} / ${s.total || 24}` : `YOU ${s.you_count ?? 0}枚 · LUNA ${s.cpu_count ?? 0}枚`;
      resultMiss.textContent = `${s.mistakes}回`;
      resultHint.textContent = `${3 - s.hints}回`;
      if (solo) {
        secondaryThirdLabel.textContent = 'つなぎ直し';
        resultThird.textContent = `${2 - s.relinks}回`;
      } else {
        secondaryThirdLabel.textContent = '最大連鎖';
        resultThird.textContent = `${s.chain?.you?.best || 0}`;
      }
      if (s.chain) {
        chainSummary.textContent = solo
          ? `最大${s.chain.you.best}連鎖 · ${s.chain.you.bonus}ボーナス`
          : `ルナ・${s.rival_style_label || '連鎖型'} ／ 最大${s.chain.you.best}連鎖 · ${s.chain.you.bonus}ボーナス ／ CPU最大${s.chain.cpu.best}連鎖 · ${s.chain.cpu.bonus}ボーナス`;
        chainSummary.hidden = false;
      } else {
        chainSummary.textContent = '';
        chainSummary.hidden = true;
      }
      pose(resultRin, s.winner !== 'cpu' ? 'victory' : 'defeat');
      pose(resultKoh, s.winner !== 'you' ? 'victory' : 'defeat');
      const key = JSON.stringify(s.history);
      if (key !== historyKey) {
        historyKey = key;
        log.replaceChildren(...s.history.map(row => {
          const custom = ['daruma', 'top', 'ramune', 'zucchini', 'medaka', 'snow_crab', 'blocks', 'parsley', 'mushroom', 'paint'].includes(row.id);
          const picture = E('span', `sh-history-icon${row.id === 'daruma' ? ' sh-daruma' : ''}${custom ? ` sh-art-${row.id}` : ''}`, custom ? '' : row.icon);
          picture.dataset.piece = row.id;
          picture.setAttribute('aria-hidden', 'true');
          const title = add(E('strong', '', `${row.relinked ? '↪ つなぎ直し · ' : ''}${row.owner === 'you' ? 'リン' : 'ルナ'}：`), picture, E('span', '', ` ${row.word}`));
          if (row.readings?.length && row.word !== row.readings[0]) {
            title.append(E('span', 'trail-alias', '（' + row.readings[0] + 'の絵）'));
          }
          return add(E('li'), title, E('small', '', `読み方：${(row.readings || [row.word]).join(' ／ ')}`));
        }));
      }
      if (lastPhase !== s.phase) {
        if (s.phase === 'finished' && perfect) window.chainVoice?.fanfare?.(s.winner);
        // Never yank focus away from help/dictionary overlays (or restart confirm primary).
        if (!dictionaryOpen && !helpOpen && restartPage.hidden) {
          // Result→replay: land on primary もう一度遊ぶ so Enter/Space restarts without Tab hunting.
          if (s.phase === 'finished') {
            resultRetry.focus({preventScroll: true});
          } else if (s.phase === 'playing') {
            // Play start: land on first playable .sh-card so arrow nav (#34) has a clear origin
            // without Tab hunting. Mouse/touch paths unchanged.
            const playable = slots.findIndex(item => !item.card.hidden && !item.card.disabled);
            if (playable >= 0) {
              keyboardCard = playable;
              slots[playable].card.focus({preventScroll: true});
            } else {
              const heading = hud.querySelector('h1, strong');
              if (heading) { heading.tabIndex = -1; heading.focus({preventScroll: true}); }
            }
          } else if (s.phase === 'blocked') {
            // Blocked (no playable card): land on rescue primary 「つなぎ直す」 so
            // keyboard users can relink without Tab hunting. Overlays (#44/#46) and
            // play-start card focus (#35) stay on their own phase paths above.
            relink.focus({preventScroll: true});
          } else if (s.phase === 'paused') {
            // Pause entry: land on visible resume 「プレイを続ける」 (parity with numbers #43).
            // Restart confirm uses its own open path above; Esc cancel (#16 family) stays key-driven.
            pauseResume.focus({preventScroll: true});
          } else {
            const heading = (s.phase === 'intro' ? intro : hud).querySelector('h1, strong');
            if (heading) { heading.tabIndex = -1; heading.focus({preventScroll: true}); }
          }
        }
        page.scrollTop = 0;
      }
      lastPhase = s.phase;
    }};
  };
  window.createShiritoriView.nextShCell = nextShCell;
  window.createShiritoriView.nextPlayableShCard = nextPlayableShCard;
})();
