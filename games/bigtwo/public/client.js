/* Big Two client — Tidepool Arcade */
(() => {
  'use strict';
  const B = window.BigTwo;
  const $ = (id) => document.getElementById(id);
  const store = {
    get(k, s = localStorage) { try { return s.getItem(k); } catch { return null; } },
    set(k, v, s = localStorage) { try { s.setItem(k, v); } catch {} },
  };
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // flying-card animations: on by default (the ✨ button turns them down)
  let reduceMotion = store0('arcade.fx') === 'off';
  function store0(k) { try { return localStorage.getItem(k); } catch { return null; } }

  let pid = store.get('bigtwo.pid', sessionStorage);
  if (!pid) { pid = 'p' + Math.random().toString(36).slice(2, 12); store.set('bigtwo.pid', pid, sessionStorage); }
  const myName = () => store.get('arcade.tabname', sessionStorage) || store.get('arcade.name') || '';
  const myAvatar = () => store.get('arcade.avatar') || '';
  // permanent per-browser player ID for the leaderboard (a tab can override it for testing)
  const myUid = () => { let u = store.get('arcade.tabuid', sessionStorage) || store.get('arcade.uid'); if (!u) { u = 'u' + Math.random().toString(36).slice(2, 12) + Date.now().toString(36).slice(-4); store.set('arcade.uid', u); } return u; };

  let ws = null, S = null, offset = 0, joinMsg = null, retry = 0;
  const selected = new Set();
  let bySuit = false, hintIdx = -1, seenMove = 0, seenRound = 0, resultShownFor = null;
  const chipIdx = {};
  let muted = store.get('arcade.muted') === '1';

  // ---------- sound ----------
  let actx = null;
  const ac = () => (actx = actx || new (window.AudioContext || window.webkitAudioContext)());
  function tone(f, d = 0.1, type = 'sine', v = 0.1, w = 0) {
    if (muted) return;
    try {
      const a = ac(), t = a.currentTime + w, o = a.createOscillator(), g = a.createGain();
      o.type = type; o.frequency.setValueAtTime(f, t);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
      o.connect(g).connect(a.destination); o.start(t); o.stop(t + d + 0.02);
    } catch {}
  }
  function noise(d = 0.06, hp = 1200, v = 0.35, w = 0) {
    if (muted) return;
    try {
      const a = ac(), len = Math.max(1, d * a.sampleRate), buf = a.createBuffer(1, len, a.sampleRate), ch = buf.getChannelData(0);
      for (let i = 0; i < len; i++) ch[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
      const src = a.createBufferSource(), g = a.createGain(), f = a.createBiquadFilter();
      f.type = 'highpass'; f.frequency.value = hp; g.gain.value = v;
      src.buffer = buf; src.connect(f).connect(g).connect(a.destination); src.start(a.currentTime + w);
    } catch {}
  }
  const chord = (fs, d, type = 'triangle', v = 0.08, gap = 0.06) => fs.forEach((f, i) => tone(f, d, type, v, i * gap));
  const sfx = {
    snap: () => noise(0.05, 1500, 0.3), deal: (w) => noise(0.03, 2500, 0.15, w),
    pass: () => tone(300, 0.08, 'triangle', 0.06), turn: () => { tone(880, 0.1, 'sine', 0.1); tone(1320, 0.14, 'sine', 0.07, 0.09); },
    err: () => tone(160, 0.2, 'square', 0.05), win: () => chord([523, 659, 784, 1047], 0.25, 'triangle', 0.1, 0.1),
    alarm: () => { tone(988, 0.12, 'square', 0.05); tone(740, 0.12, 'square', 0.05, 0.14); }, select: () => tone(640, 0.04, 'triangle', 0.05),
    sweep: () => noise(0.25, 600, 0.12),
    pair: () => chord([660, 880], 0.12), triple: () => chord([660, 830, 990], 0.14),
    straight: () => chord([523, 587, 659, 698, 784], 0.12, 'triangle', 0.08, 0.05),
    flush: () => chord([1047, 1319, 1568, 2093, 1568, 2093], 0.18, 'sine', 0.05, 0.05),
    fullhouse: () => chord([392, 494, 587, 784], 0.35, 'triangle', 0.09, 0.03),
    four: () => { tone(80, 0.6, 'sawtooth', 0.12); tone(55, 0.8, 'square', 0.07, 0.05); noise(0.4, 200, 0.3); },
    straightflush: () => { noise(0.3, 3000, 0.25); chord([523, 659, 784, 1047, 1319], 0.3, 'sawtooth', 0.05, 0.05); },
    royalflush: () => { chord([523, 659, 784, 1047], 0.25, 'triangle', 0.1, 0.12); chord([784, 988, 1175, 1568], 0.6, 'triangle', 0.09, 0.0); setTimeout(() => chord([1047, 1319, 1568, 2093], 0.9, 'sine', 0.08, 0.02), 620); },
  };
  const fxBtn = document.createElement('button'); fxBtn.className = 'btn tiny'; fxBtn.title = 'Card animations on/off';
  const paintFx = () => { fxBtn.textContent = reduceMotion ? '✨ off' : '✨'; document.body.classList.toggle('calm', reduceMotion); };
  fxBtn.onclick = () => { reduceMotion = !reduceMotion; store.set('arcade.fx', reduceMotion ? 'off' : 'on'); paintFx(); };
  $('muteBtn').before(fxBtn); paintFx();
  $('muteBtn').textContent = muted ? '🔇' : '🔊';
  $('muteBtn').onclick = () => { muted = !muted; store.set('arcade.muted', muted ? '1' : '0'); $('muteBtn').textContent = muted ? '🔇' : '🔊'; };

  let toastT;
  function toast(m, err) { const t = $('toast'); t.textContent = m; t.className = 'toast show' + (err ? ' err' : ''); clearTimeout(toastT); toastT = setTimeout(() => (t.className = 'toast'), 2600); }
  function banner(text, cls = '') { $('banner').innerHTML = `<div class="bn ${cls}">${text}</div>`; clearTimeout(banner.t); banner.t = setTimeout(() => ($('banner').innerHTML = ''), 1700); }
  function confetti(n = 160, cols = ['#ffd166', '#ff7a6b', '#5ef0e0', '#ff6bb5', '#fff']) {
    const cv = $('confetti'), ctx = cv.getContext('2d'); cv.width = innerWidth; cv.height = innerHeight;
    const ps = Array.from({ length: n }, () => ({ x: innerWidth / 2 + (Math.random() - .5) * 240, y: innerHeight * .42, vx: (Math.random() - .5) * 18, vy: -Math.random() * 17 - 4, r: Math.random() * 6 + 3, c: cols[(Math.random() * cols.length) | 0], a: Math.random() * 6 }));
    let f = 0; (function step() { ctx.clearRect(0, 0, cv.width, cv.height); for (const p of ps) { p.vy += .4; p.x += p.vx; p.y += p.vy; p.a += .2; ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.a); ctx.fillStyle = p.c; ctx.fillRect(-p.r, -p.r / 2, p.r * 2, p.r); ctx.restore(); } if (++f < 160) requestAnimationFrame(step); else ctx.clearRect(0, 0, cv.width, cv.height); })();
  }

  // ---------- cards ----------
  function faceInner(r, s) {
    const center = ['J', 'Q', 'K'].includes(r) ? `<div class="face">${r}<small>${s}</small></div>` : `<div class="pip">${s}</div>`;
    return `<div class="tl">${r}<i>${s}</i></div>${center}<div class="br">${r}<i>${s}</i></div>`;
  }
  function cardHTML(c, extra = '', style = '') {
    const r = B.RANKS[B.rankOf(c)], s = B.SUITS[B.suitOf(c)];
    return `<div class="card${B.isRed(c) ? ' red' : ''}${r === '2' ? ' two' : ''} ${extra}" data-c="${c}"${style ? ` style="${style}"` : ''}><div class="cfront">${faceInner(r, s)}</div><div class="cback"></div></div>`;
  }

  // a fixed full-screen layer for things flying between seats
  const flyLayer = document.createElement('div'); flyLayer.className = 'fly-layer'; document.body.appendChild(flyLayer);
  const center = (el) => { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height }; };

  // ---------- landing / connect ----------
  const params = new URLSearchParams(location.search);
  const urlRoom = (params.get('room') || '').toUpperCase();
  function connect(msg) {
    joinMsg = msg;
    if (ws) { ws.onclose = null; ws.close(); }
    ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws/bigtwo');
    ws.onopen = () => { retry = 0; ws.send(JSON.stringify(joinMsg)); };
    ws.onmessage = (e) => onMessage(JSON.parse(e.data));
    ws.onclose = () => { if (!S) return; toast('Connection lost — reconnecting…', true); setTimeout(() => connect({ type: 'join', code: S.code, name: myName() || 'Player', pid, avatar: myAvatar(), uid: myUid() }), Math.min(5000, 500 * ++retry)); };
  }
  const sendMsg = (m) => ws && ws.readyState === 1 && ws.send(JSON.stringify(m));
  function showLanding() { $('landing').classList.remove('hidden'); $('nameInput').value = myName(); if (urlRoom) $('codeInput').value = urlRoom; }
  const rejoin = store.get('bigtwo.room', sessionStorage);
  setTimeout(() => {
    if (rejoin && (!urlRoom || urlRoom === rejoin) && myName()) connect({ type: 'join', code: rejoin, name: myName(), pid, avatar: myAvatar(), uid: myUid() });
    else if (urlRoom && myName()) connect({ type: 'join', code: urlRoom, name: myName(), pid, avatar: myAvatar(), uid: myUid() });
    else if (params.get('new') && myName()) connect({ type: 'create', name: myName(), pid, avatar: myAvatar(), uid: myUid() });
    else showLanding();
  }, 0);
  const takeName = () => { const n = $('nameInput').value.trim(); if (!n) { toast('Type your name first', true); return null; } store.set('arcade.name', n); return n; };
  $('createBtn').onclick = () => { const n = takeName(); if (n) connect({ type: 'create', name: n, pid, avatar: myAvatar(), uid: myUid() }); };
  $('joinBtn').onclick = () => { const n = takeName(); const c = $('codeInput').value.trim().toUpperCase(); if (n && c.length === 4) connect({ type: 'join', code: c, name: n, pid, avatar: myAvatar(), uid: myUid() }); };

  function onMessage(m) {
    switch (m.type) {
      case 'joined':
        store.set('bigtwo.room', m.code, sessionStorage);
        history.replaceState(null, '', '?room=' + m.code);
        $('landing').classList.add('hidden'); $('game').classList.remove('hidden');
        break;
      case 'state': onState(m); break;
      case 'error': sfx.err(); toast(m.msg, true); if (m.fatal) { store.set('bigtwo.room', '', sessionStorage); showLanding(); } break;
      case 'toast': toast(m.msg); break;
      case 'trick': {
        const p = S && S.players.find((x) => x.id === m.pid);
        sweepPile(m.pid);
        if (m.streak >= 2) { emote(m.pid, '🔥'); floatAt(m.pid, `🔥 +${m.hot}`); tone(700, 0.1, 'triangle', 0.08); tone(1050, 0.14, 'triangle', 0.08, 0.08); } else emote(m.pid, '😎');
        banner(p && p.id === S.you ? '🔄 Everyone passed — lead anything!' : `🔄 ${p ? esc(p.name) : ''} takes the lead`, 'soft');
        break;
      }
      case 'mission':
        sfx.win(); comboCallout({ pid: S.you, type: 'mission', cards: [] }, 'MISSION!');
        toast(`🎯 Secret mission done: ${m.text} (+${m.pts} at the end)`);
        break;
      case 'missionOther': { const p = S && S.players.find((x) => x.id === m.pid); if (p) { toast(`🎯 ${p.name} completed a secret mission!`); emote(m.pid, '🎯'); } break; }
      case 'bomb': {
        const p = S && S.players.find((x) => x.id === m.pid), v = S && S.players.find((x) => x.id === m.victim);
        pendingBomb = { by: m.pid, victim: m.victim };
        setTimeout(() => { emote(m.victim, '😱'); emote(m.pid, '😈'); }, 350);
        if (v && v.id === S.you) toast(`💣 ${p ? p.name : ''} bombed you!`, true);
        break;
      }
      case 'lastCard': { const p = S && S.players.find((x) => x.id === m.pid); sfx.alarm(); for (const o of S.players) if (o.id !== m.pid) emote(o.id, '😰'); banner(`⚠ ${p ? esc(p.name) : ''}: LAST CARD!`, 'warn'); break; }
      case 'react': showReact(m.pid, m.emoji); break;
    }
  }

  // ---------- state ----------
  const myTurn = () => S && S.status === 'playing' && S.turnPid === S.you;
  const REV = () => !!(S && S.twist && S.twist.kind === 'revolution');

  function onState(st) {
    const prevTurn = S && S.turnPid, prevStatus = S && S.status;
    S = st; offset = Date.now() - st.now;
    const handSet = new Set(S.hand);
    for (const c of [...selected]) if (!handSet.has(c)) selected.delete(c);
    const newRound = S.status === 'playing' && S.round !== seenRound;
    if (S.turnPid !== prevTurn) { hintIdx = -1; for (const k in chipIdx) delete chipIdx[k]; if (myTurn()) { sfx.turn(); if (prevStatus === 'playing' && !newRound) banner('Your turn!'); } }
    let freshPlay = null;
    if (S.lastMove && S.lastMove.moveNo > seenMove) {
      const fresh = prevStatus != null;
      seenMove = S.lastMove.moveNo;
      if (fresh && S.lastMove.kind === 'play') freshPlay = S.lastMove;
      else if (fresh) sfx.pass();
    }
    render(newRound, freshPlay);
    if (newRound) {
      seenRound = S.round;
      // only animate a real deal, not a refresh/rejoin in the middle of a round
      const fresh = prevStatus != null && (!S.lastMove || S.trick.length === 0 && !S.table);
      if (fresh) { dealAnimation(); if (S.twist) setTimeout(() => twistReveal(S.twist), reduceMotion ? 0 : 1900); }
    }
    if (freshPlay) { sfx.snap(); comboCallout(freshPlay); }
    if ((S.status === 'roundEnd' || S.status === 'ended') && S.results && resultShownFor !== S.results.round + S.status) {
      resultShownFor = S.results.round + S.status;
      setTimeout(chipFlight, 900);
      setTimeout(showResults, 2600);
    }
    if (S.status === 'playing') $('resultModal').classList.add('hidden');
  }

  // seat positions relative to me (clockwise: me → left → top → right)
  function seatOrder() {
    const ps = S.players, n = ps.length;
    let start = ps.findIndex((p) => p.id === S.you); if (start < 0) start = 0;
    const others = []; for (let i = 1; i < n; i++) others.push(ps[(start + i) % n]);
    const pos = n === 2 ? ['top'] : n === 3 ? ['left', 'right'] : ['left', 'top', 'right'];
    return { mine: ps[start], others: others.map((p, i) => ({ p, pos: pos[i] })) };
  }
  const SPOT_ANGLE = { me: 180, left: 270, top: 360, right: 450 };
  const seatEl = (id) => document.querySelector(`.seat[data-pid="${id}"]`) || (S && id === seatOrder().mine.id ? $('meChip') : null);

  function ring() { return `<svg viewBox="0 0 48 48"><circle class="rb" cx="24" cy="24" r="21"/><circle class="rg" cx="24" cy="24" r="21" stroke-dasharray="132" stroke-dashoffset="132"/></svg>`; }

  function render(newRound, freshPlay) {
    $('roomCode').textContent = S.code;
    $('roundNum').textContent = S.round ? `${S.round}/${S.maxRounds}` : '–';
    const lobby = S.status === 'lobby';
    $('lobby').classList.toggle('hidden', !lobby);
    document.querySelector('.felt').classList.toggle('dim', lobby);
    document.querySelector('.me-area').classList.toggle('hidden', lobby || S.spectator);
    if (lobby) { $('spot').classList.remove('on'); return renderLobby(); }
    const { mine, others } = seatOrder();
    const res = S.results && S.status !== 'playing' ? S.results : null;

    // opponents
    $('seats').innerHTML = others.map(({ p, pos }) => {
      const n = p.cards;
      const row = res && res.rows.find((x) => x.id === p.id);
      const cards = row && row.hand.length ? `<div class="reveal">${row.hand.map((c, i) => cardHTML(c, '', `animation-delay:${i * 50}ms`)).join('')}</div>`
        : `<div class="backs">${Array.from({ length: Math.min(n, 13) }, () => '<div class="cb"></div>').join('')}<span class="count${n === 1 ? ' one' : ''}">${n}</span></div>`;
      const sc = p.score > 0 ? 'pos' : p.score < 0 ? 'neg' : '';
      const win = res && res.winner === p.id;
      return `<div class="seat ${pos}${S.turnPid === p.id ? ' turn' : ''}${p.passed ? ' passed' : ''}${win ? ' win' : ''}" data-pid="${p.id}">
        ${p.passed ? '<div class="bubble">Pass</div>' : ''}${cards}${p.streak >= 2 && S.status === 'playing' ? `<div class="flame">🔥${p.streak}</div>` : ''}
        <div class="seat-info"><div class="av" style="background:${p.color}33;box-shadow:inset 0 0 0 2px ${p.color}">${ring()}<span>${p.avatar}</span>${S.status === 'playing' && n <= 3 && n > 0 ? '<span class="sweat">💦</span>' : ''}</div>
          <div><div class="s-name">${esc(p.name)}${p.connected ? '' : ' 💤'}</div>
          <div class="s-sub"><span class="s-score ${sc}">${p.score > 0 ? '+' : ''}${p.score}</span>${p.bot ? '<span class="bot-tag">BOT</span>' : ''}${p.missionCount ? `<span title="Secret missions done">🎯${p.missionsDone}/${p.missionCount}</span>` : ''}</div></div></div></div>`;
    }).join('');

    // my chip
    const m = mine;
    $('meChip').className = 'me-chip' + (S.turnPid === m.id ? ' turn' : '') + (res && res.winner === m.id ? ' win' : '');
    $('meChip').dataset.pid = m.id;
    $('meChip').innerHTML = `<div class="av" style="background:${m.color}33;box-shadow:inset 0 0 0 2px ${m.color}">${ring()}<span>${m.avatar}</span></div>
      <div><div class="s-name">${esc(m.name)}${S.spectator ? ' (watching)' : ''}</div><div class="s-sub"><span class="s-score ${m.score > 0 ? 'pos' : m.score < 0 ? 'neg' : ''}">${m.score > 0 ? '+' : ''}${m.score}</span><span>· ${m.cards} cards</span>${m.passed ? '<span>· passed</span>' : ''}</div></div>`;

    // spotlight
    const turnPos = S.turnPid === m.id ? 'me' : (others.find((o) => o.p.id === S.turnPid) || {}).pos;
    $('spot').classList.toggle('on', S.status === 'playing' && !!turnPos);
    if (turnPos) $('spot').style.setProperty('--ang', SPOT_ANGLE[turnPos] + 'deg');

    renderTwist();
    renderMissions();
    renderPile(freshPlay);
    renderHand();
    renderChips();
    renderControls();
    renderLog();
  }

  // ---------- pile (with trick history) ----------
  function renderPile(freshPlay) {
    const t = S.table, pile = $('pile');
    if (!t) {
      pile.innerHTML = `<div class="pile-empty">${S.status === 'playing' ? (S.startCard != null ? `Open with ${B.label(S.startCard)}` : 'Lead anything') : ''}</div>`;
      pile._key = ''; $('pileLabel').innerHTML = ''; return;
    }
    const key = t.pid + ':' + t.key + ':' + (S.trick || []).length;
    const owner = S.players.find((p) => p.id === t.pid);
    const big = t.n === 5;
    $('pileLabel').className = 'pile-label' + (big ? ' big' : '');
    $('pileLabel').innerHTML = `${owner ? owner.avatar + ' ' + esc(owner.name) : ''} · <span class="ty">${B.isBomb(t) ? '💣 ' : ''}${esc(t.name)}</span>`;
    if (pile._key === key) return;
    pile._key = key;
    const prev = (S.trick || []).slice(0, -1).slice(-3);
    const layers = prev.map((pl, i) => {
      const depth = prev.length - i;
      const rot = ((i * 37) % 13) - 6;
      return `<div class="layer" style="transform:translate(-50%, ${-depth * 14}px) rotate(${rot}deg) scale(${1 - depth * 0.06})">${pl.cards.map((c) => cardHTML(c)).join('')}</div>`;
    }).join('');
    const top = t.cards.map((c, i) => cardHTML(c, 'land', `transform:rotate(${(i - (t.cards.length - 1) / 2) * 3}deg)`)).join('');
    pile.innerHTML = `<div class="stack">${layers}<div class="top-play">${top}</div></div>`;
    if (freshPlay && !reduceMotion) flyPlayIn(freshPlay);
  }

  function flyPlayIn(mv) {
    const from = seatEl(mv.pid);
    const mine = mv.pid === S.you;
    const src = mine ? center($('hand')) : from ? center(from) : null;
    if (!src) return;
    const els = [...$('pile').querySelectorAll('.top-play .card')];
    els.forEach((el, i) => {
      const c = center(el);
      const dx = src.x - c.x, dy = src.y - c.y;
      const finalT = el.style.transform || 'none';
      const spin = (Math.random() - 0.5) * 50;
      el.animate([
        { transform: `translate(${dx}px, ${dy}px) rotate(${spin}deg) ${mine ? '' : 'rotateY(180deg)'} scale(.6)`, offset: 0 },
        { transform: `translate(${dx * 0.42}px, ${dy * 0.42 - 70}px) rotate(${spin / 2}deg) ${mine ? '' : 'rotateY(90deg)'} scale(1.1)`, offset: 0.55 },
        { transform: `${finalT} scale(1.06)`, offset: 0.85 },
        { transform: finalT },
      ], { duration: 560, delay: i * 70, easing: 'cubic-bezier(.25,.8,.3,1)', fill: 'backwards' });
    });
  }

  // when a trick ends the cards sweep off toward the new leader
  function sweepPile(leaderId) {
    const pile = $('pile');
    if (!pile.querySelector('.card') || reduceMotion) return;
    const r = pile.getBoundingClientRect();
    const ghost = pile.cloneNode(true);
    ghost.removeAttribute('id');
    Object.assign(ghost.style, { position: 'fixed', left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px', margin: 0, zIndex: 30, pointerEvents: 'none' });
    document.body.appendChild(ghost);
    const target = seatEl(leaderId);
    const tc = target ? center(target) : { x: r.left + r.width / 2, y: r.top - 200 };
    const dx = tc.x - (r.left + r.width / 2), dy = tc.y - (r.top + r.height / 2);
    ghost.animate([{ transform: 'none', opacity: 1 }, { transform: `translate(${dx * 0.7}px, ${dy * 0.7}px) scale(.35) rotate(${dx > 0 ? 25 : -25}deg)`, opacity: 0 }], { duration: 650, easing: 'cubic-bezier(.5,0,.75,0)', fill: 'forwards' })
      .onfinish = () => ghost.remove();
    sfx.sweep();
  }

  // ---------- dealing ----------
  function dealAnimation() {
    if (reduceMotion) return;
    const deck = $('deck');
    deck.classList.remove('hidden');
    const dc = center(deck);
    const { others } = seatOrder();
    const handCards = [...$('hand').querySelectorAll('.card')];
    const seats = [{ me: true }, ...others.map((o) => ({ el: document.querySelector(`.seat[data-pid="${o.p.id}"] .backs`) || seatEl(o.p.id) }))];
    const per = 13, step = 32;
    let k = 0;
    for (let i = 0; i < per; i++) {
      for (const s of seats) {
        const delay = k++ * step;
        if (s.me) {
          const el = handCards[i]; if (!el) continue;
          const c = center(el);
          el.animate([
            { transform: `translate(${dc.x - c.x}px, ${dc.y - c.y}px) rotateY(180deg) scale(.55)` },
            { transform: `translate(${(dc.x - c.x) * 0.3}px, ${(dc.y - c.y) * 0.3 - 40}px) rotateY(90deg) scale(.9)`, offset: 0.6 },
            { transform: 'none' },
          ], { duration: 520, delay, easing: 'cubic-bezier(.25,.8,.3,1)', fill: 'backwards' });
        } else if (s.el) {
          const t = center(s.el);
          const b = document.createElement('div'); b.className = 'cb';
          Object.assign(b.style, { left: dc.x - 15 + 'px', top: dc.y - 22 + 'px' });
          flyLayer.appendChild(b);
          b.animate([{ transform: 'translate(0,0) rotate(0)', opacity: 1 }, { transform: `translate(${t.x - dc.x}px, ${t.y - dc.y}px) rotate(${(Math.random() - .5) * 60}deg) scale(.8)`, opacity: .9 }],
            { duration: 380, delay, easing: 'cubic-bezier(.3,.7,.3,1)', fill: 'both' }).onfinish = () => b.remove();
        }
        if (i % 2 === 0) sfx.deal(delay / 1000);
      }
    }
    setTimeout(() => deck.classList.add('hidden'), k * step + 300);
  }

  // ---------- hand-name callouts ----------
  const CALL = {
    pair: { small: true, text: 'PAIR' }, triple: { small: true, text: 'TRIPLE!' },
    mission: { text: 'MISSION!', ic: '🎯' }, bombhit: { text: 'BOOM!', ic: '💣' },
    straight: { text: 'STRAIGHT!', ic: '➡️' }, flush: { text: 'FLUSH!', ic: null }, fullhouse: { text: 'FULL HOUSE!', ic: '🏠' },
    four: { text: 'FOUR OF A KIND!', ic: '💣' }, straightflush: { text: 'STRAIGHT FLUSH!!', ic: '⚡' }, royalflush: { text: 'ROYAL FLUSH', ic: '👑' },
  };
  let pendingBomb = null;
  function comboCallout(mv, forceText) {
    if (mv.bomb && !forceText) { boomFx(); }
    const type = mv.type || (B.classify(mv.cards, REV()) || {}).type;
    const p = S.players.find((x) => x.id === mv.pid);
    let def = CALL[type];
    if (!def && type === 'single' && B.rankOf(mv.cards[0]) === 12) def = { small: true, text: mv.cards[0] === 51 ? 'TOP DOG 2♠!' : 'BIG TWO!' };
    if (sfx[type]) sfx[type]();
    if (!def) return;
    const fx = $('fx');
    const suit = B.SUITS[B.suitOf(mv.cards[0])];
    const ic = type === 'flush' ? suit : def.ic;
    const mini = mv.cards.length === 5 ? `<div class="mini-row">${mv.cards.map((c, i) => cardHTML(c, '', `animation-delay:${200 + i * 70}ms`)).join('')}</div>` : '';
    const el = document.createElement('div');
    el.className = `call go ${type || ''}${def.small ? ' small' : ''}`;
    el.innerHTML = `${ic && !def.small ? `<div class="ic">${ic}</div>` : ''}<div class="ct">${mv.bomb ? '💣 ' : ''}${forceText || def.text}</div>${def.small ? '' : `<div class="cw">${p ? p.avatar + ' ' + esc(p.name) : ''}</div>${mini}`}`;
    fx.appendChild(el); setTimeout(() => el.remove(), 2200);
    if (reduceMotion) return;
    const felt = document.querySelector('.felt');
    if (type === 'flush') {
      for (let i = 0; i < 22; i++) {
        const d = document.createElement('div'); d.className = 'suitdrop'; d.textContent = suit;
        Object.assign(d.style, { left: Math.random() * 100 + '%', color: B.isRed(mv.cards[0]) ? '#ff6b8a' : '#e8e0ff', animationDuration: 1.2 + Math.random() * 1.3 + 's', animationDelay: Math.random() * .5 + 's', fontSize: 18 + Math.random() * 22 + 'px' });
        fx.appendChild(d); setTimeout(() => d.remove(), 3200);
      }
    }
    if (type === 'four' || type === 'fullhouse') { felt.classList.remove('quake'); void felt.offsetWidth; felt.classList.add('quake'); }
    if (type === 'straightflush' || type === 'royalflush') {
      const fl = document.createElement('div'); fl.className = 'flash'; fx.appendChild(fl); setTimeout(() => fl.remove(), 700);
      for (let i = 0; i < 3; i++) { const b = document.createElement('div'); b.className = 'bolt'; b.textContent = '⚡'; b.style.left = 20 + i * 30 + '%'; b.style.animationDelay = i * 0.12 + 's'; fx.appendChild(b); setTimeout(() => b.remove(), 900); }
      felt.classList.remove('quake'); void felt.offsetWidth; felt.classList.add('quake');
    }
    if (type === 'royalflush') {
      const r = document.createElement('div'); r.className = 'rays'; fx.prepend(r); setTimeout(() => r.remove(), 3300);
      confetti(260, ['#ffd166', '#fff3b0', '#ffb347', '#fff']);
      setTimeout(() => confetti(180, ['#ffd166', '#fff3b0', '#ffb347']), 600);
    }
    if (type === 'straightflush') confetti(140, ['#8fd9ff', '#b79bff', '#fff']);
  }

  // ---------- my hand ----------
  function renderHand() {
    const hand = B.sortHand(S.hand, bySuit, REV());
    const el = $('hand');
    const avail = el.clientWidth || 600, cw = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--cw')) || 72;
    const ov = hand.length > 1 ? Math.min(-6, Math.max(-cw * 0.62, (avail - 20 - cw * hand.length) / (hand.length - 1))) : 0;
    el.style.setProperty('--ov', ov + 'px');
    const key = hand.join(',') + '|' + [...selected].join(',') + '|' + S.startCard + '|' + (S.twist ? S.twist.kind : '');
    if (el._key === key) return;
    el._key = key;
    const luckySuit = S.twist && S.twist.kind === 'lucky' ? S.twist.suit : -1;
    el.innerHTML = hand.map((c) => cardHTML(c, (selected.has(c) ? 'sel' : '') + (S.startCard === c ? ' start' : '') + (B.suitOf(c) === luckySuit ? ' lucky' : ''))).join('');
  }

  // ---------- hand-finder chips ----------
  // one entry per distinct hand (same ranks / same flush suit), keeping the weakest legal version
  function distinct(list) {
    const seen = new Map();
    for (const p of list) {
      const sig = p.type === 'flush' ? 'f' + B.suitOf(p.cards[0]) + ':' + p.cards.map(B.rankOf).join(',') : p.cards.map(B.rankOf).join(',');
      const cur = seen.get(sig);
      if (!cur || (p.legal && !cur.legal) || (p.legal === cur.legal && p.key < cur.key)) seen.set(sig, p);
    }
    return [...seen.values()].sort((a, b) => a.key - b.key);
  }
  const CHIP = { pair: 'Pair', triple: 'Triple', straight: 'Straight', flush: 'Flush', fullhouse: 'Full House', four: 'Four', straightflush: 'Str. Flush', royalflush: 'Royal Flush' };
  function renderChips() {
    if (S.status !== 'playing' || S.spectator) { $('chips').innerHTML = ''; return; }
    const lead = S.leading;
    const groups = B.playsByType(S.hand, lead ? null : S.table, S.startCard, REV());
    const needN = !lead && S.table ? S.table.n : null;
    let html = '';
    for (const t of B.TYPE_ORDER) {
      if (t === 'single') continue;
      const list = distinct(groups[t]); if (!list.length) continue;
      if (myTurn() && needN && list[0].n !== needN && !list[0].bomb) continue;
      const legal = list.filter((p) => p.legal && (needN == null || p.n === needN || p.bomb));
      const dead = myTurn() && !legal.length;
      const five = list[0].n === 5;
      const hot = (t === 'straightflush' || t === 'four') && !dead;
      html += `<button class="chip${five ? ' five' : ''}${hot ? ' hot' : ''}${t === 'royalflush' ? ' royal' : ''}${dead ? ' dead' : ''}" data-t="${t}" title="${dead ? 'None of these beat the table' : 'Tap to pick one'}">${CHIP[t]} <b>×${myTurn() && needN ? legal.length : list.length}</b></button>`;
    }
    const need = myTurn() && needN === 1 ? 'Beat it with a higher single — or pass' : myTurn() && needN ? 'No hand of that size beats it — pass?' : 'Only singles in hand';
    $('chips').innerHTML = html || (S.hand.length ? `<span class="chip dead">${need}</span>` : '');
  }
  $('chips').addEventListener('click', (e) => {
    const b = e.target.closest('.chip[data-t]'); if (!b || b.classList.contains('dead')) return;
    const t = b.dataset.t;
    const lead = S.leading;
    const groups = B.playsByType(S.hand, lead ? null : S.table, S.startCard, REV());
    let list = groups[t];
    if (myTurn() && !lead) list = list.filter((p) => p.legal);
    list = distinct(list);
    if (!list.length) return;
    chipIdx[t] = ((chipIdx[t] ?? -1) + 1) % list.length;
    selected.clear(); for (const c of list[chipIdx[t]].cards) selected.add(c);
    sfx.select(); renderHand(); renderControls();
  });

  function selection() { return [...selected]; }
  function renderControls() {
    const mt = myTurn();
    const sel = selection();
    const combo = sel.length ? B.classify(sel, REV()) : null;
    const lead = S.leading;
    let ok = false, txt = '';
    if (!sel.length) txt = mt ? (lead ? (S.startCard != null ? `Your lead — include ${B.label(S.startCard)}` : 'Your lead — play anything') : `Beat ${S.table ? S.table.name : ''} or pass`) : '';
    else if (!combo) txt = '<span class="no">Not a valid hand</span>';
    else if (S.startCard != null && !sel.includes(S.startCard)) txt = `<span class="no">${combo.name} — must include ${B.label(S.startCard)}</span>`;
    else if (!lead && S.table && combo.n !== S.table.n && !combo.bomb) txt = `<span class="no">${combo.name} — need ${S.table.n} card${S.table.n > 1 ? 's' : ''}</span>`;
    else if (!lead && S.table && !B.beats(combo, S.table)) txt = `<span class="no">${combo.name} doesn't beat ${S.table.name}${REV() ? ' — Revolution round: 3 is the highest card!' : ''}</span>`;
    else { ok = true; txt = `<span class="ok">${combo.bomb && !lead && S.table && S.table.n !== 5 ? '💣 BOMB! ' : ''}${combo.name} ✓</span>`; }
    $('preview').innerHTML = txt;
    $('playBtn').disabled = !mt || !ok;
    $('passBtn').disabled = !mt || lead;
    $('hintBtn').disabled = !mt;
    $('sortBtn').textContent = bySuit ? 'Sort: suit' : 'Sort: rank';
  }

  function renderLog() {
    const ol = $('log');
    if (ol._len === S.log.length) return; ol._len = S.log.length;
    ol.innerHTML = S.log.map((e) => { const p = S.players.find((x) => x.id === e.pid); return `<li class="${e.kind}" style="--pc:${p ? p.color : 'transparent'}">${esc(e.text)}</li>`; }).join('');
    ol.scrollTop = ol.scrollHeight;
  }

  function renderLobby() {
    const isHost = S.hostId === S.you;
    if ($('lobbyCode')._c !== S.code) {
      $('lobbyCode')._c = S.code;
      const suits = ['♠', '♥', '♣', '♦'];
      $('lobbyCode').innerHTML = S.code.split('').map((L, i) => `<div class="card${i % 2 ? ' red' : ''}"><div class="cfront"><div class="tl">${L}<i>${suits[i]}</i></div><div class="pip">${L}</div><div class="br">${L}<i>${suits[i]}</i></div></div><div class="cback"></div></div>`).join('');
    }
    let seats = '';
    for (let i = 0; i < B.MAX_SEATS; i++) {
      const p = S.players[i];
      if (p) seats += `<div class="lseat"><div class="av" style="background:${p.color}33;box-shadow:inset 0 0 0 2px ${p.color}"><span>${p.avatar}</span></div><span class="nm">${esc(p.name)}${p.id === S.you ? ' (you)' : ''}${p.bot ? ' <span class="bot-tag">BOT</span>' : ''}</span>${p.bot && isHost ? `<button class="x" data-rm="${p.id}" title="Remove bot">✕</button>` : ''}</div>`;
      else seats += `<div class="lseat empty">${isHost ? '<button class="add" data-add="1">＋ Add bot</button>' : 'Open seat'}</div>`;
    }
    if ($('lobbySeats')._h !== seats) { $('lobbySeats').innerHTML = seats; $('lobbySeats')._h = seats; }
    $('roundOpts').innerHTML = B.ROUND_OPTIONS.map((r) => `<button data-r="${r}" class="${S.maxRounds === r ? 'on' : ''}" ${isHost ? '' : 'disabled'}>${r}</button>`).join('');
    const n = S.players.length;
    $('lobbyMsg').textContent = isHost ? (n < 2 ? 'Send the link to friends, or add a bot to start right away.' : `${n} at the table. Deal when ready!`) : `Waiting for ${esc((S.players.find((p) => p.id === S.hostId) || {}).name || 'the host')} to deal…`;
    $('startBtn').classList.toggle('hidden', !isHost);
    $('startBtn').disabled = n < 2;
    $('twistToggle').checked = S.twistsOn !== false; $('twistToggle').disabled = !isHost;
  }
  $('lobbySeats').addEventListener('click', (e) => {
    const a = e.target.closest('[data-add]'), r = e.target.closest('[data-rm]');
    if (a) sendMsg({ type: 'settings', addBot: true });
    if (r) sendMsg({ type: 'settings', removeBot: r.dataset.rm });
  });
  $('roundOpts').addEventListener('click', (e) => { const b = e.target.closest('button[data-r]'); if (b && !b.disabled) sendMsg({ type: 'settings', rounds: +b.dataset.r }); });
  $('startBtn').onclick = () => sendMsg({ type: 'start' });
  const copyLink = async () => { const url = location.origin + location.pathname + '?room=' + S.code; try { await navigator.clipboard.writeText(url); toast('Invite link copied!'); } catch { toast(url); } };
  $('copyBtn').onclick = copyLink; $('lobbyCopy').onclick = copyLink;

  // ---------- hand interaction ----------
  $('hand').addEventListener('click', (e) => {
    const c = e.target.closest('.card'); if (!c || S.spectator) return;
    const v = +c.dataset.c;
    selected.has(v) ? selected.delete(v) : selected.add(v);
    if (selected.size > 5) selected.delete([...selected][0]);
    sfx.select(); hintIdx = -1;
    renderHand(); renderControls();
  });
  $('playBtn').onclick = () => { if (!$('playBtn').disabled) { sendMsg({ type: 'play', cards: selection() }); selected.clear(); } };
  $('passBtn').onclick = () => { if (!$('passBtn').disabled) { sendMsg({ type: 'pass' }); selected.clear(); renderHand(); } };
  $('sortBtn').onclick = () => { bySuit = !bySuit; renderHand(); renderControls(); };
  $('hintBtn').onclick = () => {
    // strongest-shedding hint first: prefer bigger hands when leading
    let plays = B.legalPlays(S.hand, S.leading ? null : S.table, S.startCard, REV());
    if (S.leading) plays = plays.sort((a, b) => b.n - a.n || a.key - b.key);
    if (!plays.length) { toast(S.leading ? 'Hmm, no plays?' : 'Nothing beats that — pass!'); return; }
    hintIdx = (hintIdx + 1) % plays.length;
    selected.clear(); for (const c of plays[hintIdx].cards) selected.add(c);
    renderHand(); renderControls();
  };
  document.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT') return;
    if (e.key === 'Enter' && !$('playBtn').disabled) $('playBtn').click();
    if (e.key === 'Escape') { selected.clear(); renderHand(); renderControls(); }
  });

  // ---------- timer rings ----------
  setInterval(() => {
    if (!S || S.status !== 'playing') return;
    const frac = Math.max(0, Math.min(1, (S.turnEndsAt - (Date.now() - offset)) / (S.turnSeconds * 1000)));
    document.querySelectorAll('[data-pid]').forEach((el) => {
      const rg = el.querySelector('.rg'); if (!rg) return;
      const on = el.dataset.pid === S.turnPid;
      rg.style.strokeDashoffset = on ? 132 * (1 - frac) : 132;
      rg.style.stroke = frac < 0.2 ? '#ff6b6b' : 'var(--gold)';
    });
  }, 250);
  window.addEventListener('resize', () => { if (S && S.status !== 'lobby') { $('hand')._key = ''; renderHand(); } });

  // ---------- reactions ----------
  function showReact(rpid, emoji) {
    const el = document.querySelector(`.seat[data-pid="${rpid}"], .me-chip[data-pid="${rpid}"]`); if (!el) return;
    const f = document.createElement('span'); f.className = 'react-float'; f.textContent = emoji; el.appendChild(f); setTimeout(() => f.remove(), 1900);
  }
  $('reacts').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) sendMsg({ type: 'react', emoji: b.dataset.e }); });

  // ---------- results ----------
  function showResults() {
    const r = S.results; if (!r) return;
    const final = S.status === 'ended';
    const w = S.players.find((p) => p.id === r.winner);
    $('resCrown').textContent = final ? '👑' : '🏆';
    const champs = S.players.filter((p) => S.winnerIds.includes(p.id));
    $('resTitle').textContent = final ? `${champs.map((p) => p.name).join(' & ')} wins the match!` : `${w ? w.name : ''} wins round ${r.round}!`;
    $('resRows').innerHTML = S.players.slice().sort((a, b) => b.score - a.score).map((p) => {
      const row = r.rows.find((x) => x.id === p.id) || { left: 0, penalty: 0, hand: [] };
      const isW = p.id === r.winner;
      return `<div class="rrow${(final ? S.winnerIds.includes(p.id) : isW) ? ' win' : ''}"><span style="font-size:24px">${p.avatar}</span>
        <div><div class="rn">${esc(p.name)}</div><div class="left">${row.hand.map((c) => cardHTML(c)).join('')}</div>${final && p.missions ? `<div class="rmiss">${p.missions.map((m) => `<span class="${m.done ? 'ok' : ''}">${m.done ? '🎯✓' : '✗'} ${esc(m.text)}${m.done ? ' +' + m.pts : ''}</span>`).join('')}</div>` : ''}</div>
        <span class="pen${isW ? ' gain' : ''}">${isW ? '+' + (row.gain || 0) : row.penalty ? '−' + row.penalty : '0'}</span>
        <span class="tot">${p.score > 0 ? '+' : ''}${p.score}</span></div>`;
    }).join('');
    const isHost = S.hostId === S.you;
    $('nextBtn').classList.toggle('hidden', !isHost);
    $('nextBtn').textContent = final ? 'Play again' : `Deal round ${r.round + 1}`;
    $('resNote').textContent = final ? 'Final scores' : isHost ? 'Next round deals itself in 25 seconds.' : 'Waiting for the host to deal the next round…';
    $('resultModal').classList.remove('hidden');
    if (final || r.winner === S.you) { sfx.win(); confetti(final ? 240 : 120); if (final) coinShower(); }
  }
  $('nextBtn').onclick = () => { sendMsg({ type: 'next' }); $('resultModal').classList.add('hidden'); };
  $('resClose').onclick = () => $('resultModal').classList.add('hidden');

  // ---------- twists ----------
  function renderTwist() {
    const t = S.twist, on = t && S.status === 'playing';
    $('twistBadge').classList.toggle('hidden', !on);
    if (on) $('twistBadge').innerHTML = `<span class="tb-ic">${t.icon}</span><span><b>${esc(t.name)}</b><small>${esc(t.desc)}</small></span>`;
    $('dirRing').classList.toggle('hidden', !(on && S.dir === -1));
    document.querySelector('.felt').classList.toggle('rev', !!(on && t.kind === 'revolution'));
    // a reminder right above everyone's hand, so nobody misses the twist (esp. on phones)
    const strip = $('twistStrip');
    const show = on && t.kind !== 'classic';
    strip.classList.toggle('hidden', !show);
    strip.classList.toggle('rev', !!(show && t.kind === 'revolution'));
    if (show) {
      const key = t.kind + ':' + (t.suit ?? '');
      if (strip._k !== key) {
        strip._k = key;
        const ladder = t.kind === 'revolution'
          ? `<div class="ladder"><span class="end">LOW</span>${['2', 'A', 'K', 'Q', 'J', '10', '9', '8', '7', '6', '5', '4', '3'].map((r) => `<i class="${r === '3' ? 'top' : r === '2' ? 'bottom' : ''}">${r}</i>`).join('')}<span class="end">HIGH</span></div>`
          : '';
        const msg = t.kind === 'revolution' ? '<b>REVOLUTION:</b> 3 is the HIGHEST card, 2 is the LOWEST. Suits stay ♦ &lt; ♣ &lt; ♥ &lt; ♠.' : `<b>${esc(t.name)}:</b> ${esc(t.desc)}`;
        strip.innerHTML = `<div class="ts-row"><span class="ts-ic">${t.icon}</span><span>${msg}</span></div>${ladder}`;
      }
    }
  }
  function twistReveal(t) {
    const fx = $('fx');
    const el = document.createElement('div');
    el.className = 'twist-card tw-' + t.kind;
    el.innerHTML = `<div class="tc-inner"><div class="tc-back">🎴</div><div class="tc-front"><div class="tc-k">Round ${S.round} twist</div><div class="tc-ic">${t.icon}</div><div class="tc-n">${esc(t.name)}</div><div class="tc-d">${esc(t.desc)}</div></div></div>`;
    // Revolution turns the whole game upside down, so it stays on screen longer
    const life = t.kind === 'revolution' ? 6000 : 3600;
    el.style.animationDuration = life + 'ms';
    fx.appendChild(el); setTimeout(() => el.remove(), life);
    if (t.kind === 'revolution') toast('🔁 Revolution! 3 is HIGH and 2 is LOW this round.');
    chord([392, 523, 659], 0.25, 'triangle', 0.08, 0.08); setTimeout(() => noise(0.15, 2000, 0.2), 500);
  }
  function renderMissions() {
    const list = S.myMissions || [];
    $('missionBox').classList.toggle('hidden', !list.length || S.status === 'lobby');
    const html = list.map((m) => `<li class="${m.done ? 'done' : ''}"><span class="chk">${m.done ? '✓' : ''}</span><span class="txt">${esc(m.text)}</span><span class="pts">+${m.pts}</span></li>`).join('');
    if ($('missionList')._h !== html) { $('missionList').innerHTML = html; $('missionList')._h = html; }
  }

  // ---------- reactions ----------
  function emote(pid, e) {
    const el = document.querySelector(`.seat[data-pid="${pid}"] .av, .me-chip[data-pid="${pid}"] .av`); if (!el) return;
    const b = document.createElement('span'); b.className = 'emote'; b.textContent = e; el.appendChild(b); setTimeout(() => b.remove(), 1700);
  }
  function floatAt(pid, text) {
    const el = document.querySelector(`.seat[data-pid="${pid}"], .me-chip[data-pid="${pid}"]`); if (!el) return;
    const f = document.createElement('span'); f.className = 'float-pts'; f.textContent = text; el.appendChild(f); setTimeout(() => f.remove(), 1600);
  }
  function boomFx() {
    const fx = $('fx'), felt = document.querySelector('.felt');
    const b = document.createElement('div'); b.className = 'boom'; fx.appendChild(b); setTimeout(() => b.remove(), 900);
    felt.classList.remove('quake'); void felt.offsetWidth; felt.classList.add('quake');
    tone(60, 0.8, 'sawtooth', 0.14); noise(0.6, 120, 0.45); tone(40, 1, 'square', 0.08, 0.05);
  }

  // ---------- chips & coins ----------
  function chipFlight() {
    const r = S.results; if (!r || reduceMotion) return;
    const to = seatEl(r.winner); if (!to) return;
    const tc = center(to);
    let k = 0;
    for (const row of r.rows) {
      if (!row.penalty) continue;
      const from = seatEl(row.id); if (!from) continue;
      const fc = center(from);
      const n = Math.min(10, Math.max(1, Math.ceil(row.penalty / 2)));
      for (let i = 0; i < n; i++) {
        const c = document.createElement('div'); c.className = 'pchip c' + (i % 3);
        Object.assign(c.style, { left: fc.x - 11 + 'px', top: fc.y - 11 + 'px' });
        flyLayer.appendChild(c);
        const midX = (fc.x + tc.x) / 2 + (Math.random() - 0.5) * 80, midY = Math.min(fc.y, tc.y) - 80 - Math.random() * 60;
        c.animate([{ transform: 'translate(0,0) scale(.6)', opacity: 0 }, { transform: `translate(${midX - fc.x}px, ${midY - fc.y}px) scale(1.1) rotate(180deg)`, opacity: 1, offset: 0.5 }, { transform: `translate(${tc.x - fc.x}px, ${tc.y - fc.y}px) scale(.7) rotate(360deg)`, opacity: 1 }],
          { duration: 800, delay: k * 45, easing: 'cubic-bezier(.4,0,.3,1)', fill: 'both' }).onfinish = () => c.remove();
        setTimeout(() => tone(1400 + Math.random() * 400, 0.05, 'triangle', 0.04), k * 45 + 780);
        k++;
      }
    }
    floatAt(r.winner, '+' + (r.rows.find((x) => x.id === r.winner) || {}).gain);
  }
  function coinShower() {
    if (reduceMotion) return;
    for (let i = 0; i < 40; i++) {
      const c = document.createElement('div'); c.className = 'coin'; c.textContent = '🪙';
      Object.assign(c.style, { left: Math.random() * 100 + 'vw', animationDuration: 1.6 + Math.random() * 1.6 + 's', animationDelay: Math.random() * 1.2 + 's', fontSize: 18 + Math.random() * 20 + 'px' });
      flyLayer.appendChild(c); setTimeout(() => c.remove(), 4500);
    }
  }

  // ---------- themes ----------
  const THEMES = { classic: 'Classic green', neon: 'Neon arcade', sea: 'Night sea', royal: 'Royal red' };
  const BACKS = { coral: 'Coral', navy: 'Navy', gold: 'Gold', mint: 'Mint' };
  function applyTheme() {
    document.body.dataset.theme = store.get('bigtwo.theme') || 'classic';
    document.body.dataset.back = store.get('bigtwo.back') || 'coral';
    $('themeOpts').innerHTML = Object.entries(THEMES).map(([k, n]) => `<button class="sw-t t-${k}${document.body.dataset.theme === k ? ' on' : ''}" data-theme="${k}" title="${n}"></button>`).join('');
    $('backOpts').innerHTML = Object.entries(BACKS).map(([k, n]) => `<button class="sw-b b-${k}${document.body.dataset.back === k ? ' on' : ''}" data-back="${k}" title="${n}"></button>`).join('');
  }
  applyTheme();
  $('themeBtn').onclick = (e) => { e.stopPropagation(); $('themePop').classList.toggle('hidden'); };
  document.addEventListener('click', (e) => { if (!e.target.closest('#themePop') && e.target !== $('themeBtn')) $('themePop').classList.add('hidden'); });
  $('themePop').addEventListener('click', (e) => {
    const t = e.target.closest('[data-theme]'), b = e.target.closest('[data-back]');
    if (t) store.set('bigtwo.theme', t.dataset.theme);
    if (b) store.set('bigtwo.back', b.dataset.back);
    applyTheme();
  });
  $('twistToggle').onchange = (e) => sendMsg({ type: 'settings', twists: e.target.checked });

  // ---------- background music (generated, no files) ----------
  let musicOn = store.get('bigtwo.music') !== 'off', musicTimer = null, beat = 0, nextT = 0;
  const PROG = [[220, 261.6, 329.6, 392], [146.8, 174.6, 220, 261.6], [196, 246.9, 293.7, 349.2], [130.8, 164.8, 196, 246.9]]; // Am7 Dm7 G7 Cmaj7
  function musicTick() {
    if (!musicOn || muted || !S || S.status === 'lobby') return;
    const a = ac(); if (a.state === 'suspended') return;
    const tense = S.players.some((x) => x.cards === 1) && S.status === 'playing';
    const spb = 60 / (tense ? 128 : 88);
    if (nextT < a.currentTime) nextT = a.currentTime + 0.05;
    while (nextT < a.currentTime + 0.3) {
      const w = nextT - a.currentTime, bar = Math.floor(beat / 4) % 4, chordF = PROG[bar];
      if (beat % 4 === 0) chordF.forEach((f) => tone(f, spb * 3.6, 'sine', 0.018, w));
      tone(chordF[0] / 2, spb * 0.9, 'triangle', 0.05, w);
      noise(0.03, 7000, beat % 2 ? 0.05 : 0.025, w);
      if (tense && beat % 2) tone(chordF[3] * 2, 0.08, 'square', 0.012, w);
      nextT += spb; beat++;
    }
  }
  function paintMusic() { $('musicBtn').textContent = musicOn ? '🎵' : '🎵 off'; }
  paintMusic();
  $('musicBtn').onclick = () => { musicOn = !musicOn; store.set('bigtwo.music', musicOn ? 'on' : 'off'); paintMusic(); try { ac().resume(); } catch {} };
  document.addEventListener('pointerdown', () => { try { if (musicOn) ac().resume(); } catch {} }, { once: true });
  musicTimer = setInterval(musicTick, 120);

  // debug/test hook: preview a hand-name callout (used by the dev page check)
  window.__bigtwoCallout = (type, cards, extra) => comboCallout({ pid: S && S.you, type, cards, ...(extra || {}) });
})();
