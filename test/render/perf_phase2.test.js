// @ts-check
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  EL_MESH_FS,
  EL_BB_FS,
  EL_TERRAIN_FS,
  EL_CHAR_FS,
} from '../../src/render/enhancedLighting.js';
import { airPassPrograms } from '../../src/render/airPass.js';
import { clippedTerrainIndices, CLIP_SENTINEL } from '../../src/world/deepWater/deepWaterCap.js';
import { WORLD_MAP_TILE_DIM } from '../../src/world/terrain/terrainTiles.js';
import { createApotheosisRoadShrinesHost } from '../../src/scenes/apotheosisRoadShrinesHost.js';
import { ensurePantheonState } from '../../src/systems/apotheosis/apotheosisStage3.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

function naiveWholeCut(bytes, dim) {
  const out = new Uint8Array(dim * dim);
  for (let z = 0; z < dim; z++) {
    for (let x = 0; x < dim; x++) {
      let all = true;
      for (let dz = -1; dz <= 1 && all; dz++) {
        const r = Math.min(dim - 1, Math.max(0, z + dz)) * dim;
        for (let dx = -1; dx <= 1; dx++) {
          if (bytes[r + Math.min(dim - 1, Math.max(0, x + dx))] !== CLIP_SENTINEL) {
            all = false;
            break;
          }
        }
      }
      if (all) out[z * dim + x] = 1;
    }
  }
  return out;
}

function naiveClippedIndices(bytes, stride = 1) {
  const dim = WORLD_MAP_TILE_DIM;
  const g = (129 - 1) / stride + 1;
  const q = g - 1;
  const gone = naiveWholeCut(bytes, dim);
  const out = [];
  let dropped = 0;
  for (let z = 0; z < q; z++) {
    for (let x = 0; x < q; x++) {
      let clipped = true;
      for (let tz = z * stride; tz < (z + 1) * stride && clipped; tz++) {
        for (let tx = x * stride; tx < (x + 1) * stride; tx++) {
          if (gone[tz * dim + tx] !== 1) { clipped = false; break; }
        }
      }
      if (clipped) { dropped++; continue; }
      const i0 = z * g + x, i1 = i0 + 1, i2 = i0 + g, i3 = i2 + 1;
      out.push(i0, i2, i3, i0, i3, i1);
    }
  }
  return dropped ? Uint32Array.from(out) : null;
}

test('PHASE2 GLSL: decode/moon/emission/AO guards present with no duplicate uniforms', () => {
  // EL_MESH_FS
  assert.match(EL_MESH_FS, /float d2 = dot\(L, L\);\s*if \(d2 >= r \* r\) continue;/);
  assert.match(EL_MESH_FS, /float mdiff = uMoonScale > 0\.0 \? max\(dot\(n, uMoonDir\), 0\.0\) : 0\.0;/);
  assert.match(EL_MESH_FS, /float l3diff = uLight3Scale > 0\.0 \? max\(dot\(n, uLight3Dir\), 0\.0\) : 0\.0;/);
  assert.match(EL_MESH_FS, /vec3 emRaw = dot\(uEmissionColor, uEmissionColor\) > 0\.0 \? texture\(uEmissionTex, vUV\)\.rgb : vec3\(0\.0\);/);

  // EL_BB_FS
  assert.match(EL_BB_FS, /vec3 emission = dot\(emissionTexel, emissionTexel\) > 0\.0 \? elDecode\(emissionTexel\) : vec3\(0\.0\);/);
  assert.match(EL_BB_FS, /if \(any\(notEqual\(uBatchTint, vec3\(1\.0\)\)\)\)/);
  assert.match(EL_BB_FS, /if \(uEliteGlow > 0\.0\) lit = eliteGlowLit/);
  assert.match(EL_BB_FS, /if \(uGlint\.a > 0\.0\) lit = glintLit/);
  assert.match(EL_BB_FS, /if \(uHitFlash > 0\.0\) lit = hitFlashLit/);
  assert.match(EL_BB_FS, /if \(uDissolve\.x > 0\.0\) lit = dissolveLit/);

  // EL_TERRAIN_FS & EL_CHAR_FS
  assert.match(EL_TERRAIN_FS, /float mdiff = uMoonScale > 0\.0 \? max\(dot\(n, uMoonDir\), 0\.0\) : 0\.0;/);
  assert.match(EL_CHAR_FS, /float mdiff = uMoonScale > 0\.0 \? max\(dot\(n, uMoonDir\), 0\.0\) : 0\.0;/);

  // AO_FS & resolveFs
  const progs = airPassPrograms({ vs: { mesh: '', bb: '' } }, false);
  const aoFs = progs[0][1];
  const resolveFs = progs[11][1];
  assert.match(aoFs, /if \(radiusPx \* max\(uRect\.z, uRect\.w\) < 0\.75\) \{ outColor = vec4\(vec3\(0\.5\), 1\.0\); return; \}/);
  assert.match(resolveFs, /if \(aoRaw < 0\.999 && uAOMix > 0\.0\)/);

  // No duplicate uniform declarations in enhancedLighting shaders
  for (const [name, src] of [
    ['EL_MESH_FS', EL_MESH_FS],
    ['EL_BB_FS', EL_BB_FS],
    ['EL_TERRAIN_FS', EL_TERRAIN_FS],
    ['EL_CHAR_FS', EL_CHAR_FS],
  ]) {
    const seen = new Set();
    for (const m of src.matchAll(/^\s*uniform\s+(?:highp\s+|mediump\s+|lowp\s+)?\w+\s+(\w+)/gm)) {
      assert.ok(!seen.has(m[1]), `${name}: duplicate uniform ${m[1]}`);
      seen.add(m[1]);
    }
  }
});

test('PHASE2 wholeCut: clippedTerrainIndices(ring=true) matches naive 3x3 reference on coastal/border/all-clipped/mixed grids', () => {
  const dim = WORLD_MAP_TILE_DIM;
  const cases = [
    // 1. All clear (no clip)
    new Uint8Array(dim * dim),
    // 2. All clipped
    new Uint8Array(dim * dim).fill(CLIP_SENTINEL),
    // 3. Coastal diagonal + border strips
    (() => {
      const b = new Uint8Array(dim * dim);
      for (let z = 0; z < dim; z++) {
        for (let x = 0; x < dim; x++) {
          if (x < 6 || z > dim - 5 || x + z < 24) b[z * dim + x] = CLIP_SENTINEL;
        }
      }
      return b;
    })(),
    // 4. Scattered islands & holes
    (() => {
      const b = new Uint8Array(dim * dim);
      for (let i = 0; i < b.length; i++) {
        if ((i * 2654435761 >>> 0) % 5 !== 0) b[i] = CLIP_SENTINEL;
      }
      return b;
    })(),
  ];

  for (let idx = 0; idx < cases.length; idx++) {
    const actual = clippedTerrainIndices(cases[idx], 1, true);
    const expected = naiveClippedIndices(cases[idx], 1);
    assert.deepEqual(actual, expected, `case ${idx} matches naive wholeCut`);
  }
});

test('PHASE2 apotheosisRoadShrinesHost: caches frame() when unchanged, updates on pixel/origin change, reuses s.matrix', () => {
  let transCalls = 0;
  let originX = 0;
  const pxA = {
    px: 10,
    py: 20,
    homeTown: 'Testville',
    homeRegion: 17,
    locationRect: { xMin: 10, xMax: 50, yMin: 10, yMax: 50 },
    homeFrames: new Map(),
    tilemapBytes: new Uint8Array(WORLD_MAP_TILE_DIM * WORLD_MAP_TILE_DIM),
  };
  const pixels = new Map([['10,20', pxA]]);
  const drawnMatrices = [];
  const host = createApotheosisRoadShrinesHost({
    built: () => pixels,
    renderer: { drawMesh: (_gpu, mat) => drawnMatrices.push(mat) },
    pipeline: { getGpuMesh: () => null },
    state: {
      pixelTranslation: (px, py, out) => {
        transCalls++;
        out[0] = originX + px * 128 * 6.4;
        out[1] = 0;
        out[2] = py * 128 * 6.4;
        return out;
      },
    },
    groundAt: () => 5,
  });

  // 1st frame: builds shrines
  host.frame();
  const t1 = host.targets();
  assert.ok(t1.length >= 2);
  const afterFirst = transCalls;

  // 2nd frame with unchanged pixels & origin: early-outs after 1 origin probe
  host.frame();
  assert.equal(host.targets(), t1, 'targets() returns cached array when unchanged');
  assert.equal(transCalls, afterFirst + 1, 'frame() skipped per-pixel rebuild');

  // Origin shift invalidates cache
  originX = 819.2;
  host.frame();
  const t2 = host.targets();
  assert.notEqual(t2, t1, 'targets() rebuilt on origin shift');
  assert.ok(Math.abs(t2[0].aabb.min[0] - t1[0].aabb.min[0] - 819.2) < 1e-3);

  // Pixel set change invalidates cache
  const pxB = { ...pxA, px: 11, homeTown: 'Newville' };
  pixels.set('11,20', pxB);
  host.frame();
  assert.ok(host.targets().length > t2.length, 'pixel addition updates shrines');

  // Source check: draw() does not allocate yRotationMatrix per frame
  const src = readFileSync(join(ROOT, 'src/scenes/apotheosisRoadShrinesHost.js'), 'utf8');
  const drawBody = src.slice(src.indexOf('function draw('), src.indexOf('function billboardBatches('));
  assert.ok(!drawBody.includes('yRotationMatrix'), 'draw() reuses cached s.matrix without yRotationMatrix');
});

test('PHASE2 ensurePantheonState: seeds interGodRelations on fresh & replaced objects with clean JSON', () => {
  const ent = {
    currentRegionIndex: 17,
    apotheosis: { portfolio: 'war', ascendedAtMinutes: 500 },
  };
  const p = ensurePantheonState(ent, { nowMinutes: 500 });
  assert.ok(p && Object.keys(p.interGodRelations).length > 0);
  const json = JSON.stringify(p);
  assert.ok(!json.includes('_seeded'), 'no internal marker serialized');

  // Replacing interGodRelations (e.g. partial save restore) still seeds cleanly
  p.interGodRelations = {};
  ensurePantheonState(ent, { nowMinutes: 500 });
  assert.ok(Object.keys(p.interGodRelations).length > 0, 're-seeded replaced interGodRelations');
});
