/* Tidepool Arcade client kit — shared by game pages: identity, connect/rejoin, toasts, sounds, confetti. */
(() => {
  'use strict';
  const store = {
    get(k, s = localStorage) { try { return s.getItem(k); } catch { return null; } },
    set(k, v, s = localStorage) { try { s.setItem(k, v); } catch {} },
  };
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const myName = () => store.get('arcade.tabname', sessionStorage) || store.get('arcade.name') || '';
  const myAvatar = () => store.get('arcade.avatar') || '';
  // permanent per-browser player ID for the leaderboard (a tab can override it for testing)
  const myUid = () => { let u = store.get('arcade.tabuid', sessionStorage) || store.get('arcade.uid'); if (!u) { u = 'u' + Math.random().toString(36).slice(2, 12) + Date.now().toString(36).slice(-4); store.set('arcade.uid', u); } return u; };

  // ---------- toast ----------
  let toastEl, toastT;
  function toast(m, err) {
    if (!toastEl) { toastEl = document.createElement('div'); toastEl.className = 'kit-toast'; document.body.appendChild(toastEl); }
    toastEl.textContent = m; toastEl.className = 'kit-toast show' + (err ? ' err' : '');
    clearTimeout(toastT); toastT = setTimeout(() => (toastEl.className = 'kit-toast'), 2600);
  }

  // ---------- confetti ----------
  let cv;
  function confetti(n = 160, cols = ['#ffd166', '#ff7a6b', '#5ef0e0', '#ff6bb5', '#fff']) {
    if (!cv) { cv = document.createElement('canvas'); cv.className = 'kit-confetti'; document.body.appendChild(cv); }
    const ctx = cv.getContext('2d'); cv.width = innerWidth; cv.height = innerHeight;
    const ps = Array.from({ length: n }, () => ({ x: innerWidth / 2 + (Math.random() - .5) * 240, y: innerHeight * .42, vx: (Math.random() - .5) * 18, vy: -Math.random() * 17 - 4, r: Math.random() * 6 + 3, c: cols[(Math.random() * cols.length) | 0], a: Math.random() * 6 }));
    let f = 0; (function step() { ctx.clearRect(0, 0, cv.width, cv.height); for (const p of ps) { p.vy += .4; p.x += p.vx; p.y += p.vy; p.a += .2; ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.a); ctx.fillStyle = p.c; ctx.fillRect(-p.r, -p.r / 2, p.r * 2, p.r); ctx.restore(); } if (++f < 160) requestAnimationFrame(step); else ctx.clearRect(0, 0, cv.width, cv.height); })();
  }

  // ---------- sound ----------
  let actx = null, muted = store.get('arcade.muted') === '1';
  const ac = () => (actx = actx || new (window.AudioContext || window.webkitAudioContext)());
  function tone(f, d = 0.1, type = 'sine', v = 0.1, w = 0) {
    if (muted) return;
    try { const a = ac(), t = a.currentTime + w, o = a.createOscillator(), g = a.createGain(); o.type = type; o.frequency.setValueAtTime(f, t); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + d); o.connect(g).connect(a.destination); o.start(t); o.stop(t + d + 0.02); } catch {}
  }
  function noise(d = 0.06, hp = 1200, v = 0.3, w = 0) {
    if (muted) return;
    try { const a = ac(), len = Math.max(1, d * a.sampleRate), buf = a.createBuffer(1, len, a.sampleRate), ch = buf.getChannelData(0); for (let i = 0; i < len; i++) ch[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3); const src = a.createBufferSource(), g = a.createGain(), f = a.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = hp; g.gain.value = v; src.buffer = buf; src.connect(f).connect(g).connect(a.destination); src.start(a.currentTime + w); } catch {}
  }
  const chord = (fs, d, type = 'triangle', v = 0.08, gap = 0.06) => fs.forEach((f, i) => tone(f, d, type, v, i * gap));
  function muteButton(btn) {
    const paint = () => (btn.textContent = muted ? '🔇' : '🔊');
    paint(); btn.onclick = () => { muted = !muted; store.set('arcade.muted', muted ? '1' : '0'); paint(); };
  }

  // ---------- connection ----------
  function start({ game, onMessage, onJoined }) {
    let pid = store.get(game + '.pid', sessionStorage);
    if (!pid) { pid = 'p' + Math.random().toString(36).slice(2, 12); store.set(game + '.pid', pid, sessionStorage); }
    let ws = null, joinMsg = null, retry = 0, code = null;
    const params = new URLSearchParams(location.search);
    const urlRoom = (params.get('room') || '').toUpperCase();

    function connect(msg) {
      const tok = store.get('arcade.token'); if (tok) msg.token = tok;
      joinMsg = msg;
      if (ws) { ws.onclose = null; ws.close(); }
      ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws/' + game);
      ws.onopen = () => { retry = 0; ws.send(JSON.stringify(joinMsg)); };
      ws.onmessage = (e) => {
        const m = JSON.parse(e.data);
        if (m.type === 'joined') { code = m.code; store.set(game + '.room', m.code, sessionStorage); history.replaceState(null, '', '?room=' + m.code); hideLanding(); if (onJoined) onJoined(m); }
        else if (m.type === 'error' && m.fatal) { store.set(game + '.room', '', sessionStorage); code = null; toast(m.msg, true); showLanding(); return; }
        else if (m.type === 'toast') toast(m.msg);
        onMessage(m);
      };
      ws.onclose = () => { if (!code) return; toast('Connection lost — reconnecting…', true); setTimeout(() => connect({ type: 'join', code, name: myName() || 'Player', pid, avatar: myAvatar(), uid: myUid() }), Math.min(5000, 500 * ++retry)); };
    }
    const send = (m) => ws && ws.readyState === 1 && ws.send(JSON.stringify(m));

    // fallback landing if there is no arcade profile yet
    let land;
    function showLanding() {
      if (!land) {
        land = document.createElement('div'); land.className = 'kit-land';
        land.innerHTML = `<div class="kit-land-card"><h2>Who's playing?</h2><input class="kl-name" maxlength="16" placeholder="Your name" /><button class="kl-create">Create a room</button><div class="kl-row"><input class="kl-code" maxlength="4" placeholder="CODE" /><button class="kl-join">Join</button></div><a href="/">← Back to Tidepool Arcade</a></div>`;
        document.body.appendChild(land);
        const nameOf = () => { const n = land.querySelector('.kl-name').value.trim(); if (!n) { toast('Type your name first', true); return null; } store.set('arcade.name', n); return n; };
        land.querySelector('.kl-create').onclick = () => { const n = nameOf(); if (n) connect({ type: 'create', name: n, pid, avatar: myAvatar(), uid: myUid() }); };
        land.querySelector('.kl-join').onclick = () => { const n = nameOf(); const c = land.querySelector('.kl-code').value.trim().toUpperCase(); if (n && c.length === 4) connect({ type: 'join', code: c, name: n, pid, avatar: myAvatar(), uid: myUid() }); };
      }
      land.querySelector('.kl-name').value = myName();
      if (urlRoom) land.querySelector('.kl-code').value = urlRoom;
      land.classList.remove('hidden');
    }
    function hideLanding() { if (land) land.classList.add('hidden'); }

    const rejoin = store.get(game + '.room', sessionStorage);
    setTimeout(() => {
      if (rejoin && (!urlRoom || urlRoom === rejoin) && myName()) connect({ type: 'join', code: rejoin, name: myName(), pid, avatar: myAvatar(), uid: myUid() });
      else if (urlRoom && myName()) connect({ type: 'join', code: urlRoom, name: myName(), pid, avatar: myAvatar(), uid: myUid() });
      else if (params.get('new') && myName()) connect({ type: 'create', name: myName(), pid, avatar: myAvatar(), uid: myUid() });
      else showLanding();
    }, 0);

    async function copyLink() {
      const url = location.origin + location.pathname + '?room=' + code;
      try { await navigator.clipboard.writeText(url); toast('Invite link copied!'); } catch { toast(url); }
    }
    return { send, copyLink, get code() { return code; }, pid };
  }

  // ---------- rewards: Shells, missions, streak, level-ups after each match ----------
  // The server pushes a tiny "update" event whenever a match finishes; we then ask for news about *this* player.
  let newsSince = -1, rewardBox, rewardQ = [], rewardBusy = false;
  async function pullNews() {
    try {
      const r = await (await fetch(`/api/progress/news?uid=${encodeURIComponent(myUid())}&since=${newsSince}`)).json();
      const first = newsSince < 0;
      newsSince = r.latest;
      if (!first) for (const n of r.news || []) { rewardQ.push(n); }
      showNextReward();
    } catch {}
  }
  function showNextReward() {
    if (rewardBusy || !rewardQ.length) return;
    const n = rewardQ.shift(); rewardBusy = true;
    if (!rewardBox) { rewardBox = document.createElement('div'); rewardBox.className = 'kit-reward'; document.body.appendChild(rewardBox); }
    let head, lines = n.lines || [];
    if (n.kind === 'cup') { head = `${['', '🏆', '🥈', '🥉'][n.place]} Reef Cup — you finished #${n.place} last week!`; lines = [`+${n.shells} 🐚 trophy reward`]; }
    else head = `+${n.shells} 🐚 Shells`;
    if (n.levelUp) lines = [`⬆️ Level ${n.levelUp} — ${n.title}!`, ...lines];
    rewardBox.innerHTML = `<div class="kr-head">${esc(head)}</div>${lines.map((l) => `<div class="kr-line">${esc(l)}</div>`).join('')}<a class="kr-link" href="/#reef" target="_blank" rel="noopener">See your missions →</a>`;
    rewardBox.className = 'kit-reward show' + (n.levelUp || n.kind === 'cup' ? ' big' : '');
    if (n.levelUp || n.kind === 'cup') { confetti(200); chord([523, 659, 784, 1047], 0.35); } else chord([784, 988], 0.18, 'sine', 0.06);
    setTimeout(() => { rewardBox.className = 'kit-reward'; setTimeout(() => { rewardBusy = false; showNextReward(); }, 350); }, n.levelUp || lines.length > 1 ? 5200 : 3400);
  }
  if (location.pathname.startsWith('/games/')) {
    pullNews();
    try { const es = new EventSource('/api/live'); let t; es.onmessage = () => { clearTimeout(t); t = setTimeout(pullNews, 400); }; } catch {}
  }

  // shared kit styles (toast, confetti, landing)
  const css = document.createElement('style');
  css.textContent = `
  .kit-toast{position:fixed;left:50%;bottom:26px;transform:translate(-50%,30px);opacity:0;z-index:90;background:rgba(20,16,40,.96);color:#fff;border:1px solid rgba(255,255,255,.18);padding:12px 20px;border-radius:14px;font-weight:800;font-family:Nunito,system-ui,sans-serif;transition:opacity .25s,transform .25s;pointer-events:none;max-width:calc(100% - 32px);text-align:center}
  .kit-toast.show{opacity:1;transform:translate(-50%,0)} .kit-toast.err{border-color:rgba(255,120,110,.7);color:#ffd0cb}
  .kit-reward{position:fixed;right:16px;top:16px;z-index:92;max-width:min(340px,calc(100% - 32px));background:linear-gradient(160deg,rgba(24,40,92,.97),rgba(40,18,70,.97));color:#fff;border:1px solid rgba(255,209,102,.6);border-radius:16px;padding:12px 16px;font-family:Nunito,system-ui,sans-serif;box-shadow:0 12px 40px rgba(0,0,0,.45);transform:translateY(-20px);opacity:0;pointer-events:none;transition:opacity .3s,transform .3s}
  .kit-reward.show{opacity:1;transform:none;pointer-events:auto} .kit-reward.big{border-color:#ffd166;box-shadow:0 0 0 3px rgba(255,209,102,.25),0 12px 40px rgba(0,0,0,.5)}
  .kit-reward .kr-head{font-family:Fredoka,sans-serif;font-weight:700;font-size:20px;color:#ffd166}
  .kit-reward .kr-line{font-weight:700;font-size:14px;margin-top:4px}
  .kit-reward .kr-link{display:inline-block;margin-top:8px;color:#5ef0e0;font-weight:800;font-size:13px;text-decoration:none}
  .kit-confetti{position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:95}
  .kit-land{position:fixed;inset:0;z-index:80;display:grid;place-items:center;background:rgba(5,5,18,.85);padding:16px}
  .kit-land.hidden{display:none}
  .kit-land-card{width:min(380px,100%);display:flex;flex-direction:column;gap:12px;padding:26px;border-radius:20px;background:#181433;border:1px solid rgba(255,255,255,.15);color:#fff;font-family:Nunito,system-ui,sans-serif;text-align:center}
  .kit-land-card h2{margin:0;font-family:Fredoka,sans-serif}
  .kit-land-card input{background:rgba(0,0,0,.3);border:1px solid rgba(255,255,255,.2);color:#fff;border-radius:12px;padding:12px;font-size:16px}
  .kit-land-card button{border:0;border-radius:12px;padding:12px;font-weight:800;font-size:15px;cursor:pointer;background:linear-gradient(180deg,#ffe08a,#ffb347);color:#4a2600}
  .kit-land-card .kl-row{display:flex;gap:8px}.kit-land-card .kl-row input{flex:1;min-width:0;text-transform:uppercase;letter-spacing:.3em;text-align:center}
  .kit-land-card a{color:#5ef0e0;font-weight:800;text-decoration:none}`;
  document.head.appendChild(css);

  window.ArcadeKit = { store, esc, toast, confetti, tone, noise, chord, muteButton, start, myName, myAvatar, get muted() { return muted; } };
})();
