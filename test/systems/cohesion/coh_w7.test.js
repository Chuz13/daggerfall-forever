// COH-W7a: 2D replacement icon precedence, Windfall windAudio ducking & soundscape silence latch.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { modelIconUrl } from '../../../src/ui/item/itemIconUrl.js';
import { setPlayerReplacements } from '../../../src/systems/textureReplacement.js';
import { inventoryItemImage } from '../../../src/systems/item/itemTemplates.js';
import { readFileSync } from 'node:fs';
import { setPref, getPref } from '../../../src/systems/uiPrefs.js';
import {
  createWindAudio,
  setWindfallAudioActive,
  isWindfallAudioActive,
  WIND_GAIN_MAX,
} from '../../../src/systems/wind/windAudio.js';
import { createWindfallHost } from '../../../src/scenes/windfallHost.js';
import { createSoundscapeHost } from '../../../src/scenes/soundscapeHost.js';
import { GRAPHICS_PRESETS, PRESET_ROWS, presetNow } from '../../../src/systems/graphicsPresets.js';
import { FEATURES, resolveControl } from '../../../src/systems/features.js';
import { _resetForTests as resetPrefs } from '../../../src/systems/uiPrefs.js';
import { _resetForTests as resetSettings } from '../../../src/systems/settings/settings.js';
import { applyGraphicsPreset, tileStates } from '../../../src/ui/enhanced/enhancedMenu.js';
import '../../../src/world/landView.js';
import '../../../src/world/outdoors.js';
import '../../../src/systems/featureLanes.js';

test('COH-W7a: modelIconUrl yields to 2D player texture replacements (dye or null)', () => {
  const prevIcons = getPref('mwItemIcons');
  const prevSkin = getPref('uiSkin');
  try {
    setPref('uiSkin', 'enhanced');
    setPref('mwItemIcons', '3d-all');
    const item = {
      group: 'Weapons',
      templateIndex: 120,
      worldTextureArchive: 234,
      worldTextureRecord: 5,
      material: 1,
    };
    const img = inventoryItemImage(item);
    assert.ok(img, 'weapon must resolve inventoryItemImage');

    // Verify source contract in itemIconUrl.js checks playerReplacementCount + hasPlayerReplacement before armMod.itemIcon
    const src = readFileSync(new URL('../../../src/ui/item/itemIconUrl.js', import.meta.url), 'utf8');
    const repIdx = src.indexOf('playerReplacementCount() > 0');
    const hasIdx = src.indexOf('hasPlayerReplacement(');
    const armIdx = src.indexOf('armMod.itemIcon(');
    assert.ok(repIdx > 0 && hasIdx > repIdx && armIdx > hasIdx, '2D replacement check must precede armMod.itemIcon');

    // Verify all 3 UI callers pass identity as 4th argument
    for (const rel of [
      '../../../src/ui/enhanced/enhancedHotbar.js',
      '../../../src/ui/enhanced/enhancedHud.js',
      '../../../src/ui/enhanced/enhancedInventory.js',
    ]) {
      const uiSrc = readFileSync(new URL(rel, import.meta.url), 'utf8');
      assert.match(uiSrc, /modelIconUrl(?:Of)?\([^\n]*fpArm,\s*(?:entity|liveEntity|deps\.entity)/, `${rel} must pass identity`);
    }

    // Without Morrowind data attached in Node, modelIconUrl safely returns null
    setPlayerReplacements([
      { archive: img.archive, record: img.record, frame: 0, dye: null, load: async () => new Uint8Array() },
    ]);
    let armCalled = 0;
    assert.equal(modelIconUrl(item, 64, { itemIcon() { armCalled++; return null; } }), null);
    assert.equal(armCalled, 0);
  } finally {
    setPlayerReplacements([]);
    setPref('mwItemIcons', prevIcons);
    setPref('uiSkin', prevSkin);
  }
});

test('COH-W7a: windAudio smoothly ducks while Windfall audio is active and windfallHost resets flag', () => {
  const prevActive = isWindfallAudioActive();
  const fakeLoop = {
    volume: 0,
    stopped: false,
    setVolume(v) { this.volume = v; },
    setPitch() {},
    stop() { this.stopped = true; },
  };
  const fakeEngine = {
    registerSamples() { return true; },
    loop() { return fakeLoop; },
    source() {
      return {
        volume: 0,
        pitch: 1,
        loop: false,
        playing: false,
        play() {},
        stop() {},
        setPos() {},
        setPan() {},
        dispose() {},
      };
    },
    load() {},
    dispose() {},
  };

  try {
    setWindfallAudioActive(false);
    const wa = createWindAudio(fakeEngine);
    const wd = { on: true, strength01: 0.9, gust: 1.0 };

    // Ramp up without Windfall
    for (let i = 0; i < 4; i++) wa.update(wd, 1.0, true);
    assert.ok(wa.gain > 0.1 && wa.gain <= WIND_GAIN_MAX);
    const beforeDuck = wa.gain;

    // Activate Windfall -> gain slews down smoothly (not instant 0 in 0.5s)
    setWindfallAudioActive(true);
    wa.update(wd, 0.5, true);
    assert.ok(wa.gain < beforeDuck && wa.gain > 0, 'windAudio must slew down smoothly instead of snapping');

    for (let i = 0; i < 10; i++) wa.update(wd, 0.5, true);
    assert.equal(wa.gain, 0);
    assert.equal(fakeLoop.stopped, true);

    // Verify windfallHost manages flag outdoors vs indoors and on dispose
    const wfHost = createWindfallHost({ enhanced: true, engine: fakeEngine, picture: async () => null });
    wfHost.frame({ dt: 0.1, outside: true, weather: 'sunny', minutes: 720, climate: 0, mapPixel: { x: 10, y: 10 }, feet: [0, 0, 0] });
    assert.equal(isWindfallAudioActive(), true);
    wfHost.frame({ dt: 0.1, outside: false, weather: 'sunny', minutes: 720, climate: 0, mapPixel: { x: 10, y: 10 }, feet: [0, 0, 0] });
    assert.equal(isWindfallAudioActive(), false);
    wfHost.frame({ dt: 0.1, outside: true, weather: 'sunny', minutes: 720, climate: 0, mapPixel: { x: 10, y: 10 }, feet: [0, 0, 0] });
    assert.equal(isWindfallAudioActive(), true);
    wfHost.dispose();
    assert.equal(isWindfallAudioActive(), false);
  } finally {
    setWindfallAudioActive(prevActive);
  }
});

test('COH-W7a: soundscapeHost edge-latches SEA_SCORE_SILENCE fadeOut calls', () => {
  const prevSkin = getPref('uiSkin');
  const prevSounds = getPref('soundEnhancements');
  try {
    setPref('uiSkin', 'enhanced');
    setPref('soundEnhancements', true);
    let fadeCalls = 0;
    const state = {
      aboard: true,
      boat: { GameObject: { position: [0, 0, 0] } },
      helm: { way: 0 },
      weather: 'sunny',
      fight: false,
      port: true, // near port triggers SEA_SCORE_SILENCE when calm/anchored
    };
    const music = {
      current: 'some-track',
      registerSong() {},
      playSong(name) { music.current = name; },
      fadeOut() { fadeCalls++; /* intentionally leave music.current non-null during fade */ },
    };
    const audio = {
      listenerPose: () => ({ pos: [0, 2, 0], fwd: [0, 0, 1] }),
      has: () => false,
      play() {},
      loop() { return null; },
      fadeFar() {},
    };
    const host = createSoundscapeHost({
      audio,
      music,
      boat: () => state.boat,
      aboard: () => state.aboard,
      csa: {
        helmPanelState: () => state.helm,
        IsNearPort: () => state.port,
      },
      fight: () => state.fight,
      pixel: () => ({ x: 50, y: 50 }),
      seaPixel: () => true,
      dw: null,
      inTown: () => false,
      townAt: () => null,
      doors: [],
      doorAt: () => null,
    });

    // Enter sailing near port -> wait past seaScore delay if any and call scoreFrame repeatedly
    const now0 = Date.now();
    for (let i = 0; i < 6; i++) {
      host.frame(0.1, { wd: { on: false }, weather: state.weather, minute: 720, climate: 0, winter: false, paused: false });
      host.scoreFrame(now0 + i * 2000);
    }
    const afterFirstSilence = fadeCalls;
    assert.ok(afterFirstSilence <= 1, `fadeOut must be edge-latched (got ${afterFirstSilence})`);

    // Leave boat -> resets latch
    state.aboard = false;
    state.boat = null;
    host.frame(0.1, { wd: { on: false }, weather: 'sunny', minute: 720, climate: 0, winter: false, paused: false });
    host.scoreFrame(now0 + 20000);
    assert.ok(fadeCalls <= 2);
  } finally {
    setPref('uiSkin', prevSkin);
    setPref('soundEnhancements', prevSounds);
  }
});

test('COH-W7b: graphics presets Option 3A toggle 8 GPU-heavy Stage 1-4 rows and keep taste rows independent', () => {
  const valueOf = (id) => {
    const f = FEATURES.find((x) => x.id === id);
    const c = resolveControl(f);
    const st = tileStates(f);
    return c.tiers ? c.tiers[st.at][0] : Boolean(st.at);
  };
  resetPrefs();
  resetSettings();
  try {
    globalThis.location = { search: '' };
    assert.equal(PRESET_ROWS.length, 15);
    assert.equal(presetNow(valueOf, getPref)?.id, 'high');

    // Customize taste rows — presets must never overwrite them
    setPref('filmicGrading', false);
    setPref('characterShading', false);

    const low = GRAPHICS_PRESETS.find((p) => p.id === 'low');
    const high = GRAPHICS_PRESETS.find((p) => p.id === 'high');
    const ultra = GRAPHICS_PRESETS.find((p) => p.id === 'ultra');

    applyGraphicsPreset(low);
    assert.equal(getPref('playerLightShadows'), 'off');
    assert.equal(getPref('dualKawaseBloom'), false);
    assert.equal(getPref('sunContactShadows'), false);
    assert.equal(getPref('surfaceDetail'), false);
    assert.equal(getPref('coloredAo'), false);
    assert.equal(getPref('atmosphericFog'), 'off');
    assert.equal(getPref('waterCaustics'), false);
    assert.equal(getPref('foliageBacklight'), false);
    assert.equal(getPref('filmicGrading'), false, 'taste row must stay untouched');
    assert.equal(getPref('characterShading'), false, 'taste row must stay untouched');

    applyGraphicsPreset(ultra);
    assert.equal(getPref('playerLightShadows'), 'high');
    assert.equal(getPref('sunContactShadows'), true);
    assert.equal(getPref('atmosphericFog'), 'full');
    assert.equal(getPref('waterCaustics'), true);
    assert.equal(getPref('foliageBacklight'), true);

    applyGraphicsPreset(high);
    assert.equal(getPref('playerLightShadows'), 'medium');
    assert.equal(getPref('sunContactShadows'), false);
    assert.equal(getPref('atmosphericFog'), 'full');
    assert.equal(getPref('surfaceDetail'), true);
    assert.equal(presetNow(valueOf, getPref)?.id, 'high');
  } finally {
    delete globalThis.location;
    resetPrefs();
    resetSettings();
  }
});

test('COH-W7c: featureDependencyHint, updated settings copy, and lazy-skipped online hosts', async () => {
  const { featureDependencyHint } = await import('../../../src/ui/enhanced/enhancedMenu.js');
  const { INSTEAD } = await import('../../../src/ui/settings/settingsCopy.js');

  resetPrefs();
  try {
    setPref('skin', 'enhanced');
    setPref('enhancedLighting', false);
    assert.ok(featureDependencyHint(FEATURES.find((f) => f.id === 'dual-kawase-bloom')));
    setPref('enhancedLighting', true);
    assert.equal(featureDependencyHint(FEATURES.find((f) => f.id === 'dual-kawase-bloom')), null);

    setPref('enhancedAI', false);
    assert.ok(featureDependencyHint(FEATURES.find((f) => f.id === 'enemy-infighting')));
    setPref('enhancedAI', true);
    assert.equal(featureDependencyHint(FEATURES.find((f) => f.id === 'enemy-infighting')), null);

    setPref('skin', 'classic');
    assert.ok(featureDependencyHint(FEATURES.find((f) => f.id === 'dual-kawase-bloom')));

    assert.match(INSTEAD['Enhancements/EnhancedCombatAI'], /Enhanced AI/);
    assert.match(INSTEAD['Enhancements/EnhancedCombatAI'], /^[\x20-\x7E]+$/);

    const menuSrc = readFileSync(new URL('../../../src/ui/enhanced/enhancedMenu.js', import.meta.url), 'utf8');
    assert.ok(
      menuSrc.includes('foldedSearch.push(...itemNodes(item, { ...ctx, pause: false, any: true }));'),
      'paintOptionsBody must pass pause: false, any: true for foldedSearch so Pause -> Settings search shows stored/unavailable keys'
    );

    const worldSrc = readFileSync(new URL('../../../src/scenes/world.js', import.meta.url), 'utf8');
    assert.ok(worldSrc.includes("arenaOnline = params.has('online') ? createArenaOnline("));
    assert.ok(worldSrc.includes("partyPing = params.has('online') ? createWorldPartyPing("));
    assert.ok(worldSrc.includes("const mentorHost = params.has('online') ? createMentorHost("));
    assert.ok(worldSrc.includes("const newEra = params.has('online') ? createNewEraHost("));
  } finally {
    resetPrefs();
  }
});
