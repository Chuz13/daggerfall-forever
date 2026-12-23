import test from 'node:test';
import assert from 'node:assert/strict';

import { foeMarkStrength, noteOwnerMark, notePlayerScale } from '../../src/systems/foeStrength.js';
import { challengeTier } from '../../src/systems/skillSoftcap.js';
import { promoteEliteFoe, ELITE_FOE_HEALTH_MULT, ELITE_FOE_DAMAGE_MULT } from '../../src/systems/eliteFoes.js';
import { applyProgressionScaling } from '../../src/characters/enemy/enemyEntity.js';
import { applyCombatLethality } from '../../src/systems/combatLethality.js';
import { setPref } from '../../src/systems/uiPrefs.js';

const approx = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `expected ${a} ≈ ${b}`);

test('plain foe teaches at its level with strength 1', () => {
  const foe = { level: 10, maxHealth: 100, health: 100 };
  assert.equal(foeMarkStrength(foe), 1);
  assert.equal(challengeTier(foe), 10 * 5 + 30);
});

test('promoteEliteFoe raises foeMarkStrength and challengeTier equally for owner and puppet', () => {
  const owner = { level: 10, maxHealth: 100, health: 100 };
  const puppet = { level: 10, maxHealth: 100, health: 100 };
  assert.equal(promoteEliteFoe(owner, { own: true, checkLevel: false }), true);
  assert.equal(promoteEliteFoe(puppet, { own: false, checkLevel: false }), true);

  const expected = Math.sqrt(ELITE_FOE_HEALTH_MULT * ELITE_FOE_DAMAGE_MULT);
  approx(foeMarkStrength(owner), expected);
  approx(foeMarkStrength(puppet), expected);
  approx(challengeTier(owner), 10 * expected * 5 + 30);
  approx(challengeTier(puppet), challengeTier(owner));
});

test('applyProgressionScaling does not inflate foeMarkStrength', () => {
  const foe = { level: 10, maxHealth: 100, health: 100, skills: 50 };
  applyProgressionScaling(foe, {
    skillGain: 5,
    healthMult: 1.5,
    heroHealth: 1.5,
    damageMult: 1.4,
    challengeLevels: 2,
    share: 0.5,
    veteran: 0,
    place: 0,
    edge: 0,
    heroDamage: 1.4,
  });
  approx(foeMarkStrength(foe), 1);
  assert.equal(challengeTier(foe), 12 * 5 + 30);
});

test('applyCombatLethality is decoupled from foeMarkStrength across brutal and easy', () => {
  setPref('combatLethality', 'brutal');
  const plainBrutal = { level: 10, maxHealth: 100, health: 100 };
  applyCombatLethality(plainBrutal);
  approx(foeMarkStrength(plainBrutal), 1);

  const eliteBrutal = { level: 10, maxHealth: 100, health: 100 };
  promoteEliteFoe(eliteBrutal, { own: true, checkLevel: false });
  applyCombatLethality(eliteBrutal);

  setPref('combatLethality', 'classic');
  const eliteClassic = { level: 10, maxHealth: 100, health: 100 };
  promoteEliteFoe(eliteClassic, { own: true, checkLevel: false });
  applyCombatLethality(eliteClassic);
  approx(foeMarkStrength(eliteBrutal), foeMarkStrength(eliteClassic));

  setPref('combatLethality', 'easy');
  const plainEasy = { level: 10, maxHealth: 100, health: 100 };
  applyCombatLethality(plainEasy);
  assert.equal(foeMarkStrength(plainEasy), 1);
  setPref('combatLethality', 'classic');
});

test('Regional Risk Zone multipliers raise foeMarkStrength and floor stays >= 1', () => {
  const perilous = { level: 10, healthMult: 1.28, damageScale: 1.36 };
  approx(foeMarkStrength(perilous), Math.sqrt(1.28 * 1.36));
  assert.ok(challengeTier(perilous) > challengeTier({ level: 10 }));

  const weakened = { level: 10, healthMult: 0.5, damageScale: 0.5 };
  notePlayerScale(weakened, { health: 2, blows: 2 });
  assert.equal(foeMarkStrength(weakened), 1);

  const marked = { level: 10 };
  noteOwnerMark(marked, { health: 4, blows: 4 });
  approx(foeMarkStrength(marked), 4);
});
