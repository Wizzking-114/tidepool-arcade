/* Reef Bingo client */
(() => {
  'use strict';
  const K = window.ArcadeKit, $ = (id) => document.getElementById(id), esc = K.esc;
  const COL = ['#ff8fa3', '#ffd166', '#5ef0e0', '#b79bff', '#7dffb4'];
  const colOf = (n) => COL[Math.floor((n - 1) / 15)];
  const LET = ['C', 'O', 'R', 'A', 'L'];
  const label = (n) => LET[Math.floor((n - 1) / 15)] + '-' + n;
  let S = null, offset = 0, sonarUsedRound = 0;

  // bubbles
  for (let i = 0; i < 16; i++) { const b = document.createElement('div'); b.className = 'bubble'; const s = 4 + Math.random() * 12; Object.assign(b.style, { width: s + 'px', height: s + 'px', left: Math.random() * 100 + '%', animationDuration: 12 + Math.random() * 16 + 's', animationDelay: -Math.random() * 20 + 's' }); $('bubbles').appendChild(b); }

  const sfx = {
    call: () => { K.tone(520, 0.12, 'triangle', 0.08); K.tone(780, 0.16, 'triangle', 0.07, 0.08); },
    gold: () => K.chord([1047, 1319, 1568, 2093], 0.2, 'sine', 0.06, 0.05),
    dab: () => { K.noise(0.05, 800, 0.2); K.tone(300 + Math.random() * 200, 0.08, 'sine', 0.06); },
    nope: () => K.tone(160, 0.18, 'square', 0.05),
    win: () => K.chord([523, 659, 784, 1047, 1319], 0.3, 'triangle', 0.1, 0.1),
    bad: () => { K.tone(200, 0.3, 'sawtooth', 0.06); K.tone(150, 0.4, 'sawtooth', 0.05, 0.15); },
  };
  K.muteButton($('muteBtn'));

  const net = K.start({ game: 'bingo', onMessage });
  $('copyBtn').onclick = net.copyLink; $('lobbyCopy').onclick = net.copyLink;

  function banner(html, cls = '') { $('banner').innerHTML = `<div class="bn ${cls}">${html}</div>`; clearTimeout(banner.t); banner.t = setTimeout(() => ($('banner').innerHTML = ''), 2300); }

  function onMessage(m) {
    switch (m.type) {
      case 'state': S = m; offset = Date.now() - m.now; render(); break;
      case 'error': sfx.nope(); K.toast(m.msg, true); break;
      case 'call': showBall(m.n, m.gold); break;
      case 'gold': sfx.gold(); K.toast(`✨ Golden ball! +${m.pts}`); break;
      case 'roundStart': banner(`Round ${m.round}: ${esc(m.info.name)}<small>${esc(m.info.desc)}</small>`); resetBall(); break;
      case 'falseClaim': {
        const p = S && S.players.find((x) => x.id === m.pid);
        if (p && p.id === S.you) { sfx.bad(); banner('🙈 Not yet! Frozen for 6s', 'bad'); } else if (p) K.toast(`🙈 ${p.name} shouted CORAL too early!`);
        break;
      }
      case 'coral': showWin(m); break;
      case 'react': break;
    }
  }

  // ---------- caller ----------
  function resetBall() { const b = $('ball'); b.className = 'ball empty'; b.querySelector('.bl').textContent = '?'; b.querySelector('.bn').textContent = ''; b.style.removeProperty('--bc'); }
  function showBall(n, gold) {
    const b = $('ball');
    b.className = 'ball' + (gold ? ' gold' : '');
    if (!gold) b.style.setProperty('--bc', colOf(n)); else b.style.removeProperty('--bc');
    b.querySelector('.bl').textContent = LET[Math.floor((n - 1) / 15)];
    b.querySelector('.bn').textContent = n;
    void b.offsetWidth; b.classList.add('roll');
    gold ? sfx.gold() : sfx.call();
  }
  setInterval(() => {
    if (!S || S.status !== 'playing') { $('cdRing').style.strokeDashoffset = 339; return; }
    const left = Math.max(0, S.nextCallAt - (Date.now() - offset));
    $('cdRing').style.strokeDashoffset = 339 * (1 - left / S.callMs);
  }, 100);

  // ---------- render ----------
  function targets(pattern) {
    const L = [];
    for (let i = 0; i < 5; i++) { L.push([0, 1, 2, 3, 4].map((c) => i * 5 + c)); L.push([0, 1, 2, 3, 4].map((r) => r * 5 + i)); }
    L.push([0, 6, 12, 18, 24]); L.push([4, 8, 12, 16, 20]);
    if (pattern === 'line') return L;
    if (pattern === 'corners') return [[0, 4, 20, 24]];
    if (pattern === 'x') return [[0, 6, 12, 18, 24, 4, 8, 16, 20]];
    if (pattern === 'frame') return [[0, 1, 2, 3, 4, 5, 9, 10, 14, 15, 19, 20, 21, 22, 23, 24]];
    return [Array.from({ length: 25 }, (_, i) => i)];
  }
  const demo = { line: [10, 11, 12, 13, 14], corners: [0, 4, 20, 24], x: [0, 6, 12, 18, 24, 4, 8, 16, 20], frame: targets('frame')[0], blackout: targets('blackout')[0] };

  function render() {
    $('roomCode').textContent = S.code;
    $('roundNum').textContent = S.round ? `${S.round}/${S.maxRounds}` : '–';
    const lobby = S.status === 'lobby';
    $('lobby').classList.toggle('hidden', !lobby);
    if (lobby) return renderLobby();
    // pattern
    $('patName').textContent = S.patternInfo ? S.patternInfo.name : '—';
    $('patDesc').textContent = S.patternInfo ? S.patternInfo.desc : '';
    const on = new Set(demo[S.pattern] || []);
    $('patGrid').innerHTML = Array.from({ length: 25 }, (_, i) => `<i class="${on.has(i) ? 'on' : ''}"></i>`).join('');
    // history
    const golden = new Set(S.golden);
    $('history').innerHTML = S.called.slice(-6).reverse().slice(1).map((n) => `<div class="hball${golden.has(n) ? ' gold' : ''}" style="--bc:${golden.has(n) ? '#ffd166' : colOf(n)}">${n}</div>`).join('');
    if (S.called.length && $('ball').classList.contains('empty')) { const n = S.called[S.called.length - 1]; showBall(n, golden.has(n)); }
    // card
    $('bhead').innerHTML = S.letters.map((l) => `<div>${l}</div>`).join('');
    const daubs = new Set(S.daubs);
    const win = winningCells(daubs);
    const html = S.card.map((n, i) => n === 0 ? `<button class="cell free" data-i="${i}">🐚</button>`
      : `<button class="cell${golden.has(n) && daubs.has(n) ? ' gold' : ''}${win.has(i) ? ' win' : ''}" data-n="${n}">${n}${daubs.has(n) ? '<span class="dab"></span>' : ''}</button>`).join('');
    if ($('bgrid')._h !== html) { $('bgrid').innerHTML = html; $('bgrid')._h = html; }
    const frozen = S.frozenUntil > Date.now() - offset;
    $('bcard').classList.toggle('frozen', frozen);
    if (frozen) setTimeout(render, S.frozenUntil - (Date.now() - offset) + 50);
    const me = S.players.find((p) => p.id === S.you);
    const ready = me && me.need === 0 && S.status === 'playing';
    $('claimBtn').classList.toggle('ready', !!ready);
    $('claimBtn').disabled = S.status !== 'playing' || S.spectator;
    $('sonarBtn').disabled = S.status !== 'playing' || sonarUsedRound === S.round || S.spectator;
    $('meLine').textContent = S.status === 'playing' && me ? (me.need === 0 ? '🎉 Pattern complete — hit CORAL!' : `${me.need} more to go`) : S.status === 'roundEnd' ? 'Next round starts soon…' : '';
    renderSide();
    if (S.status === 'ended') showFinal();
  }
  function winningCells(daubs) {
    const out = new Set();
    for (const t of targets(S.pattern)) if (t.every((i) => i === 12 || daubs.has(S.card[i]))) t.forEach((i) => out.add(i));
    return out;
  }
  function renderSide() {
    const ps = S.players.slice().sort((a, b) => b.score - a.score);
    $('board').innerHTML = ps.map((p) => `<li style="--pc:${p.color}"><span>${p.avatar}</span><span class="nm">${esc(p.name)}${p.id === S.you ? ' (you)' : ''}${p.frozen ? ' 🧊' : ''}</span>${p.need != null && S.status === 'playing' ? `<span class="need${p.need <= 1 ? ' hot' : ''}">${p.need === 0 ? 'CORAL!' : 'needs ' + p.need}</span>` : ''}<span class="sc">${p.score}</span></li>`).join('');
    const called = new Set(S.called), golden = new Set(S.golden);
    $('calledGrid').innerHTML = Array.from({ length: 75 }, (_, i) => i + 1).map((n) => `<i class="${called.has(n) ? 'on' : ''}${golden.has(n) ? ' gold' : ''}" style="--bc:${golden.has(n) ? '#ffd166' : colOf(n)}">${n}</i>`).join('');
    const ol = $('log');
    if (ol._n !== S.log.length) { ol._n = S.log.length; ol.innerHTML = S.log.map((e) => `<li class="${e.kind}">${esc(e.text)}</li>`).join(''); ol.scrollTop = ol.scrollHeight; }
  }

  function renderLobby() {
    const isHost = S.hostId === S.you;
    if ($('lobbyCode')._c !== S.code) { $('lobbyCode')._c = S.code; $('lobbyCode').innerHTML = S.code.split('').map((L, i) => `<div class="hball" style="--bc:${COL[i % 5]}">${L}</div>`).join(''); }
    $('lobbyPlayers').innerHTML = S.players.map((p) => `<span class="lp" style="border-color:${p.color}">${p.avatar} ${esc(p.name)}${p.id === S.you ? ' (you)' : ''}${p.bot && isHost ? ` <button class="x" data-rm="${p.id}">✕</button>` : ''}</span>`).join('');
    $('roundOpts').innerHTML = [3, 5].map((r) => `<button data-r="${r}" class="${S.maxRounds === r ? 'on' : ''}" ${isHost ? '' : 'disabled'}>${r}</button>`).join('');
    $('speedOpts').innerHTML = ['slow', 'normal', 'fast'].map((r) => `<button data-s="${r}" class="${S.speed === r ? 'on' : ''}" ${isHost ? '' : 'disabled'}>${r}</button>`).join('');
    $('lobbyMsg').textContent = isHost ? (S.players.length < 2 ? 'Share the link — or add a bot and play right away.' : `${S.players.length} players ready.`) : 'Waiting for the host to start…';
    $('startBtn').classList.toggle('hidden', !isHost); $('addBotBtn').classList.toggle('hidden', !isHost);
    $('modal').classList.add('hidden');
  }
  $('lobbyPlayers').addEventListener('click', (e) => { const b = e.target.closest('[data-rm]'); if (b) net.send({ type: 'removeBot', id: b.dataset.rm }); });
  $('roundOpts').addEventListener('click', (e) => { const b = e.target.closest('[data-r]'); if (b && !b.disabled) net.send({ type: 'settings', rounds: +b.dataset.r }); });
  $('speedOpts').addEventListener('click', (e) => { const b = e.target.closest('[data-s]'); if (b && !b.disabled) net.send({ type: 'settings', speed: b.dataset.s }); });
  $('addBotBtn').onclick = () => net.send({ type: 'addBot' });
  $('startBtn').onclick = () => net.send({ type: 'start' });

  // ---------- interaction ----------
  $('bgrid').addEventListener('click', (e) => {
    const c = e.target.closest('.cell[data-n]'); if (!c || !S || S.status !== 'playing') return;
    const n = +c.dataset.n;
    if (S.daubs.includes(n)) return;
    if (!S.called.includes(n)) { c.classList.remove('nope'); void c.offsetWidth; c.classList.add('nope'); sfx.nope(); return; }
    sfx.dab();
    net.send({ type: 'daub', n });
  });
  $('claimBtn').onclick = () => net.send({ type: 'claim' });
  $('sonarBtn').onclick = () => {
    sonarUsedRound = S.round;
    const called = new Set(S.called), daubs = new Set(S.daubs);
    let n = 0;
    document.querySelectorAll('.cell[data-n]').forEach((c) => { const v = +c.dataset.n; if (called.has(v) && !daubs.has(v)) { c.classList.add('missed'); n++; } });
    K.tone(1200, 0.3, 'sine', 0.06); K.tone(1200, 0.3, 'sine', 0.04, 0.4);
    K.toast(n ? `📡 Sonar found ${n} number${n > 1 ? 's' : ''} you missed!` : '📡 Sonar: you haven\'t missed anything.');
    render();
  };
  document.addEventListener('keydown', (e) => { if (e.key === ' ' && S && S.status === 'playing') { e.preventDefault(); $('claimBtn').click(); } });

  // ---------- results ----------
  function showWin(m) {
    const p = S && S.players.find((x) => x.id === m.pid);
    const daubs = new Set(m.daubs);
    const t = targets(m.pattern), win = new Set();
    for (const x of t) if (x.every((i) => i === 12 || daubs.has(m.card[i]))) x.forEach((i) => win.add(i));
    const mine = m.pid === (S && S.you);
    mine ? sfx.win() : K.tone(440, 0.3, 'triangle', 0.06);
    K.confetti(mine ? 220 : 100);
    $('modalCard').innerHTML = `<div style="font-size:54px">${p ? p.avatar : '🎉'}</div><h2>${esc(p ? p.name : '')} shouts CORAL!</h2>
      <div class="mini-card">${m.card.map((n, i) => `<i class="${win.has(i) ? 'w' : n === 0 || daubs.has(n) ? 'd' : ''}">${n === 0 ? '🐚' : n}</i>`).join('')}</div>
      <p style="color:var(--muted);font-weight:800">${S && S.round < S.maxRounds ? 'Next round starts in a few seconds…' : ''}</p>
      ${S && S.hostId === S.you && S.round < S.maxRounds ? '<button class="btn primary" id="mNext">Start next round now</button>' : ''}<button class="btn" id="mClose">Close</button>`;
    $('modal').classList.remove('hidden');
    const nb = $('mNext'); if (nb) nb.onclick = () => { net.send({ type: 'next' }); $('modal').classList.add('hidden'); };
    $('mClose').onclick = () => $('modal').classList.add('hidden');
    setTimeout(() => { if (S && S.status === 'playing') $('modal').classList.add('hidden'); }, 9000);
  }
  let finalShown = null;
  function showFinal() {
    if (finalShown === S.code + S.round) return;
    finalShown = S.code + S.round;
    setTimeout(() => {
      const ps = S.players.slice().sort((a, b) => b.score - a.score);
      $('modalCard').innerHTML = `<div style="font-size:56px">👑</div><h2>${esc(ps.filter((p) => S.winnerIds.includes(p.id)).map((p) => p.name).join(' & '))} wins Reef Bingo!</h2>
        <div class="final">${ps.map((p, i) => `<div class="${S.winnerIds.includes(p.id) ? 'win' : ''}">${i + 1}. ${p.avatar} ${esc(p.name)}<b>${p.score}</b></div>`).join('')}</div>
        ${S.hostId === S.you ? '<button class="btn primary" id="mAgain">Play again</button>' : ''}<button class="btn" id="mClose">Close</button>`;
      $('modal').classList.remove('hidden');
      K.confetti(240); sfx.win();
      const a = $('mAgain'); if (a) a.onclick = () => net.send({ type: 'next' });
      $('mClose').onclick = () => $('modal').classList.add('hidden');
    }, 2500);
  }
})();
