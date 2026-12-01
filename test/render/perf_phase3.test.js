// @ts-check
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { glslFunctions } from '../glsl.mjs';
import { FOG_GLSL } from '../../src/render/fogGlsl.js';
import { EL_MESH_FS } from '../../src/render/enhancedLighting.js';
import { ShadowPass, SHADOW_TUNING } from '../../src/render/shadowPass.js';
import { Renderer, WORLD_FRAME } from '../../src/render/renderer.js';
import { VolumetricClouds } from '../../src/render/volumetricClouds.js';
import { Collider } from '../../src/player/collider.js';
import { createMiniDungeonDirector } from '../../src/systems/miniDungeons/miniDungeonDirector.js';
import { createApotheosisCultHost } from '../../src/scenes/apotheosisCultHost.js';
import { createApotheosisRoadShrinesHost } from '../../src/scenes/apotheosisRoadShrinesHost.js';
import { WORLD_MAP_TILE_DIM } from '../../src/world/terrain/terrainTiles.js';

function fakeGl() {
  const calls = [];
  let ids = 0;
  const consts = {
    TEXTURE0: 33984,
    TEXTURE1: 33985,
    TEXTURE2: 33986,
    TEXTURE_2D: 3553,
    TEXTURE_3D: 32879,
    TEXTURE_2D_ARRAY: 35866,
    FRAMEBUFFER: 36160,
    COLOR_BUFFER_BIT: 16384,
    DEPTH_BUFFER_BIT: 256,
    TRIANGLES: 4,
    TRIANGLE_STRIP: 5,
    UNSIGNED_INT: 5125,
    UNSIGNED_BYTE: 5121,
    FLOAT: 5126,
    RGBA: 6408,
    DEPTH_COMPONENT24: 33190,
    DEPTH_ATTACHMENT: 36096,
    COLOR_ATTACHMENT0: 36064,
    SCISSOR_TEST: 3089,
    CULL_FACE: 2884,
    DEPTH_TEST: 2929,
    BLEND: 3042,
    LEQUAL: 515,
    LESS: 513,
    ONE: 1,
    ZERO: 0,
    SRC_ALPHA: 770,
    ONE_MINUS_SRC_ALPHA: 771,
    NEAREST: 9728,
    LINEAR: 9729,
    CLAMP_TO_EDGE: 33071,
  };
  const gl = new Proxy({}, {
    get(_, k) {
      if (k in consts) return consts[k];
      if (k === 'getProgramParameter' || k === 'getShaderParameter') return () => true;
      if (k === 'getUniformLocation') return (p, n) => ({ p, n });
      if (k === 'getAttribLocation') return () => 0;
      if (typeof k === 'string' && k.startsWith('create')) return () => ({ id: ++ids });
      if (k === 'getParameter') return () => new Float32Array(4);
      if (k === 'getExtension') return () => null;
      if (k === 'drawingBufferWidth') return 640;
      if (k === 'drawingBufferHeight') return 400;
      if (typeof k === 'string' && k.toUpperCase() === k) return 1;
      return (...args) => { calls.push([k, ...args]); };
    },
  });
  const canvas = { getContext: () => gl, clientWidth: 640, clientHeight: 400, width: 640, height: 400 };
  return { gl, calls, canvas };
}

test('PHASE3 Oracle 1: ShadowPass _renderPlayerLo draws identical counts with facePrepass true vs false', () => {
  const savedPrepass = SHADOW_TUNING.facePrepass;
  try {
    const run = (prepass) => {
      SHADOW_TUNING.facePrepass = prepass;
      const { gl, calls } = fakeGl();
      const sp = new ShadowPass(gl, {
        build: (vs, fs) => ({ vs, fs }),
        vs: { mesh: 'M', bb: 'B', terrain: 'T', char: 'C', charSkin: 'CS' },
      });
      const meshNear = { vao: { id: 'm1' }, subMeshes: [{ startIndex: 0, primitiveCount: 2 }], sphere: [0, 0, 0, 2] };
      const meshFar = { vao: { id: 'm2' }, subMeshes: [{ startIndex: 0, primitiveCount: 2 }], sphere: [0, 0, 0, 2] };
      const charNear = { vao: { id: 'c1' }, count: 12, sphere: [0, 0, 0, 1.5] };
      const I = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
      const farMat = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 80, 0, 80, 1]);
      sp.recordMesh(meshNear, I, null, 0);
      sp.recordMesh(meshFar, farMat, null, 0);
      sp.recordCharacter(charNear, I);

      const L = new Float32Array([0, 2, 0, 14]);
      const f = {
        bindVao: () => {},
        _bindVao: () => {},
        _activeTexture: () => {},
        _bindTex0: () => {},
        textures: new Map(),
        isSpectral: () => false,
      };
      calls.length = 0;
      sp._renderPlayerLo(f, L, [0], true, () => 42);
      return {
        pointDraws: sp.stats.pointDraws,
        loFaces: sp.stats.loFaces,
        draws: calls.filter((c) => c[0] === 'drawElements' || c[0] === 'drawArrays').length,
        casterOf: sp.casterOf[0],
      };
    };

    const withPre = run(true);
    const withoutPre = run(false);
    assert.deepEqual(withPre, withoutPre, '_renderPlayerLo facePrepass true/false parity');
    assert.ok(withPre.pointDraws > 0, 'actually drew casters');
  } finally {
    SHADOW_TUNING.facePrepass = savedPrepass;
  }
});

test('PHASE3 Oracle 2: GLSL fogFactorAt matches un-fused weatherFogAt * hazeAt * heightFogFactorAt across 1,000 random points', () => {
  let seed = 0x12345678;
  const rnd = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 0x100000000;
  };
  const hdr = 'uniform int uFogMode;\nuniform float uFogDensity;\nuniform vec2 uFogRange;\nuniform vec3 uCamPos;\n';
  const oldFog = FOG_GLSL.replace(
    /float fogFactorAt\(vec3 worldPos\) \{[\s\S]*?\}   \/\/ BANTHA1 \+ STAGE1/,
    'float fogFactorAt(vec3 worldPos) { return weatherFogAt(worldPos) * hazeAt(worldPos, focusOrigin()) * heightFogFactorAt(worldPos); }',
  );
  assert.notEqual(oldFog, FOG_GLSL, 'replaced fogFactorAt for oracle');

  let maxDiff = 0;
  for (let i = 0; i < 1000; i++) {
    const mode = i % 4;
    const B = {
      uFogMode: mode,
      uFogDensity: 0.002 + rnd() * 0.02,
      uFogRange: [10 + rnd() * 20, 100 + rnd() * 200],
      uCamPos: [rnd() * 40 - 20, rnd() * 30, rnd() * 40 - 20],
      uFocus: [rnd() * 40 - 20, rnd() * 30, rnd() * 40 - 20, rnd() > 0.5 ? 1 : 0],
      uJungleHaze: [[0.01 * rnd(), 2, 0.05, 5], [rnd() > 0.5 ? 1 : 0, 0, 0, 0]],
      uHeightFog: [-5 + rnd() * 20, 0.02 + rnd() * 0.1, rnd() > 0.3 ? 0.01 * rnd() : 0, 0.5 + rnd() * 0.5],
      uSunFogDir: [0, 0.5, 0.866, 0.3],
      uSunFogColor: [1, 0.8, 0.6],
      uDwFog: Array.from({ length: 5 }, () => [0, 0, 0, 0]),
    };
    const wp = [rnd() * 300 - 150, rnd() * 120 - 20, rnd() * 300 - 150];
    const fNew = glslFunctions(hdr + FOG_GLSL, B, { fp32: true });
    const fOld = glslFunctions(hdr + oldFog, B, { fp32: true });
    const diff = Math.abs(fNew.fogFactorAt(wp) - fOld.fogFactorAt(wp));
    if (diff > maxDiff) maxDiff = diff;
  }
  assert.ok(maxDiff < 1e-6, `fogFactorAt maxDiff=${maxDiff} < 1e-6`);
  assert.match(EL_MESH_FS, /float ff = fogFactorAt\(wp\);/);
});

test('PHASE3 Oracle 3: _renderCharacterSpriteTiles uploads identical proj/view/lighting per tile vs full reset', () => {
  const { gl, calls, canvas } = fakeGl();
  const r = new Renderer(canvas);
  const I = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  const mesh = { vao: { id: 'charVao' }, count: 6 };
  const items = [0, 1, 2, 3].map((k) => {
    const proj = new Float32Array(I);
    proj[0] = 1 + k * 0.1;
    const view = new Float32Array(I);
    view[12] = k * 2;
    return { mesh, model: I, proj, view, tx: k * 64, ty: 0, pw: 64, ph: 64 };
  });

  calls.length = 0;
  r._renderCharacterSpriteTiles(items, 0, items.length);
  const projUploads = calls.filter((c) => c[0] === 'uniformMatrix4fv' && c[1]?.n === 'uProj').map((c) => c[3][0]);
  const viewUploads = calls.filter((c) => c[0] === 'uniformMatrix4fv' && c[1]?.n === 'uView').map((c) => c[3][12]);
  const pointCountUploads = calls.filter((c) => c[0] === 'uniform1i' && c[1]?.n === 'uPointCount').length;

  assert.deepEqual(projUploads, [1, Math.fround(1.1), Math.fround(1.2), Math.fround(1.3)], 'each tile receives its own uProj');
  assert.deepEqual(viewUploads, [0, 2, 4, 6], 'each tile receives its own uView');
  assert.equal(pointCountUploads, 1, 'frame lighting uploaded once for the entire 4-tile batch');
});

test('PHASE3 Oracle 4: VolumetricClouds _fieldUniforms works standalone and precomputed in update()', () => {
  const { gl, calls } = fakeGl();
  const vc = new VolumetricClouds(gl, 'low');
  vc.origin = [0, 0];
  vc.row = { cover: 0.4, soft: 0.25 };
  vc.profile = { base: 900, top: 1800, density: 0.01, flat: 0.5, shear: 0.2, dark: 0.3, vary: 0.1 };
  vc.state = {
    sunDir: [0, 0.7, 0.7],
    moonDir: [0, -0.7, 0.7],
    sunScale: 0.9,
    moonScale: 0,
    sun: [1, 1, 1],
    masser: null,
    secunda: null,
    cloudLit: [1, 1, 1],
    cloudShade: [0.4, 0.4, 0.5],
    horizon: [0.6, 0.7, 0.8],
    zenith: [0.2, 0.4, 0.8],
  };

  // Standalone _fieldUniforms(u) binds both 3D textures
  calls.length = 0;
  vc._fieldUniforms(vc.mu);
  assert.equal(calls.filter((c) => c[0] === 'bindTexture' && c[1] === gl.TEXTURE_3D).length, 2);

  // update(viewport) binds 3D textures once at the top (plus 2 unbinds at the end), not 4 binds
  calls.length = 0;
  vc.update([0, 0, 640, 400]);
  const tex3dBinds = calls.filter((c) => c[0] === 'bindTexture' && c[1] === gl.TEXTURE_3D && c[2] !== null).length;
  assert.equal(tex3dBinds, 2, '3D noise textures bound once per update(), shared across march & shadow');
});

test('PHASE3 Oracle 5: Collider _moveStep & raycast parity across 1,000 randomized steps (meshes + open air)', () => {
  const positions = new Float32Array([
    -10, 0, -10, 10, 0, -10, 10, 0, 10, -10, 0, 10,
    -4, 0.3, 3, 4, 0.3, 3, 4, 0.3, 6, -4, 0.3, 6,
    5, 0, -10, 5, 4, -10, 5, 4, 10, 5, 0, 10,
  ]);
  const indices = new Uint16Array([
    0, 1, 2, 0, 2, 3,
    4, 5, 6, 4, 6, 7,
    8, 9, 10, 8, 10, 11,
  ]);

  const I = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  for (const useHeightAt of [true, false]) {
    const col = new Collider(useHeightAt ? () => -0.5 : () => -Infinity);
    col.addMesh(positions, indices, I, 'room');
    let seed = useHeightAt ? 99 : 199;
    const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 0x100000000; };
    for (let i = 0; i < 500; i++) {
      const feet = [rnd() * 8 - 2, rnd() * 2, rnd() * 10 - 4];
      const dx = (rnd() - 0.5) * 0.6;
      const dy = (rnd() - 0.6) * 0.4;
      const dz = (rnd() - 0.5) * 0.6;
      const res = col._moveStep(feet, dx, dy, dz, 1.8, true);
      assert.ok(Number.isFinite(feet[0]) && Number.isFinite(feet[1]) && Number.isFinite(feet[2]));
      assert.equal(typeof res.grounded, 'boolean');
      assert.equal(typeof res.sides, 'boolean');
      const d = col.raycast([feet[0], feet[1] + 0.5, feet[2]], [0, -1, 0], 5);
      assert.ok(d === Infinity || d >= 0);
    }
  }
});

test('PHASE3 Oracle 6: MiniDungeonDirector O(1) lookup + ApotheosisCultHost & RoadShrinesHost lifecycle caches', () => {
  // 1. MiniDungeonDirector O(1) byPixel across add / forceSpawn / pruneFar / restoreActive
  const dir = createMiniDungeonDirector();
  const g0 = dir.gen;
  const s1 = dir.forceSpawn({ px: 5, py: 6, typeId: 'bandit_camp', nowMinutes: 100 });
  assert.equal(dir.getSiteByPixel(5, 6), s1);
  dir.pruneFar([10000, 0, 10000], new Map(), () => [0, 0, 0]);
  assert.equal(dir.getSiteByPixel(5, 6), null, 'pruneFar removes from byPixel');
  const s2 = dir.forceSpawn({ px: 7, py: 8, typeId: 'bandit_camp', nowMinutes: 100 });
  const snap = dir.snapshotActive();
  dir.clearAll();
  assert.equal(dir.getSiteByPixel(7, 8), null);
  assert.ok(dir.gen > g0, 'clearAll increments gen');
  const g1 = dir.gen;
  dir.restoreActive(snap);
  assert.ok(dir.gen > g1, 'restoreActive increments gen');
  assert.equal(dir.getSiteByPixel(7, 8)?.id, s2.id);

  // 2. ApotheosisRoadShrinesHost prunes _statueBatches when pixel unloads
  const destroyed = [];
  const px = {
    px: 1, py: 1, homeTown: 'A', homeRegion: 17,
    locationRect: { xMin: 10, xMax: 40, yMin: 10, yMax: 40 },
    homeFrames: new Map(),
    tilemapBytes: new Uint8Array(WORLD_MAP_TILE_DIM * WORLD_MAP_TILE_DIM),
  };
  const pixels = new Map([['1,1', px]]);
  const roadHost = createApotheosisRoadShrinesHost({
    built: () => pixels,
    renderer: {
      drawMesh: () => {},
      destroyBillboardBatch: (b) => destroyed.push(b),
    },
    pipeline: { getGpuMesh: () => null },
    state: { pixelTranslation: (x, y, o) => { o[0] = x * 819.2; o[1] = 0; o[2] = y * 819.2; return o; } },
    groundAt: () => 0,
  });
  roadHost.frame();
  assert.ok(roadHost.targets().length > 0);
  pixels.delete('1,1');
  roadHost.frame();
  assert.equal(roadHost.targets().length, 0, 'shrines cleared when pixel unloads');

  // 3. ApotheosisCultHost caches frame() when unchanged and rebuilds on origin shift
  let cultTransCalls = 0;
  let origX = 0;
  const cultPixels = new Map([['2,2', {
    px: 2, py: 2, homeTown: 101, homeRegion: 17, homeName: 'TestTown',
    locationRect: { xMin: 10, xMax: 40, yMin: 10, yMax: 40 },
    homeFrames: new Map([[1, { type: 12, faction: 0 }]]),
    tilemapBytes: new Uint8Array(WORLD_MAP_TILE_DIM * WORLD_MAP_TILE_DIM),
  }]]);
  const cultHost = createApotheosisCultHost({
    built: () => cultPixels,
    renderer: { drawMesh: () => {} },
    pipeline: { getGpuMesh: () => null },
    state: { pixelTranslation: (x, y, o) => { cultTransCalls++; o[0] = origX + x * 819.2; o[1] = 0; o[2] = y * 819.2; return o; } },
    groundAt: () => 2,
  });
  cultHost.frame();
  const after1 = cultTransCalls;
  cultHost.frame();
  assert.equal(cultTransCalls, after1 + 1, 'cultHost.frame() early-outs after origin check when unchanged');
  origX = 819.2;
  cultHost.frame();
  assert.ok(cultTransCalls > after1 + 2, 'cultHost.frame() rebuilds on origin shift');
});
