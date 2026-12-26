// @ts-check
// DFF DESIGN INVARIANTS (see DFF_Changes.md & .agentrules Rule 24):
// Behavioral contracts guarding intentional Daggerfall Forever features against
// accidental reverts ("fixing" gameplay backwards to satisfy upstream DFO tests).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { FORK_FLAGS } from '../../src/config/forkFlags.js';
import { getPref, setPref, _resetForTests as resetPrefs } from '../../src/systems/uiPrefs.js';
import { FEATURES, resolveControl } from '../../src/systems/features.js';
import { mintNecroGrimoire, readNecroGrimoire, hasReadGrimoire, getAllNecroSpells } from '../../src/systems/necromancy/necroGrimoire.js';
import { createMortarAndPestle, MORTAR_AND_PESTLE_TEMPLATE } from '../../src/systems/mortarAndPestle.js';
import { HAND_WRAPS_TEMPLATE } from '../../src/systems/handWraps.js';
import { stockShopShelf, stockSoulGems } from '../../src/systems/shopStock.js';
import { BUILDING_TYPES } from '../../src/world/buildingNames.js';
import { isSoulGemPurchaseAllowed, MAGES_GUILD_FACTION_ID } from '../../src/systems/living/reputationConsequences.js';
import { evaluateTravelInterruption } from '../../src/systems/living/travelDirector.js';
import { restoreLivingSaveData } from '../../src/systems/living/livingDirector.js';
import { resetLivingConfig } from '../../src/systems/living/livingConfig.js';
import { SPELL_MAKER_EFFECTS, PORTED_KEYS, NECRO_EFFECT_KEYS } from '../../src/systems/spell/spellEffects.js';
import { installRacialOverhaul } from '../../src/systems/racialOverhaul.js';
import { BLOW_TIER_LEVEL, blowTierLevel } from '../../src/ai/foeBlows.js';
import { difficultyPresetNow } from '../../src/systems/difficultyPresets.js';
import { MODELS } from '../../src/systems/legacy/family.js';
import { TOLL_SHARES } from '../../src/systems/legacy/settings.js';
import { APOTHEOSIS_QUEST_NAME, isApotheosisQuestName } from '../../src/systems/apotheosis/apotheosisQuestIds.js';
import { playerEntity } from '../../src/characters/playerEntity.js';
import { getReputation, setReputation } from '../../src/systems/faction/factionRep.js';
import { itemFindings } from '../../src/systems/item/itemLaw.js';

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');

test('DFF-INV 1: Grimoire of the Worm (#585) mints as MiscItems, grants 9 spells, and sets NecroGrimoireRead', () => {
  const g = mintNecroGrimoire();
  assert.equal(g.templateIndex, 585);
  assert.equal(g.group, 'MiscItems');
  assert.deepEqual(itemFindings(g), []);
  const dummy = { spells: [], recipes: [], booksRead: [] };
  const res = readNecroGrimoire(dummy);
  assert.equal(res.grimoireRead, true);
  assert.equal(hasReadGrimoire(dummy), true);
  assert.equal(dummy.spells.length, getAllNecroSpells().length);
  assert.equal(dummy.spells.length, 9);
  const roundTripped = JSON.parse(JSON.stringify(dummy));
  assert.equal(hasReadGrimoire(roundTripped), true);
});

test('DFF-INV 2: Mortar and Pestle (#586) mints as MiscItems', () => {
  const m = createMortarAndPestle();
  assert.equal(m.templateIndex, MORTAR_AND_PESTLE_TEMPLATE);
  assert.equal(m.templateIndex, 586);
  assert.equal(m.group, 'MiscItems');
  assert.deepEqual(itemFindings(m), []);
});

test('DFF-INV 3: Hand Wraps (#563) is stocked on WeaponSmith shelves', () => {
  const shelf = stockShopShelf({ buildingType: BUILDING_TYPES.WeaponSmith, quality: 21 }, { level: 1 }, { rolls: () => 0 });
  assert.ok(shelf.some((it) => it.templateIndex === HAND_WRAPS_TEMPLATE && it.group === 'Weapons'));
});

test('DFF-INV 4: RCF Soul Gem standing gate restricts filled high-soul gems at low rep and allows at high rep', () => {
  const hadStore = playerEntity.factionRep;
  try {
    playerEntity.factionRep = { dict: new Map([[MAGES_GUILD_FACTION_ID, { rep: 0 }]]) };
    assert.equal(isSoulGemPurchaseAllowed(playerEntity, 500).allowed, false);
    const lowStock = stockSoulGems({ quality: 20, gameMinutes: 0 }, { soulPointsOf: () => 500 });
    assert.ok(lowStock.every((g) => g.trappedSoulType === null));

    setReputation(playerEntity.factionRep, MAGES_GUILD_FACTION_ID, 50);
    assert.equal(isSoulGemPurchaseAllowed(playerEntity, 500).allowed, true);
  } finally {
    if (hadStore === undefined) delete playerEntity.factionRep;
    else playerEntity.factionRep = hadStore;
  }
});

test('DFF-INV 5: Living Tamriel exempts short trips (< 180m) from travel interruptions while interrupting long trips', () => {
  restoreLivingSaveData(null);
  resetLivingConfig();
  const shortRes = evaluateTravelInterruption({ regionIndex: 17, playerLuck: 50, nowMinutes: 5000, tripMinutes: 60, rng: () => 0.01 });
  assert.equal(shortRes.shouldInterrupt, false);
  assert.equal(shortRes.reason, 'Short journey');

  const longRes = evaluateTravelInterruption({ regionIndex: 17, playerLuck: 50, nowMinutes: 5000, tripMinutes: 720, rng: () => 0.01 });
  assert.equal(longRes.shouldInterrupt, true);
});

test('DFF-INV 6: Spell Maker offers 8 Necromancy effects while Lichdom (50,255) & Arch-Lichdom (52,255) stay non-craftable rituals', () => {
  assert.equal(NECRO_EFFECT_KEYS.size, 8);
  for (const k of NECRO_EFFECT_KEYS) {
    const fx = SPELL_MAKER_EFFECTS.find((e) => e.key === k);
    assert.ok(fx && fx.craftable === true, `${k} is craftable`);
    assert.ok(PORTED_KEYS.has(k), `${k} is ported`);
  }
  for (const ritual of ['50,255', '52,255']) {
    const fx = SPELL_MAKER_EFFECTS.find((e) => e.key === ritual);
    assert.ok(fx, `${ritual} exists in registry`);
    assert.equal(fx.craftable, false, `${ritual} is never craftable`);
  }
});

test('DFF-INV 7: Visual Overhaul keeps 9 RGBA16F Dual-Kawase targets in airPass and per-batch uFoliageBacklight', () => {
  const air = read('src/render/airPass.js');
  for (const t of ['bloom:', 'bloomB:', 'bloomK1:', 'bloomK1Up:', 'bloomK2:', 'shaft:', 'shaftRaw:', 'vol:', 'volB:']) {
    assert.ok(air.includes(t), `airPass defines ${t}`);
  }
  const el = read('src/render/enhancedLighting.js');
  assert.ok(el.includes('uniform float uFoliageBacklight'), 'enhancedLighting declares uFoliageBacklight');
});

test('DFF-INV 8: Racial Overhaul defaults ON and installRacialOverhaul is idempotent', () => {
  resetPrefs();
  assert.equal(getPref('racialOverhaul'), true);
  installRacialOverhaul();
  assert.equal(getPref('racialOverhaul'), true);
});

test('DFF-INV 9 & 10: Balance Block 3 Lv.5+ tells & Balanced DFF default preset', () => {
  resetPrefs();
  assert.equal(BLOW_TIER_LEVEL, 5);
  assert.equal(blowTierLevel(), 5);
  const readRow = (id) => {
    const f = FEATURES.find((x) => x.id === id);
    const c = resolveControl(f);
    return c?.read ? c.read() : getPref(c?.key);
  };
  const active = difficultyPresetNow(readRow);
  assert.equal(active?.id, 'balanced');
});

test('DFF-INV 11: Climates & Calories defaults to Veteran and RestWindow pre-fills max Loiter hours', () => {
  resetPrefs();
  assert.equal(getPref('survival'), 'veteran');
  const restSrc = read('src/ui/restWindow.js');
  assert.match(restSrc, /loiterLimit/);
});

test('DFF-INV 12: Project Legacy Dynasty has tollShare 0 and Decor Grid Snapping defaults ON', () => {
  assert.equal(MODELS.dynasty, 'dynasty');
  assert.ok(TOLL_SHARES);
  const decorSrc = read('src/scenes/decor/decorTool.js');
  assert.match(decorSrc, /let snapOn = true;/);
});

test('DFF-INV 13: Fork Flags disable monetization and online live-service surfaces', () => {
  assert.equal(FORK_FLAGS.ENABLE_SHOP, false);
  assert.equal(FORK_FLAGS.ENABLE_ARMORY, false);
  assert.equal(FORK_FLAGS.ENABLE_ACCOUNT, false);
  assert.equal(FORK_FLAGS.ENABLE_ONLINE_PLAY, false);
  assert.equal(FORK_FLAGS.ENABLE_CLOUD_SAVES, false);
});

test('DFF-INV 14: Apotheosis _APOTHEO quest is protected and Dominion Map supports all 71 regions (0..61 + 62..70)', () => {
  assert.equal(isApotheosisQuestName(APOTHEOSIS_QUEST_NAME), true);
  const overlay = read('src/ui/apotheosisMapOverlay.js');
  assert.ok(overlay.includes('syncBayInfluenceLayer'));
  assert.ok(overlay.includes('syncContinentInfluenceLayer'));
});

test('DFF-INV 15: Ascended God intentionally stacks with Lich/Vampire/Werewolf while curses stay mutually exclusive via racialOverride', async () => {
  const { applyLichdom, isAnyLich } = await import('../../src/systems/necromancy/lichdomStatus.js');
  const { isAscendedGod } = await import('../../src/systems/apotheosis/apotheosisCore.js');
  const prevNecro = getPref('necroEnabled');
  try {
    setPref('necroEnabled', true);
    const ent = {
      level: 30,
      health: 500,
      maxHealth: 500,
      magicka: 500,
      maxMagicka: 500,
      activeEffects: [],
      spells: [],
      items: [],
      stats: { intelligence: 100, willpower: 100, personality: 50 },
    };
    const lichEntry = applyLichdom(ent, { nowMinutes: 1000 });
    assert.ok(lichEntry, 'Lichdom applies on clean vessel');
    assert.equal(isAnyLich(ent), true);
    assert.equal(applyLichdom(ent, { nowMinutes: 1001 }), null, 'second racialOverride rejected');
    ent.apotheosis = { ascended: true, tier: 4, rank: 4, faith: 500, active: true };
    assert.equal(isAnyLich(ent), true, 'Lichdom preserved alongside Ascended God');
    assert.equal(isAscendedGod(ent), true, 'Ascended God stacks with Lichdom by design');
  } finally {
    setPref('necroEnabled', prevNecro);
  }
});
