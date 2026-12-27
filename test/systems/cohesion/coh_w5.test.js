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
  assert.equal(mr.data.day, 5, 'offline master() returns in-game day matching state.master');
  // Same-day repeat must be refused with prof-master-day
  const mrAgain = await door.master('hero_01', mRec.id, opts, 'Hero', 'rid_m2', null);
  assert.equal(mrAgain.ok, false);
  assert.equal(mrAgain.error, 'prof-master-day');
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

import { isOfflineChaptersActive, OFFLINE_SUPPLIER_STOCK } from '../../../src/systems/offlineChapters.js';
import { isOfflineMarketActive } from '../../../src/systems/offlineMarket/offlineMarketConfig.js';
import {
  offlineMarketBuyerMultiplier,
  offlineMarketEffectivePrice,
} from '../../../src/systems/offlineMarket/offlineMarketPricing.js';
import { npcWeeklyMerit } from '../../../src/systems/offlineChapterSim.js';
import { getRegionState, setRegionCrisis, CRISIS_TYPE, CRISIS_PHASE } from '../../../src/systems/living/regionState.js';
import { decorStationFee, DECOR_STATION_FEES } from '../../../src/net/decorLaw.js';
import { decorDraftGold } from '../../../src/systems/decor/decorDraft.js';
import { stationsOffered } from '../../../src/ui/decorPanel.js';
import { getAlchemySkillContext, awardAlchemyProgression } from '../../../src/systems/alchemy/alchemyEngine.js';
import { ALCHEMY_SKILL } from '../../../src/systems/skills/builtinAlchemy.js';
import { hasActiveBankLoan } from '../../../src/systems/banking.js';

test('COH-W5c: offlineChapters and offlineMarket stay active when offlineProfessions is off; OFFLINE_SUPPLIER_STOCK includes furnisher', () => {
  const prevProf = getPref('offlineProfessions');
  const prevChap = getPref('offlineChapters');
  const prevMkt = getPref('offlineMarket');
  try {
    setPref('offlineProfessions', false);
    setPref('offlineChapters', true);
    setPref('offlineMarket', 'standard');
    assert.equal(isOfflineChaptersActive(), true);
    assert.equal(isOfflineMarketActive(), true);
    assert.ok(OFFLINE_SUPPLIER_STOCK.some((s) => s.counter === 'furnisher'));
  } finally {
    setPref('offlineProfessions', prevProf);
    setPref('offlineChapters', prevChap);
    setPref('offlineMarket', prevMkt);
  }
});

test('COH-W5c: alchemy falls back to CSF when alchemyProgression=professions and offlineProfessions=false', () => {
  const prevMode = getPref('alchemyProgression');
  const prevProf = getPref('offlineProfessions');
  try {
    setPref('alchemyProgression', 'professions');
    setPref('offlineProfessions', false);
    const e = { customSkills: { [ALCHEMY_SKILL]: { value: 40, uses: 0 } }, stats: { intelligence: 50 } };
    const ctx = getAlchemySkillContext(e);
    assert.equal(ctx.source, 'csf-fallback');
    assert.equal(ctx.brewRank, 40);
    awardAlchemyProgression(e, { action: 'brew', atStation: true });
    assert.ok(e.customSkills[ALCHEMY_SKILL].uses > 0);
  } finally {
    setPref('alchemyProgression', prevMode);
    setPref('offlineProfessions', prevProf);
  }
});

test('COH-W5c: offlineMarketBuyerMultiplier clamps [0.75, 2.0] and enforces price floors', () => {
  const neutral = { isPlayer: true, stats: {} };
  const m = offlineMarketBuyerMultiplier(neutral);
  assert.ok(m >= 0.75 && m <= 2.0);
  assert.equal(offlineMarketEffectivePrice({ kind: 'material', price: 1 }, neutral), 15);
  assert.equal(offlineMarketEffectivePrice({ kind: 'good', price: 10 }, neutral), 50);
  assert.equal(hasActiveBankLoan({ bankAccounts: [{ loanTotal: 0 }] }), false);
  assert.equal(hasActiveBankLoan({ bankAccounts: [{ loanTotal: 500 }] }), true);
});

test('COH-W5c: npcWeeklyMerit scales 0.85 during active regionState crisis', () => {
  const reg = 17;
  const st = getRegionState(reg);
  try {
    if (st) { st.crises = {}; st.crisis = CRISIS_TYPE.PEACE; st.phase = CRISIS_PHASE.NONE; }
    const calm = npcWeeklyMerit(1, reg, 3);
    setRegionCrisis(reg, CRISIS_TYPE.PLAGUE, CRISIS_PHASE.PEAK, 5);
    const crisis = npcWeeklyMerit(1, reg, 3);
    assert.equal(crisis, Math.round(calm * 0.85));
  } finally {
    if (st) { st.crises = {}; st.crisis = CRISIS_TYPE.PEACE; st.phase = CRISIS_PHASE.NONE; }
  }
});

test('COH-W5c: decorStationFee offline is 25%, decorDraftGold forwards opts, stationsOffered hides vendor offline', () => {
  const onlineFee = DECOR_STATION_FEES.alchemy;
  assert.equal(decorStationFee('alchemy', { offline: false }), onlineFee);
  assert.equal(decorStationFee('alchemy', { offline: true }), Math.round(onlineFee * 0.25));
  const before = [{ id: 'p1', paid: 100, station: null }];
  const after = [{ id: 'p1', paid: 100, station: 'alchemy' }];
  assert.equal(decorDraftGold(before, after, { offline: true }), -Math.round(onlineFee * 0.25));
  assert.equal(stationsOffered(true, { offline: true }).includes('vendor'), false);
});

test('COH-TF1: wodExpanded.js and miniDungeonLoot.js respect real engine API contracts', () => {
  const lootSrc = fs.readFileSync('src/systems/miniDungeons/miniDungeonLoot.js', 'utf8');
  assert.equal(lootSrc.includes('isSpellTome('), true, 'miniDungeonLoot must use canonical isSpellTome()');
  assert.equal(lootSrc.includes('tomeSpellIndex != null'), false, 'miniDungeonLoot must not read dead tomeSpellIndex');
  assert.equal(lootSrc.includes('REGIONAL_DEFAULTS'), true, 'alchemical profile draws from regionalNodes.js');
});

test('COH-TF2: world.js keeps stock tickWodSpawners guard via openExpandedWodStub()', () => {
  const worldSrc = fs.readFileSync('src/scenes/world.js', 'utf8');
  assert.equal(worldSrc.includes('openExpandedWodStub('), true, 'standalone expanded WoD uses openExpandedWodStub()');
  assert.equal(worldSrc.includes('if (!wod || _wodInside) return;'), true, 'stock tickWodSpawners guard intact');
});

test('COH-TF3: terrainGen.js and pixelBuild.js inspect watersIn() as { rivers, lakes }', () => {
  const tgSrc = fs.readFileSync('src/world/terrain/terrainGen.js', 'utf8');
  const pbSrc = fs.readFileSync('src/scenes/pixelBuild.js', 'utf8');
  assert.equal(tgSrc.includes('watersIn(px, py, px + 1, py + 1).length'), false);
  assert.equal(pbSrc.includes('watersIn(px, py, px + 1, py + 1).length'), false);
  assert.equal(tgSrc.includes('.rivers.length > 0 ||'), true);
  assert.equal(pbSrc.includes('.rivers.length > 0 ||'), true);
});
