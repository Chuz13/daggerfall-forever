import '../modsOff.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  bestiaryTier,
  bestiaryEffectiveTier,
  bestiaryRecord,
  recordBestiarySighting,
  recordBestiaryKill,
  recordBestiaryPacify,
  recordBestiarySoulTrap,
  recordBestiaryHarvest,
  isSpeciesMastered,
  bestiaryMasteryDamageMult,
  bestiaryMasteryPacifyBonus,
  resetBestiary,
  BESTIARY_MOD_KEY,
} from '../../src/systems/bestiary/bestiaryStore.js';
import { bestiarySpeciesList, buildSpeciesDossier } from '../../src/systems/bestiary/bestiaryCatalog.js';
import { modSaveRecords, restoreModSaveRecords } from '../../src/systems/modSaveData.js';
import { setPref, _resetForTests } from '../../src/systems/uiPrefs.js';
import { FEATURES, checkFeature } from '../../src/systems/features.js';
import { whereIs } from '../../src/ui/settings/settingsMap.js';

const mkPlayer = () => ({ isPlayer: true, modData: {}, regionIndex: 5 });

test('Bestiary catalog lists classic + mod creatures and respects settings contract', () => {
  _resetForTests();
  const list = bestiarySpeciesList();
  assert.ok(list.length >= 60, 'includes classic monsters & class enemies');
  assert.ok(list.some((s) => s.id === 0), 'includes Rat');
  assert.ok(list.some((s) => s.id === 128), 'includes Mage');

  for (const id of ['dff-foe-effect-icons', 'dff-bestiary-mode', 'dff-bestiary-mastery-bonus']) {
    const entry = FEATURES.find((f) => f.id === id);
    assert.ok(entry, `FEATURES includes ${id}`);
    assert.deepEqual(checkFeature(entry), []);
    assert.ok(whereIs(`feat:${id}`), `settingsMap locates feat:${id}`);
  }
});

test('Bestiary study progression, anti-farm guards, and allied exclusion', () => {
  _resetForTests();
  const player = mkPlayer();
  resetBestiary(player);

  // Allied units never award study XP
  const minion = { isMinion: true, entity: { mobileType: 15, isMinion: true } };
  assert.equal(recordBestiaryKill(player, minion), null);
  assert.equal(bestiaryTier(player, 15), -1);

  // Sighting unlocks Tier 0 & records region
  recordBestiarySighting(player, { mobileType: 0 }, { regionIndex: 17 });
  assert.equal(bestiaryTier(player, 0), 0);
  assert.deepEqual(bestiaryRecord(player, 0).r, [17]);

  // Pacify grants +2 once per instance (anti-farm)
  const ratFoe = { entity: { mobileType: 0 } };
  recordBestiaryPacify(player, ratFoe, { regionIndex: 17 });
  assert.equal(bestiaryRecord(player, 0).s, 2);
  assert.equal(recordBestiaryPacify(player, ratFoe, { regionIndex: 17 }), null);
  assert.equal(bestiaryRecord(player, 0).s, 2);

  // SoulTrap grants +1 once per instance
  const lich = { mobileType: 32 }; // Rare: thresholds [1, 2, 3, 5]
  recordBestiarySoulTrap(player, lich);
  assert.equal(recordBestiarySoulTrap(player, lich), null);
  assert.equal(bestiaryTier(player, 32), 1);

  // Harvest grants +1 once per corpse
  const corpse = { id: 'c1', mobileType: 32 };
  recordBestiaryHarvest(player, corpse);
  assert.equal(recordBestiaryHarvest(player, corpse), null);
  assert.equal(bestiaryTier(player, 32), 2);

  // Elite/Boss kill grants +2
  recordBestiaryKill(player, { mobileType: 32, boss: true }); // +2 -> total 4
  assert.equal(bestiaryTier(player, 32), 3);
  recordBestiaryKill(player, { mobileType: 32 }); // +1 -> total 5 -> Tier 4 Mastered!
  assert.equal(bestiaryTier(player, 32), 4);
  assert.equal(isSpeciesMastered(player, 32), true);
});

test('Full Data mode reveals dossier without granting unearned Tier 4 Mastery combat bonus', () => {
  _resetForTests();
  const player = mkPlayer();
  resetBestiary(player);

  setPref('dffBestiaryMode', 'full');
  assert.equal(bestiaryEffectiveTier(player, 7), 4);
  assert.equal(isSpeciesMastered(player, 7), false);
  assert.equal(bestiaryMasteryDamageMult(player, { mobileType: 7 }), 1);
  assert.deepEqual(bestiaryMasteryPacifyBonus(player, { mobileType: 7 }), { langBonus: 0, spellPct: 0 });

  // Master species 7 (Orc, Common: [1, 3, 6, 12])
  for (let i = 0; i < 12; i++) recordBestiaryKill(player, { mobileType: 7 });
  assert.equal(isSpeciesMastered(player, 7), true);
  assert.equal(bestiaryMasteryDamageMult(player, { mobileType: 7 }), 1.05);
  assert.deepEqual(bestiaryMasteryPacifyBonus(player, { mobileType: 7 }), { langBonus: 10, spellPct: 5 });

  // Toggling mastery bonus off disables the +5%
  setPref('dffBestiaryMasteryBonus', false);
  assert.equal(bestiaryMasteryDamageMult(player, { mobileType: 7 }), 1);
});

test('Bestiary persists cleanly through modSaveData roundtrip and builds valid dossier', () => {
  _resetForTests();
  const player = mkPlayer();
  resetBestiary(player);
  recordBestiaryKill(player, { mobileType: 1 }, { regionIndex: 3 });

  const saved = modSaveRecords();
  assert.ok(saved[BESTIARY_MOD_KEY]?.entries?.['1']);

  resetBestiary(player);
  assert.equal(bestiaryTier(player, 1), -1);

  restoreModSaveRecords(saved);
  assert.equal(bestiaryTier(player, 1), 1);

  const dossier = buildSpeciesDossier(1);
  assert.equal(dossier.id, 1);
  assert.equal(dossier.tolerances.length, 7);
});
