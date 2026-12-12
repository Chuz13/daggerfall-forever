// @ts-check
import '../modsOff.js';
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  ALCHEMY_EFFECTS,
  alchemyEffectById,
  buildAlchemyEffectEntry,
} from '../../src/systems/alchemy/alchemyEffects.js';
import {
  VANILLA_INGREDIENT_EFFECTS,
  ingredientEffectsOf,
} from '../../src/systems/alchemy/alchemyIngredients.js';
import {
  evaluateSkyrimMix,
  resolveSkyrimMix,
  mintAlchemyBottle,
  inspectIngredient,
  canInspectIngredient,
  inspectSlotsForRank,
  computePoisonDurationS,
  isSkyrimAlchemyOn,
  alchemyProgressionMode,
  getAlchemySkillContext,
  computeAlchemyPotentChance,
  awardAlchemyProgression,
  ALCHEMY_MAX_PRICE,
} from '../../src/systems/alchemy/alchemyEngine.js';
import {
  ALCHEMY_SKILL,
  alchemySkillEnabled,
  alchemyBasePowerCurve,
  alchemyReagentSaveChance,
  alchemyBasePotentChance,
} from '../../src/systems/skills/builtinAlchemy.js';
import {
  knownMask,
  knownEffectsOf,
  discoverEffect,
  hasFailedPair,
  learnFromRecipeScroll,
  resetAlchemyKnowledge,
  revealAllAlchemyEffects,
} from '../../src/systems/alchemy/alchemyStore.js';
import {
  isPoisonableWeapon,
  pickPoisonTargetWeapon,
  applyPoisonToWeapon,
  tickWeaponPoisons,
  triggerWeaponPoisonStrike,
  isTargetImmuneToAlchemyPoison,
  weaponPoisonHudChips,
  _resetWeaponPoisonForTests,
} from '../../src/systems/alchemy/weaponPoison.js';
import { stacksWith } from '../../src/systems/inventory.js';
import { quickslotKey } from '../../src/systems/quickslots.js';
import { validLootItem } from '../../src/systems/loot/loot.js';
import { itemFindings } from '../../src/systems/item/itemLaw.js';
import { potionMacroName, itemLongName } from '../../src/systems/item/itemInfo.js';
import { applySpell } from '../../src/systems/effects.js';
import { PORT_SPECS } from '../../src/ui/enhanced/enhancedPorts.js';
import { PotionMakerWindow } from '../../src/ui/potionMakerWindow.js';
import { useItem } from '../../src/systems/useItem.js';
import {
  classifyTacticalConsumable,
  setTacticalConsumeHost,
  stepTacticalConsume,
  cancelTacticalConsume,
  tacticalConsumeDebugState,
} from '../../src/combat/tacticalConsume.js';
import { snapshotPlayer } from '../../src/systems/save/save.js';
import { ELIXIR_OF_UNLIFE_RECIPE, POTION_RECIPES, potionRecipeKey } from '../../src/systems/potions.js';
import { EQUIP_SLOTS } from '../../src/systems/equip.js';
import { HAND_WRAPS_TEMPLATE } from '../../src/characters/handWrapsIds.js';
import { PISTOLET_TEMPLATE, THUNDERLOCK_TEMPLATE } from '../../src/characters/thunderlockIds.js';
import { registerVirtualMod, setModEnabled, _resetModRegistry } from '../../src/systems/mods/modRegistry.js';
import { syncModData, registerModItemBridge, _resetModDataSync } from '../../src/systems/mods/modDataSync.js';
import { stockShopShelf } from '../../src/systems/shopStock.js';
import { srand } from '../../src/formats/dfRandom.js';
import { BUILDING_TYPES } from '../../src/world/buildingNames.js';
import { isIngredientTemplate } from '../../src/ui/native/nativeInventory.js';
import { whereIs } from '../../src/ui/settings/settingsMap.js';
import { FEATURES, checkFeature } from '../../src/systems/features.js';
import { setPref, _resetForTests } from '../../src/systems/uiPrefs.js';
import {
  setActiveOfflineRecord,
  getActiveOfflineRecord,
  setOfflineProfessionRank,
  _resetOfflineProfessionsForTests,
} from '../../src/systems/offlineProfessions.js';
import { modSaveRecords, restoreModSaveRecords } from '../../src/systems/modSaveData.js';
import { executeConsoleCommand } from '../../src/systems/consoleCommands.js';
import { playerEntity } from '../../src/characters/playerEntity.js';
import { setItemFields, mintCondition, registerCustomTemplates } from '../../src/systems/item/itemTemplates.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

beforeEach(() => {
  resetAlchemyKnowledge();
  _resetWeaponPoisonForTests();
  _resetModRegistry();
  _resetModDataSync();
  _resetOfflineProfessionsForTests();
  _resetForTests();
});

test('all 78 vanilla ingredients have 4 distinct valid effects and every effect has >= 5 ingredients', () => {
  const counts = new Map(ALCHEMY_EFFECTS.map((e) => [e.id, 0]));
  for (let i = 0; i <= 77; i++) {
    const spec = VANILLA_INGREDIENT_EFFECTS[i];
    assert.ok(spec, `Missing vanilla ingredient ${i}`);
    assert.equal(spec.effects.length, 4, `Ingredient ${i} must have 4 effects`);
    assert.equal(new Set(spec.effects).size, 4, `Ingredient ${i} effects must be distinct`);
    for (const eid of spec.effects) {
      const def = alchemyEffectById(eid);
      assert.ok(def, `Ingredient ${i} references unknown effect '${eid}'`);
      counts.set(eid, (counts.get(eid) ?? 0) + 1);
      const entry = buildAlchemyEffectEntry(def, 10, 5);
      assert.ok(Number.isInteger(entry.type));
    }
  }
  for (const [eid, n] of counts) {
    assert.ok(n >= 5, `Effect '${eid}' only appears on ${n} ingredients (need >= 5)`);
  }
});

test('mixing 2-3 ingredients discovers shared effects, enforces Purity at 75+, caps price, and preserves Elixir of Unlife', () => {
  const player = {
    stats: { intelligence: 60 },
    skills: new Array(35).fill(30),
    items: [],
    health: 100,
  };
  // 16 Red Berries + 42 Troll's Blood -> both share restoreHealth
  const res = resolveSkyrimMix([16, 42], { playerEntity: player, atStation: true, rolls: () => 0.99 });
  assert.equal(res.kind, 'mixed');
  assert.equal(res.bottleKind, 'potion');
  assert.ok(res.effects.some((e) => e.id === 'restoreHealth'));
  assert.ok(res.newlyDiscovered >= 2);
  assert.ok(knownEffectsOf(16).includes('restoreHealth'));
  assert.ok(knownEffectsOf(42).includes('restoreHealth'));
  assert.ok(res.value >= 15 && res.value <= ALCHEMY_MAX_PRICE);

  // Failed mix records tried pair
  const fail = resolveSkyrimMix([3, 30], { playerEntity: player }); // Diamond vs Aloe
  assert.equal(fail.kind, 'failed');
  assert.equal(hasFailedPair(3, 30), true);

  // Purity passive at rank >= 75 strips opposite-polarity side effects
  // 41 Spider's Venom (freeAction+, paralyze-, lingeringPoison-, damageHealth-) + 47 Giant Scorpion Stinger (curePoison+, damageHealth-, paralyze-, lingeringPoison-)
  // Also 65 Mercury (restoreHealth+, fortifySpeed+, damageHealth-, lingeringPoison-) + 23 Red Poppy (restoreHealth+, fortifyStrength+, damageFatigue-, lingeringPoison-)
  setPref('alchemyProgression', 'professions');
  setActiveOfflineRecord({
    tracks: { provisioning: { profession: 'provisioning', xp: 60000, rank: 80, specs: { 50: 'brewer', 100: null } } },
    stores: {},
    carried: {},
    made: { crafts: [], works: [], brews: [] },
  });
  const pureRes = evaluateSkyrimMix([65, 23], { playerEntity: player });
  setPref('alchemyProgression', 'csf');
  assert.equal(pureRes.kind, 'mixed');
  assert.equal(pureRes.purified, true);
  assert.equal(pureRes.impure, false);
  assert.ok(pureRes.effects.every((e) => alchemyEffectById(e.id)?.polarity === alchemyEffectById(pureRes.effects[0].id)?.polarity));

  // Elixir of Unlife exact 4-ingredient ritual takes priority
  const elixirRes = evaluateSkyrimMix([...ELIXIR_OF_UNLIFE_RECIPE.ingredients], { playerEntity: player });
  assert.equal(elixirRes.kind, 'recipe');
  assert.equal(elixirRes.key, potionRecipeKey(ELIXIR_OF_UNLIFE_RECIPE.ingredients));
});

test('inspectIngredient respects rank caps, protects quest/locked/enchanted items, and never kills player', () => {
  assert.equal(inspectSlotsForRank(0), 1);
  assert.equal(inspectSlotsForRank(25), 2);
  assert.equal(inspectSlotsForRank(50), 3);
  assert.equal(inspectSlotsForRank(75), 4);

  const player = { stats: { intelligence: 10 }, skills: new Array(35).fill(0), health: 1 };
  const pack = [
    { group: 'PlantIngredients1', templateIndex: 43, stackCount: 3 }, // Snake Venom (slot 0 resistPoison, slot 1 damageHealth)
    { group: 'PlantIngredients1', templateIndex: 16, stackCount: 1, questItem: true },
    { group: 'PlantIngredients1', templateIndex: 16, stackCount: 1, locked: true },
  ];

  assert.equal(canInspectIngredient(pack[1], player), false);
  assert.equal(canInspectIngredient(pack[2], player), false);
  assert.equal(canInspectIngredient(pack[0], player), true);

  const r1 = inspectIngredient(pack[0], pack, {
    playerEntity: player,
    applySelfEffect: () => {
      player.health = -50;
    },
  });
  assert.equal(r1.ok, true);
  assert.equal(r1.slotIndex, 0);
  assert.equal(pack[0].stackCount, 2);
  assert.equal(player.health, 1, 'non-lethal guard keeps player at >= 1 HP');

  // Second inspect at rank < 25 refuses due to rank cap
  const r2 = inspectIngredient(pack[0], pack, { playerEntity: player });
  assert.equal(r2.ok, false);
  assert.equal(r2.reason, 'rankCap');
});

test('learnFromRecipeScroll reveals matching reagent properties without consuming scroll', () => {
  const healing = POTION_RECIPES.find((r) => r.name === 'healing');
  assert.ok(healing);
  const key = potionRecipeKey(healing.ingredients);
  const res = learnFromRecipeScroll(key);
  assert.ok(res && res.learnedCount > 0);
  assert.ok(knownEffectsOf(16).includes('restoreHealth'));
});

test('timed weapon poisons: Dual Wield auto-pick, Bound Weapon, Hand Wraps/gun refusal, Per-Target ICD, immunity, pause freeze, Rest evaporation', () => {
  assert.equal(computePoisonDurationS(0), 45);
  assert.equal(computePoisonDurationS(50, { brewer: true }), 90);
  assert.equal(computePoisonDurationS(100, { potent: 40 }), 147);

  const swordR = { group: 'Weapons', templateIndex: 120, name: 'Iron Longsword' };
  const daggerL = { group: 'Weapons', templateIndex: 113, name: 'Iron Dagger', boundConjured: true, timeForItemToDisappear: 60 };
  const wraps = { group: 'Weapons', templateIndex: HAND_WRAPS_TEMPLATE, name: 'Hand Wraps' };
  const pistolet = { group: 'Weapons', templateIndex: PISTOLET_TEMPLATE, name: 'Pistolet' };
  const thunderlock = { group: 'Weapons', templateIndex: THUNDERLOCK_TEMPLATE, name: 'Thunderlock' };

  assert.equal(isPoisonableWeapon(swordR), true);
  assert.equal(isPoisonableWeapon(daggerL), true);
  assert.equal(isPoisonableWeapon(wraps), false);
  assert.equal(isPoisonableWeapon(pistolet), false);
  assert.equal(isPoisonableWeapon(thunderlock), false);

  const entity = {
    isPlayer: true,
    equip: {
      slots: {
        [EQUIP_SLOTS.RightHand]: swordR,
        [EQUIP_SLOTS.LeftHand]: daggerL,
      },
    },
    items: [swordR, daggerL],
  };

  const poisonA = mintAlchemyBottle({
    bottleKind: 'poison',
    name: 'Poison of Damage Health',
    sig: 'x:damageHealth:25:0:d60',
    effects: [{ id: 'damageHealth', mag: 25, dur: 0 }],
    durationS: 60,
    value: 40,
    art: { archive: 205, record: 14 },
  });
  const poisonB = mintAlchemyBottle({
    bottleKind: 'poison',
    name: 'Poison of Paralyze',
    sig: 'x:paralyze:0:3:d45',
    effects: [{ id: 'paralyze', mag: 0, dur: 3 }],
    durationS: 45,
    value: 65,
    art: { archive: 205, record: 14 },
  });

  // Tactical consume classification
  const cls = classifyTacticalConsumable(poisonA);
  assert.equal(cls?.sub, 'poison');

  // Dual Wield auto-pick: first Right, then Left
  const t1 = pickPoisonTargetWeapon(entity);
  assert.equal(t1, swordR);
  assert.equal(applyPoisonToWeapon(t1, poisonA), true);

  const t2 = pickPoisonTargetWeapon(entity);
  assert.equal(t2, daggerL);
  assert.equal(applyPoisonToWeapon(t2, poisonB), true);

  // HUD chip shows canonical modChips schema for both hands
  const chips = weaponPoisonHudChips(entity);
  assert.equal(chips.length, 1);
  assert.equal(chips[0].key, 'mod:alchemy:poison');
  assert.equal(chips[0].kind, 'buff');
  assert.equal(chips[0].glyph, 'poison');
  assert.equal(chips[0].foot, '45s');
  assert.ok(chips[0].meta && Array.isArray(chips[0].lines) && chips[0].lines.length === 2);
  assert.ok(chips[0].tipFoot.includes('R 60s') && chips[0].tipFoot.includes('L 45s'));

  // Lawful item check on both bottle & coated weapon
  assert.deepEqual(itemFindings(poisonA), []);
  assert.deepEqual(itemFindings(swordR), []);
  assert.ok(validLootItem(poisonA), 'alch bottle passes LOOT_DEPTH_MAX & validLootItem');
  assert.ok(validLootItem(swordR), 'alchPoison weapon passes LOOT_DEPTH_MAX & validLootItem');

  // Per-Target ICD on strike
  const bandit = { isPlayer: false, name: 'Bandit' };
  const undead = { isPlayer: false, isUndead: true, name: 'Draugr Lord' };
  const construct = { isPlayer: false, isConstruct: true, name: 'Centurion Spider' };
  assert.equal(isTargetImmuneToAlchemyPoison(undead), true);
  assert.equal(isTargetImmuneToAlchemyPoison(construct), true);

  const casted = [];
  const castOnFoe = (tgt, bundle) => casted.push({ tgt, bundle });
  assert.equal(triggerWeaponPoisonStrike(entity, bandit, swordR, { nowMs: 1000, castOnFoe }), true);
  assert.equal(casted.length, 1);
  // Second hit 500ms later is blocked by 2.5s ICD
  assert.equal(triggerWeaponPoisonStrike(entity, bandit, swordR, { nowMs: 1500, castOnFoe }), false);
  // After 2.5s ICD expires, procs again
  assert.equal(triggerWeaponPoisonStrike(entity, bandit, swordR, { nowMs: 3600, castOnFoe }), true);
  // Undead immune
  assert.equal(triggerWeaponPoisonStrike(entity, undead, swordR, { nowMs: 5000, castOnFoe }), false);

  // Tick timer & Rest evaporation
  tickWeaponPoisons(entity, 0, 100);
  tickWeaponPoisons(entity, 10, 101);
  assert.equal(Math.round(swordR.alchPoison.remainingS), 50);
  // Fast travel / Rest jump (+60 mins) evaporates both
  tickWeaponPoisons(entity, 0, 161);
  assert.equal(swordR.alchPoison, undefined);
  assert.equal(daggerL.alchPoison, undefined);
});

test('useItem supports Dual Wield chooseTarget for poisons', () => {
  const swordR = { group: 'Weapons', templateIndex: 120, name: 'Iron Longsword' };
  const daggerL = { group: 'Weapons', templateIndex: 113, name: 'Iron Dagger' };
  const bottle = mintAlchemyBottle({
    bottleKind: 'poison',
    name: 'Poison of Damage Health',
    sig: 'x:damageHealth:20:0:d45',
    effects: [{ id: 'damageHealth', mag: 20, dur: 0 }],
    durationS: 45,
    value: 35,
    art: { archive: 205, record: 14 },
  });
  const entity = {
    equip: { slots: { [EQUIP_SLOTS.RightHand]: swordR, [EQUIP_SLOTS.LeftHand]: daggerL } },
    items: [bottle, swordR, daggerL],
  };
  const ask = useItem(bottle, entity.items, { entity, chooseTarget: true });
  assert.equal(ask.kind, 'chooseTarget');
  assert.equal(ask.targets.length, 2);
  assert.equal(ask.labels.length, 2);
  assert.ok(ask.title);

  const applied = useItem(bottle, entity.items, { entity, chooseTarget: true, target: daggerL });
  assert.equal(applied.kind, 'poisonApplied');
  assert.ok(daggerL.alchPoison);
  assert.equal(entity.items.includes(bottle), false);
});

test('stacksWith, quickslotKey, potionMacroName, and saveData round-trip behave cleanly', () => {
  const b1 = mintAlchemyBottle({
    bottleKind: 'potion',
    name: 'Potion of Restore Health',
    sig: 'p:restoreHealth:28:0',
    effects: [{ id: 'restoreHealth', mag: 28, dur: 0 }],
    value: 35,
    art: { archive: 205, record: 15 },
  });
  const b2 = mintAlchemyBottle({
    bottleKind: 'potion',
    name: 'Potion of Restore Health',
    sig: 'p:restoreHealth:28:0',
    effects: [{ id: 'restoreHealth', mag: 28, dur: 0 }],
    value: 35,
    art: { archive: 205, record: 15 },
  });
  const b3 = mintAlchemyBottle({
    bottleKind: 'potion',
    name: 'Potion of Restore Magicka',
    sig: 'p:restoreMagicka:24:0',
    effects: [{ id: 'restoreMagicka', mag: 24, dur: 0 }],
    value: 35,
    art: { archive: 205, record: 12 },
  });

  assert.equal(stacksWith(b1, b2), true);
  assert.equal(stacksWith(b1, b3), false);
  assert.equal(quickslotKey(b1), quickslotKey(b2));
  assert.notEqual(quickslotKey(b1), quickslotKey(b3));
  assert.equal(potionMacroName(b1), 'Potion of Restore Health');

  // Legacy bottle quickslot key unchanged
  const legacy = { group: 'UselessItems1', templateIndex: 83, potionRecipeKey: 12345 };
  assert.equal(quickslotKey(legacy).includes('|a'), false);

  // Save/load round-trip
  discoverEffect(16, 0);
  const saved = modSaveRecords();
  resetAlchemyKnowledge();
  assert.equal(knownMask(16), 0);
  restoreModSaveRecords(saved);
  assert.equal(knownMask(16), 1);
});

test('Mod API v2: apothecary-elixirs loads tinted modded ingredients, stocks Alchemist without PRNG drift, and stays save-safe when disabled', () => {
  const manifest = JSON.parse(readFileSync(join(root, 'mods/examples/apothecary-elixirs/manifest.json'), 'utf8'));
  const potionsJson = readFileSync(join(root, 'mods/examples/apothecary-elixirs/potions.json'), 'utf8');
  const ingredientsJson = readFileSync(join(root, 'mods/examples/apothecary-elixirs/ingredients.json'), 'utf8');

  // Baseline shop stock without mod
  const lcg = (s) => () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  srand(42);
  const baseStock = stockShopShelf(
    { buildingType: BUILDING_TYPES.Alchemist, quality: 10 },
    { level: 10 },
    { rolls: lcg(42), shelfIndex: 0 },
  );

  registerVirtualMod(manifest, {
    'potions.json': potionsJson,
    'ingredients.json': ingredientsJson,
  });
  syncModData();

  assert.equal(isIngredientTemplate(9301), true);
  assert.deepEqual(ingredientEffectsOf(9301), ['invisibility', 'restoreMagicka', 'chameleon', 'silence']);

  srand(42);
  const modStock = stockShopShelf(
    { buildingType: BUILDING_TYPES.Alchemist, quality: 10 },
    { level: 10 },
    { rolls: lcg(42), shelfIndex: 0 },
  );
  assert.equal(modStock.length, baseStock.length + 3);
  for (let i = 0; i < baseStock.length; i++) {
    assert.equal(modStock[i].templateIndex, baseStock[i].templateIndex, 'no PRNG drift on existing shelf items');
  }

  // Brew using modded ingredient 9301 + vanilla 39 Ectoplasm (share invisibility & restoreMagicka)
  const modMix = resolveSkyrimMix([9301, 39], { playerEntity: { stats: { intelligence: 50 }, skills: new Array(35).fill(30) } });
  assert.equal(modMix.kind, 'mixed');
  const bottle = mintAlchemyBottle(modMix);

  // Disable mod and verify bottle does not crash
  setModEnabled('apothecary-elixirs', false);
  syncModData();
  assert.equal(isIngredientTemplate(9301), false);
  assert.equal(potionMacroName(bottle), modMix.name);
});

test('Settings contract: feat:skyrim-alchemy registered in DFF -> Alchemy and toggles live', () => {
  const entry = FEATURES.find((f) => f.id === 'skyrim-alchemy');
  assert.ok(entry);
  assert.deepEqual(checkFeature(entry), []);
  const loc = whereIs('feat:skyrim-alchemy');
  assert.equal(loc?.tab?.id, 'dff');
  assert.equal(loc?.section?.id, 'alchemy');

  assert.equal(isSkyrimAlchemyOn(), true);
  setPref('skyrimAlchemy', false);
  assert.equal(isSkyrimAlchemyOn(), false);
  setPref('skyrimAlchemy', true);
  assert.equal(isSkyrimAlchemyOn(), true);
  revealAllAlchemyEffects();
});

test('QA regression fixes: basics.affinity immunity, paralyze ICD on miss, poison spell-defense bypass, Diamond name, mod bridge replay, Inspect selection', () => {
  // 1. basics.affinity Undead / Construct immunity
  assert.equal(isTargetImmuneToAlchemyPoison({ isPlayer: false, basics: { affinity: 'Undead' } }), true);
  assert.equal(isTargetImmuneToAlchemyPoison({ isPlayer: false, basics: { affinity: 'Construct' } }), true);
  assert.equal(isTargetImmuneToAlchemyPoison({ isPlayer: false, basics: { affinity: 'Animal' } }), false);

  // 2. Paralyze ICD does not lock out on saved/resisted miss, but arms on hit
  const sword = { group: 'Weapons', templateIndex: 120, name: 'Steel Dagger' };
  const player = { isPlayer: true, equip: { slots: { [EQUIP_SLOTS.RightHand]: sword } } };
  const paraBottle = mintAlchemyBottle({
    bottleKind: 'poison',
    name: 'Poison of Paralyze',
    sig: 'x:paralyze:0:3:d45',
    effects: [{ id: 'paralyze', mag: 0, dur: 3 }],
    durationS: 45,
    value: 65,
    art: { archive: 205, record: 14 },
  });
  applyPoisonToWeapon(sword, paraBottle);
  const foe = { isPlayer: false, name: 'Bandit' };
  let missCount = 0;
  assert.equal(
    triggerWeaponPoisonStrike(player, foe, sword, {
      nowMs: 1000,
      castOnFoe: () => {
        missCount++;
        return { paralyzed: 0, saved: 1 };
      },
    }),
    true,
  );
  // Immediately allowed again because paralyze missed/saved
  assert.equal(
    triggerWeaponPoisonStrike(player, foe, sword, {
      nowMs: 1500,
      castOnFoe: () => {
        missCount++;
        return { paralyzed: 1 };
      },
    }),
    true,
  );
  assert.equal(missCount, 2);
  // Now locked out for 10s ICD after landing
  assert.equal(
    triggerWeaponPoisonStrike(player, foe, sword, {
      nowMs: 2500,
      castOnFoe: () => ({ paralyzed: 1 }),
    }),
    false,
  );

  // 3. bundleType: 'poison' bypasses Spell Absorption / Reflection / Resistance in applySpell
  const def = alchemyEffectById('damageHealth');
  assert.ok(def);
  const poisonBundle = {
    name: 'Poison of Damage Health',
    rangeType: 1,
    element: 2,
    bundleType: 'poison',
    effects: [buildAlchemyEffectEntry(def, 20, 0)],
  };
  const spellResistantFoe = {
    isPlayer: false,
    health: 100,
    maxHealth: 100,
    stats: { willpower: 10, endurance: 10 },
    career: {},
    activeEffects: [{ kind: 'spellResistance', magnitude: 100 }],
  };
  let hurtTotal = 0;
  const spellOut = applySpell(
    poisonBundle,
    5,
    spellResistantFoe,
    { hurt: (n) => { hurtTotal += n; } },
    () => 0.99,
    { entity: player },
    { bypassSavingThrows: false, bypassChance: false },
  );
  assert.equal(spellOut.resisted ?? 0, 0);
  assert.ok(hurtTotal > 0);

  // 4. Diamond (templateIndex 3) never gets (northern)/(southern) suffix even with PlantIngredients1 group
  assert.equal(
    itemLongName({ group: 'PlantIngredients1', templateIndex: 3, name: 'Diamond' }),
    'Diamond',
  );
  assert.equal(
    itemLongName({ group: 'PlantIngredients1', templateIndex: 16, name: 'Red Berries' }),
    'Red Berries (northern)',
  );

  // 5. registerModItemBridge replays synced mod ingredients when registered after syncModData()
  const manifest = JSON.parse(readFileSync(join(root, 'mods/examples/apothecary-elixirs/manifest.json'), 'utf8'));
  const ingredientsJson = readFileSync(join(root, 'mods/examples/apothecary-elixirs/ingredients.json'), 'utf8');
  registerVirtualMod(manifest, { 'ingredients.json': ingredientsJson });
  syncModData();
  const replayed = [];
  registerModItemBridge({
    registerCustomTemplates: (rows) => replayed.push(...rows),
  });
  assert.ok(replayed.some((r) => r.index === 9301 && r.name === 'Moonshadow Blossom'));

  // 6. potionMaker Inspect target follows clicked ingredient (_selectedInspectId)
  const pack = [
    { group: 'PlantIngredients1', templateIndex: 20, name: 'Yellow Rose', stackCount: 3 },
    { group: 'PlantIngredients1', templateIndex: 16, name: 'Red Berries', stackCount: 4 },
  ];
  let inspectedIdx = null;
  const win = new PotionMakerWindow({
    packItems: () => pack,
    wagonItems: () => [],
    gold: () => 100,
    entity: { stats: { intelligence: 50 }, skills: new Array(35).fill(0) },
    mixSkyrim: () => ({ ok: false }),
    inspectItem: (it) => {
      inspectedIdx = it.templateIndex;
      return { ok: true, text: 'Inspected' };
    },
  });
  const view1 = PORT_SPECS.potionMaker.view(win);
  const rowsBlock = view1.blocks.find((b) => b.type === 'cols').cols[0][0];
  rowsBlock.items[1].act(); // Click Red Berries (16)
  const view2 = PORT_SPECS.potionMaker.view(win);
  const actionsBlock = view2.blocks.find((b) => b.type === 'cols').cols[1][2];
  const inspectBtn = actionsBlock.items[0];
  assert.ok(inspectBtn.label.includes('Red Berries'));
  inspectBtn.act();
  assert.equal(inspectedIdx, 16);
});

test('modded ingredient 9301 (Moonshadow Blossom) passes itemLaw and alch give / additem', () => {
  const manifest = JSON.parse(readFileSync(join(root, 'mods/examples/apothecary-elixirs/manifest.json'), 'utf8'));
  const ingredientsJson = readFileSync(join(root, 'mods/examples/apothecary-elixirs/ingredients.json'), 'utf8');
  registerVirtualMod(manifest, { 'ingredients.json': ingredientsJson });
  registerModItemBridge({ registerCustomTemplates });
  syncModData();

  const moon = mintCondition(setItemFields({ group: 'PlantIngredients1', templateIndex: 9301, stackCount: 5 }));
  assert.deepEqual(itemFindings(moon), []);
  assert.ok(validLootItem(moon) !== null);

  const savedItems = playerEntity.items.slice();
  try {
    playerEntity.items.length = 0;
    const out = executeConsoleCommand('alch', ['give']);
    assert.ok(out.includes('Moonshadow Blossom'), `Expected Moonshadow Blossom in: ${out}`);
    assert.ok(playerEntity.items.some((it) => it.templateIndex === 9301));

    const searchWin = new PotionMakerWindow({
      packItems: () => playerEntity.items,
      wagonItems: () => [],
      gold: () => 100,
      entity: playerEntity,
      mixSkyrim: () => ({ ok: false }),
      inspectItem: () => ({ ok: true, text: '' }),
    });
    searchWin._alchemySearch = 'moons';
    const searchView = PORT_SPECS.potionMaker.view(searchWin);
    const listCol = searchView.blocks.find((b) => b.type === 'cols').cols[0][0];
    assert.ok(listCol.items.some((it) => it.label.includes('Moonshadow Blossom')));

    playerEntity.items.length = 0;
    const addOut = executeConsoleCommand('additem', ['9301', '3']);
    assert.ok(addOut.includes('Moonshadow Blossom'), `Expected Moonshadow Blossom in: ${addOut}`);
    const granted = playerEntity.items.find((it) => it.templateIndex === 9301);
    assert.equal(granted?.stackCount, 3);

    playerEntity.items.length = 0;
    const addByNameOut = executeConsoleCommand('additem', ['moonshadow', '3']);
    assert.ok(addByNameOut.includes('Moonshadow Blossom'), `Expected Moonshadow Blossom in: ${addByNameOut}`);
    const grantedByName = playerEntity.items.find((it) => it.templateIndex === 9301);
    assert.equal(grantedByName?.stackCount, 3);
  } finally {
    playerEntity.items.length = 0;
    playerEntity.items.push(...savedItems);
  }
});

test('feat:alchemy-progression, CSF dff:alchemy skill, quadratic scaling, triple-reagent +25%, and dynamic chanceBase', () => {
  const entry = FEATURES.find((f) => f.id === 'alchemy-progression');
  assert.ok(entry);
  assert.deepEqual(checkFeature(entry), []);
  const loc = whereIs('feat:alchemy-progression');
  assert.equal(loc?.tab?.id, 'dff');
  assert.equal(loc?.section?.id, 'alchemy');

  // Default is CSF mode
  assert.equal(alchemyProgressionMode(), 'csf');
  assert.equal(alchemySkillEnabled(), true);

  setPref('alchemyProgression', 'professions');
  assert.equal(alchemyProgressionMode(), 'professions');
  assert.equal(alchemySkillEnabled(), false);
  setPref('alchemyProgression', 'csf');
  assert.equal(alchemySkillEnabled(), true);

  // Curve checkpoints
  assert.ok(Math.abs(alchemyBasePowerCurve(0) - 0.65) < 1e-6);
  assert.ok(Math.abs(alchemyBasePowerCurve(50) - 1.75) < 1e-6);
  assert.ok(Math.abs(alchemyBasePowerCurve(100) - 3.5) < 1e-6);
  assert.equal(alchemyReagentSaveChance(0), 0);
  assert.equal(alchemyReagentSaveChance(100), 25);
  assert.equal(alchemyBasePotentChance(0), 0);
  assert.equal(alchemyBasePotentChance(25), 5);
  assert.equal(alchemyBasePotentChance(50), 10);
  assert.equal(alchemyBasePotentChance(75), 18);
  assert.equal(alchemyBasePotentChance(100), 28);

  // Compare novice (1) vs grandmaster (100) CSF alchemy
  const novice = { stats: { intelligence: 50 }, customSkills: { [ALCHEMY_SKILL]: { value: 1, uses: 0 } } };
  const master = { stats: { intelligence: 100 }, customSkills: { [ALCHEMY_SKILL]: { value: 100, uses: 0 } } };

  // 16 Red Berries + 42 Troll's Blood -> restoreHealth (2x)
  const novMix = evaluateSkyrimMix([16, 42], { playerEntity: novice });
  const masMix = evaluateSkyrimMix([16, 42], { playerEntity: master });
  assert.equal(novMix.kind, 'mixed');
  assert.equal(masMix.kind, 'mixed');
  assert.ok(masMix.effects[0].mag > novMix.effects[0].mag * 4, '100 Alchemy + 100 INT should vastly outscale rank 1');
  assert.equal(novMix.count, 2);
  assert.equal(masMix.count, 3);

  // Triple-reagent concentration (+25%): 16 Red Berries + 42 Troll's Blood + 65 Mercury all share restoreHealth
  const triMix = evaluateSkyrimMix([16, 42, 65], { playerEntity: master });
  assert.equal(triMix.kind, 'mixed');
  assert.equal(triMix.hasConcentrated, true);
  const masRh = masMix.effects.find((e) => e.id === 'restoreHealth')?.mag ?? 0;
  const triRh = triMix.effects.find((e) => e.id === 'restoreHealth')?.mag ?? 0;
  assert.ok(triRh > masRh, '3-reagent match should boost magnitude by +25%');

  // Dynamic chanceBase on Paralyze (41 Spider's Venom + 47 Giant Scorpion Stinger)
  const novPoison = evaluateSkyrimMix([41, 47], { playerEntity: novice });
  const masPoison = evaluateSkyrimMix([41, 47], { playerEntity: master });
  const novParalyze = novPoison.effects.find((e) => e.id === 'paralyze');
  const masParalyze = masPoison.effects.find((e) => e.id === 'paralyze');
  assert.ok(novParalyze && masParalyze);
  assert.ok(masParalyze.chance > novParalyze.chance);
  assert.equal(masParalyze.chance, 100);

  // awardAlchemyProgression tallies CSF skill uses in CSF mode
  const prevUses = novice.customSkills[ALCHEMY_SKILL].uses;
  awardAlchemyProgression(novice, { action: 'brew', atStation: true, newlyDiscovered: 1 });
  assert.ok(novice.customSkills[ALCHEMY_SKILL].uses > prevUses);

  // setskill alchemy console command updates CSF skill
  const prevVal = playerEntity.customSkills?.[ALCHEMY_SKILL]?.value ?? 5;
  try {
    const cmdOut = executeConsoleCommand('setskill', ['alchemy', '80']);
    assert.ok(cmdOut.includes('80'), cmdOut);
    assert.equal(getAlchemySkillContext(playerEntity).rank, 80);
  } finally {
    executeConsoleCommand('setskill', ['alchemy', String(prevVal)]);
  }
});

test('Variant A Professions mode: Herbalism governs Inspect/save/purity bonus, Provisioning governs brewing', () => {
  setPref('alchemyProgression', 'professions');
  setActiveOfflineRecord({
    tracks: {
      provisioning: { profession: 'provisioning', xp: 1000, rank: 10, specs: { 50: null, 100: null } },
      herbalism: { profession: 'herbalism', xp: 64000, rank: 80, specs: { 50: null, 100: null } },
    },
    stores: {},
    carried: {},
    made: { crafts: [], works: [], brews: [] },
  });

  const player = { stats: { intelligence: 50 }, skills: new Array(35).fill(0), health: 100 };
  const ctx = getAlchemySkillContext(player);
  assert.equal(ctx.source, 'professions');
  assert.equal(ctx.brewRank, 10);
  assert.equal(ctx.herbRank, 80);
  assert.equal(ctx.inspectSlots, 4);
  assert.equal(ctx.reagentSaveChance, 20);
  assert.ok(ctx.herbPurityMult > 1.15);
  assert.equal(computeAlchemyPotentChance(ctx, { atStation: false }), 8);

  // Inspect can unlock slot 1+ even when Provisioning is 10, because Herbalism is 80
  const pack = [{ group: 'PlantIngredients1', templateIndex: 16, stackCount: 5 }];
  assert.equal(inspectIngredient(pack[0], pack, { playerEntity: player }).ok, true);
  assert.equal(inspectIngredient(pack[0], pack, { playerEntity: player }).ok, true);

  // Reagent conservation triggers when roll is below reagentSaveChance (20%)
  const savedMix = resolveSkyrimMix([16, 42], { playerEntity: player, rolls: () => 0.05 });
  assert.equal(savedMix.kind, 'mixed');
  assert.ok(savedMix.savedIndex >= 0 && savedMix.savedIndex < 2);

  // awardAlchemyProgression routes Inspect -> Herbalism XP, Brew -> Provisioning + Herbalism XP
  const beforeProv = getActiveOfflineRecord().tracks.provisioning.xp;
  const beforeHerb = getActiveOfflineRecord().tracks.herbalism.xp;
  awardAlchemyProgression(player, { action: 'inspect' });
  assert.ok(getActiveOfflineRecord().tracks.herbalism.xp > beforeHerb);
  assert.equal(getActiveOfflineRecord().tracks.provisioning.xp, beforeProv);
  awardAlchemyProgression(player, { action: 'brew', atStation: true, newlyDiscovered: 1 });
  assert.ok(getActiveOfflineRecord().tracks.provisioning.xp > beforeProv);

  // Console command `alch prof` sets rank
  assert.equal(setOfflineProfessionRank('herbalism', 95), 95);
  const profOut = executeConsoleCommand('alch', ['prof', 'provisioning', '75']);
  assert.ok(profOut.includes('75'));
  assert.equal(getAlchemySkillContext(player).brewRank, 75);
});

test('Audit regression fixes: arrow refusal, Dual Wield tactical poison chooseTarget, cauldron reconcile/dedup, snapshotPlayer deep-clone, DrainAttribute dur=0', () => {
  // 1. Arrows (ammunition) cannot be poisoned
  assert.equal(isPoisonableWeapon({ group: 'Weapons', templateIndex: 131, name: 'Arrow' }), false);

  // 2. DrainAttribute effects have dur === 0 (permanent until healed, not phantom 6r)
  const drainMix = evaluateSkyrimMix([41, 70], { playerEntity: { stats: { intelligence: 50 }, customSkills: { 'dff:alchemy': { value: 50, uses: 0 } } } });
  const drainEff = drainMix.effects?.find((e) => e.id === 'drainSpeed' || e.id === 'drainStrength' || e.id === 'drainAgility');
  if (drainEff) assert.equal(drainEff.dur, 0);
  const directDrain = alchemyEffectById('drainSpeed');
  assert.equal(directDrain?.baseDur, 0);

  // 3. Dual Wield + tacticalConsumables in combat: chooseTarget prompts BEFORE starting 1.3s channel, then uses brewed name
  setPref('tacticalConsumables', true);
  const tacticalMsgs = [];
  setTacticalConsumeHost({ inCombat: () => true, say: (m) => tacticalMsgs.push(m) });
  try {
    const right = { group: 'Weapons', templateIndex: 120, name: 'Iron Longsword', equipSlot: EQUIP_SLOTS.RightHand };
    const left = { group: 'Weapons', templateIndex: 113, name: 'Iron Dagger', equipSlot: EQUIP_SLOTS.LeftHand };
    const poison = {
      group: 'UselessItems1',
      templateIndex: 83,
      name: 'Glass Bottle',
      stackCount: 1,
      alch: { kind: 'poison', name: 'Venom of Paralyze', durationS: 60, effects: [{ id: 'damageHealth', mag: 30, dur: 0 }] },
    };
    const ent = {
      health: 100,
      items: [right, left, poison],
      equip: { slots: { [EQUIP_SLOTS.RightHand]: right, [EQUIP_SLOTS.LeftHand]: left } },
    };
    const rPick = useItem(poison, ent.items, { entity: ent, chooseTarget: true });
    assert.equal(rPick.kind, 'chooseTarget');
    const rChannel = useItem(poison, ent.items, { entity: ent, target: left, chooseTarget: true });
    assert.equal(rChannel.kind, 'consuming');
    assert.equal(tacticalConsumeDebugState().sub, 'poison');
    for (let i = 0; i < 15; i++) stepTacticalConsume(0.1, { entity: ent, inCombat: () => true });
    assert.equal(left.alchPoison?.name, 'Venom of Paralyze');
    assert.ok(tacticalMsgs.some((m) => m.includes('Venom of Paralyze')));
  } finally {
    cancelTacticalConsume();
    setTacticalConsumeHost(null);
    setPref('tacticalConsumables', false);
  }

  // 4. PotionMakerWindow reconcileCauldron + Mixing mode deduplication
  const pack = [
    { group: 'PlantIngredients1', templateIndex: 16, name: 'Red Berries', stackCount: 1 },
    { group: 'PlantIngredients1', templateIndex: 42, name: "Troll's Blood", stackCount: 2 },
  ];
  const win = new PotionMakerWindow({
    packItems: () => pack,
    wagonItems: () => [],
    gold: () => 100,
    entity: { stats: { intelligence: 50 }, customSkills: { 'dff:alchemy': { value: 50, uses: 0 } } },
    mixSkyrim: () => ({ ok: false }),
    inspectItem: () => {
      pack.splice(0, 1); // Inspect consumed last Red Berries
      return { ok: true, text: 'Discovered' };
    },
  });
  win.cauldron.push({ ...pack[0], stackCount: 1 }, { ...pack[0], stackCount: 1 }, { ...pack[1], stackCount: 1 });
  win._alchemyMode = 'recipes';
  const viewRec = PORT_SPECS.potionMaker.view(win);
  const modeChips = viewRec.blocks.find((b) => b.type === 'chips');
  modeChips.items[0].act(); // Switch to Mixing (3) -> must deduplicate 16
  assert.equal(win.cauldron.filter((c) => c.templateIndex === 16).length, 1);

  const viewMix = PORT_SPECS.potionMaker.view(win);
  const actionsBlock = viewMix.blocks.find((b) => b.type === 'cols').cols[1][2];
  actionsBlock.items[0].act(); // Inspect Red Berries (removes last unit from pack)
  assert.equal(win.cauldron.some((c) => c.templateIndex === 16), false, 'reconcileCauldron removes consumed reagent from cauldron');

  // 5. snapshotPlayer deep-clones alchPoison so subsequent ticking does not mutate snapshot
  const sword = {
    group: 'Weapons',
    templateIndex: 120,
    name: 'Iron Longsword',
    equipSlot: EQUIP_SLOTS.RightHand,
    alchPoison: { name: 'Venom', remainingS: 60, maxS: 60, effects: [{ id: 'damageHealth', mag: 25, dur: 0 }] },
  };
  const snapEnt = {
    name: 'Hero',
    level: 1,
    stats: { strength: 50, intelligence: 50, willpower: 50, agility: 50, endurance: 50, personality: 50, speed: 50, luck: 50 },
    skills: new Array(35).fill(30),
    skillUses: new Array(35).fill(0),
    items: [sword],
    equip: { slots: { [EQUIP_SLOTS.RightHand]: sword } },
  };
  const snap = snapshotPlayer(snapEnt);
  tickWeaponPoisons(snapEnt, 10);
  assert.equal(sword.alchPoison.remainingS, 50);
  assert.equal(snap.items[0].alchPoison.remainingS, 60);
});

test('bundled example mods have zero item/ingredient template index collisions and load together cleanly', () => {
  const examplesRoot = join(root, 'mods/examples');
  const seen = new Map();
  for (const modDir of readdirSync(examplesRoot)) {
    for (const file of ['items.json', 'ingredients.json']) {
      const fp = join(examplesRoot, modDir, file);
      if (!existsSync(fp)) continue;
      const parsed = JSON.parse(readFileSync(fp, 'utf8'));
      const list = Array.isArray(parsed) ? parsed : (parsed.items ?? parsed.ingredients ?? []);
      for (const row of list) {
        assert.ok(Number.isInteger(row.index), `${modDir}/${file} entry missing integer index`);
        assert.equal(
          seen.has(row.index),
          false,
          `Duplicate template index ${row.index} across bundled mods: ${seen.get(row.index)} vs ${modDir}/${file}`,
        );
        seen.set(row.index, `${modDir}/${file} (${row.name})`);
      }
    }
  }

  const apothecaryManifest = JSON.parse(readFileSync(join(examplesRoot, 'apothecary-elixirs/manifest.json'), 'utf8'));
  const ingredientsJson = readFileSync(join(examplesRoot, 'apothecary-elixirs/ingredients.json'), 'utf8');
  const wayfarersManifest = JSON.parse(readFileSync(join(examplesRoot, 'wayfarers-kit/manifest.json'), 'utf8'));
  const wayfarersItemsJson = readFileSync(join(examplesRoot, 'wayfarers-kit/items.json'), 'utf8');

  registerVirtualMod(apothecaryManifest, { 'ingredients.json': ingredientsJson });
  registerVirtualMod(wayfarersManifest, { 'items.json': wayfarersItemsJson });
  registerModItemBridge({ registerCustomTemplates });
  syncModData();

  const savedItems = playerEntity.items.slice();
  try {
    playerEntity.items.length = 0;
    const out = executeConsoleCommand('alch', ['give']);
    assert.ok(out.includes('Moonshadow Blossom'), `Expected Moonshadow Blossom in: ${out}`);
    assert.equal(out.includes("Wayfarer's Tonic"), false, `Unexpected Wayfarer's Tonic in alch give: ${out}`);

    const moonItem = playerEntity.items.find((it) => it.templateIndex === 9301);
    assert.ok(moonItem && moonItem.group === 'PlantIngredients1');
    const tonicOut = executeConsoleCommand('additem', ['9101', '2']);
    assert.ok(tonicOut.includes("Wayfarer's Tonic"), `Expected Wayfarer's Tonic in: ${tonicOut}`);
    const tonicItem = playerEntity.items.find((it) => it.templateIndex === 9101);
    assert.ok(tonicItem && tonicItem.group === 'MiscItems');
  } finally {
    playerEntity.items.length = 0;
    playerEntity.items.push(...savedItems);
  }
});
