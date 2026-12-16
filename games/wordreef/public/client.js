/* Wordreef client */
(() => {
  'use strict';
  const R = window.Rules;
  const $ = (id) => document.getElementById(id);
  const store = {
    get(k, s = localStorage) { try { return s.getItem(k); } catch { return null; } },
    set(k, v, s = localStorage) { try { s.setItem(k, v); } catch {} },
  };

  // ---------- identity (per tab, so two tabs = two players) ----------
  let pid = store.get('wordreef.pid', sessionStorage);
  if (!pid) { pid = 'p' + Math.random().toString(36).slice(2, 12); store.set('wordreef.pid', pid, sessionStorage); }

  let ws = null, S = null, timeOffset = 0;
  let joinMsg = null, retry = 0;
  let rackOrder = [];
  const pending = new Map();      // "r,c" -> { tileId, letter }
  let selectedId = null;
  let swapMode = false; const swapSel = new Set();
  let ghostCells = new Set();
  let seenMove = 0, endShownFor = null, lastLogLen = 0;
  let muted = store.get('wordreef.muted') === '1';
  let pendingWild = null;
  let inkMode = false;
  let lastInkSplat = null;
  let lastPreviewSent = '';
  const seenTiles = new Set();

  // ---------- ocean bubbles ----------
  const bub = document.querySelector('.bubbles');
  for (let i = 0; i < 22; i++) {
    const b = document.createElement('div');
    b.className = 'bubble';
    const s = 4 + Math.random() * 14;
    Object.assign(b.style, { width: s + 'px', height: s + 'px', left: Math.random() * 100 + '%', animationDuration: 10 + Math.random() * 18 + 's', animationDelay: -Math.random() * 25 + 's' });
    bub.appendChild(b);
  }

  // ---------- sea life ----------
  const FISH = (col) => `<svg class="body" viewBox="0 0 64 32" width="100%" height="100%"><path d="M4 16 Q20 2 40 6 Q54 9 60 16 Q54 23 40 26 Q20 30 4 16Z" fill="${col}"/><path d="M4 16 L-6 6 L-3 16 L-6 26Z" fill="${col}" transform="translate(6 0)"/><circle cx="48" cy="14" r="2.4" fill="#04142a"/></svg>`;
  const TURTLE = `<svg class="body" viewBox="0 0 80 50" width="100%" height="100%"><ellipse cx="38" cy="26" rx="24" ry="15" fill="#3f8f6e"/><ellipse cx="38" cy="26" rx="17" ry="10" fill="#2f6f55"/><circle cx="66" cy="24" r="7" fill="#5aa982"/><path d="M24 14 L12 4 L28 12Z M24 38 L12 48 L28 40Z M50 14 L58 4 L54 15Z M50 38 L58 48 L54 37Z" fill="#5aa982"/></svg>`;
  const JELLY = (col) => `<svg viewBox="0 0 40 70" width="100%" height="100%"><path d="M4 22 Q4 2 20 2 Q36 2 36 22 Q28 18 20 22 Q12 18 4 22Z" fill="${col}" opacity=".85"/><path d="M10 22 q-3 14 2 28 M17 22 q3 16 -2 34 M24 22 q-3 16 2 30 M31 22 q3 12 -1 24" stroke="${col}" stroke-width="2" fill="none" opacity=".6"/></svg>`;
  const crE = document.querySelector('.creatures');
  const fishCols = ['#ffb36b', '#7ae7e0', '#ff8fa3', '#ffd166', '#b79bff'];
  for (let i = 0; i < 7; i++) {
    const d = document.createElement('div');
    const w = 30 + Math.random() * 40;
    d.className = 'creature swim' + (i % 2 ? ' rev' : '');
    Object.assign(d.style, { top: 8 + Math.random() * 80 + '%', width: w + 'px', height: w / 2 + 'px', animationDuration: 28 + Math.random() * 30 + 's', animationDelay: -Math.random() * 50 + 's' });
    d.innerHTML = FISH(fishCols[i % fishCols.length]);
    crE.appendChild(d);
  }
  { const t = document.createElement('div'); t.className = 'creature swim'; Object.assign(t.style, { top: '70%', width: '110px', height: '68px', animationDuration: '75s', animationDelay: '-20s', opacity: .35 }); t.innerHTML = TURTLE; crE.appendChild(t); }
  for (let i = 0; i < 3; i++) {
    const j = document.createElement('div'); j.className = 'creature jelly';
    Object.assign(j.style, { left: [6, 88, 70][i] + '%', top: [30, 55, 12][i] + '%', width: '34px', height: '60px', animationDuration: 5 + i * 1.5 + 's', opacity: .4 });
    j.innerHTML = JELLY(['#ff9ad5', '#b79bff', '#7ae7e0'][i]); crE.appendChild(j);
  }
  const CHEST_COLORS = { bronze: ['#7a4a22', '#a8683a', '#cd8a4f'], silver: ['#5d6b7c', '#8794a6', '#e8eef5'], gold: ['#8a4b1f', '#b5652b', '#ffd166'], legendary: ['#3b1d66', '#6b3fb8', '#f3d6ff'] };
  const chestSVG = (tier = 'bronze') => { const [a, b, band] = CHEST_COLORS[tier] || CHEST_COLORS.bronze; return `<svg viewBox="0 0 40 34"><rect x="3" y="14" width="34" height="18" rx="3" fill="${a}"/><path d="M3 15 Q3 3 20 3 Q37 3 37 15Z" fill="${b}"/><rect x="3" y="13" width="34" height="4" fill="${band}"/><rect x="17" y="3" width="6" height="29" fill="${band}" opacity=".9"/><rect x="16.5" y="14" width="7" height="8" rx="1.5" fill="#fff8e0" stroke="${a}"/></svg>`; };

  // ---------- sound ----------
  let actx = null;
  function tone(freq, dur = 0.12, type = 'sine', vol = 0.12, when = 0) {
    if (muted) return;
    try {
      actx = actx || new (window.AudioContext || window.webkitAudioContext)();
      const t = actx.currentTime + when;
      const o = actx.createOscillator(), g = actx.createGain();
      o.type = type; o.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g).connect(actx.destination); o.start(t); o.stop(t + dur + 0.02);
    } catch {}
  }
  const sfx = {
    place: () => tone(520 + Math.random() * 80, 0.08, 'triangle', 0.1),
    lift: () => tone(380, 0.06, 'sine', 0.06),
    play: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.18, 'triangle', 0.1, i * 0.07)),
    turn: () => { tone(880, 0.12, 'sine', 0.12); tone(1320, 0.16, 'sine', 0.08, 0.1); },
    err: () => tone(180, 0.2, 'square', 0.06),
    tick: () => tone(1000, 0.04, 'square', 0.03),
    win: () => [523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, 0.3, 'triangle', 0.12, i * 0.11)),
    chest: () => [784, 988, 1175, 1568].forEach((f, i) => tone(f, 0.14, 'square', 0.05, i * 0.06)),
    power: () => { tone(300, 0.3, 'sawtooth', 0.04); tone(600, 0.25, 'sine', 0.1, 0.08); tone(900, 0.3, 'sine', 0.08, 0.16); },
  };
  $('muteBtn').textContent = muted ? '🔇' : '🔊';
  $('muteBtn').onclick = () => { muted = !muted; store.set('wordreef.muted', muted ? '1' : '0'); $('muteBtn').textContent = muted ? '🔇' : '🔊'; };

  // ---------- toast / confetti ----------
  let toastT;
  function toast(msg, err) {
    const t = $('toast'); t.textContent = msg; t.className = 'toast show' + (err ? ' err' : '');
    clearTimeout(toastT); toastT = setTimeout(() => (t.className = 'toast'), 2600);
  }
  function confetti(n = 140) {
    const cv = $('confetti'), ctx = cv.getContext('2d');
    cv.width = innerWidth; cv.height = innerHeight;
    const cols = ['#ffd166', '#2ec4b6', '#ff7a6b', '#b79bff', '#7ae7e0', '#fff6e6'];
    const ps = Array.from({ length: n }, () => ({ x: innerWidth / 2 + (Math.random() - 0.5) * 200, y: innerHeight * 0.45, vx: (Math.random() - 0.5) * 16, vy: -Math.random() * 16 - 4, r: Math.random() * 6 + 3, c: cols[(Math.random() * cols.length) | 0], a: Math.random() * 6, life: 0 }));
    let f = 0;
    (function step() {
      ctx.clearRect(0, 0, cv.width, cv.height);
      for (const p of ps) { p.vy += 0.4; p.vx *= 0.99; p.x += p.vx; p.y += p.vy; p.a += 0.2; ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.a); ctx.fillStyle = p.c; ctx.fillRect(-p.r, -p.r / 2, p.r * 2, p.r); ctx.restore(); }
      if (++f < 150) requestAnimationFrame(step); else ctx.clearRect(0, 0, cv.width, cv.height);
    })();
  }

  // ---------- landing ----------
  const params = new URLSearchParams(location.search);
  const urlRoom = (params.get('room') || '').toUpperCase();
  const myName = () => store.get('wordreef.name', sessionStorage) || store.get('arcade.name') || store.get('wordreef.name') || '';
  const myAvatar = () => store.get('arcade.avatar') || '';
  // permanent per-browser player ID for the leaderboard (a tab can override it for testing)
  const myUid = () => { let u = store.get('arcade.tabuid', sessionStorage) || store.get('arcade.uid'); if (!u) { u = 'u' + Math.random().toString(36).slice(2, 12) + Date.now().toString(36).slice(-4); store.set('arcade.uid', u); } return u; };
  $('nameInput').value = myName();
  if (urlRoom) { $('codeInput').value = urlRoom; $('joinBtn').classList.add('primary'); }
  $('codeInput').addEventListener('input', (e) => (e.target.value = e.target.value.toUpperCase().replace(/[^A-Z]/g, '')));
  function getName() {
    const n = $('nameInput').value.trim();
    if (!n) { $('nameInput').focus(); toast('Type your name first', true); return null; }
    store.set('wordreef.name', n); store.set('wordreef.name', n, sessionStorage); return n;
  }
  $('createBtn').onclick = () => { const name = getName(); if (name) connect({ type: 'create', name, pid, avatar: myAvatar(), uid: myUid() }); };
  $('joinBtn').onclick = () => {
    const name = getName(); const code = $('codeInput').value.trim();
    if (!name) return; if (code.length !== 4) return toast('Room codes are 4 letters', true);
    connect({ type: 'join', code, name, pid, avatar: myAvatar(), uid: myUid() });
  };
  $('codeInput').addEventListener('keydown', (e) => e.key === 'Enter' && $('joinBtn').click());
  $('nameInput').addEventListener('keydown', (e) => e.key === 'Enter' && (urlRoom ? $('joinBtn') : $('createBtn')).click());
  // auto-rejoin after a refresh in the same tab
  const rejoin = store.get('wordreef.room', sessionStorage);
  if (rejoin && (!urlRoom || urlRoom === rejoin) && myName()) setTimeout(() => connect({ type: 'join', code: rejoin, name: myName(), pid, avatar: myAvatar(), uid: myUid() }), 0);
  // arriving from the arcade hub: ?new=1 creates a room, ?room=CODE joins it straight away
  else if (urlRoom && myName()) setTimeout(() => connect({ type: 'join', code: urlRoom, name: myName(), pid, avatar: myAvatar(), uid: myUid() }), 0);
  else if (params.get('new') && myName()) setTimeout(() => connect({ type: 'create', name: myName(), pid, avatar: myAvatar(), uid: myUid() }), 0);

  // ---------- socket ----------
  function connect(msg) {
    try { const tok = localStorage.getItem('arcade.token'); if (tok) msg.token = tok; } catch {}
    joinMsg = msg;
    if (ws) { ws.onclose = null; ws.close(); }
    ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws/wordreef');
    ws.onopen = () => { retry = 0; ws.send(JSON.stringify(joinMsg)); };
    ws.onmessage = (e) => onMessage(JSON.parse(e.data));
    ws.onclose = () => {
      if (!S) return;
      toast('Connection lost — reconnecting…', true);
      setTimeout(() => connect({ type: 'join', code: S.code, name: myName() || 'Diver', pid, avatar: myAvatar(), uid: myUid() }), Math.min(5000, 500 * ++retry));
    };
  }
  const sendMsg = (m) => ws && ws.readyState === 1 && ws.send(JSON.stringify(m));

  function onMessage(m) {
    switch (m.type) {
      case 'joined':
        store.set('wordreef.room', m.code, sessionStorage);
        history.replaceState(null, '', '?room=' + m.code);
        $('landing').classList.add('hidden'); $('game').classList.remove('hidden');
        break;
      case 'state': onState(m); break;
      case 'error':
        sfx.err(); toast(m.msg, true);
        if (m.fatal) { store.set('wordreef.room', '', sessionStorage); }
        if (m.badWords) flashBad(m.badWords);
        break;
      case 'toast': toast(m.msg); break;
      case 'hint':
        recall();
        for (const p of m.placements) pending.set(p.r + ',' + p.c, { tileId: p.tileId, letter: p.letter });
        afterPendingChange();
        toast(`💡 Try ${m.words[0]} for ${m.total} points! (${m.left} hint${m.left === 1 ? '' : 's'} left)`);
        break;
      case 'preview':
        ghostCells = new Set(m.cells.map((c) => c.r + ',' + c.c));
        renderBoard();
        break;
      case 'react': showReact(m.pid, m.emoji); break;
      case 'bounty':
        sfx.chest(); setTimeout(sfx.win, 250);
        callout('BOUNTY!');
        toast(`🎯 Secret bounty done: ${m.text} (+${m.pts}, revealed at the end)`);
        break;
      case 'event': showEvent(m); break;
      case 'bossHit': bossHit(m); break;
      case 'bossAttack': bossAttack(m); break;
      case 'champion': {
        const p = S && S.players.find((x) => x.id === m.pid);
        if (p) { toast(`👑 ${p.name} is round champion with ${m.word}! +${m.points}`); showReact(m.pid, '👑'); tone(660, 0.15, 'triangle', 0.1); tone(990, 0.2, 'triangle', 0.1, 0.12); }
        break;
      }
      case 'bountyOther': {
        const p = S && S.players.find((x) => x.id === m.pid);
        if (p) { toast(`🎯 ${p.name} completed a secret bounty!`); showReact(m.pid, '🎯'); sfx.chest(); }
        break;
      }
      case 'bitten': {
        const p = S && S.players.find((x) => x.id === m.by);
        sfx.err(); tone(140, 0.35, 'sawtooth', 0.08);
        document.body.classList.remove('bitten'); void document.body.offsetWidth; document.body.classList.add('bitten');
        const f = document.createElement('div'); f.className = 'bite-flash'; document.body.appendChild(f); setTimeout(() => f.remove(), 950);
        toast(m.by === 'boss' ? `🌀 ${S.boss ? S.boss.name : 'The boss'}'s whirlpool dragged away your ${m.letter}!` : `🦈 ${p ? p.name : 'A shark'} bit your ${m.letter}!`, true);
        break;
      }
      case 'power': {
        const info = R.POWERS[m.power];
        sfx.power(); showReact(m.pid, info.icon);
        const p = S && S.players.find((x) => x.id === m.pid);
        if (m.boss) { if (m.pid !== S.you) toast(m.power === 'shark' ? `🦈 ${p ? p.name : ''} sent a shark at the boss!` : `🐙 ${p ? p.name : ''} blinded the boss!`); break; }
        const tgt = m.target && S.players.find((x) => x.id === m.target);
        if (m.power === 'shark' && tgt) {
          showReact(m.target, m.blocked ? '🪸' : '🦈');
          if (m.blocked) { toast(`🪸 ${tgt.name}'s Coral Shield blocked ${p ? p.name : ''}'s Shark Bite!`); tone(900, 0.2, 'triangle', 0.1); }
          else if (m.target !== S.you && m.pid !== S.you) toast(`🦈 ${p.name} bit a shell off ${tgt.name}!`);
        } else if (m.power === 'ink') {
          lastInkSplat = m.r + ',' + m.c;
          if (m.pid !== S.you) toast(`🐙 ${p ? p.name : ''} inked a square!`);
          tone(220, 0.25, 'sine', 0.1); tone(160, 0.3, 'sine', 0.08, 0.1);
        } else if (p && m.pid !== S.you) toast(`${p.name} used ${info.icon} ${info.name}!`);
        break;
      }
    }
  }

  // ---------- state ----------
  const me = () => S && S.players.find((p) => p.id === S.you);
  const myTurn = () => S && S.status === 'playing' && S.turnPid === S.you;
  const rackTile = (id) => S && S.rack.find((t) => t.id === id);

  function onState(st) {
    const prevTurn = S && S.turnPid;
    const prevStatus = S && S.status;
    S = st;
    timeOffset = Date.now() - st.now;
    // reconcile rack order and pending tiles
    const ids = new Set(S.rack.map((t) => t.id));
    rackOrder = rackOrder.filter((id) => ids.has(id));
    for (const t of S.rack) if (!rackOrder.includes(t.id)) rackOrder.push(t.id);
    for (const [k, p] of pending) { const [r, c] = k.split(',').map(Number); if (!ids.has(p.tileId) || S.board[r][c]) pending.delete(k); }
    for (const id of [...swapSel]) if (!ids.has(id)) swapSel.delete(id);
    if (S.status !== 'playing' || S.turnPid !== S.you) inkMode = false;
    if (selectedId && !ids.has(selectedId)) selectedId = null;
    if (S.turnPid !== prevTurn) { ghostCells = new Set(); lastPreviewSent = ''; if (myTurn()) { sfx.turn(); sendPreview(); } }
    if (!myTurn()) { swapMode = false; swapSel.clear(); }
    if (S.status === 'playing' && prevStatus !== 'playing') { seenMove = 0; endShownFor = null; $('endModal').classList.add('hidden'); }

    render();

    let popped = false;
    if (S.lastMove && S.lastMove.moveNo > seenMove) {
      seenMove = S.lastMove.moveNo;
      if (prevStatus != null) { showScorePop(S.lastMove); popped = true; } // skip the pop on the very first state after joining
    }
    if (S.status === 'playing' && S.turnPid !== prevTurn) setTimeout(turnSplash, popped ? 1700 : 150);
    if (S.status === 'ended' && endShownFor !== S.moveNo) { endShownFor = S.moveNo; setTimeout(showEnd, 1200); }
  }

  // ---------- rendering ----------
  const boardEl = $('board');
  const cells = [];
  for (let r = 0; r < R.SIZE; r++) for (let c = 0; c < R.SIZE; c++) {
    const d = document.createElement('div');
    d.className = 'cell'; d.dataset.r = r; d.dataset.c = c;
    boardEl.appendChild(d); cells.push(d);
  }

  function tileHTML(t, extra = '') {
    const letter = t.letter || '';
    const tide = S && S.tide && !t.blank && letter === S.tide ? ' tideT' : '';
    return `<div class="tile${t.blank ? ' wild' : ''}${tide} ${extra}" data-id="${t.id || ''}"><span class="L">${letter || '✦'}</span>${t.blank ? '' : `<span class="V">${t.value}</span>`}</div>`;
  }

  function premTitle(pr) {
    if (!pr) return '';
    const I = R.PREMIUM_INFO[pr];
    return pr === 'S' ? 'Heart: first word goes here (2× word)' : `${I.name}: ${I.letter > 1 ? I.letter + '× letter' : I.word + '× word'}`;
  }

  function renderBoard() {
    if (!S) return;
    const PREM = S.premiums || R.PREMIUMS;
    const ev = S.event;
    const jelly = new Set((ev && ev.kind === 'jelly' ? ev.cells : []).map((q) => q.r + ',' + q.c));
    const sharkZ = new Set((ev && ev.kind === 'sharks' ? ev.cells : []).map((q) => q.r + ',' + q.c));
    const chestTier = new Map((S.chests || []).map((q) => [q.r + ',' + q.c, q.tier || 'bronze']));
    const golden = new Set(S.players.filter((pp) => pp.skin === 'gold').map((pp) => pp.id));
    const fresh = new Set((S.lastMove && S.lastMove.moveNo > (renderBoard.animated || 0) ? S.lastMove.cells : []).map((c) => c.r + ',' + c.c));
    const freshColor = S.lastMove ? (S.players.find((p) => p.id === S.lastMove.pid) || {}).color : null;
    if (S.lastMove) renderBoard.animated = S.lastMove.moveNo;
    const lastCells = new Set((S.lastMove ? S.lastMove.cells : []).map((c) => c.r + ',' + c.c));
    const chests = new Set((S.chests || []).map((c) => c.r + ',' + c.c));
    const inks = new Set((S.inks || []).map((c) => c.r + ',' + c.c));
    boardEl.classList.toggle('ink-mode', inkMode);
    for (const d of cells) {
      const r = +d.dataset.r, c = +d.dataset.c, k = r + ',' + c;
      const pr = PREM[r][c];
      const bt = S.board[r][c];
      const pend = pending.get(k);
      let cls = 'cell' + (pr ? ' ' + pr : '');
      let html = '';
      if (bt) {
        html = tileHTML(bt, (fresh.has(k) ? 'fresh' : '') + (lastCells.has(k) ? ' last' : '') + (golden.has(bt.by) ? ' golden' : ''));
      } else if (pend) {
        const t = rackTile(pend.tileId);
        html = tileHTML({ ...t, letter: t.blank ? pend.letter : t.letter }, 'pending' + (chests.has(k) ? ' onChest' : ''));
      } else if (inks.has(k)) {
        cls += ' inked' + (lastInkSplat === k ? ' splat' : '');
        html = '';
      } else if (chests.has(k)) {
        cls += ' chest ' + chestTier.get(k);
        html = `<div class="chest-ico">${chestSVG(chestTier.get(k))}</div>`;
        if (ghostCells.has(k)) cls += ' ghost';
      } else if (sharkZ.has(k)) {
        cls += ' sharkzone';
        html = '<span class="fin">🦈</span>';
        if (ghostCells.has(k)) cls += ' ghost';
      } else {
        html = pr ? R.PREMIUM_INFO[pr].short : '';
        if (jelly.has(k)) { cls += ' jelly'; html = '<span class="jf">🪼</span>'; }
        if (ghostCells.has(k)) cls += ' ghost';
      }
      const title = jelly.has(k) ? 'Jellyfish: 2× word this round' : sharkZ.has(k) ? 'Shark Waters: −5 per shell this round' : chestTier.has(k) ? `${R.CHEST_TIERS[chestTier.get(k)].name} treasure chest — cover it to open` : premTitle(pr);
      if (d.title !== title) d.title = title;
      if (d.className !== cls) d.className = cls;
      if (d._html !== html) { d.innerHTML = html; d._html = html; }
      if (lastCells.has(k) && freshColor) d.style.setProperty('--pc', freshColor); else d.style.removeProperty('--pc');
    }
  }

  function renderRack() {
    const rack = $('rack');
    rack.style.setProperty('--n', String(rackOrder.length));
    const inPending = new Set([...pending.values()].map((p) => p.tileId));
    rack.innerHTML = '';
    let fresh = 0;
    for (const id of rackOrder) {
      if (inPending.has(id)) continue;
      const t = rackTile(id); if (!t) continue;
      const slot = document.createElement('div');
      slot.className = 'slot';
      const isNew = !seenTiles.has(id);
      slot.innerHTML = tileHTML(t, (selectedId === id ? 'sel' : '') + (swapSel.has(id) ? ' swapSel' : '') + (isNew ? ' drawn' : ''));
      if (isNew) { seenTiles.add(id); slot.firstChild.style.animationDelay = fresh++ * 70 + 'ms'; }
      rack.appendChild(slot);
    }
  }

  function renderPlayers() {
    const ul = $('playerList');
    const existing = new Map([...ul.children].map((li) => [li.dataset.pid, li]));
    const keep = new Set();
    for (const p of S.players) {
      keep.add(p.id);
      let li = existing.get(p.id);
      if (!li) {
        li = document.createElement('li'); li.dataset.pid = p.id;
        li.innerHTML = `<div class="av"><svg viewBox="0 0 48 48"><circle class="ring-bg" cx="24" cy="24" r="21"/><circle class="ring" cx="24" cy="24" r="21" stroke-dasharray="132" stroke-dashoffset="132"/></svg><span class="emo"></span></div>
          <div class="pl-info"><div class="pl-name"></div><div class="pl-sub"></div></div><div class="pl-score"></div>`;
        ul.appendChild(li);
      }
      li.className = 'pl' + (S.turnPid === p.id ? ' turn' : '') + (p.connected && !p.surrendered ? '' : ' off');
      li.querySelector('.av').style.background = p.color + '33';
      li.querySelector('.av').style.boxShadow = `inset 0 0 0 2px ${p.color}`;
      li.querySelector('.emo').textContent = p.avatar;
      li.querySelector('.pl-name').innerHTML = `${esc(p.name)}${p.id === S.you ? ' <span class="badge">you</span>' : ''}${p.id === S.hostId ? ' <span class="badge host">host</span>' : ''}`;
      li.querySelector('.pl-sub').innerHTML = S.status === 'lobby' ? (p.connected ? 'ready' : 'away') :
        (p.surrendered ? '<span class="gave-up">🏳️ surrendered</span>' : '') + `<span>${p.rackCount} shells</span>${p.streak > 1 ? `<span class="streak">≋×${p.streak}</span>` : ''}${(p.powers || []).length ? `<span class="pl-pw">${p.powers.map((k) => R.POWERS[k].icon).join('')}</span>` : ''}${S.mode === 'boss' && S.status !== 'lobby' ? `<span class="dmgs" title="Damage dealt to the boss">⚔${p.damage || 0}</span>` : ''}${p.riptide ? '<span class="riptide-on">🌊 ×2</span>' : ''}${p.bountyCount ? `<span class="bty" title="Secret bounties completed">🎯${p.bountyDone}/${p.bountyCount}</span>` : ''}`;
      const sc = li.querySelector('.pl-score');
      if (sc.textContent !== String(p.score)) {
        const old = Number(sc.textContent);
        sc.textContent = p.score;
        if (sc.textContent && p.score > old && p.lastGain) {
          const g = document.createElement('span'); g.className = 'gain'; g.textContent = '+' + p.lastGain; li.appendChild(g); setTimeout(() => g.remove(), 1700);
        }
      }
    }
    for (const [id, li] of existing) if (!keep.has(id)) li.remove();
    // keep DOM order == turn order
    S.players.forEach((p, i) => { const li = ul.querySelector(`[data-pid="${p.id}"]`); if (ul.children[i] !== li) ul.insertBefore(li, ul.children[i]); });
  }

  function renderLog() {
    const ol = $('logList');
    if (S.log.length === lastLogLen && ol.children.length) return;
    lastLogLen = S.log.length;
    ol.innerHTML = S.log.map((e) => {
      const p = S.players.find((x) => x.id === e.pid);
      const bon = (e.bonuses || []).map((b) => `<span class="bon">${esc(b)}</span>`).join('');
      return `<li class="${e.kind}" style="--pc:${p ? p.color : 'transparent'}">${esc(e.text)}${bon}</li>`;
    }).join('');
    ol.scrollTop = ol.scrollHeight;
  }

  function render() {
    $('roomCode').textContent = S.code;
    $('tideLetter').textContent = S.tide || '–';
    $('bagCount').textContent = S.bagCount;
    $('roundNum').textContent = S.status === 'lobby' ? S.round : `${Math.min(S.round, S.maxRounds)}/${S.maxRounds}`;
    const chip = $('eventChip');
    if (S.event && S.status === 'playing') { chip.classList.remove('hidden'); chip.textContent = `${S.event.icon} ${S.event.name}`; chip.title = S.event.desc; }
    else chip.classList.add('hidden');
    const lobby = S.status === 'lobby';
    $('lobbyBox').classList.toggle('hidden', !lobby);
    const isHost = S.hostId === S.you;
    $('startBtn').classList.toggle('hidden', !isHost);
    const n = S.players.length;
    $('lobbyMsg').textContent = isHost
      ? (n < 2 ? 'Share the link — you need at least one more diver.' : `${n} divers ready. Start when everyone is in!`)
      : 'Waiting for the host to start…';
    $('startBtn').disabled = n < R.MIN_PLAYERS;
    renderLobbyCard(lobby, isHost, n);
    renderPlayers(); renderBoard(); renderRack(); renderLog(); renderControls(); renderTurn(); renderBounties(); renderBoss();
    lastInkSplat = null;
  }

  function renderBoss() {
    const b = S.boss, bar = $('bossBar');
    bar.classList.toggle('hidden', !b || S.status === 'lobby');
    if (!b) return;
    if (bar.dataset.kind !== b.kind) { bar.dataset.kind = b.kind; $('bossPortrait').innerHTML = window.BossArt[b.kind]('bar'); }
    $('bossName').textContent = `${b.name}`;
    const pct = Math.max(0, (b.hp / b.maxHp) * 100);
    $('hpFill').style.width = pct + '%'; $('hpLag').style.width = pct + '%';
    $('hpFill').classList.toggle('low', pct < 25);
    $('hpText').textContent = `${b.hp} / ${b.maxHp} HP`;
    $('bossPortrait').classList.toggle('blind', !!b.blinded);
    const roundsLeft = Math.max(0, S.maxRounds - S.round + 1);
    $('bossStatus').innerHTML = S.status !== 'playing' ? '' : b.blinded ? '😵 Blinded — skips next attack' : b.attackIn <= 1 ? '<span class="danger">⚠ Attacks after this round</span>' : `Attacks in ${b.attackIn} rounds`;
    $('bossSub').textContent = S.status === 'playing' ? `Round ${S.round} of ${S.maxRounds} · ${roundsLeft} left · long words hit harder` : '';
  }

  function renderLobbyCard(lobby, isHost, n) {
    $('lobbyCard').classList.toggle('hidden', !lobby);
    document.querySelector('.board-wrap').classList.toggle('is-lobby', lobby);
    if (!lobby) return;
    if ($('lcCode').dataset.code !== S.code) {
      $('lcCode').dataset.code = S.code;
      $('lcCode').innerHTML = S.code.split('').map((L, i) => tileHTML({ letter: L, value: (R.LETTERS[L] || [0])[0] }).replace('class="tile', `style="animation-delay:${i * 90}ms" class="tile`)).join('');
    }
    let seats = '';
    for (let i = 0; i < R.MAX_PLAYERS; i++) {
      const p = S.players[i];
      seats += p
        ? `<div class="seat on"><div class="bub" style="background:${p.color}33;border-color:${p.color}">${p.avatar}</div><span>${esc(p.name)}${p.id === S.you ? ' (you)' : ''}</span></div>`
        : `<div class="seat"><div class="bub"></div><span>open</span></div>`;
    }
    if ($('lcSeats')._html !== seats) { $('lcSeats').innerHTML = seats; $('lcSeats')._html = seats; }
    const boss = S.mode === 'boss';
    document.querySelectorAll('#lcModes button').forEach((b) => { b.classList.toggle('on', b.dataset.mode === S.mode); b.disabled = !isHost; });
    let bh = '';
    if (boss) {
      for (const [k, d] of Object.entries(R.BOSSES)) {
        const locked = d.unlock && !(S.bossWins || []).includes(d.unlock);
        bh += `<button class="bcard${S.bossKind === k ? ' on' : ''}${locked ? ' locked' : ''}" data-boss="${k}" ${isHost && !locked ? '' : 'disabled'} title="${locked ? 'Beat ' + R.BOSSES[d.unlock].name + ' to unlock' : d.blurb}">${(S.bossWins || []).includes(k) ? '<span class="beaten" title="Beaten">🏆</span>' : ''}<div class="bc-art">${window.BossArt[k]('c' + k)}</div><b>${d.name}</b><span class="stars">${'★'.repeat(d.level)}${'☆'.repeat(3 - d.level)}</span><span>${R.bossMaxHp(k, Math.max(1, n))} HP</span></button>`;
      }
    }
    if ($('lcBosses')._html !== bh) { $('lcBosses').innerHTML = bh; $('lcBosses')._html = bh; }
    $('lcMsg').textContent = isHost
      ? (boss ? (n < 2 ? `Solo raid! Or send the link — the boss gets tougher with more divers.` : `${n} divers vs ${R.BOSSES[S.bossKind].name}. Beat it in ${R.BOSS_ROUNDS} rounds!`)
        : (n < 2 ? 'Send the link to a friend — you need at least 2 divers.' : `${n} divers aboard. Dive in when ready!`))
      : `Waiting for ${esc((S.players.find((p) => p.id === S.hostId) || {}).name || 'the host')} to start…`;
    $('lcStart').classList.toggle('hidden', !isHost);
    $('lcStart').disabled = n < (boss ? 1 : R.MIN_PLAYERS);
    $('lcStart').textContent = boss ? `Start the raid ${R.BOSSES[S.bossKind].icon}` : 'Start game';
  }
  $('lcModes').addEventListener('click', (e) => { const b = e.target.closest('button[data-mode]'); if (b && !b.disabled) sendMsg({ type: 'settings', mode: b.dataset.mode }); });
  $('lcBosses').addEventListener('click', (e) => { const b = e.target.closest('button[data-boss]'); if (b && !b.disabled) sendMsg({ type: 'settings', boss: b.dataset.boss }); });
  $('lcStart').onclick = () => sendMsg({ type: 'start' });
  $('lcCopy').onclick = () => $('copyBtn').click();

  function turnSplash() {
    const p = S.players.find((x) => x.id === S.turnPid);
    if (!p) return;
    const mine = p.id === S.you;
    $('turnSplash').innerHTML = `<div class="ts${mine ? '' : ' other'}">${mine ? 'YOUR TURN!' : p.avatar + ' ' + esc(p.name) + "'s turn"}</div>`;
    clearTimeout(turnSplash.t); turnSplash.t = setTimeout(() => ($('turnSplash').innerHTML = ''), 1400);
  }

  function renderControls() {
    const mine = myTurn();
    const playing = S.status === 'playing' && !S.spectator;
    $('playBtn').disabled = !mine || pending.size === 0 || swapMode;
    $('passBtn').disabled = !mine || swapMode;
    $('swapBtn').disabled = !mine || S.bagCount === 0;
    $('swapBtn').textContent = swapMode ? (swapSel.size ? `Swap ${swapSel.size}` : 'Cancel') : 'Swap';
    $('swapBtn').classList.toggle('active', swapMode);
    const mine2 = me();
    const hintsLeft = mine2 ? mine2.hints ?? 0 : 0;
    $('hintCount').textContent = hintsLeft;
    $('hintBtn').disabled = !mine || swapMode || hintsLeft <= 0;
    $('hintBtn').title = hintsLeft ? `Show your best word (${hintsLeft} left)` : 'No hints left this game';
    $('surrenderBtn').classList.toggle('hidden', !playing || !mine2 || mine2.surrendered);
    $('restartBtn').classList.toggle('hidden', S.hostId !== S.you || S.status === 'lobby');
    $('shuffleBtn').disabled = !playing; $('recallBtn').disabled = !playing || pending.size === 0;
    document.querySelector('.rack-area').classList.toggle('hidden', S.status === 'lobby' || S.spectator);
    renderPowers();
    updatePreview();
  }

  function renderBounties() {
    const list = S.myBounties || [];
    $('bountyCard').classList.toggle('hidden', !list.length || S.status === 'lobby');
    const html = list.map((b) => `<li class="${b.done ? 'done' : ''}"><span class="chk">${b.done ? '✓' : ''}</span><span class="txt">${esc(b.text)}</span><span class="pts">+${b.pts}</span></li>`).join('');
    if ($('bountyList')._html !== html) { $('bountyList').innerHTML = html; $('bountyList')._html = html; }
  }

  function renderPowers() {
    const m = me(), bar = $('powerBar');
    const items = [];
    if (m && m.riptide) items.push(`<button class="pw armed" title="Riptide active: your next word scores double">🌊</button>`);
    for (const k of (m && m.powers) || []) {
      const info = R.POWERS[k];
      const desc = S.mode === 'boss' && R.BOSS_POWER_DESC[k] ? R.BOSS_POWER_DESC[k] : info.desc;
      if (info.passive) { items.push(`<button class="pw passive" title="${info.name}: ${desc}">${info.icon}</button>`); continue; }
      items.push(`<button class="pw${info.attack ? ' attack' : ''}${k === 'ink' && inkMode ? ' picking' : ''}" data-power="${k}" title="${info.name}: ${desc}" ${myTurn() && !(k === 'riptide' && m.riptide) ? '' : 'disabled'}>${info.icon}</button>`);
    }
    const html = items.join('');
    if (bar._html !== html) { bar.innerHTML = html; bar._html = html; }
  }

  function moveOpts() {
    const ev = S.event;
    return { tide: S.tide, chests: S.chests, blocked: S.inks, premiums: S.premiums, jelly: ev && ev.kind === 'jelly' ? ev.cells : [], sharks: ev && ev.kind === 'sharks' ? ev.cells : [] };
  }

  function placementsFromPending() {
    return [...pending].map(([k, p]) => {
      const [r, c] = k.split(',').map(Number); const t = rackTile(p.tileId);
      return { r, c, letter: t.blank ? p.letter : t.letter, value: t.value, blank: t.blank, tileId: t.id };
    });
  }

  function updatePreview() {
    const line = $('previewLine'), ps = $('playScore');
    ps.textContent = '';
    if (swapMode) { line.innerHTML = 'Tap shells to throw back into the sea, then press <b>Swap</b> again.'; return; }
    if (inkMode) { line.innerHTML = '🐙 Tap an empty square to ink it — nobody can use it until your next turn. <b>Esc</b> cancels.'; return; }
    if (!pending.size) {
      line.innerHTML = S.status === 'playing' ? (myTurn() ? 'Drag shells onto the reef. Tide letter <b>' + S.tide + '</b> scores double!' : '') : '';
      return;
    }
    const m = me();
    const res = R.analyzeMove(S.board, placementsFromPending(), { ...moveOpts(), riptide: m && m.riptide });
    if (res.error) { line.innerHTML = `<span class="err">${esc(res.error)}</span>`; return; }
    const cur = R.currentBonus((m ? m.streak : 0) + 1);
    const total = res.total + cur;
    const bon = [...res.bonuses.map((b) => (b.points ? `${b.name} +${b.points}` : b.name)), cur ? `Current +${cur}` : '', res.chestsHit.length ? `🎁 opens ${res.chestsHit.length > 1 ? res.chestsHit.length + ' chests' : 'a chest'}!` : ''].filter(Boolean);
    line.innerHTML = res.words.map((w) => `<span class="w">${w.word}</span> ${w.score}`).join(' · ') + (bon.length ? ' · ' + bon.join(' · ') : '');
    ps.textContent = '+' + total;
  }

  function renderTurn() {
    const b = $('turnBanner');
    if (!S) return;
    if (S.status === 'lobby') { b.innerHTML = ''; return; }
    if (S.status === 'ended') { b.innerHTML = '🏆 Game over'; return; }
    const p = S.players.find((x) => x.id === S.turnPid);
    const left = Math.max(0, Math.ceil((S.turnEndsAt - (Date.now() - timeOffset)) / 1000));
    const secs = `<span class="secs${left <= 10 ? ' low' : ''}">${left}s</span>`;
    b.innerHTML = myTurn() ? `<span class="you">Your turn!</span>${secs}` : `${p ? p.avatar + ' ' + esc(p.name) : ''}'s turn${secs}`;
  }

  // timer tick: banner + avatar ring
  let lastTick = -1;
  setInterval(() => {
    if (!S || S.status !== 'playing') return;
    renderTurn();
    const frac = Math.max(0, Math.min(1, (S.turnEndsAt - (Date.now() - timeOffset)) / (S.turnSeconds * 1000)));
    document.querySelectorAll('.pl').forEach((li) => {
      const ring = li.querySelector('.ring');
      const on = li.dataset.pid === S.turnPid;
      ring.style.strokeDashoffset = on ? 132 * (1 - frac) : 132;
      ring.style.stroke = frac < 0.17 ? '#ff6b6b' : 'var(--gold)';
    });
    const left = Math.ceil(frac * S.turnSeconds);
    if (myTurn() && left <= 5 && left !== lastTick && left > 0) sfx.tick();
    lastTick = left;
  }, 250);

  function esc(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

  // ---------- effects ----------
  function showScorePop(mv) {
    const p = S.players.find((x) => x.id === mv.pid);
    const el = document.createElement('div');
    el.className = 'score-pop';
    el.innerHTML = `<div class="big" style="color:${p ? p.color : 'var(--gold)'}">+${mv.total}</div>
      <div class="words">${p ? p.avatar + ' ' + esc(p.name) + ' · ' : ''}${mv.words.map((w) => w.word).join(' · ')}</div>
      <div>${mv.bonuses.map((b) => `<span class="bonus">${esc(b.name)}${b.points > 0 ? ' +' + b.points : ''}</span>`).join('')}</div>${mv.damage != null ? `<div><span class="dmg">⚔ ${mv.damage} damage</span></div>` : ''}`;
    el.querySelectorAll('.bonus').forEach((b) => { if (/chest/.test(b.textContent)) b.classList.add('tr'); if (/Shark Waters/.test(b.textContent)) b.classList.add('neg'); });
    const sea = document.querySelector('.sea'); sea.classList.remove('glow'); void sea.offsetWidth; sea.classList.add('glow');
    $('popLayer').appendChild(el);
    setTimeout(() => el.remove(), 2300);
    sfx.play();
    // treasure bursts over the opened chests
    (mv.treasures || []).forEach((t, i) => {
      const cell = cells[t.r * R.SIZE + t.c];
      const wrap = $('popLayer').getBoundingClientRect(), cr = cell.getBoundingClientRect();
      const b = document.createElement('div');
      b.className = 'chest-burst';
      b.textContent = '🎁 ' + t.label; b.classList.add('t-' + t.tier);
      if (t.tier === 'legendary') setTimeout(() => confetti(180), 400);
      b.style.left = cr.left - wrap.left + cr.width / 2 + 'px'; b.style.top = cr.top - wrap.top + 'px';
      setTimeout(() => { $('popLayer').appendChild(b); sfx.chest(); }, 350 + i * 250);
      setTimeout(() => b.remove(), 2600 + i * 250);
    });
    // big-play callouts
    let call = null;
    if (mv.bonuses.some((b) => b.name === 'Full Reef')) call = 'FULL REEF!';
    else if (mv.total >= 80) call = 'KRAKEN SLAYER!';
    else if (mv.total >= 50) call = 'TIDAL WAVE!';
    else if (mv.total >= 30) call = 'SPLASH!';
    else if (mv.bonuses.some((b) => b.name.startsWith('Riptide'))) call = 'RIPTIDE!';
    else if (mv.bonuses.some((b) => b.name === 'Triple Catch')) call = 'TRIPLE CATCH!';
    else if (mv.bonuses.some((b) => b.name === 'Mega Reef')) call = 'MEGA REEF!';
    if ((mv.treasures || []).some((t) => t.tier === 'legendary')) call = 'LEGENDARY!';
    if (call) {
      const c = document.createElement('div'); c.className = 'callout'; c.textContent = call;
      $('popLayer').appendChild(c); setTimeout(() => c.remove(), 1900);
      boardEl.classList.remove('shake'); void boardEl.offsetWidth; boardEl.classList.add('shake');
    }
    if (mv.bonuses.some((b) => b.name === 'Full Reef') || mv.total >= 50) confetti();
  }

  $('powerBar').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-power]');
    if (!b || b.disabled) return;
    const k = b.dataset.power;
    if (S.mode === 'boss' && (k === 'shark' || k === 'ink')) { sendMsg({ type: 'power', power: k }); return; }
    if (k === 'shark') return openTargetPicker();
    if (k === 'ink') { inkMode = !inkMode; renderBoard(); renderControls(); return; }
    sendMsg({ type: 'power', power: k });
  });

  function showReact(rpid, emoji) {
    const li = document.querySelector(`.pl[data-pid="${rpid}"]`);
    if (!li) return;
    const f = document.createElement('span'); f.className = 'react-float'; f.textContent = emoji;
    li.appendChild(f); setTimeout(() => f.remove(), 1900);
  }
  $('reacts').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    sendMsg({ type: 'react', emoji: b.dataset.e }); showReact(pid, b.dataset.e);
  });

  function flashBad(words) {
    const res = R.analyzeMove(S.board, placementsFromPending(), moveOpts());
    if (res.error) return;
    const bad = new Set();
    for (const w of res.words) if (words.includes(w.word)) for (const c of w.cells) bad.add(c.r + ',' + c.c);
    for (const d of cells) { if (bad.has(d.dataset.r + ',' + d.dataset.c)) { const t = d.querySelector('.tile.pending'); if (t) t.classList.add('bad'); } }
    setTimeout(() => document.querySelectorAll('.tile.bad').forEach((t) => t.classList.remove('bad')), 1600);
  }

  function callout(text) {
    const c = document.createElement('div'); c.className = 'callout'; c.textContent = text;
    $('popLayer').appendChild(c); setTimeout(() => c.remove(), 1900);
  }

  function openTargetPicker() {
    const rivals = S.players.filter((p) => p.id !== S.you);
    $('targetList').innerHTML = rivals.map((p) => `<button data-pid="${p.id}" ${p.rackCount ? '' : 'disabled'}><span>${p.avatar}</span><span>${esc(p.name)}</span><span class="tgt-meta">${p.score} pts · ${p.rackCount} shells${(p.powers || []).includes('shield') ? ' · 🪸' : ''}</span></button>`).join('');
    $('targetPicker').classList.remove('hidden');
  }
  $('targetList').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-pid]'); if (!b) return;
    $('targetPicker').classList.add('hidden');
    sendMsg({ type: 'power', power: 'shark', target: b.dataset.pid });
  });
  $('targetCancel').onclick = () => $('targetPicker').classList.add('hidden');

  function bossHit(m) {
    const port = $('bossPortrait');
    port.classList.remove('hit'); void port.offsetWidth; port.classList.add('hit');
    const n = document.createElement('div'); n.className = 'dmg-num'; n.textContent = '−' + m.dmg;
    n.style.left = Math.random() * 30 + 'px'; n.style.top = Math.random() * 10 + 'px';
    $('bossDmgLayer').appendChild(n); setTimeout(() => n.remove(), 1400);
    tone(120, 0.18, 'square', 0.08); tone(80, 0.25, 'sawtooth', 0.06, 0.05);
    if (S && S.boss) { S.boss.hp = m.hp; renderBoss(); }
  }

  function bossAttack(m) {
    const kind = S && S.boss ? S.boss.kind : 'kraken';
    const el = $('eventBanner');
    el.innerHTML = `<div class="ev-card boss-atk${m.blocked ? ' blocked' : ''}"><div class="ev-boss">${window.BossArt[kind]('atk')}</div><div class="ev-kicker">${S && S.boss ? esc(S.boss.name) : 'The boss'} attacks</div><div class="ev-name">${m.icon} ${esc(m.name)}</div><div class="ev-desc">${esc(m.desc)}</div></div>`;
    el.classList.remove('hidden');
    clearTimeout(showEvent.t); showEvent.t = setTimeout(() => el.classList.add('hidden'), 3200);
    const port = $('bossPortrait'); port.classList.remove('rage'); void port.offsetWidth; port.classList.add('rage');
    if (m.attack !== 'blinded' && !m.blocked) {
      boardEl.classList.remove('shake'); void boardEl.offsetWidth; boardEl.classList.add('shake');
      tone(70, 0.6, 'sawtooth', 0.09); tone(55, 0.7, 'square', 0.05, 0.1);
    } else tone(900, 0.2, 'triangle', 0.1);
    if (m.heal) { const n = document.createElement('div'); n.className = 'dmg-num heal'; n.textContent = '+' + m.heal; $('bossDmgLayer').appendChild(n); setTimeout(() => n.remove(), 1400); }
    if (m.cells) for (const q of m.cells) lastInkSplat = q.r + ',' + q.c;
  }

  function showEvent(m) {
    const el = $('eventBanner');
    el.innerHTML = `<div class="ev-card ev-${m.kind}"><div class="ev-icon">${m.icon}</div><div class="ev-kicker">Reef event</div><div class="ev-name">${esc(m.name)}</div><div class="ev-desc">${esc(m.desc)}</div></div>`;
    el.classList.remove('hidden');
    tone(110, 0.6, 'sawtooth', 0.05); tone(220, 0.5, 'sine', 0.1, 0.1); tone(330, 0.5, 'sine', 0.08, 0.25);
    const sea = document.querySelector('.sea'); sea.dataset.event = m.kind;
    clearTimeout(showEvent.t); showEvent.t = setTimeout(() => el.classList.add('hidden'), 3200);
  }

  function showEnd() {
    const sorted = S.players.slice().sort((a, b) => b.score - a.score);
    const winners = S.players.filter((p) => S.winnerIds.includes(p.id));
    const bossMode = S.mode === 'boss' && S.boss;
    if (bossMode) {
      const won = S.result === 'victory';
      $('endTitle').textContent = won ? `${S.boss.name} is defeated! 🎉` : `${S.boss.name} wins… (${S.boss.hp} HP left)`;
      $('endWinner').innerHTML = `<div class="end-boss${won ? ' dead' : ''}">${window.BossArt[S.boss.kind]('end')}</div>` + (won ? S.players.map((w) => `<div class="crowned" style="--pc:${w.color}"><span class="crown">👑</span><span class="big-av">${w.avatar}</span></div>`).join('') : '');
    } else {
      $('endTitle').textContent = winners.length ? `${winners.map((w) => w.name).join(' & ')} rules the reef!` : 'Game over';
      $('endWinner').innerHTML = winners.map((w) => `<div class="crowned" style="--pc:${w.color}"><span class="crown">👑</span><span class="big-av">${w.avatar}</span></div>`).join('');
    }
    $('endAwards').innerHTML = (S.awards || []).map((a) => { const pl = S.players.find((x) => x.id === a.pid); return `<div class="award" style="--pc:${pl ? pl.color : '#fff'}"><span class="aw-ic">${a.icon}</span><span class="aw-t">${a.title}</span><span class="aw-who">${pl ? pl.avatar + ' ' + esc(pl.name) : ''}</span><span class="aw-d">${esc(a.detail)}</span></div>`; }).join('');
    $('endList').innerHTML = sorted.map((p, i) => `<li class="${S.winnerIds.includes(p.id) ? 'win' : ''}"><span>${i + 1}.</span><span>${p.avatar}</span><span>${esc(p.name)}</span><span class="s">${p.score}</span><div class="eb-wrap"><ul class="end-bounties">${(p.bounties || []).map((b) => `<li class="${b.done ? 'ok' : ''}">${b.done ? '🎯 ✓' : '✗'} ${esc(b.text)} ${b.done ? '+' + b.pts : ''}</li>`).join('')}</ul></div></li>`).join('');
    $('rematchBtn').classList.toggle('hidden', S.hostId !== S.you);
    $('endModal').classList.remove('hidden');
    if (S.mode === 'boss' && S.result === 'defeat') { tone(220, 0.5, 'sawtooth', 0.06); tone(147, 0.8, 'sawtooth', 0.06, 0.3); }
    else { sfx.win(); confetti(220); setTimeout(() => confetti(160), 700); setTimeout(() => confetti(160), 1400); }
  }
  let confirmAction = null;
  function askConfirm(title, text, yes, fn) {
    $('confirmTitle').textContent = title; $('confirmText').textContent = text; $('confirmYes').textContent = yes;
    confirmAction = fn; $('confirmModal').classList.remove('hidden');
  }
  $('confirmYes').onclick = () => { $('confirmModal').classList.add('hidden'); if (confirmAction) confirmAction(); confirmAction = null; };
  $('confirmNo').onclick = () => { $('confirmModal').classList.add('hidden'); confirmAction = null; };
  $('hintBtn').onclick = () => { if (myTurn()) sendMsg({ type: 'hint' }); };
  $('surrenderBtn').onclick = () => askConfirm('🏳️ Surrender?', S.mode === 'boss' ? 'The whole team loses the raid.' : S.players.filter((p) => !p.surrendered).length <= 2 ? 'Your rival wins the game right away.' : "You're out of this game — the others keep playing.", 'Surrender', () => sendMsg({ type: 'surrender' }));
  $('restartBtn').onclick = () => askConfirm('🔄 Restart the game?', 'Everyone gets a fresh board and new shells. Scores reset.', 'Restart', () => { $('endModal').classList.add('hidden'); sendMsg({ type: 'restart' }); });
  $('rematchBtn').onclick = () => { sendMsg({ type: 'rematch' }); $('endModal').classList.add('hidden'); };
  $('closeEndBtn').onclick = () => $('endModal').classList.add('hidden');

  // ---------- actions ----------
  $('startBtn').onclick = () => sendMsg({ type: 'start' });
  $('copyBtn').onclick = async () => {
    const url = location.origin + location.pathname + '?room=' + S.code;
    try { await navigator.clipboard.writeText(url); toast('Invite link copied!'); } catch { toast(url); }
  };
  $('playBtn').onclick = () => {
    if (!myTurn() || !pending.size) return;
    sendMsg({ type: 'play', placements: placementsFromPending().map((p) => ({ tileId: p.tileId, r: p.r, c: p.c, letter: p.letter })) });
  };
  $('passBtn').onclick = () => { if (myTurn()) { recall(); sendMsg({ type: 'pass' }); } };
  $('swapBtn').onclick = () => {
    if (!myTurn()) return;
    if (!swapMode) { recall(); swapMode = true; selectedId = null; }
    else if (swapSel.size) { sendMsg({ type: 'swap', tileIds: [...swapSel] }); swapMode = false; swapSel.clear(); }
    else swapMode = false;
    renderRack(); renderControls();
  };
  $('shuffleBtn').onclick = () => { R.shuffle(rackOrder); sfx.lift(); renderRack(); };
  $('recallBtn').onclick = () => { recall(); sfx.lift(); };
  function recall() { pending.clear(); selectedId = null; afterPendingChange(); }

  function sendPreview() {
    if (!myTurn()) return;
    const cellsArr = [...pending.keys()].map((k) => { const [r, c] = k.split(',').map(Number); return { r, c }; });
    const key = JSON.stringify(cellsArr);
    if (key === lastPreviewSent) return;
    lastPreviewSent = key;
    sendMsg({ type: 'preview', cells: cellsArr });
  }
  function afterPendingChange() { renderBoard(); renderRack(); renderControls(); sendPreview(); }

  function placeTile(tileId, r, c) {
    if (S.board[r][c] || S.status !== 'playing' || S.spectator) return false;
    if ((S.inks || []).some((q) => q.r === r && q.c === c)) { toast('That square is covered in ink! 🐙', true); sfx.err(); return false; }
    const k = r + ',' + c;
    if (pending.has(k) && pending.get(k).tileId !== tileId) return false;
    let oldLetter = null;
    for (const [pk, p] of pending) if (p.tileId === tileId) { oldLetter = p.letter; pending.delete(pk); }
    const t = rackTile(tileId);
    if (t.blank && !oldLetter) {
      pending.set(k, { tileId, letter: '' });
      pendingWild = k; openWild();
    } else pending.set(k, { tileId, letter: oldLetter || t.letter });
    selectedId = null; sfx.place(); afterPendingChange();
    return true;
  }
  function unplace(tileId) {
    for (const [pk, p] of pending) if (p.tileId === tileId) pending.delete(pk);
    afterPendingChange();
  }

  // wild picker
  const wg = $('wildGrid');
  'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').forEach((L) => {
    const b = document.createElement('button'); b.textContent = L;
    b.onclick = () => { const p = pending.get(pendingWild); if (p) p.letter = L; $('wildPicker').classList.add('hidden'); afterPendingChange(); };
    wg.appendChild(b);
  });
  function openWild() { $('wildPicker').classList.remove('hidden'); }
  $('wildCancel').onclick = () => { pending.delete(pendingWild); $('wildPicker').classList.add('hidden'); afterPendingChange(); };

  // ---------- drag & drop / tap ----------
  let drag = null;
  document.addEventListener('pointerdown', (e) => {
    const tileEl = e.target.closest('.rack .tile, .cell .tile.pending');
    if (!tileEl || !S || S.spectator) return;
    e.preventDefault();
    drag = { id: tileEl.dataset.id, fromBoard: !!tileEl.closest('.cell'), x: e.clientX, y: e.clientY, moved: false, src: tileEl, ghost: null };
  });
  document.addEventListener('pointermove', (e) => {
    if (!drag) return;
    if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 6) return;
    if (swapMode) return;
    if (!drag.moved) {
      drag.moved = true; sfx.lift();
      const g = document.createElement('div');
      g.className = 'dragging';
      const size = drag.src.getBoundingClientRect().width;
      g.style.setProperty('--t', Math.max(size, 46) + 'px');
      g.innerHTML = drag.src.outerHTML.replace(/\b(sel|pending|swapSel)\b/g, '');
      document.body.appendChild(g); drag.ghost = g;
      drag.src.style.opacity = '.25';
    }
    drag.ghost.style.left = e.clientX + 'px'; drag.ghost.style.top = e.clientY + 'px';
    document.querySelectorAll('.drop').forEach((x) => x.classList.remove('drop'));
    const under = document.elementFromPoint(e.clientX, e.clientY);
    const cell = under && under.closest('.cell');
    if (cell && !S.board[cell.dataset.r][cell.dataset.c]) cell.classList.add('drop');
    else if (under && under.closest('.rack')) $('rack').classList.add('drop');
  });
  document.addEventListener('pointerup', (e) => {
    if (!drag) return;
    const d = drag; drag = null;
    document.querySelectorAll('.drop').forEach((x) => x.classList.remove('drop'));
    if (d.ghost) d.ghost.remove();
    d.src.style.opacity = '';
    if (d.moved) {
      const under = document.elementFromPoint(e.clientX, e.clientY);
      const cell = under && under.closest('.cell');
      if (cell && placeTile(d.id, +cell.dataset.r, +cell.dataset.c)) return;
      if (under && under.closest('.rack') && d.fromBoard) {
        // drop back on rack at the nearest position
        unplace(d.id);
        const slots = [...$('rack').querySelectorAll('.slot')];
        const idx = slots.findIndex((s) => e.clientX < s.getBoundingClientRect().left + s.offsetWidth / 2);
        moveInRack(d.id, idx < 0 ? null : slots[idx].firstChild.dataset.id);
        return;
      }
      if (under && under.closest('.rack') && !d.fromBoard) {
        const slots = [...$('rack').querySelectorAll('.slot')].filter((s) => s.firstChild.dataset.id !== d.id);
        const idx = slots.findIndex((s) => e.clientX < s.getBoundingClientRect().left + s.offsetWidth / 2);
        moveInRack(d.id, idx < 0 ? null : slots[idx].firstChild.dataset.id);
        return;
      }
      renderBoard(); renderRack();
      return;
    }
    // tap
    if (swapMode && !d.fromBoard) { swapSel.has(d.id) ? swapSel.delete(d.id) : swapSel.add(d.id); renderRack(); renderControls(); return; }
    if (d.fromBoard) { unplace(d.id); sfx.lift(); return; }
    selectedId = selectedId === d.id ? null : d.id; renderRack();
  });
  function moveInRack(id, beforeId) {
    rackOrder = rackOrder.filter((x) => x !== id);
    const i = beforeId ? rackOrder.indexOf(beforeId) : -1;
    if (i < 0) rackOrder.push(id); else rackOrder.splice(i, 0, id);
    renderRack(); renderControls();
  }
  boardEl.addEventListener('click', (e) => {
    const cell = e.target.closest('.cell');
    if (cell && inkMode && !e.target.closest('.tile')) {
      const r = +cell.dataset.r, c = +cell.dataset.c;
      if (S.board[r][c] || pending.has(r + ',' + c)) return;
      inkMode = false;
      sendMsg({ type: 'power', power: 'ink', r, c });
      renderBoard(); renderControls();
      return;
    }
    if (!cell || !selectedId || e.target.closest('.tile')) return;
    placeTile(selectedId, +cell.dataset.r, +cell.dataset.c);
  });

  // keyboard: Enter to play, Esc to recall
  document.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT') return;
    if (e.key === 'Enter' && !$('playBtn').disabled) $('playBtn').click();
    if (e.key === 'Escape') {
      if (!$('wildPicker').classList.contains('hidden')) $('wildCancel').click();
      else if (!$('targetPicker').classList.contains('hidden')) $('targetPicker').classList.add('hidden');
      else if (inkMode) { inkMode = false; renderBoard(); renderControls(); }
      else recall();
    }
  });
})();
