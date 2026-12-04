/* Splash! client */
(() => {
  'use strict';
  const K = window.ArcadeKit, R = window.SplashRules, $ = (id) => document.getElementById(id), esc = K.esc;
  let S = null, offset = 0, seenMove = 0, seenRound = 0, pickFor = null, resultFor = null;
  const sfx = {
    play: () => K.noise(0.05, 1500, 0.3),
    draw: () => { K.noise(0.04, 2500, 0.2); K.tone(500, 0.06, 'triangle', 0.05); },
    sting: () => { K.tone(1400, 0.05, 'square', 0.05); K.tone(900, 0.12, 'sawtooth', 0.05, 0.05); },
    current: () => K.chord([330, 440, 554, 659, 554, 440], 0.12, 'sine', 0.05, 0.04),
    net: () => { K.tone(200, 0.25, 'triangle', 0.08); K.noise(0.2, 400, 0.15); },
    kraken: () => { K.tone(70, 0.6, 'sawtooth', 0.12); K.tone(55, 0.8, 'square', 0.06, 0.1); K.noise(0.4, 150, 0.3); },
    rainbow: () => K.chord([523, 659, 784, 1047, 1319], 0.16, 'sine', 0.06, 0.05),
    swap: () => { K.chord([400, 600, 800, 600, 400], 0.12, 'triangle', 0.06, 0.06); },
    splash: () => { K.noise(0.35, 300, 0.35); K.chord([880, 1175, 1568], 0.2, 'sine', 0.07, 0.06); },
    caught: () => { K.tone(220, 0.3, 'sawtooth', 0.07); K.tone(165, 0.4, 'sawtooth', 0.06, 0.15); },
    turn: () => { K.tone(880, 0.1, 'sine', 0.1); K.tone(1320, 0.14, 'sine', 0.07, 0.09); },
    win: () => K.chord([523, 659, 784, 1047], 0.25, 'triangle', 0.1, 0.1), err: () => K.tone(160, 0.2, 'square', 0.05),
  };
  K.muteButton($('muteBtn'));
  const net = K.start({ game: 'splash', onMessage });
  $('copyBtn').onclick = net.copyLink; $('lobbyCopy').onclick = net.copyLink;
  const flyLayer = document.createElement('div'); flyLayer.className = 'fly-layer'; document.body.appendChild(flyLayer);
  const center = (el) => { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; };

  function cardHTML(c, extra = '', style = '') {
    if (!c) return '';
    const wild = R.isWild(c);
    const col = c.color != null ? R.COLORS[c.color] : null;
    const k = R.KINDS[c.kind];
    const sym = c.kind === 'num' ? c.value : k.icon;
    const corner = c.kind === 'num' ? c.value : c.kind === 'net' ? '+2' : c.kind === 'kraken' ? '+3' : k.icon;
    const mid = c.kind === 'num' ? `<div class="mid">${sym}</div>` : `<div class="mid icon">${sym}${c.kind === 'net' ? '<small>+2</small>' : c.kind === 'kraken' ? '<small style="color:#fff">+3</small>' : ''}</div>`;
    return `<div class="scard${wild ? ' wild' : ''} ${extra}" data-id="${c.id}" style="${col ? `--c:${col.hex};--d:${col.dark};` : ''}${style}"><div class="oval"></div>${mid}<div class="tl">${corner}</div><div class="br">${corner}</div></div>`;
  }
  function banner(t, cls = '') { $('banner').innerHTML = `<div class="bn ${cls}">${t}</div>`; clearTimeout(banner.t); banner.t = setTimeout(() => ($('banner').innerHTML = ''), 1900); }
  function bigIcon(ic, cls = '') { const el = document.createElement('div'); el.className = 'big-icon ' + cls; el.textContent = ic; $('fx').appendChild(el); setTimeout(() => el.remove(), 1300); }
  function splashFx() {
    for (let i = 0; i < 26; i++) { const d = document.createElement('div'); d.className = 'droplet'; const a = Math.random() * Math.PI * 2, r = 80 + Math.random() * 160; Object.assign(d.style, { left: '50%', top: '48%', '--dx': Math.cos(a) * r + 'px', '--dy': Math.sin(a) * r + 'px' }); $('fx').appendChild(d); setTimeout(() => d.remove(), 1000); }
  }
  function emote(pid, e) { const el = document.querySelector(`.seat[data-pid="${pid}"] .av, .me-chip[data-pid="${pid}"] .av`); if (!el) return; const b = document.createElement('span'); b.className = 'emote'; b.textContent = e; el.appendChild(b); setTimeout(() => b.remove(), 1700); }
  const nameOf = (id) => (S && S.players.find((p) => p.id === id) || {}).name || '';

  function onMessage(m) {
    switch (m.type) {
      case 'state': onState(m); break;
      case 'error': sfx.err(); K.toast(m.msg, true); break;
      case 'deal': banner(`Round ${m.round} — deal!`); break;
      case 'splashCall': sfx.splash(); splashFx(); banner(`💦 ${esc(nameOf(m.pid))}: SPLASH!`, 'blue'); emote(m.pid, '💦'); break;
      case 'splashWatch': if (S && m.pid !== S.you) K.toast(`⚠ ${nameOf(m.pid)} has one card and didn't call SPLASH — catch them!`); break;
      case 'caught': sfx.caught(); banner(`🎣 ${esc(nameOf(m.by))} caught ${esc(nameOf(m.pid))}! +2`, 'red'); emote(m.pid, '😫'); emote(m.by, '😏'); break;
      case 'roundWin': emote(m.pid, '🏆'); break;
    }
  }

  const myTurn = () => S && S.status === 'playing' && S.turnPid === S.you;
  function onState(st) {
    const prevTurn = S && S.turnPid, prev = S;
    S = st; offset = Date.now() - st.now;
    let fresh = null;
    if (S.lastMove && S.lastMove.moveNo > seenMove) { if (prev) fresh = S.lastMove; seenMove = S.lastMove.moveNo; }
    render();
    if (fresh) animateMove(fresh, prev);
    if (S.turnPid !== prevTurn && myTurn()) { sfx.turn(); }
    if (S.status === 'playing' && S.round !== seenRound) { seenRound = S.round; $('resultModal').classList.add('hidden'); }
    if ((S.status === 'roundEnd' || S.status === 'ended') && S.results && resultFor !== S.results.round + S.status) { resultFor = S.results.round + S.status; setTimeout(showResults, 1200); }
  }

  // ---------- layout ----------
  const POS = { 1: ['top'], 2: ['tl', 'tr'], 3: ['left', 'top', 'right'], 4: ['left', 'tl', 'tr', 'right'], 5: ['left', 'tl', 'top', 'tr', 'right'] };
  function seatOrder() {
    const ps = S.players, n = ps.length;
    let start = ps.findIndex((p) => p.id === S.you); if (start < 0) start = 0;
    const others = []; for (let i = 1; i < n; i++) others.push(ps[(start + i) % n]);
    const pos = POS[others.length] || [];
    return { mine: ps[start], others: others.map((p, i) => ({ p, pos: pos[i] })) };
  }
  const ring = () => '<svg viewBox="0 0 48 48"><circle class="rb" cx="24" cy="24" r="21"/><circle class="rg" cx="24" cy="24" r="21" stroke-dasharray="132" stroke-dashoffset="132"/></svg>';

  function render() {
    $('roomCode').textContent = S.code;
    $('roundNum').textContent = S.round ? `${S.round}/${S.maxRounds}` : '–';
    const lobby = S.status === 'lobby';
    $('lobby').classList.toggle('hidden', !lobby);
    document.querySelector('.me-area').classList.toggle('hidden', lobby || S.spectator);
    if (lobby) return renderLobby();
    const { mine, others } = seatOrder();
    $('seats').innerHTML = others.map(({ p, pos }) => {
      const mini = Array.from({ length: Math.min(p.cards, 12) }, () => '<div class="mini"></div>').join('');
      return `<div class="seat p-${pos}${S.turnPid === p.id ? ' turn' : ''}" data-pid="${p.id}">
        <div class="fan">${mini}<span class="count${p.cards === 1 ? ' one' : ''}">${p.cards}</span></div>
        <div class="seat-info">${p.cards === 1 && p.called ? '<span class="splash-tag">💦 SPLASH</span>' : ''}<div class="av" style="background:${p.color}33;box-shadow:inset 0 0 0 2px ${p.color}">${ring()}<span>${p.avatar}</span></div>
          <div><div class="s-name">${esc(p.name)}${p.connected ? '' : ' 💤'}</div><div class="s-sub"><span>${p.score} pts</span>${p.bot ? '<span class="bot-tag">BOT</span>' : ''}</div></div></div></div>`;
    }).join('');
    $('meChip').className = 'me-chip' + (S.turnPid === mine.id ? ' turn' : '');
    $('meChip').dataset.pid = mine.id;
    $('meChip').innerHTML = `<div class="av" style="background:${mine.color}33;box-shadow:inset 0 0 0 2px ${mine.color}">${ring()}<span>${mine.avatar}</span></div><div><div class="s-name">${esc(mine.name)}</div><div class="s-sub"><span>${mine.score} pts</span><span>· ${mine.cards} cards</span></div></div>`;
    // table centre
    const col = R.COLORS[S.color] || R.COLORS[3];
    document.documentElement.style.setProperty('--cur', col.hex);
    $('dirRing').className = 'dir-ring' + (S.dir < 0 ? ' ccw' : '');
    $('dirRing').textContent = S.dir < 0 ? '⟲' : '⟳';
    const key = S.top ? S.top.id + ':' + S.under.map((c) => c.id).join(',') : '';
    if ($('discard')._k !== key) {
      $('discard')._k = key;
      $('discard').innerHTML = [...S.under, S.top].filter(Boolean).map((c, i, arr) => cardHTML(c, '', `transform:rotate(${((c.id * 37) % 30) - 15}deg) translate(${((c.id * 13) % 10) - 5}px, ${((c.id * 7) % 10) - 5}px);${i < arr.length - 1 ? 'filter:brightness(.8)' : ''}`)).join('');
    }
    $('drawCount').textContent = `${S.drawCount} in the sea`;
    $('pendingBadge').classList.toggle('hidden', !S.pending);
    if (S.pending) $('pendingBadge').textContent = `${R.KINDS[S.pending.kind].icon} +${S.pending.amount} pending!`;
    renderHand(); renderControls(); renderLog();
  }

  function playable(c) { return myTurn() && R.canPlay(c, S.top, S.color, S.pending) && (!S.drawn || S.drawn.id === c.id); }
  function renderHand() {
    const order = (c) => (c.color == null ? 9 : c.color) * 100 + (c.kind === 'num' ? c.value : 20 + Object.keys(R.KINDS).indexOf(c.kind));
    const hand = S.hand.slice().sort((a, b) => order(a) - order(b));
    const el = $('hand'), avail = el.clientWidth || 600, cw = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--cw')) || 76;
    el.style.setProperty('--ov', (hand.length > 1 ? Math.min(-6, Math.max(-cw * 0.6, (avail - 20 - cw * hand.length) / (hand.length - 1))) : 0) + 'px');
    const html = hand.map((c) => cardHTML(c, (myTurn() ? (playable(c) ? 'ok' : 'no') : '') + (S.drawn && S.drawn.id === c.id ? ' fresh' : ''))).join('');
    if (el._h !== html) { el.innerHTML = html; el._h = html; }
  }
  function renderControls() {
    const mt = myTurn();
    const me = S.players.find((p) => p.id === S.you);
    const any = S.hand.some(playable);
    $('drawBtn').classList.toggle('hidden', !!S.drawn);
    $('drawBtn').disabled = !mt;
    $('drawBtn').textContent = S.pending ? `Draw ${S.pending.amount}` : 'Draw';
    $('drawPile').classList.toggle('go', mt && !any && !S.drawn);
    $('keepBtn').classList.toggle('hidden', !(mt && S.drawn));
    const w = S.splashWatch;
    $('splashBtn').classList.toggle('hidden', !((w && w.pid === S.you) || (mt && me && me.cards === 2 && !me.called)));
    $('catchBtn').classList.toggle('hidden', !(w && w.pid !== S.you && !S.spectator));
    if (w && w.pid !== S.you) $('catchBtn').textContent = `🎣 Catch ${nameOf(w.pid)}!`;
    $('prompt').textContent = S.status !== 'playing' ? '' : mt ? (S.drawn ? 'You drew a playable card — play it or keep it.' : S.pending ? `Stack a ${R.KINDS[S.pending.kind].name} or draw ${S.pending.amount}!` : any ? 'Your turn — play a glowing card.' : 'No match — draw from the sea.') : `${nameOf(S.turnPid)}'s turn`;
  }
  function renderLog() {
    const ol = $('log'); if (ol._n === S.log.length) return; ol._n = S.log.length;
    ol.innerHTML = S.log.map((e) => { const p = S.players.find((x) => x.id === e.pid); return `<li class="${e.kind}" style="--pc:${p ? p.color : 'transparent'}">${esc(e.text)}</li>`; }).join('');
    ol.scrollTop = ol.scrollHeight;
  }
  function renderLobby() {
    const isHost = S.hostId === S.you;
    if ($('lobbyCode')._c !== S.code) { $('lobbyCode')._c = S.code; $('lobbyCode').innerHTML = S.code.split('').map((L, i) => `<div class="scard" style="--c:${R.COLORS[i].hex};--d:${R.COLORS[i].dark}"><div class="oval"></div><div class="mid">${L}</div></div>`).join(''); }
    let seats = '';
    for (let i = 0; i < R.MAX_SEATS; i++) {
      const p = S.players[i];
      seats += p ? `<div class="lseat"><div class="av" style="background:${p.color}33;box-shadow:inset 0 0 0 2px ${p.color}"><span>${p.avatar}</span></div><span class="nm">${esc(p.name)}${p.id === S.you ? ' (you)' : ''}${p.bot ? ' <span class="bot-tag">BOT</span>' : ''}</span>${p.bot && isHost ? `<button class="x" data-rm="${p.id}">✕</button>` : ''}</div>`
        : `<div class="lseat empty">${isHost ? '<button class="add" data-add="1">＋ Add bot</button>' : 'Open seat'}</div>`;
    }
    if ($('lobbySeats')._h !== seats) { $('lobbySeats').innerHTML = seats; $('lobbySeats')._h = seats; }
    $('roundOpts').innerHTML = R.ROUND_OPTIONS.map((r) => `<button data-r="${r}" class="${S.maxRounds === r ? 'on' : ''}" ${isHost ? '' : 'disabled'}>${r}</button>`).join('');
    $('lobbyMsg').textContent = isHost ? (S.players.length < 2 ? 'Share the link or add a bot to start.' : `${S.players.length} in the lagoon. Deal when ready!`) : 'Waiting for the host to deal…';
    $('startBtn').classList.toggle('hidden', !isHost); $('startBtn').disabled = S.players.length < 2;
  }
  $('lobbySeats').addEventListener('click', (e) => { if (e.target.closest('[data-add]')) net.send({ type: 'addBot' }); const r = e.target.closest('[data-rm]'); if (r) net.send({ type: 'removeBot', id: r.dataset.rm }); });
  $('roundOpts').addEventListener('click', (e) => { const b = e.target.closest('[data-r]'); if (b && !b.disabled) net.send({ type: 'settings', rounds: +b.dataset.r }); });
  $('startBtn').onclick = () => net.send({ type: 'start' });

  // ---------- actions ----------
  $('hand').addEventListener('click', (e) => {
    const el = e.target.closest('.scard'); if (!el || !myTurn()) return;
    const c = S.hand.find((x) => x.id === +el.dataset.id); if (!c) return;
    if (!playable(c)) { sfx.err(); K.toast(S.pending ? `Stack a ${R.KINDS[S.pending.kind].name} or draw ${S.pending.amount}.` : 'Match the colour or symbol!', true); return; }
    if (R.isWild(c)) return openPicker(c);
    sendPlay(c);
  });
  function sendPlay(c, color, target) {
    const me = S.players.find((p) => p.id === S.you);
    net.send({ type: 'play', id: c.id, color, target, splash: me && me.cards === 2 && me.called });
  }
  function openPicker(c) {
    pickFor = { card: c, color: null };
    $('pickTitle').textContent = `${R.KINDS[c.kind].icon} ${R.KINDS[c.kind].name} — pick a colour`;
    $('colorPick').classList.remove('hidden'); $('targetPick').classList.add('hidden');
    $('colorPick').innerHTML = R.COLORS.map((col, i) => `<button data-col="${i}" style="background:linear-gradient(160deg, ${col.hex}, ${col.dark})">${col.name}</button>`).join('');
    $('picker').classList.remove('hidden');
  }
  $('colorPick').addEventListener('click', (e) => {
    const b = e.target.closest('[data-col]'); if (!b || !pickFor) return;
    pickFor.color = +b.dataset.col;
    if (pickFor.card.kind === 'swap') {
      $('pickTitle').textContent = '🐚 Swap hands with who?';
      $('colorPick').classList.add('hidden'); $('targetPick').classList.remove('hidden');
      $('targetPick').innerHTML = S.players.filter((p) => p.id !== S.you).map((p) => `<button data-t="${p.id}"><span>${p.avatar}</span><span>${esc(p.name)}</span><span>${p.cards} cards</span></button>`).join('');
      return;
    }
    $('picker').classList.add('hidden'); sendPlay(pickFor.card, pickFor.color); pickFor = null;
  });
  $('targetPick').addEventListener('click', (e) => { const b = e.target.closest('[data-t]'); if (!b || !pickFor) return; $('picker').classList.add('hidden'); sendPlay(pickFor.card, pickFor.color, b.dataset.t); pickFor = null; });
  $('pickCancel').onclick = () => { $('picker').classList.add('hidden'); pickFor = null; };
  const draw = () => { if (myTurn() && !S.drawn) net.send({ type: 'draw' }); };
  $('drawBtn').onclick = draw; $('drawPile').onclick = draw;
  $('keepBtn').onclick = () => net.send({ type: 'keep' });
  $('splashBtn').onclick = () => net.send({ type: 'splash' });
  $('catchBtn').onclick = () => net.send({ type: 'catch' });

  // ---------- animations ----------
  function seatEl(pid) { return document.querySelector(`.seat[data-pid="${pid}"]`) || (pid === S.you ? $('hand') : null); }
  function flyCard(fromEl, toEl, card, back) {
    if (!fromEl || !toEl) return;
    const a = center(fromEl), b = center(toEl);
    const wrap = document.createElement('div');
    wrap.innerHTML = back ? '<div class="scard back"></div>' : cardHTML(card);
    const el = wrap.firstChild; el.style.left = a.x - 25 + 'px'; el.style.top = a.y - 36 + 'px';
    flyLayer.appendChild(el);
    el.animate([{ transform: 'translate(0,0) rotate(-20deg) scale(.8)' }, { transform: `translate(${(b.x - a.x) / 2}px, ${(b.y - a.y) / 2 - 60}px) rotate(10deg) scale(1.15)`, offset: 0.5 }, { transform: `translate(${b.x - a.x}px, ${b.y - a.y}px) rotate(0) scale(1)` }],
      { duration: 480, easing: 'cubic-bezier(.3,.8,.3,1)' }).onfinish = () => el.remove();
  }
  function animateMove(mv) {
    const p = mv.pid;
    if (mv.kind === 'play') {
      flyCard(seatEl(p), $('discard'), mv.card);
      const k = mv.card.kind;
      setTimeout(() => {
        if (sfx[k]) sfx[k](); else sfx.play();
        if (k === 'sting') { bigIcon('🪼'); const n = S.players.length; const idx = S.players.findIndex((x) => x.id === p); const victim = S.players[((idx + (S.dir)) % n + n) % n]; if (victim) emote(victim.id, '😵'); }
        if (k === 'current') bigIcon('🌀', 'spin');
        if (k === 'net') { bigIcon('🕸️'); $('lagoon').classList.remove('shake'); void $('lagoon').offsetWidth; $('lagoon').classList.add('shake'); }
        if (k === 'kraken') { bigIcon('🦑'); $('lagoon').classList.remove('shake'); void $('lagoon').offsetWidth; $('lagoon').classList.add('shake'); }
        if (k === 'rainbow') bigIcon('🌈');
        if (k === 'swap') { bigIcon('🐚', 'spin'); banner(`🐚 ${esc(nameOf(p))} swapped hands with ${esc(nameOf(mv.swapWith))}!`); emote(mv.swapWith, '😱'); }
        if (R.isWild(mv.card)) banner(`Colour: ${R.COLORS[mv.color].name}`, 'blue');
      }, 380);
    } else if (mv.kind === 'draw' || mv.kind === 'drawMany') {
      const n = Math.min(mv.n, 6);
      for (let i = 0; i < n; i++) setTimeout(() => { flyCard($('drawPile'), seatEl(p), null, true); sfx.draw(); }, i * 110);
      if (mv.kind === 'drawMany') emote(p, '😵');
    }
  }

  // timer rings
  setInterval(() => {
    if (!S || S.status !== 'playing') return;
    const frac = Math.max(0, Math.min(1, (S.turnEndsAt - (Date.now() - offset)) / (S.turnSeconds * 1000)));
    document.querySelectorAll('[data-pid]').forEach((el) => { const rg = el.querySelector('.rg'); if (!rg) return; rg.style.strokeDashoffset = el.dataset.pid === S.turnPid ? 132 * (1 - frac) : 132; rg.style.stroke = frac < 0.2 ? '#ff6b6b' : 'var(--gold)'; });
  }, 250);
  window.addEventListener('resize', () => { if (S && S.status !== 'lobby') { $('hand')._h = ''; renderHand(); } });

  // ---------- results ----------
  function showResults() {
    const r = S.results; if (!r) return;
    const final = S.status === 'ended';
    const w = S.players.find((p) => p.id === r.winner);
    const champs = S.players.filter((p) => S.winnerIds.includes(p.id));
    const rows = S.players.slice().sort((a, b) => b.score - a.score).map((p) => {
      const row = r.rows.find((x) => x.id === p.id) || { hand: [], pts: 0 };
      const isW = p.id === r.winner;
      return `<div class="rrow${(final ? S.winnerIds.includes(p.id) : isW) ? ' win' : ''}"><span style="font-size:24px">${p.avatar}</span><div><b>${esc(p.name)}</b><div class="left">${row.hand.map((c) => cardHTML(c)).join('')}</div></div><span class="pts${isW ? ' gain' : ''}">${isW ? '+' + (row.gain || 0) : row.pts ? row.pts + ' left' : ''}</span><span class="tot">${p.score}</span></div>`;
    }).join('');
    const isHost = S.hostId === S.you;
    $('resultCard').innerHTML = `<div style="font-size:54px">${final ? '👑' : '🏆'}</div><h2>${final ? esc(champs.map((p) => p.name).join(' & ')) + ' wins Splash!' : esc(w ? w.name : '') + ' wins round ' + r.round + '!'}</h2>${rows}
      <p style="color:var(--muted);font-weight:800;margin:0">${final ? 'Final scores' : isHost ? 'Next round deals itself in 20 seconds.' : 'Waiting for the host…'}</p>
      ${isHost ? `<button class="btn primary" id="rNext">${final ? 'Play again' : 'Deal round ' + (r.round + 1)}</button>` : ''}<button class="btn" id="rClose">Look at the table</button>`;
    $('resultModal').classList.remove('hidden');
    const nb = $('rNext'); if (nb) nb.onclick = () => { net.send({ type: 'next' }); $('resultModal').classList.add('hidden'); };
    $('rClose').onclick = () => $('resultModal').classList.add('hidden');
    if (final || r.winner === S.you) { sfx.win(); K.confetti(final ? 240 : 120, ['#ff5d6c', '#34c77b', '#ffc233', '#3fa1f5', '#fff']); }
  }
})();
