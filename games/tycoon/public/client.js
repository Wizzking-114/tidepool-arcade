/* Reef Tycoon client */
(() => {
  'use strict';
  const K = window.ArcadeKit, R = window.TycoonRules, $ = (id) => document.getElementById(id), esc = K.esc;
  let S = null, offset = 0, seenMove = 0, endShown = false, openProp = null, animUntil = 0;
  const shown = new Map(), animating = new Set(), lastCash = new Map();
  const N = R.SPACES.length;
  const sfx = {
    roll: () => { for (let i = 0; i < 6; i++) K.noise(0.03, 2000 + i * 300, 0.18, i * 0.06); },
    step: () => K.tone(560 + Math.random() * 100, 0.04, 'triangle', 0.04),
    buy: () => K.chord([523, 659, 784], 0.12, 'triangle', 0.08, 0.05),
    cash: () => K.chord([1047, 1319, 1568], 0.08, 'sine', 0.06, 0.04),
    pay: () => { K.tone(330, 0.15, 'triangle', 0.07); K.tone(247, 0.25, 'triangle', 0.07, 0.1); },
    build: () => { K.noise(0.06, 800, 0.25); K.noise(0.06, 800, 0.25, 0.12); K.tone(660, 0.12, 'square', 0.04, 0.2); },
    whirl: () => { for (let i = 0; i < 8; i++) K.tone(600 - i * 50, 0.08, 'sine', 0.06, i * 0.05); },
    turn: () => { K.tone(880, 0.1, 'sine', 0.1); K.tone(1320, 0.14, 'sine', 0.07, 0.09); },
    win: () => K.chord([523, 659, 784, 1047], 0.25, 'triangle', 0.1, 0.1), err: () => K.tone(160, 0.2, 'square', 0.05),
  };
  K.muteButton($('muteBtn'));
  const net = K.start({ game: 'tycoon', onMessage });
  $('copyBtn').onclick = net.copyLink; $('lobbyCopy').onclick = net.copyLink;

  // ring position of space i on a 7x7 grid (0 = bottom-right, clockwise)
  function rc(i) {
    if (i <= 6) return { r: 6, c: 6 - i };
    if (i <= 12) return { r: 6 - (i - 6), c: 0 };
    if (i <= 18) return { r: 0, c: i - 12 };
    return { r: i - 18, c: 6 };
  }
  (function buildBoard() {
    const b = $('board');
    b.innerHTML = R.SPACES.map((s, i) => {
      const { r, c } = rc(i);
      const corner = ['payday', 'wreck', 'lagoon', 'whirl'].includes(s.kind);
      const cls = s.kind === 'prop' ? 'prop' : corner ? 'corner' : s.kind;
      const g = s.kind === 'prop' ? R.GROUPS[s.group].color : '';
      return `<div class="sp ${cls}" data-i="${i}" style="grid-row:${r + 1};grid-column:${c + 1};${g ? `--g:${g}` : ''}" title="${esc(s.name)}">
        ${s.kind === 'prop' ? '<div class="band"></div>' : ''}<div class="ic">${s.icon}</div><div class="nm">${esc(s.name)}</div>
        <div class="pr">${s.kind === 'prop' ? '$' + s.price : s.kind === 'toll' ? '$' + R.SHARK_TOLL : s.kind === 'payday' ? '+$' + R.PAYDAY : ''}</div><div class="lv"></div></div>`;
    }).join('');
  })();
  $('board').addEventListener('click', (e) => { const sp = e.target.closest('.sp'); if (sp && S) showProp(+sp.dataset.i); });

  // ---------- tokens ----------
  function placeToken(el, i, idx, count) {
    const { r, c } = rc(i);
    let ox = 0, oy = 0;
    if (count > 1) { const a = (idx / count) * Math.PI * 2 - Math.PI / 2; ox = Math.cos(a) * 3.2; oy = Math.sin(a) * 3.2; }
    el.style.left = ((c + 0.5) / 7) * 100 + ox + '%'; el.style.top = ((r + 0.58) / 7) * 100 + oy + '%';
  }
  function layoutTokens() {
    const box = $('tokens'), groups = new Map();
    const live = S.players.filter((p) => !p.out);
    for (const p of live) { const pos = shown.has(p.id) ? shown.get(p.id) : p.pos; if (!groups.has(pos)) groups.set(pos, []); groups.get(pos).push(p.id); }
    for (const p of live) {
      let el = box.querySelector(`[data-pid="${p.id}"]`);
      if (!el) { el = document.createElement('div'); el.className = 'token'; el.dataset.pid = p.id; box.appendChild(el); }
      el.textContent = p.avatar; el.style.setProperty('--pc', p.color); el.classList.toggle('turn', p.id === S.turnPid);
      if (animating.has(p.id)) continue;
      const pos = shown.has(p.id) ? shown.get(p.id) : p.pos, g = groups.get(pos);
      placeToken(el, pos, g.indexOf(p.id), g.length);
    }
    for (const el of [...box.children]) if (!live.some((p) => p.id === el.dataset.pid)) el.remove();
  }
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  async function animateMove(mv) {
    const el = $('tokens').querySelector(`[data-pid="${mv.pid}"]`);
    animating.add(mv.pid);
    animUntil = Date.now() + 350 + mv.path.length * R.STEP_MS + (mv.tp != null ? 700 : 0);
    rollDice(mv.dice);
    await sleep(350);
    for (const i of mv.path) {
      if (el) { el.classList.remove('hop'); void el.offsetWidth; el.classList.add('hop'); placeToken(el, i, 0, 1); }
      sfx.step(); await sleep(R.STEP_MS);
    }
    if (mv.tp != null) { sfx.whirl(); banner('🌀 Whirlpool!', 'bad'); if (el) { el.classList.add('jump'); placeToken(el, mv.tp, 0, 1); } await sleep(700); if (el) el.classList.remove('jump'); }
    const end = mv.tp != null ? mv.tp : mv.path.length ? mv.path[mv.path.length - 1] : mv.from;
    const cell = document.querySelector(`.sp[data-i="${end}"]`); if (cell) { cell.classList.remove('land'); void cell.offsetWidth; cell.classList.add('land'); }
    animating.delete(mv.pid);
    const p = S && S.players.find((x) => x.id === mv.pid); shown.set(mv.pid, p ? p.pos : end);
    if (S) { render(); if (S.status === 'ended') setTimeout(showEnd, 600); }
  }

  // ---------- dice ----------
  const PIPS = { 1: [[50, 50]], 2: [[28, 28], [72, 72]], 3: [[28, 28], [50, 50], [72, 72]], 4: [[28, 28], [72, 28], [28, 72], [72, 72]], 5: [[28, 28], [72, 28], [50, 50], [28, 72], [72, 72]], 6: [[28, 26], [72, 26], [28, 50], [72, 50], [28, 74], [72, 74]] };
  const paint = (el, v) => (el.innerHTML = PIPS[v].map(([x, y]) => `<i style="left:${x}%;top:${y}%"></i>`).join(''));
  function rollDice(d) {
    sfx.roll();
    const spin = setInterval(() => { paint($('die1'), 1 + Math.floor(Math.random() * 6)); paint($('die2'), 1 + Math.floor(Math.random() * 6)); }, 60);
    for (const el of [$('die1'), $('die2')]) { el.classList.remove('rolling'); void el.offsetWidth; el.classList.add('rolling'); }
    setTimeout(() => { clearInterval(spin); paint($('die1'), d[0]); paint($('die2'), d[1]); }, 320);
  }
  paint($('die1'), 3); paint($('die2'), 4);
  function banner(t, cls = '') { $('banner').innerHTML = `<div class="bn ${cls}">${esc(t)}</div>`; clearTimeout(banner.t); banner.t = setTimeout(() => ($('banner').innerHTML = ''), 1600); }

  // ---------- state ----------
  function onMessage(m) {
    if (m.type === 'state') onState(m);
    else if (m.type === 'error') { sfx.err(); K.toast(m.msg, true); }
  }
  const myTurn = () => S && S.status === 'playing' && S.turnPid === S.you;
  const me = () => S && S.players.find((p) => p.id === S.you);
  function onState(st) {
    const prev = S, prevTurn = S && S.turnPid;
    S = st; offset = Date.now() - st.now;
    if (st.status !== 'ended') endShown = false;
    if (st.status === 'lobby' || !prev || (prev.status !== 'playing' && st.status === 'playing')) { shown.clear(); for (const p of st.players) shown.set(p.id, p.pos); }
    for (const p of st.players) if (!shown.has(p.id)) shown.set(p.id, p.pos);
    let fresh = null;
    if (S.lastMove && S.lastMove.moveNo > seenMove) {
      if (prev && prev.status === 'playing' && S.lastMove.dice && (!prev.lastMove || prev.lastMove.moveNo !== S.lastMove.moveNo) && S.lastMove.path) fresh = S.lastMove;
      seenMove = S.lastMove.moveNo;
    }
    if (!S.lastMove) seenMove = 0;
    if (fresh && (fresh.path.length || fresh.tp != null)) shown.set(fresh.pid, fresh.from); else if (fresh) { rollDice(fresh.dice); fresh = null; }
    for (const p of S.players) if (!animating.has(p.id) && !(fresh && fresh.pid === p.id)) shown.set(p.id, p.pos);
    // log-driven sounds
    if (prev && S.log.length) { const newest = S.log[S.log.length - 1]; if (!prev.log.length || prev.log[prev.log.length - 1].t !== newest.t) logFx(newest); }
    $('actions')._h = null;
    render();
    if (fresh) animateMove(fresh);
    else if (S.status === 'ended') setTimeout(showEnd, 400);
    if (S.turnPid !== prevTurn && myTurn()) setTimeout(sfx.turn, Math.max(0, animUntil - Date.now()));
  }
  function logFx(e) {
    const delay = Math.max(0, animUntil - Date.now());
    setTimeout(() => {
      if (e.kind === 'buy') sfx[e.text.includes('built') ? 'build' : 'buy']();
      else if (e.kind === 'rent') { sfx.pay(); if (e.pid === S.you) banner(e.text.replace(/^\S+ /, ''), 'bad'); }
      else if (e.kind === 'cash') sfx.cash();
    }, delay);
  }

  function render() {
    $('roomCode').textContent = S.code;
    $('roundNum').textContent = S.status === 'lobby' ? S.maxRounds + ' rds' : `${Math.min(S.round, S.maxRounds)}/${S.maxRounds}`;
    // board ownership
    for (const el of document.querySelectorAll('.sp.prop')) {
      const i = +el.dataset.i, st = S.props[i], s = R.SPACES[i];
      const owner = st && S.players.find((p) => p.id === st.owner);
      el.classList.toggle('owned', !!owner);
      el.style.setProperty('--oc', owner ? owner.color : 'transparent');
      el.querySelector('.pr').textContent = owner ? owner.avatar + ' $' + R.rentFor(i, S.props) : '$' + s.price;
      el.querySelector('.lv').textContent = st && st.level ? ['', '🛖', '🏡', '🏨'][st.level] : '';
    }
    layoutTokens();
    // center
    const cur = S.players.find((p) => p.id === S.turnPid), busy = Date.now() < animUntil;
    if (S.status === 'playing' && cur) {
      $('turnText').textContent = cur.id === S.you ? 'Your turn!' : `${cur.avatar} ${cur.name}'s turn`;
      $('turnText').classList.toggle('mine', cur.id === S.you);
    } else $('turnText').textContent = S.status === 'ended' ? 'Game over' : '';
    const card = S.card && S.status === 'playing' ? S.card : null;
    $('cardBox').classList.toggle('hidden', !card || busy);
    if (card) $('cardBox').innerHTML = `🌊 <b>Tide Card</b><br>${esc(card.text)}`;
    let acts = '';
    if (myTurn() && !busy) {
      const m = me(), s = R.SPACES[m.pos];
      if (S.phase === 'roll') acts = `<button class="btn primary big" data-a="roll">🎲 Roll</button>`;
      else if (S.phase === 'buy') acts = `<button class="btn go big" data-a="buy">Buy ${esc(s.name)} · $${s.price}</button><button class="btn" data-a="skip">Skip</button>`;
      else acts = `<button class="btn primary" data-a="end">${S.again ? '🎲 Roll again' : 'End turn ➜'}</button>`;
      if (S.phase !== 'buy' && canBuildAny()) acts += '<div class="hint">🔨 Tap a property in a full set to build</div>';
    } else if (busy && myTurn()) setTimeout(() => S && render(), Math.max(60, animUntil - Date.now() + 40));
    if ($('actions')._h !== acts) { $('actions').innerHTML = acts; $('actions')._h = acts; }
    $('potLine').textContent = S.status === 'playing' ? `🛟 Lagoon pot: $${S.pot}` : '';
    // players
    $('players').innerHTML = S.players.map((p) => {
      const props = Object.values(S.props).filter((st) => st.owner === p.id).length;
      return `<li class="${p.id === S.turnPid ? 'turn' : ''}${p.out ? ' out' : ''}${p.connected ? '' : ' off'}" style="--pc:${p.color}">
      <span class="av">${p.avatar}</span>
      <span class="nm">${esc(p.name)}${p.id === S.you ? '<span class="badge">you</span>' : ''}${p.bot ? '<span class="badge">bot</span>' : ''}<div class="sub">${p.out ? 'bankrupt' : `🏠 ${props} · worth $${p.worth}${p.skip ? ' · ⚓ stuck' : ''}`}</div></span>
      <span class="cash" data-pid="${p.id}">$${p.cash}</span></li>`;
    }).join('');
    for (const p of S.players) {
      const old = lastCash.get(p.id);
      if (old != null && old !== p.cash) { const el = $('players').querySelector(`.cash[data-pid="${p.id}"]`); if (el) el.classList.add(p.cash > old ? 'flash-up' : 'flash-down'); }
      lastCash.set(p.id, p.cash);
    }
    $('log').innerHTML = S.log.map((e) => { const p = S.players.find((x) => x.id === e.pid); return `<li class="${e.kind}" style="--pc:${p ? p.color : 'transparent'}">${esc(e.text)}</li>`; }).join('');
    $('log').scrollTop = $('log').scrollHeight;
    if (openProp != null) showProp(openProp, true);
    renderLobby();
  }
  function canBuildAny() {
    const m = me(); if (!m) return false;
    return Object.keys(S.props).some((i) => S.props[i].owner === m.id && S.props[i].level < 3 && R.ownsSet(R.SPACES[i].group, m.id, S.props) && m.cash >= R.SPACES[i].upgrade);
  }
  $('actions').addEventListener('click', (e) => { const b = e.target.closest('[data-a]'); if (!b) return; b.disabled = true; net.send({ type: b.dataset.a }); setTimeout(() => { b.disabled = false; }, 1500); });

  function renderLobby() {
    const lobby = S.status === 'lobby', host = S.hostId === S.you;
    $('lobby').classList.toggle('hidden', !lobby);
    if (!lobby) return;
    $('lobbyCode').textContent = S.code;
    const seats = S.players.map((p) => `<div class="seat"><div class="bub" style="--pc:${p.color}">${p.avatar}${p.bot && host ? `<button class="rm" data-rm="${p.id}" title="Remove bot">×</button>` : ''}</div><span>${esc(p.name)}</span></div>`).join('')
      + (host && S.players.length < R.MAX_SEATS ? '<div class="seat add"><div class="bub" data-add="1">＋🤖</div><span>Add bot</span></div>' : '');
    if ($('lobbySeats')._h !== seats) { $('lobbySeats').innerHTML = seats; $('lobbySeats')._h = seats; }
    $('roundOpts').innerHTML = R.ROUND_OPTIONS.map((n) => `<button data-r="${n}" class="${S.maxRounds === n ? 'on' : ''}" ${host ? '' : 'disabled'}>${n} rounds</button>`).join('');
    $('lobbyMsg').textContent = host ? (S.players.length < 2 ? 'Share the link or add a bot to start.' : `${S.players.length} tycoons ready.`) : 'Waiting for the host to start…';
    $('startBtn').classList.toggle('hidden', !host); $('startBtn').disabled = S.players.length < 2;
    $('endModal').classList.add('hidden');
  }
  $('lobbySeats').addEventListener('click', (e) => { if (e.target.closest('[data-add]')) net.send({ type: 'addBot' }); const r = e.target.closest('[data-rm]'); if (r) net.send({ type: 'removeBot', id: r.dataset.rm }); });
  $('roundOpts').addEventListener('click', (e) => { const b = e.target.closest('[data-r]'); if (b && !b.disabled) net.send({ type: 'settings', rounds: +b.dataset.r }); });
  $('startBtn').onclick = () => net.send({ type: 'start' });

  // ---------- property card ----------
  function showProp(i, refresh) {
    const s = R.SPACES[i];
    if (s.kind !== 'prop') {
      if (refresh) return;
      const info = { payday: `Pass or land here: collect $${R.PAYDAY}.`, wreck: 'Just visiting… unless the Whirlpool sent you. Roll doubles to escape.', lagoon: 'Land here to scoop the pot of tolls and fees!', whirl: 'Sucked down! Wash up at the Shipwreck and lose a turn.', card: 'Draw a Tide Card — good luck or bad.', toll: `Pay $${R.SHARK_TOLL} into the Lazy Lagoon pot.` }[s.kind];
      K.toast(`${s.icon} ${s.name}: ${info}`); return;
    }
    openProp = i;
    const st = S.props[i], owner = st && S.players.find((p) => p.id === st.owner), m = me();
    const lvl = st ? st.level : -1, full = st && R.ownsSet(s.group, st.owner, S.props);
    const rows = [['Rent', s.rent], ['Full set', s.rent * 2], ['🛖 Hut', s.rent * 2 * R.RENT_MULT[1]], ['🏡 Villa', s.rent * 2 * R.RENT_MULT[2]], ['🏨 Resort', s.rent * 2 * R.RENT_MULT[3]]];
    const curRow = !st ? -1 : lvl > 0 ? lvl + 1 : full ? 1 : 0;
    const canBuild = myTurn() && S.phase !== 'buy' && st && st.owner === S.you && full && lvl < 3;
    $('propCard').innerHTML = `<div class="deed" style="--g:${R.GROUPS[s.group].color}"><div class="dh"><small>${R.GROUPS[s.group].name}</small>${s.icon} ${esc(s.name)}</div>
      <table>${rows.map(([k, v], j) => `<tr class="${j === curRow ? 'cur' : ''}"><td>${k}</td><td>$${v}</td></tr>`).join('')}
      <tr><td>Price</td><td>$${s.price}</td></tr><tr><td>Each upgrade</td><td>$${s.upgrade}</td></tr></table>
      <div class="own">${owner ? `Owned by ${owner.avatar} ${esc(owner.name)}${lvl ? ' · ' + R.LEVELS[lvl] : ''}` : 'For sale'}</div></div>
      ${canBuild ? `<button class="btn go wide" id="buildBtn" ${m.cash < s.upgrade ? 'disabled' : ''}>🔨 Build ${R.LEVELS[lvl + 1]} · $${s.upgrade}</button>` : st && st.owner === S.you && !full ? `<div class="lobby-msg">Own every ${R.GROUPS[s.group].name} spot to build here.</div>` : ''}
      <button class="btn wide" id="propClose">Close</button>`;
    $('propModal').classList.remove('hidden');
    $('propClose').onclick = () => { openProp = null; $('propModal').classList.add('hidden'); };
    if ($('buildBtn')) $('buildBtn').onclick = () => net.send({ type: 'upgrade', i });
  }
  $('propModal').addEventListener('click', (e) => { if (e.target === $('propModal')) { openProp = null; $('propModal').classList.add('hidden'); } });

  // ---------- end ----------
  $('againBtn').onclick = () => net.send({ type: 'again' });
  $('closeEnd').onclick = () => $('endModal').classList.add('hidden');
  function showEnd() {
    if (!S || S.status !== 'ended' || endShown || animating.size) return;
    endShown = true;
    const ws = S.players.filter((p) => S.winnerIds.includes(p.id));
    $('endWinner').textContent = ws.map((w) => w.avatar).join(' ') || '🏁';
    $('endTitle').textContent = ws.some((w) => w.id === S.you) ? 'You are the Reef Tycoon! 🎉' : ws.length ? `${ws.map((w) => w.name).join(' & ')} wins!` : 'Game over';
    const sorted = S.players.slice().sort((a, b) => (a.out - b.out) || b.worth - a.worth);
    $('endList').innerHTML = sorted.map((p, i) => `<li class="${S.winnerIds.includes(p.id) ? 'win' : ''}"><span>${i + 1}.</span><span>${p.avatar}</span><span>${esc(p.name)}</span><span class="s">${p.out ? 'bankrupt' : '$' + p.worth}</span></li>`).join('');
    $('againBtn').classList.toggle('hidden', S.hostId !== S.you);
    $('endModal').classList.remove('hidden');
    if (ws.some((w) => w.id === S.you)) { sfx.win(); K.confetti(220); } else K.tone(330, 0.3, 'triangle', 0.07);
  }

  setInterval(() => {
    if (!S || S.status !== 'playing') { $('timerFill').style.width = '0'; return; }
    const left = Math.max(0, S.turnEndsAt - (Date.now() - offset)), frac = Math.min(1, left / (S.turnSeconds * 1000));
    $('timerFill').style.width = frac * 100 + '%';
  }, 200);
})();
