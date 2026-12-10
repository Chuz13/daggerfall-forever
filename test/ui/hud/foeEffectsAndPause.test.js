import '../../modsOff.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { collectEnemyEffects, collectEnemyTraits } from '../../../src/ui/hud/enemyEffectsView.js';
import { foeEffectTip } from '../../../src/ui/hud/statusTips.js';
import { pinFoeTarget, foeTargetRecord, clearFoeTarget } from '../../../src/ui/hud/hudFoeTarget.js';
import {
  isTacticalPaused,
  isTacticalSimPaused,
  setInspectPauseHold,
  enterTacticalPause,
  exitTacticalPause,
  toggleTacticalPause,
  pickFoeAlongRay,
  pickFoeAtScreenPoint,
} from '../../../src/player/tacticalPause.js';
import { perspective, mirrorProjectionX, lookAt } from '../../../src/world/mat4.js';

test('collectEnemyEffects gathers spell bundles, bleed, poison, stagger, pacified, wrathful, and aegis', () => {
  const entity = {
    mobileType: 7,
    health: 80,
    maxHealth: 100,
    bleed: { left: 3 },
    bossTraits: ['wrathful'],
    bossWrath: true,
    apotheosisAvatar: true,
    _avatarInvulnUntilMs: Date.now() + 5000,
    activeEffects: [
      {
        kind: 'paralyze',
        bundleId: 42,
        bundleName: 'Paralyze',
        bundleIcon: 12,
        bundleSelfCast: false,
        roundsRemaining: 1.5,
      },
      {
        kind: 'poison',
        roundsRemaining: 4,
      },
    ],
  };
  const foe = { entity, ai: { isHostile: false }, _bestiaryPacified: true };
  const chips = collectEnemyEffects(foe, { poise: { state: 'staggered' } });
  const keys = chips.map((c) => c.key);

  assert.ok(keys.includes('b:42'));
  assert.ok(keys.includes('bleed'));
  assert.ok(keys.some((k) => k.startsWith('raw:poison:')));
  assert.ok(keys.includes('staggered'));
  assert.ok(keys.includes('pacified'));
  assert.ok(keys.includes('wrathful'));
  assert.ok(keys.includes('aegis'));

  const paraChip = chips.find((c) => c.key === 'b:42');
  assert.equal(paraChip.kind, 'debuff');
  assert.equal(paraChip.expiring, true);
  const tip = foeEffectTip(paraChip, entity);
  assert.ok(tip.lines.some((l) => /Target cannot move/i.test(l)));

  const traits = collectEnemyTraits(entity);
  assert.equal(traits.length, 1);
  assert.equal(traits[0].id, 'wrathful');
});

test('pinFoeTarget pins unit on target bar and tacticalPause toggles cleanly', () => {
  clearFoeTarget();
  const foe = { entity: { name: 'Orc', health: 40, maxHealth: 50, mobileType: 7 }, dead: false };
  assert.equal(pinFoeTarget(foe), true);
  assert.equal(foeTargetRecord(), foe);

  exitTacticalPause({ relock: false });
  assert.equal(isTacticalPaused(), false);
  assert.equal(enterTacticalPause({ online: true }), false);
  assert.equal(isTacticalPaused(), false);

  assert.equal(toggleTacticalPause({ online: false }), true);
  assert.equal(isTacticalPaused(), true);
  assert.equal(exitTacticalPause({ relock: false }), true);
  assert.equal(isTacticalPaused(), false);
  clearFoeTarget();
});

test('pickFoeAlongRay and pickFoeAtScreenPoint work safely with collider: null and real projection', () => {
  const eye = [0, 1.7, 0];
  const targetFoe = {
    dead: false,
    ai: { feet: [0, 0, -5], height: 1.8 },
    entity: { name: 'Skeleton', mobileType: 1 },
  };
  const rayHit = pickFoeAlongRay({
    eye,
    dir: [0, 0, -1],
    foes: [targetFoe],
    collider: null,
  });
  assert.ok(rayHit, 'expected ray hit with null collider');
  assert.equal(rayHit.foe, targetFoe);

  const proj = mirrorProjectionX(perspective(Math.PI / 3, 16 / 9, 0.1, 200));
  const view = lookAt(eye, [0, 1.7, -5], [0, 1, 0]);
  const canvas = {
    clientWidth: 1280,
    clientHeight: 720,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 1280, height: 720 }),
  };
  const screenHit = pickFoeAtScreenPoint(640, 360, {
    canvas,
    proj,
    view,
    viewportRect: null,
    eye,
    foes: [targetFoe],
    collider: null,
  });
  assert.ok(screenHit, 'expected screen pick hit at canvas center');
  assert.equal(screenHit.foe, targetFoe);
});

test('isTacticalSimPaused stays continuously true across Tactical Pause -> Inspect -> Tactical Pause', () => {
  setInspectPauseHold(false);
  exitTacticalPause({ relock: false });
  assert.equal(isTacticalSimPaused(), false);

  enterTacticalPause({ online: false });
  assert.equal(isTacticalSimPaused(), true);

  setInspectPauseHold(true);
  exitTacticalPause({ relock: false });
  assert.equal(isTacticalPaused(), false);
  assert.equal(isTacticalSimPaused(), true);

  enterTacticalPause({ online: false });
  setInspectPauseHold(false);
  assert.equal(isTacticalPaused(), true);
  assert.equal(isTacticalSimPaused(), true);

  exitTacticalPause({ relock: false });
  assert.equal(isTacticalSimPaused(), false);
});
