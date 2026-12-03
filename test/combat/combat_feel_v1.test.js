import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import '../../src/world/landView.js';
import '../../src/world/outdoors.js';
import '../../src/systems/featureLanes.js';
import { FEATURES, checkFeature, resolveControl } from '../../src/systems/features.js';
import { whereIs } from '../../src/ui/settings/settingsMap.js';
import { getPref, setPref } from '../../src/systems/uiPrefs.js';
import {
  COMBAT_FEEL_PRESETS,
  COMBAT_FEEL_PRESET_ROWS,
  combatFeelPresetNow,
} from '../../src/systems/combatFeelPresets.js';
import { WEAPONS } from '../../src/characters/weapons.js';
import { BLOODLESS_INDEX } from '../../src/combat/blood/bloodDecals.js';
import {
  combatFeelTier,
  combatHitstopTier,
  combatSparksOn,
  combatHitmarkerOn,
  combatAudioOn,
  combatDamageArcsOn,
  combatBackstabWhooshOn,
  combatLowHpPulseOn,
  combatKillstreakOn,
  combatSimScale,
  combatSlowFovDeg,
  stepCombatTime,
  resetCombatFeel,
  setCombatFeelOnline,
  triggerHitstop,
  triggerSlowMo,
  weaponFeelWeight,
  swingRollDeg,
  onPlayerMeleeSwing,
  onPlayerEnvHit,
  onPlayerDamagedFrom,
  onFoeBackstabSwing,
  drawCombatHitmarker,
  drawDirectionalDamage,
  HITSTOP_MAX_S,
  HITSTOP_SCALE,
  SLOWMO_COOLDOWN_S,
  _combatFeelDebugState,
} from '../../src/combat/combatFeel.js';
import { setModSetting } from '../../src/systems/modSettings.js';
import { _setTimeScaleForTest } from '../../src/systems/timeScale.js';
import { createBloodScreen } from '../../src/ui/bloodScreen.js';
import { foeHitFlash, markFoeCritFlash, HIT_CRIT_FLASH_S, HIT_FLASH_PEAK } from '../../src/systems/hitFlash.js';
import { resetTechniqueFx, stepTechniqueFx, techniqueHands, techniqueView } from '../../src/combat/technique/techniqueFx.js';
import { executeConsoleLine } from '../../src/systems/consoleCommands.js';

let prevFeel, prevHitstop;

beforeEach(() => {
  prevFeel = getPref('combatFeel');
  prevHitstop = getPref('combatHitstop');
  setPref('combatFeel', 'modern');
  setPref('combatHitstop', 'full');
  setCombatFeelOnline(false);
  _setTimeScaleForTest(1);
  resetCombatFeel();
  resetTechniqueFx();
});

afterEach(() => {
  setPref('combatFeel', prevFeel);
  setPref('combatHitstop', prevHitstop);
  setCombatFeelOnline(false);
  _setTimeScaleForTest(1);
  resetCombatFeel();
  resetTechniqueFx();
});

test('COMBAT-FEEL settings contract: registered in Combat -> Seeing & bleeding and valid FEATURES', () => {
  assert.equal(whereIs('preset:combat-feel')?.section?.id, 'aftermath');
  for (const [fid, prefKey, defVal] of [
    ['combat-feel', 'combatFeel', 'modern'],
    ['combat-sparks', 'combatSparks', true],
    ['combat-hitmarker', 'combatHitmarker', true],
    ['combat-audio', 'combatAudio', true],
    ['combat-hitstop', 'combatHitstop', 'full'],
    ['combat-damage-arcs', 'combatDamageArcs', true],
    ['combat-backstab-whoosh', 'combatBackstabWhoosh', true],
    ['combat-blood-lens', 'combatBloodLens', 'vermintide'],
    ['combat-lowhp-pulse', 'combatLowHpPulse', true],
    ['combat-killstreak', 'combatKillstreak', true],
  ]) {
    const loc = whereIs(`feat:${fid}`);
    assert.ok(loc, `feat:${fid} must exist in settingsMap`);
    assert.equal(loc.tab.id, 'combat');
    assert.equal(loc.section.id, 'aftermath');
    const entry = FEATURES.find((e) => e.id === fid);
    assert.ok(entry, `${fid} must exist in FEATURES`);
    assert.deepEqual(checkFeature(entry), []);
    assert.equal(getPref(prefKey), defVal);
  }
  setPref('combatFeel', 'off');
  assert.equal(combatFeelTier(), 'off');
  setPref('combatHitstop', 'hitstop');
  assert.equal(combatHitstopTier(), 'hitstop');
});

test('COMBAT-FEEL preset contract: Classic DFU / Subtle / Vermintide / Custom & runtime decoupling', () => {
  const saved = {};
  for (const id of COMBAT_FEEL_PRESET_ROWS) {
    const f = FEATURES.find((x) => x.id === id);
    const k = resolveControl(f)?.key;
    if (k) saved[k] = getPref(k);
  }
  const prevMouse = getPref('modernMouseCombat');
  try {
    const readRow = (id) => {
      const f = FEATURES.find((x) => x.id === id);
      const k = resolveControl(f)?.key;
      return k ? getPref(k) : undefined;
    };
    const applyPreset = (id) => {
      const p = COMBAT_FEEL_PRESETS.find((x) => x.id === id);
      assert.ok(p, `preset ${id} exists`);
      for (const rowId of COMBAT_FEEL_PRESET_ROWS) {
        const f = FEATURES.find((x) => x.id === rowId);
        const k = resolveControl(f)?.key;
        if (k) setPref(k, p.values[rowId]);
      }
      return p;
    };

    // Apply vermintide -> matches vermintide, leaves modernMouseCombat untouched
    setPref('modernMouseCombat', true);
    applyPreset('vermintide');
    assert.equal(combatFeelPresetNow(readRow)?.id, 'vermintide');
    assert.equal(getPref('modernMouseCombat'), true, 'preset never remaps mouse controls');

    // Tweak any single granular switch -> Custom (null)
    setPref('combatKillstreak', false);
    assert.equal(combatFeelPresetNow(readRow), null, 'modifying one toggle switches preset to Custom');

    // Apply subtle & classic
    applyPreset('subtle');
    assert.equal(combatFeelPresetNow(readRow)?.id, 'subtle');
    assert.equal(combatLowHpPulseOn(), false);
    assert.equal(combatKillstreakOn(), false);

    applyPreset('classic');
    assert.equal(combatFeelPresetNow(readRow)?.id, 'classic');
    assert.equal(combatSparksOn(), false);
    assert.equal(combatHitmarkerOn(), false);
    assert.equal(combatAudioOn(), false);
    assert.equal(combatDamageArcsOn(), false);
    assert.equal(combatBackstabWhooshOn(), false);
    assert.equal(combatLowHpPulseOn(), false);
    assert.equal(combatKillstreakOn(), false);

    // Runtime decoupling: sparks/hitmarker/audio work even when combatFeel='off' & combatHitstop='off'
    setPref('combatFeel', 'off');
    setPref('combatHitstop', 'off');
    setPref('combatSparks', true);
    setPref('combatHitmarker', true);
    setPref('combatAudio', true);
    setPref('combatDamageArcs', true);
    setPref('combatBackstabWhoosh', true);

    const fxCalls = [];
    const sounds = [];
    onPlayerMeleeSwing({
      hits: [{ damage: 22, critical: true, hitPos: [1, 1, 1], dist: 1.5 }],
      door: { fx: (r, at) => { fxCalls.push({ r, at }); return true; } },
      audio: { playOneShot: (c, v, p) => sounds.push({ c, v, p }) },
    });
    assert.equal(fxCalls.length, 1, 'sparks still fire with combatFeel=off');
    assert.equal(_combatFeelDebugState().hitmarker.active, true, 'hitmarker still fires with combatFeel=off');
    assert.ok(sounds.length >= 1, 'impact audio still plays with combatFeel=off');
    assert.equal(
      onPlayerDamagedFrom({ attackerPos: [-2, 0, 0], playerPos: [0, 0, 0], playerYaw: 0, damage: 20, maxHealth: 100 }),
      true,
      'damage arcs still work with combatHitstop=off',
    );
    assert.equal(
      onFoeBackstabSwing({ attackerPos: [0, 0, -2], playerPos: [0, 0, 0], playerYaw: 0, audio: { play3d: () => {} }, dist: 2 }),
      true,
      'backstab whoosh still works with combatHitstop=off',
    );
  } finally {
    for (const [k, v] of Object.entries(saved)) setPref(k, v);
    setPref('modernMouseCombat', prevMouse);
  }
});

test('Stage 1: weapon weight classes and directional swing roll clamping (<= 2.2 deg)', () => {
  assert.equal(weaponFeelWeight({ templateIndex: WEAPONS.Dagger }), 0.72);
  assert.equal(weaponFeelWeight({ templateIndex: WEAPONS.Longsword }), 1.0);
  assert.equal(weaponFeelWeight({ templateIndex: WEAPONS.Warhammer }), 1.35);

  for (const s of ['StrikeLeft', 'StrikeRight', 'StrikeDownLeft', 'StrikeDownRight', 'StrikeDown', 'StrikeUp']) {
    for (const w of [0.72, 1.0, 1.35]) {
      const r = swingRollDeg(s, w);
      assert.ok(Math.abs(r) <= 2.2, `roll ${r} exceeds 2.2 deg`);
    }
  }
  assert.ok(swingRollDeg('StrikeLeft', 1) < 0);
  assert.ok(swingRollDeg('StrikeRight', 1) > 0);
});

test('Stage 1: cleave aggregation fires 1 impulse + N sparks + Diverse/WeaponWidget compatibility', () => {
  const fxCalls = [];
  const sounds = [];
  const door = { fx: (recipe, at) => { fxCalls.push({ recipe, at }); return true; } };
  const audio = { playOneShot: (clip, vol, pitch) => sounds.push({ clip, vol, pitch }) };

  onPlayerMeleeSwing({
    hits: [
      { damage: 15, hitPos: [1, 1, 1], dist: 1.5 },
      { damage: 22, critical: true, hitPos: [2, 1, 1], dist: 1.7 },
      { damage: 18, kill: true, hitPos: [1.5, 1, 2], dist: 1.8 },
    ],
    weapon: { templateIndex: WEAPONS.Claymore },
    swingState: 'StrikeLeft',
    door,
    audio,
  });

  stepTechniqueFx(1 / 60);
  assert.equal(fxCalls.length, 3, 'sparks spawned for all 3 cleaved targets');
  assert.ok(techniqueView().pitch !== 0 || techniqueHands().y > 0, 'camera/hand springs kicked');

  // Weapon Widget Recoil ON attenuates hand dip to 0.55x and suppresses duplicate env wall clang
  setModSetting('weapon-widget', 'Enabled', true);
  setModSetting('weapon-widget', 'Modules.Recoil', true);
  setModSetting('weapon-widget', 'Recoil.DetectEnvironment', true);
  setModSetting('weapon-widget', 'Recoil.PlayEnvironmentMissEffects', true);
  resetTechniqueFx();
  sounds.length = 0;
  fxCalls.length = 0;
  onPlayerEnvHit({ hitPos: [0, 1, 2], dir: [0, 0, 1], door, audio });
  assert.equal(fxCalls.length, 1, 'wallSpark still spawned');
  assert.equal(fxCalls[0].recipe, 'wallSpark');
  assert.equal(sounds.length, 0, 'no duplicate wall clang when WW env miss audio is active');
});

test('Stage 1: peripheral blood spatterEdge stays strictly outside center reticle', () => {
  const bs = createBloodScreen();
  const n = bs.spatterEdge(0.9, null);
  assert.equal(n, 4);
  for (const d of bs._drops()) {
    const inCenterX = d.x > 0.18 && d.x < 0.82;
    const inCenterY = d.y > 0.16 && d.y < 0.83;
    assert.ok(!(inCenterX && inCenterY), `drop (${d.x}, ${d.y}) intruded into center reticle`);
  }
  assert.equal(BLOODLESS_INDEX, 2);
});

test('Stage 1: white-gold crit flash (>1.0) fades seamlessly into normal red hitFlash', () => {
  const f = { entity: { health: 50 } };
  assert.equal(foeHitFlash(f, 1.0), 0);
  f.entity.health = 20;
  markFoeCritFlash(f, 1.02);
  const peak = foeHitFlash(f, 1.02);
  assert.ok(peak > 1.0 && peak <= 1.85, `expected crit flash > 1.0, got ${peak}`);
  const after = foeHitFlash(f, 1.02 + HIT_CRIT_FLASH_S + 0.005);
  assert.ok(after > 0 && after <= HIT_FLASH_PEAK, `expected fallback to red flash, got ${after}`);
});

test('Stage 2: hitstop, slow-mo cooldown, safety rails (paused, online, timeScale != 1)', () => {
  assert.equal(combatSimScale(), 1);
  triggerHitstop(0.2); // capped at HITSTOP_MAX_S (0.065)
  assert.equal(combatSimScale(), HITSTOP_SCALE);
  stepCombatTime(HITSTOP_MAX_S + 0.01);
  assert.equal(combatSimScale(), 1, 'hitstop expires cleanly');

  assert.equal(triggerSlowMo({ durationS: 0.3, scale: 0.28 }), true);
  assert.ok(combatSimScale() < 0.35);
  assert.equal(triggerSlowMo({ durationS: 0.3, scale: 0.28 }), false, 'cooldown blocks immediate re-trigger');
  stepCombatTime(0.15);
  assert.ok(combatSlowFovDeg() < 0, 'slow-mo applies subtle FOV zoom');
  for (let i = 0; i < 4; i++) stepCombatTime(0.1);
  assert.equal(combatSimScale(), 1, 'slow-mo eases back to 1.0');

  // Safety rails: paused, online, timeScale != 1
  triggerHitstop(0.05);
  stepCombatTime(0.01, { paused: true });
  assert.equal(combatSimScale(), 1, 'pause clears hitstop immediately');

  setCombatFeelOnline(true);
  assert.equal(triggerHitstop(0.05), false, 'disabled online');
  setCombatFeelOnline(false);

  _setTimeScaleForTest(60);
  assert.equal(triggerHitstop(0.05), false, 'disabled during Travel Options acceleration');
  _setTimeScaleForTest(1);

  for (let i = 0; i < Math.ceil((SLOWMO_COOLDOWN_S + 0.1) / 0.1); i++) stepCombatTime(0.1);
  assert.equal(triggerSlowMo({ durationS: 0.25, scale: 0.3 }), true, 'slow-mo available after cooldown');
});

test('Stage 2: directional damage arcs, HUD quads (0-error draw), and backstab whoosh behind FOV', () => {
  const draws = [];
  const fakeRenderer = { drawScreenQuad: (...args) => draws.push(args) };
  const fakeCanvas = { width: 1280, height: 720 };

  onPlayerDamagedFrom({ attackerPos: [-2, 0, 0], playerPos: [0, 0, 0], playerYaw: 0, damage: 20, maxHealth: 100 });
  assert.equal(drawDirectionalDamage(fakeRenderer, fakeCanvas), 1);

  onPlayerMeleeSwing({ hits: [{ damage: 25, kill: true, hitPos: [0, 1, 2], dist: 1.5 }], door: null, audio: null });
  assert.equal(drawCombatHitmarker(fakeRenderer, fakeCanvas, { cursorActive: false }), true);
  assert.equal(drawCombatHitmarker(fakeRenderer, fakeCanvas, { cursorActive: true }), false);
  assert.ok(draws.length >= 5);

  const audio3d = [];
  const audio = { play3d: (clip, pos, vol, opts) => audio3d.push({ clip, pos, vol, opts }) };
  // Front swing does NOT trigger rear whoosh
  assert.equal(onFoeBackstabSwing({ attackerPos: [0, 0, 2], playerPos: [0, 0, 0], playerYaw: 0, audio, dist: 2 }), false);
  // Rear swing within 4m triggers rear whoosh
  assert.equal(onFoeBackstabSwing({ attackerPos: [0, 0, -2], playerPos: [0, 0, 0], playerYaw: 0, audio, dist: 2 }), true);
  assert.equal(audio3d.length, 1);
});

test('QA console commands: combat_feel, combat_hitstop, combat_test', () => {
  assert.match(executeConsoleLine('combat_feel subtle'), /combatFeel -> subtle/);
  assert.equal(combatFeelTier(), 'subtle');
  assert.match(executeConsoleLine('combat_hitstop hitstop'), /combatHitstop -> hitstop/);
  assert.equal(combatHitstopTier(), 'hitstop');
  assert.match(executeConsoleLine('combat_feel status'), /combatFeel=subtle combatHitstop=hitstop/);
  assert.match(executeConsoleLine('combat_test crit'), /Triggered demo: critical hit/);
  assert.match(executeConsoleLine('combat_test reset'), /Combat feel state reset/);
  const st = _combatFeelDebugState();
  assert.equal(st.hitmarker.active, false);
});
