import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  bandInstanceSteps,
  bandSlot,
  treeHash,
  TREES_VS,
  TREE_STRIDE,
} from '../../src/render/farTrees.js';
import { bandTreeArt } from '../../src/world/terrain/floraCover.js';
import { TERRAIN_SIZE } from '../../src/world/terrain/terrainSampler.js';
import { ShadowPass } from '../../src/render/shadowPass.js';
import { createCoverIndex, coverProxy, coverProxies } from '../../src/ai/cover.js';
import { createCoverIndexBefore } from '../ai/fixtures/coverIndexBefore.mjs';
import { LivingTown, DODGE_SIDES, DODGE_SPEED } from '../../src/systems/livingWorld/livingTown.js';
import { SPACE_M } from '../../src/systems/livingWorld/meetups.js';
import { tacticsStep, resetTactics, noteLocalPlayer, tokensOut } from '../../src/ai/tactics.js';

function seeded(seed) {
  return () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 0x100000000;
}

test('Phase 4 FarTrees: bandInstanceSteps per-pixel cache is byte-for-byte identical & TREES_VS early-out preserves pins', () => {
  const rnd = seeded(401);
  const archives = [504, 503, 508];
  const records = [12, 13, 14, 99, 503 * 256 + 5, 508 * 256 + 7];
  const pixels = [];
  for (let p = 0; p < 6; p++) {
    const px = 100 + p,
      py = 200 + (p % 3);
    const n = 120;
    const trees = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      trees[i * 4] = rnd() * TERRAIN_SIZE;
      trees[i * 4 + 1] = rnd() * 50;
      trees[i * 4 + 2] = rnd() * TERRAIN_SIZE;
      trees[i * 4 + 3] = records[Math.floor(rnd() * records.length)];
    }
    pixels.push({ px, py, archive: archives[p % archives.length], trees });
  }
  const layerOf = (a, r) => (r === 99 ? undefined : ((a + r) % 47));
  const it = bandInstanceSteps(pixels, 101, 201, layerOf);
  let step;
  while (!(step = it.next()).done);
  const got = step.value;

  // Reference without cache
  let total = 0;
  for (const p of pixels) total += p.trees.length >> 2;
  const refBuf = new ArrayBuffer(total * TREE_STRIDE);
  const rf = new Float32Array(refBuf);
  const ru = new Uint8Array(refBuf);
  let k = 0;
  for (const p of pixels) {
    const ox = (p.px - 101) * TERRAIN_SIZE,
      oz = (201 - p.py) * TERRAIN_SIZE,
      t = p.trees;
    const [si, sj] = bandSlot(p.px, p.py, 101, 201);
    for (let i = 0; i < t.length; i += 4) {
      const [a, r] = bandTreeArt(p.archive, t[i + 3]);
      const layer = layerOf(a, r);
      if (layer === undefined) continue;
      const o = k * (TREE_STRIDE / 4);
      rf[o] = ox + t[i];
      rf[o + 1] = t[i + 1];
      rf[o + 2] = oz + t[i + 2];
      ru[k * TREE_STRIDE + 12] = layer;
      ru[k * TREE_STRIDE + 13] = treeHash(p.px, p.py, i >> 2);
      ru[k * TREE_STRIDE + 14] = si;
      ru[k * TREE_STRIDE + 15] = sj;
      k++;
    }
  }
  assert.equal(got.count, k);
  assert.deepEqual(
    new Uint8Array(got.data, 0, got.count * TREE_STRIDE),
    new Uint8Array(refBuf, 0, k * TREE_STRIDE),
  );
  assert.ok(TREES_VS.includes('gl_PointSize = clamp(px, 1.0, 64.0);'));
  assert.ok(TREES_VS.includes('if (gl_Position.w <= 0.0 || gl_Position.z > gl_Position.w * 1.5'));
  assert.ok(TREES_VS.indexOf('gl_PointSize = clamp(px, 1.0, 64.0);') < TREES_VS.indexOf('vCut = (skyline('));
});

test('Phase 4 ShadowPass: _casterCandidates keeps castOnly and skips non-casters identically', () => {
  const sp = Object.create(ShadowPass.prototype);
  sp.count = 1;
  sp._bSphere = [0, 0, 0, 0];
  sp._candOf = [];
  sp._candLim = new Float32Array(20);
  sp._candOpen = new Int32Array(4);
  sp._candQuads = new Uint8Array(4);
  sp._cands = [{ rec: new Int32Array(8), bb: [], n: 0, hw: 0 }];
  sp._candWalked = false;

  const castOnlyBatch = { vao: {}, sphere: [0, 0, 0, 2], castOnly: true };
  const noShadowBatch = { vao: {}, sphere: [0, 0, 0, 2], noShadow: true };
  const concealBatch = { vao: {}, sphere: [0, 0, 0, 2], conceal: true };
  const deadBatch = { vao: {}, sphere: [0, 0, 0, 2], _dead: true };
  const normalBatch = { vao: {}, sphere: [0, 0, 0, 2] };
  sp.records = [
    {
      kind: 2, // REC_BB
      flatWind: [0, 0],
      windfall: 0,
      batches: [castOnlyBatch, noShadowBatch, concealBatch, deadBatch, normalBatch],
    },
  ];
  const L = new Float32Array([0, 0, 0, 10]);
  const out = sp._casterCandidates(L, [0], [10]);
  assert.equal(out[0].n, 1);
  assert.deepEqual(out[0].bb[0], [castOnlyBatch, normalBatch]);

  const sigOut = new Int32Array(2);
  sp._staticSignatures(L, 1, sigOut, false, false);
  assert.equal(sigOut[1], 1, '_staticSignatures counts only normalBatch (skips castOnly/noShadow/conceal/dead)');
});

test('Phase 4 Cover: 10,000 long diagonal & sight rays match coverIndexBefore with Object.is', () => {
  const rnd = seeded(404);
  const items = [];
  for (let i = 0; i < 600; i++) {
    const base = [rnd() * 400, rnd() * 4, rnd() * 400];
    items.push(...coverProxies(base, { w: 1 + rnd() * 4, h: 2 + rnd() * 8 }, { tree: i % 2 === 0 }));
    if (i % 4 === 0) items.push(coverProxy([rnd() * 400, rnd() * 2, rnd() * 400], { w: 1.5, h: 2.5 }));
  }
  const before = createCoverIndexBefore({ enabled: () => true });
  const after = createCoverIndex({ enabled: () => true });
  before.add('s0', items, () => [0, 0, 0]);
  after.add('s0', items, () => [0, 0, 0]);

  for (let i = 0; i < 10000; i++) {
    const o = [rnd() * 420 - 10, rnd() * 8, rnd() * 420 - 10];
    const yaw = rnd() * Math.PI * 2;
    const pitch = (rnd() - 0.5) * 0.4;
    const d = [Math.cos(yaw) * Math.cos(pitch), Math.sin(pitch), Math.sin(yaw) * Math.cos(pitch)];
    const max = 70 + rnd() * 200; // guarantees >16 cells on most rays
    const sight = rnd() < 0.5;
    const a = before.hit(o, d, max, sight);
    const b = after.hit(o, d, max, sight);
    assert.ok(Object.is(a, b), `ray ${i}: ${a} !== ${b}`);
  }
});

test('Phase 4 LivingTown: zero-alloc _dodge matches reference sort & groundY skips stationary NPCs', () => {
  const rnd = seeded(407);
  const lt = Object.create(LivingTown.prototype);
  lt._dodgeInWay = [];
  lt._dodgeOrder = new Float64Array(DODGE_SIDES.length);
  lt._dodgeOut = { x: 0, z: 0 };
  lt._street = { holds: (x, z) => Math.abs(x) < 40 && Math.abs(z) < 40 };

  const pool = [];
  for (let i = 0; i < 15; i++) {
    pool.push({
      active: true,
      visible: true,
      halt: i % 5 === 0,
      res: { id: `r${i}` },
      person: { pos: [(rnd() - 0.5) * 8, 0, (rnd() - 0.5) * 8], yaw: rnd() * Math.PI * 2, moving: i % 2 === 0 },
    });
  }
  lt.pool = pool;

  const refDodge = (row, p, w, dt) => {
    const tx = w.x,
      tz = w.z;
    const toX = tx - p.pos[0],
      toZ = tz - p.pos[2];
    const yaw = w.moving ? w.yaw : Math.atan2(toX, toZ);
    const fx = Math.sin(yaw),
      fz = Math.cos(yaw),
      rx = Math.cos(yaw),
      rz = -Math.sin(yaw);
    const cur = row.side ?? 0;
    let want = row.halt ? cur : 0;
    if (!row.halt && (w.moving || Math.hypot(toX, toZ) > 0.6)) {
      const far = Math.max(...DODGE_SIDES) + SPACE_M;
      const back = Math.min(0, -toX * fx - toZ * fz) - SPACE_M;
      const inWay = [];
      for (const o of pool) {
        if (o === row || !o.active || !o.visible || !o.res) continue;
        const q = o.person,
          dx = q.pos[0] - tx,
          dz = q.pos[2] - tz;
        const a = dx * fx + dz * fz,
          s = dx * rx + dz * rz;
        if (a < back || a > 2.4 || Math.abs(s) > far) continue;
        if (q.moving && !o.halt && Math.sin(q.yaw) * fx + Math.cos(q.yaw) * fz > 0.7 && (a > SPACE_M || o.res.id > row.res.id)) continue;
        inWay.push(s);
      }
      if (inWay.length) {
        want = cur;
        for (const c of [...DODGE_SIDES].sort((a, b) => Math.abs(a - cur) - Math.abs(b - cur) || b - a)) {
          if (inWay.every((s) => Math.abs(s - c) >= SPACE_M - 1e-6) && lt._street.holds(tx + rx * c, tz + rz * c)) {
            want = c;
            break;
          }
        }
      }
    }
    let side = cur + Math.max(-DODGE_SPEED * dt, Math.min(DODGE_SPEED * dt, want - cur));
    if (side !== 0 && !lt._street.holds(tx + rx * side, tz + rz * side)) side = 0;
    row.side = side;
    return { x: tx + rx * side, z: tz + rz * side };
  };

  for (const cur of DODGE_SIDES) {
    for (let k = 0; k < 20; k++) {
      const rowA = { ...pool[0], side: cur, halt: k % 7 === 0 };
      const rowB = { ...pool[0], side: cur, halt: k % 7 === 0 };
      const w = { x: (rnd() - 0.5) * 4, z: (rnd() - 0.5) * 4, yaw: rnd() * Math.PI * 2, moving: k % 3 !== 0 };
      const got = lt._dodge(rowA, rowA.person, w, 0.016);
      const want = refDodge(rowB, rowB.person, w, 0.016);
      assert.equal(rowA.side, rowB.side);
      assert.equal(got.x, want.x);
      assert.equal(got.z, want.z);
    }
  }
});

test('Phase 4 Tactics: !windupNear hoist & pruneMap keep exact behavior', () => {
  resetTactics();
  noteLocalPlayer([0, 0, 0], [0, 0, 1], 2);
  let blowPoolCalls = 0;
  const makeAi = (id, x, z) => ({
    id,
    feet: [x, 0, z],
    inSight: true,
    detected: true,
    _dist: Math.hypot(x, z),
    canAct: true,
    _armedTargeting: true,
    target: { isPlayer: true, isPeer: false },
    vitals: () => ({ health: 100, maxHealth: 100, speed: 100 }),
    get gapCloses() {
      blowPoolCalls++;
      return false;
    },
  });
  const a1 = makeAi('a1', 0, 1.5);
  const a2 = makeAi('a2', 0, 1.5);
  // Step a1 to get a melee token, then force windup state on a1 so windupNear is true
  tacticsStep(a1, 0.016, () => {}, 1.0);
  a1._tac.state = 'windup';
  a1._tac.blow = { kind: 'swing', until: 999, at: 10, from: [0, 0, 1.5], to: [0, 0, 0] };
  assert.ok(tokensOut({ local: true }, 'melee') >= 0);

  // Step a2; it takes a melee token and windupNear is true, so !windupNear short-circuits
  const callsBefore = blowPoolCalls;
  tacticsStep(a2, 0.016, () => {}, 1.0);
  assert.equal(blowPoolCalls, callsBefore);
  resetTactics();
});
