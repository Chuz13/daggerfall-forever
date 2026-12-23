import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BOW_FAST,
  bowKindOf,
  bowFastShot,
  bowFastPace,
  bowFastHeard,
  _resetBowBloomForTests,
} from '../../src/combat/bowBloom.js';
import { computeCombatStats } from '../../src/combat/combatStats.js';

const longBow = { name: 'Long Bow', templateIndex: 130, material: 1 };
const shortBow = { name: 'Short Bow', templateIndex: 129, material: 1 };
const sword = { name: 'Longsword', templateIndex: 118, material: 1 };

test('bowFastPace tracks remaining window and next-shot penalty stacks', () => {
  _resetBowBloomForTests();
  assert.deepEqual(bowFastPace(0), { stacks: 0, filled: 1 });
  const kind = bowKindOf(longBow);
  assert.equal(bowFastShot(10, kind), 0);
  const mid = bowFastPace(10 + kind.within / 2);
  assert.equal(mid.stacks, 1);
  assert.ok(Math.abs(mid.filled - 0.5) < 1e-6);

  // Rapid shots climb stacks up to BOW_FAST.most.
  assert.equal(bowFastShot(10.2, kind), 1);
  assert.equal(bowFastShot(10.4, kind), 2);
  assert.equal(bowFastShot(10.6, kind), 3);
  assert.equal(bowFastShot(10.8, kind), 4);
  assert.equal(bowFastPace(11.0).stacks, BOW_FAST.most);
  assert.deepEqual(bowFastPace(10.8 + kind.within), { stacks: 0, filled: 1 });
});

test('bowFastHeard tracks early-shot debt across paced shots', () => {
  const kind = bowKindOf(shortBow);
  const first = { stacks: 0, lastMs: 1000, earlyMs: 0 };
  const earlyWhole = bowFastHeard(first, 1700, kind, 100);
  assert.equal(earlyWhole.stacks, 0);
  assert.equal(earlyWhole.earlyMs, 50);

  const quick = bowFastHeard(earlyWhole, 2000, kind, 100);
  assert.equal(quick.stacks, 1);
  assert.equal(quick.earlyMs, 50);
});

test('computeCombatStats exposes bow pace and longbow draw multiplier', () => {
  const player = {
    isPlayer: true,
    level: 5,
    raceId: 1,
    stats: { strength: 50, intelligence: 50, willpower: 50, agility: 50, endurance: 50, personality: 50, speed: 50, luck: 50 },
    skills: new Array(35).fill(50),
    activeEffects: [],
  };
  const lb = computeCombatStats(player, { weapon: longBow, core: 'overhaul' });
  const sb = computeCombatStats(player, { weapon: shortBow, core: 'overhaul' });
  const sw = computeCombatStats(player, { weapon: sword, core: 'overhaul' });
  assert.equal(lb.pace, 1.25);
  assert.equal(lb.head.byFoe[0].dmg.parts.pull, 1.5);
  assert.equal(sb.pace, 0.75);
  assert.equal(sb.head.byFoe[0].dmg.parts.pull, 1);
  assert.equal(sw.pace, null);
  assert.equal(sw.head.byFoe[0].dmg.parts.pull, 1);
});
