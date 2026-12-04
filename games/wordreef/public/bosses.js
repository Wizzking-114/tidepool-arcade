/* Wordreef boss art — all drawn in code (original designs). window.BossArt[kind](uid) -> SVG string */
(() => {
  'use strict';
  const puffer = (u) => `
<svg viewBox="0 0 120 120" class="boss-svg">
  <defs>
    <radialGradient id="pb${u}" cx="40%" cy="35%" r="70%"><stop offset="0" stop-color="#fff3a8"/><stop offset=".55" stop-color="#ffc23d"/><stop offset="1" stop-color="#e07a12"/></radialGradient>
    <radialGradient id="pbelly${u}" cx="50%" cy="70%" r="50%"><stop offset="0" stop-color="#fffbe6"/><stop offset="1" stop-color="#ffe9a0" stop-opacity="0"/></radialGradient>
  </defs>
  <g class="b-body">
    <g fill="#c8640c">${Array.from({ length: 16 }, (_, i) => { const a = (i / 16) * Math.PI * 2; const x = 60 + Math.cos(a) * 40, y = 62 + Math.sin(a) * 38; const x2 = 60 + Math.cos(a) * 54, y2 = 62 + Math.sin(a) * 52; const px = Math.cos(a + Math.PI / 2) * 5, py = Math.sin(a + Math.PI / 2) * 5; return `<path d="M${(x + px).toFixed(1)} ${(y + py).toFixed(1)} L${x2.toFixed(1)} ${y2.toFixed(1)} L${(x - px).toFixed(1)} ${(y - py).toFixed(1)}Z"/>`; }).join('')}</g>
    <path d="M100 62 L116 50 L112 62 L116 74Z" fill="#ffb347" stroke="#c8640c" stroke-width="2"/>
    <ellipse cx="60" cy="62" rx="42" ry="40" fill="url(#pb${u})" stroke="#b5560a" stroke-width="2.5"/>
    <ellipse cx="60" cy="78" rx="30" ry="18" fill="url(#pbelly${u})"/>
    <g fill="#e8921f" opacity=".6"><circle cx="38" cy="45" r="3"/><circle cx="50" cy="36" r="2.5"/><circle cx="74" cy="38" r="3"/><circle cx="84" cy="50" r="2.5"/></g>
    <path d="M34 22 L42 8 L50 20 L60 4 L70 20 L78 8 L86 22 Z" fill="#ffd166" stroke="#a36a00" stroke-width="2" stroke-linejoin="round"/>
    <circle cx="60" cy="12" r="3" fill="#ff5d73"/>
    <g class="b-eyes">
      <ellipse cx="44" cy="56" rx="11" ry="12" fill="#fff" stroke="#7a3d06" stroke-width="2"/><ellipse cx="76" cy="56" rx="11" ry="12" fill="#fff" stroke="#7a3d06" stroke-width="2"/>
      <circle cx="46" cy="59" r="5.5" fill="#1d0f04"/><circle cx="74" cy="59" r="5.5" fill="#1d0f04"/>
      <circle cx="48" cy="57" r="1.8" fill="#fff"/><circle cx="76" cy="57" r="1.8" fill="#fff"/>
    </g>
    <path d="M31 42 L54 49" stroke="#5a2a03" stroke-width="5" stroke-linecap="round"/><path d="M89 42 L66 49" stroke="#5a2a03" stroke-width="5" stroke-linecap="round"/>
    <ellipse cx="60" cy="82" rx="9" ry="6" fill="#7a1f2b"/><ellipse cx="60" cy="84" rx="5" ry="2.5" fill="#ff8fa3"/>
  </g>
</svg>`;

  const kraken = (u) => {
    const tent = (d, w) => `<path d="${d}" fill="none" stroke="url(#kt${u})" stroke-width="${w}" stroke-linecap="round"/>`;
    return `
<svg viewBox="0 0 120 120" class="boss-svg">
  <defs>
    <radialGradient id="kh${u}" cx="45%" cy="30%" r="75%"><stop offset="0" stop-color="#d9b8ff"/><stop offset=".5" stop-color="#8b5cf6"/><stop offset="1" stop-color="#3b1d66"/></radialGradient>
    <linearGradient id="kt${u}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7c4ddb"/><stop offset="1" stop-color="#4a2394"/></linearGradient>
    <radialGradient id="ke${u}" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="#fff59d"/><stop offset="1" stop-color="#ffb300"/></radialGradient>
  </defs>
  <g class="b-tent">
    ${tent('M34 70 Q14 86 22 104 Q28 114 18 116', 9)}
    ${tent('M46 76 Q36 98 46 110 Q52 116 44 118', 9)}
    ${tent('M74 76 Q84 98 74 110 Q68 116 76 118', 9)}
    ${tent('M86 70 Q106 86 98 104 Q92 114 102 116', 9)}
    ${tent('M28 62 Q4 62 6 84 Q8 96 0 98', 7)}
    ${tent('M92 62 Q116 62 114 84 Q112 96 120 98', 7)}
    <g fill="#e9d5ff" opacity=".75"><circle cx="20" cy="96" r="2"/><circle cx="24" cy="104" r="1.8"/><circle cx="44" cy="100" r="2"/><circle cx="76" cy="100" r="2"/><circle cx="96" cy="96" r="2"/><circle cx="100" cy="104" r="1.8"/></g>
  </g>
  <g class="b-body">
    <path d="M60 6 C88 6 98 34 96 56 C94 74 80 82 60 82 C40 82 26 74 24 56 C22 34 32 6 60 6Z" fill="url(#kh${u})" stroke="#2a1150" stroke-width="2.5"/>
    <g fill="#c4a1ff" opacity=".45"><circle cx="46" cy="22" r="4"/><circle cx="72" cy="18" r="3"/><circle cx="80" cy="34" r="3.5"/><circle cx="40" cy="36" r="2.5"/></g>
    <g class="b-eyes">
      <ellipse cx="45" cy="54" rx="11" ry="10" fill="url(#ke${u})" stroke="#2a1150" stroke-width="2"/>
      <ellipse cx="75" cy="54" rx="11" ry="10" fill="url(#ke${u})" stroke="#2a1150" stroke-width="2"/>
      <rect x="43" y="46" width="4" height="16" rx="2" fill="#1a0b2e"/><rect x="73" y="46" width="4" height="16" rx="2" fill="#1a0b2e"/>
    </g>
    <path d="M32 44 Q44 38 56 46" stroke="#2a1150" stroke-width="4" fill="none" stroke-linecap="round"/>
    <path d="M88 44 Q76 38 64 46" stroke="#2a1150" stroke-width="4" fill="none" stroke-linecap="round"/>
    <path d="M52 70 Q60 76 68 70" stroke="#2a1150" stroke-width="3" fill="none" stroke-linecap="round"/>
  </g>
</svg>`;
  };

  const leviathan = (u) => `
<svg viewBox="0 0 120 120" class="boss-svg">
  <defs>
    <linearGradient id="ls${u}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7af0d8"/><stop offset=".5" stop-color="#169c8a"/><stop offset="1" stop-color="#05403f"/></linearGradient>
    <radialGradient id="le${u}" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="#ffffff"/><stop offset=".4" stop-color="#ff5d73"/><stop offset="1" stop-color="#8a0020"/></radialGradient>
  </defs>
  <g class="b-tent">
    <path d="M18 120 C10 96 30 86 24 70 C20 58 30 50 40 54" fill="none" stroke="url(#ls${u})" stroke-width="16" stroke-linecap="round"/>
    <g fill="#0b5a54">${[0, 1, 2, 3].map((i) => `<path d="M${14 + i * 3} ${108 - i * 13} l-10 -4 l8 -6z"/>`).join('')}</g>
  </g>
  <g class="b-body">
    <path d="M40 30 L30 4 L50 24 Z" fill="#0b5a54" stroke="#04302e" stroke-width="2"/>
    <path d="M58 22 L60 0 L70 22 Z" fill="#0b5a54" stroke="#04302e" stroke-width="2"/>
    <path d="M76 28 L92 8 L84 32 Z" fill="#0b5a54" stroke="#04302e" stroke-width="2"/>
    <path d="M30 60 C26 34 52 18 78 24 C100 30 116 50 112 66 C110 76 98 80 86 78 L60 76 C46 76 34 72 30 60Z" fill="url(#ls${u})" stroke="#04302e" stroke-width="2.5"/>
    <path d="M60 76 L112 66 C112 84 96 96 74 94 C62 93 56 86 60 76Z" fill="#0f6f66" stroke="#04302e" stroke-width="2.5"/>
    <g fill="#f4fff9" stroke="#04302e" stroke-width="1">${[0, 1, 2, 3, 4].map((i) => `<path d="M${66 + i * 9} ${75 - i * 2} l4 9 l4 -10z"/>`).join('')}${[0, 1, 2, 3].map((i) => `<path d="M${70 + i * 9} ${88 - i * 1.5} l4 -8 l4 7z"/>`).join('')}</g>
    <g fill="#9ff5e4" opacity=".35"><circle cx="50" cy="42" r="3"/><circle cx="62" cy="36" r="2.5"/><circle cx="44" cy="56" r="2.5"/><circle cx="56" cy="50" r="2"/></g>
    <g class="b-eyes"><path d="M72 46 Q84 38 96 48 Q84 54 72 46Z" fill="url(#le${u})" stroke="#04302e" stroke-width="2"/><ellipse cx="85" cy="47" rx="2" ry="5" fill="#1a0006"/></g>
    <path d="M68 40 L98 40" stroke="#04302e" stroke-width="4" stroke-linecap="round" transform="rotate(10 83 40)"/>
    <circle cx="106" cy="60" r="1.8" fill="#04302e"/>
  </g>
</svg>`;

  window.BossArt = { puffer, kraken, leviathan };
})();
