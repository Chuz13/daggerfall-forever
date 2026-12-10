import '../modsOff.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createExteriorFoes } from '../../src/scenes/exteriorFoes.js';
import { Collider } from '../../src/player/collider.js';
import { lodgedIn, bodyFits } from '../../src/characters/foeSpacing.js';

function craftCfg({ hpPerLevel = 4, speed = 90, str = 40, agi = 85, luck = 55, atkFlags = 0x08 } = {}) {
  const b = new Uint8Array(74);
  const v = new DataView(b.buffer);
  b[10] = atkFlags;
  v.setUint16(52, hpPerLevel, true);
  const attrs = [str, 50, 50, agi, 50, 50, speed, luck];
  for (let i = 0; i < 8; i++) v.setUint16(58 + i * 2, attrs[i], true);
  return b;
}

function craftMonsterBsa(records) {
  const NAME_FIELD = 14;
  const ENTRY = 18;
  const dataLen = records.reduce((a, [, b]) => a + b.length, 0);
  const out = new Uint8Array(4 + dataLen + ENTRY * records.length);
  const v = new DataView(out.buffer);
  v.setInt16(0, records.length, true);
  v.setUint16(2, 0x0100, true);
  let pos = 4;
  for (const [, bytes] of records) {
    out.set(bytes, pos);
    pos += bytes.length;
  }
  for (const [name, bytes] of records) {
    for (let i = 0; i < name.length; i++) out[pos + i] = name.charCodeAt(i);
    v.setInt32(pos + NAME_FIELD, bytes.length, true);
    pos += ENTRY;
  }
  return out;
}

function closedBoxMesh(x0, y0, z0, x1, y1, z1) {
  const pos = [];
  const idx = [];
  const quad = (a, b, c, d) => {
    const base = pos.length / 3;
    pos.push(...a, ...b, ...c, ...d);
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };
  quad([x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]);
  quad([x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [x0, y0, z0]);
  quad([x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [x0, y0, z1]);
  quad([x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [x1, y0, z0]);
  quad([x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0]);
  quad([x0, y0, z1], [x0, y0, z0], [x1, y0, z0], [x1, y0, z1]);
  return { positions: new Float32Array(pos), indices: new Uint32Array(idx) };
}

const I = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
const bsa = craftMonsterBsa([['ENEMY000.CFG', craftCfg()]]);
const stubTex = {
  getSize: () => ({ width: 64, height: 100 }),
  getScale: () => ({ width: 0, height: 0 }),
  recordCount: 8,
  getFrameCount: () => 1,
};
const makePlayerEntity = () => ({
  level: 1,
  reflexes: 2,
  health: 50,
  maxHealth: 50,
  skills: new Array(40).fill(20),
  skillUses: new Array(40).fill(0),
  items: [],
  activeEffects: [],
  stats: { strength: 50, agility: 50, luck: 50, speed: 50, endurance: 50 },
  armorValues: new Array(7).fill(60),
});
const senses = (pe) => ({
  candidates: () => [],
  playerEntity: pe,
  playerHeight: 1.8,
  playerCrouching: false,
  playerInvisible: false,
  movingLessThanHalfSpeed: true,
});

function makePool(collider, { playerInside = false } = {}) {
  const pe = makePlayerEntity();
  const pool = createExteriorFoes({
    renderer: { createBillboardBatch: () => ({}), destroyBillboardBatch: () => {}, textures: new Map() },
    collider,
    fetchBytes: async (n) => {
      if (n === 'MONSTER.BSA') return bsa;
      throw new Error(`no ${n}`);
    },
    getTexture: async () => stubTex,
    uploadRecordFrame: () => {},
    currentMinute: () => 0,
    currentPixelKey: () => '3,12',
    playerEntity: pe,
    audio: null,
    onPlayerHurt: () => {},
    rolls: () => 0.01,
    playerInside,
  });
  return { pool, pe };
}

test('exteriorFoes 1Hz lodged watchdog frees exterior foe trapped by late collider mesh and syncs lastGroundedY', async () => {
  const collider = new Collider(() => 0);
  const { pool, pe } = makePool(collider, { playerInside: false });
  const foe = await pool.spawnFoe(0, [10, 0, 10], { feetGiven: true });
  foe.ai.isHostile = false;
  foe.ai.detected = false;

  const box = closedBoxMesh(9.2, 0, 9.2, 10.8, 3.0, 10.8);
  collider.addMesh('late_pillar', box.positions, box.indices, I);
  assert.equal(lodgedIn(collider, foe.ai.feet), true, 'foe is lodged inside late pillar');

  const me = [60, 0, 60];
  for (let i = 0; i < 65; i++) {
    pool.update(1 / 60, me, [me[0], 1.6, me[2]], senses(pe));
  }

  assert.equal(lodgedIn(collider, foe.ai.feet), false, '1Hz watchdog freed lodged foe');
  assert.equal(bodyFits(collider, foe.ai.feet, foe.ai.height), true, 'freed foe fits outside pillar');
  assert.equal(foe.ai.lastGroundedY, foe.ai.feet[1], 'lastGroundedY synced');
});

test('exteriorFoes 1Hz lodged watchdog skips interiors and protected special foe states, and leaves un-lodged foes alone', async () => {
  // 1. Interior pool (playerInside: true) must NOT run watchdog
  const interiorCol = new Collider(() => 0);
  const { pool: interiorPool, pe: iPe } = makePool(interiorCol, { playerInside: true });
  const indoorFoe = await interiorPool.spawnFoe(0, [10, 0, 10], { feetGiven: true });
  indoorFoe.ai.isHostile = false;
  const box = closedBoxMesh(9.2, 0, 9.2, 10.8, 3.0, 10.8);
  interiorCol.addMesh('pillar', box.positions, box.indices, I);
  for (let i = 0; i < 65; i++) {
    interiorPool.update(1 / 60, [60, 0, 60], [60, 1.6, 60], senses(iPe));
  }
  assert.equal(lodgedIn(interiorCol, indoorFoe.ai.feet), true, 'interior pool is untouched by exterior watchdog');

  // 2. Exterior special states (seat, flies, yielded, feign_death, sparing) & open-ground foe beside wall
  const extCol = new Collider(() => 0);
  const { pool: extPool, pe: ePe } = makePool(extCol, { playerInside: false });
  const seated = await extPool.spawnFoe(0, [10, 0, 10], { feetGiven: true });
  const flyer = await extPool.spawnFoe(0, [20, 0, 10], { feetGiven: true });
  const yielded = await extPool.spawnFoe(0, [30, 0, 10], { feetGiven: true });
  const feigning = await extPool.spawnFoe(0, [40, 0, 10], { feetGiven: true });
  const sparing = await extPool.spawnFoe(0, [50, 0, 10], { feetGiven: true });
  const openFoe = await extPool.spawnFoe(0, [12.5, 0, 10], { feetGiven: true });

  for (const f of [seated, flyer, yielded, feigning, sparing, openFoe]) {
    f.ai.isHostile = false;
    f.ai.detected = false;
  }
  seated.ai.seat = () => ({ feet: [10, 0, 10], yaw: 0 });
  flyer.ai.flies = true;
  yielded.yielded = true;
  feigning.undeadStance = 'feign_death';
  sparing.sparing = true;

  for (const px of [10, 20, 30, 40, 50]) {
    const pBox = closedBoxMesh(px - 0.8, 0, 9.2, px + 0.8, 3.0, 10.8);
    extCol.addMesh(`pillar_${px}`, pBox.positions, pBox.indices, I);
  }
  const before = {
    seated: [...seated.ai.feet],
    flyer: [...flyer.ai.feet],
    yielded: [...yielded.ai.feet],
    feigning: [...feigning.ai.feet],
    sparing: [...sparing.ai.feet],
    openFoe: [...openFoe.ai.feet],
  };

  for (let i = 0; i < 65; i++) {
    extPool.update(1 / 60, [60, 0, 60], [60, 1.6, 60], senses(ePe));
  }

  assert.deepEqual(seated.ai.feet, before.seated, 'seated companion not moved');
  assert.deepEqual(flyer.ai.feet, before.flyer, 'flyer not moved');
  assert.deepEqual(yielded.ai.feet, before.yielded, 'yielded revenant not moved');
  assert.deepEqual(feigning.ai.feet, before.feigning, 'feign_death undead not moved');
  assert.deepEqual(sparing.ai.feet, before.sparing, 'sparing revenant not moved');
  assert.deepEqual(openFoe.ai.feet, before.openFoe, 'open-ground foe beside wall not moved');
});
