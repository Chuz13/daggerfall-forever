import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../../src/world/landView.js';
import '../../src/world/outdoors.js';
import '../../src/systems/featureLanes.js';
import { FEATURES, checkFeature } from '../../src/systems/features.js';
import { whereIs } from '../../src/ui/settings/settingsMap.js';
import { getPref, setPref, _resetForTests as resetPrefs } from '../../src/systems/uiPrefs.js';
import {
  EL_MESH_FS,
  EL_TERRAIN_FS,
  EL_CHAR_FS,
  EL_BB_FS,
  EL_DECAL_FS,
  EL_FAR_RING_FS,
  coloredAoOn,
  characterShadingOn,
  atmosphericFogMode,
  foliageBacklightOn,
} from '../../src/render/enhancedLighting.js';
import { GAME_GRASS_VS, GAME_GRASS_FS } from '../../src/render/labGrass.js';
import { waterSurfaceFs, waterCausticsOn } from '../../src/render/waterSurface.js';
import { CLOUD_SHADOW_GLSL } from '../../src/render/cloudShadow.js';
import { airPassPrograms } from '../../src/render/airPass.js';
import { executeConsoleLine } from '../../src/systems/consoleCommands.js';
import { setValue, _resetForTests as resetSettings } from '../../src/systems/settings/settings.js';

const STAGE1_IDS = [
  ['colored-ao', 'graphics', 'light', 'coloredAo', true],
  ['character-shading', 'graphics', 'light', 'characterShading', true],
  ['atmospheric-fog', 'graphics', 'sky', 'atmosphericFog', 'full'],
  ['water-caustics', 'graphics', 'sky', 'waterCaustics', true],
  ['foliage-backlight', 'graphics', 'plants', 'foliageBacklight', true],
];

test('Stage 1 FEATURES entries are valid, mapped to Graphics, and default ON', () => {
  resetPrefs();
  for (const [id, tabId, secId, prefKey, initial] of STAGE1_IDS) {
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

test('Stage 1 runtime switches respond to setPref, URL kill-doors, and Classic skin isolation', () => {
  resetPrefs();
  assert.equal(coloredAoOn(''), true);
  assert.equal(characterShadingOn(''), true);
  assert.equal(atmosphericFogMode(''), 'full');
  assert.equal(waterCausticsOn(''), true);
  assert.equal(foliageBacklightOn(''), true);

  assert.equal(coloredAoOn('?coloredao=off'), false);
  assert.equal(characterShadingOn('?charshade=off'), false);
  assert.equal(atmosphericFogMode('?atmofog=sun'), 'sun');
  assert.equal(atmosphericFogMode('?atmofog=off'), 'off');
  assert.equal(waterCausticsOn('?caustics=off'), false);
  assert.equal(foliageBacklightOn('?foliagebacklight=off'), false);

  setPref('coloredAo', false);
  setPref('characterShading', false);
  setPref('atmosphericFog', 'sun');
  setPref('waterCaustics', false);
  setPref('foliageBacklight', false);
  assert.equal(coloredAoOn(''), false);
  assert.equal(characterShadingOn(''), false);
  assert.equal(atmosphericFogMode(''), 'sun');
  assert.equal(waterCausticsOn(''), false);
  assert.equal(foliageBacklightOn(''), false);

  setPref('coloredAo', true);
  assert.equal(coloredAoOn('?skin=classic'), false);
  assert.equal(atmosphericFogMode('?skin=classic'), 'off');
  resetPrefs();
});

test('Stage 1 GLSL hooks are present across world, grass, water, far ring, and resolve shaders', () => {
  assert.match(EL_MESH_FS, /waterCausticAt\(/);
  assert.match(EL_TERRAIN_FS, /waterCausticAt\(/);
  assert.match(EL_CHAR_FS, /uCharShade/);
  assert.match(EL_CHAR_FS, /uTrilight/);
  assert.equal(EL_CHAR_FS.split('in vec3 vNormal;').length - 1, 1, 'skinFaceFs contract: one in vec3 vNormal;');
  assert.equal(EL_CHAR_FS.split('void main() {').length - 1, 1, 'skinFaceFs contract: one void main() {');
  assert.match(EL_BB_FS, /uFoliageBacklight/);
  assert.match(EL_FAR_RING_FS, /uSunFogDir/);
  assert.match(GAME_GRASS_VS, /uBacklight/);
  assert.match(GAME_GRASS_FS, /vBacklight/);
  assert.match(waterSurfaceFs(CLOUD_SHADOW_GLSL), /waterCausticAt\(/);
  const progs = airPassPrograms({ vs: { mesh: 'void main(){}', bb: 'void main(){}' } }, false);
  assert.ok(progs.some(([, fs]) => /multiBounceAO\(/.test(fs) && /uAOColor/.test(fs)));
});

test('gfx console command toggles all 5 Stage 1 prefs live', () => {
  resetPrefs();
  resetSettings();
  setValue('Enhancements', 'LypyL_GameConsole', true);
  assert.match(executeConsoleLine('gfx status'), /coloredAo=on.*atmosphericFog=full/);
  executeConsoleLine('gfx all off');
  assert.equal(getPref('coloredAo'), false);
  assert.equal(getPref('characterShading'), false);
  assert.equal(getPref('atmosphericFog'), 'off');
  assert.equal(getPref('waterCaustics'), false);
  assert.equal(getPref('foliageBacklight'), false);
  executeConsoleLine('gfx fog sun');
  assert.equal(getPref('atmosphericFog'), 'sun');
  executeConsoleLine('gfx all on');
  assert.equal(getPref('coloredAo'), true);
  assert.equal(getPref('atmosphericFog'), 'full');
  resetPrefs();
  resetSettings();
});

test('Stage 1 shaders have zero duplicate uniform declarations', () => {
  const airProgs = airPassPrograms({ vs: { mesh: 'void main(){}', bb: 'void main(){}' } }, false);
  const shaders = [
    ['EL_MESH_FS', EL_MESH_FS],
    ['EL_TERRAIN_FS', EL_TERRAIN_FS],
    ['EL_CHAR_FS', EL_CHAR_FS],
    ['EL_BB_FS', EL_BB_FS],
    ['EL_DECAL_FS', EL_DECAL_FS],
    ['EL_FAR_RING_FS', EL_FAR_RING_FS],
    ['GAME_GRASS_VS', GAME_GRASS_VS],
    ['GAME_GRASS_FS', GAME_GRASS_FS],
    ['waterSurfaceFs', waterSurfaceFs(CLOUD_SHADOW_GLSL)],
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
