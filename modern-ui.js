/* Responsive, accessible presentation. Python remains the only game engine. */
(function () {
  'use strict';
  const SCREENS = new Set(['home', 'ready', 'playing', 'countdown', 'resuming', 'confirm', 'help', 'finished', 'review', 'shiritori']);
  const POSES = Object.freeze({idle: 0, celebrate: 1, victory: 2, hurt: 3, frustrated: 4, defeat: 5});
  const integer = (value, fallback = 0) => Number.isInteger(value) ? value : fallback;
  const finite = (value, fallback = 0) => Number.isFinite(value) ? value : fallback;
  function parseState(raw) {
    try {
      const state = JSON.parse(raw);
      if (!state || state.v !== 1 || !SCREENS.has(state.screen)) return null;
      const boardVisible = ['playing', 'finished', 'review'].includes(state.screen);
      if (!boardVisible && state.cells == null) state.cells = [];
      if (!Array.isArray(state.cells) || (boardVisible ? state.cells.length !== 40 : state.cells.length !== 0)) return null;
      if (state.cells.some(cell => !cell || !(cell.n === null || (Number.isInteger(cell.n) && cell.n >= 1 && cell.n <= 40)))) return null;
      if (boardVisible) {
        const numbers = state.cells.filter(cell => cell.n !== null).map(cell => cell.n);
        if (new Set(numbers).size !== numbers.length) return null;
      }
      return state;
    } catch { return null; }
  }
  function formatTime(seconds) {
    const time = Math.max(0, finite(seconds));
    return time < 60 ? `${time.toFixed(2)} 秒` : `${Math.floor(time / 60)}:${(time % 60).toFixed(2).padStart(5, '0')}`;
  }
  function posePosition(pose) {
    const value = Object.hasOwn(POSES, pose) ? POSES[pose] : 0;
    return `${value % 3 * 50}% ${Math.floor(value / 3) * 100}%`;
  }
  function remainingCommands(raw, ack) {
    try {
      const commands = JSON.parse(raw || '[]');
      return Array.isArray(commands) ? commands.filter(c => c && Number.isSafeInteger(c.id) && c.id > ack).slice(0, 128) : [];
    } catch { return []; }
  }
  function nextCell(index, key) {
    const row = Math.floor(index / 8), col = index % 8;
    return key === 'ArrowRight' ? row * 8 + (col + 1) % 8
      : key === 'ArrowLeft' ? row * 8 + (col + 7) % 8
      : key === 'ArrowDown' ? ((row + 1) % 5) * 8 + col
      : key === 'ArrowUp' ? ((row + 4) % 5) * 8 + col : index;
  }
  function nextPlayable(available, index, key) {
    let next = nextCell(index, key);
    for (let count = 0; count < 40; count++) {
      if (available[next]) return next;
      next = nextCell(next, key);
    }
    // A whole row/column can be cleared; still provide a way back into the board.
    return available.findIndex(Boolean);
  }
  // Play surfaces must not rubber-band the document; reading panes stay scrollable.
  const PLAY_SCROLL_ALLOW = '.nr-instructions, .nr-history, .nr-help-card .sh-guide, .sh-log, .sh-dictionary, .nr-dialog, .sh-dialog, details';
  function shouldLockPlayScroll(screen, shPhase) {
    return screen === 'playing' || (screen === 'shiritori' && ['playing', 'blocked'].includes(shPhase));
  }
  function isPlayScrollAllowed(target) {
    return Boolean(target && typeof target.closest === 'function' && target.closest(PLAY_SCROLL_ALLOW));
  }
  function markHostInsets(win, rootEl) {
    if (!rootEl) return false;
    const embedded = Boolean(win && win.parent && win.parent !== win);
    if (embedded) rootEl.setAttribute('data-host-insets', 'true');
    else rootEl.removeAttribute('data-host-insets');
    return embedded;
  }
  if (typeof module !== 'undefined') module.exports = {parseState, formatTime, posePosition, remainingCommands, nextCell, nextPlayable, shouldLockPlayScroll, isPlayScrollAllowed, markHostInsets};
  if (typeof document === 'undefined') return;
  const root = document.documentElement, app = document.getElementById('modern-app');
  if (!app) return;
  markHostInsets(window, root);
  const media = window.matchMedia('(prefers-reduced-motion: reduce)');
  let state = null, sequence = 0, active = false, previousScreen = '', announcement = '', historyKey = '';
  let prevPrefs = null; // null until first paint — avoid toast on cold load
  let prevSetupChoice = null;
  let scrollLocked = false;
  function setScrollLock(locked) {
    locked = Boolean(locked);
    app.dataset.scrollLock = String(locked);
    root.dataset.scrollLock = String(locked);
    if (scrollLocked === locked) return;
    scrollLocked = locked;
    if (window.parent !== window) {
      try { window.parent.postMessage({type: 'number-rush-scroll-lock', locked}, location.origin); }
      catch { /* cross-origin or detached parent */ }
    }
  }
  document.addEventListener('touchmove', event => {
    if (!scrollLocked || isPlayScrollAllowed(event.target)) return;
    event.preventDefault();
  }, {passive: false, capture: true});
  // Highest effect start frame already presented in HUD — blocks older lingering miss outlines from regressing copy.
  let stageCopyFloor = -1;
  let keyboardCell = 0;
  const E = (tag, className, text) => {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  };
  const add = (parent, ...children) => { parent.append(...children); return parent; };
  function command(action, value, index) {
    if (!state) return;
    if (state.screen === 'shiritori') {
      if (['help', 'retry'].includes(action)) { shiritori.headerAction(action, action === 'help' ? help : undefined); update(); return; }
      if (action === 'home') action = 'sh_exit';
      if (action === 'pause') action = 'sh_pause';
    }
    const queue = remainingCommands(root.getAttribute('data-modern-commands'), integer(state.ack));
    if (queue.length >= 128) return;
    sequence = Math.max(sequence, integer(state.ack), ...queue.map(c => c.id)) + 1;
    const item = {id: sequence, action};
    if (action === 'daily' || action === 'sh_daily') {
      const day = new Date();
      value = day.getFullYear() * 10000 + (day.getMonth() + 1) * 100 + day.getDate();
    }
    if (value !== undefined) item.value = value;
    if (index !== undefined) item.index = index;
    // Capture the picture visible at input time, not a later refill occupying
    // the same slot. With an older engine lacking deal_id, keep v1 input.
    if (action === 'sh_card' && Number.isInteger(value)) {
      const sh = state.shiritori, visible = sh?.cards?.[value];
      if (typeof visible?.id === 'string' && Number.isSafeInteger(sh?.deal_id)) {
        item.card_id = visible.id; item.deal_id = sh.deal_id;
      }
    }
    if (!['cell', 'sh_card', 'sfx', 'bgm', 'sh_start', 'start'].includes(action)) {
      const cue = ['home','title','back','sh_exit','no'].includes(action) ? 'back'
        : action === 'retry' ? 'replay' : 'select';
      window.groveAudio?.cue(cue);
    }
    queue.push(item);
    root.setAttribute('data-modern-commands', JSON.stringify(queue));
  }
  function button(text, action, value, className = '') {
    const element = E('button', `nr-button ${className}`, text);
    element.type = 'button';
    element.addEventListener('click', () => command(typeof action === 'function' ? action() : action, value));
    return element;
  }
  function section(name, className) {
    const element = E('section', `nr-screen ${className || ''}`);
    element.dataset.screen = name;
    element.hidden = true;
    app.append(element);
    return element;
  }
  function portrait(who, label) {
    const wrap = E('div', `nr-character nr-${who}`);
    const image = E('div', 'nr-character-art');
    image.setAttribute('role', 'img');
    image.setAttribute('aria-label', who === 'rin' ? 'うさぎのリン' : '闇の魔法少女ルナ（レッサーパンダ）');
    add(wrap, image, E('span', 'nr-character-name', label));
    if (who === 'koh') {
      const fairy = E('div', 'nr-dark-fairy');
      fairy.setAttribute('role', 'img');
      fairy.setAttribute('aria-label', '闇の妖精');
      wrap.append(fairy);
    }
    return {wrap, image};
  }
  const live = E('div', 'nr-sr-only');
  live.setAttribute('role', 'status'); live.setAttribute('aria-live', 'polite'); live.setAttribute('aria-atomic', 'true');
  const hintLive = E('div', 'nr-sr-only');
  hintLive.setAttribute('role', 'status'); hintLive.setAttribute('aria-live', 'polite'); hintLive.setAttribute('aria-atomic', 'true');
  let hintAnnouncement = '';
  const header = E('header', 'nr-header');
  const brandName = E('span', 'nr-brand-name', '数字さがし');
  const brand = add(E('div', 'nr-brand'), E('span', 'nr-brand-symbol', '✦'), add(E('div'), brandName, E('span', 'nr-brand-sub', 'ランタン・リーグ')));
  const headerContext = E('span', 'nr-header-context');
  const topControls = E('nav', 'nr-toolbar'); topControls.setAttribute('aria-label', 'ゲーム操作');
  const sound = button('BGM', 'bgm', undefined, 'nr-icon-button');
  sound.setAttribute('aria-label', 'BGMのオン・オフ');
  const help = button('?', 'help', undefined, 'nr-icon-button nr-help-button'); help.setAttribute('aria-label', '遊び方');
  const pause = button('一時停止', 'pause', undefined, 'nr-quiet');
  const retry = button('やり直す', 'retry', undefined, 'nr-quiet nr-play-retry');
  const gamesBack = button('ゲーム選択', 'home', undefined, 'nr-quiet nr-games-back');
  add(topControls, gamesBack, sound, help, retry, pause); add(header, brand, headerContext, topControls);
  // Settings persistence toast: brief visible confirm when BGM/SFX/motion toggle saves.
  // Full motion uses CSS animationend (no timer APIs); reduced keeps static until screen change.
  const settingsToast = E('div', 'nr-settings-toast');
  settingsToast.hidden = true;
  settingsToast.setAttribute('role', 'status');
  settingsToast.setAttribute('aria-live', 'polite');
  settingsToast.setAttribute('aria-atomic', 'true');
  settingsToast.dataset.show = 'false';
  settingsToast.dataset.pulse = '0';
  function hideSettingsToast() {
    settingsToast.hidden = true;
    settingsToast.dataset.show = 'false';
    settingsToast.textContent = '';
  }
  function showSettingsToast(message) {
    settingsToast.textContent = message;
    settingsToast.hidden = false;
    settingsToast.dataset.show = 'true';
    // Flip pulse so a rapid re-toggle restarts the CSS keyframes.
    settingsToast.dataset.pulse = settingsToast.dataset.pulse === '0' ? '1' : '0';
  }
  settingsToast.addEventListener('animationend', (event) => {
    if (event.target !== settingsToast) return;
    hideSettingsToast();
  });
  app.append(header, live, hintLive, settingsToast);

  // Only the picture-game setup screen accepts the developer gesture.
  let debugTapCount = 0, debugTapStart = 0;
  brand.style.touchAction = 'manipulation';
  brand.style.userSelect = 'none';
  function debugGesture() {
    if (state?.screen !== 'shiritori' || state.shiritori?.phase !== 'intro' || shiritori?.isOverlayOpen()) {
      debugTapCount = 0;
      return;
    }
    const now = Date.now();
    if (!debugTapCount || now - debugTapStart > 5000) { debugTapCount = 0; debugTapStart = now; }
    debugTapCount++;
    if (debugTapCount === 7) {
      debugTapCount = 0;
      const enabled = shiritori.toggleDebug();
      showSettingsToast(`デバッグモード ${enabled ? 'ON' : 'OFF'}`);
    }
  }
  brand.addEventListener('click', debugGesture);
  brand.addEventListener('keydown', event => {
    if ((event.key === 'Enter' || event.key === ' ') && !event.repeat && brand.tabIndex === 0) {
      event.preventDefault();
      debugGesture();
    }
  });

  const home = section('home', 'nr-home');
  const homeChoices = E('div', 'nr-game-choices');
  const pictureGame = button('', 'shiritori', undefined, 'nr-game-card nr-picture-game');
  function sample(piece, fallback) {
    const icon = E('span', 'festival-sample', fallback);
    icon.dataset.piece = piece;
    return icon;
  }
  function gameChoice(control, label, copy, ...pieces) {
    const preview = add(E('span', 'nr-game-icon'), ...pieces);
    preview.setAttribute('aria-hidden', 'true');
    add(control, preview, E('strong', '', label), E('small', '', copy));
  }
  gameChoice(pictureGame, '絵しりとり', 'ことばを つなごう', sample('apple', '🍎'), sample('gorilla', '🦍'));
  pictureGame.disabled = !window.createShiritoriView;
  const numberGame = button('', 'numbers', undefined, 'nr-game-card nr-number-game');
  gameChoice(numberGame, '数字さがし', 'おなじ 数字を タップ', E('b', '', '1'), E('b', '', '2'), E('b', '', '3'));
  add(homeChoices, pictureGame, numberGame);
  const cast = add(E('div', 'festival-cast'), E('span', 'festival-rin'), E('span', 'festival-luna'));
  cast.setAttribute('aria-hidden', 'true');
  add(home, E('h1', 'festival-logo', '数字さがし＆絵しりとり'), cast, homeChoices);
  const ready = section('ready', 'nr-ready');
  const intro = E('div', 'nr-intro');
  const heroCast = E('div', 'nr-hero-cast');
  const heroRin = portrait('rin', 'RIN / あなた'), heroKoh = portrait('koh', 'LUNA / ライバル');
  const heroVersus = E('span', 'nr-versus', 'VS');
  const title = E('h1', '', '見つけた！が、勝負になる。');
  // Named so render can swap kind-aware copy (practice must not say ライバル; #92).
  const introCopy = E('p', 'nr-intro-copy', 'お題の数字を、ライバルより先に見つけよう。\n順番・ランダムのお題で対戦。一人での練習も楽しめます。');
  add(intro, E('span', 'nr-eyebrow', 'QUICK EYES. BRIGHT MOMENTS.'), title, introCopy,
    add(heroCast, heroRin.wrap, heroVersus, heroKoh.wrap));
  const setup = E('div', 'nr-setup nr-surface');
  add(setup, E('div', 'nr-setup-heading', '今日のチャレンジ'));
  const kindGroup = E('div', 'nr-segment nr-kind-group'); kindGroup.setAttribute('role', 'group'); kindGroup.setAttribute('aria-label', '遊び方を選ぶ');
  const kindButtons = ['battle', 'practice'].map((kind, i) => button(i ? 'ひとりで練習' : 'CPUと対戦', 'kind', kind)); add(kindGroup, ...kindButtons);
  const kindDescription = E('p', 'nr-field-hint');
  add(setup, kindGroup, kindDescription, E('h2', 'nr-field-label', '数字の範囲'));
  const ranges = E('div', 'nr-range-grid'); ranges.setAttribute('role', 'group'); ranges.setAttribute('aria-label', '数字の範囲');
  const rangeButtons = [10, 20, 30, 40].map(n => {
    const b = button('', 'range', n, 'nr-range'); add(b, E('span', 'nr-range-prefix', '1 —'), E('strong', '', n));
    b.setAttribute('aria-label', `1から${n}まで`); return b;
  }); add(ranges, ...rangeButtons); add(setup, ranges);
  const difficultyWrap = E('div', 'nr-difficulty-wrap');
  const levels = E('div', 'nr-segment nr-levels'); levels.setAttribute('role', 'group'); levels.setAttribute('aria-label', 'CPUの強さ');
  const levelButtons = ['easy', 'normal', 'hard'].map((value, i) => button(['ゆったり', 'ふつう', 'てごわい'][i], 'difficulty', value));
  add(levels, ...levelButtons); add(difficultyWrap, E('h2', 'nr-field-label', 'ライバルの強さ'), levels); setup.append(difficultyWrap);
  const startGroup = E('div', 'nr-start-group');
  const ordered = button('', 'start', 'ordered', 'nr-primary');
  add(ordered, E('strong', '', '1から順番'), E('span', '', '小さい数字から、すばやく →'));
  const random = button('', 'start', 'random', 'nr-secondary');
  add(random, E('strong', '', 'ランダム'), E('span', '', 'お題を見て、見つけよう →'));
  const daily = button('', 'daily', undefined, 'trail-daily');
  add(daily, E('strong', '', '日替わり'), E('span', '', '今日のランダムに挑戦'));
  add(startGroup, ordered, random, daily); setup.append(startGroup);
  const settings = E('div', 'nr-settings');
  const sfx = button('効果音 ON', 'sfx', undefined, 'nr-setting');
  const motion = button('演出 通常', 'motion', undefined, 'nr-setting');
  add(settings, sfx, motion); setup.append(settings);
  const readyRecord = E('p', 'nr-ready-record'); setup.append(readyRecord);
  add(ready, intro, setup);

  const play = section('playing', 'nr-play');
  play.dataset.gameLayout = 'true';
  const hud = E('div', 'nr-hud');
  const youScore = E('strong', '', '0'), cpuScore = E('strong', '', '0');
  const youGoal = E('span', 'nr-score-note');
  const youHud = add(E('div', 'nr-score-card nr-you'), add(E('div'), E('span', 'nr-overline', 'YOU / リン'), youGoal), youScore);
  const cpuHud = add(E('div', 'nr-score-card nr-cpu'), add(E('div'), E('span', 'nr-overline', 'CPU / ルナ'), E('span', 'nr-score-note', '同じお題を探しています')), cpuScore);
  // YOU score cue: gold pulse when player_points / completed increments mid-play (parity #68/#69).
  // Full motion: CSS animationend; reduced: static brighter ring until next increment / leave play.
  youHud.dataset.cue = 'false';
  youHud.dataset.pulse = '0';
  let prevYouScoreKey = null;
  function clearYouScoreCue() {
    youHud.dataset.cue = 'false';
  }
  function flashYouScoreCue() {
    youHud.dataset.cue = 'true';
    youHud.dataset.pulse = youHud.dataset.pulse === '0' ? '1' : '0';
  }
  youHud.addEventListener('animationend', (event) => {
    if (event.target !== youHud) return;
    clearYouScoreCue();
  });
  const target = E('strong', 'nr-target-number', '1');
  const targetWrap = add(E('div', 'nr-target'), E('span', 'nr-overline', 'さがす数字'), target);
  // お題 change cue: pulse HUD when target flips so players notice the new goal.
  // Full motion uses CSS animationend (no timer APIs); reduced keeps static until next change / leave play.
  targetWrap.dataset.cue = 'false';
  targetWrap.dataset.pulse = '0';
  let prevTargetKey = null;
  function clearTargetCue() {
    targetWrap.dataset.cue = 'false';
  }
  function flashTargetCue() {
    targetWrap.dataset.cue = 'true';
    targetWrap.dataset.pulse = targetWrap.dataset.pulse === '0' ? '1' : '0';
  }
  targetWrap.addEventListener('animationend', (event) => {
    if (event.target !== targetWrap) return;
    clearTargetCue();
  });
  add(hud, youHud, targetWrap, cpuHud);
  const boardWrap = E('div', 'nr-board-wrap');
  boardWrap.dataset.boardSpace = 'true';
  const board = E('div', 'nr-board'); board.setAttribute('role', 'group'); board.setAttribute('aria-label', '数字パネル 5行8列');
  const cells = Array.from({length: 40}, (_, index) => {
    const cell = E('button', 'nr-cell'); cell.type = 'button'; cell.dataset.index = index;
    const number = E('span', 'nr-cell-number'), owner = E('span', 'nr-cell-owner'), effect = E('span', 'nr-cell-effect');
    effect.setAttribute('aria-hidden', 'true'); add(cell, number, owner, effect);
    cell.addEventListener('pointerdown', event => {
      if (event.button !== 0 || !event.isPrimary || cell.disabled || state?.screen !== 'playing') return;
      event.preventDefault(); keyboardCell = index; cell.focus({preventScroll: true}); command('cell', undefined, index);
    });
    // Pointer input is already handled on down. detail=0 is keyboard/assistive activation.
    cell.addEventListener('click', event => {
      if (event.detail === 0 && !cell.disabled && state?.screen === 'playing') command('cell', undefined, index);
    });
    board.append(cell); return {cell, number, owner, effect, effectId: null};
  });
  add(boardWrap, board);
  const progressTrack = E('div', 'nr-round-progress'); progressTrack.setAttribute('role', 'progressbar'); progressTrack.setAttribute('aria-label', '見つけた数字');
  const progressFill = E('div'); progressTrack.append(progressFill);
  const stage = E('div', 'nr-play-stage');
  stage.dataset.arena = 'true';
  const playRin = portrait('rin', 'RIN'), playKoh = portrait('koh', 'LUNA');
  const playStats = E('div', 'nr-play-stats');
  const elapsed = E('strong'), completed = E('strong'), mistakes = E('strong'), streak = E('strong');
  function stat(label, value) { return add(E('div', 'nr-stat'), E('span', '', label), value); }
  add(playStats, stat('タイム', elapsed), stat('見つけた', completed), stat('ミス', mistakes), stat('連続正解', streak));
  const cpuTrack = E('div', 'nr-cpu-timer'); cpuTrack.setAttribute('role', 'progressbar'); cpuTrack.setAttribute('aria-label', 'CPUが数字を見つけるまで'); cpuTrack.setAttribute('aria-valuemin', '0'); cpuTrack.setAttribute('aria-valuemax', '100');
  const cpuFill = E('div'); cpuTrack.append(cpuFill);
  const cpuClock = E('span', 'nr-cpu-clock');
  const feedback = E('p', 'nr-feedback', 'お題を見て、落ち着いて。');
  const hint = button('ヒントを見る', 'hint', undefined, 'nr-hint');
  hint.setAttribute('aria-label', 'ヒントを見る（使うとベスト記録対象外）');
  // A deliberate repeat must announce the same still-visible hint again.
  hint.addEventListener('click', () => {
    if (state?.screen === 'playing' && state.kind === 'practice' && Number.isInteger(state.hint_index)) {
      hintAnnouncement = '';
      hintLive.textContent = '';
    }
  });
  const middle = add(E('div', 'nr-stage-middle'), playStats, add(E('div', 'nr-cpu-row'), cpuClock, cpuTrack), feedback, hint);
  const timedChain = window.createTimedChainView?.({E, add, portraits:[playRin,playKoh]});
  if (timedChain) middle.append(timedChain.root);
  // HUD text and supplemental controls cannot participate in arena sizing.
  const playHud = add(E('div', 'game-hud'), hud, middle);
  add(stage, playRin.wrap, boardWrap, playKoh.wrap);
  add(play, playHud, stage, progressTrack);

  const countdown = section('countdown', 'nr-centered');
  const countLabel = E('h1'), countNumber = E('strong', 'nr-count-number');
  const countTitle = button('モード選択へ', 'title', undefined, 'nr-quiet');
  add(countdown, add(E('div', 'nr-count-card nr-surface'), E('span', 'nr-eyebrow', 'GET READY'), countLabel, countNumber, E('p', 'nr-muted', '合図で数字が現れます'), countTitle));

  const confirm = section('confirm', 'nr-centered');
  const confirmTitle = E('h1'), confirmCopy = E('p', 'nr-muted');
  const confirmYes = button('はい', 'yes', undefined, 'nr-primary'), confirmNo = button('いいえ', () => state?.confirm_action === 'pause' ? 'yes' : 'no', undefined, 'nr-secondary');
  const pausedActions = add(E('div', 'nr-pause-extras'), button('新しい配置でやり直す', 'retry'), button('モード選択へ', 'title'));
  const pauseSfx = button('効果音', 'sfx', undefined, 'nr-setting'), pauseMotion = button('演出', 'motion', undefined, 'nr-setting');
  const confirmCard = add(E('div', 'nr-dialog nr-surface'), E('span', 'nr-eyebrow', 'TAKE A BREATH'), confirmTitle, confirmCopy, add(E('div', 'nr-dialog-actions'), confirmYes, confirmNo), pausedActions, add(E('div', 'nr-settings'), pauseSfx, pauseMotion));
  add(confirm, confirmCard);

  const helpScreen = section('help', 'nr-centered');
  const instructions = E('ol', 'nr-instructions');
  // Named so render can swap kind-aware score bullet (practice must not say ライバル; #95 / parity #90/#92/#93/#94).
  const helpRivalHeading = E('h2', '', 'ライバルより先に見つけよう');
  const helpRivalBody = E('p', '', '青いYOUがあなた、ピンクのCPUがルナ。先に見つけると1点。全体の6割で勝利です。');
  // Named so render can swap kind-aware pause clause (practice must not invent CPU; #94 / parity #90).
  const helpPracticePause = E('p', '', 'ひとりで練習は時間制限なし。ヒントを使うと記録対象外になります。一時停止中はCPUも時計も止まります。');
  add(instructions, add(E('li'), E('h2', '', 'お題と同じ数字をタップ'),
    add(E('div', 'festival-example'), E('strong', '', 'お題 3'), E('span', '', '→'), E('b', '', '1'), E('b', '', '3 ✓'), E('b', '', '2')), E('p', '', '盤面はいつも5行×8列。1から順番、またはランダムなお題を探します。')));
  add(instructions, add(E('li'), helpRivalHeading, helpRivalBody));
  add(instructions, add(E('li'), E('h2', '', 'ミスしても、すぐ次へ'), E('p', '', 'まちがいは爆弾の演出でお知らせ。同じマスはすぐ押し直せます。正解後も待ち時間はありません。')));
  add(instructions, add(E('li'), E('h2', '', '練習と休憩も、気軽に'), helpPracticePause));
  add(instructions, add(E('li'), E('h2', '', 'つづけて正解！'), E('p', '', 'ゲージがあるうちに次も見つけよう。4連鎖で SUPER、7連鎖で FEVER！')));
  add(instructions, add(E('li'), E('h2', '', '前の自分と競おう'),
    E('p', '', 'ひとりで練習の「日替わり」は、同じ日に同じ範囲を選ぶと同じランダム問題。クリア後は同じ配置で前回のペースと競えます。成長ノートにはヒントを使った局も残ります。')));
  const helpBack = button('戻る', 'back', undefined, 'nr-primary');
  add(helpScreen, add(E('div', 'nr-help-card nr-surface'), E('span', 'nr-eyebrow', 'HOW TO PLAY'), E('h1', '', '遊び方'), instructions, E('p', 'nr-muted', 'PC：クリック、または矢印キー＋Enter。Escで一時停止。結果画面はEnter／Spaceでもう一度。スマートフォンは横持ちがおすすめ。'), helpBack));

  const finished = section('finished', 'nr-centered');
  const resultRin = portrait('rin', 'RIN / YOU'), resultKoh = portrait('koh', 'LUNA / CPU');
  const resultTitle = E('h1'), resultTag = E('span', 'nr-eyebrow'), resultCopy = E('p', 'nr-muted');
  const resultScore = E('strong', 'nr-result-score');
  const resultStats = E('div', 'nr-result-stats');
  const resultTime = E('strong'), resultMiss = E('strong'), resultStreak = E('strong');
  add(resultStats, stat('タイム', resultTime), stat('ミス', resultMiss), stat('最大連続正解', resultStreak));
  const chainSummary = E('p', 'nr-muted'); resultStats.append(chainSummary);
  const award = E('div', 'nr-award'); const awardValue = E('strong');
  // Named so render can swap kind-aware blurb (practice must not say 先取; #93).
  const awardBlurb = E('small', '', '全問先取・ノーミスの特別賞');
  add(award, E('span', '', '✦ PERFECT BONUS ✦'), awardValue, awardBlurb);
  const record = E('p', 'nr-record');
  const reviewButton = button('対戦を振り返る', 'review', undefined, 'nr-quiet');
  const ghost = button('前の自分と競う · 同じ配置', 'ghost', undefined, 'nr-quiet trail-ghost');
  const resultRetry = button('もう一度遊ぶ', 'retry', undefined, 'nr-primary');
  const resultTitleButton = button('モード選択', 'title', undefined, 'nr-secondary');
  const resultCard = add(E('div', 'nr-result-card nr-surface'), resultTag, resultTitle,
    add(E('div', 'nr-result-duo'), resultRin.wrap, resultScore, resultKoh.wrap), resultCopy, resultStats, award, record,
    add(E('div', 'nr-result-actions'), resultRetry, resultTitleButton), reviewButton, ghost);
  finished.append(resultCard);

  const review = section('review', 'nr-centered');
  const reviewSummary = E('p', 'nr-muted'), history = E('ol', 'nr-history');
  const reviewBack = button('結果へ戻る', 'back', undefined, 'nr-primary');
  add(review, add(E('div', 'nr-review-card nr-surface'), E('span', 'nr-eyebrow', 'ROUND INSIGHTS'), E('h1', '', '対戦を振り返る'), reviewSummary, history, reviewBack));
  const screenMap = {home, ready, playing: play, countdown, resuming: countdown, confirm, help: helpScreen, finished, review};
  const shSettings = [];
  function settingsControls() {
    const effects=button('効果音','sfx',undefined,'nr-setting');
    const animation=button('演出','motion',undefined,'nr-setting');
    shSettings.push([effects,animation]);
    return add(E('div','nr-settings'),effects,animation);
  }
  const shiritori = window.createShiritoriView?.({section, E, add, button, portrait, command, settingsControls, onNavigationChange: update});
  if (shiritori) screenMap.shiritori = shiritori.page;
  const trail = window.createTrail?.(topControls);
  const allPortraits = [[heroRin, 'left'], [heroKoh, 'right'], [playRin, 'left'], [playKoh, 'right'], [resultRin, 'left'], [resultKoh, 'right']];
  function select(buttons, values, value) { buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(values[i] === value))); }
  function update() {
    const incoming = parseState(root.getAttribute('data-modern-state'));
    if (!incoming) { if (active) fallback(); return; }
    const focusedIndex = cells.findIndex(item => item.cell === document.activeElement);
    state = incoming;
    const changedScreen = previousScreen !== state.screen;
    if (state.screen !== app.dataset.screen) {
      brandName.textContent = state.screen === 'shiritori' ? '絵しりとり' : '数字さがし';
    }
    app.dataset.screen = state.screen;
    app.dataset.kind = state.kind;
    app.dataset.reduced = String(state.reduced === true || media.matches);
    for (const element of new Set(Object.values(screenMap))) element.hidden = element !== screenMap[state.screen];
    const playing = state.screen === 'playing', battle = state.kind === 'battle';
    headerContext.textContent = state.screen === 'ready' ? 'ひと目で見つける、ひと勝負。' : `1–${state.max_number} · ${state.mode === 'ordered' ? '順番' : 'ランダム'}${battle ? ' · 対戦' : ' · 練習'}`;
    if (state.screen === 'home') headerContext.textContent = 'ゲームを選ぶ';
    window.groveAudio?.update(state);
    window.chainVoice?.setEnabled(state.sfx && (playing || state.screen === 'finished' || (state.screen === 'shiritori' && ['playing','finished'].includes(state.shiritori?.phase))));
    if (state.screen === 'shiritori') { headerContext.textContent = 'ことばをつなごう'; shiritori.update(state.shiritori); }
    const debugGestureAvailable = state.screen === 'shiritori' && state.shiritori?.phase === 'intro' && !shiritori?.isOverlayOpen();
    brand.tabIndex = debugGestureAvailable ? 0 : -1;
    brand.style.minHeight = debugGestureAvailable ? '44px' : '';
    if (debugGestureAvailable) brand.setAttribute('role', 'button');
    else { brand.removeAttribute('role'); debugTapCount = 0; }
    sound.textContent = state.bgm ? '♪ ON' : '♪ OFF'; sound.setAttribute('aria-pressed', String(!!state.bgm));
    const audioUnavailable = state.audio_available === false;
    for (const control of [sound, sfx, pauseSfx, ...shSettings.map(([effects]) => effects)]) {
      control.disabled = audioUnavailable;
      control.title = audioUnavailable ? '音声を利用できないため無音で起動しました。再読み込みで再試行できます。' : '';
    }
    help.hidden = !['ready', 'help'].includes(state.screen); help.disabled = state.screen === 'help';
    const shPhase = state.screen === 'shiritori' ? state.shiritori?.phase : null;
    const shMenu = shPhase === 'intro' && !shiritori?.isOverlayOpen();
    gamesBack.hidden = !(state.screen === 'ready' || shMenu);
    if (shPhase) { help.hidden = shPhase !== 'intro'; help.disabled = shiritori.isOverlayOpen(); }
    const shPlaying = ['playing', 'blocked'].includes(shPhase);
    setScrollLock(shouldLockPlayScroll(state.screen, shPhase));
    pause.hidden = !(playing || shPlaying); retry.hidden = !(playing || shPlaying);
    const reduced = state.reduced === true;
    sfx.textContent = pauseSfx.textContent = `効果音 ${state.sfx ? 'ON' : 'OFF'}`;
    sfx.setAttribute('aria-pressed', String(!!state.sfx)); pauseSfx.setAttribute('aria-pressed', String(!!state.sfx));
    motion.textContent = pauseMotion.textContent = `演出 ${reduced ? 'ひかえめ' : '通常'}`;
    motion.setAttribute('aria-pressed', String(reduced)); pauseMotion.setAttribute('aria-pressed', String(reduced));
    for (const [effects,animation] of shSettings) {
      effects.textContent=sfx.textContent; effects.setAttribute('aria-pressed',String(!!state.sfx));
      animation.textContent=motion.textContent; animation.setAttribute('aria-pressed',String(reduced));
    }
    // Only compare choices on consecutive snapshots of the same setup screen.
    // The initial storage status can be false before any save was attempted.
    const shChoice = state.shiritori;
    const setupChoice = state.screen === 'ready'
      ? ['numbers', state.kind, state.max_number, state.difficulty]
      : state.screen === 'shiritori' && shChoice?.phase === 'intro'
        ? ['pictures', shChoice.mode, shChoice.total, shChoice.difficulty, shChoice.rival_style]
        : null;
    const setupChanged = !changedScreen && setupChoice && prevSetupChoice
      && setupChoice[0] === prevSetupChoice[0]
      && setupChoice.some((value, index) => value !== prevSetupChoice[index]);
    // Persist-confirm toast when BGM / 効果音 / 演出 actually flip (not cold load).
    const prefs = {bgm: !!state.bgm, sfx: !!state.sfx, reduced};
    if (prevPrefs) {
      const parts = [];
      if (prefs.bgm !== prevPrefs.bgm) parts.push(prefs.bgm ? 'BGM ON' : 'BGM OFF');
      if (prefs.sfx !== prevPrefs.sfx) parts.push(prefs.sfx ? '効果音 ON' : '効果音 OFF');
      if (prefs.reduced !== prevPrefs.reduced) parts.push(prefs.reduced ? '演出 ひかえめ' : '演出 通常');
      if (parts.length) {
        const ok = state.storage_saved !== false;
        showSettingsToast(`${parts.join(' · ')} · ${ok ? '保存しました' : '保存できませんでした'}`);
      } else if (setupChanged && state.storage_saved === false) {
        showSettingsToast('設定を保存できませんでした');
      } else if (setupChanged && state.storage_saved === true && settingsToast.textContent === '設定を保存できませんでした') {
        hideSettingsToast();
      } else if (changedScreen) {
        // Reduced-motion path has no animationend; dismiss on screen change.
        hideSettingsToast();
      }
    }
    prevPrefs = prefs;
    prevSetupChoice = setupChoice;
    select(kindButtons, ['battle', 'practice'], state.kind); select(rangeButtons, [10, 20, 30, 40], state.max_number); select(levelButtons, ['easy', 'normal', 'hard'], state.difficulty);
    difficultyWrap.hidden = !battle;
    daily.hidden = battle || state.journal_version !== 1;
    ghost.hidden = battle || !state.replay_seed;
    trail?.update(state);
    kindDescription.textContent = battle ? `先に見つけると1点。${state.goal || Math.ceil(state.max_number * .6)}点以上で勝利！` : '自分のペースで、すべての数字を見つけよう。';
    // Practice has no rival — ready intro must not say ライバル (parity pause #90).
    introCopy.textContent = battle
      ? 'お題の数字を、ライバルより先に見つけよう。\n順番・ランダムのお題で対戦。一人での練習も楽しめます。'
      : 'お題の数字を、自分のペースで見つけよう。\n順番・ランダムのお題で、時間を気にせず練習しよう。';
    readyRecord.textContent = state.bonus_bank ? `✦ 集めたボーナス ${integer(state.bonus_bank).toLocaleString()} pt` : 'いつでも一時停止できます。音量を調節して楽しもう。';
    for (const [p, side] of allPortraits) {
      const pose = state[side] || 'idle'; p.image.style.backgroundPosition = posePosition(pose); p.image.dataset.pose = pose;
    }
    const targetValue = state.target == null ? '✓' : String(state.target);
    target.textContent = targetValue;
    if (playing) {
      if (prevTargetKey !== targetValue) {
        // First enter playing or お題 change — visual cue (aria-live already announces).
        flashTargetCue();
        prevTargetKey = targetValue;
      }
    } else {
      if (prevTargetKey !== null || targetWrap.dataset.cue === 'true') clearTargetCue();
      prevTargetKey = null;
    }
    const youValue = battle ? integer(state.player_points) : integer(state.completed);
    youScore.textContent = String(youValue);
    if (playing) {
      if (prevYouScoreKey !== null && youValue > prevYouScoreKey) flashYouScoreCue();
      prevYouScoreKey = youValue;
    } else {
      if (prevYouScoreKey !== null || youHud.dataset.cue === 'true') clearYouScoreCue();
      prevYouScoreKey = null;
    }
    cpuScore.textContent = battle ? integer(state.cpu_points) : integer(state.max_number);
    youGoal.textContent = battle ? `${integer(state.goal)}点で勝利` : '見つけた数字';
    cpuHud.hidden = !battle; youHud.dataset.practice = String(!battle);
    // Practice has no rival — hide LUNA on ready hero-cast + play stage + result cast (parity #80).
    heroKoh.wrap.hidden = !battle; heroVersus.hidden = !battle;
    playKoh.wrap.hidden = !battle; resultKoh.wrap.hidden = !battle;
    elapsed.textContent = formatTime(state.elapsed); completed.textContent = `${integer(state.completed)} / ${state.max_number}`;
    if (playing && !battle && Number.isInteger(state.ghost)) {
      completed.textContent = youValue + '・前回 ' + state.ghost;
    }
    mistakes.textContent = integer(state.mistakes); streak.textContent = `${integer(state.streak)} 連続`;
    timedChain?.update(state.chain, battle, playing, state.screen === 'finished');
    progressTrack.setAttribute('aria-valuemin', '0'); progressTrack.setAttribute('aria-valuemax', String(state.max_number)); progressTrack.setAttribute('aria-valuenow', String(integer(state.completed)));
    progressFill.style.width = `${Math.min(100, integer(state.completed) / Math.max(1, state.max_number) * 100)}%`;
    cpuTrack.parentElement.hidden = !battle;
    const cpuProgress = Math.min(1, Math.max(0, finite(state.cpu_progress)));
    cpuFill.style.transform = `scaleX(${cpuProgress})`; cpuTrack.setAttribute('aria-valuenow', String(Math.round(cpuProgress * 100)));
    cpuClock.textContent = `CPU あと ${Math.max(0, finite(state.cpu_remaining)).toFixed(1)} 秒`;
    cpuTrack.dataset.urgent = String(cpuProgress > .75);
    hint.hidden = battle;
    hint.dataset.used = String(!!state.hint_used);
    hint.textContent = state.hint_used ? 'ヒント（記録対象外）' : 'ヒントを見る';
    hint.setAttribute('aria-label', state.hint_used
      ? 'ヒント使用済み（このラウンドはベスト記録対象外）'
      : 'ヒントを見る（使うとベスト記録対象外）');
    let recent = '';
    let recentStarted = -1;
    if (!playing) stageCopyFloor = -1;
    const hintIndex = playing && state.kind === 'practice' && Number.isInteger(state.target) && Number.isInteger(state.hint_index) &&
      state.hint_index >= 0 && state.hint_index < cells.length &&
      state.cells[state.hint_index]?.n === state.target && !state.cells[state.hint_index]?.owner
      ? state.hint_index : -1;
    const hintPosition = hintIndex < 0 ? '' : `${Math.floor(hintIndex / 8) + 1}行${hintIndex % 8 + 1}列`;
    const nextHintAnnouncement = hintPosition ? `ヒントは${hintPosition}です。` : '';
    if (nextHintAnnouncement !== hintAnnouncement) {
      hintAnnouncement = nextHintAnnouncement;
      hintLive.textContent = hintAnnouncement;
    }
    const cpuCursor = playing && battle ? window.rivalCursor?.(40,8,state.cells.findIndex(c=>c.n===state.target),cpuProgress) : null;
    if (!playing) cells.forEach(item=>{ item.cell.dataset.cpuSelecting='false'; });
    state.cells.forEach((data, index) => {
      const item = cells[index], claimed = !!data.owner, empty = data.n == null;
      item.number.textContent = empty ? '' : data.n;
      item.cell.disabled = !playing || empty || claimed;
      item.cell.dataset.owner = data.owner || ''; item.cell.dataset.empty = String(empty);
      item.cell.dataset.feedback = data.effect || '';
      item.cell.dataset.hint = String(index === hintIndex);
      item.cell.dataset.cpuSelecting = String(index === cpuCursor);
      item.owner.textContent = data.owner === 'cpu' ? 'CPU' : claimed ? '✓' : '';
      item.cell.setAttribute('aria-label', empty ? '空のマス' : `${data.n}${data.owner === 'cpu' ? ' CPUが獲得' : claimed ? ' 獲得済み' : ''}${index === hintIndex ? ` ヒント ${hintPosition}` : ''}`);
      if (data.effect && data.effect_id !== item.effectId) {
        item.effectId = data.effect_id;
        const type = data.effect === 'wrong' ? 'wrong' : data.effect === 'cpu' ? 'cpu' : 'correct';
        const effect = E('span', `nr-fx nr-fx-${type}`);
        if (type === 'wrong') add(effect, E('i', 'nr-bomb'), E('i', 'nr-burst'), E('span', 'nr-miss-badge', 'ミス'));
        else if (type === 'cpu') add(effect, E('i', 'nr-ring nr-ring-cpu'), E('span', 'nr-cpu-claim', 'CPU'));
        else add(effect, E('i', 'nr-ring'), E('i', 'nr-spark', '✦'), E('span', 'nr-ok-badge', 'OK'));
        item.effect.replaceChildren(effect);
      } else if (!data.effect && item.effectId) {
        // Drop finished FX nodes so a later miss can remount cleanly without flicker.
        item.effectId = null;
        item.effect.replaceChildren();
      }
      if (data.effect) {
        const started = Number(String(data.effect_id || '').split(':')[1] || -1);
        if (started >= recentStarted) {
          recentStarted = started;
          if (data.effect === 'wrong') recent = 'ちがう数字！お題を確認して、すぐ押し直そう。';
          else if (data.effect === 'cpu') recent = 'CPUが先に見つけた！次のお題を狙おう。';
          else if (data.effect === 'correct') recent = 'ナイス！次のお題も、すぐに見つけよう。';
        }
      }
    });
    // Durable miss outlines outlast correct/CPU FX (#18). Keep latest-wins HUD from regressing
    // to an older lingering miss once a newer correct/CPU copy has already been shown.
    // Event guidance (miss/correct/CPU) also feeds the polite live region so SR hear
    // durable「ちがう数字」etc.; visual .nr-feedback stays non-live (#97 strip).
    const idleCopy = state.streak >= 3 ? `${state.streak}連続正解！いいリズム。` : battle ? '青はあなた、ピンクはCPU。先に見つけよう。' : 'あわてず、ひとつずつ。';
    let stageGuidance = '';
    if (recentStarted < 0) {
      stageCopyFloor = -1;
      feedback.textContent = idleCopy;
    } else if (recentStarted >= stageCopyFloor) {
      stageCopyFloor = recentStarted;
      feedback.textContent = recent;
      stageGuidance = recent;
    } else {
      feedback.textContent = idleCopy;
    }
    if (playing && focusedIndex >= 0 && cells[focusedIndex].cell.disabled) {
      const next = nextPlayable(cells.map(item => !item.cell.disabled), focusedIndex, 'ArrowRight');
      if (next >= 0) { keyboardCell = next; cells[next].cell.focus({preventScroll: true}); }
    }
    countLabel.textContent = state.screen === 'resuming' ? 'まもなく再開' : '準備はいい？';
    countTitle.hidden = state.screen === 'resuming';
    countNumber.textContent = Math.max(1, Math.ceil(finite(state.countdown, 3)));
    const isPause = state.confirm_action === 'pause';
    confirmTitle.textContent = isPause ? 'ひと休みしよう' : state.confirm_action === 'retry' ? 'やり直しますか？' : 'モード選択に戻りますか？';
    // Practice has no rival — pause copy must not claim ライバル/CPU is stopped.
    confirmCopy.textContent = isPause
      ? (battle
        ? 'タイマーもライバルも止まっています。準備ができたら再開しよう。'
        : 'タイマーは止まっています。準備ができたら再開しよう。')
      : '現在のプレイを終了します。';
    // Practice has no rival — help score bullet must not battle-frame (parity pause #90 / intro #92 / award #93 / help-pause #94).
    helpRivalHeading.textContent = battle
      ? 'ライバルより先に見つけよう'
      : '自分のペースで見つけよう';
    helpRivalBody.textContent = battle
      ? '青いYOUがあなた、ピンクのCPUがルナ。先に見つけると1点。全体の6割で勝利です。'
      : '青いYOUがあなた。すべての数字を見つけよう。時間制限なしで、自分のペースでクリアを目指します。';
    // Practice has no CPU — help pause clause must not invent one (parity pause #90 / intro #92 / award #93).
    helpPracticePause.textContent = battle
      ? 'ひとりで練習は時間制限なし。ヒントを使うと記録対象外になります。一時停止中はCPUも時計も止まります。'
      : 'ひとりで練習は時間制限なし。ヒントを使うと記録対象外になります。一時停止中は時計も止まります。';
    confirmYes.hidden = isPause; confirmNo.textContent = isPause ? 'プレイを続ける' : 'キャンセル';
    confirmYes.textContent = state.confirm_action === 'retry' ? 'やり直す' : '戻る'; pausedActions.hidden = !isPause;
    resultTag.textContent = state.perfect ? 'PERFECT VICTORY' : battle ? state.won ? 'YOU WIN' : 'NEXT CHALLENGE' : 'COMPLETE';
    resultTitle.textContent = state.perfect ? 'パーフェクト！' : battle ? state.won ? 'あなたの勝利！' : 'ナイスチャレンジ！' : 'ぜんぶ見つけた！';
    resultScore.textContent = battle ? `${integer(state.player_points)} : ${integer(state.cpu_points)}` : `${integer(state.completed)} / ${state.max_number}`;
    chainSummary.textContent = state.chain?.you && state.chain?.cpu ? `最大${state.chain.you.best}連鎖 · ${state.chain.you.bonus}連鎖ボーナス${battle ? ` ／ CPU最大${state.chain.cpu.best}連鎖 · ${state.chain.cpu.bonus}ボーナス` : ''}` : '';
    resultCopy.textContent = battle ? state.won ? '見つける力が、勝利につながった。' : 'ひと呼吸して、次の勝負へ。' : 'ひとつずつの発見が、スピードになる。';
    resultTime.textContent = formatTime(state.elapsed); resultMiss.textContent = `${integer(state.mistakes)} 回`; resultStreak.textContent = `${integer(state.max_streak)} 回`;
    award.hidden = !state.perfect; awardValue.textContent = `+ ${integer(state.bonus).toLocaleString()} pt`;
    // Practice has no rival — PERFECT blurb must not say 先取 (parity pause #90 / intro #92).
    awardBlurb.textContent = battle
      ? '全問先取・ノーミスの特別賞'
      : '全問クリア・ノーミスの特別賞';
    resultCard.dataset.celebrate = String(!battle || !!state.won);
    resultCard.dataset.perfect = String(!!state.perfect);
    // Record line kinds drive contrast: new-best pill vs muted prior-best vs hint/warn.
    let recordKind = '';
    if (state.hint_used) {
      recordKind = 'hint';
      record.textContent = 'ヒント使用のため、ベスト記録には保存されません。';
    } else if (state.is_new_best) {
      recordKind = 'new';
      record.textContent = '✦ 自己ベスト更新！';
    } else if (battle && state.best_points != null) {
      recordKind = 'best';
      record.textContent = `自己ベスト ${state.best_points} 点`;
    } else if (state.best_time != null) {
      recordKind = 'best';
      record.textContent = `自己ベスト ${formatTime(state.best_time)}`;
    } else {
      record.textContent = '';
    }
    if (state.screen === 'finished' && state.storage_saved === false) {
      record.textContent += ' このブラウザに保存できませんでした。記録はページを閉じると失われる場合があります。';
      if (recordKind !== 'new') recordKind = 'warn';
    }
    if (state.screen === 'finished' && state.journal_version === 1) {
      const attempts = youValue + integer(state.mistakes);
      const accuracy = attempts ? Math.round(100 * youValue / attempts) + '%' : '未回答';
      resultMiss.textContent = integer(state.mistakes) + '回・' + accuracy;
      resultMiss.parentElement.firstElementChild.textContent = 'ミス・正答率';
      if (Number.isFinite(state.ghost_time)) {
        const delta = Math.round((state.ghost_time - state.elapsed) * 100);
        const gap = (Math.abs(delta) / 100).toFixed(2);
        ghost.textContent = (delta ? gap + (delta > 0 ? '秒短縮' : '秒遅れ') : '同タイム') + ' · また競う';
      } else {
        ghost.textContent = '前の自分と競う · 同じ配置';
      }
    }
    record.dataset.record = recordKind;
    reviewButton.hidden = !battle;
    if (state.screen === 'review') {
      const rows = Array.isArray(state.history) ? state.history : [];
      const key = JSON.stringify(rows);
      if (key !== historyKey) {
        historyKey = key; history.replaceChildren();
        for (const [index, row] of rows.entries()) {
          const item = E('li', row.owner === 'cpu' ? 'nr-history-cpu' : 'nr-history-you');
          add(item, E('span', 'nr-history-index', String(index + 1).padStart(2, '0')), E('strong', '', row.number), E('span', '', row.owner === 'cpu' ? 'CPU' : 'YOU'), E('span', '', formatTime(row.seconds)));
          history.append(item);
        }
      }
      const own = rows.filter(row => row.owner === 'you');
      reviewSummary.textContent = own.length ? `あなたが見つけた数字：${own.length}個。最速 ${formatTime(Math.min(...own.map(row => finite(row.seconds))))}。青があなた、ピンクがCPUです。` : 'ピンクがCPUの獲得した数字です。ゆったりモードで練習してみよう。';
    }
    if (state.screen === 'review' && state.history?.length) {
      const misses = state.history.filter(step => step.mistakes);
      const slow = state.history.filter(step => step.owner === 'you').sort((a,b) => b.seconds - a.seconds)[0];
      if (misses.length) reviewSummary.textContent += '　ミスしたお題 ' + misses.map(row => row.number).join('・');
      else if (slow) reviewSummary.textContent += '　最も時間をかけた数字は ' + slow.number + '（' + formatTime(slow.seconds) + '）';
    }
    const nextAnnouncement = playing ? `次の数字は${state.target}。${integer(state.completed)}個見つけました。ミス${integer(state.mistakes)}回。${stageGuidance}` : state.screen === 'finished' ? `${resultTitle.textContent} ${resultScore.textContent}` : state.screen === 'confirm' ? confirmTitle.textContent : '';
    if (nextAnnouncement !== announcement) { announcement = nextAnnouncement; live.textContent = announcement; }
    if (changedScreen) {
      // Remember the board cell that had focus before pause/overlays hide it, so
      // resume can restore keyboardCell instead of #41 play-start first-cell jump.
      if (previousScreen === 'playing' && focusedIndex >= 0) keyboardCell = focusedIndex;
      screenMap[state.screen].scrollTop = 0;
      // Result→replay: land on primary retry so Enter/Space restarts without Tab hunting.
      if (state.screen === 'finished' && previousScreen) {
        resultRetry.focus({preventScroll: true});
      } else if (state.screen === 'confirm' && previousScreen) {
        // Pause hides confirmYes (nr-primary); land on visible resume 「プレイを続ける」.
        // Retry/title keep confirmYes (affirmative 「はい」/やり直す/戻る). Avoid Tab hunting
        // and never focus a [hidden] control. Esc toggle (#16) stays key-driven.
        const focusTarget = state.confirm_action === 'pause' ? confirmNo : confirmYes;
        focusTarget.focus({preventScroll: true});
      } else if (state.screen === 'help' && previousScreen) {
        helpBack.focus({preventScroll: true});
      } else if (state.screen === 'home' && previousScreen) {
        // Game chooser: land on first enabled .nr-game-card so keyboard users can
        // Enter without Tab hunting past header chrome (♪ / ゲーム選択). Picture
        // may be disabled when shiritori is unavailable — fall through to numbers.
        // Same-screen home updates leave mouse/touch alone (changedScreen gate).
        const homeCard = [pictureGame, numberGame].find(card => !card.disabled);
        if (homeCard) homeCard.focus({preventScroll: true});
      } else if (state.screen === 'ready' && previousScreen) {
        // Mode select: land on primary start 「1から順番」 so keyboard users can
        // Enter without Tab hunting past kind/range/difficulty. Same-screen ready
        // updates leave mouse/touch alone (changedScreen gate). Confirm/help are
        // other screens — their entry branches above stay authoritative.
        ordered.focus({preventScroll: true});
      } else if (state.screen === 'review' && previousScreen) {
        // Battle review: land on primary 「結果へ戻る」 (parity with help #43).
        // Explicit path — do not rely on the hidden-activeElement reclaim fallback.
        reviewBack.focus({preventScroll: true});
      } else if ((state.screen === 'countdown' || state.screen === 'resuming') && previousScreen) {
        // Countdown: land on 「モード選択へ」 so keyboard users can cancel without Tab
        // hunting past header chrome. Resuming hides that button — reclaim onto the
        // countdown heading (not a hidden control / ♪). Play-start #41
        // (countdown→playing first playable cell) stays on the playing branch below.
        // Same-screen countdown ticks leave mouse/touch alone (changedScreen gate).
        if (state.screen === 'countdown' && !countTitle.hidden) {
          countTitle.focus({preventScroll: true});
        } else {
          countLabel.tabIndex = -1;
          countLabel.focus({preventScroll: true});
        }
      } else if (state.screen === 'playing' && previousScreen) {
        const resumeFrom = previousScreen === 'resuming' || previousScreen === 'confirm';
        if (resumeFrom) {
          // Pause→resume: restore prior keyboardCell / focused .nr-cell when still
          // playable; otherwise nearest playable. Do not re-fire play-start focus.
          let idx = (keyboardCell >= 0 && cells[keyboardCell] && !cells[keyboardCell].cell.disabled)
            ? keyboardCell
            : cells.findIndex(item => !item.cell.disabled);
          if (idx >= 0) {
            keyboardCell = idx;
            cells[idx].cell.focus({preventScroll: true});
          } else {
            const focusTarget = play.querySelector('.nr-target, h1, button:not(:disabled)');
            if (focusTarget) { if (focusTarget.tagName !== 'BUTTON') focusTarget.tabIndex = -1; focusTarget.focus({preventScroll: true}); }
          }
        } else {
          // Play start (countdown/ready/…): land on first playable .nr-cell so arrow
          // nav has a clear origin without Tab hunting (parity with shiritori #35).
          // Confirm/help overlays are other screens — never steal focus onto cells
          // while they show. Same-screen updates leave mouse/touch focus alone.
          const playable = cells.findIndex(item => !item.cell.disabled);
          if (playable >= 0) {
            keyboardCell = playable;
            cells[playable].cell.focus({preventScroll: true});
          } else {
            const focusTarget = play.querySelector('.nr-target, h1, button:not(:disabled)');
            if (focusTarget) { if (focusTarget.tagName !== 'BUTTON') focusTarget.tabIndex = -1; focusTarget.focus({preventScroll: true}); }
          }
        }
      } else if (previousScreen && document.activeElement && app.contains(document.activeElement) && document.activeElement.closest('[hidden]')) {
        const focusTarget = screenMap[state.screen].querySelector('button.nr-primary:not([hidden]):not(:disabled), h1, .nr-target, button:not([hidden]):not(:disabled)');
        if (focusTarget) { if (focusTarget.tagName !== 'BUTTON') focusTarget.tabIndex = -1; focusTarget.focus({preventScroll: true}); }
      }
    }
    previousScreen = state.screen;
    // Reveal only after a whole valid snapshot rendered successfully.
    if (!active) {
      active = true; app.hidden = false; root.setAttribute('data-modern-active', 'true');
      root.setAttribute('data-modern-ready', 'true');
      if (window.parent !== window) window.parent.postMessage({type: 'number-rush-modern-ready'}, location.origin);
    }
  }
  function fallback() {
    window.groveAudio?.fallback();
    active = false; app.hidden = true; root.removeAttribute('data-modern-active');
    root.setAttribute('data-modern-ready', 'false');
    setScrollLock(false);
    if (window.parent !== window) window.parent.postMessage({type: 'number-rush-modern-fallback'}, location.origin);
  }
  function safeUpdate() {
    try { update(); } catch (error) { fallback(); console.warn('Modern view unavailable; using Pyxel.', error); }
  }
  // Keep Tab/Shift+Tab inside modal and result controls. The home and ready
  // pages remain non-modal, so native Tab can reach the shared header.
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
  function dialogTrapRoot(screen) {
    if (screen === 'confirm') return confirm;
    if (screen === 'help') return helpScreen;
    if (screen === 'finished') return finished;
    if (screen === 'review') return review;
    // Countdown cancel-only (#57 / entry #55): trap on the shared countdown
    // section. Resuming reuses the same DOM; button hide is handled in stops.
    if (screen === 'countdown' || screen === 'resuming') return countdown;
    return null;
  }
  function dialogTrapStops(screen) {
    if (screen === 'countdown' || screen === 'resuming') {
      // Cancel-only ring: visible 「モード選択へ」. Resuming hides that button —
      // reclaim onto the countdown heading (tabIndex -1) so Tab cannot escape to
      // ♪. Entry focus (#55) and play-start #41 / resume #42 stay intact.
      const stops = dialogTabStops(countdown);
      if (stops.length) return stops;
      countLabel.tabIndex = -1;
      return [countLabel];
    }
    const root = dialogTrapRoot(screen);
    return root ? dialogTabStops(root) : [];
  }
  // Pyxel also listens for keypress and can cancel the browser's native
  // Enter activation. Keep the default action inside the modern UI intact.
  app.addEventListener('keypress', event => { event.stopPropagation(); });
  // Holding Enter must not activate the next number, refill or replay button.
  // Holding Escape must not both pause and resume the same round.
  app.addEventListener('keydown', event => {
    if (event.repeat && (event.key === 'Enter' || event.key === 'Escape')) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (event.key === 'Escape') {
      // Toggle pause while playing; dismiss confirm without accepting quit/retry;
      // dismiss help via the same 「戻る」 path (parity shiritori help Esc / #16).
      if (state?.screen === 'playing') { event.preventDefault(); command('pause'); }
      else if (state?.screen === 'confirm') {
        event.preventDefault();
        command(state?.confirm_action === 'pause' ? 'yes' : 'no');
      } else if (state?.screen === 'help') {
        event.preventDefault();
        command('back');
      }
    } else if (dialogTrapRoot(state?.screen) && event.key === 'Tab') {
      // Cycle visible confirm/help/finished/review/countdown controls
      // only (#45/#47/#48/#52/#57). Esc (#16 help→back / confirm), entry (#43 help→戻る), finished
      // replay focus+Enter (#17), ready 「1から順番」 (#50), home first-card (#51),
      // countdown 「モード選択へ」 (#55), and pause→resume cell restore (#42) stay
      // intact. Resuming reclaims the heading when cancel is hidden.
      const stops = dialogTrapStops(state.screen);
      if (stops.length) {
        event.preventDefault();
        const active = document.activeElement;
        let idx = stops.indexOf(active);
        if (event.shiftKey) idx = idx <= 0 ? stops.length - 1 : idx - 1;
        else idx = (idx < 0 || idx === stops.length - 1) ? 0 : idx + 1;
        stops[idx].focus({preventScroll: true});
      }
    } else if (state?.screen === 'shiritori' && event.key === 'Tab') {
      // Reclaim Tab when focus escaped to header chrome during a sh overlay (#46),
      // or finished result (#48 parity). Setup deliberately uses native Tab. In-page focus is
      // trapped by shiritori's own page keydown handler.
      if (shiritori && !shiritori.page.contains(document.activeElement)) {
        shiritori.trapOverlayTab?.(event);
      }
    } else if (state?.screen === 'playing') {
      if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) {
        event.preventDefault();
        const focused = cells.findIndex(item => item.cell === document.activeElement);
        const next = nextPlayable(cells.map(item => !item.cell.disabled), focused >= 0 ? focused : keyboardCell, event.key);
        if (next >= 0) { keyboardCell = next; cells[next].cell.focus({preventScroll: true}); }
      } else if ((event.key === 'Enter' || event.key === ' ') && document.activeElement?.tagName !== 'BUTTON') {
        event.preventDefault();
        const index = !cells[keyboardCell].cell.disabled ? keyboardCell : cells.findIndex(item => !item.cell.disabled);
        if (index >= 0 && !event.repeat) { keyboardCell = index; cells[index].cell.focus({preventScroll: true}); command('cell', undefined, index); }
      }
    } else if (state?.screen === 'finished' && (event.key === 'Enter' || event.key === ' ') && !event.repeat) {
      // Primary path is retry; leave title/review/header buttons on their native click.
      const active = document.activeElement;
      const onVisibleButton = active?.tagName === 'BUTTON' && app.contains(active) && !active.closest('[hidden]');
      if (!onVisibleButton) { event.preventDefault(); command('retry'); }
    }
    // Prevent Pyxel's legacy key handlers from processing the same event.
    event.stopPropagation();
  });
  new MutationObserver(records => {
    if (records.some(record => record.attributeName === 'data-modern-ready') && root.getAttribute('data-modern-ready') === 'false') {
      // Do not re-enable from the stale snapshot that preceded a backend error.
      if (active) fallback();
      return;
    }
    if (records.some(record => record.attributeName === 'data-modern-state')) safeUpdate();
  }).observe(root, {attributes: true, attributeFilter: ['data-modern-state', 'data-modern-ready']});
  media.addEventListener('change', () => { if (active) safeUpdate(); });
  safeUpdate();
})();
