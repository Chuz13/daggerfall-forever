import test from 'node:test';
import assert from 'node:assert/strict';

import { setPref } from '../../../src/systems/uiPrefs.js';
import { setTacticsClock, resetTactics, poiseTrack, forceStaggerFoe, exhaustionStagger } from '../../../src/ai/tactics.js';
import { TELL, catchesSecondWind, exhaustStaggerSeconds } from '../../../src/ai/tells.js';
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
      exhaustReady: -Infinity,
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

test('Balance Block 3 melee stagger invariants remain untouched alongside dedicated exhaustion timings', () => {
  assert.equal(TELL.STAGGER_TAKEN, 1.1);
  assert.equal(TELL.STAGGER_IMMUNE, 6);
  assert.deepEqual(TELL.STAGGER_S, { light: 0.9, medium: 0.8, heavy: 0.65, massive: 0.5 });

  assert.deepEqual(TELL.EXHAUST_STAGGER_S, { light: 2.6, medium: 2.2, heavy: 1.8, massive: 1.4 });
  assert.deepEqual(TELL.EXHAUST_CAST_MULT, { dfu: 0.85, standard: 1.0, light: 1.25, hard: 1.55 });
  assert.equal(TELL.EXHAUST_IMMUNE, 4);
  assert.equal(TELL.SECOND_WIND, 9);

  assert.ok(Math.abs(exhaustStaggerSeconds(100, 'dfu') - 2.6 * 0.85) < 1e-6);
  assert.ok(Math.abs(exhaustStaggerSeconds(100, 'standard') - 2.6) < 1e-6);
  assert.ok(Math.abs(exhaustStaggerSeconds(100, 'light') - 2.6 * 1.25) < 1e-6);
  assert.ok(Math.abs(exhaustStaggerSeconds(100, 'hard') - 2.6 * 1.55) < 1e-6);
  assert.ok(Math.abs(exhaustStaggerSeconds(800, 'standard') - 1.8) < 1e-6);
});

test('drainLeavesEmpty and drainFoeFatigue stagger by Tactical Spellcasting mode and count down smoothly', () => {
  resetTactics();
  let t = 10;
  setTacticsClock(() => t);
  setPref('enhancedAI', true);
  setPref('tacticalSpellcasting', 'standard');

  const foe = makeFoe({ fatigue: 200 });
  assert.equal(drainLeavesEmpty(foe, 100), false);
  assert.equal(foe.entity.fatigue, 100);

  assert.equal(drainFoeFatigue(foe, 50), false);
  assert.equal(foe.entity.fatigue, 50);
  assert.equal(foe.ai._tac.state, 'engage');

  // Emptying fatigue staggers for standard light duration (2.6s) and blocks overwrite mid-stagger
  assert.equal(drainFoeFatigue(foe, 60), true);
  assert.equal(foe.entity.fatigue, 0);
  assert.equal(foe.ai._tac.state, 'staggered');
  assert.equal(foe.ai._tacStrike, false);
  assert.equal(foe.ai.moving, false);
  assert.equal(drainFoeFatigue(foe, 60), false);

  const stdDur = exhaustStaggerSeconds(100, 'standard');
  assert.equal(poiseTrack(foe.ai).state, 'staggered');
  assert.equal(poiseTrack(foe.ai).word, 'Staggered');
  assert.ok(Math.abs(poiseTrack(foe.ai).fill - 1) < 1e-6);

  t += stdDur / 2;
  assert.ok(Math.abs(poiseTrack(foe.ai).fill - 0.5) < 1e-6);

  t += stdDur / 2 + 0.01;
  assert.equal(poiseTrack(foe.ai).state, 'empty');

  // Tactical (Hard) stretches the window to 2.6 * 1.55 = 4.03s
  setPref('tacticalSpellcasting', 'hard');
  const hardFoe = makeFoe({ fatigue: 10 });
  assert.equal(drainFoeFatigue(hardFoe, 20), true);
  const hardDur = exhaustStaggerSeconds(100, 'hard');
  t += hardDur / 2;
  assert.ok(Math.abs(poiseTrack(hardFoe.ai).fill - 0.5) < 1e-6);
  t += hardDur / 2 + 0.01;
  assert.equal(poiseTrack(hardFoe.ai).state, 'empty');

  // Classic DFU shortens the window to 2.6 * 0.85 = 2.21s
  setPref('tacticalSpellcasting', 'dfu');
  const dfuFoe = makeFoe({ fatigue: 10 });
  assert.equal(drainFoeFatigue(dfuFoe, 20), true);
  const dfuDur = exhaustStaggerSeconds(100, 'dfu');
  t += dfuDur / 2;
  assert.ok(Math.abs(poiseTrack(dfuFoe.ai).fill - 0.5) < 1e-6);
  t += dfuDur / 2 + 0.01;
  assert.equal(poiseTrack(dfuFoe.ai).state, 'empty');

  setPref('tacticalSpellcasting', 'standard');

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

test('ordinary EXHAUST_IMMUNE (4s) and elite/boss SECOND_WIND (9s) gate repeat exhaustion staggers', () => {
  resetTactics();
  let t = 30;
  setTacticsClock(() => t);
  setPref('enhancedAI', true);
  setPref('tacticalSpellcasting', 'standard');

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

  const dur = exhaustStaggerSeconds(100, 'standard');

  // Ordinary foe waits EXHAUST_IMMUNE (4s) after stagger ends
  const ord = makeFoe({ fatigue: 10 });
  assert.equal(drainFoeFatigue(ord, 100), true);
  t += dur + TELL.EXHAUST_IMMUNE - 0.1;
  assert.equal(drainFoeFatigue(ord, 100), false);
  t += 0.2;
  assert.equal(drainFoeFatigue(ord, 100), true);

  // Elite foe waits SECOND_WIND (9s) after stagger ends
  const elite = makeFoe({ eliteFoe: true, fatigue: 10 });
  assert.equal(drainFoeFatigue(elite, 100), true);
  t += dur + TELL.EXHAUST_IMMUNE + 1;
  assert.equal(drainFoeFatigue(elite, 100), false);
  t += TELL.SECOND_WIND;
  assert.equal(drainFoeFatigue(elite, 100), true);
});

test('restoreFoeFatigue clamps to maxFatigue', () => {
  const foe = makeFoe({ fatigue: 100 });
  const maxF = maxFatigue(foe.entity);
  restoreFoeFatigue(foe, 999999);
  assert.equal(foe.entity.fatigue, maxF);
});
