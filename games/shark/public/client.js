/* Who's the Shark? client */
(() => {
  'use strict';
  const K = window.ArcadeKit, $ = (id) => document.getElementById(id), esc = K.esc;
  let S = null, offset = 0, gameSeen = 0, ovTimer = null, lastTick = -1, overShown = null;

  for (let i = 0; i < 18; i++) { const m = document.createElement('div'); m.className = 'mote'; const s = 3 + Math.random() * 9; Object.assign(m.style, { width: s + 'px', height: s + 'px', left: Math.random() * 100 + '%', animationDuration: 12 + Math.random() * 18 + 's', animationDelay: -Math.random() * 25 + 's' }); $('motes').appendChild(m); }

  const sfx = {
    night: () => { K.tone(110, 1.2, 'sine', 0.08); K.tone(165, 1.2, 'sine', 0.05, 0.2); },
    dawn: () => K.chord([523, 659, 784], 0.4, 'sine', 0.06, 0.12),
    chomp: () => { K.noise(0.18, 200, 0.4); K.tone(90, 0.3, 'sawtooth', 0.1, 0.05); },
    saved: () => K.chord([660, 880, 1320], 0.25, 'triangle', 0.07, 0.07),
    vote: () => K.tone(700, 0.05, 'square', 0.04),
    out: () => { K.tone(330, 0.3, 'sawtooth', 0.06); K.tone(220, 0.5, 'sawtooth', 0.06, 0.2); },
    win: () => K.chord([523, 659, 784, 1047, 1319], 0.3, 'triangle', 0.1, 0.1),
    lose: () => { K.tone(220, 0.5, 'sawtooth', 0.07); K.tone(147, 0.8, 'sawtooth', 0.07, 0.3); },
    tick: () => K.tone(1000, 0.04, 'square', 0.03), pick: () => K.tone(520, 0.08, 'triangle', 0.06),
  };
  K.muteButton($('muteBtn'));
  const net = K.start({ game: 'shark', onMessage });
  $('copyBtn').onclick = net.copyLink; $('lobbyCopy').onclick = net.copyLink;

  function onMessage(m) {
    switch (m.type) {
      case 'state': S = m; offset = Date.now() - m.now; render(); break;
      case 'error': K.toast(m.msg, true); break;
      case 'phase': if (m.phase === 'night') sfx.night(); break;
      case 'dawn': showDawn(m); break;
      case 'verdict': showVerdict(m); break;
      case 'voteCast': sfx.vote(); break;
      case 'sharkPick': sfx.pick(); break;
      case 'gameOver': break;
    }
  }
  const me = () => S && S.players.find((p) => p.id === S.you);
  const R = (role) => (S && S.roles[role]) || { icon: '❔', name: '?' };

  // ---------- render ----------
  function render() {
    $('roomCode').textContent = S.code;
    document.body.className = S.status === 'ended' ? 'over-' + S.winner : S.phase === 'night' || S.phase === 'reveal' ? 'night' : 'day';
    const lobby = S.status === 'lobby';
    $('lobby').classList.toggle('hidden', !lobby);
    if (lobby) { renderLobby(); $('overlay').classList.add('hidden'); }
    if (S.status === 'playing' && S.gameNo !== gameSeen) { gameSeen = S.gameNo; showRoleReveal(); }
    renderPhase(); renderRing(); renderCenter(); renderMe(); renderChat();
    if (S.status === 'ended') showGameOver();
  }

  function renderPhase() {
    const map = { reveal: ['🃏', 'Secret roles'], night: ['🌙', `Night ${S.dayNo}`], dawn: ['🌅', `Morning ${S.dayNo}`], day: ['☀️', `Day ${S.dayNo} — vote!`], result: ['🪝', 'The verdict'], over: [S.winner === 'fish' ? '🐟' : '🦈', `${S.winner === 'fish' ? 'Fish' : 'Sharks'} win!`] };
    const [ic, tx] = S.status === 'lobby' ? ['🌊', 'Lobby'] : map[S.phase] || ['🌊', ''];
    $('phaseIcon').textContent = ic; $('phaseText').textContent = tx;
  }
  setInterval(() => {
    if (!S || S.status !== 'playing' || !S.phaseEndsAt) { $('phaseTime').textContent = ''; return; }
    const secs = Math.max(0, Math.ceil((S.phaseEndsAt - (Date.now() - offset)) / 1000));
    $('phaseTime').textContent = secs + 's';
    const low = (S.phase === 'day' || S.phase === 'night') && secs <= 10;
    $('phaseTime').classList.toggle('low', low);
    if (low && secs !== lastTick && secs > 0) sfx.tick();
    lastTick = secs;
  }, 250);

  function pickable(p) {
    const m = me(); if (!m || !m.alive || !p.alive || S.status !== 'playing') return false;
    const role = S.me && S.me.role;
    if (S.phase === 'night') {
      if (role === 'shark') return p.role !== 'shark';
      if (role === 'medic') return p.id !== S.me.lastProtect;
      if (role === 'diver') return p.id !== S.you;
      return false;
    }
    if (S.phase === 'day') return p.id !== S.you;
    return false;
  }
  function renderRing() {
    const ps = S.players, n = ps.length;
    const box = $('stage').getBoundingClientRect();
    const rad = Math.min(box.width, box.height) * 0.4;
    const votesOn = {}, voters = {};
    for (const p of ps) if (p.vote) { votesOn[p.vote] = (votesOn[p.vote] || 0) + 1; (voters[p.vote] = voters[p.vote] || []).push(p.avatar); }
    const sharkPicks = {};
    for (const p of ps) if (p.sharkPick) (sharkPicks[p.sharkPick] = sharkPicks[p.sharkPick] || []).push(p.name);
    const myTarget = S.me && (S.phase === 'night' ? S.me.target : S.phase === 'day' ? (me() || {}).vote : null);
    // rotate so I sit at the bottom
    const start = Math.max(0, ps.findIndex((p) => p.id === S.you));
    $('ring').innerHTML = ps.map((p, i) => {
      const k = (i - start + n) % n;
      const a = Math.PI / 2 + (k / n) * Math.PI * 2;
      const x = box.width / 2 + Math.cos(a) * rad, y = box.height / 2 + Math.sin(a) * rad * 0.92;
      const cls = ['tok', p.id === S.you ? 'me' : '', p.alive ? '' : 'dead', pickable(p) ? 'pickable' : '', myTarget === p.id ? 'picked' : ''].join(' ');
      const showVotes = (S.phase === 'day' || S.phase === 'result') && votesOn[p.id];
      const tag = S.phase === 'day' && p.alive ? (p.voted ? '<span class="tag ok">✓ voted</span>' : '<span class="tag">thinking…</span>') : `<span class="tag">${p.bot ? 'bot' : p.connected ? '' : '💤 away'}</span>`;
      return `<button class="${cls}" data-pid="${p.id}" style="left:${x}px;top:${y}px;--pc:${p.color}">
        <span class="bub">${p.avatar}${p.role && (p.id !== S.you || cardOpen || !p.alive || S.status === 'ended') ? `<span class="role" title="${R(p.role).name}">${R(p.role).icon}</span>` : ''}${showVotes ? `<span class="votes">${votesOn[p.id]}</span>` : ''}${sharkPicks[p.id] ? `<span class="shark-pick">🦈 ${sharkPicks[p.id].length}</span>` : ''}</span>
        <span class="nm">${esc(p.name)}${p.id === S.you ? ' (you)' : ''}</span>
        ${showVotes ? `<span class="voters">${voters[p.id].join('')}</span>` : tag}
      </button>`;
    }).join('');
  }
  $('ring').addEventListener('click', (e) => {
    const t = e.target.closest('.tok.pickable'); if (!t) return;
    sfx.pick();
    if (S.phase === 'night') net.send({ type: 'night', target: t.dataset.pid });
    else if (S.phase === 'day') net.send({ type: 'vote', target: t.dataset.pid });
  });
  window.addEventListener('resize', () => S && renderRing());

  function renderCenter() {
    const c = $('center');
    if (S.status !== 'playing') { c.innerHTML = S.status === 'ended' ? `<div class="big">${S.winner === 'fish' ? '🐟' : '🦈'}</div><div class="ttl">${S.winner === 'fish' ? 'The fish win!' : 'The sharks win!'}</div>` : ''; return; }
    const alive = S.players.filter((p) => p.alive).length;
    const m = {
      reveal: ['🃏', 'Check your role', 'Tap your card (bottom left) to peek. Keep it secret!'],
      night: ['🌙', `Night ${S.dayNo}`, 'The reef sleeps… sharks are hunting.'],
      dawn: [S.lastNight && S.lastNight.kind === 'eaten' ? '🦴' : '🌅', 'Morning', narrateNight(S.lastNight)],
      day: ['☀️', `Day ${S.dayNo}`, `${alive} alive. Talk it out, then tap someone to vote — or skip.`],
      result: ['🪝', 'The verdict', narrateVote(S.lastVote)],
    }[S.phase] || ['🌊', '', ''];
    c.innerHTML = `<div class="big">${m[0]}</div><div class="ttl">${esc(m[1])}</div><div class="sub">${esc(m[2])}</div>`;
  }
  const narrateNight = (n) => !n ? '' : n.kind === 'eaten' ? `${n.name} was eaten!${n.role ? ' They were a ' + R(n.role).name + '.' : ''}` : n.kind === 'saved' ? 'The Medic saved the sharks\' victim!' : n.kind === 'puffed' ? `${n.name} puffed up and survived a bite!` : 'A quiet night. Nobody was attacked.';
  const narrateVote = (v) => !v ? '' : v.kind === 'out' ? `${v.name} was voted out.${v.role ? ' They were a ' + R(v.role).name + '.' : ''}` : v.kind === 'tie' ? 'A tie — nobody leaves.' : 'The reef skipped — nobody leaves.';

  // ---------- my role + action ----------
  let cardOpen = false;
  function renderMe() {
    const m = me(), info = S.me;
    const playing = S.status === 'playing' || S.status === 'ended';
    $('roleCard').classList.toggle('hidden', !playing || !info || !info.role);
    if (info && info.role) {
      const r = R(info.role);
      const mates = info.role === 'shark' ? S.players.filter((p) => p.role === 'shark' && p.id !== S.you).map((p) => p.name) : [];
      $('rcFront').className = 'rc-front' + (info.role === 'shark' ? ' shark' : '');
      $('rcFront').innerHTML = `<span class="ic">${r.icon}</span><b>${r.name}</b><small>${info.role === 'shark' ? (mates.length ? 'With: ' + esc(mates.join(', ')) : 'You hunt alone') : r.team === 'fish' ? 'Team Fish' : ''}</small>`;
    }
    $('roleCard').classList.toggle('open', cardOpen);
    const a = $('action');
    if (!playing || !m) { a.innerHTML = ''; return; }
    if (S.status === 'ended') { a.innerHTML = S.hostId === S.you ? '<button class="btn primary" id="againBtn">Back to lobby</button>' : '<span class="hint">Waiting for the host…</span>'; const b = $('againBtn'); if (b) b.onclick = () => net.send({ type: 'next' }); return; }
    if (!m.alive) { a.innerHTML = '<div class="prompt">👻 You are a ghost</div><div class="hint">You can see every role now. Chat with other ghosts — no hints to the living!</div>'; return; }
    const role = info.role;
    const tName = (id) => (S.players.find((p) => p.id === id) || {}).name || '';
    let html = '';
    if (S.phase === 'night') {
      if (role === 'shark') html = `<div class="prompt">🦈 Tap someone to eat</div><div class="hint">${info.target ? 'Your pick: ' + esc(tName(info.target)) + '. ' : ''}Agree with your fellow sharks — the most-picked diver is attacked. Whisper in the shark chat.</div>`;
      else if (role === 'medic') html = `<div class="prompt">🩹 Tap someone to protect</div><div class="hint">${info.target ? 'Protecting: ' + esc(tName(info.target)) : 'You can protect yourself, but not the same player two nights in a row.'}</div>`;
      else if (role === 'diver') html = `<div class="prompt">🤿 Tap someone to check</div><div class="hint">${info.target ? 'Diving to: ' + esc(tName(info.target)) + ' — answer at dawn.' : 'You\'ll learn if they are a shark.'}</div>`;
      else html = `<div class="prompt">💤 Sleep tight…</div><div class="hint">${role === 'puffer' ? 'If a shark bites you tonight, you\'ll puff up and survive (once).' : 'Nothing to do at night. Listen for clues tomorrow!'}</div>`;
    } else if (S.phase === 'day') {
      const v = m.vote;
      html = `<div class="prompt">🗳️ ${v === undefined ? 'Tap who you think is a shark' : v === null ? 'You voted to skip' : 'You voted for ' + esc(tName(v))}</div><div class="row"><button class="btn" id="skipBtn">🤷 Skip vote</button></div>`;
    } else if (S.phase === 'reveal') html = '<div class="prompt">🃏 Tap your card to see your role</div><div class="hint">Cover your screen if you\'re sharing it!</div>';
    else html = '<div class="hint">…</div>';
    if (role === 'diver' && info.checks && info.checks.length) html += `<div class="checks">${info.checks.map((c) => `<span class="${c.shark ? 's' : ''}">N${c.night}: ${esc(c.name)} ${c.shark ? '🦈' : '✓'}</span>`).join('')}</div>`;
    a.innerHTML = html;
    const sb = $('skipBtn'); if (sb) sb.onclick = () => net.send({ type: 'vote', target: null });
  }
  $('roleCard').onclick = () => { cardOpen = !cardOpen; $('roleCard').classList.toggle('open', cardOpen); renderRing(); };

  // ---------- chat ----------
  function renderChat() {
    const m = me();
    const ch = S.status !== 'playing' || !m ? 'all' : !m.alive ? 'ghost' : S.phase === 'night' ? (S.me.role === 'shark' ? 'sharks' : 'sleep') : 'all';
    $('chanLabel').textContent = { all: '💬 Reef chat', ghost: '👻 Ghost chat (only the dead can see)', sharks: '🦈 Shark whispers (only sharks see)', sleep: '💤 The reef is asleep' }[ch];
    $('chatInput').disabled = ch === 'sleep';
    $('chatInput').placeholder = ch === 'sleep' ? 'Shhh… wait for morning' : ch === 'sharks' ? 'Whisper to your shark team…' : ch === 'ghost' ? 'Talk to other ghosts…' : 'Say something…';
    const html = S.chat.map((c) => {
      const p = S.players.find((x) => x.id === c.pid);
      if (c.kind === 'sys') return `<li class="sys ${c.event || ''}">${esc(c.text)}</li>`;
      if (c.kind === 'private') return `<li class="private">${esc(c.text)}</li>`;
      return `<li class="${c.ch}" style="--pc:${p ? p.color : '#fff'}"><b>${esc(c.name)}:</b> ${esc(c.text)}</li>`;
    }).join('');
    const ol = $('chat');
    if (ol._h !== html) { const bottom = ol.scrollTop + ol.clientHeight >= ol.scrollHeight - 30; ol.innerHTML = html; ol._h = html; if (bottom) ol.scrollTop = ol.scrollHeight; }
  }
  $('chatForm').addEventListener('submit', (e) => { e.preventDefault(); const v = $('chatInput').value.trim(); if (!v) return; net.send({ type: 'chat', text: v }); $('chatInput').value = ''; });

  // ---------- lobby ----------
  function renderLobby() {
    const isHost = S.hostId === S.you, s = S.settings, n = S.players.length;
    if ($('lobbyCode')._c !== S.code) { $('lobbyCode')._c = S.code; $('lobbyCode').innerHTML = S.code.split('').map((L) => `<span>${L}</span>`).join(''); }
    $('lobbyPlayers').innerHTML = S.players.map((p) => `<span class="lp" style="border-color:${p.color}">${p.avatar} ${esc(p.name)}${p.id === S.you ? ' (you)' : ''}${p.bot && isHost ? ` <button class="x" data-rm="${p.id}">✕</button>` : ''}</span>`).join('');
    const sharks = n <= 6 ? 1 : n <= 10 ? 2 : 3;
    const specials = (s.diver ? 1 : 0) + (s.medic ? 1 : 0) + (s.puffer && n >= 7 ? 1 : 0);
    $('rolePreview').innerHTML = n >= 4 ? `<span class="s">🦈 ×${sharks}</span>${s.diver ? '<span>🤿 Diver</span>' : ''}${s.medic ? '<span>🩹 Medic</span>' : ''}${s.puffer && n >= 7 ? '<span>🐡 Pufferfish</span>' : ''}<span>🐟 ×${Math.max(0, n - sharks - specials)}</span>` : '<span>Need 4+ players</span>';
    $('dayOpts').innerHTML = [60, 90, 120, 180].map((t) => `<button data-t="${t}" class="${s.dayTime === t ? 'on' : ''}" ${isHost ? '' : 'disabled'}>${t}s</button>`).join('');
    for (const [id, k] of [['optReveal', 'revealRoles'], ['optDiver', 'diver'], ['optMedic', 'medic'], ['optPuffer', 'puffer']]) { $(id).checked = !!s[k]; $(id).disabled = !isHost; }
    $('lobbyMsg').textContent = isHost ? (n < 4 ? `${n}/4 players — share the link or add bots (bots are silly, real friends are better!).` : `${n} players ready. 5–10 is the sweet spot.`) : 'Waiting for the host to start…';
    $('startBtn').classList.toggle('hidden', !isHost); $('addBotBtn').classList.toggle('hidden', !isHost);
    $('startBtn').disabled = n < 4;
  }
  $('lobbyPlayers').addEventListener('click', (e) => { const b = e.target.closest('[data-rm]'); if (b) net.send({ type: 'removeBot', id: b.dataset.rm }); });
  $('dayOpts').addEventListener('click', (e) => { const b = e.target.closest('[data-t]'); if (b && !b.disabled) net.send({ type: 'settings', dayTime: +b.dataset.t }); });
  for (const [id, k] of [['optReveal', 'revealRoles'], ['optDiver', 'diver'], ['optMedic', 'medic'], ['optPuffer', 'puffer']]) $(id).onchange = (e) => net.send({ type: 'settings', [k]: e.target.checked });
  $('addBotBtn').onclick = () => net.send({ type: 'addBot' });
  $('startBtn').onclick = () => net.send({ type: 'start' });

  // ---------- overlays ----------
  function overlay(html, cls = '', ms = 0) {
    clearTimeout(ovTimer);
    $('overlay').innerHTML = `<div class="ov ${cls}">${html}</div>`;
    $('overlay').classList.remove('hidden');
    if (ms) ovTimer = setTimeout(() => $('overlay').classList.add('hidden'), ms);
  }
  $('overlay').addEventListener('click', (e) => { if (!e.target.closest('button')) $('overlay').classList.add('hidden'); });
  function showRoleReveal() {
    const info = S.me; if (!info || !info.role) return;
    const r = R(info.role);
    const mates = info.role === 'shark' ? S.players.filter((p) => p.role === 'shark' && p.id !== S.you) : [];
    cardOpen = false;
    overlay(`<p>Your secret role is…</p><div class="bigic">${r.icon}</div><h2>${r.name}</h2><p>${esc(r.blurb)}</p>${info.role === 'shark' ? (mates.length ? `<p>Your shark team:</p><div class="team">${mates.map((p) => `<span>${p.avatar} ${esc(p.name)}</span>`).join('')}</div>` : '<p>You are the only shark. Good luck…</p>') : ''}<p style="font-size:12px">Tap anywhere to hide. Your card stays face-down at the bottom left.</p>`, info.role === 'shark' ? 'shark' : '', 8500);
    info.role === 'shark' ? sfx.chomp() : sfx.dawn();
  }
  function showDawn(n) {
    const map = {
      eaten: [`<div class="chomp">🦈</div><h2>${esc(n.name)} was eaten!</h2>${n.role ? `<p>They were a ${R(n.role).icon} ${R(n.role).name}.</p>` : ''}`, sfx.chomp],
      saved: ['<div class="bigic">🩹</div><h2>Saved!</h2><p>The sharks attacked… but the Medic got there first.</p>', sfx.saved],
      puffed: [`<div class="bigic">🐡</div><h2>${esc(n.name)} puffed up!</h2><p>A shark bit them — and got a mouthful of spikes. They survive!</p>`, sfx.saved],
      quiet: ['<div class="bigic">🌅</div><h2>A quiet night</h2><p>Nobody was attacked.</p>', sfx.dawn],
    }[n.kind];
    if (!map) return;
    overlay(map[0], n.kind === 'eaten' ? 'shark' : '', 5000); map[1]();
  }
  function showVerdict(v) {
    if (v.kind === 'out') { overlay(`<div class="bigic">🪝</div><h2>${esc(v.name)} is voted out</h2>${v.role ? `<p>They were a <b>${R(v.role).icon} ${R(v.role).name}</b>${v.role === 'shark' ? ' — got one! 🎉' : ' — oops, innocent!'}</p>` : ''}`, v.role === 'shark' ? '' : 'shark', 5500); sfx.out(); if (v.role === 'shark') K.confetti(120); }
    else { overlay(`<div class="bigic">🤷</div><h2>${v.kind === 'tie' ? 'It\'s a tie!' : 'Vote skipped'}</h2><p>Nobody leaves the reef today.</p>`, '', 4000); }
  }
  function showGameOver() {
    if (overShown === S.gameNo) return;
    overShown = S.gameNo;
    const mine = S.me && S.roles[S.me.role] && S.roles[S.me.role].team === S.winner;
    setTimeout(() => {
      const roster = S.players.slice().sort((a, b) => (a.role === 'shark' ? -1 : 0) - (b.role === 'shark' ? -1 : 0)).map((p) => `<div class="${S.roles[p.role].team === S.winner ? 'win' : ''} ${p.alive ? '' : 'dead'}">${p.avatar} <span class="n">${esc(p.name)}</span><span class="r">${R(p.role).icon} ${R(p.role).name}${p.alive ? '' : ' · 💀'}</span></div>`).join('');
      overlay(`<div class="bigic">${S.winner === 'fish' ? '🐟' : '🦈'}</div><h2>${S.winner === 'fish' ? 'The FISH win!' : 'The SHARKS win!'}</h2><p>${mine ? 'Your team won! 🎉' : 'Your team lost this time.'}</p><div class="roster">${roster}</div>${S.hostId === S.you ? '<button class="btn primary" id="ovAgain">Play again</button>' : ''}`, S.winner === 'sharks' ? 'shark' : '');
      const b = $('ovAgain'); if (b) b.onclick = () => net.send({ type: 'next' });
      mine ? (sfx.win(), K.confetti(220)) : sfx.lose();
    }, 2500);
  }
})();
