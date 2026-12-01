import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  EL_MESH_FS,
  EL_TERRAIN_FS,
  EL_CHAR_FS,
  EL_LANE,
  fxaaOn,
  casSharpeningOn,
  sunContactShadowsOn,
} from '../../src/render/enhancedLighting.js';
import { snowTerrainFs } from '../../src/render/snowfallGlsl.js';
import { airPassPrograms } from '../../src/render/airPass.js';
import { RETRO_FS, RetroPass } from '../../src/render/retroPass.js';
import { Renderer, WORLD_FRAME } from '../../src/render/renderer.js';
import { FEATURES } from '../../src/systems/features.js';
import { CATEGORIES } from '../../src/ui/settings/settingsMap.js';
import { getPref, setPref } from '../../src/systems/uiPrefs.js';
import { executeConsoleLine } from '../../src/systems/consoleCommands.js';

const I = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
const L = new Float32Array([0.3, 0.8, -0.2]);

function recordingGl(W = 1280, H = 720) {
  const calls = [];
  let ids = 0;
  const consts = {
    TEXTURE0: 1000, TEXTURE1: 1001, TEXTURE2: 1002, TEXTURE3: 1003, TEXTURE4: 1004,
    DEPTH_BUFFER_BIT: 256, COLOR_BUFFER_BIT: 16384, FRAMEBUFFER: 7, READ_FRAMEBUFFER: 8,
    TRIANGLE_STRIP: 5, TEXTURE_2D: 3553, TEXTURE_3D: 32879, TEXTURE_2D_ARRAY: 35866,
    TEXTURE_MAX_LEVEL: 33085, NEAREST: 9728, LINEAR: 9729, ONE: 1,
    drawingBufferWidth: W, drawingBufferHeight: H,
  };
  const gl = new Proxy({}, {
    get(_, k) {
      if (k in consts) return consts[k];
      if (k === 'getProgramParameter' || k === 'getShaderParameter') return () => true;
      if (k === 'getUniformLocation') return (_p, n) => n;
      if (k === 'getAttribLocation') return () => 0;
      if (k === 'createShader' || k === 'createProgram' || k === 'createBuffer' || k === 'createVertexArray'
        || k === 'createTexture' || k === 'createFramebuffer' || k === 'createRenderbuffer') return () => ({ id: ++ids });
      if (k === 'getParameter') return () => new Float32Array(4);
      if (typeof k === 'string' && k.toUpperCase() === k) return 1;
      return (...args) => { calls.push([k, ...args.map((a) => (ArrayBuffer.isView(a) && !(a instanceof Uint8Array) ? Float32Array.from(a) : a))]); };
    },
  });
  const canvas = { getContext: () => gl, clientWidth: W, clientHeight: H, width: W, height: H };
  return { gl, calls, canvas };
}

test('STAGE4: features registered, default OFF, mapped in Graphics, and localized in all 26 languages', () => {
  const keys = ['sun-contact-shadows', 'fxaa', 'cas-sharpening'];
  const prefs = ['sunContactShadows', 'fxaa', 'casSharpening'];
  for (const id of keys) {
    const f = FEATURES.find((x) => x.id === id);
    assert.ok(f, `missing feature ${id}`);
    assert.equal(f.control.store, 'prefs');
    assert.equal(f.control.initial, false);
    assert.deepEqual(f.kinds, ['enhanced']);
  }
  for (const p of prefs) assert.equal(getPref(p), false, `${p} defaults to false`);

  const gfx = CATEGORIES.find((t) => t.id === 'graphics');
  const light = gfx.sections.find((s) => s.id === 'light');
  const effects = gfx.sections.find((s) => s.id === 'effects');
  assert.ok(light.items.includes('feat:sun-contact-shadows'));
  assert.ok(effects.items.includes('feat:fxaa'));
  assert.ok(effects.items.includes('feat:cas-sharpening'));

  const localeDirs = fs.readdirSync('locales', { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
  assert.equal(localeDirs.length, 26);
  const expectedKeys = [
    'features.sunContactShadows.title',
    'features.sunContactShadows.note',
    'features.fxaa.title',
    'features.fxaa.note',
    'features.casSharpening.title',
    'features.casSharpening.note',
  ];
  for (const lang of localeDirs) {
    const csv = fs.readFileSync(path.join('locales', lang, 'Port_Strings.csv'), 'utf8');
    for (const k of expectedKeys) assert.ok(csv.includes(`"${k}",`), `${lang} missing ${k}`);
  }
});

test('STAGE4: kill-doors and Classic skin isolation', () => {
  setPref('fxaa', true);
  setPref('casSharpening', true);
  setPref('sunContactShadows', true);

  assert.equal(fxaaOn(''), true);
  assert.equal(casSharpeningOn(''), true);
  assert.equal(sunContactShadowsOn(''), true);

  assert.equal(fxaaOn('?fxaa=off'), false);
  assert.equal(casSharpeningOn('?cas=off'), false);
  assert.equal(sunContactShadowsOn('?suncontact=off'), false);

  assert.equal(fxaaOn('?skin=classic'), false);
  assert.equal(casSharpeningOn('?skin=classic'), false);
  assert.equal(sunContactShadowsOn('?skin=classic'), false);
});

test('STAGE4: GLSL hooks and zero duplicate uniforms across EL_*, snowTerrainFs, RETRO_FS, and airPassPrograms', () => {
  const snowFs = snowTerrainFs(EL_TERRAIN_FS);
  for (const [name, shader] of [
    ['EL_MESH_FS', EL_MESH_FS],
    ['EL_TERRAIN_FS', EL_TERRAIN_FS],
    ['snowTerrainFs', snowFs],
    ['EL_CHAR_FS', EL_CHAR_FS],
  ]) {
    assert.ok(shader.includes('uniform float uSunContact;'), `${name} missing uSunContact`);
    assert.ok(shader.includes('contactShadow(vWorldPos, ng, uLightDir, 1.0)'), `${name} missing sun contactShadow`);
  }
  assert.ok(!EL_TERRAIN_FS.includes('amMode == 0'), 'EL_TERRAIN_FS must not reference amMode');
  assert.ok(!EL_CHAR_FS.includes('amMode == 0'), 'EL_CHAR_FS must not reference amMode');

  assert.ok(RETRO_FS.includes('uniform float uCas;'));
  assert.ok(RETRO_FS.includes('if (uSmooth == 1)'));
  assert.ok(RETRO_FS.includes('if (uCas > 0.001)'));

  const progs = airPassPrograms({ vs: { mesh: 'void main(){}', bb: 'void main(){}' } }, false);
  const resolves = progs.filter(([, fs]) => fs.includes('uGrade'));
  assert.equal(resolves.length, 4);
  for (const [, fs] of resolves) {
    assert.ok(fs.includes('uniform vec2 uPostFx;'));
    assert.ok(fs.includes('fxaaLuma('));
    assert.ok(fs.includes('FXAA_STEP[6]'));
    assert.ok(fs.includes('casPeak'));
  }

  for (const [name, shader] of [
    ['EL_MESH_FS', EL_MESH_FS],
    ['EL_TERRAIN_FS', EL_TERRAIN_FS],
    ['snowTerrainFs', snowFs],
    ['EL_CHAR_FS', EL_CHAR_FS],
    ['RETRO_FS', RETRO_FS],
    ...resolves.map(([, fs], i) => [`resolveFs[${i}]`, fs]),
  ]) {
    const seen = new Set();
    for (const line of shader.split(/\r?\n/)) {
      const m = /^\s*uniform\s+(?:highp\s+|mediump\s+|lowp\s+)?\w+\s+(\w+)\s*(?:\[|;)/.exec(line);
      if (m) {
        assert.ok(!seen.has(m[1]), `duplicate uniform ${m[1]} in ${name}`);
        seen.add(m[1]);
      }
    }
  }
});

test('STAGE4: native FXAA+CAS, renderScale<1 CAS in RetroPass, and Retro Mode bypass', () => {
  const { calls, canvas } = recordingGl(1280, 720);
  const r = new Renderer(canvas);
  r.setLightingLane(EL_LANE);
  r.setAir(true);
  setPref('fxaa', true);
  setPref('casSharpening', true);
  setPref('sunContactShadows', true);

  // 1. Native resolution
  r.setRetroSource(() => null);
  r.setRenderScaleSource(() => 1);
  r.beginFrame(I, I, L, WORLD_FRAME);
  assert.equal(r.air.fxaa, true);
  assert.equal(r.air.cas, true);
  calls.length = 0;
  r.drawScreenQuad({ id: 'ui' }, { x: 0, y: 0, w: 10, h: 10 });
  const postNative = calls.filter((c) => c[0] === 'uniform2f' && c[1] === 'uPostFx').at(-1);
  assert.deepEqual(postNative?.slice(2), [1, 0.55]);

  // 2. Render scale < 1 (smooth upscale): FXAA in AirPass, CAS in RetroPass
  r.setRenderScaleSource(() => 0.75);
  r.beginFrame(I, I, L, WORLD_FRAME);
  assert.equal(r.air.fxaa, true);
  assert.equal(r.air.cas, false, 'CAS moves to RetroPass upscaler when renderScale < 1');
  calls.length = 0;
  r.drawScreenQuad({ id: 'ui' }, { x: 0, y: 0, w: 10, h: 10 });
  const postScaled = calls.filter((c) => c[0] === 'uniform2f' && c[1] === 'uPostFx').at(-1);
  assert.deepEqual(postScaled?.slice(2), [1, 0]);
  const smoothCall = calls.filter((c) => c[0] === 'uniform1i' && c[1] === 'uSmooth').at(-1);
  const casCall = calls.filter((c) => c[0] === 'uniform1f' && c[1] === 'uCas').at(-1);
  assert.equal(smoothCall?.[2], 1);
  assert.equal(casCall?.[2], 0.75);

  // 3. Retro Mode: both FXAA and CAS bypassed completely
  r.setRenderScaleSource(() => 1);
  r.setRetroSource(() => ({ width: 320, height: 200, post: 2, lutShift: 1, mipmaps: false }));
  r.beginFrame(I, I, L, WORLD_FRAME);
  assert.equal(r.air.fxaa, false);
  assert.equal(r.air.cas, false);
  calls.length = 0;
  r.drawScreenQuad({ id: 'ui' }, { x: 0, y: 0, w: 10, h: 10 });
  const postRetro = calls.filter((c) => c[0] === 'uniform2f' && c[1] === 'uPostFx').at(-1);
  assert.deepEqual(postRetro?.slice(2), [0, 0]);
  const casRetro = calls.filter((c) => c[0] === 'uniform1f' && c[1] === 'uCas').at(-1);
  assert.equal(casRetro?.[2], 0);
});

test('STAGE4: RetroPass.present sets uCas=0 when smooth=false even if cas is passed', () => {
  const { gl, calls } = recordingGl(1280, 720);
  const pass = new RetroPass(gl, { build: () => ({ id: 'rp' }) });
  pass.beginFrameTarget(320, 200);
  calls.length = 0;
  pass.present({ rect: [0, 0, 1280, 720], canvasW: 1280, canvasH: 720, smooth: false, cas: 0.75 });
  assert.equal(calls.filter((c) => c[1] === 'uCas').at(-1)?.[2], 0);
});

test('STAGE4: gfx console command toggles fxaa, cas, suncontact, and all', () => {
  try {
    assert.ok(executeConsoleLine('gfx fxaa off').includes('OFF'));
    assert.equal(getPref('fxaa'), false);
    assert.ok(executeConsoleLine('gfx cas off').includes('OFF'));
    assert.equal(getPref('casSharpening'), false);
    assert.ok(executeConsoleLine('gfx suncontact off').includes('OFF'));
    assert.equal(getPref('sunContactShadows'), false);

    const status = executeConsoleLine('gfx status');
    assert.ok(status.includes('fxaa=off'));
    assert.ok(status.includes('cas=off'));
    assert.ok(status.includes('sunContact=off'));

    assert.ok(executeConsoleLine('gfx all on').includes('GFX all -> ON'));
    assert.equal(getPref('fxaa'), true);
    assert.equal(getPref('casSharpening'), true);
    assert.equal(getPref('sunContactShadows'), true);
  } finally {
    executeConsoleLine('gfx all on');
  }
});
