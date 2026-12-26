import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createNewRecord,
  sanitizeRecord,
} from '../../../src/systems/offlineProfessions.js';
import { createLocalProfDoor } from '../../../src/systems/professions/localProfDoor.js';
import {
  MASTER_CATALYSTS,
  masterOptions,
  masterRecipe,
} from '../../../src/net/masterLaw.js';
import { RECIPES, recipeInputs } from '../../../src/net/recipeLaw.js';
import { masterLinesOf } from '../../../src/net/productRecord.js';
import { reforgeEssence } from '../../../src/net/temperLaw.js';
import { setPref, getPref } from '../../../src/systems/uiPrefs.js';
import {
  setForagingHost,
  professionToolLine,
} from '../../../src/systems/foraging/foragingInstall.js';
import { FT } from '../../../src/systems/foraging/foragingLaw.js';

test('COH-W5a: offlineProfessions createNewRecord and sanitizeRecord preserve master', () => {
  const fresh = createNewRecord();
  assert.deepEqual(fresh.master, { made: false, last: null, day: null });

  const san = sanitizeRecord({
    master: { made: true, last: 'iron-sword', day: 42 },
  });
  assert.deepEqual(san.master, { made: true, last: 'iron-sword', day: 42 });

  const fallback = sanitizeRecord({});
  assert.deepEqual(fallback.master, { made: false, last: null, day: null });
});

test('COH-W5a: localProfDoor master(), disenchant(), reforge(), craft(), and dynamic isOpen', async () => {
  let rec = createNewRecord();
  let openFlag = true;
  const door = createLocalProfDoor(
    { name: 'Hero', race: 'Breton' },
    {
      getRecord: () => rec,
      saveRecord: (r) => { rec = r; },
      nowMinutes: () => 5 * 1440,
      isOpen: () => openFlag,
    },
  );

  // Dynamic open flag
  assert.equal((await door.state('hero_01')).data.open, true);
  openFlag = false;
  assert.equal((await door.state('hero_01')).data.open, false);
  openFlag = true;

  // Disenchant returns singular `store`
  const dis = await door.disenchant('abcd1234abcd1234');
  assert.equal(dis.ok, true);
  assert.equal(dis.data.store?.material, 'essence:arcane');
  assert.equal(dis.data.store?.own, 1);

  // Reforge spends reforgeEssence(tier, count) and returns singular `store`
  const need = reforgeEssence('rare', 1);
  rec.stores['essence:arcane'] = { material: 'essence:arcane', own: need + 3, bought: 0 };
  const ref = await door.reforge('hero_01', 'rare', 'rid_1', 1);
  assert.equal(ref.ok, true);
  assert.equal(ref.data.store?.own, 3);

  // Craft clamps quality <= 4
  const craftRec = RECIPES.find((r) => r.kind === 'weapon' && r.inputs?.length);
  assert.ok(craftRec);
  for (const inp of recipeInputs(craftRec)) {
    rec.stores[inp.key] = { material: inp.key, own: inp.n + 5, bought: 0 };
  }
  const cr = await door.craft('hero_01', craftRec.id, true, 'Hero', 'rid_c', true);
  assert.equal(cr.ok, true);
  assert.ok(cr.data.quality >= 0 && cr.data.quality <= 4, `quality ${cr.data.quality} must be 0..4`);

  // Master's work spends recipeInputs + MASTER_CATALYSTS and mints valid product record
  const mRec = RECIPES.find((r) => masterRecipe(r));
  assert.ok(mRec);
  const opts = masterOptions(mRec).filter((o) => !o.proc).slice(0, 3).map((o) => o.key);
  assert.equal(opts.length, 3);
  for (const inp of recipeInputs(mRec)) {
    rec.stores[inp.key] = { material: inp.key, own: (rec.stores[inp.key]?.own ?? 0) + inp.n, bought: 0 };
  }
  for (const cat of MASTER_CATALYSTS) {
    rec.stores[cat.key] = { material: cat.key, own: (rec.stores[cat.key]?.own ?? 0) + cat.n, bought: 0 };
  }
  const mr = await door.master('hero_01', mRec.id, opts, 'Hero', 'rid_m', null);
  assert.equal(mr.ok, true);
  assert.equal(mr.data.quality, 4);
  assert.equal(mr.data.lines.length, 3);
  const minted = mr.data.pieces[0]?.record;
  assert.ok(typeof minted === 'string' && minted.startsWith('p1.'));
  assert.equal(masterLinesOf(minted)?.length, 3);
  const st = await door.state('hero_01');
  assert.equal(st.data.master.made, true);
});

test('COH-W5a: foragingInstall professionToolLine follows offlineProfessions pref', () => {
  const prev = getPref('offlineProfessions');
  try {
    setForagingHost({ professionsOpen: () => true, keyLabel: () => 'E' });
    setPref('offlineProfessions', true);
    assert.ok(professionToolLine(FT.WoodAxe), 'tool line active offline when offlineProfessions is on');
    setPref('offlineProfessions', false);
    assert.equal(professionToolLine(FT.WoodAxe), null, 'tool line off when offlineProfessions is off');
  } finally {
    setPref('offlineProfessions', prev);
    setForagingHost(null);
  }
});

import fs from 'node:fs';
import {
  inheritOfflineHome,
  rescueOfflineHomeChests,
  _resetForTests as resetOfflineHomes,
} from '../../../src/systems/offlineHomes.js';

test('COH-W5b: rescueOfflineHomeChests strips equipSlot, clears chests, and prefers wagonItems', () => {
  resetOfflineHomes();
  try {
    inheritOfflineHome({
      mapId: 12345,
      buildingKey: 67890,
      region: 17,
      price: 5000,
      chests: {
        c1: [{ name: 'Iron Sword', templateIndex: 113, equipSlot: 0 }],
        c2: [{ name: 'Ruby', templateIndex: 250 }],
      },
    });
    const entityWithWagon = {
      items: [{ name: 'Cart', group: 'Transportation', templateIndex: 1 }],
      wagonItems: [],
    };
    const r1 = rescueOfflineHomeChests(entityWithWagon);
    assert.deepEqual(r1, { rescuedCount: 2, toWagon: 2, toPack: 0 });
    assert.equal(entityWithWagon.wagonItems.length, 2);
    assert.equal('equipSlot' in entityWithWagon.wagonItems[0], false, 'stale equipSlot stripped');

    // Second call rescues 0 (zero duplication on OFF -> ON)
    const r2 = rescueOfflineHomeChests(entityWithWagon);
    assert.deepEqual(r2, { rescuedCount: 0, toWagon: 0, toPack: 0 });

    // Without wagon, rescues into items
    inheritOfflineHome({
      mapId: 12346,
      buildingKey: 67891,
      region: 17,
      price: 5000,
      chests: { c1: [{ name: 'Bread', templateIndex: 500 }] },
    });
    const noWagon = { items: [], wagonItems: [] };
    const r3 = rescueOfflineHomeChests(noWagon);
    assert.deepEqual(r3, { rescuedCount: 1, toWagon: 0, toPack: 1 });
    assert.equal(noWagon.items.length, 1);
  } finally {
    resetOfflineHomes();
  }
});

test('COH-W5b: gatherHost restands on open transition and world.js guards yardLampRows', () => {
  const gh = fs.readFileSync('src/scenes/gatherHost.js', 'utf8');
  assert.match(gh, /openNow !== prevOpen/);
  const w = fs.readFileSync('src/scenes/world.js', 'utf8');
  assert.match(w, /_yardRows\.length = 0/);
  assert.match(w, /rescueOfflineHomeChests\(playerEntity\)/);
  assert.match(w, /inOfflineHome\?\.\(\)/);
});
