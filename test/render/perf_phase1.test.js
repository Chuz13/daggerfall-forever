import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  EL_MESH_FS,
  EL_TERRAIN_FS,
  EL_CHAR_FS,
  EL_BB_FS,
} from '../../src/render/enhancedLighting.js';
import { snowTerrainFs } from '../../src/render/snowfallGlsl.js';
import { airPassPrograms } from '../../src/render/airPass.js';
import { waterSurfaceFs } from '../../src/render/waterSurface.js';
import { CHAR_SKIN_VS } from '../../src/render/renderer.js';
import { onlineForcedSetting } from '../../src/systems/online/onlineLane.js';
import { audio } from '../../src/systems/audio.js';

function fakeAudioContext(sampleRate = 44100) {
  let bufId = 0;
  const node = () => ({ connect(d) { return d; }, disconnect() {}, gain: { value: 1 } });
  return {
    sampleRate,
    state: 'running',
    destination: { maxChannelCount: 2 },
    listener: { positionX: {}, positionY: {}, positionZ: {}, forwardX: {}, forwardY: {}, forwardZ: {}, upX: {}, upY: {}, upZ: {} },
    createGain: node,
    createDynamicsCompressor: node,
    createBiquadFilter: () => ({ ...node(), type: 'lowpass', frequency: { value: 0 } }),
    createConvolver: () => ({ ...node(), normalize: false, buffer: null }),
    createBuffer: (ch, len, sr) => ({ id: ++bufId, numberOfChannels: ch, length: len, sampleRate: sr, getChannelData: () => new Float32Array(len) }),
  };
}

test('Phase 1: AudioEngine.setReverb caches string preset impulse per AudioContext and leaves _reverbBuffers null', () => {
  const ctx1 = fakeAudioContext(44100);
  const a = new audio.constructor();
  a.ctx = ctx1;
  a._reverbIn = { connect() {}, disconnect() {} };
  a._listenerIn = { connect() {} };
  a._master = { gain: { value: 1 } };

  assert.equal(a.setReverb('Cave'), true);
  const buf1 = a._reverb.conv.buffer;
  assert.ok(buf1);
  assert.equal(a.setReverb(null), true);
  assert.equal(a.setReverb('Cave'), true);
  assert.equal(a._reverb.conv.buffer, buf1, 'same AudioContext reuses Cave impulse buffer');
  assert.equal(a._reverbBuffers, null, '_reverbBuffers remains untouched');

  const ctx2 = fakeAudioContext(48000);
  a.ctx = ctx2;
  assert.equal(a.setReverb('Cave'), true);
  assert.notEqual(a._reverb.conv.buffer, buf1, 'new AudioContext builds its own impulse buffer');
});

test('Phase 1: onlineForcedSetting returns identical answers without allocating for unforced sections', () => {
  assert.equal(onlineForcedSetting('Controls', 'AllowMagicRepairs', '?online'), 'True');
  assert.equal(onlineForcedSetting('Controls', 'AllowMagicRepairs', ''), undefined);
  assert.equal(onlineForcedSetting('Video', 'TargetFrameRate', '?online'), undefined);
  assert.equal(onlineForcedSetting('Enhancements', 'LoiterLimitInHours', '?online'), undefined);
});

test('Phase 1: shader guards and zero duplicate uniforms', () => {
  const snowFs = snowTerrainFs(EL_TERRAIN_FS);
  assert.ok(EL_MESH_FS.includes('if (fade > 0.001)'));
  assert.ok(EL_TERRAIN_FS.includes('if (fade > 0.001)'));
  assert.ok(EL_CHAR_FS.includes('if (fade > 0.001)'));
  assert.ok(EL_BB_FS.includes('sunLit += sunLit *'));
  assert.ok(!EL_CHAR_FS.includes('pow(1.0 - clamp(dot(n, V), 0.0, 1.0), 3.0)'));
  assert.ok(!EL_CHAR_FS.includes('pow(max(dot(n, H), 0.0), 28.0)'));
  assert.ok(CHAR_SKIN_VS.includes('if (w == 0.0) continue;'));

  const progs = airPassPrograms({ vs: { mesh: 'void main(){}', bb: 'void main(){}' } }, false);
  const box = progs.find(([, fs]) => fs.includes('aoAxis'));
  assert.ok(box && box[1].includes('if (d0 >= 0.99999) { outColor = vec4(1.0); return; }'));

  const waterFs = waterSurfaceFs('');
  assert.ok(waterFs.includes('dot(L, L) >= r * r'));
  assert.ok(waterFs.includes('vdepth > 0.06 && vdepth < 18.0 && dist < 140.0'));

  const uniformRe = /^\s*uniform\s+(?:(?:highp|mediump|lowp)\s+)?\w+\s+(\w+)\s*(?:\[[^\]]*\])?\s*;/gm;
  for (const [name, src] of [
    ['EL_MESH_FS', EL_MESH_FS],
    ['EL_TERRAIN_FS', EL_TERRAIN_FS],
    ['snowTerrainFs', snowFs],
    ['EL_CHAR_FS', EL_CHAR_FS],
    ['EL_BB_FS', EL_BB_FS],
    ['WATER_FS', waterFs],
  ]) {
    const seen = new Set();
    for (const m of src.matchAll(uniformRe)) {
      assert.ok(!seen.has(m[1]), `duplicate uniform ${m[1]} in ${name}`);
      seen.add(m[1]);
    }
  }
});
