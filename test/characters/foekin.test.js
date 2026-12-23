import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ENEMY_BASICS } from '../../src/characters/enemy/enemyBasics.js';
import { WATER_SPECIES } from '../../src/characters/dungeonEnemies.js';
import { foeKin, pickFoeKin, rollableFoes, KIN_LEVEL_SLACK } from '../../src/characters/foeKin.js';
import {
  registerEncounterTableModifier,
  _resetEncounterTableSelectors,
  encounterTableIndices,
} from '../../src/characters/encounterTableDoor.js';
import { installMorrowindBestiary } from '../../src/systems/mwBestiary/mwBestiaryInstall.js';
import { setPref } from '../../src/systems/uiPrefs.js';

test('foeKin returns only same-team rollable dry-land foes within level slack', () => {
  const skeleton = 15;
  const kin = foeKin(skeleton, 10);
  assert.equal(kin[0], skeleton);
  assert.ok(kin.length >= 2, 'undead should have kin at level 10');
  const team = ENEMY_BASICS[skeleton].team;
  const top = Math.max(ENEMY_BASICS[skeleton].level ?? 0, 10 + KIN_LEVEL_SLACK);
  for (const id of kin.slice(1)) {
    assert.equal(ENEMY_BASICS[id].team, team);
    assert.ok(ENEMY_BASICS[id].maleTexture);
    assert.ok(!WATER_SPECIES.has(id));
    assert.ok((ENEMY_BASICS[id].level ?? 0) <= top);
  }
  assert.equal(pickFoeKin(skeleton, 10, () => 0), skeleton);
  assert.ok(kin.includes(pickFoeKin(skeleton, 10, () => 0.99)));
});

test('foeKin returns [type] for unknown id or teamless creature', () => {
  assert.deepEqual(foeKin(99999, 10), [99999]);
});

test('encounterTableIndices works cleanly with DFF Morrowind Bestiary modifier active', () => {
  setPref('dffMwBestiary', true);
  installMorrowindBestiary();
  const indices = encounterTableIndices();
  assert.ok(indices.length > 0);
  const all = rollableFoes();
  assert.ok(all.size > 0);
  // Confirm calling foeKin with Bestiary enabled never throws.
  const kin = foeKin(15, 15);
  assert.ok(kin.includes(15));
});
