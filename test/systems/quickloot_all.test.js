import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setPref } from '../../src/systems/uiPrefs.js';
import {
  LOOT_ALL_ROW_ID,
  withLootAllRow,
  foldQuickLoot,
  resetQuickLoot,
  quickLootTake,
  quickLootWheel,
} from '../../src/systems/quickLoot.js';

const item = (name, weightInKg = 1, extra = {}) => ({
  uid: Math.floor(Math.random() * 1e9),
  name,
  group: 'MiscItems',
  templateIndex: 247,
  material: 0,
  value: 10,
  weightInKg,
  currentCondition: 100,
  maxCondition: 100,
  stackCount: 1,
  ...extra,
});

test('withLootAllRow only prepends on takeable item lists with 2+ rows when quickLoot is on', () => {
  setPref('quickLoot', true);
  const single = { kind: 'items', preview: false, key: 'k1', rows: [{ name: 'A', id: 'a' }] };
  assert.equal(withLootAllRow(single), single);

  const preview = { kind: 'items', preview: true, key: 'k2', rows: [{ name: 'A' }, { name: 'B' }] };
  assert.equal(withLootAllRow(preview), preview);

  const verbs = { kind: 'actions', preview: false, key: 'k3', rows: [{ name: 'Search', id: 'search' }, { name: 'Harvest', id: 'harvest' }] };
  assert.equal(withLootAllRow(verbs), verbs);

  const two = { kind: 'items', preview: false, key: 'k4', rows: [{ name: 'A', id: 'a' }, { name: 'B', id: 'b' }] };
  const wrapped = withLootAllRow(two);
  assert.equal(wrapped.rows.length, 3);
  assert.equal(wrapped.rows[0].id, LOOT_ALL_ROW_ID);
  assert.equal(wrapped.rows[0].all, true);

  setPref('quickLoot', false);
  assert.equal(withLootAllRow(two), two);
});

test('quickLootTake loots all items when Loot All row is lit and strips stale equipSlot', () => {
  resetQuickLoot();
  setPref('quickLoot', true);
  const a = item('Helm', 1, { equipSlot: 3 });
  const b = item('Ring', 0.2, { equipSlot: 12 });
  const bag = [a, b];
  const frame = withLootAllRow({
    kind: 'items',
    preview: false,
    key: 'corpse:1',
    rows: [{ name: 'Helm', item: a }, { name: 'Ring', item: b }],
  });
  foldQuickLoot(frame);
  const player = {
    isPlayer: true,
    items: [],
    stats: { strength: 50 },
    activeEffects: [],
  };
  const took = quickLootTake('corpse:1', { items: () => bag }, player);
  assert.ok(took);
  assert.equal(bag.length, 0);
  assert.equal(player.items.length, 2);
  assert.equal(player.items[0].equipSlot, undefined);
  assert.equal(player.items[1].equipSlot, undefined);
});

test('quickLootItemAt offsets past Loot All row when selecting individual item', () => {
  resetQuickLoot();
  setPref('quickLoot', true);
  const a = item('First', 1);
  const b = item('Second', 1);
  const bag = [a, b];
  const frame = withLootAllRow({
    kind: 'items',
    preview: false,
    key: 'corpse:2',
    rows: [{ name: 'First', item: a }, { name: 'Second', item: b }],
  });
  foldQuickLoot(frame);
  assert.equal(quickLootWheel(100), true); // move from Loot All (0) to First (1)
  foldQuickLoot(frame);
  const player = {
    isPlayer: true,
    items: [],
    stats: { strength: 50 },
    activeEffects: [],
  };
  const took = quickLootTake('corpse:2', { items: () => bag }, player);
  assert.equal(took?.name, 'First');
  assert.equal(bag.length, 1);
  assert.equal(bag[0].name, 'Second');
});
