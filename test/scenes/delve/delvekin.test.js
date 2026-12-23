import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHoldFoes } from '../../../src/scenes/delve/delveHold.js';

test('createHoldFoes mixes a wave using host.pick for lead and host.kin for followers', async () => {
  const spawned = [];
  const site = {
    i: 1,
    cx: 0,
    cy: 0,
    cz: 0,
    radius: 6,
    gates: [{ x: 4, y: 0, z: 0 }, { x: -4, y: 0, z: 0 }],
  };
  let pickCalls = 0;
  const kinCalls = [];
  const host = {
    spawn: async (type, at, opts) => {
      const f = { mobileType: type, at, opts, dead: false, entity: { health: 10, maxHealth: 10 } };
      spawned.push(f);
      return f;
    },
    remove: () => {},
    pick: () => {
      pickCalls++;
      return 15; // Skeletal Warrior
    },
    kin: (lead) => {
      kinCalls.push(lead);
      return 18; // Zombie (kin)
    },
    elites: () => false,
    alive: () => true,
    foes: () => spawned,
    now: () => 0,
    rolls: () => 0.5,
    mark: () => {},
  };
  const hold = createHoldFoes(site, host);
  hold.on({ k: 'wave', w: 1, wz: 3 });
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(pickCalls, 1, 'wave picks its lead once');
  assert.equal(kinCalls.length, 2, 'followers draw from lead kin');
  assert.deepEqual(kinCalls, [15, 15]);
  assert.deepEqual(spawned.map((f) => f.mobileType), [15, 18, 18]);
});
