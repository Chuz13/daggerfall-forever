import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import {
  CONJURATION_SKILL,
  CONJURATION_EFFECTS,
  BOUND_WEAPON_SUBTYPES,
  SUMMON_CREATURE_SUBTYPES,
  conjurationEnabled,
  conjurationMaxSummons,
  conjurationSummonScale,
  boundWeaponMaterialForSkill,
  boundOverchargeBonus,
  conjurationState,
  conjureBoundWeapon,
  conjureBoundArrows,
  restoreBoundSnapshot,
  dismissBoundWeapon,
  summonConjurationAlly,
  tickConjurationSummons,
  activeConjurationSummons,
  applyConjurationSummonStrength,
  conjurationSummonParty,
  dismissAllConjurationSummons,
  markPlanarTarget,
  isPlanarMarked,
  isBanishableEntity,
  conjurationHudChips,
  builtinConjurationSpells,
  registerBuiltinConjuration,
} from '../../src/systems/skills/builtinConjuration.js';
import { createPlayerMagic } from '../../src/scenes/hostMagic.js';
import { MOBILE_TYPES } from '../../src/characters/mobile/mobileTypes.js';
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
import { WEAPON_HANDS } from '../../src/characters/equipRules.js';
import { flyerStandFeet } from '../../src/characters/enemy/enemyAnchor.js';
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
const origMasterSkills = playerEntity.masterSkills;
const origMasteredSkills = playerEntity.masteredSkills;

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
  playerEntity.masterSkills = origMasterSkills;
  playerEntity.masteredSkills = origMasteredSkills;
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

  // Chain into Bound War Axe (2H) -> must NOT overwrite original Sword+Shield snapshot
  const axeRes = conjureBoundWeapon(playerEntity, 10, { nowMinutes: 52, rounds: 12 });
  assert.notEqual(axeRes.item, bowRes.item);
  assert.equal(playerEntity.items.includes(bowRes.item), false);
  assert.equal(slots[EQUIP_SLOTS.RightHand], axeRes.item);
  assert.equal(slots[EQUIP_SLOTS.LeftHand], null);

  // Recasting same Bound War Axe refreshes duration without duplicating
  const countBefore = playerEntity.items.length;
  const refreshRes = conjureBoundWeapon(playerEntity, 10, { nowMinutes: 55, rounds: 20 });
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
  assert.equal(subs.length, BOUND_WEAPON_SUBTYPES.length + 1 + SUMMON_CREATURE_SUBTYPES.length + 2);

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
  summonConjurationAlly(playerEntity, 2, { nowMinutes: 100, rounds: 10 });
  const chips = conjurationHudChips(playerEntity, 102);
  assert.equal(chips.length, 3);
  assert.equal(chips[0].key, 'mod:conjuration:weapon');
  assert.equal(chips[1].key, 'mod:conjuration:arrows');
  assert.ok(chips[2].key.startsWith('mod:conjuration:summon:'));

  // Console commands
  const msg = getConsoleCommand('conjure_spells').callback([]);
  assert.ok(msg.includes('12'));
  const stMsg = getConsoleCommand('conjure_status').callback([]);
  assert.ok(stMsg.includes('Conjuration='));
  assert.ok(stMsg.includes('summons=1/1'));
});

test('Summon cap progression (1/2/3/4), auto-replace oldest, scaling, and party adapter', () => {
  resetTestPlayer();
  playerEntity.customSkills[CONJURATION_SKILL] = { value: 50, uses: 0, recentlyRaised: false };

  // Cap = 1 at skill 50: second summon replaces first
  const s1 = summonConjurationAlly(playerEntity, 0, { nowMinutes: 10, rounds: 10 });
  assert.equal(s1.cap, 1);
  assert.equal(s1.activeCount, 1);
  const s2 = summonConjurationAlly(playerEntity, 2, { nowMinutes: 11, rounds: 10 });
  assert.equal(s2.dismissed.length, 1);
  assert.equal(s2.dismissed[0].id, s1.summon.id);
  assert.equal(activeConjurationSummons(playerEntity).length, 1);

  // Cap = 2 at skill 70, 3 at 100, 4 at 200
  playerEntity.customSkills[CONJURATION_SKILL].value = 70;
  summonConjurationAlly(playerEntity, 3, { nowMinutes: 12, rounds: 10 });
  assert.equal(activeConjurationSummons(playerEntity).length, 2);

  playerEntity.customSkills[CONJURATION_SKILL].value = 100;
  summonConjurationAlly(playerEntity, 5, { nowMinutes: 13, rounds: 10 });
  assert.equal(activeConjurationSummons(playerEntity).length, 3);

  playerEntity.masterSkills = true;
  playerEntity.masteredSkills = [CONJURATION_SKILL];
  playerEntity.customSkills[CONJURATION_SKILL].value = 200;
  assert.equal(conjurationSummonScale(200), 2.0);
  const sLord = summonConjurationAlly(playerEntity, 7, { nowMinutes: 14, rounds: 10 });
  assert.equal(activeConjurationSummons(playerEntity).length, 4);
  assert.equal(sLord.summon.maxHealth, 720);

  // applyConjurationSummonStrength clears loot & applies scaled HP/damage
  const bodyEnt = { items: [{ name: 'ShouldBeCleared' }], health: 10, maxHealth: 10 };
  applyConjurationSummonStrength(bodyEnt, sLord.summon, { fresh: true });
  assert.equal(bodyEnt.conjurationSummon, true);
  assert.deepEqual(bodyEnt.items, []);
  assert.equal(bodyEnt.health, 720);

  // Party adapter wake & hurt
  conjurationSummonParty.hurt(null, sLord.summon.id, 0, 720);
  assert.equal(activeConjurationSummons(playerEntity).length, 3);
  // Duplicate summon identity: two Fire Atronachs hurt/knock independently by unique c.name
  playerEntity.customSkills[CONJURATION_SKILL].value = 70;
  const f1 = summonConjurationAlly(playerEntity, 2, { nowMinutes: 200, rounds: 10 });
  const f2 = summonConjurationAlly(playerEntity, 2, { nowMinutes: 200, rounds: 10 });
  assert.notEqual(f1.summon.name, f2.summon.name);
  assert.equal(f1.summon.title, f2.summon.title);
  conjurationSummonParty.hurt('conj', f2.summon.name, 50, f2.summon.maxHealth);
  assert.equal(f1.summon.health, f1.summon.maxHealth);
  assert.equal(f2.summon.health, 50);
  conjurationSummonParty.knock('conj', f2.summon.name);
  assert.equal(activeConjurationSummons(playerEntity).length, 1);
  assert.equal(activeConjurationSummons(playerEntity)[0].id, f1.summon.id);

  tickConjurationSummons(playerEntity, 300);
  assert.equal(activeConjurationSummons(playerEntity).length, 0);
});

test('Planar Mark: Bound Weapon hit marks target, boosts summon damage +25%, and heals summon', () => {
  resetTestPlayer();
  playerEntity.isPlayer = true;
  playerEntity.customSkills[CONJURATION_SKILL] = { value: 60, uses: 0, recentlyRaised: false };

  const bound = conjureBoundWeapon(playerEntity, 1, { nowMinutes: 10, rounds: 10 });
  const sm = summonConjurationAlly(playerEntity, 2, { nowMinutes: 10, rounds: 10 });
  sm.summon.health = Math.floor(sm.summon.maxHealth * 0.5);
  const hpBefore = sm.summon.health;

  const target = {
    isPlayer: false,
    level: 5,
    health: 200,
    maxHealth: 200,
    armorValues: [100, 100, 100, 100, 100, 100, 100],
    stats: { strength: 50, intelligence: 50, willpower: 50, agility: 50, endurance: 50, personality: 50, speed: 50, luck: 50 },
  };

  // Player strikes with Bound Weapon -> triggers Planar Mark + summon heal
  calculateAttackDamage(playerEntity, target, {
    weapon: bound.item,
    toHitMod: 200,
    rolls: () => 0.01,
  });
  assert.equal(isPlanarMarked(target), true);
  assert.ok(sm.summon.health > hpBefore);

  // Summon attacks unmarked vs marked target (+25% damage)
  const summonAttacker = {
    isPlayer: false,
    conjurationSummon: true,
    isClass: false,
    basics: { minDamage: 20, maxDamage: 20, minDamage2: 0, maxDamage2: 0, minDamage3: 0, maxDamage3: 0 },
    skills: new Array(35).fill(80),
    stats: { strength: 50, intelligence: 50, willpower: 50, agility: 50, endurance: 50, personality: 50, speed: 50, luck: 50 },
  };
  const unmarked = { ...target, _planarMarkUntil: 0 };
  const dmgUnmarked = calculateAttackDamage(summonAttacker, unmarked, { toHitMod: 200, rolls: () => 0.01, dfRand: () => 0 });
  const dmgMarked = calculateAttackDamage(summonAttacker, target, { toHitMod: 200, rolls: () => 0.01, dfRand: () => 0 });
  assert.ok(dmgMarked > dmgUnmarked);
});

test('Void Swap & Sever the Pact in hostMagic (self detonate, bound dismiss, targeted Banish)', () => {
  resetTestPlayer();
  playerEntity.isPlayer = true;
  playerEntity.magicka = 50;
  playerEntity.maxMagicka = 200;
  playerEntity.customSkills[CONJURATION_SKILL] = { value: 60, uses: 0, recentlyRaised: false };

  let warpedTo = null;
  const says = [];
  const summonBody = {
    dead: false,
    conjurationSummon: null,
    entity: { name: 'Fire Atronach', team: 'PlayerAlly' },
    ai: { feet: [10, 0, 10], target: null, secondaryTarget: null },
    pos: [10, 0, 10],
  };
  const hostileDamage = [];
  const hostileFoe = {
    dead: false,
    entity: { mobileId: MOBILE_TYPES.Daedroth, team: 'PlayerEnemy', health: 150 },
    ai: { feet: [1, 0, 1], target: null, secondaryTarget: null },
  };
  const summonList = [];
  const magic = createPlayerMagic({
    renderer: {},
    audio: {},
    getTexture: () => null,
    uploadRecord: () => null,
    collider: { raycast: () => Infinity, surfaceHit: () => null, groundNormal: () => [0, 1, 0] },
    playerEntity,
    playerSinks: { hurt: () => {}, heal: () => {} },
    say: (s) => says.push(s),
    surfacePlayer: () => {},
    foes: () => [hostileFoe],
    foeSinks: () => ({ hurt: (n) => hostileDamage.push(n) }),
    absorbCtx: () => ({ inside: false, day: true }),
    warpPlayerPos: (pos) => { warpedTo = [...pos]; },
    getConjurationSummonBodies: () => summonList,
    now: () => 100,
  });

  // 1. Void Swap with active summon
  const sm = summonConjurationAlly(playerEntity, 2, { nowMinutes: 100, rounds: 10 });
  summonBody.conjurationSummon = sm.summon.id;
  summonList.push(summonBody);

  magic.update(0.016, [0, 0, 0]);
  const swapSpell = builtinConjurationSpells().find((s) => s.index === -2311);
  magic.applySpellToPlayer(swapSpell, 5, null, {});
  assert.deepEqual(warpedTo, [10, 0, 10]);
  assert.deepEqual(Array.from(summonBody.ai.feet), [0, 0, 0]);
  assert.ok(playerEntity.activeEffects.some((a) => a.kind === 'shield' && !a.ended));
  assert.equal(hostileFoe.ai.target, summonBody);
  assert.ok(hostileDamage.length > 0);

  // 2. Sever the Pact self-cast detonates summon + refunds mana + banishes Daedroth
  const mpBeforeSever = playerEntity.magicka;
  const dmgCountBefore = hostileDamage.length;
  const severSpell = builtinConjurationSpells().find((s) => s.index === -2312);
  magic.applySpellToPlayer(severSpell, 5, null, {});
  assert.equal(activeConjurationSummons(playerEntity).length, 0);
  assert.ok(playerEntity.magicka > mpBeforeSever);
  assert.ok(hostileDamage.length > dmgCountBefore);

  // 3. Sever the Pact with no summons but active Bound Weapon dismisses & restores real sword
  summonList.length = 0;
  const realSword = createWeapon(WEAPONS.Longsword, WEAPON_MATERIALS.Steel, () => 0.5);
  realSword.uid = '9999888877776666';
  playerEntity.items.push(realSword);
  equipItem(playerEntity, realSword, EQUIP_SLOTS.RightHand);
  conjureBoundWeapon(playerEntity, 1, { nowMinutes: 100, rounds: 10 });
  magic.applySpellToPlayer(severSpell, 5, null, {});
  assert.equal(equipTableOf(playerEntity)[EQUIP_SLOTS.RightHand], realSword);

  // 4. Targeted Banish (66,1) deals 2x damage to banishable entity vs human
  const banishSpell = { ...severSpell, rangeType: 2 };
  const daedraTarget = { mobileId: MOBILE_TYPES.DaedraLord, health: 200 };
  const humanTarget = { mobileId: MOBILE_TYPES.Warrior, health: 200 };
  assert.equal(isBanishableEntity(daedraTarget), true);
  assert.equal(isBanishableEntity(humanTarget), false);
  const dRes = applySpell(banishSpell, 5, daedraTarget, {}, () => 0.5, { entity: playerEntity }, { bypassSavingThrows: true });
  const hRes = applySpell(banishSpell, 5, humanTarget, {}, () => 0.5, { entity: playerEntity }, { bypassSavingThrows: true });
  assert.equal(dRes.damage, hRes.damage * 2);

  // 5. Save/load deep-clones active summons
  summonConjurationAlly(playerEntity, 3, { nowMinutes: 100, rounds: 10 });
  const snap = snapshotPlayer(playerEntity);
  resetTestPlayer();
  restorePlayer(playerEntity, snap);
  assert.equal(activeConjurationSummons(playerEntity).length, 1);
  assert.equal(activeConjurationSummons(playerEntity)[0].mobile, MOBILE_TYPES.IceAtronach);
});

test('All 26 locale files contain genuinely translated Conjuration keys with exact placeholders', () => {
  const dirs = readdirSync('locales').filter((d) => !d.startsWith('.'));
  assert.equal(dirs.length, 26);
  const parseCsv = (raw) => {
    const map = new Map();
    for (const line of raw.split(/\r?\n/)) {
      if (!line) continue;
      const comma = line.indexOf(',');
      if (comma <= 0) continue;
      const k = line.slice(0, comma).trim();
      let v = line.slice(comma + 1).trim();
      if (v.startsWith('"') && v.endsWith('"')) v = v.slice(1, -1).replace(/""/g, '"');
      map.set(k, v);
    }
    return map;
  };
  const placeholdersOf = (s) => (s.match(/\{[a-zA-Z0-9_]+\}/g) || []).sort().join(',');

  const enMap = parseCsv(readFileSync(join('locales', 'en', 'Port_Strings.csv'), 'utf8'));
  const conjKeys = [...enMap.keys()].filter(
    (k) =>
      k.startsWith('features.dffConjuration.') ||
      k.startsWith('skill.dff.conjuration') ||
      k.startsWith('skill.desc.dff.conjuration') ||
      k.startsWith('tooltip.skill.conjuration.') ||
      k.startsWith('material.') ||
      k.startsWith('item.bound.') ||
      k.startsWith('spell.dff.bound') ||
      k.startsWith('spell.dff.conjure') ||
      k === 'spell.dff.voidSwap' ||
      k === 'spell.dff.severPact' ||
      k.startsWith('conjuration.') ||
      k === 'status.planarVolley',
  );
  const proseKeys = [
    'features.dffConjuration.note',
    'skill.desc.dff.conjuration',
    'conjuration.hud.summonDesc',
    'conjuration.sever.none',
    'item.bound.claymore',
    'item.bound.waraxe',
    'item.bound.mace',
  ];
  assert.equal(conjKeys.length, 64);

  for (const lang of dirs) {
    const map = parseCsv(readFileSync(join('locales', lang, 'Port_Strings.csv'), 'utf8'));
    for (const k of conjKeys) {
      assert.ok(map.has(k), `${lang} missing ${k}`);
      assert.equal(
        placeholdersOf(map.get(k)),
        placeholdersOf(enMap.get(k)),
        `${lang} placeholder mismatch on ${k}`,
      );
    }
    if (lang !== 'en') {
      for (const pk of proseKeys) {
        assert.notEqual(map.get(pk), enMap.get(pk), `${lang} did not translate ${pk}`);
      }
    }
  }
});

test('All 12 Bound Weapon subtypes match WEAPON_HANDS, pass itemLaw, preserve/displace shields, and work in Spell Maker', () => {
  assert.equal(BOUND_WEAPON_SUBTYPES.length, 12);
  assert.equal(builtinConjurationSpells().length, 12);
  const subs = spellMakerSubgroups('Conjuration');

  for (const spec of BOUND_WEAPON_SUBTYPES) {
    assert.equal(
      spec.twoHanded,
      WEAPON_HANDS[spec.templateIndex] === 'Both',
      `twoHanded mismatch on ${spec.key}`,
    );
    assert.ok(subs.some((s) => s.subgroup === spec.subgroup), `missing Spell Maker subgroup ${spec.subgroup}`);

    resetTestPlayer();
    playerEntity.customSkills[CONJURATION_SKILL] = { value: 65, uses: 0, recentlyRaised: false };
    const realSword = createWeapon(WEAPONS.Longsword, WEAPON_MATERIALS.Steel, () => 0.5);
    realSword.uid = `real-sw-${spec.subType}`;
    const realShield = armorOfMaterial(109, ARMOR_MATERIAL.Steel);
    realShield.uid = `real-sh-${spec.subType}`;
    playerEntity.items.push(realSword, realShield);
    equipItem(playerEntity, realSword, EQUIP_SLOTS.RightHand);
    equipItem(playerEntity, realShield, EQUIP_SLOTS.LeftHand);

    const customSpell = {
      effects: [{ type: CONJURATION_EFFECTS.BoundWeapon, subType: spec.subType, durationBase: 8, durationMod: 2, durationPerLevel: 2 }],
      rangeType: 0,
      element: 4,
      customSchool: CONJURATION_SKILL,
    };
    const out = applySpell(customSpell, 5, playerEntity, {}, () => 0.5);
    assert.equal(out.conjureBoundWeapons?.length, 1, `applySpell did not emit BoundWeapon for ${spec.subType}`);
    assert.equal(out.conjureBoundWeapons[0].subType, spec.subType);

    const res = conjureBoundWeapon(playerEntity, spec.subType, { nowMinutes: 100, rounds: 10 });
    assert.ok(res?.item, `failed to conjure ${spec.key}`);
    assert.deepEqual(itemFindings(res.item), [], `itemLaw failed on ${spec.key}`);

    const slots = equipTableOf(playerEntity);
    assert.equal(slots[EQUIP_SLOTS.RightHand], res.item);
    if (spec.twoHanded) {
      assert.equal(slots[EQUIP_SLOTS.LeftHand], null, `2H ${spec.key} should displace shield`);
    } else {
      assert.equal(slots[EQUIP_SLOTS.LeftHand], realShield, `1H ${spec.key} should preserve shield`);
    }

    removeExpiredItems(playerEntity, 200);
    assert.equal(slots[EQUIP_SLOTS.RightHand], realSword);
    assert.equal(slots[EQUIP_SLOTS.LeftHand], realShield);
  }
});

test('Flying companion spawn preserves floor-level feet via feetGiven: true instead of sinking into floor', () => {
  const flatCollider = { raycast: () => 0.2 };
  const givenFeet = flyerStandFeet(flatCollider, [5, 0, 5], 1.6, true);
  assert.deepEqual(givenFeet, [5, 0, 5]);
  const unflooredCentre = flyerStandFeet({ raycast: () => Infinity }, [5, 0, 5], 1.6, false);
  assert.deepEqual(unflooredCentre, [5, -0.8, 5]);

  const worldSrc = readFileSync(join('src', 'scenes', 'world.js'), 'utf8');
  assert.match(worldSrc, /const standIn = \(pool\) => \(mobile, feet, o\) => pool\.spawnFoe\(mobile, feet, \{[^}]*feetGiven: true[^}]*\}\)/);
  assert.match(worldSrc, /spawn: \(mobile, feet, o\) => d\.spawnLooseFoe\(mobile, feet, \{[^}]*feetGiven: true[^}]*\}\)/);

  const dungeonSrc = readFileSync(join('src', 'scenes', 'dungeonContext.js'), 'utf8');
  assert.match(dungeonSrc, /async function spawnLooseFoe\([^)]*feetGiven = false/);
  assert.match(dungeonSrc, /buildFoeAt\(e, false, \{ feetGiven \}\)/);
});
