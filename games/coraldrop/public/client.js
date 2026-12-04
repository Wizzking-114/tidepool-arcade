/* Coral Drop client — runs your well locally, syncs with the room */
(() => {
  'use strict';
  const K = window.ArcadeKit, C = window.CoralDrop, $ = (id) => document.getElementById(id), esc = K.esc;
  const GEM = [null, ['#ff5d8a', '#b8204e'], ['#3fd0e0', '#13808f'], ['#8be04e', '#4a9a1a'], ['#ffc233', '#c98a00'], ['#b07cff', '#6a2fd0']];
  const cv = $('well'), ctx = cv.getContext('2d'), CS = 50;
  const nctx = $('next').getContext('2d');
  let S = null, offset = 0, g = null, phase = 'idle', gameNo = 0;
  let dropAt = 0, startT = 0, resolveAt = 0, chain = 0, chainScore = 0, popCells = new Set(), popUntil = 0, incoming = 0, syncAt = 0, deadSent = false;
  const parts = [];
  let best = +(K.store.get('coraldrop.best') || 0);
  $('best').textContent = best;

  const sfx = {
    move: () => K.tone(420, 0.03, 'triangle', 0.03), rot: () => K.tone(620, 0.04, 'triangle', 0.04),
    land: () => K.noise(0.05, 600, 0.18), drop: () => { K.noise(0.08, 300, 0.3); K.tone(140, 0.08, 'sine', 0.08); },
    pop: (c) => { const base = 440 * Math.pow(1.122, Math.min(c, 12) * 2); K.tone(base, 0.12, 'triangle', 0.09); K.tone(base * 1.5, 0.14, 'sine', 0.06, 0.05); K.noise(0.06, 3000, 0.15); },
    sand: () => { K.noise(0.25, 200, 0.3); K.tone(90, 0.2, 'sine', 0.08); },
    over: () => { K.tone(330, 0.3, 'sawtooth', 0.06); K.tone(247, 0.4, 'sawtooth', 0.06, 0.2); K.tone(165, 0.6, 'sawtooth', 0.06, 0.45); },
    go: () => K.chord([523, 659, 784, 1047], 0.2, 'triangle', 0.08, 0.06),
  };
  K.muteButton($('muteBtn'));
  const net = K.start({ game: 'coraldrop', onMessage });
  $('copyBtn').onclick = net.copyLink; $('lobbyCopy').onclick = net.copyLink;

  function onMessage(m) {
    switch (m.type) {
      case 'state': onState(m); break;
      case 'boards': drawRivals(m.boards); break;
      case 'garbage': incoming += m.n; renderIncoming(); K.tone(180, 0.15, 'square', 0.04); break;
      case 'attackFx': { const el = document.querySelector(`.rival[data-pid="${m.to}"]`); if (el) { el.classList.remove('hit'); void el.offsetWidth; el.classList.add('hit'); } break; }
      case 'error': K.toast(m.msg, true); break;
    }
  }

  function onState(st) {
    S = st; offset = Date.now() - st.now;
    $('roomCode').textContent = S.code;
    $('lobby').classList.toggle('hidden', S.status !== 'lobby');
    if (S.status === 'lobby') renderLobby();
    if (S.status === 'playing' && S.game !== gameNo) startGame();
    if (S.status === 'ended' && phase !== 'idle' && phase !== 'done') finishLocal();
    if (S.status === 'ended') showResults();
    renderRivalShells();
    renderLog();
  }

  // ---------- lobby ----------
  function renderLobby() {
    const isHost = S.hostId === S.you;
    if ($('lobbyCode')._c !== S.code) { $('lobbyCode')._c = S.code; $('lobbyCode').innerHTML = S.code.split('').map((L, i) => `<span style="--gc:${GEM[i + 1][0]}">${L}</span>`).join(''); }
    $('lobbyPlayers').innerHTML = S.players.map((p) => `<span class="lp" style="border-color:${p.color}">${p.avatar} ${esc(p.name)}${p.id === S.you ? ' (you)' : ''}${p.best ? ' · best ' + p.best : ''}</span>`).join('');
    $('lobbyMsg').textContent = isHost ? (S.players.length < 2 ? 'Start now for a solo dive, or share the link for a versus match.' : `${S.players.length} divers — versus! Last one standing wins.`) : 'Waiting for the host to start…';
    $('startBtn').classList.toggle('hidden', !isHost);
    $('startBtn').textContent = S.players.length < 2 ? 'Solo dive!' : 'Start versus!';
    $('resultModal').classList.add('hidden');
  }
  $('startBtn').onclick = () => net.send({ type: 'start' });

  // ---------- game flow ----------
  function startGame() {
    gameNo = S.game;
    g = C.create(S.seed);
    incoming = 0; chain = 0; deadSent = false; parts.length = 0; popCells = new Set();
    phase = 'countdown';
    $('overMsg').classList.add('hidden'); $('resultModal').classList.add('hidden');
    renderIncoming();
    if (S.spectator || !S.players.some((p) => p.id === S.you)) phase = 'watch';
  }
  function finishLocal() { phase = 'done'; }

  function level() { return 1 + Math.floor((performance.now() - startT) / 25000); }
  function dropMs() { return Math.max(110, 800 * Math.pow(0.88, level() - 1)); }

  function tick(now) {
    requestAnimationFrame(tick);
    if (phase === 'countdown') {
      const left = S.startAt - (Date.now() - offset);
      $('countdown').classList.toggle('hidden', left <= 0);
      $('countdown').textContent = left > 0 ? Math.ceil(left / 1000) : '';
      if (left <= 0) { phase = 'fall'; startT = now; dropAt = now + dropMs(); sfx.go(); }
    } else if (phase === 'fall') {
      if (now >= dropAt) {
        if (!C.step(g)) landPiece(now);
        dropAt = now + (keys.down ? 35 : dropMs());
      }
    } else if (phase === 'resolve') {
      if (now >= resolveAt) resolveStep(now);
    }
    if (phase === 'fall' || phase === 'resolve') {
      if (now >= syncAt) { syncAt = now + 300; net.send({ type: 'board', cells: C.serialize(withPiece()), score: g.score }); }
      $('score').textContent = g.score.toLocaleString(); $('chainMax').textContent = g.chainMax; $('level').textContent = level();
    }
    draw(now);
  }
  requestAnimationFrame(tick);

  function withPiece() {
    if (!g.piece) return g;
    const copy = { grid: g.grid.slice() };
    for (const [x, y, c] of C.cells(g.piece)) if (y >= 0 && y < C.H) copy.grid[y * C.W + x] = c;
    return copy;
  }

  function landPiece(now) {
    C.lock(g); sfx.land();
    C.settle(g);
    chain = 0; chainScore = 0;
    phase = 'resolve'; resolveAt = now + 60;
  }
  function resolveStep(now) {
    if (popCells.size) { popCells = new Set(); C.settle(g); resolveAt = now + 120; return; }
    const r = C.popOnce(g, chain + 1);
    if (r) {
      chain++; chainScore += r.score;
      // mark cells for the flash: grid is already cleared, so remember them
      for (const grp of r.groups) for (const j of grp) popCells.add(j);
      for (const j of r.sand) popCells.add(j);
      burst(r);
      sfx.pop(chain);
      if (chain >= 2) popText(`${chain} CHAIN!`, `+${r.score.toLocaleString()}`);
      else if (r.popped >= 6) popText('BIG POP!', `+${r.score}`);
      if (chain >= 3) shake();
      resolveAt = now + 300;
      return;
    }
    // chain finished: attack / cancel, then incoming sand
    let attack = C.attackFor(chainScore);
    if (attack && incoming) { const c = Math.min(attack, incoming); incoming -= c; attack -= c; renderIncoming(); }
    if (attack && S.players.length > 1) net.send({ type: 'attack', n: attack, chain });
    if (attack >= 4) popText(`🌊 ${attack} sand sent!`, '');
    if (!chainScore && incoming) {
      const n = Math.min(incoming, 12);
      C.addSand(g, n); incoming -= n; renderIncoming(); sfx.sand(); shake();
    }
    C.spawn(g);
    if (g.over) return die();
    phase = 'fall'; dropAt = now + dropMs();
  }
  function die() {
    phase = 'dead'; sfx.over();
    $('overMsg').innerHTML = `TOPPED OUT<small>Score ${g.score.toLocaleString()} · best chain ${g.chainMax}</small>`;
    $('overMsg').classList.remove('hidden');
    if (S.players.length === 1 && g.score > best) { best = g.score; K.store.set('coraldrop.best', best); $('best').textContent = best; K.confetti(160); }
    if (!deadSent) { deadSent = true; net.send({ type: 'dead', score: g.score }); }
  }

  // ---------- input ----------
  const keys = { down: false };
  let das = null;
  function act(k) {
    if (phase !== 'fall' || !g || !g.piece) return;
    if (k === 'left' && C.move(g, -1)) sfx.move();
    if (k === 'right' && C.move(g, 1)) sfx.move();
    if (k === 'rot') { C.rotate(g, 1); sfx.rot(); }
    if (k === 'rotl') { C.rotate(g, -1); sfx.rot(); }
    if (k === 'drop') { const n = C.hardDrop(g); g.score += n; sfx.drop(); landPiece(performance.now()); }
  }
  const KEYMAP = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'rot', x: 'rot', X: 'rot', z: 'rotl', Z: 'rotl', ' ': 'drop' };
  document.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT') return;
    if (e.key === 'ArrowDown') { keys.down = true; dropAt = Math.min(dropAt, performance.now() + 30); e.preventDefault(); return; }
    const k = KEYMAP[e.key]; if (!k) return;
    e.preventDefault();
    if (e.repeat) return;
    act(k);
    if (k === 'left' || k === 'right') { clearInterval(das); clearTimeout(das); das = setTimeout(() => (das = setInterval(() => act(k), 55)), 160); }
  });
  document.addEventListener('keyup', (e) => {
    if (e.key === 'ArrowDown') keys.down = false;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { clearTimeout(das); clearInterval(das); }
  });
  $('touch').addEventListener('pointerdown', (e) => {
    const b = e.target.closest('button[data-k]'); if (!b) return; e.preventDefault();
    const k = b.dataset.k;
    if (k === 'down') { keys.down = true; dropAt = Math.min(dropAt, performance.now() + 30); return; }
    act(k);
    if (k === 'left' || k === 'right') { clearTimeout(das); clearInterval(das); das = setTimeout(() => (das = setInterval(() => act(k), 70)), 220); }
  });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach((ev) => $('touch').addEventListener(ev, () => { keys.down = false; clearTimeout(das); clearInterval(das); }));

  // ---------- effects ----------
  function burst(r) {
    for (const grp of r.groups) for (const j of grp) {
      const x = (j % C.W) * CS + CS / 2, y = ((j / C.W) | 0) * CS + CS / 2;
      for (let i = 0; i < 7; i++) { const a = Math.random() * Math.PI * 2, s = 2 + Math.random() * 5; parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 2, life: 1, c: '#fff' }); }
    }
  }
  function popText(t, sub) { $('popText').innerHTML = `<div class="pt">${t}<small>${sub}</small></div>`; clearTimeout(popText.t); popText.t = setTimeout(() => ($('popText').innerHTML = ''), 1100); }
  function shake() { const w = document.querySelector('.well-wrap'); w.classList.remove('shake'); void w.offsetWidth; w.classList.add('shake'); }
  function renderIncoming() { $('incoming').innerHTML = Array.from({ length: Math.min(incoming, 18) }, (_, i) => `<i class="${incoming > 12 && i < incoming - 12 ? 'big' : ''}"></i>`).join(''); }

  // ---------- drawing ----------
  function drawGem(c, px, py, size, t, flash) {
    const r = size * 0.44, cx = px + size / 2, cy = py + size / 2;
    if (c === C.SAND) {
      ctx.fillStyle = '#c9a66b'; roundRect(px + 3, py + 3, size - 6, size - 6, 9); ctx.fill();
      ctx.fillStyle = 'rgba(90,60,20,.35)'; for (let i = 0; i < 6; i++) { ctx.beginPath(); ctx.arc(px + 10 + ((i * 17) % (size - 18)), py + 12 + ((i * 23) % (size - 22)), 2.4, 0, 7); ctx.fill(); }
      ctx.strokeStyle = 'rgba(255,240,200,.4)'; ctx.lineWidth = 2; roundRect(px + 3, py + 3, size - 6, size - 6, 9); ctx.stroke();
      return;
    }
    const [hi, lo] = GEM[c] || GEM[1];
    const grad = ctx.createRadialGradient(cx - r * 0.35, cy - r * 0.4, r * 0.1, cx, cy, r);
    grad.addColorStop(0, '#ffffff'); grad.addColorStop(0.25, hi); grad.addColorStop(1, lo);
    const bob = Math.sin(t / 300 + px * 0.05 + py * 0.03) * 1.2;
    ctx.save();
    if (flash) { ctx.shadowColor = '#fff'; ctx.shadowBlur = 25; }
    ctx.fillStyle = flash ? '#ffffff' : grad;
    ctx.beginPath(); ctx.arc(cx, cy + bob, flash ? r * 1.15 : r, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    if (flash) return;
    ctx.fillStyle = 'rgba(255,255,255,.55)'; ctx.beginPath(); ctx.ellipse(cx - r * 0.35, cy - r * 0.45 + bob, r * 0.3, r * 0.17, -0.5, 0, Math.PI * 2); ctx.fill();
    // little face
    ctx.fillStyle = '#1a0b2e';
    ctx.beginPath(); ctx.arc(cx - r * 0.28, cy + bob, r * 0.11, 0, 7); ctx.arc(cx + r * 0.28, cy + bob, r * 0.11, 0, 7); ctx.fill();
    ctx.strokeStyle = '#1a0b2e'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(cx, cy + r * 0.18 + bob, r * 0.18, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke();
  }
  function roundRect(x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
  function bridges(grid) {
    // soft blobs joining same-colour neighbours
    for (let y = 0; y < C.H; y++) for (let x = 0; x < C.W; x++) {
      const v = grid[y * C.W + x]; if (!v || v === C.SAND) continue;
      ctx.fillStyle = GEM[v][1];
      if (x + 1 < C.W && grid[y * C.W + x + 1] === v) ctx.fillRect(x * CS + CS / 2, y * CS + CS * 0.3, CS, CS * 0.4);
      if (y + 1 < C.H && grid[(y + 1) * C.W + x] === v) ctx.fillRect(x * CS + CS * 0.3, y * CS + CS / 2, CS * 0.4, CS);
    }
  }
  function draw(t) {
    const grd = ctx.createLinearGradient(0, 0, 0, cv.height);
    grd.addColorStop(0, '#1a1050'); grd.addColorStop(1, '#070420');
    ctx.fillStyle = grd; ctx.fillRect(0, 0, cv.width, cv.height);
    ctx.strokeStyle = 'rgba(183,155,255,.07)'; ctx.lineWidth = 1;
    for (let x = 1; x < C.W; x++) { ctx.beginPath(); ctx.moveTo(x * CS, 0); ctx.lineTo(x * CS, cv.height); ctx.stroke(); }
    // spawn marker
    ctx.fillStyle = 'rgba(255,90,120,.12)'; ctx.fillRect(C.SPAWN_X * CS, CS, CS, CS);
    ctx.strokeStyle = 'rgba(255,90,120,.5)'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(C.SPAWN_X * CS + 14, CS + 14); ctx.lineTo(C.SPAWN_X * CS + CS - 14, CS + CS - 14); ctx.moveTo(C.SPAWN_X * CS + CS - 14, CS + 14); ctx.lineTo(C.SPAWN_X * CS + 14, CS + CS - 14); ctx.stroke();
    if (!g) return;
    bridges(g.grid);
    for (let y = 0; y < C.H; y++) for (let x = 0; x < C.W; x++) { const v = g.grid[y * C.W + x]; if (v) drawGem(v, x * CS, y * CS, CS, t); }
    if (popCells.size) for (const j of popCells) drawGem(1, (j % C.W) * CS, ((j / C.W) | 0) * CS, CS, t, true);
    if (g.piece && phase === 'fall') {
      // ghost
      const ghost = { ...g.piece }; while (C.fits(g, { ...ghost, y: ghost.y + 1 })) ghost.y++;
      ctx.globalAlpha = 0.25; for (const [x, y, c] of C.cells(ghost)) if (y >= 0) drawGem(c, x * CS, y * CS, CS, t); ctx.globalAlpha = 1;
      for (const [x, y, c] of C.cells(g.piece)) if (y >= 0) drawGem(c, x * CS, y * CS, CS, t);
    }
    for (let i = parts.length - 1; i >= 0; i--) { const p = parts[i]; p.x += p.vx; p.y += p.vy; p.vy += 0.25; p.life -= 0.03; if (p.life <= 0) { parts.splice(i, 1); continue; } ctx.globalAlpha = p.life; ctx.fillStyle = p.c; ctx.beginPath(); ctx.arc(p.x, p.y, 3 + p.life * 3, 0, 7); ctx.fill(); }
    ctx.globalAlpha = 1;
    // next pieces
    nctx.clearRect(0, 0, 70, 150);
    (g.queue || []).slice(0, 2).forEach(([a, b], i) => { drawMini(nctx, b, 18, 8 + i * 74, 34); drawMini(nctx, a, 18, 42 + i * 74, 34); });
  }
  function drawMini(c2, v, x, y, s) {
    const [hi, lo] = GEM[v];
    const gr = c2.createRadialGradient(x + s * 0.35, y + s * 0.3, 2, x + s / 2, y + s / 2, s / 2);
    gr.addColorStop(0, '#fff'); gr.addColorStop(0.3, hi); gr.addColorStop(1, lo);
    c2.fillStyle = gr; c2.beginPath(); c2.arc(x + s / 2, y + s / 2, s * 0.44, 0, 7); c2.fill();
  }

  // ---------- rivals ----------
  function renderRivalShells() {
    const ps = S.players;
    const key = ps.map((p) => p.id + p.alive + p.place).join('|');
    const box = $('rivals');
    if (box._k !== key) {
      box._k = key;
      box.innerHTML = ps.map((p) => `<div class="rival${p.id === S.you ? ' me' : ''}${S.status === 'playing' && !p.alive ? ' out' : ''}" data-pid="${p.id}">${p.place ? `<span class="place">#${p.place}</span>` : ''}<div class="rn">${p.avatar} ${esc(p.name)}</div><canvas width="72" height="156"></canvas><div class="rs">${p.score.toLocaleString()}</div></div>`).join('');
    }
  }
  function drawRivals(boards) {
    for (const b of boards) {
      const el = document.querySelector(`.rival[data-pid="${b.id}"]`); if (!el) continue;
      el.querySelector('.rs').textContent = (b.score || 0).toLocaleString();
      el.classList.toggle('out', !b.alive && S && S.status === 'playing');
      const c2 = el.querySelector('canvas').getContext('2d'), s = 12;
      c2.fillStyle = '#0b0828'; c2.fillRect(0, 0, 72, 156);
      for (let i = 0; i < (b.cells || '').length; i++) {
        const ch = b.cells[i]; if (ch === '0') continue;
        const x = (i % 6) * s, y = ((i / 6) | 0) * s;
        c2.fillStyle = ch === 's' ? '#c9a66b' : (GEM[+ch] || GEM[1])[0];
        c2.beginPath(); c2.arc(x + s / 2, y + s / 2, s * 0.45, 0, 7); c2.fill();
      }
    }
  }
  function renderLog() { const ol = $('log'); if (ol._n === S.log.length) return; ol._n = S.log.length; ol.innerHTML = S.log.map((e) => `<li class="${e.kind}">${esc(e.text)}</li>`).join(''); ol.scrollTop = ol.scrollHeight; }

  // ---------- results ----------
  let shownFor = null;
  function showResults() {
    if (shownFor === S.game) return;
    shownFor = S.game;
    setTimeout(() => {
      const ps = S.players.slice().sort((a, b) => (a.place || 99) - (b.place || 99));
      const solo = S.players.length === 1;
      const w = S.players.find((p) => S.winnerIds.includes(p.id));
      $('resultCard').innerHTML = `<div style="font-size:52px">${solo ? '🌊' : '🏆'}</div><h2>${solo ? 'Dive over!' : esc(w ? w.name : '') + ' wins!'}</h2>
        <div class="final">${ps.map((p) => `<div class="${S.winnerIds.includes(p.id) ? 'win' : ''}">${solo ? '' : '#' + p.place} ${p.avatar} ${esc(p.name)}<span style="color:var(--muted);font-size:12px">${p.sent ? '· sent ' + p.sent + ' sand' : ''}</span><b>${p.score.toLocaleString()}</b></div>`).join('')}</div>
        ${S.hostId === S.you ? '<button class="btn primary" id="again">Play again</button>' : '<p style="color:var(--muted)">Waiting for the host…</p>'}<button class="btn" id="rClose">Close</button>`;
      $('resultModal').classList.remove('hidden');
      if (w && w.id === S.you && !solo) { K.confetti(220); K.chord([523, 659, 784, 1047], 0.25, 'triangle', 0.1, 0.1); }
      const a = $('again'); if (a) a.onclick = () => net.send({ type: 'next' });
      $('rClose').onclick = () => $('resultModal').classList.add('hidden');
    }, 1200);
  }
})();
