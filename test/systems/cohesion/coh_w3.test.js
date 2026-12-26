import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { setPref, resetPrefs } from '../../../src/systems/uiPrefs.js';
import { createModApi, setModApiContext, _resetModPluginApi } from '../../../src/systems/mods/modPluginApi.js';
import { SPECIAL_ABILITY_BITS } from '../../../src/systems/specialAdvantages.js';
import { makePotion, overrideModPotionRecipes, potionRecipeKeys } from '../../../src/systems/potions.js';
import { getEntityWornArmorClasses } from '../../../src/systems/mods/modDataSync.js';
import { ARMOR_MATERIAL } from '../../../src/systems/armorMaterials.js';
import { createSpellTome, useSpellTome } from '../../../src/systems/spell/spellTome.js';
import {
  getInteractionMode,
  getInteractionModeSource,
  setInteractionMode,
  onInteractionModeChange,
} from '../../../src/player/interactionMode.js';
import { peacefulFoePass } from '../../../src/player/activate.js';
import { emitModEvent } from '../../../src/systems/mods/modEventBus.js';
import initStealthAutoSteal from '../../../mods/examples/stealth-auto-steal/plugin.js';
import initMagickaRegen from '../../../mods/examples/magicka-regeneration/plugin.js';
import initStaminaRegen from '../../../mods/examples/stamina-regeneration/plugin.js';
import initDuelistsFlow from '../../../mods/examples/duelists-flow/plugin.js';
import { cleanupModResources } from '../../../src/systems/mods/modPluginApi.js';

function loadClassicPlugin(relPath) {
  const code = fs.readFileSync(relPath, 'utf8');
  return new Function(`${code}\nreturn init;`)();
}

test('W3a: modPluginApi exposes lowerCondition, canRegenMagicka, isBlocking, effectiveMaxFatigue, climateWard, warmth, and api.data', () => {
  _resetModPluginApi();
  setPref('fatigueMode', 'classicPlus');
  try {
    const player = {
      isPlayer: true,
      health: 100,
      maxHealth: 100,
      fatigue: 6400,
      maxFatigue: 6400,
      magicka: 50,
      maxMagicka: 100,
      survival: { borrowed: { hunger: 1280 } },
      _mods: { warmth: 6, coldDegrees: 4 },
      career: { abilityFlagsAndSpellPointsBitfield: SPECIAL_ABILITY_BITS.noRegenSpellPoints },
      activeEffects: [{ kind: 'dffClimateWard', customEffectKey: 'dff:climate_ward', ended: false }],
      items: [],
      equip: { slots: {} },
    };
    setModApiContext({ player, world: { gameMinutes: 0, isInterior: false, biome: 'desert' } });
    const api = createModApi('coh-w3a-test');

    // canRegenMagicka
    assert.equal(api.player.canRegenMagicka(), false, 'Atronach noRegenSpellPoints blocks regen');
    player.career.abilityFlagsAndSpellPointsBitfield = 0;
    assert.equal(api.player.canRegenMagicka(), true, 'normal character can regen magicka');

    // effectiveMaxFatigue with C&C borrowed
    const vitals = api.player.getVitals();
    assert.equal(vitals.rawEffectiveMaxFatigue, 5120);
    assert.equal(vitals.effectiveMaxFatigue, 80);

    // warmth & climateWard
    assert.equal(api.world.getWarmth(), 10);
    assert.equal(api.player.hasEffect('climateWard'), true);

    // isBlocking
    assert.equal(typeof api.player.isBlocking(), 'boolean');

    // lowerCondition validation & wear
    const sword = { group: 'Weapons', templateIndex: 120, currentCondition: 200, maxCondition: 200, value: 100 };
    assert.equal(api.items.lowerCondition(null, 10), false);
    assert.equal(api.items.lowerCondition(sword, -5), false);
    assert.equal(api.items.lowerCondition(sword, NaN), false);
    assert.equal(api.items.lowerCondition(sword, 25), true);
    assert.equal(sword.currentCondition, 175);

    // api.data
    assert.equal(typeof api.data.getMaterialsConfig(), 'object');
    assert.equal(typeof api.data.getCombatConfig(), 'object');
  } finally {
    _resetModPluginApi();
  }
});

test('W3a: potions preserve worldTextureArchive and expose _modRecipeOverrides in potionRecipeKeys()', () => {
  try {
    const custom = {
      name: 'cohW3TestElixir',
      displayName: 'Test Elixir',
      price: 55,
      ingredients: [14, 25, 59],
      effect: '10,9',
      textureArchive: 40001,
      textureRecord: 7,
      settings: {},
    };
    overrideModPotionRecipes([custom]);
    const keys = potionRecipeKeys();
    const { potionRecipeKey } = custom;
    assert.ok(keys.length > 0);
    assert.ok(keys.some((k) => makePotion(k).worldTextureArchive === 40001), 'mod recipe appears with worldTextureArchive');
    assert.equal(potionRecipeKey, undefined);
  } finally {
    overrideModPotionRecipes(null);
  }
});

test('W3a: getEntityWornArmorClasses uses rriNativeMaterialValue and skips shields', () => {
  const plateChest = { group: 'Armor', templateIndex: 102, material: ARMOR_MATERIAL.Iron };
  const shield = { group: 'Armor', templateIndex: 112, isShield: true, material: ARMOR_MATERIAL.Iron };
  assert.deepEqual(getEntityWornArmorClasses({ equip: { slots: { 1: shield } } }), {
    hasHeavy: false,
    hasMedium: false,
    hasLight: false,
  });
  assert.deepEqual(getEntityWornArmorClasses({ equip: { slots: { 3: plateChest } } }), {
    hasHeavy: true,
    hasMedium: false,
    hasLight: false,
  });
});

test('W3a: spellTome preserves latched inactive-mod spell instead of re-rolling', () => {
  const tome = createSpellTome();
  tome.tomeSpellIndex = 99999;
  tome.tomeSpellName = 'Missing Mod Spell';
  const player = { isPlayer: true, stats: { intelligence: 80 }, spells: [] };
  const res = useSpellTome(tome, [tome], { entity: player, spellsByIndex: new Map() });
  assert.equal(res.outcome, 'modUnavailable');
  assert.equal(res.consumed, false);
  assert.equal(tome.tomeSpellIndex, 99999);
});

test('W3a: interactionMode notifies on source change and peacefulFoePass ignores mod auto-steal', () => {
  const seen = [];
  const off = onInteractionModeChange((evt) => seen.push(evt));
  try {
    setInteractionMode('grab', { source: 'player' });
    seen.length = 0;
    setInteractionMode('steal', { source: 'mod' });
    assert.equal(getInteractionMode(), 'steal');
    assert.equal(getInteractionModeSource(), 'mod');
    assert.equal(seen.length, 1);
    assert.equal(seen[0].source, 'mod');

    const hit = { key: 'foe:1', distance: 1.5 };
    const targets = [{ key: 'foe:1', peaceful: true }];
    assert.equal(peacefulFoePass(hit, targets, 2.0, 'steal'), null, 'mod auto-steal yields to door behind peaceful NPC');

    // Claim same mode as player -> fires listener with source: 'player'
    setInteractionMode('steal', { source: 'player' });
    assert.equal(getInteractionModeSource(), 'player');
    assert.equal(seen.length, 2);
    assert.equal(seen[1].source, 'player');
    assert.equal(peacefulFoePass(hit, targets, 2.0, 'steal'), hit, 'manual player steal targets peaceful NPC');
  } finally {
    off();
    setInteractionMode('grab', { source: 'player' });
  }
});

test('W3a: hostMagic uses readiedRawSp/readiedFreeCast and .some() for disabled schools', () => {
  const src = fs.readFileSync('src/scenes/hostMagic.js', 'utf8');
  assert.match(src, /let readiedRawSp = 0;/);
  assert.match(src, /let readiedFreeCast = false;/);
  assert.match(src, /realEffects\.some\(\(e\) => e\.type >= 57 && e\.type <= 62\)/);
  assert.match(src, /realEffects\.some\(\(e\) => e\.type >= 63 && e\.type <= 66\)/);
  assert.match(src, /resolveCastPayment\(playerEntity, sp, readiedRawSp, \{ free: false, isFreeCast: readiedFreeCast \}\)/);
});

test('W3b: stealth-auto-steal restores interaction mode on cleanup', () => {
  _resetModPluginApi();
  try {
    setInteractionMode('grab', { source: 'player' });
    const player = { isPlayer: true, health: 100, maxHealth: 100, fatigue: 6400, maxFatigue: 6400, magicka: 100, maxMagicka: 100, items: [], equip: { slots: {} } };
    setModApiContext({ player, world: { gameMinutes: 0, isInterior: false, biome: 'temperate' } });
    const api = createModApi('stealth-auto-steal');
    initStealthAutoSteal(api);
    emitModEvent('player:crouchChanged', { crouching: true, prev: false });
    assert.equal(getInteractionMode(), 'steal');
    cleanupModResources('stealth-auto-steal');
    assert.equal(getInteractionMode(), 'grab', 'onCleanup restores previous interaction mode');
  } finally {
    _resetModPluginApi();
    setInteractionMode('grab', { source: 'player' });
  }
});

test('W3b: magicka-regeneration respects noRegenSpellPoints and stamina-regeneration caps at effectiveMaxFatigue', () => {
  _resetModPluginApi();
  setPref('fatigueMode', 'classicPlus');
  try {
    const player = {
      isPlayer: true,
      health: 100,
      maxHealth: 100,
      fatigue: 4992,
      maxFatigue: 6400,
      magicka: 10,
      maxMagicka: 100,
      stats: { willpower: 80 },
      survival: { borrowed: { hunger: 1280 } },
      career: { abilityFlagsAndSpellPointsBitfield: SPECIAL_ABILITY_BITS.noRegenSpellPoints },
      items: [],
      equip: { slots: {} },
    };
    setModApiContext({ player, world: { gameMinutes: 0, isInterior: false, biome: 'temperate' } });
    initMagickaRegen(createModApi('magicka-regeneration'));
    initStaminaRegen(createModApi('stamina-regeneration'));

    emitModEvent('secondTick', { dt: 5 });
    assert.equal(player.magicka, 10, 'Atronach does not passively regen magicka');
    assert.equal(player.fatigue, 5120, 'stamina regen caps at C&C effectiveMaxFatigue (80 * 64 = 5120)');
  } finally {
    resetPrefs();
    _resetModPluginApi();
  }
});

test('W3b: desert-frost respects climateWard/warmth and deltaMinutes; weapons-reforged scales fatigue & skips undead', () => {
  _resetModPluginApi();
  try {
    const player = {
      isPlayer: true,
      health: 100,
      maxHealth: 100,
      fatigue: 6400,
      maxFatigue: 6400,
      magicka: 100,
      maxMagicka: 100,
      activeEffects: [{ kind: 'dffClimateWard', customEffectKey: 'dff:climate_ward', ended: false }],
      _mods: { warmth: 12 },
      items: [],
      equip: { slots: {} },
    };
    setModApiContext({ player, world: { gameMinutes: 22 * 60, isInterior: false, biome: 'desert' } });
    loadClassicPlugin('mods/examples/desert-frost/plugin.js')(createModApi('desert-frost'));
    loadClassicPlugin('mods/examples/weapons-reforged/plugin.js')(createModApi('weapons-reforged'));

    emitModEvent('worldTick', { deltaMinutes: 10 });
    assert.equal(player.fatigue, 6400, 'climateWard/warmth protects against desert frost');

    // Ebony siphon skips undead skeleton, drains living target x64
    const skeleton = { isPlayer: false, isClass: false, careerIndex: 15, fatigue: 6400, maxFatigue: 6400 };
    emitModEvent('combatAttackResolved', { attacker: player, target: skeleton, weapon: { material: 7 }, damage: 10, hit: true });
    assert.equal(skeleton.fatigue, 6400, 'ebony siphon does not drain undead');

    const bandit = { isPlayer: false, isClass: true, careerIndex: 130, fatigue: 6400, maxFatigue: 6400 };
    emitModEvent('combatAttackResolved', { attacker: player, target: bandit, weapon: { material: 7 }, damage: 10, hit: true });
    assert.equal(bandit.fatigue, 6400 - 10 * 64, 'ebony siphon drains living target in 64x fatigue units');
  } finally {
    _resetModPluginApi();
  }
});

test('W3b: duelists-flow uses pause-safe secondTick decay and wayfarers-kit/steel-and-sinew/blood-tithe hygiene', () => {
  _resetModPluginApi();
  try {
    const player = { isPlayer: true, health: 100, maxHealth: 100, fatigue: 6400, maxFatigue: 6400, magicka: 100, maxMagicka: 100, items: [], equip: { slots: {} } };
    setModApiContext({ player, world: { gameMinutes: 0, isInterior: false, biome: 'temperate' } });
    initDuelistsFlow(createModApi('duelists-flow'));
    emitModEvent('combatAttackResolved', { attacker: player, hit: true });
    emitModEvent('secondTick', { dt: 2 });
    const srcDf = fs.readFileSync('mods/examples/duelists-flow/plugin.js', 'utf8');
    assert.doesNotMatch(srcDf, /Date\.now\(\)/, 'duelists-flow no longer uses wall-clock Date.now()');
    assert.match(srcDf, /n >= getTranceThreshold\(\)/);

    const wkItems = JSON.parse(fs.readFileSync('mods/examples/wayfarers-kit/items.json', 'utf8'));
    assert.equal(wkItems[0].stackable, true);
    const sasManifest = JSON.parse(fs.readFileSync('mods/examples/steel-and-sinew/manifest.json', 'utf8'));
    assert.match(sasManifest.description, /armor-class stamina drain/i);
    const btSrc = fs.readFileSync('mods/examples/blood-tithe/plugin.js', 'utf8');
    assert.match(btSrc, /\+\$\{fatAmt\} FP/);
    const bmSrc = fs.readFileSync('mods/examples/blood-magic/plugin.js', 'utf8');
    assert.match(bmSrc, /onChange\?\.\('grantStarterSpell'/);
  } finally {
    _resetModPluginApi();
  }
});
