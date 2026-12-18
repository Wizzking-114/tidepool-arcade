/* Tidepool Arcade hub page */
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const C = window.Catalog;
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch {} },
  };
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // bubbles
  const bb = $('bubbles');
  for (let i = 0; i < 18; i++) {
    const b = document.createElement('div'); b.className = 'bubble'; const s = 4 + Math.random() * 12;
    Object.assign(b.style, { width: s + 'px', height: s + 'px', left: Math.random() * 100 + '%', animationDuration: 12 + Math.random() * 18 + 's', animationDelay: -Math.random() * 25 + 's' });
    bb.appendChild(b);
  }

  // ---------- profile ----------
  let name = store.get('arcade.name') || store.get('wordreef.name') || '';
  let avatar = store.get('arcade.avatar') || C.AVATARS[0];
  let account = null; // { uid, name, avatar } when signed in
  const token = () => store.get('arcade.token');
  function renderChip() { $('chipAv').textContent = avatar; $('chipName').innerHTML = esc(name || 'Sign in / set name') + (account ? ' <span class="chip-acc" title="Signed in">✓</span>' : ''); }
  function paintAccount() {
    $('signedOut').classList.toggle('hidden', !!account); $('signedIn').classList.toggle('hidden', !account);
    $('profTitle').textContent = account ? `Hi, ${account.name}!` : "Who's playing?";
  }
  function useAccount(acc, tok) {
    if (!store.get('arcade.guestuid') && store.get('arcade.uid') && !String(store.get('arcade.uid')).startsWith('acc')) store.set('arcade.guestuid', store.get('arcade.uid'));
    account = acc; if (tok) store.set('arcade.token', tok);
    name = acc.name; avatar = acc.avatar;
    store.set('arcade.uid', acc.uid); store.set('arcade.name', name); store.set('arcade.avatar', avatar);
    renderChip(); paintAccount(); if (typeof loadBoard === 'function') { lastRanks = {}; loadBoard(); }
  }
  async function api(path, body) {
    const r = await fetch('/api/account/' + path, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (token() || '') }, body: body ? JSON.stringify(body) : undefined });
    return r.json().catch(() => ({ error: 'Server error' }));
  }
  async function doAuth(kind) {
    const u = $('accName').value.trim(), pw = $('accPass').value;
    if (!u || !pw) { $('accMsg').textContent = 'Type a username and password.'; return; }
    $('accMsg').textContent = ''; $('loginBtn').disabled = $('registerBtn').disabled = true;
    const out = await api(kind, { name: u, password: pw, avatar });
    $('loginBtn').disabled = $('registerBtn').disabled = false;
    if (out.error) { $('accMsg').textContent = out.error; return; }
    $('accPass').value = '';
    useAccount(out.account, out.token);
    $('profileModal').classList.add('hidden');
    const then = $('profileModal')._then; if (then) then();
  }
  $('accForm').addEventListener('submit', (e) => { e.preventDefault(); doAuth('login'); });
  $('registerBtn').onclick = () => doAuth('register');
  $('doneProfile').onclick = () => { $('profileModal').classList.add('hidden'); const then = $('profileModal')._then; if (then) then(); };
  $('logoutBtn').onclick = async () => {
    await api('logout', {});
    account = null; try { localStorage.removeItem('arcade.token'); } catch {}
    const g = store.get('arcade.guestuid'); if (g) store.set('arcade.uid', g); else try { localStorage.removeItem('arcade.uid'); } catch {}
    name = ''; store.set('arcade.name', ''); renderChip(); paintAccount(); lastRanks = {}; loadBoard();
  };
  // Only forget the sign-in when the server says it's no longer valid, not when it's still waking up.
  async function restoreSession(tries = 5) {
    if (!token()) return;
    const tok = token(), out = await api('me').catch(() => ({ error: 'offline' }));
    if (token() !== tok) return; // signed in or out meanwhile
    if (out.account) useAccount(out.account);
    else if (out.error === 'Not signed in') { try { localStorage.removeItem('arcade.token'); } catch {} const g = store.get('arcade.guestuid'); if (g) store.set('arcade.uid', g); }
    else if (tries > 1) setTimeout(() => restoreSession(tries - 1), 3000);
  }
  restoreSession();
  function openProfile(then) {
    paintAccount();
    $('nameInput').value = account ? '' : name;
    $('avatarGrid').innerHTML = C.AVATARS.map((a) => `<button type="button" data-a="${a}" class="${a === avatar ? 'on' : ''}">${a}</button>`).join('');
    $('profileModal').classList.remove('hidden');
    $('profileModal')._then = then || null;
    setTimeout(() => (account ? null : $('accName').focus()), 50);
  }
  $('avatarGrid').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-a]'); if (!b) return;
    avatar = b.dataset.a;
    $('avatarGrid').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
    if (account) { store.set('arcade.avatar', avatar); renderChip(); api('avatar', { avatar }).then((o) => o.account && (account = o.account)); }
  });
  function saveProfile() {
    const n = $('nameInput').value.trim().slice(0, 16);
    if (!n) { $('nameInput').focus(); return; }
    name = n; store.set('arcade.name', name); store.set('arcade.avatar', avatar);
    $('profileModal').classList.add('hidden'); renderChip();
    const then = $('profileModal')._then; if (then) then();
  }
  $('saveProfile').onclick = saveProfile;
  $('nameInput').addEventListener('keydown', (e) => e.key === 'Enter' && saveProfile());
  $('profileModal').addEventListener('click', (e) => { if (e.target === $('profileModal') && name) $('profileModal').classList.add('hidden'); });
  $('profileChip').onclick = () => openProfile();
  const needName = (go) => (name ? go() : openProfile(go));
  renderChip();
  if (!name) openProfile();

  // ---------- card art (drawn in code) ----------
  const ART = {
    wordreef: () => {
      const tile = (x, y, l, v, rot, cls) => `<g class="${cls}"><g transform="translate(${x} ${y}) rotate(${rot})"><rect x="-22" y="-22" width="44" height="44" rx="10" fill="#fff6e6" stroke="#c9a571" stroke-width="2"/><rect x="-22" y="14" width="44" height="8" rx="4" fill="#e8cfa4"/><text x="0" y="8" text-anchor="middle" font-family="Fredoka" font-weight="700" font-size="26" fill="#3b2410">${l}</text><text x="14" y="17" text-anchor="middle" font-family="Fredoka" font-size="9" fill="#3b2410">${v}</text></g></g>`;
      return `<svg viewBox="0 0 320 170" preserveAspectRatio="xMidYMid slice">
        <path d="M0 130 Q40 115 80 130 T160 130 T240 130 T320 130 V170 H0Z" fill="#0b5b80" opacity=".7"/>
        <path d="M0 145 Q40 132 80 145 T160 145 T240 145 T320 145 V170 H0Z" fill="#073a5c"/>
        <g opacity=".5" fill="#fff"><circle cx="40" cy="40" r="4"/><circle cx="270" cy="30" r="3"/><circle cx="290" cy="90" r="5"/><circle cx="20" cy="100" r="3"/></g>
        ${tile(92, 78, 'W', 4, -10, 'float-a')}${tile(140, 66, 'O', 1, 4, 'float-b')}${tile(188, 74, 'R', 1, -4, 'float-a')}${tile(236, 64, 'D', 2, 9, 'float-b')}
        <text x="38" y="150" font-size="34">🐚</text><text x="270" y="152" font-size="30">🦑</text>
      </svg>`;
    },
    bigtwo: () => {
      const card = (rot, rank, suit, red) => `<g transform="translate(160 150) rotate(${rot}) translate(0 -70)"><rect x="-34" y="-48" width="68" height="96" rx="9" fill="#fffdf7" stroke="#2a0f1f" stroke-width="2"/><text x="-24" y="-26" font-family="Fredoka" font-weight="700" font-size="20" fill="${red ? '#d6223e' : '#1c1530'}">${rank}</text><text x="-25" y="-8" font-size="16" fill="${red ? '#d6223e' : '#1c1530'}">${suit}</text><text x="0" y="24" text-anchor="middle" font-size="38" fill="${red ? '#d6223e' : '#1c1530'}">${suit}</text></g>`;
      return `<svg viewBox="0 0 320 170" preserveAspectRatio="xMidYMid slice">
        <circle cx="160" cy="210" r="150" fill="#1b5e3b" opacity=".55"/><circle cx="160" cy="210" r="150" fill="none" stroke="#e8c26a" stroke-width="3" opacity=".5"/>
        <g class="float-a">${card(-30, '3', '♦', true)}${card(-15, 'K', '♥', true)}${card(0, 'A', '♣', false)}${card(15, '2', '♥', true)}${card(30, '2', '♠', false)}</g>
      </svg>`;
    },
    shark: () => `<svg viewBox="0 0 320 170" preserveAspectRatio="xMidYMid slice">
        <circle cx="262" cy="34" r="18" fill="#e8eeff"/><circle cx="270" cy="30" r="16" fill="#0a1a33"/>
        <path d="M0 120 Q40 108 80 120 T160 120 T240 120 T320 120 V170 H0Z" fill="#0d2f55"/>
        <g class="float-a"><path d="M138 120 L160 70 L176 120 Z" fill="#8a96a8" stroke="#3a4658" stroke-width="3"/></g>
        <g font-size="30">
          <text x="34" y="80" class="float-b">🐠</text><text x="78" y="62">🐙</text><text x="206" y="66" class="float-b">🐢</text><text x="246" y="96">🦀</text>
        </g>
        <g font-family="Fredoka" font-weight="700" font-size="22" fill="#ff4d5e"><text x="92" y="100" class="float-a">?</text><text x="214" y="112" class="float-b">?</text></g>
      </svg>`,
    doodle: () => `<svg viewBox="0 0 320 170" preserveAspectRatio="xMidYMid slice">
        <rect x="70" y="18" width="180" height="134" rx="12" fill="#fffdf6" transform="rotate(-3 160 85)"/>
        <g transform="rotate(-3 160 85)" fill="none" stroke-linecap="round" stroke-linejoin="round">
          <path d="M100 95 Q130 60 170 80 Q200 95 215 78 L232 66 L230 98 L215 88 Q200 110 168 108 Q128 112 100 95Z" stroke="#ff7a6b" stroke-width="5" fill="#ffd0c8"/>
          <circle cx="128" cy="88" r="5" fill="#1b1b2a" stroke="none"/>
          <path d="M90 130 Q120 120 150 130 T210 130" stroke="#2ec4e6" stroke-width="5"/>
        </g>
        <g class="float-a"><rect x="236" y="96" width="16" height="62" rx="4" fill="#ffd23f" transform="rotate(35 244 127)"/></g>
        <g class="float-b"><rect x="14" y="40" width="64" height="26" rx="13" fill="#ffffff" opacity=".9"/><text x="46" y="58" text-anchor="middle" font-family="Fredoka" font-weight="700" font-size="14" fill="#123a5c">fish?</text></g>
        <g class="float-a"><rect x="14" y="84" width="64" height="26" rx="13" fill="#8affb0"/><text x="46" y="102" text-anchor="middle" font-family="Fredoka" font-weight="700" font-size="13" fill="#0b3d2e">✓ +280</text></g>
      </svg>`,
    splash: () => {
      const cols = [['#ff5d6c', '#b8283c'], ['#34c77b', '#13804a'], ['#ffc233', '#c98a00'], ['#3fa1f5', '#1a5fb0']];
      const card = (rot, i, sym, dx) => `<g transform="translate(${160 + dx} 150) rotate(${rot}) translate(0 -72)"><rect x="-32" y="-46" width="64" height="92" rx="10" fill="${cols[i][0]}" stroke="#fff" stroke-width="4"/><ellipse cx="0" cy="0" rx="22" ry="32" transform="rotate(-24)" fill="#fff"/><text x="0" y="12" text-anchor="middle" font-family="Fredoka" font-weight="700" font-size="30" fill="${cols[i][1]}">${sym}</text></g>`;
      return `<svg viewBox="0 0 320 170" preserveAspectRatio="xMidYMid slice">
        <ellipse cx="160" cy="200" rx="190" ry="110" fill="#1d7fb8" opacity=".5"/>
        <g class="float-a">${card(-28, 0, '7', -6)}${card(-10, 1, '🪼', -2)}${card(8, 2, '3', 2)}${card(26, 3, '🌀', 6)}</g>
        <g class="float-b" opacity=".9"><circle cx="40" cy="40" r="5" fill="#9fe4ff"/><circle cx="58" cy="26" r="3" fill="#9fe4ff"/><circle cx="276" cy="48" r="6" fill="#9fe4ff"/><circle cx="292" cy="30" r="3" fill="#9fe4ff"/></g>
      </svg>`;
    },
    coraldrop: () => {
      const gem = (x, y, c, cls) => `<g class="${cls}"><circle cx="${x}" cy="${y}" r="17" fill="${c}"/><ellipse cx="${x - 6}" cy="${y - 7}" rx="6" ry="3.5" fill="#fff" opacity=".6"/><circle cx="${x - 5}" cy="${y + 1}" r="2" fill="#1a0b2e"/><circle cx="${x + 5}" cy="${y + 1}" r="2" fill="#1a0b2e"/></g>`;
      const C2 = ['#ff5d8a', '#3fd0e0', '#8be04e', '#ffc233', '#b07cff'];
      let well = '<rect x="110" y="8" width="104" height="190" rx="12" fill="#0b0828" stroke="#b79bff" stroke-width="3" opacity=".9"/>';
      const rows = [[1, 1, 2, 0, 3], [0, 4, 2, 2, 3], [4, 4, 1, 3, 3]];
      rows.forEach((row, r) => row.forEach((v, c) => { if (v) well += gem(128 + c * 17 * 1.15, 150 - r * 22 + 10, C2[v - 1], ''); }));
      return `<svg viewBox="0 0 320 170" preserveAspectRatio="xMidYMid slice">${well}${gem(160, 40, C2[4], 'float-a')}${gem(160, 74, C2[0], 'float-a')}${gem(60, 70, C2[1], 'float-b')}${gem(262, 100, C2[3], 'float-b')}</svg>`;
    },
    bingo: () => {
      const ball = (x, y, r, n, c, cls) => `<g class="${cls}"><circle cx="${x}" cy="${y}" r="${r}" fill="${c}"/><circle cx="${x}" cy="${y}" r="${r * 0.55}" fill="#fff"/><text x="${x}" y="${y + r * 0.22}" text-anchor="middle" font-family="Fredoka" font-weight="700" font-size="${r * 0.6}" fill="#222">${n}</text><circle cx="${x - r * 0.4}" cy="${y - r * 0.45}" r="${r * 0.18}" fill="#fff" opacity=".6"/></g>`;
      let grid = '';
      for (let i = 0; i < 5; i++) for (let j = 0; j < 5; j++) {
        const hit = [0, 6, 12, 18, 24].includes(i * 5 + j);
        grid += `<rect x="${20 + j * 22}" y="${35 + i * 22}" width="19" height="19" rx="4" fill="${hit ? '#ff6bb5' : '#fff8e6'}" opacity="${hit ? 1 : .9}"/>`;
      }
      return `<svg viewBox="0 0 320 170" preserveAspectRatio="xMidYMid slice">
        <g transform="rotate(-6 75 90)">${grid}</g>
        ${ball(190, 70, 30, '7', '#ff6b6b', 'float-a')}${ball(255, 95, 26, '42', '#5ef0e0', 'float-b')}${ball(215, 130, 22, '19', '#b79bff', 'float-a')}${ball(285, 40, 18, '61', '#3ef08a', 'float-b')}
      </svg>`;
    },
  };

  // ---------- games ----------
  const grid = $('gameGrid');
  grid.innerHTML = C.GAMES.map((g) => `
    <article class="gcard${g.ready ? '' : ' soon'}" style="--a1:${g.accent[0]};--a2:${g.accent[1]}">
      <div class="gart">${(ART[g.id] || (() => ''))()}</div>
      ${g.ready ? '' : '<div class="ribbon">COMING SOON</div>'}
      <div class="gbody">
        <div class="gname"><span>${g.icon}</span>${esc(g.name)}</div>
        <div class="gtag">${esc(g.tagline)}</div>
        <div class="gmeta"><span class="pill">👥 ${g.players} players</span>
          <button class="btn ${g.ready ? 'primary' : ''}" data-create="${g.id}" ${g.ready ? '' : 'disabled'}>${g.ready ? 'Create room' : 'Soon'}</button></div>
      </div>
    </article>`).join('');
  grid.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-create]'); if (!b || b.disabled) return;
    needName(() => (location.href = `/games/${b.dataset.create}/?new=1`));
  });

  // ---------- join by code ----------
  $('joinCode').addEventListener('input', (e) => (e.target.value = e.target.value.toUpperCase().replace(/[^A-Z]/g, '')));
  async function joinCode(code) {
    $('joinErr').textContent = '';
    if (code.length !== 4) { $('joinErr').textContent = 'Room codes are 4 letters.'; return; }
    try {
      const r = await fetch('/api/room/' + code);
      if (!r.ok) { $('joinErr').textContent = 'No room with that code right now.'; return; }
      const info = await r.json();
      needName(() => (location.href = `/games/${info.game}/?room=${code}`));
    } catch { $('joinErr').textContent = "Couldn't reach the server."; }
  }
  $('joinForm').addEventListener('submit', (e) => { e.preventDefault(); joinCode($('joinCode').value.trim()); });

  // ---------- live rooms ----------
  const byId = Object.fromEntries(C.GAMES.map((g) => [g.id, g]));
  async function loadRooms() {
    try {
      const list = await (await fetch('/api/rooms')).json();
      $('liveCount').textContent = list.length ? `${list.length} open` : '';
      $('roomList').innerHTML = list.length ? list.map((r) => {
        const g = byId[r.game] || { icon: '🎮', name: r.game };
        const action = r.status === 'lobby' && r.players < r.max ? 'Join' : 'Watch';
        return `<div class="room"><span class="r-ic">${g.icon}</span><span class="r-code">${r.code}</span>
          <div class="r-info"><b>${esc(g.name)}${r.mode ? ' · ' + esc(r.mode) : ''}</b><span>${r.host ? 'Host: ' + esc(r.host) + ' · ' : ''}${r.players}/${r.max} players</span></div>
          <span class="r-status ${r.status}">${r.status === 'lobby' ? 'Waiting' : r.status === 'playing' ? 'In game' : 'Finished'}</span>
          <button class="btn${action === 'Join' ? ' primary' : ''}" data-join="${r.code}">${action}</button></div>`;
      }).join('') : '<div class="empty">No rooms open yet — create one and send the link to your friends!</div>';
    } catch {}
  }
  $('roomList').addEventListener('click', (e) => { const b = e.target.closest('button[data-join]'); if (b) joinCode(b.dataset.join); });
  loadRooms();
  setInterval(loadRooms, 4000);

  // ---------- leaderboard ----------
  const myUid = () => { let u = store.get('arcade.uid'); if (!u) { u = 'u' + Math.random().toString(36).slice(2, 12) + Date.now().toString(36).slice(-4); store.set('arcade.uid', u); } return u; };
  let lbPeriod = store.get('arcade.lbPeriod') || 'week', lbGame = 'all', lastRanks = {}, lastKey = '';
  const ago = (t) => { const s = Math.max(1, Math.round((Date.now() - t) / 1000)); return s < 60 ? s + 's ago' : s < 3600 ? Math.round(s / 60) + 'm ago' : s < 86400 ? Math.round(s / 3600) + 'h ago' : Math.round(s / 86400) + 'd ago'; };
  $('lbGames').innerHTML = [{ id: 'all', icon: '🌊', name: 'All games' }, ...C.GAMES.filter((g) => g.ready)].map((g) => `<button data-g="${g.id}" class="${g.id === lbGame ? 'on' : ''}">${g.icon} ${esc(g.name)}</button>`).join('');
  $('lbGames').addEventListener('click', (e) => { const b = e.target.closest('[data-g]'); if (!b) return; lbGame = b.dataset.g; $('lbGames').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b)); lastRanks = {}; loadBoard(); });
  const paintPeriod = () => $('lbPeriod').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.p === lbPeriod));
  paintPeriod();
  $('lbPeriod').addEventListener('click', (e) => { const b = e.target.closest('[data-p]'); if (!b) return; lbPeriod = b.dataset.p; store.set('arcade.lbPeriod', lbPeriod); paintPeriod(); lastRanks = {}; loadBoard(); });

  async function loadBoard() {
    let b;
    try { b = await (await fetch(`/api/leaderboard?period=${lbPeriod}&game=${lbGame}&uid=${myUid()}`)).json(); } catch { return; }
    const me = myUid(), key = lbPeriod + lbGame;
    const fresh = key === lastKey;
    lastKey = key;
    const rows = b.rows || [];
    const medal = ['#ffd166', '#c8d7f0', '#cd8a4f'];
    const top = [rows[1], rows[0], rows[2]];
    $('lbPodium').innerHTML = rows.length ? top.map((r, i) => {
      if (!r) return '<div class="pod"></div>';
      const place = [2, 1, 3][i];
      return `<div class="pod p${place}" style="--mc:${medal[place - 1]}"><div class="av">${place === 1 ? '<span class="crown">👑</span>' : ''}${r.avatar || '🐠'}</div><div class="nm">${esc(r.name)}${r.uid === me ? ' (you)' : ''}</div><div class="lvl-chip">Lv ${r.level || 1}</div><div class="pts">${r.points} pts</div><div class="step">${place}</div></div>`;
    }).join('') : '';
    const rest = rows.slice(3);
    $('lbList').innerHTML = !rows.length
      ? `<div class="lb-empty">No ranked games ${lbPeriod === 'week' ? 'this week' : 'yet'}${lbGame !== 'all' ? ' for this game' : ''}. Play a game with at least one friend to get on the board!</div>`
      : rest.map((r) => {
        const prev = lastRanks[r.uid];
        const mv = fresh && prev && prev !== r.rank ? (prev > r.rank ? `<span class="mv up">▲${prev - r.rank}</span>` : `<span class="mv down">▼${r.rank - prev}</span>`) : '';
        const flash = fresh && prev && prev !== r.rank ? ' flash' : '';
        return `<li class="lb-row${r.uid === me ? ' me' : ''}${flash}"><span class="rk">${r.rank}</span><span class="av">${r.avatar || '🐠'}</span><span class="nm">${esc(r.name)}${r.uid === me ? ' (you)' : ''}<span class="lvl-chip">Lv ${r.level || 1}</span>${mv}</span><span class="st">${r.wins} win${r.wins === 1 ? '' : 's'}</span><span class="st">${r.played} played</span><span class="pts">${r.points}</span></li>`;
      }).join('');
    // podium movement → toast
    if (fresh && rows[0] && lastRanks[rows[0].uid] && lastRanks[rows[0].uid] !== 1) toastTop(rows[0]);
    lastRanks = Object.fromEntries((b.rows || []).map((r) => [r.uid, r.rank]));
    const mine = b.me;
    $('lbMe').classList.toggle('hidden', !mine || mine.rank <= (b.rows || []).length);
    if (mine) $('lbMe').textContent = `You're #${mine.rank} with ${mine.points} pts (${mine.wins} wins, ${mine.played} played)`;
    loadReef();
    $('lbStore').textContent = b.storage === 'file' ? '(Scores currently reset when the server restarts.)' : '';
    const byId = Object.fromEntries(C.GAMES.map((g) => [g.id, g]));
    $('lbRecent').innerHTML = (b.recent || []).length ? b.recent.map((r) => {
      const g = byId[r.game] || { icon: '🎮', name: r.game };
      return `<li><div class="rh"><span>${g.icon} ${esc(g.name)}${r.label ? ' · ' + esc(r.label) : ''}</span><span class="ago">${ago(r.t)}</span></div><div class="chips">${r.players.map((p) => `<span class="${p.won ? 'w' : ''}">${p.avatar || ''} ${esc(p.name)} +${p.pts}</span>`).join('')}</div></li>`;
    }).join('') : '<li>No results yet.</li>';
  }
  // ---------- Your Reef: level, shells, streak, daily tides, Reef Cup ----------
  const dur = (ms) => { const m = Math.max(1, Math.round(ms / 60000)), d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), mm = m % 60; return d ? `${d}d ${h}h` : h ? `${h}h ${mm}m` : `${mm}m`; };
  let lastLevel = null;
  async function loadReef() {
    let v, cup;
    try { [v, cup] = await Promise.all([fetch('/api/progress?uid=' + encodeURIComponent(myUid())).then((r) => r.json()), fetch('/api/cup').then((r) => r.json())]); } catch { return; }
    if (v.error) return;
    $('reefGuest').classList.toggle('hidden', !!account);
    $('lvBadge').textContent = v.level;
    if (lastLevel !== null && v.level > lastLevel) { $('lvBadge').classList.remove('pop'); void $('lvBadge').offsetWidth; $('lvBadge').classList.add('pop'); }
    lastLevel = v.level;
    $('lvTitle').textContent = v.title;
    $('lvNext').textContent = v.to ? `${(v.to - v.xp).toLocaleString()} XP to level ${v.level + 1}` : 'Max level — a true legend!';
    $('xpFill').style.width = (v.to ? Math.min(100, ((v.xp - v.from) / (v.to - v.from)) * 100) : 100) + '%';
    $('shellCount').textContent = v.shells.toLocaleString();
    $('streakN').textContent = v.streak;
    $('streakLbl').textContent = v.streak === 1 ? 'day streak' : 'day streak';
    $('streakBox').classList.toggle('cold', !v.playedToday);
    $('streakNote').textContent = v.playedToday
      ? `Streak safe for today ✓ · best ${v.bestStreak}`
      : v.streak ? `Play a match today to keep it going!${v.skipDayFree ? ' (1 free skip day left this week)' : ''}` : 'Play a match today to start a streak — bonus Shells every day you return.';
    $('tidesReset').textContent = 'New tides in ' + dur(v.resetsIn);
    const games = Object.fromEntries(C.GAMES.map((g) => [g.id, g]));
    $('missionList').innerHTML = v.missions.map((m) => `<li class="mission${m.done ? ' done' : ''}"><div class="m-top"><span>${m.done ? '✅ ' : ''}${esc(m.text)}</span><span class="m-rew">${m.done ? 'Done!' : '+' + m.reward + ' 🐚'}</span></div>
      <div class="m-bar"><i style="width:${(m.progress / m.target) * 100}%"></i></div>
      ${m.game && !m.done && games[m.game] ? `<div class="m-go"><a href="#" data-create="${m.game}">${games[m.game].icon} Start a ${esc(games[m.game].name)} room →</a></div>` : ''}</li>`).join('');
    const doneN = v.missions.filter((m) => m.done).length;
    $('tidesBonus').textContent = v.allBonus.claimed ? `🌊 All tides cleared — +${v.allBonus.reward} bonus collected!` : `${doneN}/3 done · clear all three for +${v.allBonus.reward} 🐚 bonus`;
    $('tidesBonus').classList.toggle('got', v.allBonus.claimed);
    // Reef Cup
    const me = myUid(), medals = ['🏆', '🥈', '🥉'];
    $('cupEnds').textContent = 'Ends in ' + dur(cup.endsIn);
    $('cupLeaders').innerHTML = cup.leaders.length ? cup.leaders.map((r, i) => `<div class="cup-row${r.uid === me ? ' me' : ''}"><span class="md">${medals[i]}</span><span>${r.avatar || '🐠'}</span><span class="nm">${esc(r.name)}${r.uid === me ? ' (you)' : ''}</span><span class="pt">${r.points} pts</span></div>`).join('')
      : '<div class="cup-empty">No one has scored this week yet — the cup is wide open!</div>';
    $('cupLast').innerHTML = cup.champions.length ? `Last week's champion: <b>${cup.champions[0].avatar || ''} ${esc(cup.champions[0].name)}</b> (${cup.champions[0].points} pts)` : '';
    const c = v.cups || {}, total = (c[1] || 0) + (c[2] || 0) + (c[3] || 0);
    $('myTrophies').textContent = total ? `Your trophies: 🏆×${c[1] || 0}  🥈×${c[2] || 0}  🥉×${c[3] || 0}` : '';
  }
  $('missionList').addEventListener('click', (e) => { const a = e.target.closest('[data-create]'); if (!a) return; e.preventDefault(); needName(() => (location.href = `/games/${a.dataset.create}/?new=1`)); });
  $('reefSignIn').onclick = () => openProfile();
  setInterval(() => { if (!document.hidden) loadReef(); }, 60000);

  function toastTop(r) {
    const t = document.createElement('div');
    t.textContent = `👑 ${r.name} just took #1!`;
    Object.assign(t.style, { position: 'fixed', left: '50%', bottom: '24px', transform: 'translateX(-50%)', padding: '12px 20px', borderRadius: '14px', background: 'rgba(20,28,64,.96)', border: '1px solid #ffd166', fontWeight: 800, zIndex: 60 });
    document.body.appendChild(t); setTimeout(() => t.remove(), 3500);
  }
  loadBoard();
  // live updates: the server pushes an event whenever a match finishes; polling is the fallback
  let debounce;
  try {
    const es = new EventSource('/api/live');
    es.onmessage = () => { clearTimeout(debounce); debounce = setTimeout(loadBoard, 300); };
  } catch {}
  setInterval(loadBoard, 30000);
  setInterval(() => document.querySelectorAll('#lbRecent .ago').length && loadBoard(), 60000);
})();
