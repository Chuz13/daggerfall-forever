import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../../src/world/landView.js';
import '../../src/world/outdoors.js';
import '../../src/systems/featureLanes.js';
import { FEATURES, checkFeature } from '../../src/systems/features.js';
import { whereIs } from '../../src/ui/settings/settingsMap.js';
import { getPref, setPref, _resetForTests as resetPrefs } from '../../src/systems/uiPrefs.js';
import {
  EL_LANE,
  EL_MESH_FS,
  EL_TERRAIN_FS,
  EL_CHAR_FS,
  EL_BB_FS,
  EL_DECAL_FS,
  EL_FAR_RING_FS,
  surfaceDetailOn,
  filmicGradingOn,
  dualKawaseBloomOn,
} from '../../src/render/enhancedLighting.js';
import { classicLook } from '../../src/render/classicShadowLane.js';
import { snowTerrainFs } from '../../src/render/snowfallGlsl.js';
import { GAME_GRASS_VS, GAME_GRASS_FS } from '../../src/render/labGrass.js';
import { airPassPrograms } from '../../src/render/airPass.js';
import { Renderer, WORLD_FRAME } from '../../src/render/renderer.js';
import { perspective, mirrorProjectionX } from '../../src/world/mat4.js';
import { executeConsoleLine } from '../../src/systems/consoleCommands.js';
import { setValue, _resetForTests as resetSettings } from '../../src/systems/settings/settings.js';

const I = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);

function recordingGl() {
  const calls = [];
  let ids = 0;
  const consts = { TEXTURE0: 1000, DEPTH_BUFFER_BIT: 256, COLOR_BUFFER_BIT: 16384, DEPTH_ATTACHMENT: 36096, TRIANGLES: 4 };
  const gl = new Proxy({
    drawingBufferWidth: 640,
    drawingBufferHeight: 400,
    getExtension: () => null,
    getParameter: (p) => (p === 0x84ff ? 4 : 16),
    createProgram: () => ({ id: ++ids }),
    createShader: () => ({ id: ++ids }),
    getShaderParameter: () => true,
    getProgramParameter: () => true,
    getUniformLocation: (_p, n) => ({ name: n }),
    createBuffer: () => ({ id: ++ids }),
    createVertexArray: () => ({ id: ++ids }),
    createTexture: () => ({ id: ++ids }),
    createFramebuffer: () => ({ id: ++ids }),
    uniform1i: (loc, v) => { if (loc?.name) calls.push(['uniform1i', loc.name, v]); },
    uniform1f: (loc, v) => { if (loc?.name) calls.push(['uniform1f', loc.name, v]); },
  }, {
    get(t, k) {
      if (k in t) return t[k];
      if (k in consts) return consts[k];
      if (/^[A-Z0-9_]+$/.test(String(k))) return 0x1000;
      return () => {};
    },
  });
  return { canvas: { width: 640, height: 400, clientWidth: 640, clientHeight: 400, getContext: () => gl }, calls };
}

const STAGE3_IDS = [
  ['surface-detail', 'graphics', 'light', 'surfaceDetail', false],
  ['filmic-grading', 'graphics', 'light', 'filmicGrading', true],
  ['dual-kawase-bloom', 'graphics', 'light', 'dualKawaseBloom', false],
];

test('Stage 3 FEATURES entries are valid, mapped to Graphics -> light, and default true', () => {
  resetPrefs();
  for (const [id, tabId, secId, prefKey, initial] of STAGE3_IDS) {
    const entry = FEATURES.find((f) => f.id === id);
    assert.ok(entry, `missing FEATURES entry ${id}`);
    assert.deepEqual(checkFeature(entry), [], `checkFeature(${id}) errors`);
    const loc = whereIs(`feat:${id}`);
    assert.ok(loc, `whereIs(feat:${id}) missing`);
    assert.equal(loc.tab.id, tabId);
    assert.equal(loc.section.id, secId);
    assert.equal(getPref(prefKey), initial, `${prefKey} default`);
  }
});

test('Stage 3 runtime switches respond to setPref, URL kill-doors, and Classic skin isolation', () => {
  resetPrefs();
  setPref('surfaceDetail', true);
  setPref('dualKawaseBloom', true);
  assert.equal(surfaceDetailOn(''), true);
  assert.equal(filmicGradingOn(''), true);
  assert.equal(dualKawaseBloomOn(''), true);

  assert.equal(surfaceDetailOn('?surfacedetail=off'), false);
  assert.equal(filmicGradingOn('?filmic=off'), false);
  assert.equal(dualKawaseBloomOn('?kawase=off'), false);
  assert.equal(surfaceDetailOn('?skin=classic'), false);
  assert.equal(filmicGradingOn('?skin=classic'), false);
  assert.equal(dualKawaseBloomOn('?skin=classic'), false);

  setPref('surfaceDetail', false);
  setPref('filmicGrading', false);
  setPref('dualKawaseBloom', false);
  assert.equal(surfaceDetailOn(''), false);
  assert.equal(filmicGradingOn(''), false);
  assert.equal(dualKawaseBloomOn(''), false);
  resetPrefs();
});

test('Stage 3 GLSL hooks, classicLook compatibility, and zero duplicate uniforms', () => {
  assert.match(EL_MESH_FS, /uSurfaceDetail/);
  assert.match(EL_MESH_FS, /uTonemap/);
  assert.match(EL_MESH_FS, /agxTonemap\(/);
  assert.match(EL_TERRAIN_FS, /uSurfaceDetail/);
  assert.match(EL_TERRAIN_FS, /spHVec/);
  assert.match(EL_CHAR_FS, /uSurfaceDetail/);
  assert.equal(EL_CHAR_FS.split('in vec3 vNormal;').length - 1, 1, 'skinFaceFs contract: one in vec3 vNormal;');
  assert.equal(EL_CHAR_FS.split('void main() {').length - 1, 1, 'skinFaceFs contract: one void main() {');
  assert.doesNotThrow(() => classicLook(EL_MESH_FS), 'classicLook keeps working');
  const snowFs = snowTerrainFs(EL_TERRAIN_FS);
  assert.match(snowFs, /uSurfaceDetail/);
  assert.match(snowFs, /spHVec/);

  const airProgs = airPassPrograms({ vs: { mesh: 'void main(){}', bb: 'void main(){}' } }, false);
  assert.ok(airProgs.some(([, fs]) => /uColorGrade/.test(fs)), 'resolveFs declares uColorGrade');
  assert.ok(airProgs.some(([, fs]) => /uMode/.test(fs) && /uAdd/.test(fs) && /uMix/.test(fs)), 'GAUSS_FS declares uMode, uAdd, uMix for Dual-Kawase');

  const shaders = [
    ['EL_MESH_FS', EL_MESH_FS],
    ['EL_TERRAIN_FS', EL_TERRAIN_FS],
    ['EL_SNOW_TERRAIN_FS', snowFs],
    ['EL_CHAR_FS', EL_CHAR_FS],
    ['EL_BB_FS', EL_BB_FS],
    ['EL_DECAL_FS', EL_DECAL_FS],
    ['EL_FAR_RING_FS', EL_FAR_RING_FS],
    ['GAME_GRASS_VS', GAME_GRASS_VS],
    ['GAME_GRASS_FS', GAME_GRASS_FS],
    ...airProgs.map(([name, fs]) => [name, fs]),
  ];
  const uniformRe = /^\s*uniform\s+(?:(?:highp|mediump|lowp)\s+)?\w+\s+(\w+)\s*(?:\[[^\]]*\])?\s*;/gm;
  for (const [name, src] of shaders) {
    const seen = new Set();
    const dupes = [];
    for (const match of src.matchAll(uniformRe)) {
      const u = match[1];
      if (seen.has(u)) dupes.push(u);
      seen.add(u);
    }
    assert.deepEqual(dupes, [], `${name} has duplicate uniform(s): ${dupes.join(', ')}`);
  }
});

test('Dual-Kawase bloom runs downsample/upsample (uMode 1/2) when enabled and Gaussian (uMode 0) when disabled', () => {
  resetPrefs();
  const { canvas, calls } = recordingGl();
  const r = new Renderer(canvas);
  r.setLightingLane(EL_LANE);
  r.setAir(true);
  r.setLighting(new Float32Array([0.5, 0.5, 0.5]), 0.6, new Float32Array([1, 1, 1]));
  const P = mirrorProjectionX(perspective(1, 1.6, 0.5, 6000));
  const sun = new Float32Array([0.3, 0.8, -0.2]);

  const frame = (kawase) => {
    setPref('dualKawaseBloom', kawase);
    calls.length = 0;
    r.beginFrame(P, I, sun, WORLD_FRAME);
    r.drawScreenQuad({ id: 'ui' }, { x: 0, y: 0, w: 10, h: 10 });
    return calls.filter((c) => c[0] === 'uniform1i' && c[1] === 'uMode').map((c) => c[2]);
  };

  const dk = frame(true);
  assert.ok(dk.includes(1) && dk.includes(2), 'Dual-Kawase emits downsample (1) and upsample (2) passes');
  const gs = frame(false);
  assert.ok(gs.includes(0) && !gs.includes(1) && !gs.includes(2), 'Classic Gaussian emits uMode=0 only');
  resetPrefs();
});

test('gfx surface, filmic, and bloom console commands toggle prefs live', () => {
  resetPrefs();
  resetSettings();
  setValue('Enhancements', 'LypyL_GameConsole', true);
  assert.match(executeConsoleLine('gfx status'), /surfaceDetail=off.*filmicGrading=on.*dualKawaseBloom=off/);
  executeConsoleLine('gfx all on');
  assert.match(executeConsoleLine('gfx status'), /surfaceDetail=on.*filmicGrading=on.*dualKawaseBloom=on/);
  executeConsoleLine('gfx surface off');
  executeConsoleLine('gfx filmic off');
  executeConsoleLine('gfx bloom off');
  assert.equal(getPref('surfaceDetail'), false);
  assert.equal(getPref('filmicGrading'), false);
  assert.equal(getPref('dualKawaseBloom'), false);
  executeConsoleLine('gfx all on');
  assert.equal(getPref('surfaceDetail'), true);
  assert.equal(getPref('filmicGrading'), true);
  assert.equal(getPref('dualKawaseBloom'), true);
  resetPrefs();
  resetSettings();
});
