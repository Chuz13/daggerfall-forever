// @ts-check
// ═══════════════════════════════════════════════════════════════════
// WAYS OF TAMRIEL — WAVE 2 RANGER TRACKING, EVASION & L10N TESTS
// ═══════════════════════════════════════════════════════════════════

import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  isElusivePreyEligible,
  getRegionalElusivePrey,
  acceptElusivePrey,
  getActiveElusivePrey,
  completeElusivePreyKill,
  buildElusivePreyNoticeCard,
  ELUSIVE_PREY_MILESTONE_DEEDS,
} from '../../src/systems/ways/elusivePrey.js';
import { getWayData, getWaysState } from '../../src/systems/ways/waysStore.js';
import { totalGoldAmount } from '../../src/systems/court.js';
import { _resetForTests as resetPrefs, setPref } from '../../src/systems/uiPrefs.js';
import { MOBILE_TYPES } from '../../src/characters/mobile/mobileTypes.js';
import { SURFACE_LIFT } from '../../src/combat/blood/bloodDecals.js';
import { foeDraw, CONCEAL_MODE } from '../../src/systems/combatVisuals.js';
import { avoidEncounterChance } from '../../src/systems/travel/travelOptions.js';
import {
  evaluateRangerAmbushOptions,
  computeRangerFlankSpot,
  getActiveRoadIntelBuff,
} from '../../src/systems/living/travelDirector.js';
import {
  evaluateHoldupTrailSense,
  resolveHoldupTrailSense,
  HOLDUP_OUTCOME,
} from '../../src/systems/living/banditHoldup.js';
import {
  buildLivingSiteBlueprint,
  LIVING_SITE_KINDS,
} from '../../src/systems/living/livingWorldSpawner.js';
import { EnemyAI, registerBeastPeaceCheck } from '../../src/characters/enemy/enemyMotor.js';
import {
  resetHotspotState,
  discoverHotspot,
  isHotspotDiscovered,
  getHotspotSaveData,
} from '../../src/systems/riskHotspots.js';
import { executeConsoleLine } from '../../src/systems/consoleCommands.js';
import {
  resetWaysState,
  _ensureWaysSaveRegisteredForTests,
} from '../../src/systems/ways/waysStore.js';
import {
  discoverWay,
  swearWay,
  setWayRankDirect,
} from '../../src/systems/ways/waysCore.js';
import {
  TRACK_ATLAS_ARCHIVE,
  TRACK_ATLAS_SIZE,
  TRACK_ARCHETYPES,
  hasTrackAtlas,
  getTrackAtlas,
  uploadTrackAtlas,
  trackAtlasCellUv,
  archetypeForMobileType,
  _resetTrackAtlasForTests,
} from '../../src/systems/ways/trackAtlas.js';
import {
  setActiveQuarry,
  getActiveQuarry,
  clearActiveQuarry,
  quarryCombatMods,
  rangerAvoidEncounterBonus,
  windwardSightMult,
  shadowStalkSightMult,
  rangerFoeSightMult,
  listenAtDoorFoes,
  detectColdDraftSecrets,
  WAY_RANGER_BLAZE_TAG,
  BLAZE_TRAIL_MAX_PER_DUNGEON,
  ensureRangerInnateAbilities,
  stripRangerInnateAbilities,
  recordBlazeAutomapNote,
  canExchangeTrailReport,
  exchangeTrailReport,
  canHearWayTavernRumor,
  hearWayTavernRumor,
  computeTrackReadingScore,
  describeTrackSpoor,
  filterOverworldMarks,
  isInsidePeacefulFrontierPost,
} from '../../src/systems/ways/rangerTracking.js';
import { createTrackingHost, MIN_TRACK_SLOPE_NY } from '../../src/scenes/ways/trackingHost.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

function makePlayer(level = 12) {
  return {
    isPlayer: true,
    level,
    skills: new Array(35).fill(50),
    customSkills: {},
    items: [],
    spells: [],
  };
}

function makeStubRenderer() {
  const uploads = [];
  const batches = [];
  const slotWrites = [];
  const draws = [];
  return {
    _snowRise: 0,
    _proj: new Float32Array(16),
    _view: new Float32Array(16),
    _camPos: [0, 1.7, 0],
    uploads,
    batches,
    slotWrites,
    draws,
    uploadTexture(archive, record, color32, opts) {
      uploads.push({ archive, record, color32, opts });
      return { archive, record };
    },
    createDecalBatch(capacity) {
      const b = { capacity, id: batches.length + 1 };
      batches.push(b);
      return b;
    },
    writeDecalSlot(batch, lo, floats) {
      slotWrites.push({ batch, lo, floats: new Float32Array(floats) });
    },
    drawDecals(batch, tex, ranges) {
      draws.push({ batch, tex, ranges, isPicture: Boolean(this._decalPicture) });
    },
    destroyDecalBatch() {},
    markForeignPass() {},
  };
}

beforeEach(() => {
  resetPrefs();
  _ensureWaysSaveRegisteredForTests();
  resetWaysState();
  clearActiveQuarry();
  resetHotspotState();
  _resetTrackAtlasForTests();
});

// ── 1. Lazy Track Atlas (38394) ──────────────────────────────────────────────

test('W2-TRACK-1: trackAtlas is strictly lazy until first 3D track draw and has all 7 archetypes', () => {
  assert.equal(TRACK_ATLAS_ARCHIVE, 38394);
  assert.equal(hasTrackAtlas(), false, 'atlas must NOT generate at module import (+0ms boot)');

  const renderer = makeStubRenderer();
  const host = createTrackingHost({ renderer: () => renderer });
  assert.equal(host.drawDecals(), 0);
  assert.equal(hasTrackAtlas(), false, 'empty drawDecals must NOT generate atlas');
  assert.equal(renderer.batches.length, 0, 'empty drawDecals must NOT create GPU decal batch');

  const atlas = getTrackAtlas();
  assert.equal(hasTrackAtlas(), true);
  assert.equal(atlas.width, TRACK_ATLAS_SIZE);
  assert.equal(atlas.height, TRACK_ATLAS_SIZE);
  assert.equal(atlas.colors.length, 512 * 512 * 4);
  assert.deepEqual(TRACK_ARCHETYPES, ['boot', 'paw', 'claw', 'hoof', 'drag', 'blood_spoor', 'blaze']);

  // Every archetype cell must contain painted non-zero alpha pixels
  for (const arch of TRACK_ARCHETYPES) {
    const uv = trackAtlasCellUv(arch);
    assert.ok(uv.u1 > uv.u0 && uv.v1 > uv.v0);
    const x0 = Math.floor(uv.u0 * 512);
    const y0 = Math.floor(uv.v0 * 512);
    const x1 = Math.floor(uv.u1 * 512);
    const y1 = Math.floor(uv.v1 * 512);
    let painted = 0;
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        if (atlas.colors[(y * 512 + x) * 4 + 3] > 0) painted++;
      }
    }
    assert.ok(painted > 100, `archetype ${arch} should have painted pixels`);
  }

  assert.equal(archetypeForMobileType(MOBILE_TYPES.GrizzlyBear), 'paw');
  assert.equal(archetypeForMobileType(MOBILE_TYPES.Daedroth), 'claw');
  assert.equal(archetypeForMobileType(MOBILE_TYPES.Centaur), 'hoof');
  assert.equal(archetypeForMobileType(MOBILE_TYPES.Zombie), 'drag');
  assert.equal(archetypeForMobileType(MOBILE_TYPES.Rogue), 'boot');

  const t1 = uploadTrackAtlas(renderer);
  const t2 = uploadTrackAtlas(renderer);
  assert.equal(t1, t2);
  assert.equal(renderer.uploads.length, 1);
  assert.equal(renderer.uploads[0].archive, 38394);
  host.dispose();
});

// ── 2. surfaceHit, Slope Rejection, Snow Lift & Floating-Origin Shift ────────

test('W2-TRACK-2: trackingHost strictly uses collider.surfaceHit (never raycastHit), rejects cliffs, lifts for snow, and shifts on offsetAll', () => {
  const renderer = makeStubRenderer();
  renderer._snowRise = 0.08;
  let surfaceHits = 0;
  let raycastHits = 0;
  let currentNormal = [0, 1, 0];
  let currentKey = null;

  const collider = {
    surfaceHit(origin, dir, maxDist) {
      surfaceHits++;
      assert.deepEqual(dir, [0, -1, 0]);
      assert.ok(maxDist > 0);
      return { point: [origin[0], 10, origin[2]], normal: [...currentNormal], key: currentKey };
    },
    raycastHit() {
      raycastHits++;
      throw new Error('trackingHost MUST NEVER call collider.raycastHit!');
    },
    bucketPose(key) {
      return key === 'moving_ship' ? { moving: true } : null;
    },
  };

  const host = createTrackingHost({
    renderer: () => renderer,
    collider: () => collider,
    mode: () => 'exterior',
  });

  // 1. Flat ground -> accepted
  const okDecal = host.stampExteriorTrack([5, 11, 8], 0.5, { archetype: 'paw' });
  assert.ok(okDecal);
  assert.equal(surfaceHits, 1);
  assert.equal(raycastHits, 0);
  assert.equal(host.exteriorCount, 1);
  assert.equal(host.hasExteriorBatch, false, 'batch stays lazy before drawDecals()');

  // 2. Steep cliff normal[1] < 0.75 -> rejected
  currentNormal = [0.8, MIN_TRACK_SLOPE_NY - 0.15, 0];
  assert.equal(host.stampExteriorTrack([6, 11, 8], 0, { archetype: 'boot' }), null);
  assert.equal(host.exteriorCount, 1);

  // 3. Moving surface (bucketPose) -> rejected
  currentNormal = [0, 1, 0];
  currentKey = 'moving_ship';
  assert.equal(host.stampExteriorTrack([7, 11, 8], 0, { archetype: 'boot' }), null);
  assert.equal(host.exteriorCount, 1);

  // 4. First draw creates lazy batch, uploads atlas 38394, and lifts Y by SURFACE_LIFT + _snowRise
  currentKey = null;
  assert.equal(host.drawDecals(), 1);
  assert.equal(host.hasExteriorBatch, true);
  assert.equal(renderer.batches.length, 1);
  assert.equal(renderer.batches[0].capacity, 96);
  assert.equal(renderer.draws.length, 1);
  assert.equal(renderer.draws[0].isPicture, true);
  const firstWrite = renderer.slotWrites[0].floats;
  // Vertex 0 Y is at index 1
  assert.ok(
    Math.abs(firstWrite[1] - (10 + SURFACE_LIFT + 0.08)) < 1e-4,
    `expected Y lifted by SURFACE_LIFT + _snowRise (got ${firstWrite[1]})`,
  );

  // 5. Floating-origin offsetAll shifts all live decals
  const moved = host.offsetAll([819.2, 0, -819.2]);
  assert.equal(moved, 1);
  assert.ok(Math.abs(okDecal.basePos[0] - 824.2) < 1e-4);
  assert.ok(Math.abs(okDecal.basePos[2] - (8 - 819.2)) < 1e-4);
  host.dispose();
});

// ── 3. WIND3 Draw-Order Pin in world.js ──────────────────────────────────────

test('W2-TRACK-3: world.js invokes waysHost.drawDecals() strictly BEFORE renderer.setFlatWind() (WIND3)', () => {
  const worldSrc = readFileSync(join(ROOT, 'src/scenes/world.js'), 'utf8');
  const decalIdx = worldSrc.indexOf('waysHost?.drawDecals?.();');
  const windIdx = worldSrc.indexOf('renderer.setFlatWind(');
  assert.ok(decalIdx > 0, 'world.js must call waysHost?.drawDecals?.()');
  assert.ok(windIdx > decalIdx, 'waysHost.drawDecals() MUST run strictly BEFORE setFlatWind()');
  assert.ok(windIdx - decalIdx < 600, 'drawDecals and setFlatWind should stay in the same exterior draw block');
});

// ── 4. Quarry Combat Mods & combatVisuals quarryReveal (A5 Classic Safe) ─────

test('W2-TRACK-4: quarryCombatMods & foeDraw quarryReveal honor CONCEAL_MODE.blend and Classic A5 skip', () => {
  const entity = makePlayer(18);
  discoverWay('ranger', { silent: true });
  swearWay('ranger', { entity });
  setWayRankDirect('ranger', 4, { entity });

  const invisFoe = {
    id: 'imp_7',
    entity: {
      uid: 77,
      name: 'Shadow Imp',
      health: 40,
      activeEffects: [{ kind: 'invisNormal' }],
    },
  };
  // Before Quarry Lock: invisible foe stays hidden even with ECV ON
  assert.deepEqual(foeDraw(invisFoe, true, 1.0), { kind: 'hidden' });

  // Explicit quarryReveal reveals with CONCEAL_MODE.blend = 1 when ECV ON, still hidden on Classic (!on)
  const explicitOn = foeDraw(invisFoe, true, 1.0, { quarryReveal: true });
  assert.equal(explicitOn.kind, 'conceal');
  assert.equal(explicitOn.visual.mode, CONCEAL_MODE.blend);
  assert.deepEqual(foeDraw(invisFoe, false, 1.0, { quarryReveal: true }), { kind: 'hidden' });

  // Live active Quarry automatically hooks foeDraw without changing 3-arg call sites
  setActiveQuarry(invisFoe, { durationMs: 60_000 });
  const hookedOn = foeDraw(invisFoe, true, 1.5);
  assert.equal(hookedOn.kind, 'conceal');
  assert.equal(hookedOn.visual.mode, CONCEAL_MODE.blend);
  assert.deepEqual(foeDraw(invisFoe, false, 1.5), { kind: 'hidden' });

  const mods = quarryCombatMods(entity, invisFoe, { unaware: true, basePiercePct: 0.30, staminaMode: 'combat' });
  assert.equal(mods.marked, true);
  assert.equal(mods.sweetSpotWindowMult, 1.25);
  assert.equal(mods.overHoldDrainMult, 0.80);
  assert.equal(mods.toHitBonus, 15);
  assert.equal(mods.ambushDmgMult, 1.25);
  assert.ok(Math.abs(mods.armorPiercePct - 0.10) < 1e-6);
  assert.equal(mods.trapPotencyMult, 1.25);
});

// ── 5. Aerial Sonar Pulse (W3 Bat Seam) ──────────────────────────────────────

test('W2-TRACK-5: onAerialSonarPulse populates shared sonar marks & Wyrd-Warden synergy auto-locks Quarry', () => {
  const host = createTrackingHost({
    playerPos: () => [0, 0, 0],
    mode: () => 'exterior',
  });
  const nearFoe = { id: 'wolf_1', entity: { name: 'Timber Wolf', health: 50 }, ai: { feet: [12, 0, 4] } };
  const midFoe = { id: 'bear_2', entity: { name: 'Grizzly', health: 90 }, ai: { feet: [42, 0, 0] } };

  // Base 35m pulse catches wolf (12.6m) but not bear (42m)
  const r1 = host.onAerialSonarPulse([0, 2, 0], 35, { isWyrdWarden: false, foes: [nearFoe, midFoe], nowMs: 1000 });
  assert.equal(r1.detected, 1);
  assert.equal(r1.quarryLocked, false);

  // Wyrd-Warden (+35% -> 47.25m) catches both AND auto-locks Quarry on nearest prey
  const r2 = host.onAerialSonarPulse([0, 2, 0], 35, { isWyrdWarden: true, foes: [nearFoe, midFoe], nowMs: 2000 });
  assert.equal(r2.detected, 2);
  assert.equal(r2.quarryLocked, true);
  assert.equal(getActiveQuarry(2000)?.targetRef, nearFoe);

  const compass = host.compassMarks([0, 0, 0], 2500);
  assert.ok(compass && compass.some((m) => m.mark === 'way_quarry') && compass.some((m) => m.mark === 'way_sonar'));
  host.dispose();
});

// ── 6. Blaze Trail (Cap 12 + automap.js rec.notes + Hotbar Innate) ───────────

test('W2-TRACK-6: Blaze Trail stamps chalk decals (cap 12/dungeon) and writes ascending automap rec.notes', () => {
  const entity = makePlayer(10);
  discoverWay('ranger', { silent: true });
  swearWay('ranger', { entity });
  assert.equal(ensureRangerInnateAbilities(entity), true);
  assert.ok(entity.spells.some((s) => s.tag === WAY_RANGER_BLAZE_TAG && s.noSpellPointCost === true));

  const renderer = makeStubRenderer();
  const collider = {
    surfaceHit(origin) {
      return { point: [origin[0], 0, origin[2]], normal: [0, 1, 0], key: null };
    },
  };
  const automapRec = { notes: new Map() };
  const host = createTrackingHost({
    renderer: () => renderer,
    collider: () => collider,
    mode: () => 'dungeon',
    automapRec: () => automapRec,
  });

  // Stamp 15 blazes -> active blaze count caps strictly at 12 (oldest slot recycled)
  for (let i = 0; i < 15; i++) {
    const res = host.blazeTrail({ playerPos: [i * 2, 1, 0], fwd: [1, 0, 0], label: `Fork ${i}` });
    assert.equal(res.ok, true);
    assert.ok(res.decal);
    assert.equal(res.note.ok, true);
  }
  assert.equal(host.blazeCount, BLAZE_TRAIL_MAX_PER_DUNGEON);
  assert.equal(host.dungeonCount, BLAZE_TRAIL_MAX_PER_DUNGEON);
  assert.equal(automapRec.notes.size, 15);
  assert.deepEqual([...automapRec.notes.keys()], [...Array(15).keys()]);

  // Record note helper clamps to 50 chars
  const longRes = recordBlazeAutomapNote(automapRec, [1, 2, 3], 'A'.repeat(90));
  assert.equal(longRes.note.length, 50);

  assert.equal(stripRangerInnateAbilities(entity), true);
  assert.ok(!entity.spells.some((s) => s.tag === WAY_RANGER_BLAZE_TAG));
  host.dispose();
});

// ── 7. Evasion, Windward, Shadow-Stalking, Listen at Doors & Cold-Draft ──────

test('W2-TRACK-7: avoidEncounterChance (+6..+30 cap 95%), travelDirector, banditHoldup, Windward, Shadow-Stalking, Listen & Cold-Draft', () => {
  // Classic inactive Ranger: exact original formula (50 + 60 - 50 = 60, capped at 75)
  assert.equal(rangerAvoidEncounterBonus(), 0);
  assert.equal(avoidEncounterChance(50, 60, 75), 60);

  const entity = makePlayer(15);
  discoverWay('ranger', { silent: true });
  swearWay('ranger', { entity });
  setWayRankDirect('ranger', 5, { entity });
  assert.equal(rangerAvoidEncounterBonus(), 30);
  assert.equal(avoidEncounterChance(50, 60, 75), 90);
  assert.equal(avoidEncounterChance(90, 90, 80), 95, 'Ranger evasion capped strictly at 95%');

  // Travel Director: Slip Past + Turn the Tables (Rank III+ 28-35m flanking)
  const tdOpts = evaluateRangerAmbushOptions(entity, { rangerRank: 3 });
  assert.equal(tdOpts.canSlipPast, true);
  assert.equal(tdOpts.canTurnTables, true);
  assert.equal(tdOpts.autoQuarryLeader, true);
  assert.ok(tdOpts.flankDistanceM >= 28 && tdOpts.flankDistanceM <= 35);
  const flankPos = computeRangerFlankSpot([0, 0, 0], 0, { distM: tdOpts.flankDistanceM });
  const flankDist = Math.hypot(flankPos[0], flankPos[2]);
  assert.ok(flankDist >= 27.9 && flankDist <= 35.1);

  // Bandit Holdup: Trail-Sense II+ pre-ring ChoiceWindow
  assert.equal(evaluateHoldupTrailSense({ playerEntity: entity, rangerRank: 1, rng: () => 0 }).triggered, false);
  const ts = evaluateHoldupTrailSense({ playerEntity: entity, rangerRank: 3, rng: () => 0.1 });
  assert.equal(ts.triggered, true);
  assert.ok(ts.options.some((o) => o.id === 'slip_past') && ts.options.some((o) => o.id === 'flank_ambush'));
  assert.equal(resolveHoldupTrailSense({ choice: 'slip_past', rangerRank: 3 }).outcome, HOLDUP_OUTCOME.TRAIL_SENSE_EVADED);
  const tsFlank = resolveHoldupTrailSense({ choice: 'flank_ambush', rangerRank: 3 });
  assert.equal(tsFlank.outcome, HOLDUP_OUTCOME.TRAIL_SENSE_FLANK);
  assert.equal(tsFlank.autoQuarryLeader, true);

  // Windward approach (-30% at Rank V when upwind, 1.0 downwind)
  assert.equal(
    windwardSightMult({ windV: [0, 0.02], playerPos: [0, 0, 20], foePos: [0, 0, 0], rangerRank: 5 }),
    0.70,
  );
  assert.equal(
    windwardSightMult({ windV: [0, -0.02], playerPos: [0, 0, 20], foePos: [0, 0, 0], rangerRank: 5 }),
    1.0,
  );

  // Shadow-Stalking (-15%..-25% dark unlit crouch, 1.0 if torch lit)
  assert.equal(shadowStalkSightMult({ crouching: true, torchLit: false, inDungeon: true, ambient: 0.2, rangerRank: 1 }), 0.85);
  assert.equal(shadowStalkSightMult({ crouching: true, torchLit: false, inDungeon: true, ambient: 0.2, rangerRank: 5 }), 0.75);
  assert.equal(shadowStalkSightMult({ crouching: true, torchLit: true, inDungeon: true, ambient: 0.2, rangerRank: 5 }), 1.0);
  assert.ok(rangerFoeSightMult({ windV: [0, 0.02], playerPos: [0, 0, 20], foePos: [0, 0, 0], crouching: true, torchLit: false, ambient: 0.1, rangerRank: 5 }) >= 0.55);

  // Listen at Doors (3m crouch -> 8s _trackPool pips)
  const behindFoe = { id: 'sk_1', entity: { name: 'Skeleton' }, ai: { feet: [0, 0, 8] } };
  const listenPips = listenAtDoorFoes({
    playerPos: [0, 0, 0],
    doorPos: [0, 0, 2],
    foes: [behindFoe],
    crouching: true,
    rangerRank: 1,
    nowMs: 5000,
  });
  assert.equal(listenPips.length, 1);
  assert.equal(listenPips[0].mark, 'way_sonar');
  assert.equal(listenPips[0].expiresAtMs, 13000);

  // Cold-Draft secret sense (6m, Rank II+, isSecretMover)
  const secretDoor = { key: 'sec:1', kind: 'door', special: true, triggerFlag: 0, state: 'start' };
  const chains = new Set(['sec:1']);
  const boxOf = () => ({ min: [2, 0, 2], max: [3, 2, 3] });
  assert.equal(detectColdDraftSecrets({ eye: [0, 1.5, 0], objects: [secretDoor], chainTargets: chains, boxOf, rangerRank: 1 }).length, 0);
  const drafts = detectColdDraftSecrets({ eye: [0, 1.5, 0], objects: [secretDoor], chainTargets: chains, boxOf, rangerRank: 2 });
  assert.equal(drafts.length, 1);
  assert.equal(drafts[0].objectKey, 'sec:1');
});

// ── 8. discoverHotspot('track'), Tavern/Traveler Trail Intel & Frontier v2 ───

test('W2-TRACK-8: discoverHotspot(..., "track"), 1/region/day trail report exchange, and Frontier v2 peaceful post safety', () => {
  const entity = makePlayer(10);
  discoverWay('ranger', { silent: true });
  swearWay('ranger', { entity });

  const hs = { id: 'dyn:test_hs_1', name: 'Ashwood Hollow' };
  assert.equal(canExchangeTrailReport(17, 1440), true);
  const ex1 = exchangeTrailReport({ regionIndex: 17, nowMinutes: 1440, entity, hotspots: [hs], source: 'tavern' });
  assert.equal(ex1.ok, true);
  assert.equal(isHotspotDiscovered('dyn:test_hs_1'), true);
  assert.equal(getHotspotSaveData().discovered['dyn:test_hs_1'].via, 'track');
  assert.equal(getActiveRoadIntelBuff(1500).active, true);

  // Same region same day -> blocked
  assert.equal(canExchangeTrailReport(17, 1500), false);
  const ex2 = exchangeTrailReport({ regionIndex: 17, nowMinutes: 1500, entity, source: 'frontier_traveler' });
  assert.equal(ex2.ok, false);

  // Different region or next day -> allowed
  assert.equal(canExchangeTrailReport(18, 1500), true);
  assert.equal(canExchangeTrailReport(17, 2880), true);

  // Direct discoverHotspot('track') union
  assert.equal(discoverHotspot({ id: 'perm:test_hs_2' }, 'track', 2000), true);
  assert.equal(getHotspotSaveData().discovered['perm:test_hs_2'].via, 'track');

  // Frontier v2 safety: peaceful Roadside Posts protect 48m radius; hostile strongholds do not
  const built = new Map([
    ['10,10', { px: 10, py: 10, frontier: [{ kind: 'roadside_post', peaceful: true, hostile: false, scenePos: [100, 0, 100] }] }],
    ['10,11', { px: 10, py: 11, frontier: [{ kind: 'stronghold', peaceful: false, hostile: true, scenePos: [300, 0, 300] }] }],
  ]);
  assert.equal(isInsidePeacefulFrontierPost([110, 0, 110], built), true, 'inside peaceful Roadside Post must be protected');
  assert.equal(isInsidePeacefulFrontierPost([305, 0, 305], built), false, 'hostile stronghold is not a peaceful post');
  assert.equal(isInsidePeacefulFrontierPost([0, 0, 0], built), false);
});

// ── 9. Console QA Subcommands ────────────────────────────────────────────────

test('W2-TRACK-9: ways console command supports arrow, trap, track, quarry, blaze, bivouac subcommands', () => {
  setPref('dffWays', true);
  const rArrow = executeConsoleLine('ways arrow all 10');
  assert.match(rArrow, /Ranger arrow stack/i);
  const rTrap = executeConsoleLine('ways trap all 2');
  assert.match(rTrap, /Iron Jaw Trap/i);
  const rTrack = executeConsoleLine('ways track status');
  assert.match(rTrack, /Tracking:/i);
  const rQuarry = executeConsoleLine('ways quarry status');
  assert.match(rQuarry, /Active Quarry:/i);
  const rBlaze = executeConsoleLine('ways blaze');
  assert.match(rBlaze, /Blaze Trail/i);
  const rBiv = executeConsoleLine('ways bivouac');
  assert.match(rBiv, /Ranger Bivouac:/i);
});

// ── 10. Live Wiring Regression (#6a Stealth, Ambush, Holdup, Camp Forage) ────

test('W2-TRACK-10: enemyMotor wires windward/shadowStalk sight mult & beast peace; spawner wires travel ambush & flank holdup; trackingHost auto-projects camp forage arcs', () => {
  const entity = makePlayer(14);
  discoverWay('ranger', { silent: true });
  swearWay('ranger', { entity });
  setWayRankDirect('ranger', 5, { entity });

  const openCollider = {
    raycast: () => Infinity,
    raycastHit: () => ({ dist: Infinity, key: null }),
  };

  // 1. Windward outdoors (-30% at Rank V): foe with 20m sight spots player at 17m downwind, NOT upwind!
  const foe = new EnemyAI(openCollider, [0, 0, 0], 0, { isHostile: true, mobileId: MOBILE_TYPES.Rogue });
  foe.sightRadius = 20;
  foe._senses([0, 0, 17], { windV: [0, 0.05], playerCrouching: false, playerTorchLit: false, inDungeon: false, ambient: 1.0 });
  assert.equal(foe.inSight, false, 'upwind Ranger Rank V reduces 20m foe sight to 14m (unseen at 17m)');
  foe._senses([0, 0, 17], { windV: [0, -0.05], playerCrouching: false, playerTorchLit: false, inDungeon: false, ambient: 1.0 });
  assert.equal(foe.inSight, true, 'downwind foe keeps full 20m sight (seen at 17m)');

  // 2. Shadow-Stalking in dark dungeon (-25% at Rank V): 20m -> 15m unlit crouch, restored to 20m if torch lit!
  foe._senses([0, 0, 17], { playerCrouching: true, playerTorchLit: false, inDungeon: true, ambient: 0.15 });
  assert.equal(foe.inSight, false, 'dark unlit dungeon crouch shrinks 20m sight to 15m');
  foe._senses([0, 0, 17], { playerCrouching: true, playerTorchLit: true, inDungeon: true, ambient: 0.15 });
  assert.equal(foe.inSight, true, 'lit torch breaks Shadow-Stalking');

  // 3. Thorn Spriggan beast peace hook on EnemyAI (ordinary wild beast stays passive until provoked)
  const bear = new EnemyAI(openCollider, [0, 0, 0], 0, { isHostile: true, mobileId: MOBILE_TYPES.GrizzlyBear });
  registerBeastPeaceCheck(() => true);
  try {
    bear._senses([0, 0, 8], { playerEntity: entity });
    assert.equal(bear.inSight, false, 'unprovoked wild beast stays peaceful when beastPeaceCheck is true');
    bear.makeHostileToPlayer();
    bear._senses([0, 0, 8], { playerEntity: entity });
    assert.equal(bear.inSight, true, 'provoked wild beast detects player normally');
  } finally {
    registerBeastPeaceCheck(null);
  }

  // 4. livingWorldSpawner travel ambush (BANDIT_CAMP with isTravelAmbush) exposes Ranger Slip Past & Turn the Tables
  const ambushBp = buildLivingSiteBlueprint({
    kind: LIVING_SITE_KINDS.BANDIT_CAMP,
    centerX: 20,
    centerZ: 20,
    heightAt: () => 0,
    regionIndex: 17,
    playerEntity: entity,
    isTravelAmbush: true,
    ambushDetectedByStealth: false,
  });
  assert.equal(ambushBp.meta.ambushDetectedByStealth, true, 'Ranger Rank V unlocks pre-ambush ChoiceWindow even if vanilla stealth misses');
  assert.equal(ambushBp.meta.rangerAmbush?.canTurnTables, true, 'Rank III+ unlocks Turn the Tables');
  assert.equal(ambushBp.actors[0].hostile, false, 'travel ambush camp waits unalerted for ChoiceWindow');

  // 5. livingWorldSpawner flanked holdup (spawnUnalerted) sets autoQuarryLeader
  const flankBp = buildLivingSiteBlueprint({
    kind: LIVING_SITE_KINDS.BANDIT_HOLDUP,
    centerX: 30,
    centerZ: 15,
    heightAt: () => 0,
    regionIndex: 17,
    playerEntity: entity,
    spawnUnalerted: true,
  });
  assert.equal(flankBp.meta.spawnUnalerted, true);
  assert.equal(flankBp.meta.autoQuarryLeader, true);

  // 6. trackingHost.tick auto-projects camp forage arcs from standingCamps (skipping alerted camps)
  const flatCollider = {
    surfaceHit(origin) {
      return { point: [origin[0], 0, origin[2]], normal: [0, 1, 0], key: null };
    },
  };
  const host = createTrackingHost({
    collider: () => flatCollider,
    mode: () => 'exterior',
    playerPos: () => [0, 0, 0],
    standingCamps: () => [
      { camp: 'me:camp1', pos: [50, 0, 0], type: MOBILE_TYPES.Rogue, label: 'Bandit Camp' },
      { camp: 'me:campAlerted', pos: [-50, 0, 0], type: MOBILE_TYPES.Rogue, label: 'Alerted Camp' },
    ],
    alertedCampKeys: () => new Set(['me:campAlerted']),
  });
  host.tick(0.05, { paused: false, nowMs: 5000 });
  assert.equal(host.exteriorCount, 6, 'projects 2x3 forage arc decals for unaware camp and skips alerted camp');
  host.dispose();
});

// ── 11. Elusive Prey Regional Rare Beast Hunts ───────────────────────────────

test('WAYS-ELUSIVE-1: Elusive Prey gates, Tamriel-wide determinism, dry/Frontier safety, and kill reward', () => {
  const entity = makePlayer(15);
  assert.equal(isElusivePreyEligible(), false, 'ineligible without sworn Way');

  // Ways OFF -> ineligible
  setPref('dffWays', false);
  assert.equal(isElusivePreyEligible(), false);
  setPref('dffWays', true);

  // Druid R-I ineligible; Druid R-II eligible
  discoverWay('druid', { silent: true });
  swearWay('druid', { entity });
  assert.equal(isElusivePreyEligible(), false, 'Druid R-I alone is not eligible');
  setWayRankDirect('druid', 2, { entity });
  assert.equal(isElusivePreyEligible(), true, 'Druid R-II is eligible');

  // Ranger R-I eligible across Iliac Bay (17) and outer Tamriel (62)
  discoverWay('ranger', { silent: true });
  swearWay('ranger', { entity });
  assert.equal(isElusivePreyEligible(), true);

  const hunt17 = getRegionalElusivePrey({ regionIndex: 17, townPx: 210, townPy: 180, nowMinutes: 1440 });
  const hunt17b = getRegionalElusivePrey({ regionIndex: 17, townPx: 210, townPy: 180, nowMinutes: 1440 });
  const hunt62 = getRegionalElusivePrey({ regionIndex: 62, townPx: 500, townPy: 320, nowMinutes: 1440 });
  assert.ok(hunt17 && hunt62);
  assert.deepEqual(hunt17, hunt17b, 'deterministic per region+week');
  assert.notEqual(hunt17.id, hunt62.id, 'unique per region');

  // Notice Board card accepts hunt
  const card = buildElusivePreyNoticeCard({ town: { px: 210, py: 180, name: 'Testtown' }, region: 17, nowMinutes: 1440 });
  assert.ok(card && card.key.startsWith('ways:elusive:17:'));
  assert.equal(getActiveElusivePrey(), null);
  card.onOpen();
  const active = getActiveElusivePrey();
  assert.ok(active && active.accepted && !active.slain && active.id === hunt17.id);

  // Complete kill awards gold, +80 milestone deeds, rarePreySlain++
  const goldBefore = totalGoldAmount(entity);
  const deedsBefore = getWaysState().sworn.ranger.deeds;
  const done = completeElusivePreyKill({ entity, foe: { _elusivePreyId: hunt17.id }, nowMinutes: 1440 });
  assert.equal(done.ok, true);
  assert.equal(done.deeds, ELUSIVE_PREY_MILESTONE_DEEDS);
  assert.equal(totalGoldAmount(entity), goldBefore + done.gold);
  assert.equal(getWaysState().sworn.ranger.deeds, deedsBefore + ELUSIVE_PREY_MILESTONE_DEEDS);
  assert.equal(getWayData('ranger').rarePreySlain, 1);

  // Cannot duplicate or re-offer same week in same region
  assert.equal(getActiveElusivePrey(), null);
  assert.equal(getRegionalElusivePrey({ regionIndex: 17, townPx: 210, townPy: 180, nowMinutes: 1440 }), null);
  assert.equal(acceptElusivePrey(hunt62), true);
  assert.equal(getActiveElusivePrey()?.id, hunt62.id);
});

// ── 12. 3-Cluster Directional Spoor Trails ───────────────────────────────────

test('WAYS-APPROACH-1: directional spoor stamps 3 clusters toward target, deduplicates, honors off pref & Frontier v2', () => {
  const flatCollider = {
    surfaceHit(origin) {
      return { point: [origin[0], 0, origin[2]], normal: [0, 1, 0], key: null };
    },
  };
  const targets = [
    { key: 'bounty:b1', kind: 'bounty', pos: [120, 0, 0], mobileType: MOBILE_TYPES.GrizzlyBear, label: 'Bounty Beast' },
    { key: 'hotspot:h1', kind: 'hotspot', pos: [0, 0, 400], label: 'Too Far' },
  ];
  const host = createTrackingHost({
    collider: () => flatCollider,
    mode: () => 'exterior',
    playerPos: () => [0, 0, 0],
    spoorTargets: () => targets,
    builtPixels: () => new Map([
      ['10,10', { px: 10, py: 10, frontier: [{ kind: 'roadside_post', peaceful: true, hostile: false, scenePos: [30, 0, 0] }] }],
    ]),
  });

  // Peaceful post at x=30 has a 48m safety buffer (excludes x=30 & x=62.4), leaving cluster 3 (2 decals)
  const n1 = host.projectDirectionalApproachTrails(5000);
  assert.equal(n1, 2, `expected 2 decals outside 48m Frontier v2 post buffer, got ${n1}`);
  // Second pass deduplicates
  assert.equal(host.projectDirectionalApproachTrails(6000), 0, 'deduplicates per site key');

  // Off pref stamps nothing
  setPref('dffWays3dTracks', 'off');
  host.onSceneReset();
  assert.equal(host.projectDirectionalApproachTrails(7000), 0, 'respects dffWays3dTracks=off');
  setPref('dffWays3dTracks', 'on');

  // Without peaceful post -> full 3 clusters (2 + 3 + 2 = 7 decals)
  const hostOpen = createTrackingHost({
    collider: () => flatCollider,
    mode: () => 'exterior',
    playerPos: () => [0, 0, 0],
    spoorTargets: () => [targets[0]],
  });
  assert.equal(hostOpen.projectDirectionalApproachTrails(8000), 7, '3 sequential clusters (2+3+2=7 decals)');
  host.dispose();
  hostOpen.dispose();
});

// ── 13. Rank III+ Tavern Rumors Across All 71 Regions ────────────────────────

test('WAYS-RUMOR-1: Rank III+ tavern rumors throttle 1/region/day across Iliac Bay & outer Tamriel and award +10 deeds', () => {
  const entity = makePlayer(18);
  discoverWay('ranger', { silent: true });
  swearWay('ranger', { entity });
  setWayRankDirect('ranger', 2, { entity });
  assert.equal(canHearWayTavernRumor(17, 1440), false, 'locked below Rank III');

  setWayRankDirect('ranger', 3, { entity });
  assert.equal(canHearWayTavernRumor(17, 1440), true, 'unlocked at Rank III in Iliac Bay');
  assert.equal(canHearWayTavernRumor(62, 1440), true, 'unlocked at Rank III in outer Tamriel');

  const hs = { id: 'dyn:rumor_hs_1', name: 'Briar Hollow' };
  const deedsBefore = getWaysState().sworn.ranger.deeds;
  const r1 = hearWayTavernRumor({ regionIndex: 17, nowMinutes: 1440, entity, hotspots: [hs] });
  assert.equal(r1.ok, true);
  assert.equal(r1.leadKind, 'hotspot');
  assert.equal(r1.deeds, 10);
  assert.equal(isHotspotDiscovered('dyn:rumor_hs_1'), true);
  assert.equal(getWaysState().sworn.ranger.deeds, deedsBefore + 10);

  // Same region same day -> blocked
  assert.equal(canHearWayTavernRumor(17, 1500), false);
  assert.equal(hearWayTavernRumor({ regionIndex: 17, nowMinutes: 1500, entity }).ok, false);

  // Outer Tamriel region same day -> allowed (Elusive Prey lead or fallback)
  const r62 = hearWayTavernRumor({ regionIndex: 62, nowMinutes: 1500, entity });
  assert.equal(r62.ok, true);
  assert.equal(r62.deeds, 10);
  assert.ok(r62.leadKind === 'prey' || r62.leadKind === 'fallback');
});

// ── 14. Dynamic Stat- & Rank-Scaled Track Identification ───────────────────────

test('WAYS-CLARITY-1: dynamic track identification scales by Wil/Int, Ranger rank, Druid beast bonus, distance & weather across OW bands, camps, and 3D whispers', () => {
  const lowEnt = makePlayer(5);
  lowEnt.stats = { strength: 40, intelligence: 30, willpower: 30, agility: 40, endurance: 40, personality: 40, speed: 40, luck: 40 };
  const sageEnt = makePlayer(10);
  sageEnt.stats = { strength: 40, intelligence: 80, willpower: 85, agility: 40, endurance: 40, personality: 40, speed: 40, luck: 40 };

  // Formula: 0.6*Wil + 0.4*Int + 16*rangerRank (+12 Druid beast-only when Ranger=0)
  const scLow = computeTrackReadingScore({ entity: lowEnt, rangerRank: 0, druidRank: 0, archetype: 'boot' });
  assert.equal(scLow.statBase, 30);
  assert.equal(scLow.trackSkill, 30);
  const scDruidPaw = computeTrackReadingScore({ entity: lowEnt, rangerRank: 0, druidRank: 1, archetype: 'paw' });
  assert.equal(scDruidPaw.trackSkill, 42);
  const scDruidBoot = computeTrackReadingScore({ entity: lowEnt, rangerRank: 0, druidRank: 1, archetype: 'boot' });
  assert.equal(scDruidBoot.trackSkill, 30, 'Druid affinity applies to paw/claw only');
  const scStorm = computeTrackReadingScore({ entity: sageEnt, rangerRank: 2, druidRank: 0, archetype: 'boot', storm: true });
  assert.equal(scStorm.envMult, 0.85);

  // Distance progression for non-Ranger (Rank 0): Tier 0 far -> Tier 1 mid; high stats max at 3a (NEVER 3b exact count)
  const farLow = describeTrackSpoor({
    surface: 'overworld_band', distM: 590, revealM: 260, spoorM: 600,
    mobileType: MOBILE_TYPES.Rogue, name: 'Rogue', count: 4, entity: lowEnt, rangerRank: 0,
  });
  assert.equal(farLow.tier, 0);
  assert.equal(farLow.label, 'Fresh Tracks');

  const midLow = describeTrackSpoor({
    surface: 'overworld_band', distM: 270, revealM: 260, spoorM: 600,
    mobileType: MOBILE_TYPES.Rogue, name: 'Rogue', count: 4, entity: lowEnt, rangerRank: 0,
  });
  assert.equal(midLow.tier, 1);
  assert.equal(midLow.label, 'Boot Prints');

  const closeSage = describeTrackSpoor({
    surface: 'overworld_band', distM: 265, revealM: 260, spoorM: 600,
    mobileType: MOBILE_TYPES.Rogue, name: 'Rogue', count: 4, entity: sageEnt, rangerRank: 0,
  });
  assert.equal(closeSage.tier, '3a', 'Rank 0 high Wil/Int reaches approximate size (3a), never exact count');
  assert.equal(closeSage.label, 'Rogue (few)');

  // Ranger R-II+ unlocks exact count (3b) up close; R-V near outer spoorM
  const closeR2 = describeTrackSpoor({
    surface: 'overworld_band', distM: 320, revealM: 308, spoorM: 720,
    mobileType: MOBILE_TYPES.GrizzlyBear, name: 'Grizzly Bear', count: 3, entity: sageEnt, rangerRank: 2,
  });
  assert.equal(closeR2.tier, '3b');
  assert.equal(closeR2.label, 'Grizzly Bear (3)');

  const farR5 = describeTrackSpoor({
    surface: 'overworld_band', distM: 880, revealM: 380, spoorM: 900,
    mobileType: MOBILE_TYPES.Rogue, name: 'Rogue', count: 5, entity: sageEnt, rangerRank: 5,
  });
  assert.equal(farR5.tier, '3b', 'Ranger Rank V identifies exact count even near outer spoor edge');
  assert.equal(farR5.label, 'Rogue (5)');

  // Overworld filterOverworldMarks: legacy fallback preserved when omitted, dynamic labels when bandInfo/campInfo provided
  const rawMarks = [
    { key: 'band:b1', kind: 'band', label: 'Rogue band, 4', at: [420, 0, 0] },
    { key: 'camp:c1', kind: 'camp', label: 'Orc camp, 3', at: [0, 0, 420] },
  ];
  const legacyOut = filterOverworldMarks(rawMarks, { playerPos: [0, 0, 0], mode: 'tracks', rangerRank: 0 });
  assert.equal(legacyOut.find((m) => m.key === 'track:b1:0')?.label, 'Fresh Tracks');
  assert.equal(legacyOut.find((m) => m.key === 'track:smoke:c1')?.label, 'Campfire Smoke');

  const dynOut = filterOverworldMarks(rawMarks, {
    playerPos: [0, 0, 0],
    playerEntity: sageEnt,
    mode: 'tracks',
    rangerRank: 3,
    bandInfo: (id) => (id === 'b1' ? { mobileType: MOBILE_TYPES.Rogue, name: 'Rogue', count: 4 } : null),
    campInfo: (id) => (id === 'c1' ? { mobileType: MOBILE_TYPES.Orc, name: 'Orc', count: 3 } : null),
  });
  assert.equal(dynOut.find((m) => m.key === 'track:b1:0')?.label, 'Rogue (4)');
  assert.equal(dynOut.find((m) => m.key === 'track:smoke:c1')?.label, 'Camp: Orc (3)');

  // 3D ground_3d hover whisper: exact count for Ranger R-III+, falls back to base archetype whisper for low-stat Rank 0
  const flatCollider = {
    surfaceHit(origin) {
      return { point: [origin[0], 0, origin[2]], normal: [0, 1, 0], key: null };
    },
  };
  const said = [];
  discoverWay('ranger', { silent: true });
  swearWay('ranger', { entity: sageEnt });
  setWayRankDirect('ranger', 3, { entity: sageEnt });
  const host = createTrackingHost({
    collider: () => flatCollider,
    mode: () => 'exterior',
    playerEntity: () => sageEnt,
    playerPos: () => [0, 0, 0],
    say: (msg) => said.push(msg),
  });
  host.stampExteriorTrack([0, 0, 2], 0, { archetype: 'boot', clusterId: 'c_dyn', name: 'Rogue', count: 4, nowMs: 1000 });
  const wR3 = host.evaluateHoverWhisper([0, 1.5, 0], [0, -0.5, 0.86], 10000);
  assert.equal(wR3, 'Fresh tracks of Rogue (4) lead onward.');
  host.dispose();

  setWayRankDirect('ranger', 0, { entity: lowEnt });
  const hostLow = createTrackingHost({
    collider: () => flatCollider,
    mode: () => 'exterior',
    playerEntity: () => lowEnt,
    playerPos: () => [0, 0, 0],
  });
  hostLow.stampExteriorTrack([0, 0, 2], 0, { archetype: 'paw', clusterId: 'c_low', name: 'Wolf', count: 2, nowMs: 1000 });
  const wLow = hostLow.evaluateHoverWhisper([0, 1.5, 0], [0, -0.5, 0.86], 20000);
  assert.match(wLow, /pawprints/i, 'low-stat Rank 0 falls back to base archetype whisper');
  hostLow.dispose();
});

// ── 15. Audit Live-Path Regression Guards (P0 + P1 + P2) ─────────────────────

test('WAYS-AUDIT-LIVE-1: sensesContext passthrough, groupCamps type, async Elusive Prey, Vampire/Lich cap, itemLaw primers, spellPointCost, green_thumb & trap craft', async () => {
  const { sensesContext } = await import('../../src/scenes/shared.js');
  const { groupCamps } = await import('../../src/world/campShared.js');
  const { createWaysHost } = await import('../../src/scenes/ways/waysHost.js');
  const { shiftWayHarmony, getWaysUiActions, setActiveSynergy } = await import('../../src/systems/ways/waysCore.js');
  const { itemFindings } = await import('../../src/systems/item/itemLaw.js');
  const { mintWayPrimer } = await import('../../src/systems/ways/wayPrimers.js');
  const { spellPointCost } = await import('../../src/ui/spellbookWindow.js');
  const { gentleHarvestBonus } = await import('../../src/systems/ways/druidWildcraft.js');
  const { craftRangerTrap } = await import('../../src/systems/ways/rangerTraps.js');
  const { getWayEntry } = await import('../../src/systems/ways/waysStore.js');

  const ent = makePlayer(12);
  ent.goldPieces = 200;

  // 1. P0 #3: sensesContext preserves windV, playerTorchLit, ambient, inDungeon
  const sc = sensesContext(ent, 1440, { windV: [0, 0.05], playerTorchLit: true, ambient: 0.2, inDungeon: true });
  assert.deepEqual(sc.windV, [0, 0.05]);
  assert.equal(sc.playerTorchLit, true);
  assert.equal(sc.ambient, 0.2);
  assert.equal(sc.inDungeon, true);

  // 2. P1 #18: groupCamps preserves mobileType (`type`)
  const camps = groupCamps([{ camp: 'me:1', kind: 'pack', type: MOBILE_TYPES.GrizzlyBear, feet: [0, 0, 0] }], () => 'Grizzly Bear');
  assert.equal(camps[0].type, MOBILE_TYPES.GrizzlyBear);

  // 3. P0 #1 + P0 #2: waysHost async spawnFoe Elusive Prey spawns ONCE & Beast Whistle UI action doesn't crash
  discoverWay('ranger', { silent: true });
  discoverWay('druid', { silent: true });
  swearWay('ranger', { entity: ent });
  swearWay('druid', { entity: ent });
  setWayRankDirect('ranger', 2, { entity: ent });
  setWayRankDirect('druid', 2, { entity: ent });
  setActiveSynergy('wyrd_warden', { entity: ent });

  let spawns = 0;
  let lastSpawned = null;
  let curPx = 210;
  let curPy = 180;
  const host = createWaysHost({
    mode: () => 'exterior',
    playerEntity: () => ent,
    playerPixel: () => ({ px: curPx, py: curPy, region: 17 }),
    playerPos: () => [0, 0, 0],
    playerYaw: () => 0,
    spawnFoe: async (mob, pos) => {
      spawns++;
      lastSpawned = { mob, pos, ai: { feet: [...pos] }, entity: { name: 'Bear', health: 100, maxHealth: 100 } };
      return lastSpawned;
    },
  });
  const hunt = host.acceptElusivePreyHere();
  assert.ok(hunt);
  curPx = hunt.px;
  curPy = hunt.py;
  host.tick(0.05, { paused: false, nowMs: 2000 });
  await Promise.resolve();
  await Promise.resolve();
  host.tick(0.05, { paused: false, nowMs: 5000 });
  assert.equal(spawns, 1, 'async spawnFoe must NOT spam duplicate Elusive Prey');
  assert.equal(lastSpawned.entity._elusivePreyId, hunt.id);
  assert.equal(lastSpawned.entity.name, hunt.name);
  assert.ok(lastSpawned.entity.maxHealth > 100, 'HP mult applied after Promise resolves');
  assert.doesNotThrow(() => getWaysUiActions()?.triggerBeastWhistle?.());
  host.dispose();

  // 4. P1 #15: real Vampire/Lich racialOverride caps Druid Harmony <= 0
  ent.racialOverride = { kind: 'racialOverride', racial: 'vampirism' };
  shiftWayHarmony('druid', 50, { entity: ent });
  assert.ok(getWayEntry('druid').harmony <= 0, 'real Vampire racialOverride caps Druid Harmony <= 0');
  ent.racialOverride = null;

  // 5. P1 itemLaw clean on Way Primers (#860..#865)
  const primer = mintWayPrimer('druid');
  assert.deepEqual(itemFindings(primer), []);

  // 6. P2 Spellbook 0 SP on way_* spells
  assert.equal(spellPointCost({ tag: 'way_druid_form_wolf', cost: 5 }, () => 5), 0);

  // 7. P1 #19: green_thumb R-I + wyrd_warden bonus in gentleHarvestBonus
  const gh = gentleHarvestBonus(ent, 118);
  assert.equal(gh.active, true);
  assert.equal(gh.bonusCount, 2, 'gentleHarvest (+1) + wyrd_warden (+1)');

  // 8. P2 #2: craftRangerTrap works cleanly
  const crafted = craftRangerTrap(785, ent);
  assert.equal(crafted.ok, true);
  assert.equal(ent.goldPieces, 180);
});

test('WAYS-PLAYTEST-FIXES: gamePaused exterior tick, surfaceHit {dist,normal}, Venom HUD chip, Sacred Grove rect, Wild Form reach, Spellbook & Listen-at-Doors', async () => {
  const { readFileSync } = await import('node:fs');
  const worldSrc = readFileSync(new URL('../../src/scenes/world.js', import.meta.url), 'utf8');
  assert.match(worldSrc, /waysHost\?\.tick\?\.\(dt,\s*\{\s*paused:\s*gamePaused\(\)\s*\}\)/, 'world.js must pass gamePaused() (not imported function held)');
  assert.doesNotMatch(worldSrc, /waysHost\?\.tick\?\.\(dt,\s*\{\s*paused:\s*held\s*\}\)/, 'paused: held function bug must never return');

  // 1. surfaceHit { dist, key, normal } (no .point) stamps 3D decals properly in blazeTrail
  const th = createTrackingHost({
    playerPos: () => [10, 2, 10],
    playerFwd: () => [0, 0, 1],
    collider: () => ({ surfaceHit: () => ({ dist: 2.5, key: null, normal: [0, 1, 0] }) }),
    mode: () => 'exterior',
    automapRec: () => null,
  });
  const bl = th.blazeTrail({ playerPos: [10, 2, 10], fwd: [0, 0, 1] });
  assert.equal(bl.ok, true, 'blazeTrail succeeds with real surfaceHit {dist, normal} shape');
  assert.ok(bl.decal, '3D chalk decal stamped');
  th.dispose();

  // 2. Listen at Doors does NOT swallow E when Ways is OFF or non-Ranger
  const thOff = createTrackingHost({
    playerPos: () => [0, 0, 0],
    isCrouching: () => true,
  });
  const lr = thOff.listenAtDoor({ playerPos: [0, 0, 0], doorPos: [1, 0, 0], foes: [] });
  assert.equal(lr.handled, false, 'non-Ranger must not intercept closed dungeon door E');
  thOff.dispose();

  // 3. Venom-Barbed arrow DoT surfaces Poisoned chip in enemyEffectsView
  const { applyRangerArrowDot, clearAetherFlares } = await import('../../src/systems/ways/rangerArrows.js');
  const { collectEnemyEffects } = await import('../../src/ui/hud/enemyEffectsView.js');
  clearAetherFlares();
  const foe = { dead: false, entity: { health: 50, maxHealth: 50, activeEffects: [] } };
  applyRangerArrowDot(foe, 'poison', 6, 6);
  const fx = collectEnemyEffects(foe);
  assert.ok(fx.some((e) => e.glyph === 'poison' && e.key === 'wayDot:poison'), 'Venom-Barbed DoT appears as poison chip');
  clearAetherFlares();

  // 4. Sacred Grove positional rect check allows open wild soil outside wodSite/locationRect on the same pixel
  const { checkSacredGrovePlacement } = await import('../../src/systems/ways/druidWildcraft.js');
  const pixelWithRuin = { wodSite: { xMin: 10, xMax: 18, yMin: 10, yMax: 18 } };
  const outsideRuin = checkSacredGrovePlacement({
    origin: [0, 0, 0],
    pos: [600, 0, 600],
    pixel: pixelWithRuin,
    px: 10,
    py: 10,
    inTown: false,
  });
  assert.equal(outsideRuin.ok, true, 'open ground far from wodSite on same pixel is allowed');
  const insideRuin = checkSacredGrovePlacement({
    origin: [0, 0, 0],
    pos: [90, 0, 90],
    pixel: pixelWithRuin,
    px: 10,
    py: 10,
    inTown: false,
  });
  assert.equal(insideRuin.ok, false, 'standing inside wodSite rect is still blocked');

  // 5. Wild Form melee reach helper & Spellbook clean descriptions/tags
  const { playerMeleeCanHit } = await import('../../src/combat/playerWeapon.js');
  assert.equal(playerMeleeCanHit(3.8, true, true), false, 'human reach stays 2.5m');
  assert.equal(playerMeleeCanHit(3.8, true, true, 4.0), true, 'Bear/Bat reach 4.0m connects at 3.8m');

  const { spellFrame, wayInnateDescription } = await import('../../src/ui/enhanced/enhancedSpellbook.js');
  assert.equal(spellFrame({ tag: 'way_druid_bat', element: 4, rangeType: 0 }).element, 'Way Ability');
  assert.notEqual(wayInnateDescription('way_druid_bat'), wayInnateDescription('way_ranger_blaze'));
  assert.notEqual(wayInnateDescription('way_druid_commune'), wayInnateDescription('way_druid_weather'));
});

test('WAYS-BATCH3: Aether-Flare tracks moving foe, ArrowFlight caches mesh, Sacred Grove pos shifts, Bat attack plays 0->3, Reflect gates oaths', async () => {
  const { spawnAetherFlareLight, tickAetherFlares, clearAetherFlares } = await import('../../src/systems/ways/rangerArrows.js');
  clearAetherFlares();
  const targetFoe = { dead: false, entity: { health: 40 }, ai: { feet: [10, 0, 10], height: 2.0 } };
  const flare = spawnAetherFlareLight([10, 1.3, 10], { attachedFoe: targetFoe });
  assert.ok(flare);
  targetFoe.ai.feet = [20, 0, 25];
  tickAetherFlares(0.5, { paused: false });
  assert.equal(flare.light.x, 20, 'flare light tracks moving foe X');
  assert.equal(flare.light.z, 25, 'flare light tracks moving foe Z');
  targetFoe.dead = true;
  targetFoe.ai.feet = [99, 0, 99];
  tickAetherFlares(0.5, { paused: false });
  assert.equal(flare.light.x, 20, 'flare detaches on death and stays on corpse');
  clearAetherFlares();

  // ArrowFlight caches _arrowGpu synchronously for subsequent shots
  const { ArrowFlight } = await import('../../src/combat/arrowFlight.js');
  const fakeMesh = { id: 99800, bounds: [0, 0, 0, 0.5] };
  let fetchCount = 0;
  const af = new ArrowFlight({ getGpuMesh: () => { fetchCount++; return fakeMesh; } });
  af.fire([0, 1.6, 0], [0, 0, 1], { fromPlayer: true });
  await Promise.resolve();
  af.fire([0, 1.6, 0], [0, 0, 1], { fromPlayer: true });
  assert.equal(fetchCount, 1, 'arrow mesh fetched once and cached');
  assert.equal(af.arrows[1].gpu, fakeMesh, '2nd arrow gets mesh synchronously on frame 0');

  // Sacred Grove pos accessor shifts with floating origin
  const { createWildcraftItem, useWildcraftItem, activeSacredGrovePos, offsetSacredGroveLight, clearSacredGroveLight } =
    await import('../../src/systems/ways/druidWildcraft.js');
  const seed = createWildcraftItem(762, 1, { ensureArt: false });
  const ent = { items: [seed], level: 10, maxHealth: 50, health: 50 };
  useWildcraftItem(seed, ent, { pos: [100, 2, 200], px: 50, py: 50, region: 1, inTown: false });
  assert.deepEqual(activeSacredGrovePos(), [100, 2, 200]);
  offsetSacredGroveLight([-10, 0, 5]);
  assert.deepEqual(activeSacredGrovePos(), [90, 2, 205]);
  clearSacredGroveLight();

  // Growth tab gates Swear/Release/Synergy/Epithet behind waysReflect
  const { readFileSync } = await import('node:fs');
  const gSrc = readFileSync(new URL('../../src/ui/growth/growthTab.js', import.meta.url), 'utf8');
  assert.match(gSrc, /const canReflect = Boolean\(ctx\.waysReflect\)/);
  assert.match(gSrc, /synSel\.disabled = !canReflect \|\| synergies\.length === 0/);
  assert.match(gSrc, /epSel\.disabled = !canReflect \|\| epithets\.length === 0/);
  assert.match(gSrc, /swearBtn\.disabled = !canReflect/);
  assert.match(gSrc, /relBtn\.disabled = !canReflect/);
  const wSrc = readFileSync(new URL('../../src/scenes/world.js', import.meta.url), 'utf8');
  assert.match(wSrc, /openWays:[\s\S]{0,120}waysReflect:\s*true/);
  const wmSrc = readFileSync(new URL('../../src/scenes/worldModes.js', import.meta.url), 'utf8');
  assert.match(wmSrc, /openWays:[\s\S]{0,120}waysReflect:\s*true/);
});

test('WAYS-SPENT-SHAFTS: #773/#774/#775 stay visually stuck (cap 16, TTL, offsetAll, clear) without being lootable', async () => {
  const { ArrowFlight, SPENT_SHAFTS_MAX, stickable } = await import('../../src/combat/arrowFlight.js');
  assert.equal(stickable({ fromPlayer: true, arrowTemplate: 775 }), false, '#775 flare is never lootable');
  const fakeMesh = { id: 99800, bounds: [0, 0, 0, 0.5] };
  const af = new ArrowFlight({ getGpuMesh: () => fakeMesh });
  for (let i = 0; i < SPENT_SHAFTS_MAX + 5; i++) {
    af._stickSpentVisual({ fromPlayer: true, arrowTemplate: 775 }, [i, 0, 0], [0, -1, 0], true);
  }
  assert.equal(af._spentShafts.length, SPENT_SHAFTS_MAX, 'capped at SPENT_SHAFTS_MAX');
  assert.equal(af._spentShafts[0].pos[0], 5, 'oldest shafts dropped first');
  af.offsetAll([10, 0, -5]);
  assert.equal(af._spentShafts[0].pos[0], 15, 'offsetAll shifts spent shafts');
  af.update(35, {});
  assert.equal(af._spentShafts.length, 0, 'TTL expires spent shafts cleanly');
  af._stickSpentVisual({ fromPlayer: true, arrowTemplate: 773 }, [1, 1, 1], [0, 0, 1], false);
  af.clear();
  assert.equal(af._spentShafts.length, 0, 'clear wipes spent shafts');
});

test('WAYS-FINAL-POLISH: Sacred Grove E-interact + Rest note, Nature Defense spawns/auto-resolve/grounded marks, and 3-cluster approach spoor', async () => {
  const { readFileSync } = await import('node:fs');
  const { createWaysHost } = await import('../../src/scenes/ways/waysHost.js');
  const { createDruidNatureHost } = await import('../../src/scenes/ways/druidNatureHost.js');
  const { createWildcraftItem, useWildcraftItem, activeSacredGrovePos, clearSacredGroveLight } =
    await import('../../src/systems/ways/druidWildcraft.js');

  // 1. Sacred Grove E-interaction opens Rest and announces shelter bonus
  const ent = makePlayer(15);
  discoverWay('druid', { silent: true });
  discoverWay('ranger', { silent: true });
  swearWay('druid', { entity: ent });
  swearWay('ranger', { entity: ent });
  const seed = createWildcraftItem(762, 1, { ensureArt: false });
  ent.items = [seed];
  useWildcraftItem(seed, ent, { pos: [50, 2, 50], px: 100, py: 100, region: 17, inTown: false });
  assert.deepEqual(activeSacredGrovePos(), [50, 2, 50]);

  let restOpened = 0;
  const said = [];
  const host = createWaysHost({
    mode: () => 'exterior',
    playerEntity: () => ent,
    playerPixel: () => ({ px: 100, py: 100, region: 17 }),
    playerPos: () => [50, 2, 48],
    playerEye: () => [50, 3.6, 48],
    playerFwd: () => [0, 0, 1],
    heightAt: () => 85,
    openRest: () => { restOpened++; },
    say: (m) => said.push(m),
    spoorTargets: () => [{ key: 'bounty:wraiths', kind: 'bounty', pos: [120, 85, 50], label: 'Bounty: Wraiths' }],
  });
  const handled = host.tryReclaimOrExamine([50, 3.6, 48], [0, 0, 1]);
  assert.equal(handled, true, 'E near Sacred Grove handles interaction');
  assert.equal(restOpened, 1, 'E near Sacred Grove opens Rest');
  assert.ok(said.some((m) => /Sacred Grove/i.test(m)), 'announces Sacred Grove sanctuary bonus');
  clearSacredGroveLight();

  // 2. enhancedRest.js renders .grove-note when place.sacredGrove is true
  const restSrc = readFileSync(new URL('../../src/ui/enhanced/enhancedRest.js', import.meta.url), 'utf8');
  assert.match(restSrc, /place\?\.sacredGrove[\s\S]{0,120}grove-note[\s\S]{0,120}ways\.rest\.sacredGrove/);

  // 3. Overworld filterOverworldMarks emits 3-cluster approach trail pointing into bounty
  setPref('dffWaysOverworldTrack', 'tracks');
  const owMarks = host.filterOverworldMarks([]);
  const approachMarks = owMarks.filter((m) => m.trackGroup === 'approach:bounty:wraiths');
  assert.equal(approachMarks.length, 3, 'emits 3 Overworld breadcrumbs pointing into bounty');
  assert.equal(approachMarks[2].tipPoint, true, 'last breadcrumb is leading chevron');
  assert.equal(approachMarks[0].arcPx, undefined, 'approach trail stays clean without danger circle');
  host.dispose();

  // 4. Nature Defense spawns physical actors for all 4 event types, uses adoptLight, auto-resolves, and shifts in offsetAll
  const addedLights = [];
  const removedLights = [];
  const spawned = [];
  const nh = createDruidNatureHost({
    mode: () => 'exterior',
    playerEntity: () => ent,
    playerPixel: () => ({ px: 200, py: 200, region: 17 }),
    playerPos: () => [0, 10, 0],
    playerYaw: () => 0,
    heightAt: () => 85,
    addLight: (l) => addedLights.push(l),
    removeLight: (l) => removedLights.push(l),
    spawnFoe: async (mobileType, pos, opts) => {
      const rec = {
        mobileType,
        livingSiteKind: opts?.livingSiteKind,
        dead: false,
        ai: { feet: [...pos], isHostile: true, target: null },
        entity: { name: 'Foe', health: 100, maxHealth: 100 },
      };
      spawned.push(rec);
      return rec;
    },
  });

  // 4a. Blighted Grove adds adopted point light + hostiles
  const blight = nh.ensureSectorSite({ px: 200, py: 200, region: 17, pos: [0, 85, 0], forceEventId: 'EVT_DRUID_BLIGHTED_GROVE', force: true });
  await new Promise((r) => setTimeout(r, 15));
  assert.ok(blight && blight._spawned && blight.hostiles.length >= 2, 'Blighted Grove spawns hostiles');
  assert.equal(addedLights.length, 1, 'Blighted Grove registers dynamic light');
  assert.equal(typeof addedLights[0].x, 'number', 'light is object (not raw array)');
  nh.offsetAll([10, 0, -5]);
  assert.equal(blight.pos[0], 10, 'offsetAll shifts site X');
  assert.equal(addedLights[0].x, 10, 'offsetAll shifts blight light X');

  // Auto-resolve when all hostiles die
  for (const h of blight.hostiles) h.dead = true;
  nh.tick(0.1, { paused: false, nowMs: 10000 });
  assert.equal(blight.resolved, true, 'Blighted Grove auto-resolves on defeat');
  assert.equal(removedLights.length, 1, 'blight light cleaned up on resolve');

  // 4b. Cursed Beast scales HP 1.6x and marks _isCursedBeastAlpha
  const cursed = nh.ensureSectorSite({ px: 200, py: 200, region: 17, pos: [0, 85, 0], forceEventId: 'EVT_DRUID_CURSED_BEAST', force: true });
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(cursed.hostiles.length, 1);
  assert.equal(cursed.hostiles[0]._isCursedBeastAlpha, true);
  assert.equal(cursed.hostiles[0].entity.maxHealth, 160);
  nh.resolveSiteForFoe(cursed.hostiles[0], { alreadyAwarded: true });
  assert.equal(cursed.resolved, true);

  // 4c. Poacher Camp spawns rescued non-hostile beast
  const poacher = nh.ensureSectorSite({ px: 200, py: 200, region: 17, pos: [0, 85, 0], forceEventId: 'EVT_DRUID_POACHER_CAMP', force: true });
  await new Promise((r) => setTimeout(r, 15));
  assert.ok(poacher.actors.some((a) => a._poacherRescued && a.ai.isHostile === false), 'Poacher Camp spawns calm rescued beast');

  // 4d. Encroachment spawns allied defender
  const enc = nh.ensureSectorSite({ px: 200, py: 200, region: 17, pos: [0, 85, 0], forceEventId: 'EVT_DRUID_ENCROACHMENT', force: true });
  await new Promise((r) => setTimeout(r, 15));
  assert.ok(enc.actors.some((a) => a.allied && a.entity?.team === 'PlayerAlly' && enc.attackers.includes(a.ai?.target)), 'Encroachment spawns allied defender targeting attackers');
  nh.dispose();

  // 5. Overworld way_druid mark uses grounded height (never flat y=4 when heightAt returns 85)
  const hostGround = createWaysHost({
    mode: () => 'exterior',
    playerEntity: () => ent,
    playerPixel: () => ({ px: 200, py: 200, region: 17 }),
    playerPos: () => [0, 85, 0],
    heightAt: () => 85,
  });
  hostGround.druidNatureHost.ensureSectorSite({ px: 200, py: 200, region: 17, pos: [0, 85, 0], forceEventId: 'EVT_DRUID_BLIGHTED_GROVE', force: true });
  const gMarks = hostGround.filterOverworldMarks([]);
  const druidMark = gMarks.find((m) => m.kind === 'way_druid');
  assert.ok(druidMark, 'way_druid mark emitted');
  assert.equal(druidMark.at[1], 89, 'grounded terrain height (85) + 4 lift');
  assert.equal(druidMark.edge, true, 'nature mark pinned at edge when offscreen');
  hostGround.dispose();

  // 6. 3D directional approach trail stamps at d=25m (near 0.0 km) and re-projects after >110m move
  let pPos = [0, 0, 0];
  const th = createTrackingHost({
    collider: () => ({ surfaceHit: (o) => ({ point: [o[0], 0, o[2]], normal: [0, 1, 0], key: null }) }),
    mode: () => 'exterior',
    playerPos: () => pPos,
    spoorTargets: () => [{ key: 'bounty:near', kind: 'bounty', pos: [25, 0, 0], label: 'Near Bounty' }],
  });
  assert.equal(th.projectDirectionalApproachTrails(1000), 7, 'stamps 3 clusters even at d=25m');
  assert.equal(th.projectDirectionalApproachTrails(2000), 0, 'deduplicates before 110m move');
  pPos = [-130, 0, 0];
  assert.equal(th.projectDirectionalApproachTrails(3000), 7, 're-projects after moving >110m');
  th.dispose();
});

test('WAYS-NATURE-LT-TEAMS: friend/foe PlayerAlly friendly-fire protection, ChoiceWindow stances, and clickable Success/Failure outcome cards', async () => {
  const { createDruidNatureHost } = await import('../../src/scenes/ways/druidNatureHost.js');
  const { sparedBySwing, sparedByPlayer } = await import('../../src/combat/friendlyFire.js');

  const ent = makePlayer(16);
  discoverWay('druid', { silent: true });
  swearWay('druid', { entity: ent });

  const choices = [];
  const notices = [];
  let pPos = [0, 0, 0];

  const makeHost = (opts = {}) => createDruidNatureHost({
    mode: () => 'exterior',
    playerEntity: () => ent,
    playerPixel: () => ({ px: opts.px ?? 210, py: opts.py ?? 210, region: 17 }),
    playerPos: () => pPos,
    playerYaw: () => 0,
    heightAt: () => 0,
    noticeDelayS: 0,
    openChoice: (spec) => choices.push(spec),
    showNotice: (rows) => notices.push(rows),
    spawnFoe: async (mobileType, pos, sOpts) => ({
      mobileType,
      livingSiteKind: sOpts?.livingSiteKind,
      dead: false,
      ai: { feet: [...pos], isHostile: false, target: null, detected: false },
      entity: { name: `Mob${mobileType}`, health: 100, maxHealth: 100 },
    }),
  });

  // 1. Blighted Grove: spawns in standoff, opens 4-option ChoiceWindow at <=18m, Defenders sets PlayerAlly + shipmate (no FF!)
  const h1 = makeHost({ px: 210, py: 210 });
  const blight = h1.ensureSectorSite({ px: 210, py: 210, region: 17, pos: [0, 0, 0], forceEventId: 'EVT_DRUID_BLIGHTED_GROVE', force: true });
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(blight.stance, 'standoff');
  assert.ok(blight.defenders.length === 1 && blight.attackers.length >= 2);
  pPos = [0, 0, 20]; // 4m from site pos [0,0,24]
  h1.tick(0.1, { paused: false, nowMs: 1000 });
  assert.equal(choices.length, 1, 'ChoiceWindow opened at <=18m');
  assert.equal(choices[0].options.length, 4, '4 LT choices');

  // Choose Option 1 (defenders)
  choices[0].options[0].action();
  assert.equal(blight.stance, 'defenders');
  const ally = blight.defenders[0];
  const enemy = blight.attackers[0];
  assert.equal(ally.entity.team, 'PlayerAlly');
  assert.equal(ally.allied, true);
  assert.equal(ally.shipmate, true);
  assert.equal(sparedBySwing(ally), true, 'ally protected from player melee swing');
  assert.equal(sparedByPlayer(ally), true, 'ally protected from player arrows/spells');
  assert.equal(enemy.entity.team, 'PlayerEnemy');
  assert.equal(enemy.entity.skirmishForceInfighting, true);
  assert.equal(blight.attackers.includes(ally.ai.target), true, 'ally targets attackers, never player');

  // Defeating attackers -> clickable SUCCESS outcome card with deeds/harmony/kynareth
  for (const a of blight.attackers) a.dead = true;
  h1.tick(0.1, { paused: false, nowMs: 2000 });
  assert.equal(blight.resolved, true);
  assert.equal(notices.length, 1);
  assert.match(notices[0][0], /^EVENT COMPLETED:/);
  assert.ok(notices[0].some((l) => /\+50 Druid Deeds/.test(l)));
  assert.ok(notices[0].some((l) => /\+8 Druid Harmony/.test(l)));
  assert.ok(notices[0].some((l) => /\+6 Kynareth Reputation/.test(l)));
  h1.dispose();

  // 2. Poacher Camp: captive beast dies -> clickable FAILURE outcome card (-6 Harmony, no milestone deeds)
  notices.length = 0; choices.length = 0; pPos = [0, 0, 20];
  const h2 = makeHost({ px: 250, py: 210 });
  const poacher = h2.ensureSectorSite({ px: 250, py: 210, region: 17, pos: [0, 0, 0], forceEventId: 'EVT_DRUID_POACHER_CAMP', force: true });
  await new Promise((r) => setTimeout(r, 15));
  h2.applyNatureStance(poacher, 'defenders');
  assert.equal(sparedBySwing(poacher.defenders[0]), true, 'caged beast protected from friendly fire');
  assert.equal(poacher.defenders[0]._naturePassiveAlly, true, 'caged beast passive during fight');
  poacher.defenders[0].dead = true;
  h2.tick(0.1, { paused: false, nowMs: 4000 });
  assert.equal(poacher.resolved, true);
  assert.match(notices[0][0], /^EVENT FAILED:/);
  assert.ok(notices[0].some((l) => /-6 Druid Harmony/.test(l)));
  h2.dispose();

  // 3. Encroachment: side with attackers (Option 2) -> betrayal FAILURE card (-8 Harmony)
  notices.length = 0; choices.length = 0; pPos = [0, 0, 20];
  const h3 = makeHost({ px: 290, py: 210 });
  const enc = h3.ensureSectorSite({ px: 290, py: 210, region: 17, pos: [0, 0, 0], forceEventId: 'EVT_DRUID_ENCROACHMENT', force: true });
  await new Promise((r) => setTimeout(r, 15));
  h3.openNatureChoice(enc);
  choices[0].options[1].action(); // attackers
  assert.equal(enc.stance, 'attackers');
  assert.equal(sparedBySwing(enc.attackers[0]), true, 'sided attackers become PlayerAlly');
  assert.equal(enc.defenders[0].entity.team, 'PlayerEnemy');
  for (const d of enc.defenders) d.dead = true;
  h3.tick(0.1, { paused: false, nowMs: 6000 });
  assert.equal(enc.resolved, true);
  assert.match(notices[0][0], /^EVENT FAILED:/);
  assert.ok(notices[0].some((l) => /-8 Druid Harmony/.test(l)));
  h3.dispose();

  // 4. Abandonment (>160m away during active combat) -> FAILURE card (-4 Harmony)
  notices.length = 0; choices.length = 0; pPos = [0, 0, 20];
  const h4 = makeHost({ px: 330, py: 210 });
  const ab = h4.ensureSectorSite({ px: 330, py: 210, region: 17, pos: [0, 0, 0], forceEventId: 'EVT_DRUID_BLIGHTED_GROVE', force: true });
  await new Promise((r) => setTimeout(r, 15));
  h4.applyNatureStance(ab, 'defenders');
  pPos = [0, 0, 220]; // > 160m from [0,0,24]
  h4.tick(0.1, { paused: false, nowMs: 8000 });
  assert.equal(ab.resolved, true);
  assert.match(notices[0][0], /^EVENT FAILED:/);
  assert.ok(notices[0].some((l) => /-4 Druid Harmony/.test(l)));
  h4.dispose();

  // 5. Cursed Beast: Option 2 (hunt outright) stays hunt_alpha (never makes alpha PlayerAlly) -> FAILURE card on kill
  notices.length = 0; choices.length = 0; pPos = [0, 0, 20];
  const h5 = makeHost({ px: 370, py: 210 });
  const cb = h5.ensureSectorSite({ px: 370, py: 210, region: 17, pos: [0, 0, 0], forceEventId: 'EVT_DRUID_CURSED_BEAST', force: true });
  await new Promise((r) => setTimeout(r, 15));
  h5.applyNatureStance(cb, 'attackers');
  assert.equal(cb.stance, 'hunt_alpha');
  assert.equal(cb.attackers[0].entity.team, 'PlayerEnemy', 'alpha stays hostile when hunted');
  assert.equal(cb.defenders[0].entity.team, 'SkirmishPeace', 'grove-keeper stays peaceful during alpha hunt');
  cb.attackers[0].dead = true;
  h5.tick(0.1, { paused: false, nowMs: 10000 });
  assert.equal(cb.resolved, true);
  assert.match(notices[0][0], /^EVENT FAILED:/);
  assert.ok(notices[0].some((l) => /-6 Druid Harmony/.test(l)));
  h5.dispose();
});
