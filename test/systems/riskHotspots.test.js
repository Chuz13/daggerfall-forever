import test from 'node:test';
import assert from 'node:assert/strict';

import { setPref } from '../../src/systems/uiPrefs.js';
import { CLIMATES } from '../../src/formats/mapsTables.js';
import { inBay } from '../../src/world/tamriel/tamrielFrame.js';
import { PERMANENT_HOTSPOTS, HOTSPOT_ROTATION_OPTIONS } from '../../src/systems/riskHotspotsData.js';
import {
  HOTSPOT_PREF_MODE,
  HOTSPOT_PREF_STRENGTH,
  HOTSPOT_PREF_DENSITY,
  HOTSPOT_PREF_ROTATION,
  riskHotspotsMode,
  hotspotStrengthMode,
  hotspotDensityMode,
  hotspotRotationDays,
  permanentRawCoords,
  resolveHotspotPixel,
  getActiveHotspotsFor,
  hotspotAtPixel,
  applyHotspotRiskToFoe,
  hotspotHallFoes,
  pickBiomeColossus,
  discoverHotspot,
  isHotspotDiscovered,
  pruneHotspotState,
  getHotspotSaveData,
  restoreHotspotSaveData,
  resetHotspotState,
  clearHotspotCaches,
  markColossusDefeated,
  isColossusOnCooldown,
  markHotspotHallCleared,
  isHotspotHallCleared,
  immersiveThreatPhrase,
  immersiveEntryLine,
  buildHotspotHudChip,
  resolveNpcHotspotTalk,
} from '../../src/systems/riskHotspots.js';
import { formatRumourInput } from '../../src/ui/noticeWindow.js';
import { bindBestiaryPrefReader, MW_BESTIARY_IDS } from '../../src/systems/mwBestiary/mwBestiaryData.js';
import { MOBILE_TYPES } from '../../src/characters/mobile/mobileTypes.js';
import { ENEMY_BASICS } from '../../src/characters/enemy/enemyBasics.js';
import { FEATURES, checkFeature } from '../../src/systems/features.js';
import { whereIs } from '../../src/ui/settings/settingsMap.js';

function withPrefs(overrides, fn) {
  const keys = [HOTSPOT_PREF_MODE, HOTSPOT_PREF_STRENGTH, HOTSPOT_PREF_DENSITY, HOTSPOT_PREF_ROTATION];
  const prev = Object.fromEntries(keys.map((k) => [k, undefined]));
  try {
    setPref(HOTSPOT_PREF_MODE, overrides.mode ?? 'immersive');
    setPref(HOTSPOT_PREF_STRENGTH, overrides.strength ?? 'standard');
    setPref(HOTSPOT_PREF_DENSITY, overrides.density ?? 'balanced');
    setPref(HOTSPOT_PREF_ROTATION, overrides.rotation ?? '14');
    return fn();
  } finally {
    setPref(HOTSPOT_PREF_MODE, prev[HOTSPOT_PREF_MODE] ?? 'immersive');
    setPref(HOTSPOT_PREF_STRENGTH, prev[HOTSPOT_PREF_STRENGTH] ?? 'standard');
    setPref(HOTSPOT_PREF_DENSITY, prev[HOTSPOT_PREF_DENSITY] ?? 'balanced');
    setPref(HOTSPOT_PREF_ROTATION, prev[HOTSPOT_PREF_ROTATION] ?? '14');
    clearHotspotCaches();
  }
}

test('30/30 permanent lore hotspots exist with unique IDs and span Iliac Bay + all 9 outer provinces', () => {
  assert.equal(PERMANENT_HOTSPOTS.length, 30);
  const ids = new Set(PERMANENT_HOTSPOTS.map((h) => h.id));
  assert.equal(ids.size, 30);

  const bayCount = PERMANENT_HOTSPOTS.filter((h) => h.coordSpace === 'bay').length;
  const outerCount = PERMANENT_HOTSPOTS.filter((h) => h.coordSpace === 'picture').length;
  assert.ok(bayCount >= 10, `expected >= 10 Bay hotspots, got ${bayCount}`);
  assert.ok(outerCount >= 10, `expected >= 10 Outer hotspots, got ${outerCount}`);

  // All 9 outer provinces represented (62..70)
  const outerRegions = new Set(PERMANENT_HOTSPOTS.map((h) => h.regionIndex).filter((r) => r >= 62 && r <= 70));
  assert.equal(outerRegions.size, 9);

  // Every permanent hotspot resolves cleanly with a mock dry-land/water/town guard
  for (const def of PERMANENT_HOTSPOTS) {
    const raw = permanentRawCoords(def);
    assert.ok(Number.isFinite(raw.x) && Number.isFinite(raw.y));
    const townAt = { x: Math.round(raw.x), y: Math.round(raw.y) };
    const resolved = resolveHotspotPixel(raw.x, raw.y, def.regionIndex, {
      climateAt: () => CLIMATES.Woodlands,
      regionAt: () => def.regionIndex,
      isWater: (x, y) => x === townAt.x + 1 && y === townAt.y,
      isDry: () => true,
      isNearTown: (x, y, buf) => Math.hypot(x - townAt.x, y - townAt.y) < buf,
    });
    assert.ok(resolved, `permanent hotspot ${def.id} failed to resolve`);
    assert.ok(Math.hypot(resolved.x - townAt.x, resolved.y - townAt.y) >= 3, `${def.id} violated 3px town buffer`);
    if (def.coordSpace === 'bay') assert.ok(inBay(raw.x, raw.y), `${def.id} should lie in Bay`);
  }
});

test('3x3 local-sector neighborhood eliminates seam pop-in and never leaks outside currentRegion', () => {
  resetHotspotState();
  withPrefs({ mode: 'immersive', density: 'dense', rotation: '14' }, () => {
    // Region 70 (Cyrodiil) on left half; region 65 (Morrowind) on right half past x = 800
    const ctx = {
      gameDay: 10,
      climateAt: () => CLIMATES.Woodlands,
      regionAt: (x) => (x < 800 ? 70 : 65),
      isWater: () => false,
      isDry: () => true,
      isNearTown: () => false,
      activeCrises: [],
    };
    const leftOfSeam = getActiveHotspotsFor(759, 400, 70, ctx);
    const rightOfSeam = getActiveHotspotsFor(760, 400, 70, ctx);

    assert.ok(leftOfSeam.length > 0);
    // Zero leakage into region 65
    for (const h of [...leftOfSeam, ...rightOfSeam]) {
      assert.equal(h.regionIndex, 70);
      assert.ok(h.x < 800, `hotspot leaked across region boundary at x=${h.x}`);
    }

    // Dynamic hotspots in shared sectors (720..799) must match identically on both sides of seam 759 -> 760
    const leftIds = new Set(leftOfSeam.filter((h) => h.isDynamic && h.x >= 720 && h.x < 800).map((h) => h.id));
    const rightIds = new Set(rightOfSeam.filter((h) => h.isDynamic && h.x >= 720 && h.x < 800).map((h) => h.id));
    assert.ok(leftIds.size > 0);
    assert.deepEqual(leftIds, rightIds);
  });
});

test('rotation periods 3/7/14/30/90 change dynamic IDs and pruneHotspotState keeps save < 1 KB', () => {
  resetHotspotState();
  assert.deepEqual([...HOTSPOT_ROTATION_OPTIONS], [3, 7, 14, 30, 90]);

  const ctxAt = (gameDay) => ({
    gameDay,
    climateAt: () => CLIMATES.Woodlands,
    regionAt: () => 64,
    isWater: () => false,
    isDry: () => true,
    isNearTown: () => false,
    activeCrises: [],
  });

  withPrefs({ rotation: '3' }, () => {
    assert.equal(hotspotRotationDays(), 3);
    const d0 = getActiveHotspotsFor(500, 500, 64, ctxAt(0)).filter((h) => h.isDynamic).map((h) => h.id);
    const d4 = getActiveHotspotsFor(500, 500, 64, ctxAt(4)).filter((h) => h.isDynamic).map((h) => h.id);
    assert.notDeepEqual(d0, d4, '3-day rotation must change dynamic IDs by day 4');
  });

  withPrefs({ rotation: '90' }, () => {
    assert.equal(hotspotRotationDays(), 90);
    const d0 = getActiveHotspotsFor(500, 500, 64, ctxAt(0)).filter((h) => h.isDynamic).map((h) => h.id);
    const d45 = getActiveHotspotsFor(500, 500, 64, ctxAt(45)).filter((h) => h.isDynamic).map((h) => h.id);
    assert.deepEqual(d0, d45, '90-day rotation must keep dynamic IDs stable at day 45');
  });

  // Populate perm + many stale dynamic entries + one locked hall
  discoverHotspot({ id: 'perm:skyrim_mount_anthor' }, 'tavern', 100);
  markHotspotHallCleared('perm:skyrim_mount_anthor', 120);
  discoverHotspot({ id: 'dyn:64:1_1:0:0' }, 'enter', 100);
  markColossusDefeated('dyn:64:1_1:0:0', 100);
  for (let i = 0; i < 80; i++) {
    discoverHotspot({ id: `dyn:64:9_9:1:${i}` }, 'enter', 50);
  }
  const activeSet = new Set(['dyn:64:2_2:2:0']);
  discoverHotspot({ id: 'dyn:64:2_2:2:0' }, 'board', 200);
  pruneHotspotState(activeSet, 'dyn:64:1_1:0:0', 200);

  const saved = getHotspotSaveData();
  assert.ok(saved.discovered['perm:skyrim_mount_anthor'], 'perm entry must survive pruning');
  assert.ok(saved.cleared['perm:skyrim_mount_anthor'], 'perm cleared must survive pruning');
  assert.ok(saved.discovered['dyn:64:1_1:0:0'], 'locked hall must survive pruning');
  assert.ok(saved.discovered['dyn:64:2_2:2:0'], 'active dyn entry must survive pruning');
  assert.equal(saved.discovered['dyn:64:9_9:1:0'], undefined, 'stale dyn entry must be pruned');
  assert.ok(isColossusOnCooldown('dyn:64:1_1:0:0', 200));
  assert.ok(!isColossusOnCooldown('dyn:64:1_1:0:0', 200 + 7 * 1440));
  assert.ok(isHotspotHallCleared('perm:skyrim_mount_anthor'));
  assert.ok(JSON.stringify(saved).length < 1024, `save footprint too large: ${JSON.stringify(saved).length} bytes`);

  // Round-trip restore
  resetHotspotState();
  assert.equal(isHotspotDiscovered('perm:skyrim_mount_anthor'), false);
  restoreHotspotSaveData(saved);
  assert.equal(isHotspotDiscovered('perm:skyrim_mount_anthor'), true);
});

test('hotspotHallFoes swaps low-tier fodder while preserving Morrowind Bestiary & DEX high-tier foes', () => {
  const highDexId = Object.keys(ENEMY_BASICS)
    .map(Number)
    .find((id) => id >= 256 && id <= 290 && (ENEMY_BASICS[id]?.level ?? 0) >= 14);
  const input = [
    { mobileType: MOBILE_TYPES.Rat },
    { mobileType: MOBILE_TYPES.GiantBat },
    { mobileType: MW_BESTIARY_IDS.GoldenSaint },
    { mobileType: MW_BESTIARY_IDS.DraugrLord },
    { mobileType: MW_BESTIARY_IDS.Imperfect },
    { mobileType: MOBILE_TYPES.Warrior }, // human class
    ...(highDexId != null ? [{ mobileType: highDexId }] : []),
  ];
  const out = hotspotHallFoes(input, 3, 12345);
  assert.notEqual(out[0].mobileType, MOBILE_TYPES.Rat, 'Rat must be swapped');
  assert.notEqual(out[1].mobileType, MOBILE_TYPES.GiantBat, 'GiantBat must be swapped');
  assert.equal(out[2].mobileType, MW_BESTIARY_IDS.GoldenSaint, 'MW GoldenSaint must be preserved');
  assert.equal(out[3].mobileType, MW_BESTIARY_IDS.DraugrLord, 'MW DraugrLord must be preserved');
  assert.equal(out[4].mobileType, MW_BESTIARY_IDS.Imperfect, 'MW Imperfect must be preserved');
  assert.equal(out[5].mobileType, MOBILE_TYPES.Warrior, 'Human class must be preserved');
  if (highDexId != null) {
    assert.equal(out[6].mobileType, highDexId, `DEX high-tier ${highDexId} must be preserved`);
  }
});

test('applyHotspotRiskToFoe scales by strength, is idempotent, and skips allies/guards/quests', () => {
  const hs = { id: 'perm:test', effectiveTier: 3 };
  withPrefs({ mode: 'immersive', strength: 'brutal' }, () => {
    const foe = { maxHealth: 100, health: 100, damageScale: 1 };
    assert.equal(applyHotspotRiskToFoe(foe, hs), true);
    assert.equal(foe.maxHealth, 145);
    assert.equal(foe.damageScale, 1.5);
    assert.equal(foe.hotspotId, 'perm:test');
    // Idempotent second call
    assert.equal(applyHotspotRiskToFoe(foe, hs), false);
    assert.equal(foe.maxHealth, 145);

    for (const guard of [
      { allied: true },
      { team: 'PlayerAlly' },
      { isGuard: true },
      { isCityGuard: true },
      { isTownsfolk: true },
      { questBehaviour: {} },
      { isCompanion: true },
      { isSummon: true },
    ]) {
      const npc = { maxHealth: 100, health: 100, damageScale: 1, ...guard };
      assert.equal(applyHotspotRiskToFoe(npc, hs), false);
      assert.equal(npc.maxHealth, 100);
    }
  });

  withPrefs({ mode: 'off' }, () => {
    assert.equal(riskHotspotsMode(), 'off');
    assert.equal(hotspotAtPixel(205, 230, 59), null);
  });
});

test('pickBiomeColossus uses MW Bestiary IDs when enabled and falls back to vanilla when disabled', () => {
  const hs = { biomeHint: 'mountain' };
  try {
    bindBestiaryPrefReader(() => true);
    assert.equal(pickBiomeColossus(hs).mobileType, MW_BESTIARY_IDS.Udyrfrykte);
    bindBestiaryPrefReader(() => false);
    assert.equal(pickBiomeColossus(hs).mobileType, MOBILE_TYPES.Giant);
  } finally {
    bindBestiaryPrefReader(() => true);
  }
});

test('pref readers dynamically reflect live changes', () => {
  withPrefs({ mode: 'always', strength: 'mild', density: 'sparse', rotation: '7' }, () => {
    assert.equal(riskHotspotsMode(), 'always');
    assert.equal(hotspotStrengthMode(), 'mild');
    assert.equal(hotspotDensityMode(), 'sparse');
    assert.equal(hotspotRotationDays(), 7);
    assert.equal(isHotspotDiscovered('perm:never_visited'), true);
  });
});

test('dff-settings-contract: all 4 hotspot settings are registered in combat/enemies and pass checkFeature', () => {
  const ids = ['dff-risk-hotspots', 'dff-hotspot-strength', 'dff-hotspot-density', 'dff-hotspot-rotation'];
  for (const id of ids) {
    const entry = FEATURES.find((f) => f.id === id);
    assert.ok(entry, `FEATURES missing ${id}`);
    assert.deepEqual(checkFeature(entry), [], `checkFeature failed for ${id}`);
    const loc = whereIs(`feat:${id}`);
    assert.ok(loc, `settingsMap missing feat:${id}`);
    assert.equal(loc.tab.id, 'combat');
    assert.equal(loc.section.id, 'enemies');
  }
});

test('resolveNpcHotspotTalk is deterministic per NPC (no spam-farming) and uses in-world prose', () => {
  resetHotspotState();
  const ctx = {
    gameDay: 5,
    climateAt: () => CLIMATES.Woodlands,
    regionAt: () => 17,
    isWater: () => false,
    isDry: () => true,
    isNearTown: () => false,
    activeCrises: [],
  };
  withPrefs({ mode: 'immersive', density: 'dense', rotation: '14' }, () => {
    const r1 = resolveNpcHotspotTalk({ npcSeed: 123456, socialGroup: 0, reactionTier: 1, isInnkeeper: false, px: 180, py: 250, regionIndex: 17, ctx, nowMinutes: 100 });
    const r2 = resolveNpcHotspotTalk({ npcSeed: 123456, socialGroup: 0, reactionTier: 1, isInnkeeper: false, px: 180, py: 250, regionIndex: 17, ctx, nowMinutes: 105 });
    assert.equal(r1.knows, r2.knows);
    assert.equal(r1.hotspot?.id, r2.hotspot?.id, 'same NPC must stay bound to the same hotspot');
    assert.ok(!/Tier\s+[IVX0-9]|danger zone|Biome Colossus/i.test(r1.reply), `MMO jargon leaked into NPC reply: ${r1.reply}`);

    // Verify innkeeper & refusal paths never leak MMO jargon
    const inn = resolveNpcHotspotTalk({ npcSeed: 999111, socialGroup: 0, reactionTier: 2, isInnkeeper: true, px: 180, py: 250, regionIndex: 17, ctx, nowMinutes: 110 });
    assert.equal(inn.knows, true);
    assert.ok(!/Tier\s+[IVX0-9]|danger zone|Biome Colossus|Deep Sanctum/i.test(inn.reply));

    // Verify no two active hotspots overlap circles
    const active = getActiveHotspotsFor(180, 250, 17, ctx);
    for (let i = 0; i < active.length; i++) {
      for (let j = i + 1; j < active.length; j++) {
        const d = Math.hypot(active[i].x - active[j].x, active[i].y - active[j].y);
        assert.ok(d >= active[i].radiusPx + active[j].radiusPx, `overlapping hotspots: ${active[i].id} & ${active[j].id} dist=${d}`);
      }
    }

    // Once all hotspots are discovered, NPC returns allKnown (never promises a map mark)
    for (const h of active) discoverHotspot(h, 'console', 200);
    const done = resolveNpcHotspotTalk({ npcSeed: 777222, socialGroup: 0, reactionTier: 2, isInnkeeper: true, px: 180, py: 250, regionIndex: 17, ctx, nowMinutes: 210 });
    assert.equal(done.revealed, false);
    assert.equal(done.newlyMarked, false);
    assert.match(done.reply, /already know/i);
  });
});

test('immersive copy contains zero MMO tier jargon and formatRumourInput parses RSC tokens', () => {
  for (const lvl of [1, 2, 3, 4]) {
    const phrase = immersiveThreatPhrase(lvl, false);
    assert.ok(!/Tier\s+[IVX0-9]|danger zone|Elite Hall|Biome Colossus/i.test(phrase), phrase);
    const chip = buildHotspotHudChip({ id: 'perm:test', name: 'Gloamwatch Barrow', effectiveTier: lvl, isCrisis: false });
    assert.ok(chip && !/Tier\s+[IVX0-9]|danger zone/i.test(`${chip.foot} ${chip.say}`), JSON.stringify(chip));
    const enter = immersiveEntryLine({ name: 'Gloamwatch Barrow', effectiveTier: lvl, isCrisis: false });
    assert.ok(!/Tier\s+[IVX0-9]|danger zone|Elite Hall|Biome Colossus/i.test(enter), enter);
  }

  const parsed = formatRumourInput([
    { type: 'text', text: 'A plague strikes Daggerfall.' },
    { type: 'newLine' },
    { type: 'text', text: 'Healers urge caution.' },
  ]);
  assert.deepEqual(parsed, ['A plague strikes Daggerfall.', 'Healers urge caution.']);
  assert.ok(!parsed.join(' ').includes('[object Object]'));
});

test('hotspot_tp routes asynchronously through teleportTo and _teleportToPixel exits travelView and guards finite pos', async () => {
  const { readFileSync } = await import('node:fs');
  const { hostText } = await import('../hostText.mjs');
  const cmdSrc = readFileSync(new URL('../../src/systems/consoleCommands.js', import.meta.url), 'utf8');
  assert.match(cmdSrc, /'hotspot_tp',[\s\S]*?async \(args = \[\]\) => \{[\s\S]*?return await _hotspotRt\.teleport\(target\);/);

  const w = hostText('src/scenes/world.js');
  const tpBlock = w.match(/registerHotspotRuntime\(\{[\s\S]*?teleport:\s*async \(target\) => \{[\s\S]*?spawnColossus:/);
  assert.ok(tpBlock, 'hotspot runtime teleport must be async');
  assert.match(tpBlock[0], /await teleportTo\(pick, \{ zoneFree: true \}\)/);
  assert.doesNotMatch(tpBlock[0], /_teleportToPixel\?\.\(/);

  assert.match(w, /if \(travelView && \(travelView\.active \|\| travelView\.state !== 'off'\)\) \{\s*travelView\.exit\('door', true\);\s*setFlatLean\(0\);\s*\}/);
  assert.match(w, /if \(!pos \|\| !Number\.isFinite\(pos\[0\]\) \|\| !Number\.isFinite\(pos\[1\]\) \|\| !Number\.isFinite\(pos\[2\]\)\)/);
  assert.match(w, /cam\.pos = walkMode \? \[\.\.\.player\.eyeAt\(\)\] : \[pos\[0\], pos\[1\] \+ 40, pos\[2\]\];/);
});
