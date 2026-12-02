import '../modsOff.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FEATURES } from '../../src/systems/features.js';
import { whereIs } from '../../src/ui/settings/settingsMap.js';
import { getPref, setPref } from '../../src/systems/uiPrefs.js';
import { playerBloodScreen } from '../../src/ui/bloodScreen.js';
import { BLOODLESS_INDEX } from '../../src/combat/blood/bloodDecals.js';
import {
  combatBloodLensTier,
  onPlayerMeleeSwing,
  drawLowHealthVignette,
  stepCombatTime,
  resetCombatFeel,
  _combatFeelDebugState,
} from '../../src/combat/combatFeel.js';
import {
  stepActiveBlock,
  resolveIncomingBlock,
  isRiposteReady,
  classicAttackGlint,
  combatParryGlintMode,
  combatParryGlintOn,
  resolveFoeTelegraphGlint,
  drawParryIcons,
  resetActiveBlock,
} from '../../src/combat/activeBlock.js';
import { lookAt, perspective, mirrorProjectionX } from '../../src/world/mat4.js';
import { executeConsoleLine } from '../../src/systems/consoleCommands.js';

test('Stage 4 setting feat:combat-blood-lens contract', () => {
  const row = FEATURES.find((f) => f.id === 'combat-blood-lens');
  assert.ok(row, 'feat:combat-blood-lens in FEATURES');
  assert.equal(row.control.key, 'combatBloodLens');
  assert.equal(row.control.initial, 'vermintide');
  assert.equal(row.control.classic, 'off');
  const loc = whereIs('feat:combat-blood-lens');
  assert.equal(loc.tab.id, 'combat');
});

test('Directional blood lens keeps center reticle clear & skips bloodless foes', () => {
  const prevLens = getPref('combatBloodLens');
  const prevFeel = getPref('combatFeel');
  const prevBlood = getPref('bloodScreen');
  setPref('combatBloodLens', 'vermintide');
  setPref('combatFeel', 'modern');
  setPref('bloodScreen', true);
  playerBloodScreen.clear();
  try {
    playerBloodScreen.spatterFromArc('left', 0.9, null);
    playerBloodScreen.spatterFromArc('right', 0.9, null);
    playerBloodScreen.spatterFromArc('bottom', 0.9, null);
    const drops = playerBloodScreen._drops();
    assert.ok(drops.length >= 3, 'directional drops spawned');
    for (const d of drops) {
      const inCenter = d.x > 0.18 && d.x < 0.82 && d.y > 0.16 && d.y < 0.82;
      assert.equal(inCenter, false, `droplet (${d.x.toFixed(2)}, ${d.y.toFixed(2)}) must not block crosshair`);
    }

    // Bloodless enemy produces 0 droplets
    playerBloodScreen.clear();
    onPlayerMeleeSwing({
      hits: [{ damage: 25, kill: true, bloodIndex: BLOODLESS_INDEX, dist: 1.5, hitPos: [0, 1, 1] }],
      swingState: 'StrikeRight',
    });
    assert.equal(playerBloodScreen.count, 0, 'bloodless foe never spatters camera');
  } finally {
    playerBloodScreen.clear();
    setPref('combatBloodLens', prevLens);
    setPref('combatFeel', prevFeel);
    setPref('bloodScreen', prevBlood);
  }
});

test('Parry arms Riposte window -> next hit consumes it & triggers parryBurst', () => {
  const prevBlock = getPref('activeBlock');
  const prevFeel = getPref('combatFeel');
  setPref('activeBlock', true);
  setPref('combatFeel', 'modern');
  resetActiveBlock();
  resetCombatFeel();
  try {
    const entity = { isPlayer: true, health: 100, maxHealth: 100, fatigue: 6000, maxFatigue: 6400 };
    stepActiveBlock(0.016, { inputHeld: true, entity, shield: { isShield: true, templateIndex: 110 } });
    const parryRes = resolveIncomingBlock({
      damage: 20,
      attackerPos: [0, 0, 2],
      playerPos: [0, 0, 0],
      playerYaw: 0,
      foeAi: { feet: [0, 0, 2] },
      foeEntity: { health: 50 },
      playerEntity: entity,
    });
    assert.equal(parryRes.outcome, 'parry');
    assert.equal(isRiposteReady(), true, 'Riposte window armed after parry');

    const fxCalls = [];
    onPlayerMeleeSwing({
      hits: [{ damage: 18, hitPos: [0, 1, 1.5], dist: 1.5, foe: {} }],
      swingState: 'StrikeRight',
      door: { fx: (r, at) => fxCalls.push({ r, at }) },
    });
    assert.equal(isRiposteReady(), false, 'Riposte window consumed on counter hit');
    assert.ok(fxCalls.some((c) => c.r === 'parryBurst'), 'Riposte spawns parryBurst sparks');
  } finally {
    resetActiveBlock();
    resetCombatFeel();
    setPref('activeBlock', prevBlock);
    setPref('combatFeel', prevFeel);
  }
});

test('Killstreak momentum, 3-tier enemy attack indicator, and low-HP crimson vignette', () => {
  const prevBlock = getPref('activeBlock');
  const prevFeel = getPref('combatFeel');
  const prevLens = getPref('combatBloodLens');
  const prevGlint = getPref('combatParryGlint');
  setPref('activeBlock', true);
  setPref('combatFeel', 'modern');
  setPref('combatBloodLens', 'vermintide');
  setPref('combatParryGlint', 'outline');
  resetCombatFeel();
  resetActiveBlock();
  try {
    onPlayerMeleeSwing({ hits: [{ damage: 25, kill: true, dist: 1.5, hitPos: [0, 1, 1] }] });
    onPlayerMeleeSwing({ hits: [{ damage: 25, kill: true, dist: 1.5, hitPos: [0, 1, 1] }] });
    assert.equal(_combatFeelDebugState().killStreak, 2, 'killStreak increments on kills within window');

    for (let i = 0; i < 50; i++) stepCombatTime(0.1);
    assert.equal(_combatFeelDebugState().killStreak, 0, 'killStreak expires after 4.5s');

    const attackingFoe = { dead: false, mobile: { state: 'attack', _struck: false } };
    const struckFoe = { dead: false, mobile: { state: 'attack', _struck: true } };
    const aiGlint = [1, 0.8, 0.3, 0.7];
    const lastStand = [1, 0.25, 0.1, 0.6];

    assert.ok(classicAttackGlint(attackingFoe), 'glints mid-swing before strike frame');
    assert.equal(classicAttackGlint(struckFoe), null, 'no glint after strike frame');

    // Legacy boolean compatibility & independence from activeBlock
    setPref('combatParryGlint', false);
    assert.equal(combatParryGlintMode(), 'off');
    assert.equal(combatParryGlintOn(), false);
    assert.equal(classicAttackGlint(attackingFoe), null, 'no glint when combatParryGlint off');
    assert.equal(resolveFoeTelegraphGlint(attackingFoe, aiGlint, null, false, [0, 0, 4], 1.8), null, 'off suppresses Enhanced AI attack outline');
    assert.deepEqual(resolveFoeTelegraphGlint(attackingFoe, aiGlint, lastStand, false, [0, 0, 4], 1.8), lastStand, 'off preserves lastStand rim');

    setPref('combatParryGlint', true);
    assert.equal(combatParryGlintMode(), 'outline');
    setPref('activeBlock', false);
    assert.ok(classicAttackGlint(attackingFoe), 'telegraph works independently of activeBlock');

    // Icon mode: suppresses yellow body outline & draws overhead grey circle on same timing
    setPref('combatParryGlint', 'icon');
    assert.equal(combatParryGlintMode(), 'icon');
    assert.equal(resolveFoeTelegraphGlint(attackingFoe, aiGlint, null, false, [0, 0, 4], 1.8), null, 'icon suppresses Enhanced AI attack outline');
    assert.equal(resolveFoeTelegraphGlint(attackingFoe, null, null, false, [0, 0, 4], 1.8), null, 'icon suppresses classic attack outline');

    const iconQuads = [];
    const mockIconRenderer = {
      _proj: mirrorProjectionX(perspective(Math.PI / 3, 16 / 9, 0.1, 100)),
      _view: lookAt([0, 1.7, 0], [0, 1.7, 1], [0, 1, 0]),
      uploadTexture: (_a, _b, data) => ({ data }),
      drawScreenQuad: (tex, r, _uv, c) => iconQuads.push({ tex, r: { ...r }, c: [...c] }),
    };
    drawParryIcons(mockIconRenderer, { width: 1280, height: 720 }, { cursorActive: false });
    assert.equal(iconQuads.length, 2, 'icon mode draws overhead circle for both Enhanced AI and classic windups');
    // Queue is cleared every frame
    iconQuads.length = 0;
    drawParryIcons(mockIconRenderer, { width: 1280, height: 720 }, { cursorActive: false });
    assert.equal(iconQuads.length, 0, 'icon queue clears after draw');

    const quads = [];
    const mockRenderer = { drawScreenQuad: (_t, r, _uv, c) => quads.push({ r: { ...r }, c: [...c] }) };
    assert.equal(drawLowHealthVignette(mockRenderer, { width: 1280, height: 720 }, { vitals: { health: 90, maxHealth: 100 } }), 0);
    assert.equal(drawLowHealthVignette(mockRenderer, { width: 1280, height: 720 }, { vitals: { health: 15, maxHealth: 100 } }), 4);
    assert.equal(quads.length, 4, 'low HP draws 4 outer-edge strips');
  } finally {
    resetActiveBlock();
    resetCombatFeel();
    setPref('activeBlock', prevBlock);
    setPref('combatFeel', prevFeel);
    setPref('combatBloodLens', prevLens);
    setPref('combatParryGlint', prevGlint);
  }
});

test('Stage 4 console commands: combat_blood_lens, combat_preset, combat_test demos', () => {
  const prevFeel = getPref('combatFeel');
  const prevHit = getPref('combatHitstop');
  const prevBlk = getPref('activeBlock');
  const prevLens = getPref('combatBloodLens');
  try {
    assert.match(executeConsoleLine('combat_blood_lens subtle'), /combatBloodLens -> subtle/);
    assert.equal(combatBloodLensTier(), 'subtle');

    assert.match(executeConsoleLine('combat_parry_glint off'), /combatParryGlint -> off/);
    assert.equal(getPref('combatParryGlint'), 'off');
    assert.match(executeConsoleLine('combat_parry_glint icon'), /combatParryGlint -> icon/);
    assert.equal(getPref('combatParryGlint'), 'icon');
    assert.match(executeConsoleLine('combat_parry_glint on'), /combatParryGlint -> outline/);
    assert.equal(getPref('combatParryGlint'), 'outline');

    assert.match(executeConsoleLine('combat_preset classic'), /classic/);
    assert.equal(getPref('combatFeel'), 'off');
    assert.equal(getPref('activeBlock'), false);
    assert.equal(getPref('combatBloodLens'), 'off');
    assert.equal(getPref('combatParryGlint'), 'off');

    assert.match(executeConsoleLine('combat_preset vermintide'), /vermintide/);
    assert.equal(getPref('combatFeel'), 'modern');
    assert.equal(getPref('combatHitstop'), 'full');
    assert.equal(getPref('activeBlock'), true);
    assert.equal(getPref('combatBloodLens'), 'vermintide');
    assert.equal(getPref('combatParryGlint'), 'outline');

    assert.match(executeConsoleLine('combat_test parry_icon'), /parry_icon/);

    assert.match(executeConsoleLine('combat_test riposte'), /Riposte/);
    assert.match(executeConsoleLine('combat_test killstreak'), /killstreak/);
    assert.match(executeConsoleLine('combat_test lowhp'), /low-HP/);
    assert.match(executeConsoleLine('combat_test blood_left'), /left/);
    assert.match(executeConsoleLine('combat_test blood_right'), /right/);
    assert.match(executeConsoleLine('combat_test gore_kill'), /gore kill/);
  } finally {
    resetActiveBlock();
    resetCombatFeel();
    playerBloodScreen.clear();
    setPref('combatFeel', prevFeel);
    setPref('combatHitstop', prevHit);
    setPref('activeBlock', prevBlk);
    setPref('combatBloodLens', prevLens);
  }
});
