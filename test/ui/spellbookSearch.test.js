import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spellMatchesQuery } from '../../src/systems/spell/spellSearch.js';
import { SpellbookWindow } from '../../src/ui/spellbookWindow.js';
import { PORT_SPECS } from '../../src/ui/enhanced/enhancedPorts.js';
import { SPELLBOOK_TEMPLATE_INDEX } from '../../src/systems/spell/spellMaker.js';

const fx = (type, subType, o = {}) => ({ type, subType, magnitudeBaseLow: 0, magnitudeBaseHigh: 0, durationBase: 0, chanceBase: 0, ...o });

const SAMPLE_SPELLS = [
  { index: 1, name: 'Fireball', icon: 1, rangeType: 4, element: 0, cost: 35, effects: [fx(4, 0, { magnitudeBaseLow: 5, magnitudeBaseHigh: 15 })] },
  { index: 2, name: 'Heal', icon: 2, rangeType: 0, element: 4, cost: 18, effects: [fx(10, 8, { magnitudeBaseLow: 4, magnitudeBaseHigh: 12 })] },
  { index: 3, name: 'Levitate', icon: 7, rangeType: 0, element: 4, cost: 40, effects: [fx(14, 255, { durationBase: 3 })] },
  { index: -99, name: 'Custom Spark', icon: 16, rangeType: 2, element: 3, cost: 22, effects: [fx(4, 0, { magnitudeBaseLow: 3, magnitudeBaseHigh: 9 })] },
];

test('spellMatchesQuery matches name, effect, school, element, and multi-token AND queries', () => {
  assert.equal(spellMatchesQuery(SAMPLE_SPELLS[0], ''), true);
  assert.equal(spellMatchesQuery(SAMPLE_SPELLS[0], 'fire'), true);
  assert.equal(spellMatchesQuery(SAMPLE_SPELLS[0], 'destruction area'), true);
  assert.equal(spellMatchesQuery(SAMPLE_SPELLS[3], 'damage shock'), true);
  assert.equal(spellMatchesQuery(SAMPLE_SPELLS[1], 'restoration'), true);
  assert.equal(spellMatchesQuery(SAMPLE_SPELLS[1], 'fire'), false);
});

test('SpellbookWindow search filters visible rows while keeping canonical selectedIndex for delete/rename', () => {
  const entity = { spells: SAMPLE_SPELLS.map((s) => ({ ...s })), magicka: 100, items: [] };
  const win = new SpellbookWindow({
    spells: () => entity.spells,
    entity,
    castCost: (sp) => sp.cost,
    rows: () => ['ok'],
  });

  assert.equal(win._visibleCount(), 4);
  win.setSearchQuery('levit');
  assert.equal(win._visibleCount(), 1);
  assert.equal(win.selectedIndex, 2);
  assert.equal(win.selected?.name, 'Levitate');

  // Delete while filtered must delete Levitate (index 2), NOT index 0
  win.deleteButton();
  assert.equal(win.deleteSpellIndex, 2);
  win.confirmDelete(true);
  assert.deepEqual(entity.spells.map((s) => s.name), ['Fireball', 'Heal', 'Custom Spark']);

  // Clear search restores all remaining spells
  win.setSearchQuery('');
  assert.equal(win._visibleCount(), 3);
});

test('PORT_SPECS.spellShop includes search block and filters shelf preserving canonical trade prices', () => {
  const entity = { goldPieces: 500, items: [{ group: 'MiscItems', templateIndex: SPELLBOOK_TEMPLATE_INDEX }], spells: [] };
  const win = new SpellbookWindow({
    spells: () => entity.spells,
    entity,
    castCost: (sp) => sp.cost,
    buildingQuality: () => 10,
    shopName: () => 'Mages Guild',
    skills: () => ({ mercantile: 40, personality: 50 }),
    classicMinutes: () => 0,
    rows: () => ['ok'],
    offered: () => SAMPLE_SPELLS.slice(0, 3),
  }, { buyMode: true });

  win.setSearchQuery('restoration');
  const v = PORT_SPECS.spellShop.view(win);
  const cols = v.blocks.find((b) => b.type === 'cols');
  const leftCol = cols.cols[0];
  const searchBlock = leftCol.find((b) => b.type === 'search');
  const offerBlock = leftCol.find((b) => b.type === 'rows' && b.key === 'offer');

  assert.ok(searchBlock);
  assert.equal(searchBlock.value, 'restoration');
  assert.equal(searchBlock.count, '1/3');
  assert.deepEqual(offerBlock.items.map((r) => r.label), ['Heal']);
  assert.equal(win.selected?.name, 'Heal');

  // Confirm buy purchases Heal
  offerBlock.items[0].act();
  const price = win.tradePrice();
  v.foot[0].act();
  win.confirmTrade(true);
  assert.deepEqual(entity.spells.map((s) => s.name), ['Heal']);
  assert.equal(entity.goldPieces, 500 - price);
});
