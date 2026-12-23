import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  FOE_THORNS_SHARE_A_SECOND,
  foeThornsLimit,
  landFoeThorns,
  foeThornsLanding,
  resetFoeThorns,
} from '../../src/systems/foeThorns.js';
import { bossStrikeAt, giveBossTraits } from '../../src/systems/bossTraits.js';
import { championStrike } from '../../src/systems/champions.js';
import { hurtPlayer } from '../../src/characters/playerEntity.js';

const makePlayer = (health = 200, maxHealth = 200) => ({
  isPlayer: true,
  health,
  maxHealth,
  activeEffects: [],
});

test('foeThornsLimit caps payback at 5% of max health per second (floor 1)', () => {
  assert.equal(FOE_THORNS_SHARE_A_SECOND, 0.05);
  assert.equal(foeThornsLimit({ maxHealth: 200 }), 10);
  assert.equal(foeThornsLimit({ maxHealth: 15 }), 1);
  assert.equal(foeThornsLimit({ maxHealth: 0 }), 1);
});

test('landFoeThorns shares one rolling 1s budget across multiple foes', () => {
  const player = makePlayer(200, 200);
  resetFoeThorns(player);
  const foeA = { name: 'Orc A' };
  const foeB = { name: 'Orc B' };
  const hits = [];
  landFoeThorns(foeA, 6, (n) => { hits.push([foeThornsLanding(), n]); }, { striker: player, nowMs: 1000 });
  landFoeThorns(foeB, 7, (n) => { hits.push([foeThornsLanding(), n]); }, { striker: player, nowMs: 1200 });
  landFoeThorns(foeB, 5, (n) => { hits.push([foeThornsLanding(), n]); }, { striker: player, nowMs: 1400 });
  assert.deepEqual(hits, [[foeA, 6], [foeB, 4]]);
  assert.equal(foeThornsLanding(), null);

  // After 1000ms window rolls over, budget opens again.
  landFoeThorns(foeA, 12, (n) => { hits.push([foeThornsLanding(), n]); }, { striker: player, nowMs: 2100 });
  assert.deepEqual(hits[2], [foeA, 6]);
});

test('hurtPlayer clamps foe thorns damage so it never kills (leaves 1 HP)', () => {
  const player = makePlayer(3, 200);
  resetFoeThorns(player);
  const foe = { name: 'Thorned Orc' };
  landFoeThorns(foe, 10, (n) => hurtPlayer(player, n), { striker: player, nowMs: 100 });
  assert.equal(player.health, 1);

  // Already at 1 HP: thorns deal 0 and player stays alive.
  const died = (() => {
    let killed = false;
    landFoeThorns(foe, 5, (n) => { killed = hurtPlayer(player, n); }, { striker: player, nowMs: 2000 });
    return killed;
  })();
  assert.equal(died, false);
  assert.equal(player.health, 1);
});

test('bossStrikeAt routes thorned boss payback through foeThorns budget', () => {
  const foe = { name: 'Boss', maxHealth: 1000, health: 1000 };
  giveBossTraits(foe, ['thorned']);
  const seen = [];
  const dealt = bossStrikeAt(foe, 500, 'melee', null, null, false, (n) => {
    assert.equal(foeThornsLanding(), foe);
    seen.push(n);
  });
  assert.equal(dealt, 500);
  assert.equal(seen.length, 1);
  assert.ok(seen[0] > 0);
  assert.equal(foeThornsLanding(), null);
});

test('championStrike caps Thorned champion payback and never kills', () => {
  const player = makePlayer(5, 200);
  resetFoeThorns(player);
  const champ = { champion: 'thorned', name: 'Thorned Goblin' };
  championStrike(player, champ, 700);
  assert.equal(player.health, 1);
});
