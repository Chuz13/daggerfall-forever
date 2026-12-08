import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import {
  CONJURATION_SKILL,
  CONJURATION_EFFECTS,
  BOUND_WEAPON_SUBTYPES,
  conjurationEnabled,
  conjurationMaxSummons,
  boundWeaponMaterialForSkill,
  boundOverchargeBonus,
  conjurationState,
  conjureBoundWeapon,
  conjureBoundArrows,
  restoreBoundSnapshot,
  dismissBoundWeapon,
  conjurationHudChips,
  builtinConjurationSpells,
  registerBuiltinConjuration,
} from '../../src/systems/skills/builtinConjuration.js';
import {
  allActiveSkillIds,
  governingStatForCustomSkill,
  getTrainersFor,
} from '../../src/systems/skills.js';
import {
  SPELL_MAKER_EFFECTS,
  spellMakerGroups,
  spellMakerSubgroups,
  effectByKey,
} from '../../src/systems/spell/spellEffects.js';
import {
  allowedTargetsOf,
  TARGET_FLAGS_SELF,
} from '../../src/systems/spell/spellMaker.js';
import { calculateCastCost } from '../../src/systems/spellcost.js';
import {
  applySpell,
  planarVolleyPower,
} from '../../src/systems/effects.js';
import { FEATURES, checkFeatures } from '../../src/systems/features.js';
import { whereIs } from '../../src/ui/settings/settingsMap.js';
import { WEAPONS, WEAPON_MATERIALS } from '../../src/characters/weapons.js';
import { createWeapon, armorOfMaterial } from '../../src/combat/enemyEquipment.js';
import { ARMOR_MATERIAL } from '../../src/systems/armorMaterials.js';
import { EQUIP_SLOTS, equipTableOf, equipItem, lowerCondition } from '../../src/systems/equip.js';
import { spendAmmoFor, ammoCountFor } from '../../src/systems/inventory.js';
import { removeExpiredItems } from '../../src/systems/createItem.js';
import { itemFindings } from '../../src/systems/item/itemLaw.js';
import { calculateAttackDamage } from '../../src/combat/formulas.js';
import { snapshotPlayer, restorePlayer } from '../../src/systems/save/save.js';
import { getConsoleCommand } from '../../src/systems/consoleCommands.js';
import { playerEntity } from '../../src/characters/playerEntity.js';
import { statusTip } from '../../src/ui/hud/statusTips.js';
import { effectRows } from '../../src/ui/enhanced/enhancedHud.js';
import { statusTiles } from '../../src/ui/hud/hudStatus.js';
import { setPref, _resetForTests as resetPrefs } from '../../src/systems/uiPrefs.js';
import * as tm from '../../src/systems/textManager.js';

const origSpells = playerEntity.spells;
const origActive = playerEntity.activeEffects;
const origCustomSkills = playerEntity.customSkills;
const origItems = playerEntity.items;
const origEquip = playerEntity.equip;
const origConjuration = playerEntity.conjuration;

function resetTestPlayer() {
  playerEntity.spells = [];
  playerEntity.activeEffects = [];
  playerEntity.customSkills = {};
  playerEntity.items = [];
  playerEntity.equip = undefined;
  playerEntity.conjuration = null;
  playerEntity.stats = {
    strength: 50,
    intelligence: 60,
    willpower: 50,
    agility: 50,
    endurance: 50,
    personality: 50,
    speed: 50,
    luck: 50,
  };
  playerEntity.level = 5;
  playerEntity.health = 100;
  playerEntity.maxHealth = 100;
}

afterEach(() => {
  resetPrefs();
  tm._resetTextManagerForTests();
  playerEntity.spells = origSpells;
  playerEntity.activeEffects = origActive;
  playerEntity.customSkills = origCustomSkills;
  playerEntity.items = origItems;
  playerEntity.equip = origEquip;
  playerEntity.conjuration = origConjuration;
  registerBuiltinConjuration();
});

test('Conjuration default-ON registration, settings contract, and toggling', () => {
  registerBuiltinConjuration();
  assert.equal(conjurationEnabled(), true);
  assert.ok(allActiveSkillIds().includes(CONJURATION_SKILL));
  assert.equal(governingStatForCustomSkill(CONJURATION_SKILL), 'intelligence');
  assert.ok(getTrainersFor('MagesGuild').some((d) => d.id === CONJURATION_SKILL));

  // Settings contract
  const loc = whereIs('feat:dff-conjuration');
  assert.equal(loc?.tab?.id, 'dff');
  assert.equal(loc?.section?.id, 'customSkills');
  const feat = FEATURES.find((f) => f.id === 'dff-conjuration');
  assert.ok(feat);
  assert.equal(feat.control.initial, true);
  assert.deepEqual(checkFeatures([feat]), []);

  // Static SPELL_MAKER_EFFECTS stays 103
  assert.equal(SPELL_MAKER_EFFECTS.length, 103);
  assert.ok(spellMakerGroups().includes('Conjuration'));

  // Toggle OFF hides skill and Spellmaker group
  setPref('dffConjuration', false);
  assert.equal(conjurationEnabled(), false);
  assert.equal(allActiveSkillIds().includes(CONJURATION_SKILL), false);
  assert.equal(spellMakerGroups().includes('Conjuration'), false);

  // Toggle ON restores
  setPref('dffConjuration', true);
  assert.equal(conjurationEnabled(), true);
  assert.ok(allActiveSkillIds().includes(CONJURATION_SKILL));
});

test('Summon cap curve (1/2/3/4) and Bound Weapon material tier + Overcharge scaling', () => {
  assert.equal(conjurationMaxSummons(0), 1);
  assert.equal(conjurationMaxSummons(69), 1);
  assert.equal(conjurationMaxSummons(70), 2);
  assert.equal(conjurationMaxSummons(99), 2);
  assert.equal(conjurationMaxSummons(100), 3);
  assert.equal(conjurationMaxSummons(199), 3);
  assert.equal(conjurationMaxSummons(200), 4);
  assert.equal(conjurationMaxSummons(250), 4);

  assert.equal(boundWeaponMaterialForSkill(5), WEAPON_MATERIALS.Silver);
  assert.equal(boundWeaponMaterialForSkill(25), WEAPON_MATERIALS.Dwarven);
  assert.equal(boundWeaponMaterialForSkill(45), WEAPON_MATERIALS.Mithril);
  assert.equal(boundWeaponMaterialForSkill(65), WEAPON_MATERIALS.Ebony);
  assert.equal(boundWeaponMaterialForSkill(85), WEAPON_MATERIALS.Daedric);

  assert.deepEqual(boundOverchargeBonus(100), { hitBonus: 0, dmgBonus: 0 });
  const over150 = boundOverchargeBonus(150);
  assert.equal(over150.hitBonus, 10);
  assert.equal(over150.dmgBonus, 6);
});

test('Bound Weapon 1H preserves shield, sets glowSet/weight/unbreakable, and passes itemLaw', () => {
  resetTestPlayer();
  playerEntity.customSkills[CONJURATION_SKILL] = { value: 65, uses: 0, recentlyRaised: false };

  const realSword = createWeapon(WEAPONS.Longsword, WEAPON_MATERIALS.Steel, () => 0.5);
  realSword.uid = '1111222233334444';
  const realShield = armorOfMaterial(109, ARMOR_MATERIAL.Steel);
  realShield.uid = '5555666677778888';
  playerEntity.items.push(realSword, realShield);
  equipItem(playerEntity, realSword, EQUIP_SLOTS.RightHand);
  equipItem(playerEntity, realShield, EQUIP_SLOTS.LeftHand);

  const res = conjureBoundWeapon(playerEntity, 1, { nowMinutes: 100, rounds: 10 });
  assert.ok(res?.item);
  assert.equal(res.material, WEAPON_MATERIALS.Ebony);
  assert.equal(res.item.weightInKg, 0);
  assert.equal(res.item.glowSet, 'edge2');
  assert.equal(res.item.boundConjured, true);
  assert.deepEqual(itemFindings(res.item), []);
  assert.equal(lowerCondition(res.item, 999, playerEntity), false);

  const slots = equipTableOf(playerEntity);
  assert.equal(slots[EQUIP_SLOTS.RightHand], res.item);
  assert.equal(slots[EQUIP_SLOTS.LeftHand], realShield);

  // Expiry restores realSword
  removeExpiredItems(playerEntity, 200);
  assert.equal(slots[EQUIP_SLOTS.RightHand], realSword);
  assert.equal(slots[EQUIP_SLOTS.LeftHand], realShield);
});

test('Bound 2H chaining (Sword+Shield -> Bound Bow -> Bound Battleaxe -> expiry) restores original Sword+Shield', () => {
  resetTestPlayer();
  playerEntity.customSkills[CONJURATION_SKILL] = { value: 85, uses: 0, recentlyRaised: false };

  const realSword = createWeapon(WEAPONS.Longsword, WEAPON_MATERIALS.Silver, () => 0.5);
  realSword.uid = 'aaaa1111bbbb2222';
  const realShield = armorOfMaterial(109, ARMOR_MATERIAL.Steel);
  realShield.uid = 'cccc3333dddd4444';
  playerEntity.items.push(realSword, realShield);
  equipItem(playerEntity, realSword, EQUIP_SLOTS.RightHand);
  equipItem(playerEntity, realShield, EQUIP_SLOTS.LeftHand);

  // Cast Bound Bow (2H) -> displaces both Sword and Shield
  const bowRes = conjureBoundWeapon(playerEntity, 7, { nowMinutes: 50, rounds: 10 });
  assert.equal(bowRes.item.material, WEAPON_MATERIALS.Daedric);
  const slots = equipTableOf(playerEntity);
  assert.equal(slots[EQUIP_SLOTS.RightHand], bowRes.item);
  assert.equal(slots[EQUIP_SLOTS.LeftHand], null);

  // Chain into Bound Battleaxe (2H) -> must NOT overwrite original Sword+Shield snapshot
  const axeRes = conjureBoundWeapon(playerEntity, 3, { nowMinutes: 52, rounds: 12 });
  assert.notEqual(axeRes.item, bowRes.item);
  assert.equal(playerEntity.items.includes(bowRes.item), false);
  assert.equal(slots[EQUIP_SLOTS.RightHand], axeRes.item);

  // Recasting same Bound Battleaxe refreshes duration without duplicating
  const countBefore = playerEntity.items.length;
  const refreshRes = conjureBoundWeapon(playerEntity, 3, { nowMinutes: 55, rounds: 20 });
  assert.equal(refreshRes.refreshed, true);
  assert.equal(playerEntity.items.length, countBefore);
  assert.equal(axeRes.item.timeForItemToDisappear, 75);

  // Expiry restores BOTH original Sword and Shield
  removeExpiredItems(playerEntity, 100);
  assert.equal(slots[EQUIP_SLOTS.RightHand], realSword);
  assert.equal(slots[EQUIP_SLOTS.LeftHand], realShield);
});

test('Manual equip of real weapon dissipates Bound Weapon and clears snapshot', () => {
  resetTestPlayer();
  const realSword = createWeapon(WEAPONS.Longsword, WEAPON_MATERIALS.Steel, () => 0.5);
  realSword.uid = '1234567890abcdef';
  playerEntity.items.push(realSword);
  equipItem(playerEntity, realSword, EQUIP_SLOTS.RightHand);

  const bound = conjureBoundWeapon(playerEntity, 0, { nowMinutes: 10, rounds: 10 });
  assert.equal(equipTableOf(playerEntity)[EQUIP_SLOTS.RightHand], bound.item);

  // Player manually equips realSword in inventory
  equipItem(playerEntity, realSword, EQUIP_SLOTS.RightHand);
  assert.equal(equipTableOf(playerEntity)[EQUIP_SLOTS.RightHand], realSword);
  assert.equal(playerEntity.items.includes(bound.item), false);
  const st = conjurationState(playerEntity);
  assert.equal(st.boundWeaponUid, null);
  assert.equal(st.prevRightUid, null);
});

test('Bound Arrows + Planar Volley: spendAmmoFor consumes bound arrows first with shot.summoned and pierces immunities', () => {
  resetTestPlayer();
  playerEntity.customSkills[CONJURATION_SKILL] = { value: 50, uses: 0, recentlyRaised: false };

  const realBow = createWeapon(WEAPONS.Long_Bow, WEAPON_MATERIALS.Iron, () => 0.5);
  const realArrows = createWeapon(WEAPONS.Arrow, 0, () => 0.5);
  realArrows.stackCount = 5;
  playerEntity.items.push(realBow, realArrows);
  equipItem(playerEntity, realBow, EQUIP_SLOTS.RightHand);

  const quiverSpell = builtinConjurationSpells().find((s) => s.index === -2305);
  assert.ok(quiverSpell);
  const out = applySpell(quiverSpell, 5, playerEntity, {}, () => 0.5);
  assert.ok(out.conjureBoundArrows);
  assert.ok(planarVolleyPower(playerEntity) > 0);

  const arrowRes = conjureBoundArrows(playerEntity, {
    nowMinutes: 100,
    rounds: out.conjureBoundArrows.rounds,
    magnitude: out.conjureBoundArrows.magnitude,
  });
  assert.ok(arrowRes.count >= 20);
  assert.deepEqual(itemFindings(arrowRes.item), []);
  assert.equal(ammoCountFor(playerEntity.items, realBow), 5 + arrowRes.count);

  // spendAmmoFor prioritizes conjured arrows and marks shot.summoned = true
  const shot = {};
  assert.equal(spendAmmoFor(playerEntity.items, realBow, shot), true);
  assert.equal(shot.summoned, true);
  assert.equal(realArrows.stackCount, 5);

  // Planar Volley allows Iron bow to damage Daedric-gated enemy (minMetalToHit: 9)
  const ghostFoe = {
    isPlayer: false,
    level: 5,
    health: 100,
    maxHealth: 100,
    minMetalToHit: 9,
    armorValues: [100, 100, 100, 100, 100, 100, 100],
    stats: { strength: 50, intelligence: 50, willpower: 50, agility: 50, endurance: 50, personality: 50, speed: 50, luck: 50 },
  };
  const dmg = calculateAttackDamage(playerEntity, ghostFoe, {
    weapon: realBow,
    toHitMod: 200,
    rolls: () => 0.01,
  });
  assert.ok(dmg > 0);

  // Status tip formats cleanly via HUD tile
  const tiles = statusTiles({ spells: effectRows(playerEntity) });
  const tip = statusTip(tiles[0], playerEntity);
  assert.ok(tip?.lines?.some((l) => /Planar Volley/i.test(l)));
});

test('Save/load preserves Bound Weapon and snapshot, and expiry after reload restores real gear', () => {
  resetTestPlayer();
  const realSword = createWeapon(WEAPONS.Longsword, WEAPON_MATERIALS.Mithril, () => 0.5);
  realSword.uid = 'feedfacecafebeef';
  playerEntity.items.push(realSword);
  equipItem(playerEntity, realSword, EQUIP_SLOTS.RightHand);

  conjureBoundWeapon(playerEntity, 1, { nowMinutes: 100, rounds: 10 });
  const snap = snapshotPlayer(playerEntity);

  resetTestPlayer();
  restorePlayer(playerEntity, snap);
  const slots = equipTableOf(playerEntity);
  assert.equal(slots[EQUIP_SLOTS.RightHand]?.boundConjured, true);
  assert.equal(slots[EQUIP_SLOTS.RightHand]?.glowSet, 'edge2');
  assert.equal(playerEntity.conjuration?.prevRightUid, 'feedfacecafebeef');

  // Expiry after reload restores realSword
  removeExpiredItems(playerEntity, 200);
  assert.equal(slots[EQUIP_SLOTS.RightHand]?.uid, 'feedfacecafebeef');
});

test('Spell Maker exposes Conjuration effects with Self target, and HUD chips + console commands work', () => {
  resetTestPlayer();
  const groups = spellMakerGroups();
  assert.ok(groups.includes('Conjuration'));
  const subs = spellMakerSubgroups('Conjuration');
  assert.equal(subs.length, BOUND_WEAPON_SUBTYPES.length + 1);

  const bladeKey = `${CONJURATION_EFFECTS.BoundWeapon},1`;
  const bladeFx = effectByKey(bladeKey);
  assert.ok(bladeFx);
  assert.equal(allowedTargetsOf(CONJURATION_EFFECTS.BoundWeapon, 1), TARGET_FLAGS_SELF);

  const customSpell = {
    effects: [{ type: CONJURATION_EFFECTS.BoundWeapon, subType: 1, durationBase: 8, durationMod: 2, durationPerLevel: 2 }],
    rangeType: 0,
    element: 4,
    customSchool: CONJURATION_SKILL,
  };
  const cost = calculateCastCost(customSpell, playerEntity);
  assert.ok(cost.sp > 0);

  // HUD chips
  conjureBoundWeapon(playerEntity, 1, { nowMinutes: 100, rounds: 10 });
  conjureBoundArrows(playerEntity, { nowMinutes: 100, rounds: 10, magnitude: 10 });
  const chips = conjurationHudChips(playerEntity, 102);
  assert.equal(chips.length, 2);
  assert.equal(chips[0].key, 'mod:conjuration:weapon');
  assert.equal(chips[1].key, 'mod:conjuration:arrows');

  // Console commands
  const msg = getConsoleCommand('conjure_spells').callback([]);
  assert.ok(msg.includes('5'));
  const stMsg = getConsoleCommand('conjure_status').callback([]);
  assert.ok(stMsg.includes('Conjuration='));
});

test('All 26 locale files contain Conjuration keys', () => {
  const dirs = readdirSync('locales').filter((d) => !d.startsWith('.'));
  assert.equal(dirs.length, 26);
  const required = [
    'features.dffConjuration.title',
    'skill.dff.conjuration',
    'spell.dff.boundBlade',
    'spell.dff.boundBow',
    'spell.dff.boundQuiver',
    'status.planarVolley',
  ];
  for (const lang of dirs) {
    const csv = readFileSync(join('locales', lang, 'Port_Strings.csv'), 'utf8');
    for (const k of required) {
      assert.ok(csv.includes(`${k},`), `${lang} missing ${k}`);
    }
  }
});
