import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  HUMAN_MAGE_DROPS,
  HUMAN_WARRIOR_DROPS,
  HUMAN_ROGUE_DROPS,
  getCreatureDropPool,
  NECRO_REAGENT_IDX,
} from '../../src/systems/necromancy/necroDropTable.js';
import { templateByIndex } from '../../src/systems/item/itemTemplates.js';
import { necroLevitateSpell } from '../../src/systems/necromancy/necromanticSpells.js';
import { readNecroGrimoire } from '../../src/systems/necromancy/necroGrimoire.js';
import { applyLichdom } from '../../src/systems/necromancy/lichdomStatus.js';
import { calculateCastCost } from '../../src/systems/spellcost.js';
import { SKILLS } from '../../src/systems/skills.js';
import { snapshotPlayer, restorePlayer } from '../../src/systems/save/save.js';
import {
  GILDED_CHANCE,
  GATE_GILDED_CHANCE,
  SERPENT_GILDED_CHANCE,
  KETCH_GILDED_CHANCE,
} from '../../src/systems/gilded.js';
import {
  REGALIA_CHANCE,
  RAID_SET_CHANCE,
  NUMIDIUM_SET_CHANCE,
  ELTHERIC_CHANCE,
} from '../../src/systems/aetheric.js';
import { RARITY_WEIGHTS } from '../../src/systems/loot/lootRarity.js';
import { PLAIN_FOE_RARITY_WEIGHTS, PLAIN_FOE_RARITY_WEIGHTS_BEFORE } from '../../src/systems/foeLootCap.js';
import { ELITE_FOE_LOOT } from '../../src/systems/eliteFoes.js';
import { BROKER_LEGENDARY_IN } from '../../src/systems/sigil/sigilBroker.js';
import { customModelWaterSources } from '../../src/world/capitalModels.js';
import { IMPERIAL_PARTS, IMPERIAL_MODELS, IMPERIAL_CELLS } from '../../src/world/imperialCity.js';
import { imperialFabricModelId } from '../../src/world/imperialBlocks.js';
import { CAPITAL_MODELS } from '../../src/world/tamrielCapitals.js';

test('Pass 2.2: Dark Flight has tuned cost (no 5 SP floor), is granted by Lichdom (not Grimoire), and migrates existing saves', () => {
  const sp = necroLevitateSpell();
  assert.equal(Boolean(sp.minimumCastingCost), false);
  assert.equal(sp.effects[0].durationBase, 10);
  assert.equal(sp.effects[0].durationMod, 5);
  assert.ok(calculateCastCost(sp, { skills: { [SKILLS.Thaumaturgy]: 50 }, stats: {} }).sp > 5);

  const mortal = {
    name: 'MortalNecro',
    level: 10,
    health: 100,
    maxHealth: 100,
    magicka: 100,
    maxMagicka: 100,
    fatigue: 100,
    maxFatigue: 100,
    stats: { strength: 50, intelligence: 80, willpower: 80, agility: 50, endurance: 50, personality: 50, speed: 50, luck: 50 },
    skills: {},
    spells: [],
    items: [],
    activeEffects: [],
  };
  readNecroGrimoire(mortal);
  assert.equal(mortal.spells.some((s) => s.index === -56 || s.name === 'Dark Flight'), false);

  // Legacy non-Lich save that previously got 5-SP Dark Flight from Grimoire
  const legacyMortalSnap = snapshotPlayer(mortal);
  legacyMortalSnap.spells.push({ ...sp, minimumCastingCost: true, effects: [{ ...sp.effects[0], durationBase: 60, durationMod: 20 }] });
  legacyMortalSnap.readiedSpellIndex = -56;
  const restoredMortal = { ...mortal, spells: [], items: [], activeEffects: [] };
  const mortalExtras = restorePlayer(restoredMortal, legacyMortalSnap, new Map());
  assert.equal(restoredMortal.spells.some((s) => s.index === -56), false, 'non-Lich save loses Dark Flight');
  assert.equal(mortalExtras.readiedSpellIndex, null, 'readied -56 cleared on non-Lich');

  // Legacy Lich save with old 5-SP Dark Flight -> refreshed to tuned Dark Flight
  const lich = { ...mortal, spells: [], items: [], activeEffects: [], stats: { ...mortal.stats, intelligence: 120, willpower: 120 }, skills: { [SKILLS.Mysticism]: 120 } };
  applyLichdom(lich);
  assert.equal(lich.spells.some((s) => s.index === -56 && !s.minimumCastingCost), true);
  const legacyLichSnap = snapshotPlayer(lich);
  const idx = legacyLichSnap.spells.findIndex((s) => s.index === -56);
  legacyLichSnap.spells[idx] = { ...sp, minimumCastingCost: true, effects: [{ ...sp.effects[0], durationBase: 60, durationMod: 20 }] };
  const restoredLich = { ...mortal, spells: [], items: [], activeEffects: [] };
  restorePlayer(restoredLich, legacyLichSnap, new Map());
  const migrated = restoredLich.spells.find((s) => s.index === -56);
  assert.ok(migrated);
  assert.equal(Boolean(migrated.minimumCastingCost), false);
  assert.equal(migrated.effects[0].durationBase, 10);
});

test('Pass 2.3: Humanoid harvest pools no longer drop Finger (283) and only yield true ingredients', () => {
  for (const pool of [HUMAN_MAGE_DROPS, HUMAN_WARRIOR_DROPS, HUMAN_ROGUE_DROPS, getCreatureDropPool({ entityType: 'humanoid', mobileType: 999 })]) {
    assert.equal(pool.some((e) => e.templateIndex === NECRO_REAGENT_IDX.Finger), false);
    for (const entry of pool) {
      assert.equal(templateByIndex(entry.templateIndex)?.isIngredient, true, `template ${entry.templateIndex} must be an ingredient`);
    }
  }
});

test('Pass 2.5: Drop chances are reduced (Gilded /3, Aetheric /2, Legendary /2) while guaranteed & broker stock stay intact', () => {
  assert.equal(GILDED_CHANCE, 1 / 300);
  assert.equal(GATE_GILDED_CHANCE, 1 / 750);
  assert.equal(SERPENT_GILDED_CHANCE, 1 / 750);
  assert.equal(KETCH_GILDED_CHANCE, 1 / 300);

  assert.equal(REGALIA_CHANCE, 1 / 12);
  assert.equal(RAID_SET_CHANCE, 1 / 8);
  assert.equal(NUMIDIUM_SET_CHANCE, 1 / 6);
  assert.equal(ELTHERIC_CHANCE.legend.deep, 1 / 8);
  assert.equal(ELTHERIC_CHANCE.legend.abyss, 1); // guaranteed stays 1
  assert.deepEqual(ELTHERIC_CHANCE.fleet, { deep: 1, abyss: 1 }); // guaranteed stays 1

  assert.deepEqual(RARITY_WEIGHTS.legendary, { base: 0.5, perTier: 0.6, cap: 22.5 });
  assert.deepEqual(PLAIN_FOE_RARITY_WEIGHTS.legendary, { base: 0.075, perTier: 0.0375, cap: 1.5 });
  assert.deepEqual(PLAIN_FOE_RARITY_WEIGHTS_BEFORE.legendary, { base: 0.05, perTier: 0.025, cap: 1 });
  assert.equal(ELITE_FOE_LOOT.legendaryChance, 0.03);
  assert.equal(BROKER_LEGENDARY_IN, 4); // Ember broker untouched
});

test('Pass 2.6: customModelWaterSources exposes Imperial City fabric fountains/wells, deduplicated 24 Palace Gardens fountains, and Solitude Blue Palace fountain', () => {
  // 1) Imperial City fabric cells should emit at least some square fountains/wells with minY: 0.2
  let fabricSources = 0;
  for (let r = 0; r < IMPERIAL_CELLS && fabricSources === 0; r++) {
    for (let c = 0; c < IMPERIAL_CELLS && fabricSources === 0; c++) {
      fabricSources += customModelWaterSources(imperialFabricModelId(r, c)).length;
    }
  }
  assert.ok(fabricSources > 0, 'Imperial City fabric emits fountains/wells');

  // 2) Palace Gardens slices must emit exactly 24 unique fountains total (no cross-slice duplicates)
  const gardenSources = [];
  for (const part of IMPERIAL_PARTS) {
    if (part.base === IMPERIAL_MODELS.palaceGardens) {
      gardenSources.push(...customModelWaterSources(part.id));
    }
  }
  assert.equal(gardenSources.length, 24);
  for (const s of gardenSources) {
    assert.equal(s.minY, 0.2);
    assert.equal(s.r, 9);
  }

  // 3) Solitude Blue Palace fountain
  const solitude = customModelWaterSources(CAPITAL_MODELS.bluePalace);
  assert.equal(solitude.length, 1);
  assert.equal(solitude[0].minY, 0.2);
  assert.ok(solitude[0].r > 3);
});
