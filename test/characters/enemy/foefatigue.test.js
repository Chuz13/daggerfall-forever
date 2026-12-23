import test from 'node:test';
import assert from 'node:assert/strict';

import { setPref } from '../../../src/systems/uiPrefs.js';
import { setTacticsClock, resetTactics, poiseTrack, forceStaggerFoe, exhaustionStagger } from '../../../src/ai/tactics.js';
import { TELL, catchesSecondWind, staggerSeconds } from '../../../src/ai/tells.js';
import { drainLeavesEmpty, drainFoeFatigue, restoreFoeFatigue } from '../../../src/characters/enemy/foeFatigue.js';
import { maxFatigue } from '../../../src/systems/effects.js';

function makeFoe(overrides = {}) {
  const entity = {
    health: 100,
    maxHealth: 100,
    fatigue: 200,
    stats: { strength: 50, endurance: 50 },
    basics: { weight: 100 },
    ...overrides,
  };
  const ai = {
    _tac: {
      state: 'engage',
      seen: 10,
      until: 0,
      staggerReady: -Infinity,
      secondWindUntil: -Infinity,
      blow: null,
      key: null,
    },
    _tacStrike: true,
    _tacShoot: true,
    moving: true,
    staggerUntil: 0,
    vitals: () => entity,
  };
  return { entity, ai, dead: false };
}

test('Balance Block 3 stagger invariants and SECOND_WIND are preserved', () => {
  assert.equal(TELL.STAGGER_TAKEN, 1.1);
  assert.equal(TELL.STAGGER_IMMUNE, 6);
  assert.equal(TELL.SECOND_WIND, 15);
  assert.deepEqual(TELL.STAGGER_S, { light: 0.9, medium: 0.8, heavy: 0.65, massive: 0.5 });
});

test('drainLeavesEmpty and drainFoeFatigue stagger only when living foe hits 0 with Enhanced AI on', () => {
  resetTactics();
  let t = 10;
  setTacticsClock(() => t);
  setPref('enhancedAI', true);

  const foe = makeFoe({ fatigue: 200 });
  assert.equal(drainLeavesEmpty(foe, 100), false);
  assert.equal(foe.entity.fatigue, 100);

  assert.equal(drainFoeFatigue(foe, 50), false);
  assert.equal(foe.entity.fatigue, 50);
  assert.equal(foe.ai._tac.state, 'engage');

  // Emptying fatigue staggers the foe and counts down poiseTrack fill smoothly
  assert.equal(drainFoeFatigue(foe, 60), true);
  assert.equal(foe.entity.fatigue, 0);
  assert.equal(foe.ai._tac.state, 'staggered');
  assert.equal(foe.ai._tacStrike, false);
  assert.equal(foe.ai.moving, false);

  const dur = staggerSeconds(100);
  assert.equal(poiseTrack(foe.ai).state, 'staggered');
  assert.equal(poiseTrack(foe.ai).word, 'Staggered');
  assert.ok(Math.abs(poiseTrack(foe.ai).fill - 1) < 1e-6);

  t += dur / 2;
  assert.ok(Math.abs(poiseTrack(foe.ai).fill - 0.5) < 1e-6);

  t += dur / 2 + 0.01;
  assert.equal(poiseTrack(foe.ai).state, 'empty');

  // Dead foe never staggers
  const deadFoe = makeFoe({ fatigue: 10 });
  deadFoe.dead = true;
  assert.equal(drainFoeFatigue(deadFoe, 100), false);

  // Enhanced AI off never staggers
  setPref('enhancedAI', false);
  const classicFoe = makeFoe({ fatigue: 10 });
  assert.equal(drainFoeFatigue(classicFoe, 100), false);
  assert.equal(classicFoe.entity.fatigue, 0);
});

test('forceStaggerFoe sets staggerFrom so Active Block parry / Force Push count down', () => {
  resetTactics();
  let t = 20;
  setTacticsClock(() => t);
  setPref('enhancedAI', true);

  const foe = makeFoe();
  assert.equal(forceStaggerFoe(foe.ai, foe.entity, 1.0), true);
  assert.ok(Math.abs(poiseTrack(foe.ai).fill - 1) < 1e-6);
  t += 0.25;
  assert.ok(Math.abs(poiseTrack(foe.ai).fill - 0.75) < 1e-6);
  t += 0.5;
  assert.ok(Math.abs(poiseTrack(foe.ai).fill - 0.25) < 1e-6);
});

test('catchesSecondWind protects elites, champions, and DFF bosses; apotheosisAvatar/staffBoss refuse exhaustionStagger', () => {
  resetTactics();
  let t = 30;
  setTacticsClock(() => t);
  setPref('enhancedAI', true);

  assert.equal(catchesSecondWind({ eliteFoe: true }), true);
  assert.equal(catchesSecondWind({ champion: 'swift' }), true);
  assert.equal(catchesSecondWind({ worldBoss: true }), true);
  assert.equal(catchesSecondWind({ noInstakill: true }), true);
  assert.equal(catchesSecondWind({ apotheosisAspectBoss: true }), true);
  assert.equal(catchesSecondWind({}), false);

  const avatar = makeFoe({ apotheosisAvatar: true, fatigue: 10 });
  assert.equal(drainFoeFatigue(avatar, 100), false);
  const staff = makeFoe({ staffBoss: { size: 2 }, fatigue: 10 });
  assert.equal(exhaustionStagger(staff.ai, staff.entity, 100), false);

  const elite = makeFoe({ eliteFoe: true, fatigue: 10 });
  assert.equal(drainFoeFatigue(elite, 100), true);
  const dur = staggerSeconds(100);
  // After STAGGER_IMMUNE (6s) expires, SECOND_WIND (15s) still blocks another exhaustion stagger
  t += dur + TELL.STAGGER_IMMUNE + 1;
  assert.equal(drainFoeFatigue(elite, 100), false);
  // After SECOND_WIND (15s) expires, it can stagger again
  t += TELL.SECOND_WIND;
  assert.equal(drainFoeFatigue(elite, 100), true);
});

test('restoreFoeFatigue clamps to maxFatigue', () => {
  const foe = makeFoe({ fatigue: 100 });
  const maxF = maxFatigue(foe.entity);
  restoreFoeFatigue(foe, 999999);
  assert.equal(foe.entity.fatigue, maxF);
});
