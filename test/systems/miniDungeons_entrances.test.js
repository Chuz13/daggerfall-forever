// @ts-check
import test from 'node:test';
import assert from 'node:assert/strict';

import { MINI_DUNGEON_ENTRANCE_BLUEPRINTS } from '../../src/world/miniDungeons/miniDungeonEntranceBlueprints.js';
import { validateMiniDungeonBlueprint, BANNED_EXTERIOR_MODELS } from '../../src/world/miniDungeons/miniDungeonBlueprint.js';
import { listMiniLocationBlueprints, getMiniLocationBlueprint, pickMiniLocationBlueprint } from '../../src/systems/miniDungeons/miniDungeonCatalog.js';
import { rollMiniDungeonEncounter } from '../../src/systems/miniDungeons/miniDungeonEncounters.js';
import { generateMiniDungeonContainerLoot } from '../../src/systems/miniDungeons/miniDungeonLoot.js';
import { FEATURES, checkFeature } from '../../src/systems/features.js';
import { whereIs } from '../../src/ui/settings/settingsMap.js';
import { setPref, getPref } from '../../src/systems/uiPrefs.js';
import { createMiniDungeonsHost } from '../../src/scenes/miniDungeons/miniDungeonHost.js';

test('all 12 entrance blueprints pass schema, radius <= 18, models <= 14, lights <= 2, zero banned models', () => {
  assert.equal(MINI_DUNGEON_ENTRANCE_BLUEPRINTS.length, 12);
  let overworld = 0;
  let underground = 0;
  for (const bp of MINI_DUNGEON_ENTRANCE_BLUEPRINTS) {
    const res = validateMiniDungeonBlueprint(bp);
    assert.equal(res.ok, true, `${bp.id} failed validation: ${res.errors.join('; ')}`);
    assert.equal(bp.entranceSite, true, `${bp.id} missing entranceSite`);
    assert.ok(bp.placement.radius <= 18, `${bp.id} radius ${bp.placement.radius} > 18`);
    const models = bp.exterior?.models ?? [];
    assert.ok(models.length <= 14, `${bp.id} has ${models.length} exterior models`);
    for (const m of models) {
      assert.equal(BANNED_EXTERIOR_MODELS.has(Number(m.modelId)), false, `${bp.id} uses banned model ${m.modelId}`);
    }
    const lights = (bp.exterior?.flats ?? []).filter((f) => f.light);
    assert.ok(lights.length <= 2, `${bp.id} has ${lights.length} exterior lights`);
    assert.ok(Array.isArray(bp.provinces) && bp.provinces.length > 0, `${bp.id} needs provinces`);
    assert.ok(['scholarly', 'alchemical', 'martial', 'arcane', 'reliquary'].includes(bp.lootProfile));
    if (bp.kind === 'overworld') overworld++;
    if (bp.kind === 'underground') {
      underground++;
      assert.ok(bp.interior.cells.length >= 18 && bp.interior.cells.length <= 26, `${bp.id} cells ${bp.interior.cells.length}`);
    }
  }
  assert.equal(overworld, 5);
  assert.equal(underground, 7);
  assert.equal(listMiniLocationBlueprints().length, 33);
  const gatehouse = MINI_DUNGEON_ENTRANCE_BLUEPRINTS.find((b) => b.id === 'ruined_gatehouse');
  const bastion = MINI_DUNGEON_ENTRANCE_BLUEPRINTS.find((b) => b.id === 'imperial_border_bastion');
  assert.equal(gatehouse?.overworldIcon?.modelId, 506);
  assert.notEqual(gatehouse?.exterior?.models?.[0]?.modelId, bastion?.exterior?.models?.[0]?.modelId);
});

test('miniDungeonsEntrances toggle filters picker while getMiniLocationBlueprint still resolves saved sites', () => {
  const prev = getPref('miniDungeonsEntrances');
  try {
    setPref('miniDungeonsEntrances', false);
    for (let i = 0; i < 40; i++) {
      const bp = pickMiniLocationBlueprint(100, () => (i / 40), ['overworld', 'underground']);
      assert.ok(bp && !bp.entranceSite, `unexpected entrance ${bp?.id} when disabled`);
    }
    assert.equal(getMiniLocationBlueprint('nordic_barrow_mouth')?.id, 'nordic_barrow_mouth');
  } finally {
    setPref('miniDungeonsEntrances', prev);
  }
});

test('province weighting favors matching province entrances across Tamriel', () => {
  const prev = getPref('miniDungeonsEntrances');
  try {
    setPref('miniDungeonsEntrances', true);
    let hits = 0;
    for (let i = 0; i < 100; i++) {
      const bp = pickMiniLocationBlueprint(100, () => (i / 100), ['underground'], { provinceKey: 'Skyrim' });
      if (bp?.provinces?.includes('Skyrim')) hits++;
    }
    assert.ok(hits >= 25, `expected Skyrim-weighted hits >= 25, got ${hits}`);
  } finally {
    setPref('miniDungeonsEntrances', prev);
  }
});

test('forcedLeader spawns a leader when hostile, and respects Peaceful (enemyChance === 0)', () => {
  const bp = getMiniLocationBlueprint('nordic_barrow_mouth');
  const peaceful = rollMiniDungeonEncounter(bp, { enemyChance: 0, playerLevel: 10, forcedLeader: true, rng: () => 0.1 });
  assert.equal(peaceful.hostile, false);
  assert.equal(peaceful.roster.length, 0);

  const hotspot = rollMiniDungeonEncounter(bp, { enemyChance: 1, playerLevel: 3, forcedLeader: true, rng: () => 0.5 });
  assert.equal(hotspot.hostile, true);
  assert.equal(hotspot.hasLeader, true);
});

test('generateMiniDungeonContainerLoot emits valid canonical items with lootProfile', () => {
  let seq = 0;
  const rng = () => ((seq++ * 0.137) % 1);
  const items = generateMiniDungeonContainerLoot(
    { id: 'main', role: 'main', lootBias: 1.3 },
    { playerLevel: 8, lootProfile: 'scholarly', regionIndex: 17, rng },
  );
  assert.ok(items.length > 0);
  for (const it of items) {
    assert.ok(it.uid, 'item must have uid');
    assert.ok(Number.isFinite(Number(it.value)), 'item value finite');
    assert.ok(Number.isFinite(Number(it.weightInKg)), 'item weight finite');
    assert.ok(Number(it.currentCondition) > 0, 'item condition positive');
  }
});

test('feat:mini-dungeons-entrances and feat:mini-dungeons-travel-stop contract & modes', () => {
  for (const id of ['mini-dungeons-entrances', 'mini-dungeons-travel-stop']) {
    const entry = FEATURES.find((f) => f.id === id);
    assert.ok(entry, `feature ${id} missing`);
    assert.deepEqual(checkFeature(entry), []);
    const loc = whereIs(`feat:${id}`);
    assert.equal(loc?.tab?.id, 'dff');
    assert.equal(loc?.section?.id, 'miniDungeons');
  }

  const prev = getPref('miniDungeonTravelStop');
  try {
    const host = createMiniDungeonsHost({
      built: () => new Map(),
      pixelTranslation: (px, py) => [px * 819.2, 0, py * 819.2],
      collider: () => ({ heightAt: () => 4 }),
    });
    const over = host.director.forceSpawn({ px: 10, py: 10, typeId: 'ruined_gatehouse', forcedHostile: false, rng: () => 0.2 });
    over.lx = 100; over.ly = 4; over.lz = 100;
    const delve = host.director.forceSpawn({ px: 11, py: 10, typeId: 'nordic_barrow_mouth', forcedHostile: false, rng: () => 0.2 });
    delve.lx = 100; delve.ly = 4; delve.lz = 100;
    const overWorld = host.siteCenterWorld(over);
    const delveWorld = host.siteCenterWorld(delve);

    setPref('miniDungeonTravelStop', 'delves');
    assert.equal(host.nearbyTravelInterrupt([overWorld[0], 4, overWorld[2] - 120], 250)?.promptMode, 'toast');
    assert.equal(host.nearbyTravelInterrupt([delveWorld[0], 4, delveWorld[2] - 120], 250)?.promptMode, 'prompt');

    setPref('miniDungeonTravelStop', 'toast');
    assert.equal(host.nearbyTravelInterrupt([delveWorld[0], 4, delveWorld[2] - 120], 250)?.promptMode, 'toast');

    setPref('miniDungeonTravelStop', 'all');
    assert.equal(host.nearbyTravelInterrupt([overWorld[0], 4, overWorld[2] - 120], 250)?.promptMode, 'prompt');

    setPref('miniDungeonTravelStop', 'off');
    assert.equal(host.nearbyTravelInterrupt([delveWorld[0], 4, delveWorld[2] - 120], 250), null);
  } finally {
    setPref('miniDungeonTravelStop', prev);
  }
});

test('forceSpawnHere on blocked town pixel falls back to finite non-water ground and frames entrance at ~14.5m', () => {
  let placedFeet = null;
  const host = createMiniDungeonsHost({
    built: () => new Map(),
    pixelBuilt: () => ({ px: 109, py: 158 }),
    currentPixel: () => ({ x: 109, y: 158 }),
    pixelTranslation: (px, py) => [px * 819.2, 0, py * 819.2],
    playerPos: () => [109 * 819.2 + 200, 12, 158 * 819.2 + 200],
    collider: () => ({ heightAt: () => 12 }),
    seaY: () => 0,
    spotOk: () => false,
    placeFeet: (pos, yaw) => { placedFeet = { pos, yaw }; },
    pipeline: { holdPlace: () => ({ release() {} }) },
  });

  const site = host.forceSpawnHere('ruined_gatehouse', true);
  assert.ok(site, 'forceSpawnHere should succeed on blocked pixel');
  assert.equal(host.director.active.has(site.id), true, 'site must remain active');
  assert.equal(site.hostile, true);
  assert.ok(Number.isFinite(site.lx) && Number.isFinite(site.lz), 'site local coordinates must be finite');

  const tp = host.teleportToActive('ruined_gatehouse');
  assert.equal(tp.ok, true);
  assert.ok(placedFeet, 'placeFeet should have been called');
  const [cx, , cz] = host.siteCenterWorld(site);
  const dist = Math.hypot(placedFeet.pos[0] - cx, placedFeet.pos[2] - cz);
  assert.ok(dist >= 13.5 && dist <= 16.0, `expected landing ~14.5m from entrance center, got ${dist}`);
});

test('forceSpawnHere returns null and leaves no ghost entry when heightAt returns NaN', () => {
  const host = createMiniDungeonsHost({
    built: () => new Map(),
    pixelBuilt: () => ({ px: 109, py: 158 }),
    currentPixel: () => ({ x: 109, y: 158 }),
    pixelTranslation: (px, py) => [px * 819.2, 0, py * 819.2],
    playerPos: () => [109 * 819.2 + 200, 12, 158 * 819.2 + 200],
    collider: () => ({ heightAt: () => NaN }),
    spotOk: () => false,
    pipeline: { holdPlace: () => ({ release() {} }) },
  });

  const site = host.forceSpawnHere('ruined_gatehouse', true);
  assert.equal(site, null);
  assert.equal(host.director.active.size, 0);
});
