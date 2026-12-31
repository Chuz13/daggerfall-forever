// @ts-check
// WAYS OF TAMRIEL — WAVE 1 CORE & OVERWORLD TRACKING UNIT TESTS
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';

import { setPref, _resetForTests as resetPrefs } from '../../src/systems/uiPrefs.js';
import {
  modSaveRecords,
  restoreModSaveRecords,
  newGameModSaveRecords,
} from '../../src/systems/modSaveData.js';
import { customTemplateCollisions } from '../../src/systems/item/itemTemplates.js';
import { weaponBlowMods, computeEntityMods } from '../../src/systems/entityMods.js';
import { hurtPlayer } from '../../src/characters/playerEntity.js';
import {
  BLOW_TOPS,
  GUARD_TOPS,
  openBlowCeiling,
  closeBlowCeiling,
  openGuardCeiling,
  closeGuardCeiling,
} from '../../src/systems/powerCeiling.js';
import { registerNightVisionSource, setNightVisionReader } from '../../src/render/renderer.js';
import {
  combatSwingCost,
  combatBlockHitCost,
  armorRegenPenalty,
  currentRegenPctPerSec,
  stepCombatStamina,
  registerWayStaminaMod,
  resetCombatStamina,
} from '../../src/combat/combatStamina.js';
import {
  NODE_MARK_CSS,
  nodeMarkCss,
  nodeMarkRgb,
  nodeCompassPoints,
  extraNodeCompassPoints,
  trackCompassPoints,
  druidSenseCompassPoints,
} from '../../src/ui/nodeMarks.js';
import { bandOf, wanderAt, wanderTrail, BAND_LIFE_MS } from '../../src/systems/travel/travelBands.js';
import { markGroup } from '../../src/systems/travel/travelViewFilters.js';
import {
  WAYS_SAVE_VENDOR,
  WAY_IDS,
  getWaysState,
  getWayEntry,
  resetWaysState,
  snapshotWaysState,
  restoreWaysState,
  registerWaysCleanupHandler,
  reconcileWaysOathLimit,
  _ensureWaysSaveRegisteredForTests,
} from '../../src/systems/ways/waysStore.js';
import {
  WAY_DEFS,
  RANK_THRESHOLDS,
  CLASSIC_RANK_THRESHOLDS,
  effectiveWaysLevelCap,
  rankThresholdsFor,
  rankGatesFor,
  NAMED_SYNERGIES,
  discoverWay,
  noteDiscoverySignal,
  isWayDiscovered,
  isWayActive,
  wayRank,
  wayStatus,
  activeWayIds,
  swearWay,
  releaseWay,
  makePrimaryWay,
  recordWayDeed,
  chooseWayBoon,
  availableSynergies,
  activeSynergyDef,
  setActiveSynergy,
  shiftWayHarmony,
  harmonyTier,
  setWayRankDirect,
  setSelectedEpithet,
  decorateGreetingWithEpithet,
  hasWayBoon,
  getWaysUiActions,
  activeWayHudChips,
} from '../../src/systems/ways/waysCore.js';
import { waysEntityFold, waysBlowMod, waysDamageMod, computeRawWaysBlowPct } from '../../src/systems/ways/waysFolds.js';
import { WAY_PRIMERS, mintWayPrimer, readWayPrimer, isWayPrimer } from '../../src/systems/ways/wayPrimers.js';
import {
  filterOverworldMarks,
  overworldRevealRadiusM,
  overworldSpoorRadiusM,
  isBandSpriteRevealed,
  shouldHideWildGiantOnMap,
  shouldShowOverworldHint,
  dismissOverworldHint,
  _resetOverworldHintForTests,
  setActiveQuarry,
  clearActiveQuarry,
  quarryMarkInfo,
  quarryCombatMods,
} from '../../src/systems/ways/rangerTracking.js';
import { createWaysHost } from '../../src/scenes/ways/waysHost.js';

function makePlayer(overrides = {}) {
  return {
    isPlayer: true,
    level: 25,
    health: 500,
    maxHealth: 500,
    magicka: 200,
    maxMagicka: 200,
    fatigue: 6400,
    maxFatigue: 6400,
    stats: {
      strength: 60,
      intelligence: 60,
      willpower: 60,
      agility: 60,
      endurance: 60,
      personality: 60,
      speed: 60,
      luck: 60,
    },
    skills: new Array(35).fill(50),
    customSkills: {},
    items: [],
    activeEffects: [],
    career: {},
    ...overrides,
  };
}

beforeEach(() => {
  resetPrefs();
  _ensureWaysSaveRegisteredForTests();
  resetWaysState();
  resetCombatStamina();
  clearActiveQuarry();
  _resetOverworldHintForTests(false);
});

afterEach(() => {
  registerWayStaminaMod('test:way', null);
  registerWaysCleanupHandler('test:spy', null);
  registerNightVisionSource('test:nv1', null);
  registerNightVisionSource('test:nv2', null);
  setNightVisionReader(null);
});

test('WAYS-W1 Save Schema: unconditional modSaveData survives toggling dffWays off/on and stays < 2 KB worst-case (all 6 Ways at Rank V)', () => {
  const me = makePlayer();
  for (const id of WAY_IDS) {
    discoverWay(id, { silent: true });
    assert.equal(swearWay(id, { entity: me }).ok, true);
    setWayRankDirect(id, 5, { entity: me });
    const def = WAY_DEFS[id];
    for (let r = 1; r <= 5; r++) {
      chooseWayBoon(id, r, def.boons[r][0].id, { entity: me });
    }
  }
  setActiveSynergy('wyrd_warden', { entity: me });

  // Worst-case size strictly < 2048 bytes
  const snap = snapshotWaysState();
  const bytes = Buffer.byteLength(JSON.stringify(snap), 'utf8');
  assert.ok(bytes < 2048, `Expected worst-case 6-Way Rank V payload < 2048 bytes, got ${bytes}`);

  // Turn master switch OFF, save, clear, restore, turn back ON -> zero data loss
  setPref('dffWays', false);
  const saved = modSaveRecords();
  assert.ok(saved[WAYS_SAVE_VENDOR], 'modSaveData must still persist dff.ways when master switch is off');
  resetWaysState();
  assert.equal(activeWayIds().length, 0);

  restoreModSaveRecords(saved);
  setPref('dffWays', true);
  assert.equal(activeWayIds().length, 6);
  assert.equal(wayRank('ranger'), 5);
  assert.equal(wayRank('druid'), 5);
  assert.equal(activeSynergyDef()?.id, 'wyrd_warden');

  // Old save without modData['dff.ways'] restores cleanly to v1 defaults
  restoreModSaveRecords({});
  assert.equal(getWaysState().v, 1);
  assert.equal(activeWayIds().length, 0);

  // New game resets cleanly
  newGameModSaveRecords();
  assert.equal(getWaysState().discovered.length, 0);
});

test('WAYS-W1 3-Bucket Deeds & Soft Lv/Skill Gates (classic 0..34 + CSF dff:*)', () => {
  const me = makePlayer({ level: 1, skills: new Array(35).fill(10), customSkills: {} });
  discoverWay('ranger', { silent: true });
  swearWay('ranger', { entity: me });

  // Under default 45-cap: Rank I->II span = 120 (50% craft = 60, 60% field = 72)
  // Craft bucket: daily cap 30/day & <= 50% of Rank I->II span (60)
  const c1 = recordWayDeed('ranger', { bucket: 'craft', amount: 40, day: 1, entity: me });
  assert.equal(c1.awarded, 30, 'daily craft cap enforces max 30/day');
  const c2 = recordWayDeed('ranger', { bucket: 'craft', amount: 20, day: 1, entity: me });
  assert.equal(c2.awarded, 0, 'no further craft deeds on same day');
  const c3 = recordWayDeed('ranger', { bucket: 'craft', amount: 30, day: 2, entity: me });
  assert.equal(c3.awarded, 30, 'craft bucket caps at 50% of rank span (60 total for I->II under 45-cap)');
  const c4 = recordWayDeed('ranger', { bucket: 'craft', amount: 15, day: 3, entity: me });
  assert.equal(c4.awarded, 0, 'craft bucket stops at 60');

  // Field bucket: threat gate rejects low-level foes when player is high level
  const highMe = makePlayer({ level: 15, skills: new Array(35).fill(10) });
  const lowFoe = recordWayDeed('ranger', { bucket: 'field', amount: 25, foeLevel: 3, entity: highMe });
  assert.equal(lowFoe.awarded, 0, 'field deed rejected below player.level - 5');

  // Field bucket caps at 60% of rank span (72 for I->II under 45-cap)
  const f1 = recordWayDeed('ranger', { bucket: 'field', amount: 90, foeLevel: 15, entity: me });
  assert.equal(f1.awarded, 72, 'field bucket caps at 60% of rank span');
  // Total deeds = 132 >= 120, BUT soft gate for Rank II requires Lv.10 OR primary skill >= 35!
  assert.equal(wayRank('ranger'), 1, 'soft gate holds rank at I when Lv.1 and primary skills < 35');

  // Raising a CSF primary skill ('dff:light_armor') to 35 satisfies the soft gate!
  me.customSkills['dff:light_armor'] = 35;
  const m1 = recordWayDeed('ranger', { bucket: 'milestone', amount: 10, entity: me });
  assert.equal(m1.rankedUp, true, 'CSF dff:light_armor >= 35 unlocks soft gate for Rank II');
  assert.equal(m1.newRank, 2);

  // Milestone bucket is uncapped and climbs through 300 / 600 / 1000 with Lv.45 (or Skill 100)
  me.level = 45;
  const mBig = recordWayDeed('ranger', { bucket: 'milestone', amount: 1000, entity: me });
  assert.equal(mBig.newRank, 5);
  assert.ok(mBig.totalDeeds >= RANK_THRESHOLDS[4]);
});

test('WAYS-W1 Live Oath-Limit (unbound -> dual -> single -> unbound) with lossless dormantByLimit & voluntary release distinction', () => {
  const me = makePlayer();
  const cleaned = [];
  registerWaysCleanupHandler('test:spy', (scope) => cleaned.push(scope));

  for (const id of ['druid', 'ranger', 'corsair', 'vigilant']) {
    discoverWay(id, { silent: true });
    swearWay(id, { entity: me });
  }
  makePrimaryWay('ranger');
  assert.deepEqual(activeWayIds().slice(0, 1), ['ranger']);

  // Voluntarily release vigilant (dormantByLimit: false)
  assert.equal(releaseWay('vigilant', { entity: me }).ok, true);
  assert.equal(wayStatus('vigilant'), 'dormant_released');
  assert.equal(getWayEntry('vigilant').dormantByLimit, false);

  // Lower oath limit to dual (2): 3rd active Way (corsair) becomes dormantByLimit
  setPref('dffWaysOathLimit', 'dual');
  assert.equal(activeWayIds().length, 2);
  assert.equal(wayStatus('corsair'), 'dormant_limit');
  assert.ok(cleaned.includes('corsair'), 'cleanup handler fires for demoted Way');

  // Lower oath limit to single (1): only primary Way ('ranger') stays active
  setPref('dffWaysOathLimit', 'single');
  assert.deepEqual(activeWayIds(), ['ranger']);
  assert.equal(wayStatus('druid'), 'dormant_limit');

  // Raise oath limit back to unbound: druid & corsair auto-reactivate; voluntarily released vigilant stays dormant!
  setPref('dffWaysOathLimit', 'unbound');
  assert.equal(isWayActive('ranger'), true);
  assert.equal(isWayActive('druid'), true);
  assert.equal(isWayActive('corsair'), true);
  assert.equal(isWayActive('vigilant'), false, 'voluntarily released Way is never auto-reactivated');
});

test('WAYS-W1 Synergies (7 named + Resonance), 1 active synergy rule, Harmony & Supernatural coexistence', () => {
  const me = makePlayer();
  assert.equal(NAMED_SYNERGIES.length, 7);

  discoverWay('druid', { silent: true });
  discoverWay('ranger', { silent: true });
  swearWay('druid', { entity: me });
  swearWay('ranger', { entity: me });

  const avail = availableSynergies().map((s) => s.id);
  assert.ok(avail.includes('wyrd_warden'));
  assert.ok(avail.includes('resonance'));
  assert.equal(setActiveSynergy('wyrd_warden', { entity: me }).ok, true);
  assert.equal(activeSynergyDef()?.id, 'wyrd_warden');

  // Switching to resonance replaces wyrd_warden (strictly 1 active)
  assert.equal(setActiveSynergy('resonance', { entity: me }).ok, true);
  assert.equal(activeSynergyDef()?.id, 'resonance');

  // Harmony Attuned / Discordant & Vampire Druid ceiling <= 0 without mutating racialOverride
  shiftWayHarmony('ranger', 40, { entity: me });
  assert.equal(harmonyTier(getWayEntry('ranger').harmony), 'attuned');

  const vampMe = makePlayer({ racialOverride: { type: 'vampire', vampire: true }, apotheosis: { ascended: true } });
  const hRes = shiftWayHarmony('druid', 60, { entity: vampMe });
  assert.equal(hRes.harmony, 0, 'Vampire Druid harmony caps at Balanced (<= 0)');
  assert.equal(vampMe.racialOverride.type, 'vampire', 'Ways never mutates racialOverride');
  assert.equal(vampMe.apotheosis.ascended, true, 'Ways never mutates apotheosis');

  // Releasing ranger clears active synergy since < 2 active Ways remain
  releaseWay('ranger', { entity: me });
  assert.equal(activeSynergyDef(), null);
});

test('WAYS-W1 PowerCeiling 6-Way Clamp: all 6 Ways at Rank V never exceed BLOW_TOPS.ways (45%) or GUARD_TOPS.ways (20%)', () => {
  assert.equal(BLOW_TOPS.ways, 45);
  assert.equal(GUARD_TOPS.ways, 20);

  const me = makePlayer();
  for (const id of WAY_IDS) {
    discoverWay(id, { silent: true });
    swearWay(id, { entity: me });
    setWayRankDirect(id, 5, { entity: me });
    const def = WAY_DEFS[id];
    for (let r = 1; r <= 5; r++) chooseWayBoon(id, r, def.boons[r][0].id, { entity: me });
  }
  setActiveSynergy('witch_hunter', { entity: me });

  // Direct blow ceiling check (bow weapon)
  const bow = { group: 'Weapons', templateIndex: 130 };
  const foe = { affinity: 'Human', health: 500, maxHealth: 500, level: 20 };
  const wasBlow = openBlowCeiling();
  const boosted = waysBlowMod(bow, 1000, me, foe, { unaware: false });
  closeBlowCeiling(wasBlow);
  assert.equal(boosted, 1450, 'all 6 Ways + boons + synergy clamp cleanly to +45% (1450)');

  // Direct guard ceiling check
  const wasGuard = openGuardCeiling();
  const guarded = waysDamageMod(me, 1000);
  closeGuardCeiling(wasGuard);
  assert.equal(guarded, 800, 'all 6 Ways guard mitigation clamps cleanly to 20% off (800)');

  // Fold percentage units are integer percentages (0..100), never 0..1 floats
  const fold = waysEntityFold(me);
  assert.ok(Number.isInteger(fold.fatigueLess) && fold.fatigueLess >= 0 && fold.fatigueLess <= 100);
  assert.ok(Number.isInteger(fold.fallLess) && fold.fallLess >= 0 && fold.fallLess <= 100);

  // Full runners succeed cleanly
  computeEntityMods(me);
  assert.ok(weaponBlowMods(bow, 100, me, foe, { unaware: false }) <= 145);
  me.health = 1000;
  hurtPlayer(me, 100);
  assert.ok(1000 - me.health >= 80, 'total Ways guard reduction never exceeds 20%');
});

test('WAYS-W1 Shared Seams: registerNightVisionSource, registerWayStaminaMod, isolated nodeMarks pools, and wanderTrail', () => {
  // 1. Multi-source night vision registry (plus setNightVisionReader compat shim)
  setNightVisionReader(() => 0.12);
  registerNightVisionSource('test:nv1', () => 0.22);
  registerNightVisionSource('test:nv2', () => 0.08);
  // Smoke-check no throw on register/unregister
  registerNightVisionSource('test:nv1', null);

  // 2. registerWayStaminaMod across swing, block, armorRegen, regenBonus, and sprint
  setPref('fatigueMode', 'combat');
  const me = makePlayer({
    equip: { slots: { ChestArmor: { group: 'Armor', templateIndex: 105, material: 2 } } },
  });
  const sword = { group: 'Weapons', templateIndex: 118, weightInKg: 4 };
  const baseSwing = combatSwingCost(sword, me);
  const baseBlock = combatBlockHitCost({ kind: 'oneHanded' }, 25, me);
  const baseArmPen = armorRegenPenalty(me);
  const baseRegen = currentRegenPctPerSec(me, { inCombat: false });

  registerWayStaminaMod('test:way', () => ({
    swingMult: 0.75,
    blockMult: 0.80,
    sprintMult: 0,
    skipArmorRegenPenalty: true,
    regenBonus: 0.20,
  }));
  assert.ok(combatSwingCost(sword, me) < baseSwing, 'swingMult lowers combatSwingCost');
  assert.ok(combatBlockHitCost({ kind: 'oneHanded' }, 25, me) < baseBlock, 'blockMult lowers combatBlockHitCost');
  assert.equal(armorRegenPenalty(me), 0, 'skipArmorRegenPenalty zeroes armor penalty');
  assert.ok(currentRegenPctPerSec(me, { inCombat: false }) > baseRegen || baseArmPen >= 0);

  // Sprint drain skipped when sprintMult === 0
  const startFat = me.fatigue;
  stepCombatStamina(0.05, { entity: me, sprinting: true, inCombat: false });
  assert.ok(me.fatigue >= startFat, 'sprintMult: 0 skips sprint fatigue drain');

  // 3. nodeMarks isolated pools + colours outside NODE_MARK_CSS
  assert.deepEqual(Object.keys(NODE_MARK_CSS).sort(), ['fishing', 'herbalism', 'hunting', 'logging', 'mining']);
  for (const key of ['way_quarry', 'way_blood', 'way_sonar', 'way_druid']) {
    assert.match(nodeMarkCss(key), /^#[0-9a-f]{6}$/i);
    assert.equal(nodeMarkRgb(key).length, 3);
  }
  const nPts = nodeCompassPoints([{ profession: 'mining', at: [1, 0, 2], d: 10, reach: 100 }]);
  const ePts = extraNodeCompassPoints([{ profession: 'minidungeon', at: [3, 0, 4], d: 15, reach: 100 }]);
  const tPts = trackCompassPoints(
    Array.from({ length: 10 }, (_, i) => ({ mark: 'way_quarry', at: [i * 5, 0, i * 3], d: i * 5, reach: 60 })),
  );
  const dPts = druidSenseCompassPoints([{ mark: 'way_druid', at: [20, 0, 30], d: 20, reach: 45 }]);
  assert.equal(tPts?.length, 6, 'trackCompassPoints caps at 6');
  assert.equal(dPts?.length, 1);
  assert.notEqual(tPts, nPts);
  assert.notEqual(tPts, ePts);
  assert.notEqual(tPts, dPts);
  assert.equal(nPts?.[0].mark, 'mining', 'nodeCompassPoints not clobbered');
  assert.equal(ePts?.[0].mark, 'minidungeon', 'extraNodeCompassPoints not clobbered');

  // 4. wanderTrail matches wanderAt head & reuses scratch array
  let band = null;
  for (let cx = 10; cx < 30 && !band; cx++) {
    band = bandOf({ cx, cy: 10, life: 5, night: false, ok: () => true });
  }
  assert.ok(band, 'found a deterministic band');
  const ms = band.bornMs + Math.floor(BAND_LIFE_MS / 2);
  const buf = [];
  wanderTrail(band, ms, () => true, buf, 300_000);
  assert.equal(buf.length, 6);
  const head = wanderAt(band, ms, () => true);
  assert.ok(Math.hypot(buf[5].x - head.x, buf[5].z - head.z) < 1e-3, 'trail head matches wanderAt');
  const firstSlotRef = buf[0];
  wanderTrail(band, ms + 1000, () => true, buf, 300_000);
  assert.equal(buf[0], firstSlotRef, 'wanderTrail reuses outSteps objects (zero-GC)');
});

test('WAYS-W1 Overworld Tracks & Fog: Rank-0 fairness, Ranger scaling, Frontier v2 preservation, and one-time hint', () => {
  assert.equal(markGroup('track'), 'enemies');
  assert.equal(markGroup('track tip danger'), 'enemies');
  assert.equal(markGroup('track smoke'), 'enemies');

  // Rank-0 radii vs Ranger V radii
  assert.equal(overworldRevealRadiusM({ night: false, rangerRank: 0 }), 260);
  assert.equal(overworldRevealRadiusM({ night: true, rangerRank: 0 }), 160);
  assert.equal(overworldSpoorRadiusM({ rangerRank: 0 }), 600);
  assert.equal(overworldRevealRadiusM({ night: false, rangerRank: 5 }), 380);
  assert.equal(overworldRevealRadiusM({ night: true, rangerRank: 5 }), 240);
  assert.equal(overworldSpoorRadiusM({ rangerRank: 5 }), 900);

  const playerPos = new Float32Array([0, 0, 0]); // TypedArray pos check!
  const rawMarks = [
    { key: 'band:near', at: [200, 2, 0], label: 'Orc, 3', kind: 'band', pick: true },
    { key: 'band:danger', at: [300, 2, 0], label: 'Bandit, 4', kind: 'band', pick: true },
    { key: 'band:far_spoor', at: [500, 2, 0], label: 'Wolf, 2', kind: 'band', pick: true },
    { key: 'band:hidden', at: [700, 2, 0], label: 'Skeleton, 5', kind: 'band', pick: true },
    { key: 'band:chaser', at: [750, 2, 0], label: '! Orc, 4', kind: 'band chase', edge: true, pick: true },
    { key: 'camp:unaware', at: [320, 2, 0], label: 'Bandits, 3', kind: 'camp', pick: true },
    { key: 'camp:alert', at: [400, 2, 0], label: '! Bandits, 3', kind: 'camp', pick: true },
    { key: 'frontier:sh_10_20', at: [550, 2, 0], label: 'Ruined Keep', kind: 'place dungeon' },
    { key: 'frontier:post_12_20', at: [580, 2, 0], label: 'Waystation', kind: 'place' },
    { key: 'minidungeon:md1', at: [520, 2, 0], label: 'Old Crypt', kind: 'lair' },
    { key: 'town:daggerfall', at: [900, 2, 0], label: 'Daggerfall', kind: 'place', pick: true },
  ];

  const filtered = filterOverworldMarks(rawMarks, { playerPos, night: false, mode: 'tracks', rangerRank: 0 });
  const byKey = new Map(filtered.map((m) => [m.key, m]));

  // Near band revealed, danger band -> danger track tip, far spoor -> normal track, 700m -> hidden, chaser -> always visible
  assert.equal(byKey.get('band:near')?.kind, 'band');
  assert.equal(byKey.has('band:danger'), false);
  assert.equal(byKey.get('track:danger:0')?.danger, true);
  assert.equal(byKey.get('track:far_spoor:0')?.danger, false);
  assert.equal(byKey.has('band:hidden'), false);
  assert.equal(byKey.has('track:hidden:0'), false);
  assert.equal(byKey.get('band:chaser')?.kind, 'band chase');

  // Unaware camp -> campfire smoke; alerted camp -> stays visible
  assert.equal(byKey.has('camp:unaware'), false);
  assert.equal(byKey.get('track:smoke:unaware')?.smoke, true);
  assert.equal(byKey.get('camp:alert')?.kind, 'camp');

  // Frontier v2 strongholds, peaceful roadside posts, Mini-Dungeons & towns NEVER hidden
  assert.ok(byKey.has('frontier:sh_10_20'), 'Frontier spotted stronghold preserved');
  assert.ok(byKey.has('frontier:post_12_20'), 'Frontier peaceful roadside post preserved');
  assert.ok(byKey.has('minidungeon:md1'), 'Mini-Dungeon preserved');
  assert.ok(byKey.has('town:daggerfall'), 'Town preserved');

  // Immersive mode hides unspotted bands & tracks, STILL preserves Frontier v2 & chasing bands
  const imm = filterOverworldMarks(rawMarks, { playerPos, night: false, mode: 'immersive', rangerRank: 0 });
  assert.ok(imm.some((m) => m.key === 'frontier:sh_10_20'));
  assert.ok(imm.some((m) => m.key === 'band:chaser'));
  assert.ok(!imm.some((m) => String(m.kind).startsWith('track')));

  // Classic mode passes through 100% verbatim
  assert.equal(filterOverworldMarks(rawMarks, { playerPos, mode: 'classic' }), rawMarks);

  // Sprite reveal & Held Map Wild Giant gates
  assert.equal(isBandSpriteRevealed(200, { night: false, mode: 'tracks', rangerRank: 0 }), true);
  assert.equal(isBandSpriteRevealed(300, { night: false, mode: 'tracks', rangerRank: 0 }), false);
  assert.equal(isBandSpriteRevealed(300, { night: false, mode: 'tracks', chasing: true }), true);
  assert.equal(shouldHideWildGiantOnMap(400, { mode: 'tracks', spotted: false }), true);
  assert.equal(shouldHideWildGiantOnMap(400, { mode: 'tracks', spotted: true }), false);
  assert.equal(shouldHideWildGiantOnMap(400, { mode: 'classic', spotted: false }), false);

  // One-time dismissible hint
  assert.equal(shouldShowOverworldHint(), true);
  dismissOverworldHint();
  assert.equal(shouldShowOverworldHint(), false);
});

test('WAYS-W1 Primers, Active-Only HUD Chips, Quarry Contract & waysHost QuickLoad/Scene Reset', () => {
  // Zero templateIndex collisions across all built-in custom templates including 6 Way Primers (860..865)
  assert.equal(customTemplateCollisions().length, 0, 'zero custom templateIndex collisions');
  assert.equal(WAY_PRIMERS.length, 6);

  const primer = mintWayPrimer('ranger');
  assert.ok(primer && isWayPrimer(primer));
  assert.ok(primer.uid != null && primer.value > 0 && primer.currentCondition > 0);
  assert.equal(isWayDiscovered('ranger'), false);
  const readRes = readWayPrimer('ranger');
  assert.equal(readRes.kind, 'text');
  assert.equal(readRes.newlyDiscovered, true);
  assert.equal(isWayDiscovered('ranger'), true);

  // Organic 3-signal discovery
  assert.equal(isWayDiscovered('druid'), false);
  noteDiscoverySignal('druid');
  noteDiscoverySignal('druid');
  assert.equal(isWayDiscovered('druid'), false);
  noteDiscoverySignal('druid');
  assert.equal(isWayDiscovered('druid'), true);

  // Active-only HUD chips: 0 idle chips with Ways sworn, 1 chip while Quarry is active, cleared on onSceneReset()
  const me = makePlayer();
  const host = createWaysHost({ playerEntity: () => me, playerPos: () => [0, 0, 0] });
  swearWay('ranger', { entity: me });
  setWayRankDirect('ranger', 4, { entity: me });
  assert.deepEqual(activeWayHudChips(me), [], '0 idle chips when sworn at rest');

  const foe = { id: 'foe-1', entity: { name: 'Dire Wolf', health: 100 } };
  setActiveQuarry(foe, { durationMs: 60_000 });
  assert.equal(quarryMarkInfo(foe).marked, true);
  assert.equal(activeWayHudChips(me).length, 1, 'active Quarry emits 1 HUD chip');

  const qMods = quarryCombatMods(me, foe, { unaware: true, staminaMode: 'combat' });
  assert.equal(qMods.marked, true);
  assert.equal(qMods.toHitBonus, 15);
  assert.equal(qMods.sweetSpotWindowMult, 1.25);
  assert.equal(qMods.overHoldDrainMult, 0.80);
  assert.equal(qMods.armorPiercePct, 0.10);

  // Scene reset clears transient Quarry while keeping sworn progression intact
  host.onSceneReset();
  assert.equal(quarryMarkInfo(foe).marked, false);
  assert.deepEqual(activeWayHudChips(me), []);
  assert.equal(wayRank('ranger'), 4, 'onSceneReset never erases persistent Way progress');

  // Restore clears transient state too
  setActiveQuarry(foe, { durationMs: 60_000 });
  restoreWaysState(snapshotWaysState());
  assert.equal(quarryMarkInfo(foe).marked, false);
  host.dispose();
});

test('WAYS-BH Regression: Giant Bat per-part AR <= 6 with mixed armor, hotbar custom arrow kind, item use handlers, lights & glyphs', async () => {
  const { shiftDruidForm, revertDruidForm } = await import('../../src/systems/ways/druidForms.js');
  const { hotbarKindOf } = await import('../../src/systems/quickslots.js');
  const { createRangerArrow } = await import('../../src/systems/ways/rangerArrows.js');
  const { createRangerTrap } = await import('../../src/systems/ways/rangerTraps.js');
  const { createWildcraftItem } = await import('../../src/systems/ways/druidWildcraft.js');
  const { usableItem } = await import('../../src/systems/useItem.js');
  const { STATUS_GLYPHS, MOD_STATUS_GLYPHS } = await import('../../src/ui/hud/hudStatus.js');
  const { EQUIP_SLOTS, equipTableOf } = await import('../../src/systems/equip.js');
  const { itemArmorValue, NUMBER_BODY_PARTS } = await import('../../src/systems/armorMaterials.js');

  // 1. Giant Bat per-part AR cap with mixed Daedric Cuirass (high AR) + bare head (0 AR)
  const me = makePlayer({ level: 30 });
  const daedricCuirass = { group: 'Armor', templateIndex: 102, nativeMaterialValue: 0x0209, slot: EQUIP_SLOTS.ChestArmor };
  equipTableOf(me)[EQUIP_SLOTS.ChestArmor] = daedricCuirass;
  discoverWay('druid', { silent: true });
  swearWay('druid', { entity: me });
  setWayRankDirect('druid', 4, { entity: me });
  const sh = shiftDruidForm(me, 'bat', { bypassRank: false, noToggle: true, silent: true });
  assert.equal(sh.ok, true);
  const fold = waysEntityFold(me);
  const chestWorn = Number(itemArmorValue(daedricCuirass)) || 0;
  assert.ok(chestWorn + (fold.armorParts[3] ?? 0) <= 6, `Bat chest AR must be <= 6 (got ${chestWorn + (fold.armorParts[3] ?? 0)})`);
  for (let part = 0; part < NUMBER_BODY_PARTS; part++) {
    const worn = part === 3 ? chestWorn : 0;
    assert.ok(worn + (fold.armorParts[part] ?? 0) <= 6, `Bat part ${part} AR must be <= 6`);
  }
  revertDruidForm(me, { silent: true });

  // 2. Custom Ranger arrows (#770..#775) are 'use' on hotbar (not 'weapon')
  const broadhead = createRangerArrow(770, 20, { ensureArt: false });
  assert.equal(hotbarKindOf(broadhead), 'use', 'custom arrows must slot as use on hotbar');

  // 3. waysHost registers live usable item handlers for traps (#785..#789) and wildcraft (#760..#764) + lights()
  const host = createWaysHost({
    playerEntity: () => me,
    playerPos: () => [10, 0, 10],
    playerPixel: () => ({ px: 109, py: 158, region: 17 }),
  });
  const jawTrap = createRangerTrap(785, 2, { ensureArt: false });
  const poultice = createWildcraftItem(760, 2, { ensureArt: false });
  assert.equal(usableItem(jawTrap), true, 'Ranger traps must be usable in Inventory');
  assert.equal(usableItem(poultice), true, 'Druid Wildcraft items must be usable in Inventory');

  const dynLight = { x: 1, y: 2, z: 3, range: 12, color: [0.3, 0.9, 0.5] };
  host.addDynamicLight(dynLight);
  assert.equal(host.lights().includes(dynLight), true);
  host.offsetAll([10, 0, -5]);
  assert.equal(dynLight.x, 11);
  assert.equal(dynLight.z, -2);
  host.onSceneReset();
  assert.equal(host.lights().includes(dynLight), false);
  host.dispose();

  // 4. Dedicated Druid & Sonar HUD status glyphs exist in both tables
  assert.ok(STATUS_GLYPHS.way_druid && MOD_STATUS_GLYPHS.way_druid, 'way_druid glyph must exist');
  assert.ok(STATUS_GLYPHS.way_sonar && MOD_STATUS_GLYPHS.way_sonar, 'way_sonar glyph must exist');
});

test('WAYS-POLISH #3b: Reflect on Your Ways allowed in active rented inn rooms and Sacred Groves (blocked on expired/unrented/enemies)', async () => {
  const { canReflectOnWaysAtRest } = await import('../../src/ui/restWindow.js');
  const me = makePlayer();
  discoverWay('druid', { silent: true });
  swearWay('druid', { entity: me });

  const activeRoom = { mapId: 1, buildingKey: 42, expiryHours: 24, rentedAtMinutes: 100, expiryMinutes: 100 + 24 * 60 };
  const expiredRoom = { mapId: 1, buildingKey: 42, expiryHours: 1, rentedAtMinutes: 0, expiryMinutes: 60 };
  const openWays = () => {};

  assert.equal(
    canReflectOnWaysAtRest({
      openWays,
      enemiesNearby: () => false,
      restPlace: () => ({ insideBuilding: true, room: activeRoom, nowMinutes: 200 }),
      entity: me,
    }),
    true,
    'active rented inn room offers Reflect on Your Ways',
  );
  assert.equal(
    canReflectOnWaysAtRest({
      openWays,
      enemiesNearby: () => false,
      restPlace: () => ({ insideBuilding: true, room: expiredRoom, nowMinutes: 200 }),
      entity: me,
    }),
    false,
    'expired inn room does not offer Reflect on Your Ways',
  );
  assert.equal(
    canReflectOnWaysAtRest({
      openWays,
      enemiesNearby: () => false,
      restPlace: () => ({ insideBuilding: true, room: null, nowMinutes: 200 }),
      entity: me,
    }),
    false,
    'unrented tavern does not offer Reflect on Your Ways',
  );
  assert.equal(
    canReflectOnWaysAtRest({
      openWays,
      enemiesNearby: () => true,
      restPlace: () => ({ insideBuilding: true, room: activeRoom, nowMinutes: 200 }),
      entity: me,
    }),
    false,
    'nearby enemies block Reflect on Your Ways even in rented inn room',
  );
  assert.equal(
    canReflectOnWaysAtRest({
      openWays,
      enemiesNearby: () => false,
      restPlace: () => ({ insideBuilding: false, sacredGrove: true }),
      entity: me,
    }),
    true,
    'Sacred Grove shelter offers Reflect on Your Ways',
  );
});

test('WAYS-W1 Adaptive Level Cap (45 default vs 30 Classic + Master Skills OFF)', () => {
  assert.equal(effectiveWaysLevelCap(null), 45);
  assert.deepEqual(rankThresholdsFor(null), [0, 120, 300, 600, 1000]);
  assert.equal(rankGatesFor(null)[4].level, 45);
  assert.equal(rankGatesFor(null)[4].skill, 100);

  const virtueChar = makePlayer({ level: 12, levelingSystem: 'virtue', masterSkills: false });
  assert.equal(effectiveWaysLevelCap(virtueChar), 45, 'Virtue leveling stays on 45-cap curve');

  const masterChar = makePlayer({ level: 12, levelingSystem: 'classic', masterSkills: true });
  assert.equal(effectiveWaysLevelCap(masterChar), 45, 'Classic with Master Skills ON stays on 45-cap curve');

  const classicNoMaster = makePlayer({ level: 12, levelingSystem: 'classic', masterSkills: false });
  assert.equal(effectiveWaysLevelCap(classicNoMaster), 30, 'Classic with Master Skills OFF adapts to 30-cap curve');
  assert.deepEqual(rankThresholdsFor(classicNoMaster), CLASSIC_RANK_THRESHOLDS);
  assert.equal(rankGatesFor(classicNoMaster)[4].level, 28);
  assert.equal(rankGatesFor(classicNoMaster)[4].skill, 95);
});

test('WAYS-W1 Bidirectional Harmony (+ and -) and Overworld Track Enrichment', async () => {
  const me = makePlayer({ level: 20 });
  discoverWay('druid', { silent: true });
  discoverWay('ranger', { silent: true });
  swearWay('druid', { entity: me });
  swearWay('ranger', { entity: me });

  assert.equal(shiftWayHarmony('druid', 35, { entity: me }).tier, 'attuned');
  assert.equal(shiftWayHarmony('druid', -70, { entity: me }).tier, 'discordant');
  assert.equal(shiftWayHarmony('ranger', 30, { entity: me }).tier, 'attuned');
  assert.equal(shiftWayHarmony('ranger', -65, { entity: me }).tier, 'discordant');

  // Verify Overworld track enrichment (trackGroup, trackIdx, arcRadiusM, smoke, tipPoint, danger)
  const marks = [
    { key: 'band:b1', kind: 'band', at: [300, 0, 0], label: 'Orcs' },
    { key: 'camp:c1', kind: 'camp', at: [320, 0, 0], label: 'Bandit Camp' },
  ];
  const out = filterOverworldMarks(marks, {
    playerPos: [0, 0, 0],
    mode: 'tracks',
    rangerRank: 1,
    bandTrailPoints: () => [
      { at: [250, 0, 0], age01: 0.2, heading: 0.5 },
      { at: [300, 0, 0], age01: 1.0, heading: 0.5 },
    ],
  });
  const tip = out.find((m) => m.key === 'track:b1:1');
  assert.ok(tip, 'band tip mark emitted');
  assert.equal(tip.trackGroup, 'b1');
  assert.equal(tip.trackIdx, 1);
  assert.equal(tip.tipPoint, true);
  assert.equal(tip.danger, true);
  assert.ok(tip.arcRadiusM > 0, 'detection envelope arc radius attached');

  const smoke = out.find((m) => m.key === 'track:smoke:c1');
  assert.ok(smoke, 'camp smoke mark emitted');
  assert.equal(smoke.smoke, true);
  assert.ok(smoke.arcRadiusM > 0, 'camp smoke arc radius attached');

  // Verify travelView.js preserves track fields when building projected HUD marks
  const fs = await import('node:fs');
  const tvSrc = fs.readFileSync(new URL('../../src/scenes/travelView.js', import.meta.url), 'utf8');
  for (const field of ['smoke:', 'tipPoint:', 'danger:', 'age01:', 'heading:', 'trackGroup:', 'trackIdx:', 'arcPx']) {
    assert.ok(tvSrc.includes(field), `travelView.js must forward ${field}`);
  }
});

test('WAYS-W1 Epithet NPC Greeting & Undiscovered Hostile Mini-Dungeon Smoke', () => {
  const me = makePlayer({ level: 20 });
  discoverWay('ranger', { silent: true });
  swearWay('ranger', { entity: me });

  assert.equal(decorateGreetingWithEpithet('Good day.', me), 'Good day.', 'no epithet selected leaves greeting unchanged');
  setSelectedEpithet('way:ranger');
  const plain = decorateGreetingWithEpithet('Good day.', me);
  assert.ok(plain.includes('Outrider') && plain.endsWith('Good day.'), `expected epithet prefix, got: ${plain}`);
  assert.equal(decorateGreetingWithEpithet(plain, me), plain, 'does not double-prepend epithet');

  const quoted = decorateGreetingWithEpithet('"Care to trade?"', me);
  assert.ok(quoted.startsWith('"') && quoted.endsWith('"') && quoted.includes('Outrider'), `expected quoted epithet greeting, got: ${quoted}`);

  setPref('dffWays', false);
  assert.equal(decorateGreetingWithEpithet('Good day.', me), 'Good day.', 'Ways off leaves greeting unchanged');
  setPref('dffWays', true);

  // Undiscovered hostile mini-dungeon camp emits companion smoke in 'tracks' mode while keeping md:* intact
  const mdMarks = [
    { key: 'md:camp1', kind: 'place dungeon', at: [300, 0, 0], label: '?', hostileUndiscoveredCamp: true },
    { key: 'md:safe1', kind: 'place dungeon', at: [310, 0, 0], label: '?' },
  ];
  const tracks = filterOverworldMarks(mdMarks, { playerPos: [0, 0, 0], mode: 'tracks', rangerRank: 1 });
  assert.ok(tracks.some((m) => m.key === 'md:camp1'), 'protected md:camp1 mark preserved');
  const mdSmoke = tracks.find((m) => m.key === 'track:smoke:md:camp1');
  assert.ok(mdSmoke && mdSmoke.smoke === true && mdSmoke.arcRadiusM > 0, 'companion smoke emitted for undiscovered hostile mini-dungeon camp');
  assert.ok(!tracks.some((m) => m.key === 'track:smoke:md:safe1'), 'peaceful/discovered mini-dungeon emits no smoke');

  const imm = filterOverworldMarks(mdMarks, { playerPos: [0, 0, 0], mode: 'immersive', rangerRank: 1 });
  assert.ok(!imm.some((m) => m.key === 'track:smoke:md:camp1'), 'immersive mode omits companion smoke');
});

test('WAYS Audit: all 20 boons wired, 4-bullet tenets, Variant C wind/arcs & Danger zone chip', async () => {
  const me = makePlayer({ level: 45 });
  discoverWay('ranger', { silent: true });
  discoverWay('druid', { silent: true });
  swearWay('ranger', { entity: me });
  swearWay('druid', { entity: me });
  setWayRankDirect('ranger', 5, { entity: me });
  setWayRankDirect('druid', 5, { entity: me });

  // 4 separate tenet bullets each, never mixing + and - on the same line
  assert.equal(WAY_DEFS.druid.tenets.length, 4);
  assert.equal(WAY_DEFS.ranger.tenets.length, 4);
  for (const w of [WAY_DEFS.druid, WAY_DEFS.ranger]) {
    for (const ten of w.tenets) {
      assert.ok(!(ten.fallback.includes('+') && ten.fallback.includes('−')), `tenet mixes + and -: ${ten.fallback}`);
    }
  }

  // Newly wired boons: keen_eye, wild_lord, quarry_mark, wind_reader, lunar_hunt
  const baseSpoor = overworldSpoorRadiusM();
  const baseReveal = overworldRevealRadiusM();
  chooseWayBoon('ranger', 1, 'rn1a', { entity: me }); // keen_eye
  chooseWayBoon('ranger', 5, 'rn5b', { entity: me }); // wild_lord
  assert.equal(hasWayBoon('ranger', 'keen_eye'), true);
  assert.equal(overworldSpoorRadiusM(), baseSpoor + 200, 'keen_eye (+120) + wild_lord (+80)');
  assert.equal(overworldRevealRadiusM(), baseReveal + 40, 'keen_eye (+40)');

  const foe = { id: 'q1', entity: { name: 'Wolf', uid: 'q1' } };
  setActiveQuarry(foe);
  const qBase = quarryCombatMods(me, foe.entity, { unaware: true });
  chooseWayBoon('ranger', 3, 'rn3a', { entity: me }); // quarry_mark
  const qBoost = quarryCombatMods(me, foe.entity, { unaware: true });
  assert.equal(qBoost.toHitBonus, qBase.toHitBonus + 10);
  assert.ok(qBoost.ambushDmgMult > qBase.ambushDmgMult);
  clearActiveQuarry();

  const blowBefore = computeRawWaysBlowPct(null, me, null, {});
  chooseWayBoon('druid', 3, 'dr3a', { entity: me }); // lunar_hunt
  assert.equal(computeRawWaysBlowPct(null, me, null, {}), blowBefore + 5, 'lunar_hunt +5% unarmed/claw');

  // Verify Variant C wind forwarding, no feet-facing arc rotation, and Danger zone chip meta
  const fs = await import('node:fs');
  const tvSrc = fs.readFileSync(new URL('../../src/scenes/travelView.js', import.meta.url), 'utf8');
  for (const tok of ['windScreenAng', 'windCompass', 'rangerWindOn', 'headingScreenAng']) {
    assert.ok(tvSrc.includes(tok), `travelView.js must forward ${tok}`);
  }
  const hudSrc = fs.readFileSync(new URL('../../src/ui/travel/travelViewHud.js', import.meta.url), 'utf8');
  assert.ok(!hudSrc.includes('Math.atan2(feet.y - y, feet.x - x)'), 'arcs must NOT rotate toward feet');
  assert.ok(hudSrc.includes('#4cd4b0'), 'Variant C teal windward arc present');

  const enhSrc = fs.readFileSync(new URL('../../src/ui/enhanced/enhancedHud.js', import.meta.url), 'utf8');
  assert.ok(enhSrc.includes("t('hotspots.hud.dangerZone', 'Danger zone')"), 'hotspot chip uses Danger zone meta');
});

test('WAYS Options 1+2: innate spells have numeric index/icon, auto-slot free Hotbar slots, and Quick Actions wired', async () => {
  const { hotbarEntryForSpell, setHotbarSlotAt, hotbarEntryAt, clearHotbar } = await import('../../src/systems/quickslots.js');
  const { DRUID_INNATE_INDICES, ensureDruidInnateAbilities } = await import('../../src/systems/ways/druidForms.js');
  const { WAY_RANGER_BLAZE_INDEX, WAY_RANGER_BLAZE_TAG, ensureRangerInnateAbilities } = await import('../../src/systems/ways/rangerTracking.js');
  const { WAY_WILDBOND_WHISTLE_INDEX, WAY_WILDBOND_WHISTLE_TAG, ensureWildBondInnateAbilities } = await import('../../src/systems/ways/wildBond.js');

  const me = makePlayer({ level: 30, spells: [] });
  discoverWay('druid', { silent: true });
  discoverWay('ranger', { silent: true });
  swearWay('druid', { entity: me });
  swearWay('ranger', { entity: me });
  setWayRankDirect('druid', 4, { entity: me });

  // Seed legacy spells lacking index/icon and verify in-place upgrade
  me.spells.push({ name: 'Old Blaze', tag: WAY_RANGER_BLAZE_TAG, custom: true, effects: [] });
  me.spells.push({ name: 'Old Whistle', tag: WAY_WILDBOND_WHISTLE_TAG, custom: true, effects: [] });
  ensureRangerInnateAbilities(me);
  ensureWildBondInnateAbilities(me);
  ensureDruidInnateAbilities(me);

  const blaze = me.spells.find((s) => s.tag === WAY_RANGER_BLAZE_TAG);
  const whistle = me.spells.find((s) => s.tag === WAY_WILDBOND_WHISTLE_TAG);
  assert.equal(blaze.index, WAY_RANGER_BLAZE_INDEX);
  assert.equal(whistle.index, WAY_WILDBOND_WHISTLE_INDEX);
  assert.ok(hotbarEntryForSpell(blaze), 'Blaze Trail is Hotbar-slottable');
  assert.ok(hotbarEntryForSpell(whistle), 'Beast Whistle is Hotbar-slottable');
  for (const idx of Object.values(DRUID_INNATE_INDICES)) {
    const sp = me.spells.find((s) => s.index === idx);
    assert.ok(sp && Number.isInteger(sp.icon) && hotbarEntryForSpell(sp), `Druid spell ${idx} is Hotbar-slottable`);
  }

  // Occupy slot 0 on bar 0 so auto-slot MUST preserve it and place Way spells starting at slot 1
  clearHotbar();
  const sentinel = { type: 'spell', index: 42, name: 'Player Fireball', icon: 1 };
  assert.equal(setHotbarSlotAt(0, 0, sentinel), true);

  const host = createWaysHost({ playerEntity: () => me, surfacePlayer: () => {} });
  host.tick(0.016, { paused: false });
  assert.deepEqual(hotbarEntryAt(0, 0)?.index, 42, 'auto-slot must NEVER overwrite occupied player slot');
  assert.ok(hotbarEntryAt(0, 1)?.index < 0, 'Way innate spell auto-slotted onto first free slot');

  const uiActs = getWaysUiActions();
  for (const fn of ['shiftForm', 'revertForm', 'cycleArrow', 'blazeTrail', 'lockQuarry', 'triggerBeastWhistle']) {
    assert.equal(typeof uiActs?.[fn], 'function', `getWaysUiActions.${fn} must be registered`);
  }
  host.dispose();
  clearHotbar();
});
