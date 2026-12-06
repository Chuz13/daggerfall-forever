import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  beginSparEnd,
  isSparProtected,
  isSparPeaceful,
} from '../../src/systems/living/sparSurrender.js';
import { applySpell, tickActiveEffects } from '../../src/systems/effects.js';
import { makeEnemiesHostile } from '../../src/scenes/hostCombat.js';
import { hasCrimeWitness } from '../../src/systems/witnesses.js';
import { createRrRidingContacts } from '../../src/systems/roleplayRealism/rrRidingHost.js';
import { RR_VENDOR } from '../../src/systems/roleplayRealism/rrRealism.js';
import { setModSetting, _resetModSettings } from '../../src/systems/modSettings.js';
import { createCityGuards } from '../../src/scenes/cityGuards.js';
import { CRIMES } from '../../src/systems/court.js';
import { applyBlockPose, mirrorBlockRotate } from '../../src/combat/weapon/blockPose.js';
import { createWeaponWidget, readWidgetSettings } from '../../src/combat/weapon/weaponWidget.js';
import { WEAPON_TYPES } from '../../src/combat/fpsWeapon.js';

// ─── 3.1: Adventurer & Wager post-surrender re-aggro & self-defense ───

test('3.1a: re-entrant tickActiveEffects does not resurrect DoTs cleared by beginSparEnd', () => {
  const foe = {
    seq: 1,
    dead: false,
    _isSparring: true,
    _surrenderedSpar: false,
    entity: { health: 20, maxHealth: 100, activeEffects: [] },
    ai: { feet: [0, 0, 0], isHostile: true, target: { isPlayer: true } },
    mobile: { state: 'idle', frame: 0 },
  };
  foe.entity.activeEffects.push({
    kind: 'continuousDamage',
    effect: {
      type: 1, subType: 0,
      durationBase: 4, durationMod: 0, durationPerLevel: 1,
      chanceBase: 100, chanceMod: 0, chancePerLevel: 1,
      magnitudeBaseLow: 5, magnitudeBaseHigh: 5, magnitudeLevelBase: 0, magnitudeLevelHigh: 0, magnitudePerLevel: 1,
    },
    casterLevel: 1,
    element: 0,
    flag: 0,
    saveScaled: false,
    roundsRemaining: 4,
  });

  let hurtCalls = 0;
  const sinks = {
    hurt: (n) => {
      hurtCalls++;
      foe.entity.health -= n;
      if (foe.entity.health <= 15 && foe._isSparring) {
        beginSparEnd(foe, { playerWon: true, foes: [foe] });
      }
    },
  };

  tickActiveEffects(foe.entity, sinks, () => 0.5);
  assert.equal(hurtCalls, 1);
  assert.equal(foe._surrenderedSpar, true);
  assert.equal(foe.ai.isHostile, false);
  assert.equal(foe.entity.activeEffects.length, 0, 'cleared DoT must not be restored by outer tickActiveEffects');

  // Second tick must deal 0 damage and leave foe peaceful
  tickActiveEffects(foe.entity, sinks, () => 0.5);
  assert.equal(hurtCalls, 1);
  assert.equal(isSparPeaceful(foe), true);
});

test('3.1b: multi-effect applySpell stops stacking DoTs once effect #1 triggers beginSparEnd', () => {
  const foe = {
    seq: 2,
    dead: false,
    _isSparring: true,
    _surrenderedSpar: false,
    entity: { health: 20, maxHealth: 100, activeEffects: [], stats: {} },
    ai: { feet: [0, 0, 0], isHostile: true, target: { isPlayer: true } },
    mobile: { state: 'idle', frame: 0 },
  };
  const spell = {
    rangeType: 1,
    element: 0,
    effects: [
      {
        type: 4, subType: 0, // DamageHealth
        durationBase: 0, durationMod: 0, durationPerLevel: 1,
        chanceBase: 100, chanceMod: 0, chancePerLevel: 1,
        magnitudeBaseLow: 10, magnitudeBaseHigh: 10, magnitudeLevelBase: 0, magnitudeLevelHigh: 0, magnitudePerLevel: 1,
      },
      {
        type: 1, subType: 0, // ContinuousDamageHealth
        durationBase: 4, durationMod: 0, durationPerLevel: 1,
        chanceBase: 100, chanceMod: 0, chancePerLevel: 1,
        magnitudeBaseLow: 5, magnitudeBaseHigh: 5, magnitudeLevelBase: 0, magnitudeLevelHigh: 0, magnitudePerLevel: 1,
      },
    ],
  };
  const sinks = {
    hurt: (n) => {
      foe.entity.health -= n;
      if (foe.entity.health <= 15 && foe._isSparring) {
        beginSparEnd(foe, { playerWon: true, foes: [foe] });
      }
    },
  };
  const out = applySpell(spell, 1, foe.entity, sinks, () => 0.99, { entity: { stats: {} } });
  assert.ok(out.damage > 0, 'first effect dealt damage');
  assert.equal(out.continuous, 0, 'follow-up DoT must not be applied after beginSparEnd');
  assert.equal(foe._surrenderedSpar, true);
  const hostileDots = foe.entity.activeEffects.filter((a) => a.kind === 'continuousDamage' || a.kind === 'poison' || a.kind === 'paralyze');
  assert.equal(hostileDots.length, 0, 'follow-up effects must not attach after beginSparEnd');
});

test('3.1c: makeEnemiesHostile skips spar-protected and spar-peaceful adventurers', () => {
  const sparProtected = { dead: false, _surrenderedSpar: true, _sparGraceLeft: 4, ai: { isHostile: false } };
  const sparPeaceful = { dead: false, _surrenderedSpar: true, _sparGraceLeft: 0, ai: { isHostile: false } };
  const normalPassive = { dead: false, _surrenderedSpar: false, ai: { isHostile: false } };

  const flipped = makeEnemiesHostile([sparProtected, sparPeaceful, normalPassive]);
  assert.equal(flipped, 1);
  assert.equal(sparProtected.ai.isHostile, false);
  assert.equal(sparPeaceful.ai.isHostile, false);
  assert.equal(normalPassive.ai.isHostile, true);
  assert.equal(isSparProtected(sparProtected), true);
  assert.equal(isSparPeaceful(sparPeaceful), true);

  // If a surrendered foe legitimately turns hostile later, isSparPeaceful becomes false (self-defense is no crime)
  sparPeaceful.ai.isHostile = true;
  assert.equal(isSparPeaceful(sparPeaceful), false);
});

// ─── 3.2: Witness-gated violent crimes (Option 1) ─────────────────────

test('3.2a: hasCrimeWitness respects dungeon exemption, victim exclusion, LOS occlusion, invisibility, and allies', () => {
  const playerFeet = [0, 0, 0];
  const victim = { pos: [1, 0, 1], fwdYaw: Math.PI, guard: false };
  const bystanderCiv = { pos: [5, 0, 5], fwdYaw: Math.atan2(-5, -5), guard: false };
  const bystanderGuard = { dead: false, ai: { feet: [8, 0, 8], yaw: Math.atan2(-8, -8), state: 'patrol' } };
  const companion = { dead: false, companion: 0, ai: { feet: [2, 0, 2], yaw: 0 } };

  // Dungeon is always unwitnessed
  const dng = hasCrimeWitness({
    mode: 'dungeon',
    playerFeet,
    victim,
    pool: [bystanderCiv],
    guards: [bystanderGuard],
  });
  assert.deepEqual(dng, { witnessed: false, byGuard: false, witness: null });

  // Sole victim in pool -> unwitnessed
  const solo = hasCrimeWitness({
    mode: 'exterior',
    playerFeet,
    victim,
    pool: [victim],
    foes: [companion],
  });
  assert.equal(solo.witnessed, false);

  // Bystander civilian with clear LOS -> witnessed, byGuard: false
  const civClear = hasCrimeWitness({
    mode: 'exterior',
    playerFeet,
    victim,
    pool: [victim, bystanderCiv],
    collider: { raycast: () => Infinity },
  });
  assert.equal(civClear.witnessed, true);
  assert.equal(civClear.byGuard, false);

  // Occluded by wall -> unwitnessed
  const civBlocked = hasCrimeWitness({
    mode: 'exterior',
    playerFeet,
    victim,
    pool: [victim, bystanderCiv],
    collider: { raycast: () => 2.0 },
  });
  assert.equal(civBlocked.witnessed, false);

  // Guard takes precedence over civilian -> byGuard: true
  const guardSeen = hasCrimeWitness({
    mode: 'exterior',
    playerFeet,
    victim,
    pool: [bystanderCiv],
    guards: [bystanderGuard],
    collider: { raycast: () => Infinity },
  });
  assert.equal(guardSeen.witnessed, true);
  assert.equal(guardSeen.byGuard, true);

  // Invisible player: civilian cannot see; guard without seesThroughInvisibility cannot see; guard with it can
  const invisPlayer = { activeEffects: [{ kind: 'invisNormal', roundsRemaining: 3 }] };
  const invisCiv = hasCrimeWitness({
    mode: 'exterior',
    playerEntity: invisPlayer,
    playerFeet,
    victim,
    pool: [bystanderCiv],
    guards: [bystanderGuard],
  });
  assert.equal(invisCiv.witnessed, false);

  const invisGuardTrue = hasCrimeWitness({
    mode: 'exterior',
    playerEntity: invisPlayer,
    playerFeet,
    victim,
    guards: [{ ...bystanderGuard, entity: { seesThroughInvisibility: true } }],
  });
  assert.equal(invisGuardTrue.witnessed, true);
  assert.equal(invisGuardTrue.byGuard, true);
});

test('3.2b: createRrRidingContacts gates civilian trample crime & guard spawn on checkWitness', () => {
  setModSetting(RR_VENDOR, 'Enabled', true);
  setModSetting(RR_VENDOR, 'EnhancedRiding.TrampleCivilians', true);
  try {
    let crimes = [];
    let guardSpawns = [];
    let retired = 0;
    const person = { guard: false, gender: 0, trampled: false };
    const contacts = createRrRidingContacts({
      playerEntity: { fatigue: 100 },
      feet: () => [0, 0, 0],
      yaw: () => 0,
      livePersons: () => [{ person, pos: [0.2, 0, 0.2] }],
      foes: () => [],
      guards: () => [],
      isGuardRecord: () => false,
      splashBlood: () => {},
      playClip: () => {},
      spawnGuards: (immediate) => guardSpawns.push(immediate),
      spawnCityGuard: async () => null,
      setCrime: (c) => crimes.push(c),
      retire: () => { retired++; },
      hurtGuard: () => {},
      damageFoe: () => {},
      checkWitness: () => ({ witnessed: false, byGuard: false, witness: null }),
    });
    contacts.contacts();
    assert.equal(retired, 1);
    assert.equal(crimes.length, 0, 'unwitnessed civilian trample must not commit crime');
    assert.equal(guardSpawns.length, 0, 'unwitnessed civilian trample must not spawn guards');

    // Now witnessed by a civilian (byGuard: false)
    const person2 = { guard: false, gender: 0, trampled: false };
    const contactsWitnessed = createRrRidingContacts({
      playerEntity: { fatigue: 100 },
      feet: () => [0, 0, 0],
      yaw: () => 0,
      livePersons: () => [{ person: person2, pos: [0.2, 0, 0.2] }],
      foes: () => [],
      guards: () => [],
      isGuardRecord: () => false,
      splashBlood: () => {},
      playClip: () => {},
      spawnGuards: (immediate) => guardSpawns.push(immediate),
      spawnCityGuard: async () => null,
      setCrime: (c) => crimes.push(c),
      retire: () => { retired++; },
      hurtGuard: () => {},
      damageFoe: () => {},
      checkWitness: () => ({ witnessed: true, byGuard: false, witness: {} }),
    });
    contactsWitnessed.contacts();
    assert.equal(crimes[0], CRIMES.Assault);
    assert.deepEqual(guardSpawns, [false]);
  } finally {
    _resetModSettings();
  }
});

test('3.2c: resolveCivilianHit gates Murder crime and guard response on checkWitness', async () => {
  const playerEntity = { crimeCommitted: 0, crimeGuildSteps: {} };
  const g = createCityGuards({
    renderer: {},
    collider: { heightAt: () => 0, raycast: () => Infinity },
    fetchBytes: async () => new Uint8Array(),
    getTexture: () => null,
    uploadRecordFrame: () => {},
    playerEntity,
    currentMinute: () => 0,
    audio: { play3d: () => {} },
    hitEffects: { showBloodSplash: () => {} },
    onPlayerHurt: () => {},
  });
  const fakeWeapon = { resolveHit: () => [] };
  const eye = [0, 1.7, 0];
  const fwd = [0, 0, 1];
  const feet = [0, 0, 0];

  // Unwitnessed civilian kill: civilian disabled, no Murder crime, no onMurder call
  let disabled = 0;
  let murders = [];
  const resUnwitnessed = await g.resolveCivilianHit(
    fakeWeapon, eye, fwd, feet,
    [{ pos: [0, 0, 1.5], fwdYaw: 0, guard: false, disable: () => { disabled++; } }],
    { onMurder: (byGuard) => murders.push(byGuard), checkWitness: () => ({ witnessed: false, byGuard: false, witness: null }) },
  );
  assert.deepEqual(resUnwitnessed, { crime: null, struck: true, unwitnessed: true });
  assert.equal(disabled, 1);
  assert.equal(playerEntity.crimeCommitted, 0);
  assert.deepEqual(murders, []);

  // Civilian witness: Murder crime + onMurder(false)
  const resCiv = await g.resolveCivilianHit(
    fakeWeapon, eye, fwd, feet,
    [{ pos: [0, 0, 1.5], fwdYaw: 0, guard: false, disable: () => { disabled++; } }],
    { onMurder: (byGuard) => murders.push(byGuard), checkWitness: () => ({ witnessed: true, byGuard: false, witness: {} }) },
  );
  assert.deepEqual(resCiv, { crime: 'murder' });
  assert.equal(playerEntity.crimeCommitted, CRIMES.Murder);
  assert.deepEqual(murders, [false]);

  // Guard witness: Murder crime + onMurder(true)
  playerEntity.crimeCommitted = 0;
  const resGuard = await g.resolveCivilianHit(
    fakeWeapon, eye, fwd, feet,
    [{ pos: [0, 0, 1.5], fwdYaw: 0, guard: false, disable: () => { disabled++; } }],
    { onMurder: (byGuard) => murders.push(byGuard), checkWitness: () => ({ witnessed: true, byGuard: true, witness: {} }) },
  );
  assert.deepEqual(resGuard, { crime: 'murder' });
  assert.equal(playerEntity.crimeCommitted, CRIMES.Murder);
  assert.deepEqual(murders, [false, true]);
});

// ─── 3.3: Sword sprite cut during active blocking & widget inertia ─────

function rotateCorner(px, py, rot) {
  if (!rot) return [px, py];
  const c = Math.cos(rot.rad);
  const s = Math.sin(rot.rad);
  const dx = px - rot.px;
  const dy = py - rot.py;
  return [rot.px + dx * c - dy * s, rot.py + dx * s + dy * c];
}

test('3.3a: applyBlockPose keeps cut edges outside or flush with screen borders across guard/shove/recoil', () => {
  const W = 1280;
  const H = 720;
  const baseRight = { x: W - 260, y: H - 300, w: 260, h: 300 };
  const baseLeft = { x: 0, y: H - 300, w: 260, h: 300 };

  for (const hasShield of [false, true]) {
    for (const guard of [0.25, 0.5, 1.0]) {
      for (const shove of [0, 0.5, 1.0]) {
        for (const recoil of [0, 0.5, 1.0]) {
          const outR = applyBlockPose(baseRight, {
            bv: { guard, shove, recoil, hasShield },
            canvasWidth: W,
            canvasHeight: H,
            handSign: 1,
            cutR: true,
            cutL: false,
            screenLeft: 0,
            screenRight: W,
          });
          assert.ok(outR.rotate && outR.rotate.rad < 0, 'right cut block tilts inward');
          const tr = rotateCorner(outR.x + outR.w, outR.y, outR.rotate);
          const br = rotateCorner(outR.x + outR.w, outR.y + outR.h, outR.rotate);
          const bl = rotateCorner(outR.x, outR.y + outR.h, outR.rotate);
          assert.ok(tr[0] >= W - 1e-6, `top-right x=${tr[0]} >= ${W}`);
          assert.ok(br[0] >= W - 1e-6, `bottom-right x=${br[0]} >= ${W}`);
          assert.ok(br[1] >= H - 1e-6, `bottom-right y=${br[1]} >= ${H}`);
          assert.ok(bl[1] >= H - 1e-6, `bottom-left y=${bl[1]} >= ${H}`);

          const outL = applyBlockPose(baseLeft, {
            bv: { guard, shove, recoil, hasShield },
            canvasWidth: W,
            canvasHeight: H,
            handSign: -1,
            cutR: false,
            cutL: true,
            screenLeft: 0,
            screenRight: W,
          });
          assert.ok(outL.rotate && outL.rotate.rad > 0, 'left cut block tilts inward');
          const tl = rotateCorner(outL.x, outL.y, outL.rotate);
          const lBl = rotateCorner(outL.x, outL.y + outL.h, outL.rotate);
          const lBr = rotateCorner(outL.x + outL.w, outL.y + outL.h, outL.rotate);
          assert.ok(tl[0] <= 1e-6, `top-left x=${tl[0]} <= 0`);
          assert.ok(lBl[0] <= 1e-6, `bottom-left x=${lBl[0]} <= 0`);
          assert.ok(lBl[1] >= H - 1e-6, `left bottom-left y=${lBl[1]} >= ${H}`);
          assert.ok(lBr[1] >= H - 1e-6, `left bottom-right y=${lBr[1]} >= ${H}`);
        }
      }
    }
  }

  // Uncut sprite (Diverse Weapons) keeps horizontal shift without rotation
  const uncut = applyBlockPose(baseRight, {
    bv: { guard: 1, shove: 0, recoil: 0, hasShield: false },
    canvasWidth: W,
    canvasHeight: H,
    handSign: 1,
    cutR: false,
    cutL: false,
  });
  assert.equal(uncut.rotate ?? null, null);
  assert.ok(uncut.x + uncut.w < W, 'uncut weapon shifts inward toward center');

  const mir = mirrorBlockRotate({ rad: -0.14, px: W, py: 400 }, W, 0);
  assert.deepEqual(mir, { rad: 0.14, px: 0, py: 400 });
});

test('3.3b: weaponWidget clamps cutR even when backward inertia shrinks w.scale[0] < 1', () => {
  const baseSettings = readWidgetSettings();
  const widget = createWeaponWidget({
    settings: () => ({ ...baseSettings, bob: false, inertia: true, stepTransforms: false, offset: false, smooth: false }),
  });
  const tex = {};
  const art = {
    weaponType: WEAPON_TYPES.Sword,
    anims: [{ Record: 0, Alignment: 2 /* Right */, Offset: 0, NumFrames: 1 }],
    records: [
      {
        width: 80,
        height: 90,
        frames: [tex],
        meta: [{ cutR: true, cutL: false }],
      },
    ],
  };
  const canvas = { width: 1280, height: 720 };
  const ctx = {
    weaponType: WEAPON_TYPES.Sword,
    art,
    shown: true,
    thirdPerson: false,
    flipHorizontal: false,
    weaponOffsetHeight: 0,
    sheathed: false,
    machine: { state: 'Idle', frame: 0 },
    motion: { forward: -1, strafe: 0, speed: 5, grounded: true, running: false },
    look: [0, 0],
    canvas,
  };
  widget.lateUpdate(0.016, ctx);
  // Simulate backward movement inertia shrinking w.scale[0] < 1
  widget._w.scale = [0.92, 0.92];
  assert.ok(widget.scale[0] < 1, `expected backward inertia scale < 1, got ${widget.scale[0]}`);

  let drawn = null;
  const renderer = {
    drawScreenQuad: (_tex, dst, _uv, _tint, opts) => {
      drawn = { dst, opts };
    },
  };
  const ok = widget.draw(renderer, canvas, null);
  assert.equal(ok, true);
  assert.ok(drawn, 'widget drew quad');
  assert.ok(drawn.dst.x + drawn.dst.w >= canvas.width - 1e-4, `right cut edge ${drawn.dst.x + drawn.dst.w} must stay flush at ${canvas.width}`);
});

test('3.2d: _guardPool fresh wrappers and disabled victim never self-witness murder or horse trample', async () => {
  const playerEntity = { crimeCommitted: 0, crimeGuildSteps: {} };
  const g = createCityGuards({
    renderer: {},
    collider: { heightAt: () => 0, raycast: () => Infinity },
    fetchBytes: async () => new Uint8Array(),
    getTexture: () => null,
    uploadRecordFrame: () => {},
    playerEntity,
    currentMinute: () => 0,
    audio: { play3d: () => {} },
    hitEffects: { showBloodSplash: () => {} },
    onPlayerHurt: () => {},
  });
  const fakeWeapon = { resolveHit: () => [] };
  const eye = [0, 1.7, 0];
  const fwd = [0, 0, 1];
  const feet = [0, 0, 0];

  // Simulate world.js/exterior.js _guardPool(): _livePersons stays populated until end-of-frame,
  // and each _guardPool() call allocates fresh wrapper objects around the underlying `person`.
  const victimPerson = { guard: false, facingYaw: 0, active: true };
  const livePersons = [{ person: victimPerson, pos: [0, 0, 1.5] }];
  const freshGuardPool = () =>
    livePersons.map(({ person, pos }) => ({
      pos,
      fwdYaw: person.facingYaw,
      guard: person.guard,
      person,
      live: () => person.active,
      disable: () => {
        person.active = false;
      },
    }));

  // 1) Sole civilian in _livePersons: best.disable() sets active=false, fresh wrapper must NOT self-witness
  let murders = [];
  const resSolo = await g.resolveCivilianHit(fakeWeapon, eye, fwd, feet, freshGuardPool(), {
    onMurder: (byGuard) => murders.push(byGuard),
    checkWitness: (victim, pFeet) =>
      hasCrimeWitness({ mode: 'exterior', playerFeet: pFeet, victim, pool: freshGuardPool() }),
  });
  assert.deepEqual(resSolo, { crime: null, struck: true, unwitnessed: true });
  assert.equal(playerEntity.crimeCommitted, 0);
  assert.deepEqual(murders, []);

  // 2) Horse trample passes raw `person` as victim against fresh wrappers carrying `person`
  const trampleVictim = { guard: false, facingYaw: 0, active: true };
  livePersons.push({ person: trampleVictim, pos: [0, 0, 1.5] });
  const trampleW = hasCrimeWitness({
    mode: 'exterior',
    playerFeet: feet,
    victim: trampleVictim,
    pool: freshGuardPool(),
  });
  assert.equal(trampleW.witnessed, false, 'raw trampled person excluded even via fresh wrappers');

  // 3) Second live civilian bystander with clear LOS witnesses the murder
  const bystanderPerson = { guard: false, facingYaw: Math.PI, active: true };
  livePersons.push({ person: bystanderPerson, pos: [0, 0, 4] });
  trampleVictim.active = true;
  const resWitnessed = await g.resolveCivilianHit(fakeWeapon, eye, fwd, feet, freshGuardPool(), {
    onMurder: (byGuard) => murders.push(byGuard),
    checkWitness: (victim, pFeet) =>
      hasCrimeWitness({ mode: 'exterior', playerFeet: pFeet, victim, pool: freshGuardPool() }),
  });
  assert.deepEqual(resWitnessed, { crime: 'murder' });
  assert.equal(playerEntity.crimeCommitted, CRIMES.Murder);
  assert.deepEqual(murders, [false]);
});

test('3.1d: tickActiveEffects iterates snapshot so in-place pushed effects wait until next round', () => {
  const entity = { health: 50, maxHealth: 100, activeEffects: [] };
  const makeDot = (rounds) => ({
    kind: 'continuousDamage',
    effect: {
      type: 1, subType: 0,
      durationBase: rounds, durationMod: 0, durationPerLevel: 1,
      chanceBase: 100, chanceMod: 0, chancePerLevel: 1,
      magnitudeBaseLow: 5, magnitudeBaseHigh: 5, magnitudeLevelBase: 0, magnitudeLevelHigh: 0, magnitudePerLevel: 1,
    },
    casterLevel: 1,
    element: 0,
    flag: 0,
    saveScaled: false,
    roundsRemaining: rounds,
  });

  const first = makeDot(3);
  const pushedInPlace = makeDot(4);
  entity.activeEffects.push(first);

  let hurtCalls = 0;
  const sinks = {
    hurt: () => {
      hurtCalls++;
      if (hurtCalls === 1) entity.activeEffects.push(pushedInPlace);
    },
  };

  tickActiveEffects(entity, sinks, () => 0.99);
  assert.equal(hurtCalls, 1, 'in-place pushed effect must not tick in the same pass');
  assert.equal(first.roundsRemaining, 2);
  assert.equal(pushedInPlace.roundsRemaining, 4);
  assert.equal(entity.activeEffects.length, 2, 'in-place pushed effect must be retained');

  tickActiveEffects(entity, sinks, () => 0.99);
  assert.equal(hurtCalls, 3, 'both effects tick on the next round');
  assert.equal(pushedInPlace.roundsRemaining, 3);
});
