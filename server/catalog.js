// The arcade's game list and shared profile avatars. Loaded by the server and by the hub page.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Catalog = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const GAMES = [
    { id: 'wordreef', name: 'Wordreef', icon: '🐚', tagline: 'Lay letter shells, grow words, battle sea monsters.', players: '1–8', ready: true, accent: ['#2ec4b6', '#0b3d6b'] },
    { id: 'bigtwo', name: 'Big Two', icon: '🃏', tagline: 'Shed your cards first. 3♦ starts, 2♠ rules.', players: '2–4', ready: true, accent: ['#ff7a6b', '#4a1030'] },
    { id: 'shark', name: "Who's the Shark?", icon: '🦈', tagline: 'Secret sharks hunt by night — argue, accuse and vote them out by day.', players: '4–12', ready: true, accent: ['#e0303f', '#0a1a33'] },
    { id: 'doodle', name: 'Doodle Reef', icon: '🎨', tagline: 'One draws, everyone guesses — fastest guess scores most. Add your own words!', players: '2–12', ready: true, accent: ['#ff7a6b', '#123a5c'] },
    { id: 'splash', name: 'Splash!', icon: '💦', tagline: 'Match colours, sting rivals, swap hands — shout SPLASH on your last card!', players: '2–6', ready: true, accent: ['#3fa1f5', '#0b2a5c'] },
    { id: 'coraldrop', name: 'Coral Drop', icon: '💎', tagline: 'Falling sea gems — pop groups of 4, chain combos, bury rivals in sand.', players: '1–6', ready: true, accent: ['#b79bff', '#2a1060'] },
    { id: 'snakes', name: 'Snakes & Ladders', icon: '🐍', tagline: 'Roll, climb ladders, dodge snakes — a fresh board every game.', players: '2–6', ready: true, accent: ['#8ff0a4', '#0f3d2e'] },
    { id: 'tycoon', name: 'Reef Tycoon', icon: '🏝️', tagline: 'Buy reef property, charge rent, build resorts — bankrupt your friends.', players: '2–6', ready: true, accent: ['#ffd43b', '#3a2a00'] },
    { id: 'bingo', name: 'Reef Bingo', icon: '🎱', tagline: 'Daub fast, shout first. Big-group party bingo.', players: '1–30', ready: true, accent: ['#f6c453', '#4a2d00'] },
  ];
  const AVATARS = ['🐠', '🐙', '🐢', '🦀', '🐡', '🦑', '🐬', '🦞', '🦈', '🐳', '🦭', '🪼', '🐧', '🦦', '🐸', '🦄'];
  return { GAMES, AVATARS };
});
