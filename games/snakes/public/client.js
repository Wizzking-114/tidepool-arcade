/* Snakes & Ladders client */
(() => {
  'use strict';
  const K = window.ArcadeKit, R = window.SnakesRules, $ = (id) => document.getElementById(id), esc = K.esc;
  let S = null, offset = 0, seenMove = 0, boardKey = '', endShown = false;
  const shown = new Map();     // pid -> position currently drawn
  const animating = new Set(); // pids mid-animation
  let animUntil = 0;
  const sfx = {
    roll: () => { for (let i = 0; i < 6; i++) K.noise(0.03, 2000 + i * 300, 0.18, i * 0.06); },
    step: () => K.tone(620 + Math.random() * 120, 0.05, 'triangle', 0.05),
    ladder: () => K.chord([392, 494, 587, 784, 988], 0.14, 'triangle', 0.07, 0.07),
    snake: () => { K.tone(700, 0.5, 'sawtooth', 0.05); K.tone(180, 0.6, 'sine', 0.1, 0.15); K.noise(0.4, 3000, 0.08); },
    six: () => K.chord([880, 1175], 0.12, 'sine', 0.07, 0.06),
    turn: () => { K.tone(880, 0.1, 'sine', 0.1); K.tone(1320, 0.14, 'sine', 0.07, 0.09); },
    win: () => K.chord([523, 659, 784, 1047], 0.25, 'triangle', 0.1, 0.1), err: () => K.tone(160, 0.2, 'square', 0.05),
  };
  K.muteButton($('muteBtn'));
  const net = K.start({ game: 'snakes', onMessage });
  $('copyBtn').onclick = net.copyLink; $('lobbyCopy').onclick = net.copyLink;

  // ---------- board ----------
  const PALETTE = ['#bfeee6', '#ffe3b3', '#cfe0ff', '#ffd3de', '#d9f5c4', '#efdcff'];
  (function buildBoard() {
    const b = $('board'); let html = '';
    for (let vr = 9; vr >= 0; vr--) for (let c = 0; c < 10; c++) {
      const n = vr % 2 === 0 ? vr * 10 + c + 1 : vr * 10 + (9 - c) + 1;
      html += `<div class="cell${n === 100 ? ' goal' : n === 1 ? ' start' : ''}" style="background:${PALETTE[(vr + c) % PALETTE.length]}">${n}</div>`;
    }
    b.innerHTML = html;
  })();
  const xy = (n) => { const { row, col } = R.cellRC(Math.max(1, n)); return { x: col * 100 + 50, y: (9 - row) * 100 + 50 }; };

  const SNAKE_COLS = [['#3fb950', '#1a7f37', '#c6f6d5'], ['#ff6b81', '#b0243d', '#ffd6dd'], ['#a371f7', '#6639ba', '#e9dcff'], ['#f0883e', '#a8501a', '#ffe2c6'], ['#2f9be0', '#145a8c', '#cdeaff']];
  function snakeSVG(h, t, i) {
    const a = xy(+h), b = xy(+t), [body, dark, belly] = SNAKE_COLS[i % SNAKE_COLS.length];
    const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy), nx = -dy / len, ny = dx / len;
    const waves = Math.max(1.5, len / 220), amp = Math.min(34, 12 + len / 18), pts = [];
    for (let k = 0; k <= 24; k++) { const s = k / 24, w = Math.sin(s * Math.PI * 2 * waves) * amp * Math.sin(Math.PI * Math.min(1, s * 1.2)); pts.push([a.x + dx * s + nx * w, a.y + dy * s + ny * w]); }
    let d = `M${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)}`;
    for (let k = 1; k < pts.length - 1; k++) { const mx = (pts[k][0] + pts[k + 1][0]) / 2, my = (pts[k][1] + pts[k + 1][1]) / 2; d += ` Q${pts[k][0].toFixed(1)},${pts[k][1].toFixed(1)} ${mx.toFixed(1)},${my.toFixed(1)}`; }
    const ang = Math.atan2(pts[0][1] - pts[1][1], pts[0][0] - pts[1][0]) * 180 / Math.PI;
    return `<g class="snake">
      <path d="${d}" fill="none" stroke="${dark}" stroke-width="30" stroke-linecap="round"/>
      <path d="${d}" fill="none" stroke="${body}" stroke-width="22" stroke-linecap="round"/>
      <path d="${d}" fill="none" stroke="${belly}" stroke-width="8" stroke-linecap="round" stroke-dasharray="6 22" opacity=".8"/>
      <g transform="translate(${a.x},${a.y}) rotate(${ang})">
        <path d="M18,0 L36,-5 M18,0 L36,5" stroke="#e5383b" stroke-width="3" stroke-linecap="round"/>
        <ellipse cx="0" cy="0" rx="24" ry="19" fill="${body}" stroke="${dark}" stroke-width="4"/>
        <circle cx="6" cy="-8" r="6" fill="#fff"/><circle cx="6" cy="8" r="6" fill="#fff"/>
        <circle cx="8" cy="-8" r="3" fill="#111"/><circle cx="8" cy="8" r="3" fill="#111"/>
      </g></g>`;
  }
  function ladderSVG(f, t) {
    const a = xy(+f), b = xy(+t), dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy), nx = -dy / len * 17, ny = dx / len * 17;
    let rungs = '';
    const n = Math.max(2, Math.floor(len / 42));
    for (let k = 1; k < n; k++) { const s = k / n, x = a.x + dx * s, y = a.y + dy * s; rungs += `<line x1="${x - nx}" y1="${y - ny}" x2="${x + nx}" y2="${y + ny}"/>`; }
    return `<g class="ladder" stroke-linecap="round">
      <g stroke="#6b3e12" stroke-width="13"><line x1="${a.x - nx}" y1="${a.y - ny}" x2="${b.x - nx}" y2="${b.y - ny}"/><line x1="${a.x + nx}" y1="${a.y + ny}" x2="${b.x + nx}" y2="${b.y + ny}"/>${rungs}</g>
      <g stroke="#d9a35b" stroke-width="7"><line x1="${a.x - nx}" y1="${a.y - ny}" x2="${b.x - nx}" y2="${b.y - ny}"/><line x1="${a.x + nx}" y1="${a.y + ny}" x2="${b.x + nx}" y2="${b.y + ny}"/>${rungs}</g></g>`;
  }
  function drawArt() {
    const key = JSON.stringify(S.board);
    if (key === boardKey) return; boardKey = key;
    let html = '';
    for (const [f, t] of Object.entries(S.board.ladders)) html += ladderSVG(f, t);
    Object.entries(S.board.snakes).forEach(([h, t], i) => (html += snakeSVG(h, t, i)));
    $('art').innerHTML = html;
  }

  // ---------- tokens ----------
  function placeToken(el, pos, idx, count) {
    const { x, y } = xy(pos);
    let ox = 0, oy = 0;
    if (count > 1) { const a = (idx / count) * Math.PI * 2; ox = Math.cos(a) * 22; oy = Math.sin(a) * 16; }
    el.style.left = (x + ox) / 10 + '%'; el.style.top = (y + oy + 18) / 10 + '%';
  }
  function layoutTokens() {
    const box = $('tokens');
    const groups = new Map();
    for (const p of S.players) { const pos = shown.has(p.id) ? shown.get(p.id) : p.pos; const k = Math.max(1, pos); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(p.id); }
    for (const p of S.players) {
      let el = box.querySelector(`[data-pid="${p.id}"]`);
      if (!el) { el = document.createElement('div'); el.className = 'token'; el.dataset.pid = p.id; box.appendChild(el); }
      el.textContent = p.avatar; el.style.setProperty('--pc', p.color);
      el.classList.toggle('me', p.id === S.you); el.classList.toggle('turn', p.id === S.turnPid);
      if (animating.has(p.id)) continue;
      const pos = shown.has(p.id) ? shown.get(p.id) : p.pos;
      const g = groups.get(Math.max(1, pos));
      placeToken(el, pos, g.indexOf(p.id), g.length);
    }
    for (const el of [...box.children]) if (!S.players.some((p) => p.id === el.dataset.pid)) el.remove();
  }
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  async function animateMove(mv) {
    const el = $('tokens').querySelector(`[data-pid="${mv.pid}"]`);
    animating.add(mv.pid);
    animUntil = Date.now() + R.animMs(mv);
    rollDie(mv.roll);
    await sleep(320);
    for (const n of mv.path) {
      if (el) { el.classList.remove('hop'); void el.offsetWidth; el.classList.add('hop'); placeToken(el, n, 0, 1); }
      sfx.step(); await sleep(R.STEP_MS);
    }
    if (mv.jump) {
      const ladder = mv.jump.kind === 'ladder';
      banner(ladder ? `🪜 Up to ${mv.jump.to}!` : `🐍 Down to ${mv.jump.to}!`, mv.jump.kind);
      ladder ? sfx.ladder() : sfx.snake();
      if (el) { el.classList.add('jump'); placeToken(el, mv.jump.to, 0, 1); }
      await sleep(R.JUMP_MS);
      if (el) el.classList.remove('jump');
    }
    animating.delete(mv.pid); shown.set(mv.pid, mv.to);
    if (S) { render(); if (S.status === 'ended') setTimeout(showEnd, 500); }
  }

  // ---------- dice ----------
  const PIPS = { 1: [[50, 50]], 2: [[28, 28], [72, 72]], 3: [[28, 28], [50, 50], [72, 72]], 4: [[28, 28], [72, 28], [28, 72], [72, 72]], 5: [[28, 28], [72, 28], [50, 50], [28, 72], [72, 72]], 6: [[28, 26], [72, 26], [28, 50], [72, 50], [28, 74], [72, 74]] };
  function paintDie(v) { $('die').innerHTML = PIPS[v].map(([x, y]) => `<i style="left:${x}%;top:${y}%"></i>`).join(''); $('die').classList.toggle('six', v === 6); }
  function rollDie(v) {
    const d = $('die'); sfx.roll();
    let k = 0; const spin = setInterval(() => paintDie(1 + Math.floor(Math.random() * 6)), 60);
    d.classList.remove('rolling'); void d.offsetWidth; d.classList.add('rolling');
    setTimeout(() => { clearInterval(spin); paintDie(v); if (v === 6) sfx.six(); }, 300);
  }
  paintDie(1);
  function banner(t, cls = '') { $('banner').innerHTML = `<div class="bn ${cls}">${esc(t)}</div>`; clearTimeout(banner.t); banner.t = setTimeout(() => ($('banner').innerHTML = ''), 1500); }

  // ---------- state ----------
  function onMessage(m) {
    if (m.type === 'state') onState(m);
    else if (m.type === 'error') { sfx.err(); K.toast(m.msg, true); }
  }
  const myTurn = () => S && S.status === 'playing' && S.turnPid === S.you;
  function onState(st) {
    const prev = S, prevTurn = S && S.turnPid;
    S = st; offset = Date.now() - st.now;
    if (st.status !== 'ended') endShown = false;
    if (st.status === 'lobby' || !prev || prev.status !== 'playing' && st.status === 'playing') { shown.clear(); for (const p of st.players) shown.set(p.id, p.pos); }
    for (const p of st.players) if (!shown.has(p.id)) shown.set(p.id, p.pos);
    let fresh = null;
    if (S.lastMove && S.lastMove.moveNo > seenMove) { if (prev && prev.status === 'playing') fresh = S.lastMove; else shown.set(S.lastMove.pid, S.lastMove.to); seenMove = S.lastMove.moveNo; }
    if (!S.lastMove) seenMove = 0;
    if (fresh) shown.set(fresh.pid, fresh.from);
    render();
    if (fresh) animateMove(fresh);
    else if (S.status === 'ended') setTimeout(showEnd, 300);
    if (S.turnPid !== prevTurn && myTurn()) setTimeout(sfx.turn, Math.max(0, animUntil - Date.now()));
  }

  function render() {
    $('roomCode').textContent = S.code;
    drawArt();
    layoutTokens();
    const cur = S.players.find((p) => p.id === S.turnPid);
    const busy = Date.now() < Math.max(animUntil, S.busyUntil - offset);
    if (S.status === 'playing' && cur) {
      $('turnText').textContent = cur.id === S.you ? (S.bonus ? '🎲 Six! Roll again!' : 'Your turn — roll!') : `${cur.avatar} ${cur.name}'s turn`;
      $('turnText').classList.toggle('mine', cur.id === S.you);
    } else $('turnText').textContent = S.status === 'ended' ? 'Game over' : 'Waiting for the host…';
    $('rollBtn').disabled = !myTurn() || busy;
    if (busy && myTurn()) setTimeout(() => S && render(), Math.max(50, animUntil - Date.now() + 30));
    // players
    const ul = $('players');
    ul.innerHTML = S.players.map((p) => `<li class="${p.id === S.turnPid ? 'turn' : ''}${p.connected ? '' : ' off'}" style="--pc:${p.color}">
      <span class="av">${p.avatar}</span>
      <span class="nm">${esc(p.name)}${p.id === S.you ? '<span class="badge">you</span>' : ''}${p.bot ? '<span class="badge">bot</span>' : ''}<div class="sub">🪜 ${p.climbs} · 🐍 ${p.bites}</div></span>
      <span class="pos">${shown.has(p.id) ? shown.get(p.id) || '–' : p.pos || '–'}</span></li>`).join('');
    // log
    $('log').innerHTML = S.log.map((e) => { const p = S.players.find((x) => x.id === e.pid); return `<li class="${e.kind}" style="--pc:${p ? p.color : 'transparent'}">${esc(e.text)}</li>`; }).join('');
    $('log').scrollTop = $('log').scrollHeight;
    // lobby
    const lobby = S.status === 'lobby', host = S.hostId === S.you;
    $('lobby').classList.toggle('hidden', !lobby);
    if (lobby) {
      $('lobbyCode').textContent = S.code;
      const seats = S.players.map((p) => `<div class="seat"><div class="bub" style="--pc:${p.color}">${p.avatar}${p.bot && host ? `<button class="rm" data-rm="${p.id}" title="Remove bot">×</button>` : ''}</div><span>${esc(p.name)}</span></div>`).join('')
        + (host && S.players.length < R.MAX_SEATS ? '<div class="seat add"><div class="bub" data-add="1">＋🤖</div><span>Add bot</span></div>' : '');
      if ($('lobbySeats')._h !== seats) { $('lobbySeats').innerHTML = seats; $('lobbySeats')._h = seats; }
      $('lobbyMsg').textContent = host ? (S.players.length < 2 ? 'Share the link or add a bot to start.' : `${S.players.length} players ready.`) : 'Waiting for the host to start…';
      $('startBtn').classList.toggle('hidden', !host); $('newBoardBtn').classList.toggle('hidden', !host);
      $('startBtn').disabled = S.players.length < 2;
      $('endModal').classList.add('hidden');
    }
  }
  $('lobbySeats').addEventListener('click', (e) => { if (e.target.closest('[data-add]')) net.send({ type: 'addBot' }); const r = e.target.closest('[data-rm]'); if (r) net.send({ type: 'removeBot', id: r.dataset.rm }); });
  $('startBtn').onclick = () => net.send({ type: 'start' });
  $('newBoardBtn').onclick = () => net.send({ type: 'newBoard' });
  $('rollBtn').onclick = () => { if (myTurn()) { $('rollBtn').disabled = true; net.send({ type: 'roll' }); } };
  document.addEventListener('keydown', (e) => { if ((e.key === ' ' || e.key === 'Enter') && !$('rollBtn').disabled && document.activeElement.tagName !== 'INPUT') { e.preventDefault(); $('rollBtn').click(); } });
  $('againBtn').onclick = () => net.send({ type: 'again' });
  $('closeEnd').onclick = () => $('endModal').classList.add('hidden');

  function showEnd() {
    if (!S || S.status !== 'ended' || endShown || animating.size) return;
    endShown = true;
    const w = S.players.find((p) => S.winnerIds.includes(p.id));
    $('endWinner').textContent = w ? w.avatar : '🏁';
    $('endTitle').textContent = w ? (w.id === S.you ? 'You win! 🎉' : `${w.name} wins!`) : 'Game over';
    const sorted = S.players.slice().sort((a, b) => (S.winnerIds.includes(b.id) - S.winnerIds.includes(a.id)) || b.pos - a.pos);
    $('endList').innerHTML = sorted.map((p, i) => `<li class="${S.winnerIds.includes(p.id) ? 'win' : ''}"><span>${i + 1}.</span><span>${p.avatar}</span><span>${esc(p.name)}</span><span class="s">${p.pos}</span></li>`).join('');
    $('againBtn').classList.toggle('hidden', S.hostId !== S.you);
    $('endModal').classList.remove('hidden');
    if (w && w.id === S.you) { sfx.win(); K.confetti(220); } else K.tone(330, 0.3, 'triangle', 0.07);
  }

  // turn timer bar
  setInterval(() => {
    if (!S || S.status !== 'playing') { $('timerFill').style.width = '0'; return; }
    const left = Math.max(0, S.turnEndsAt - (Date.now() - offset)), frac = Math.min(1, left / (S.turnSeconds * 1000));
    $('timerFill').style.width = frac * 100 + '%';
  }, 200);
})();
