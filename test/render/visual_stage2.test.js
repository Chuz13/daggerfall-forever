import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../../src/world/landView.js';
import '../../src/world/outdoors.js';
import '../../src/systems/featureLanes.js';
import { FEATURES, checkFeature } from '../../src/systems/features.js';
import { whereIs } from '../../src/ui/settings/settingsMap.js';
import { getPref, setPref, _resetForTests as resetPrefs } from '../../src/systems/uiPrefs.js';
import { EL_LANE, playerLightShadowsMode } from '../../src/render/enhancedLighting.js';
import { Renderer, WORLD_FRAME } from '../../src/render/renderer.js';
import { SHADOW_POINT_CASTERS } from '../../src/render/shadowPass.js';
import { playerTorchLight } from '../../src/systems/playerTorch.js';
import { createMagicCandle, withPlayerLights } from '../../src/scenes/magicCandle.js';
import { lightIdOf } from '../../src/render/lightId.js';
import { perspective, mirrorProjectionX } from '../../src/world/mat4.js';
import { executeConsoleLine } from '../../src/systems/consoleCommands.js';
import { setValue, _resetForTests as resetSettings } from '../../src/systems/settings/settings.js';

const I = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);

function fakeGl() {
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
  }, {
    get(t, k) {
      if (k in t) return t[k];
      if (k in consts) return consts[k];
      if (/^[A-Z0-9_]+$/.test(String(k))) return 0x1000;
      return () => {};
    },
  });
  return { canvas: { width: 640, height: 400, getContext: () => gl } };
}

function makeRoomMesh(r) {
  return r.createMesh({
    positions: new Float32Array([0, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 1, 0, 0, 1, 1, 1, 0, 0, 1, 0]),
    normals: new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]),
    uvs: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1]),
    indices: new Uint32Array([0, 1, 2, 0, 2, 3]),
    subMeshes: [{ startIndex: 0, primitiveCount: 2, textureKey: 'w0' }],
  });
}

test('Stage 2 FEATURES entry is valid, mapped to Graphics -> light, and defaults to medium', () => {
  resetPrefs();
  const entry = FEATURES.find((f) => f.id === 'player-light-shadows');
  assert.ok(entry, 'missing FEATURES entry player-light-shadows');
  assert.deepEqual(checkFeature(entry), [], 'checkFeature(player-light-shadows) errors');
  const loc = whereIs('feat:player-light-shadows');
  assert.ok(loc, 'whereIs(feat:player-light-shadows) missing');
  assert.equal(loc.tab.id, 'graphics');
  assert.equal(loc.section.id, 'light');
  assert.equal(getPref('playerLightShadows'), 'medium');
});

test('Stage 2 runtime switch responds to setPref, URL kill-doors, and Classic skin isolation', () => {
  resetPrefs();
  assert.equal(playerLightShadowsMode(''), 'medium');
  assert.equal(playerLightShadowsMode('?playerlightshadow=off'), 'off');
  assert.equal(playerLightShadowsMode('?playerlightshadow=high'), 'high');
  assert.equal(playerLightShadowsMode('?playerlightshadow=medium'), 'medium');
  assert.equal(playerLightShadowsMode('?skin=classic'), 'off');
  setPref('playerLightShadows', 'high');
  assert.equal(playerLightShadowsMode(''), 'high');
  setPref('playerLightShadows', 'off');
  assert.equal(playerLightShadowsMode(''), 'off');
  resetPrefs();
});

test('playerTorchLight and magicCandle carry stable lightId + playerCast; withPlayerLights & Renderer propagate them', () => {
  const e = { _torch: { range: 14 } };
  const t1 = playerTorchLight(e, [0, 0, 0], 0);
  const t2 = playerTorchLight(e, [1, 0, 2], 0.5);
  assert.equal(t1.carried, true);
  assert.equal(t1.playerCast, true);
  assert.equal(lightIdOf(t1), lightIdOf(t2), 'playerTorchLight keeps stable lightId across frames');

  const { canvas } = fakeGl();
  const r = new Renderer(canvas);
  const mc = createMagicCandle({
    renderer: r,
    getTexture: async () => null,
    uploadRecord: () => {},
  });
  mc.update(0.016, { active: true, feet: [0, 0, 0], height: 1.8, forward: [0, 0, 1], sprite: false });
  const c1 = mc.light();
  mc.update(0.016, { active: true, feet: [2, 0, 1], height: 1.8, forward: [0, 0, 1], sprite: false });
  const c2 = mc.light();
  assert.equal(c1.carried, true);
  assert.equal(c1.playerCast, true);
  assert.equal(lightIdOf(c1), lightIdOf(c2), 'magicCandle keeps stable lightId across frames');

  const aura = { x: 0, y: 1, z: 0, range: 6, carried: true };
  const composed = withPlayerLights(new Float32Array([5, 2, 1, 14]), t1, aura);
  assert.deepEqual([...composed.carried], [1, 1, 0]);
  assert.deepEqual([...composed.playerCast], [1, 0, 0]);

  r.setPointLights(composed, new Float32Array([1, 1, 1]));
  assert.deepEqual([...r._pointPlayerCast], [1, 0, 0]);
  r.setFlashLight({ x: 0, y: 50, z: 0, range: 800, color: [1, 1, 1] });
  assert.deepEqual([...r._pointPlayerCast], [0, 1, 0, 0], 'setFlashLight shifts playerCast alongside carried');
});

test('ShadowPass supports off, medium (256^2 cached), and high (512^2 moverDirect) for playerCast while keeping non-player carried at -2', () => {
  resetPrefs();
  const { canvas } = fakeGl();
  const r = new Renderer(canvas);
  r.setLightingLane(EL_LANE);
  r.setAir(true);
  r.setLighting(new Float32Array([0.3, 0.3, 0.3]), 0, new Float32Array([0, 0, 0]));
  const room = makeRoomMesh(r);
  const selfBatch = r.createBillboardBatch(200, 0, { w: 1, h: 2 }, [[0, 0, 0]]);
  selfBatch.selfCard = true;
  const P = mirrorProjectionX(perspective(1, 1.6, 0.5, 6000));
  const sun = new Float32Array([0.3, 0.8, -0.2]);
  const e = { _torch: { range: 14 } };
  const aura = { x: 0, y: 1, z: 0, range: 6, carried: true };

  const step = (feet, mode, everyLight = false) => {
    setPref('playerLightShadows', mode);
    const torch = playerTorchLight(e, feet, 0);
    const base = everyLight
      ? new Float32Array([5, 2, 1, 14, -5, 2, 1, 14])
      : new Float32Array([5, 2, 1, 14]);
    const lights = withPlayerLights(base, torch, aura);
    r.setPointLights(lights, new Float32Array([1, 0.8, 0.5]));
    if (everyLight) r.everyLightCasts();
    r.beginFrame(P, I, sun, WORLD_FRAME);
    r.drawMesh(room, I, null);
    r.drawBillboards([selfBatch], [1, 0, 0], [0, 1, 0]);
    r.drawScreenQuad({ id: 'ui' }, { x: 0, y: 0, w: 10, h: 10 });
    return {
      casterOf: [...r.shadows.casterOf.slice(0, 3)],
      stats: { ...r.shadows.stats },
      loCap: r.shadows._loCap,
    };
  };

  // Off mode: torch is -2, aura is -2
  step([0, 0, 0], 'off');
  const off = step([0, 0, 0], 'off');
  assert.equal(off.casterOf[0], -2);
  assert.equal(off.casterOf[1], -2);
  assert.equal(off.loCap, 0);

  // Medium mode (256^2): first everyLight frame crosses the door (DISC15 cut), next builds lo slot, still frame caches to 0 loFaces
  step([0, 0, 0], 'medium', true);
  const m1 = step([0, 0, 0], 'medium', true);
  assert.ok(m1.casterOf[0] >= SHADOW_POINT_CASTERS, 'medium: torch uses 256^2 lo slot');
  assert.equal(m1.casterOf[1], -2, 'non-player carried aura stays -2');
  assert.ok(m1.loCap >= 8);
  const m2 = step([0, 0, 0], 'medium', true);
  assert.equal(m2.stats.loFaces, 0, 'medium: still frame with no dynamics uses cached 256^2 map (0 faces redrawn)');

  // High mode (512^2): first frame crosses door back out, next moving frame uses moverDirect
  step([0, 0, 0], 'high');
  step([0, 0, 0], 'high');
  const hMove = step([2, 0, 0], 'high');
  assert.ok(hMove.casterOf[0] >= 0 && hMove.casterOf[0] < SHADOW_POINT_CASTERS, 'high: torch uses 512^2 slot');
  assert.equal(hMove.casterOf[1], -2, 'high: non-player carried aura stays -2');
  assert.equal(hMove.stats.moverFaces, 6, 'high: moving torch uses moverDirect');

  resetPrefs();
});

test('gfx plshadow console command toggles off / medium / high live', () => {
  resetPrefs();
  resetSettings();
  setValue('Enhancements', 'LypyL_GameConsole', true);
  assert.match(executeConsoleLine('gfx status'), /playerLightShadows=medium/);
  executeConsoleLine('gfx plshadow high');
  assert.equal(getPref('playerLightShadows'), 'high');
  executeConsoleLine('gfx plshadow off');
  assert.equal(getPref('playerLightShadows'), 'off');
  executeConsoleLine('gfx plshadow');
  assert.equal(getPref('playerLightShadows'), 'medium');
  resetPrefs();
  resetSettings();
});
