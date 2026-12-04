/* Doodle Reef client */
(() => {
  'use strict';
  const K = window.ArcadeKit, $ = (id) => document.getElementById(id), esc = K.esc;
  const W = 800, H = 600, BG = '#fffdf6';
  const COLORS = ['#1b1b2a', '#ffffff', '#8a8f99', '#6b3f1f', '#ff3b4e', '#ff8a2a', '#ffd23f', '#3fd36b', '#14a37f', '#2ec4e6', '#2a6fdb', '#7b4be0', '#ff6bb5', '#ffb3c7', '#c9a66b', '#0b3d2e'];
  const SIZES = [4, 10, 22];
  const cv = $('cv'), ctx = cv.getContext('2d');
  let S = null, offset = 0, turnSeen = -1, phaseSeen = null, privateMsgs = [], lastTick = -1;
  let tool = 'pen', color = COLORS[0], size = SIZES[1];

  const sfx = {
    correct: () => K.chord([784, 988, 1175, 1568], 0.18, 'triangle', 0.09, 0.06),
    other: () => K.chord([660, 880], 0.12, 'sine', 0.06, 0.06),
    close: () => K.tone(520, 0.12, 'triangle', 0.06),
    turn: () => K.chord([392, 523, 659], 0.2, 'triangle', 0.08, 0.08),
    reveal: () => K.chord([523, 440, 392], 0.25, 'sine', 0.07, 0.1),
    tick: () => K.tone(1000, 0.04, 'square', 0.03),
    hint: () => K.tone(1300, 0.08, 'sine', 0.05),
    win: () => K.chord([523, 659, 784, 1047, 1319], 0.3, 'triangle', 0.1, 0.1),
  };
  K.muteButton($('muteBtn'));
  const net = K.start({ game: 'doodle', onMessage });
  $('copyBtn').onclick = net.copyLink; $('lobbyCopy').onclick = net.copyLink;

  // ---------- canvas ops ----------
  function clearCanvas() { ctx.fillStyle = BG; ctx.fillRect(0, 0, W, H); }
  clearCanvas();
  function strokeSeg(c, w, p) {
    ctx.strokeStyle = c; ctx.fillStyle = c; ctx.lineWidth = w; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    if (p.length === 2) { ctx.beginPath(); ctx.arc(p[0] * W, p[1] * H, w / 2, 0, Math.PI * 2); ctx.fill(); return; }
    ctx.beginPath(); ctx.moveTo(p[0] * W, p[1] * H);
    for (let i = 2; i < p.length; i += 2) ctx.lineTo(p[i] * W, p[i + 1] * H);
    ctx.stroke();
  }
  function hexRGB(h) { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
  function floodFill(fx, fy, hex) {
    const x0 = Math.floor(fx * W), y0 = Math.floor(fy * H);
    const img = ctx.getImageData(0, 0, W, H), d = img.data;
    const i0 = (y0 * W + x0) * 4, tr = d[i0], tg = d[i0 + 1], tb = d[i0 + 2];
    const [r, g, b] = hexRGB(hex);
    if (Math.abs(tr - r) + Math.abs(tg - g) + Math.abs(tb - b) < 8) return;
    const tol = 60, match = (i) => Math.abs(d[i] - tr) + Math.abs(d[i + 1] - tg) + Math.abs(d[i + 2] - tb) <= tol;
    const stack = [x0, y0], seen = new Uint8Array(W * H);
    while (stack.length) {
      const y = stack.pop(), x = stack.pop();
      let xl = x; while (xl >= 0 && !seen[y * W + xl] && match((y * W + xl) * 4)) xl--;
      xl++;
      let up = false, down = false;
      for (let xx = xl; xx < W; xx++) {
        const k = y * W + xx, i = k * 4;
        if (seen[k] || !match(i)) break;
        seen[k] = 1; d[i] = r; d[i + 1] = g; d[i + 2] = b; d[i + 3] = 255;
        if (y > 0) { const ku = k - W; if (!seen[ku] && match(ku * 4)) { if (!up) { stack.push(xx, y - 1); up = true; } } else up = false; }
        if (y < H - 1) { const kd = k + W; if (!seen[kd] && match(kd * 4)) { if (!down) { stack.push(xx, y + 1); down = true; } } else down = false; }
      }
    }
    ctx.putImageData(img, 0, 0);
  }
  function applyOp(op) {
    if (op.t === 's') strokeSeg(op.c, op.w, op.p);
    else if (op.t === 'f') floodFill(op.x, op.y, op.c);
    else if (op.t === 'c') clearCanvas();
  }
  function redraw(ops) { clearCanvas(); for (const op of ops) applyOp(op); }

  // ---------- messages ----------
  function onMessage(m) {
    switch (m.type) {
      case 'state': onState(m); break;
      case 'draw': if (!amDrawer()) for (const op of m.ops) applyOp(op); break;
      case 'redraw': redraw(m.ops); break;
      case 'correct': if (S && m.pid === S.you) { sfx.correct(); K.confetti(60, ['#5ef0e0', '#8affb0', '#ffd166']); } else sfx.other(); break;
      case 'close': sfx.close(); privateMsgs.push({ t: Date.now(), kind: 'close', text: `"${m.text}" is so close!` }); renderChat(); break;
      case 'hint': sfx.hint(); break;
      case 'turn': sfx.turn(); break;
      case 'reveal': sfx.reveal(); break;
      case 'vote': floatVote(m.v); break;
      case 'error': K.toast(m.msg, true); break;
    }
  }
  const amDrawer = () => S && S.drawerId === S.you && S.phase === 'draw';

  function onState(st) {
    const prev = S; S = st; offset = Date.now() - st.now;
    if (S.turnNo !== turnSeen) { turnSeen = S.turnNo; privateMsgs = []; redraw(S.ops || []); }
    else if (!prev) redraw(S.ops || []);
    if (S.phase !== phaseSeen) { if (S.phase === 'draw' && !(prev && prev.phase === 'draw')) redraw(S.ops || []); phaseSeen = S.phase; }
    render();
  }

  // ---------- render ----------
  function render() {
    $('roomCode').textContent = S.code;
    $('roundNum').textContent = S.round ? `${Math.min(S.round, S.settings.rounds)}/${S.settings.rounds}` : '–';
    const lobby = S.status === 'lobby';
    $('lobby').classList.toggle('hidden', !lobby);
    if (lobby) renderLobby();
    renderWord(); renderPlayers(); renderOverlay(); renderChat(); renderTools();
    if (S.status === 'ended') showEnd(); else $('endModal').classList.add('hidden');
  }
  function renderWord() {
    const drawer = S.players.find((p) => p.id === S.drawerId);
    if (S.status !== 'playing') { $('wordLabel').textContent = S.status === 'ended' ? 'Game over' : 'Waiting…'; $('word').textContent = ''; return; }
    if (S.phase === 'choose') { $('wordLabel').textContent = drawer && drawer.id === S.you ? 'Pick a word to draw' : `${drawer ? drawer.name : ''} is choosing…`; $('word').textContent = ''; return; }
    const known = !!S.word;
    $('wordLabel').textContent = S.phase === 'reveal' ? 'The word was' : drawer && drawer.id === S.you ? 'Draw this!' : known ? 'You got it!' : 'Guess the word';
    const w = $('word');
    w.className = 'word' + (known ? ' known' : '');
    if (known) w.textContent = S.word;
    else {
      const letters = [...(S.mask || '')].filter((c) => /[a-z0-9_]/i.test(c)).length;
      w.innerHTML = [...(S.mask || '')].map((c) => (c === ' ' ? '&nbsp;&nbsp;' : c === '_' ? '_' : `<span class="hintpop">${esc(c)}</span>`)).join('') + `<span class="len">${letters}</span>`;
    }
  }
  function renderPlayers() {
    const ps = S.players.slice().sort((a, b) => b.score - a.score);
    $('plist').innerHTML = ps.map((p, i) => `<li class="${p.drawer ? 'drawer' : ''}${p.guessed ? ' guessed' : ''}"><span class="rank">${i + 1}</span><span class="av" style="background:${p.color}33;box-shadow:inset 0 0 0 2px ${p.color}">${p.avatar}</span>
      <span class="nm">${esc(p.name)}${p.id === S.you ? ' (you)' : ''}${p.connected ? '' : ' 💤'}<small>${p.drawer ? '✏️ drawing' : p.guessed ? '✓ guessed' : ''}</small></span><span class="sc">${p.score}</span>${p.gain ? `<span class="gain">+${p.gain}</span>` : ''}</li>`).join('');
  }
  function renderOverlay() {
    const ov = $('overlay');
    const drawer = S.players.find((p) => p.id === S.drawerId);
    if (S.status === 'playing' && S.phase === 'choose') {
      ov.classList.remove('hidden');
      if (S.choices) ov.innerHTML = `<div class="ov-card"><h2>Pick a word to draw</h2><div class="choices">${S.choices.map((w, i) => `<button class="t${i}" data-i="${i}">${esc(w)}<small>${['easy', 'medium', 'hard'][i] || ''}</small></button>`).join('')}</div><small style="color:var(--muted);font-weight:800">Harder words aren't worth more — pick what you can draw!</small></div>`;
      else ov.innerHTML = `<div class="ov-card"><div style="font-size:48px">${drawer ? drawer.avatar : '✏️'}</div><h2>${esc(drawer ? drawer.name : '')} is choosing a word…</h2></div>`;
    } else if (S.status === 'playing' && S.phase === 'reveal') {
      ov.classList.remove('hidden');
      const gains = S.players.slice().sort((a, b) => b.gain - a.gain);
      ov.innerHTML = `<div class="ov-card"><div>The word was</div><div class="big">${esc(S.word || '?')}</div><div class="gains">${gains.map((p) => `<div><span>${p.avatar} ${esc(p.name)}${p.drawer ? ' ✏️' : ''}</span><b class="${p.gain ? '' : 'zero'}">+${p.gain}</b></div>`).join('')}</div></div>`;
    } else ov.classList.add('hidden');
  }
  $('overlay').addEventListener('click', (e) => { const b = e.target.closest('[data-i]'); if (b) net.send({ type: 'choose', i: +b.dataset.i }); });

  function renderChat() {
    if (!S) return;
    const items = [...S.chat, ...privateMsgs].sort((a, b) => a.t - b.t).slice(-80);
    const html = items.map((c) => {
      const p = S.players.find((x) => x.id === c.pid);
      if (c.kind === 'sys') return `<li class="sys">${esc(c.text)}</li>`;
      if (c.kind === 'correct') return `<li class="correct">✓ ${esc(c.text)}</li>`;
      if (c.kind === 'close') return `<li class="close">🔥 ${esc(c.text)}</li>`;
      return `<li class="${c.vis === 'known' ? 'known' : ''}" style="--pc:${p ? p.color : '#fff'}"><b>${esc(c.name || (p && p.name) || '')}:</b> ${esc(c.text)}</li>`;
    }).join('');
    const ol = $('chat');
    if (ol._h !== html) { const atBottom = ol.scrollTop + ol.clientHeight >= ol.scrollHeight - 30; ol.innerHTML = html; ol._h = html; if (atBottom) ol.scrollTop = ol.scrollHeight; }
    const inp = $('guessInput');
    inp.placeholder = S.status !== 'playing' ? 'Chat…' : amDrawer() ? 'Chat (you are drawing — no spoilers!)' : S.word && S.phase === 'draw' ? 'You got it! Chat with others who know…' : 'Type your guess…';
  }
  $('guessForm').addEventListener('submit', (e) => { e.preventDefault(); const v = $('guessInput').value.trim(); if (!v) return; net.send({ type: 'guess', text: v }); $('guessInput').value = ''; });

  function renderTools() {
    const drawing = amDrawer();
    $('tools').classList.toggle('hidden', !drawing);
    $('guessTools').classList.toggle('hidden', !(S.status === 'playing' && S.phase === 'draw' && !drawing));
    cv.classList.toggle('nodraw', !drawing);
  }
  // palette + sizes
  $('palette').innerHTML = COLORS.map((c) => `<button data-c="${c}" style="background:${c}" class="${c === color ? 'on' : ''}"></button>`).join('');
  $('sizes').innerHTML = SIZES.map((s) => `<button data-s="${s}" class="${s === size ? 'on' : ''}"><i style="width:${Math.min(22, s)}px;height:${Math.min(22, s)}px"></i></button>`).join('');
  $('palette').addEventListener('click', (e) => { const b = e.target.closest('[data-c]'); if (!b) return; color = b.dataset.c; if (tool === 'eraser') setTool('pen'); $('palette').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b)); });
  $('sizes').addEventListener('click', (e) => { const b = e.target.closest('[data-s]'); if (!b) return; size = +b.dataset.s; $('sizes').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b)); });
  function setTool(t) { tool = t; document.querySelectorAll('.tool[data-tool]').forEach((b) => b.classList.toggle('on', b.dataset.tool === t)); }
  document.querySelectorAll('.tool[data-tool]').forEach((b) => (b.onclick = () => setTool(b.dataset.tool)));
  setTool('pen');
  $('undoBtn').onclick = () => net.send({ type: 'draw', ops: [{ t: 'u' }] });
  $('clearBtn').onclick = () => { clearCanvas(); net.send({ type: 'draw', ops: [{ t: 'c' }] }); };
  document.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key === 'z' && amDrawer()) { e.preventDefault(); $('undoBtn').click(); } });

  // ---------- drawing input ----------
  let strokeId = Math.floor(Math.random() * 1e6), cur = null, outbox = [];
  const pos = (e) => { const r = cv.getBoundingClientRect(); return [Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), Math.max(0, Math.min(1, (e.clientY - r.top) / r.height))]; };
  cv.addEventListener('pointerdown', (e) => {
    if (!amDrawer()) return;
    e.preventDefault(); cv.setPointerCapture(e.pointerId);
    const [x, y] = pos(e);
    if (tool === 'fill') { const op = { t: 'f', id: ++strokeId, x, y, c: color }; applyOp(op); outbox.push(op); flush(); return; }
    const c = tool === 'eraser' ? BG : color, w = tool === 'eraser' ? Math.max(size * 2, 20) : size;
    cur = { id: ++strokeId, c, w, last: [x, y], pending: [x, y] };
    strokeSeg(c, w, [x, y]);
  });
  cv.addEventListener('pointermove', (e) => {
    if (!cur) return;
    const [x, y] = pos(e);
    if (Math.hypot(x - cur.last[0], y - cur.last[1]) < 0.003) return;
    strokeSeg(cur.c, cur.w, [cur.last[0], cur.last[1], x, y]);
    cur.pending.push(x, y); cur.last = [x, y];
  });
  const endStroke = () => { if (cur) { queueStroke(); cur = null; flush(); } };
  cv.addEventListener('pointerup', endStroke); cv.addEventListener('pointercancel', endStroke);
  function queueStroke() {
    if (!cur || cur.pending.length < 2) return;
    outbox.push({ t: 's', id: cur.id, c: cur.c, w: cur.w, p: cur.pending });
    cur.pending = [cur.last[0], cur.last[1]]; // next batch continues from here
  }
  function flush() { if (!outbox.length) return; net.send({ type: 'draw', ops: outbox }); outbox = []; }
  setInterval(() => { if (cur && cur.pending.length > 2) queueStroke(); flush(); }, 50);

  // ---------- votes ----------
  $('guessTools').addEventListener('click', (e) => { const b = e.target.closest('[data-v]'); if (b) net.send({ type: 'vote', v: +b.dataset.v }); });
  function floatVote(v) { const s = document.createElement('span'); s.textContent = v > 0 ? '👍' : '👎'; s.style.setProperty('--vx', (Math.random() - 0.5) * 60 + 'px'); $('votes').appendChild(s); setTimeout(() => s.remove(), 1700); }

  // ---------- timer ----------
  setInterval(() => {
    if (!S || S.status !== 'playing' || !S.turnEndsAt) { $('timerNum').textContent = '–'; $('timerRing').style.strokeDashoffset = 0; return; }
    const left = Math.max(0, S.turnEndsAt - (Date.now() - offset));
    const secs = Math.ceil(left / 1000);
    $('timerNum').textContent = secs;
    $('timerRing').style.strokeDashoffset = 119.4 * (1 - left / S.turnMs);
    const low = S.phase === 'draw' && secs <= 10;
    document.querySelector('.timer').classList.toggle('low', low);
    if (low && secs !== lastTick && secs > 0) sfx.tick();
    lastTick = secs;
  }, 200);

  // ---------- lobby ----------
  let customDirty = false;
  function renderLobby() {
    const isHost = S.hostId === S.you;
    if ($('lobbyCode')._c !== S.code) { $('lobbyCode')._c = S.code; $('lobbyCode').innerHTML = S.code.split('').map((L, i) => `<span style="--r:${[-6, 4, -3, 7][i]}deg">${L}</span>`).join(''); }
    $('lobbyPlayers').innerHTML = S.players.map((p) => `<span class="lp" style="border-color:${p.color}">${p.avatar} ${esc(p.name)}${p.id === S.you ? ' (you)' : ''}</span>`).join('');
    $('roundOpts').innerHTML = [2, 3, 5].map((r) => `<button data-r="${r}" class="${S.settings.rounds === r ? 'on' : ''}" ${isHost ? '' : 'disabled'}>${r}</button>`).join('');
    $('timeOpts').innerHTML = [60, 80, 100, 120].map((t) => `<button data-t="${t}" class="${S.settings.drawTime === t ? 'on' : ''}" ${isHost ? '' : 'disabled'}>${t}s</button>`).join('');
    $('customBox').classList.toggle('hidden', !isHost);
    if (isHost && !customDirty && document.activeElement !== $('customWords')) $('customWords').value = (S.settings.custom || []).join(', ');
    $('customOnly').checked = !!S.settings.customOnly;
    $('lobbyMsg').textContent = isHost ? (S.players.length < 2 ? 'Send the link — you need at least 2 players (3+ is more fun!).' : `${S.players.length} artists ready.${S.settings.customCount ? ` ${S.settings.customCount} custom words.` : ''}`) : `Waiting for the host…${S.settings.customCount ? ` (${S.settings.customCount} custom words added)` : ''}`;
    $('startBtn').classList.toggle('hidden', !isHost); $('startBtn').disabled = S.players.length < 2;
  }
  $('roundOpts').addEventListener('click', (e) => { const b = e.target.closest('[data-r]'); if (b && !b.disabled) net.send({ type: 'settings', rounds: +b.dataset.r }); });
  $('timeOpts').addEventListener('click', (e) => { const b = e.target.closest('[data-t]'); if (b && !b.disabled) net.send({ type: 'settings', drawTime: +b.dataset.t }); });
  $('customWords').addEventListener('input', () => (customDirty = true));
  $('customWords').addEventListener('blur', () => { net.send({ type: 'settings', custom: $('customWords').value }); customDirty = false; });
  $('customOnly').onchange = (e) => net.send({ type: 'settings', customOnly: e.target.checked });
  $('startBtn').onclick = () => { if (customDirty) { net.send({ type: 'settings', custom: $('customWords').value }); customDirty = false; } net.send({ type: 'start' }); };

  // ---------- end ----------
  let endShown = null;
  function showEnd() {
    if (endShown === S.turnNo) { return; }
    endShown = S.turnNo;
    const ps = S.players.slice().sort((a, b) => b.score - a.score);
    const top = [ps[1], ps[0], ps[2]];
    $('endCard').innerHTML = `<h2>🎨 Final scores</h2><div class="podium">${top.map((p, i) => p ? `<div class="p${[2, 1, 3][i]}"><span class="e">${[2, 1, 3][i] === 1 ? '👑' : p.avatar}</span>${esc(p.name)}<b>${p.score}</b></div>` : '').join('')}</div>
      <div class="rest">${ps.slice(3).map((p, i) => `<div><span>${i + 4}. ${p.avatar} ${esc(p.name)}</span><b>${p.score}</b></div>`).join('')}</div>
      ${S.hostId === S.you ? '<button class="btn primary" id="again">Back to lobby</button>' : ''}<button class="btn" id="eClose">Close</button>`;
    $('endModal').classList.remove('hidden');
    sfx.win(); K.confetti(220);
    const a = $('again'); if (a) a.onclick = () => net.send({ type: 'next' });
    $('eClose').onclick = () => $('endModal').classList.add('hidden');
  }
})();
