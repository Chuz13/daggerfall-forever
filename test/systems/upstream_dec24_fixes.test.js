import test from 'node:test';
import assert from 'node:assert/strict';

import { B64_CHUNK_BYTES, bytesToBase64 } from '../../src/ai/nav/navmesh.js';
import { isTooLargeForPage, PAGE_BAKE_MAX_CELLS } from '../../src/ai/nav/navClient.js';
import { savingChance, EFFECT_FLAGS, ELEMENTS } from '../../src/systems/spellcast.js';
import { applySpell, isEntityImmuneToParalysis, hasActiveEffect } from '../../src/systems/effects.js';
import { inflictPoison, POISONS } from '../../src/systems/poisons.js';
import { resistanceRows } from '../../src/ui/statsCard.js';
import { newMods } from '../../src/systems/entityMods.js';
import {
  pcaaoArmorPointsReduction,
  pcaaoArmorToHit,
  pcaaoAttackDamage,
  pcaaoModules,
} from '../../src/combat/pcaao.js';
import { weaponOfMaterial } from '../../src/combat/enemyEquipment.js';

function makeQuadFloorSoup(sizeMeters) {
  const positions = new Float32Array([
    0, 0, 0,
    sizeMeters, 0, 0,
    sizeMeters, 0, sizeMeters,
    0, 0, sizeMeters,
  ]);
  const indices = new Uint32Array([0, 1, 2, 0, 2, 3]);
  return { positions, indices, tris: 2 };
}

test('#1972: bytesToBase64 encodes large buffers (>63KB) without stack overflow and matches Buffer', () => {
  assert.equal(B64_CHUNK_BYTES, 8192);
  const data = new Uint8Array(75000);
  for (let i = 0; i < data.length; i++) data[i] = (i * 37) & 0xff;
  const encoded = bytesToBase64(data);
  assert.equal(encoded, Buffer.from(data).toString('base64'));
});

test('#1972: isTooLargeForPage rejects wide low-poly floors over PAGE_BAKE_MAX_CELLS and accepts small rooms', () => {
  assert.equal(PAGE_BAKE_MAX_CELLS, 40000);
  assert.equal(isTooLargeForPage(makeQuadFloorSoup(120), 0.25), true);
  assert.equal(isTooLargeForPage(makeQuadFloorSoup(10), 0.25), false);
});

test('#1964/#1970: player class Immunity is whole for Paralysis (Knight) and Poison (Barbarian), shown in Stats card', () => {
  const knight = {
    isPlayer: true,
    level: 5,
    raceId: 2, // Redguard
    stats: { willpower: 50 },
    career: { immunityFlags: EFFECT_FLAGS.Paralysis },
    activeEffects: [],
  };
  assert.equal(isEntityImmuneToParalysis(knight), true);
  assert.deepEqual(savingChance(ELEMENTS.Magic, EFFECT_FLAGS.Paralysis, knight), { immune: true, chance: 100, scale: 1 });
  const kRow = resistanceRows(knight).find((r) => r.label === 'Paralysis');
  assert.equal(kRow?.immune, true);

  const paralyzeSpell = {
    element: ELEMENTS.Magic,
    rangeType: 2,
    effects: [{ type: 0, subType: 255, durationBase: 4, durationMod: 0, durationPerLevel: 1, chanceBase: 100, chanceMod: 0, chancePerLevel: 1 }],
  };
  const kOut = applySpell(paralyzeSpell, 5, knight, {}, () => 0.99);
  assert.equal(kOut.paralyzed ?? 0, 0);
  assert.equal(hasActiveEffect(knight, 'paralyze'), false);

  const barbarian = {
    isPlayer: true,
    level: 5,
    raceId: 2, // Redguard
    stats: { willpower: 50 },
    career: { immunityFlags: EFFECT_FLAGS.Poison },
    activeEffects: [],
  };
  assert.deepEqual(savingChance(ELEMENTS.DiseaseOrPoison, EFFECT_FLAGS.Poison, barbarian), { immune: true, chance: 100, scale: 1 });
  const bRow = resistanceRows(barbarian).find((r) => r.label === 'Poison');
  assert.equal(bRow?.immune, true);
  assert.equal(inflictPoison(barbarian, POISONS.Nux_Vomica, true, { currentMinute: 10, rolls: () => 0.99 }), null);
  assert.equal(hasActiveEffect(barbarian, 'poison'), false);
});

test('#1964: held player rolls a save against renewed Paralyze, while held foe still renews unconditionally', () => {
  const paralyzeSpell = {
    element: ELEMENTS.Magic,
    rangeType: 2,
    effects: [{ type: 0, subType: 255, durationBase: 6, durationMod: 0, durationPerLevel: 1, chanceBase: 100, chanceMod: 0, chancePerLevel: 1 }],
  };

  const heldPlayer = {
    isPlayer: true,
    level: 5,
    raceId: 2,
    stats: { willpower: 50 },
    career: {},
    activeEffects: [{ kind: 'paralyze', roundsRemaining: 2 }],
  };
  // Saved roll (0.01 <= saving chance) blocks renewal for held player
  const savedOut = applySpell(paralyzeSpell, 5, heldPlayer, {}, () => 0.01);
  assert.equal(savedOut.saved, 1);
  assert.equal(heldPlayer.activeEffects[0].roundsRemaining, 2);

  // Failed roll (0.99 > saving chance) renews rounds for held player
  applySpell(paralyzeSpell, 5, heldPlayer, {}, () => 0.99);
  assert.ok(heldPlayer.activeEffects[0].roundsRemaining > 2);

  const heldFoe = {
    isPlayer: false,
    level: 5,
    stats: { willpower: 50 },
    career: {},
    activeEffects: [{ kind: 'paralyze', roundsRemaining: 2 }],
  };
  const foeOut = applySpell(paralyzeSpell, 5, heldFoe, {}, () => 0.01);
  assert.equal(foeOut.saved ?? 0, 0);
  assert.ok(heldFoe.activeEffects[0].roundsRemaining > 2);
});

test('#1970 DFF seam: enemy Poison Immunity can still be broken by negative entityResistMod (Weakness to Poison)', () => {
  const poisonImmuneFoe = {
    isPlayer: false,
    level: 10,
    stats: { willpower: 50 },
    career: { immunityFlags: EFFECT_FLAGS.Poison },
    activeEffects: [],
    _mods: newMods(),
  };
  assert.equal(savingChance(ELEMENTS.DiseaseOrPoison, EFFECT_FLAGS.Poison, poisonImmuneFoe).immune, true);

  poisonImmuneFoe._mods.resist.poison = -50;
  assert.equal(savingChance(ELEMENTS.DiseaseOrPoison, EFFECT_FLAGS.Poison, poisonImmuneFoe).immune, false);
});

test('#1962 DFF seam: pcaaoArmorPointsReduction cuts player damage, supports Moon Reiver penalty, ignores foes, and logs mitigation', () => {
  const player = {
    isPlayer: true,
    level: 5,
    stats: { strength: 50, agility: 50, endurance: 50, willpower: 50, luck: 50, speed: 50 },
    skills: new Array(35).fill(50),
    armorValues: [100, 100, 100, 100, 100, 100, 100],
    equipTable: [],
    _mods: newMods(),
    _enchantMods: { increasedArmorMod: 0, decreasedArmorMod: 0 },
  };
  player._mods.armorParts[3] = 20;
  assert.equal(pcaaoArmorPointsReduction(player, 3, 100, () => 0), 83);
  assert.equal(pcaaoArmorPointsReduction(player, 3, 100, () => 0.99), 84);
  assert.equal(pcaaoArmorToHit(player, 3), 100);

  player._mods.armorParts[3] = 100;
  assert.equal(pcaaoArmorPointsReduction(player, 3, 100, () => 0.5), 50);
  assert.equal(pcaaoArmorPointsReduction(player, 3, 1, () => 0), 1);

  // ES Relic Moon Reiver negative armor penalty symmetrically increases incoming damage
  player._mods.armorParts[3] = -10;
  assert.equal(pcaaoArmorPointsReduction(player, 3, 100, () => 0), 110);

  // Enemy targets are untouched by pcaaoArmorPointsReduction (Marked for Death still works via pcaaoArmorToHit)
  const foe = { isPlayer: false, isClass: true, _mods: newMods(), armorValues: [100, 100, 100, 100, 100, 100, 100] };
  foe._mods.armorParts[3] = 50;
  assert.equal(pcaaoArmorPointsReduction(foe, 3, 100, () => 0), 100);

  // Full pcaaoAttackDamage call records mitigation in notes.diag.damage.mitigated
  player._mods.armorParts = [100, 100, 100, 100, 100, 100, 100];
  const attacker = {
    isPlayer: false,
    isClass: true,
    level: 10,
    stats: { strength: 90, agility: 80, endurance: 50, willpower: 50, luck: 50, speed: 50 },
    skills: new Array(35).fill(90),
    armorValues: [60, 60, 60, 60, 60, 60, 60],
  };
  const weapon = weaponOfMaterial(120, 1);
  const notes = { diag: { damage: {} } };
  const dmg = pcaaoAttackDamage(attacker, player, { weapon, rolls: () => 0.01, dfRand: () => 0, notes, modules: pcaaoModules() });
  assert.ok(dmg >= 1, `expected dmg >= 1, got ${dmg}`);
  assert.ok(notes.diag.damage.mitigated > 0, `expected mitigated > 0, got ${notes.diag.damage.mitigated}`);
});
