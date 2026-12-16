// Reef Tycoon rules — an original reef-themed property game. Shared by server and browser.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.TycoonRules = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const MAX_SEATS = 6;
  const START_CASH = 1500;
  const PAYDAY = 200;
  const SHARK_TOLL = 100;
  const TURN_SECONDS = 30;
  const ROUND_OPTIONS = [10, 20, 30];
  const STEP_MS = 150;
  const LEVELS = ['', 'Hut', 'Villa', 'Resort'];
  const RENT_MULT = [1, 4, 10, 18]; // by upgrade level (applied to base rent, ×2 base for a full set)

  const GROUPS = [
    { name: 'Shallows', color: '#c9a27a' }, { name: 'Sandbar', color: '#7fd3ff' }, { name: 'Coral Garden', color: '#ff8fb8' },
    { name: 'Turtle Bay', color: '#ffa94d' }, { name: 'Marina', color: '#ff6b6b' }, { name: 'Deep Reef', color: '#ffd43b' }, { name: 'Lagoon Isle', color: '#5c7cfa' },
  ];
  const P = (name, icon, group, price) => ({ kind: 'prop', name, icon, group, price, rent: Math.round(price * 0.12), upgrade: Math.round(price / 2) });
  const SPACES = [
    { kind: 'payday', name: 'Payday Dock', icon: '💰' },
    P('Kelp Shack', '🌿', 0, 60), { kind: 'card', name: 'Tide Card', icon: '🌊' }, P('Sandy Hut', '🏖️', 0, 70),
    { kind: 'toll', name: 'Shark Toll', icon: '🦈' }, P('Starfish Lane', '⭐', 1, 100),
    { kind: 'wreck', name: 'Shipwreck', icon: '⚓' },
    P('Clam Corner', '🦪', 1, 110), P('Coral Court', '🪸', 2, 140), { kind: 'card', name: 'Tide Card', icon: '🌊' }, P('Clownfish Row', '🐠', 2, 150), P('Anemone Arcade', '🎡', 2, 160),
    { kind: 'lagoon', name: 'Lazy Lagoon', icon: '🛟' },
    P('Turtle Beach', '🐢', 3, 180), { kind: 'card', name: 'Tide Card', icon: '🌊' }, P('Dolphin Docks', '🐬', 3, 200), P('Manta Marina', '🛥️', 4, 220), P('Pearl Plaza', '💎', 4, 240),
    { kind: 'whirl', name: 'Whirlpool', icon: '🌀' },
    P('Coral Castle', '🏰', 5, 260), { kind: 'card', name: 'Tide Card', icon: '🌊' }, P('Kraken Keep', '🐙', 5, 280), P('Sunset Pier', '🌅', 6, 320), P('Golden Isle Resort', '🏝️', 6, 400),
  ];
  const WRECK = SPACES.findIndex((s) => s.kind === 'wreck');
  const groupMembers = (g) => SPACES.map((s, i) => (s.kind === 'prop' && s.group === g ? i : -1)).filter((i) => i >= 0);

  const CARDS = [
    { text: 'A treasure chest washes ashore! Collect $150.', cash: 150 },
    { text: 'You win the sandcastle contest. Collect $100.', cash: 100 },
    { text: 'Tourists love your snorkel tours. Collect $50.', cash: 50 },
    { text: 'Your boat springs a leak. Pay $80.', cash: -80 },
    { text: 'Jellyfish sting! Doctor fee: pay $50.', cash: -50 },
    { text: 'A seagull steals your lunch money. Pay $30.', cash: -30 },
    { text: 'Ride the current to Payday Dock!', moveTo: 0 },
    { text: 'A dolphin gives you a lift — move ahead 3 spaces.', move: 3 },
    { text: 'Choppy waters push you back 3 spaces.', move: -3 },
    { text: 'Caught in a whirlpool! Wash up at the Shipwreck and lose a turn.', whirl: true },
    { text: "It's your birthday on the reef! Collect $25 from every player.", each: 25 },
    { text: 'You throw a beach party. Pay every player $25.', each: -25 },
    { text: 'Storm damage! Pay $25 for each Hut, Villa or Resort you own.', perLevel: 25 },
    { text: 'A kind crab fixes up your place: free upgrade on your cheapest full-set property!', freeUpgrade: true },
  ];

  // rent owed for landing on space i (props: {i: {owner, level}})
  function rentFor(i, props) {
    const s = SPACES[i], st = props[i];
    if (!st || st.owner == null) return 0;
    const full = groupMembers(s.group).every((j) => props[j] && props[j].owner === st.owner);
    return s.rent * (full ? 2 : 1) * RENT_MULT[st.level || 0];
  }
  const ownsSet = (g, pid, props) => groupMembers(g).every((j) => props[j] && props[j].owner === pid);
  function netWorth(p, props) {
    let w = p.cash;
    for (const [i, st] of Object.entries(props)) if (st.owner === p.id) w += SPACES[i].price + (st.level || 0) * SPACES[i].upgrade;
    return w;
  }

  return { MAX_SEATS, START_CASH, PAYDAY, SHARK_TOLL, TURN_SECONDS, ROUND_OPTIONS, STEP_MS, LEVELS, RENT_MULT, GROUPS, SPACES, WRECK, CARDS, groupMembers, rentFor, ownsSet, netWorth };
});
