import '../modsOff.js';
import fs from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FEATURES } from '../../src/systems/features.js';
import { getPref, setPref } from '../../src/systems/uiPrefs.js';
import {
  ACTIONS,
  PORT_ACTIONS,
  ACTION_GROUPS,
  DEFAULT_BINDINGS,
  createBindings,
  resetDefaults,
  setBinding,
  getBinding,
  adoptBlockParryKey,
} from '../../src/systems/inputActions.js';
import {
  setBindings,
  swingButton,
  isSwingButton,
  swingPressed,
  held,
  blockActionHeld,
  modernMouseCombatOn,
  setWeaponSheathedOverride,
} from '../../src/ui/input.js';
import {
  BLOCK_PROFILES,
  blockProfileFor,
  stepActiveBlock,
  resolveIncomingBlock,
  performShove,
  drawBlockHud,
  resetActiveBlock,
  isPlayerBlocking,
} from '../../src/combat/activeBlock.js';
import { WEAPONS } from '../../src/characters/weapons.js';
import { playerStaggerLocked, clearPlayerStagger } from '../../src/systems/blowEffects.js';
import { executeConsoleLine } from '../../src/systems/consoleCommands.js';
import { parseNif } from '../../src/formats/morrowind/mwNifFile.js';
import { buildSkeleton, skeletonSpaceMatrices, injectSkeletonNodes, GRAPH_ROOT } from '../../src/formats/morrowind/mwSkin.js';
import { offWeaponBoneAddon } from '../../src/combat/twoHands/mirrorRig.js';
import { applyBlockStance, blockStanceRequest } from '../../src/combat/blockStance.js';

function makeEntity(fatigue = 6400) {
  return {
    isPlayer: true,
    health: 100,
    maxHealth: 100,
    fatigue,
    maxFatigue: 6400,
    stats: { strength: 50, endurance: 50 },
  };
}

test('Stage 3 settings & keybind registry parity', () => {
  const blockFeat = FEATURES.find((f) => f.id === 'active-block');
  const mouseFeat = FEATURES.find((f) => f.id === 'modern-mouse-combat');
  assert.ok(blockFeat, 'feat:active-block registered');
  assert.equal(blockFeat.control.key, 'activeBlock');
  assert.equal(blockFeat.control.initial, true);

  assert.ok(mouseFeat, 'feat:modern-mouse-combat registered');
  assert.equal(mouseFeat.control.key, 'modernMouseCombat');
  assert.equal(mouseFeat.control.initial, false);

  assert.ok(ACTIONS.includes('BlockParry'), 'BlockParry in ACTIONS');
  assert.ok(PORT_ACTIONS.includes('BlockParry'), 'BlockParry in PORT_ACTIONS');
  const combatGroup = ACTION_GROUPS.find((g) => g.title === 'Combat');
  assert.ok(combatGroup.rows.some((r) => r.action === 'BlockParry'), 'BlockParry in Combat group');

  const codes = DEFAULT_BINDINGS.map(([c]) => c);
  assert.equal(new Set(codes).size, codes.length, 'no duplicate default bindings');
  assert.ok(DEFAULT_BINDINGS.some(([c, a]) => c === 'Mouse2' && a === 'BlockParry'), 'BlockParry bound to Mouse2 by default');
  assert.ok(!DEFAULT_BINDINGS.some(([, a]) => a === 'PartyPing'), 'PartyPing unbound by default');
});

test('adoptBlockParryKey migrates stock Mouse2 PartyPing onto BlockParry', () => {
  const s = createBindings();
  setBinding(s, 'Mouse2', 'PartyPing');
  assert.equal(adoptBlockParryKey(s), true);
  assert.equal(getBinding(s, 'BlockParry'), 'Mouse2');
  assert.equal(getBinding(s, 'PartyPing'), null);
});

test('Modern Mouse Combat toggle swaps swing/block without breaking classic defaults', () => {
  const prevMouse = getPref('modernMouseCombat');
  const store = createBindings();
  resetDefaults(store);
  setBindings(store);
  try {
    setPref('modernMouseCombat', false);
    assert.equal(modernMouseCombatOn(), false);
    assert.equal(swingButton(), 2, 'classic: RMB (DOM 2 / Mouse1) swings');
    assert.equal(held(new Set(['Mouse0']), 'ActivateCenterObject'), true, 'classic: LMB activates');
    assert.equal(blockActionHeld(new Set(['Mouse2'])), true, 'classic: Mouse2 (BlockParry default) blocks');
    assert.equal(blockActionHeld(new Set(['Mouse1'])), false, 'classic: RMB does not block');

    setPref('modernMouseCombat', true);
    assert.equal(modernMouseCombatOn(), true);
    assert.equal(swingButton(), 0, 'modern: LMB (DOM 0 / Mouse0) swings');
    assert.equal(held(new Set(['Mouse0']), 'ActivateCenterObject'), false, 'modern: LMB does not trigger ActivateCenterObject');
    assert.equal(held(new Set(['KeyE']), 'Interact'), true, 'modern: E still interacts');
    assert.equal(blockActionHeld(new Set(['Mouse1'])), true, 'modern: RMB blocks');

    // Explicit user keybind on BlockParry works in any mode
    setBinding(store, 'KeyV', 'BlockParry');
    assert.equal(blockActionHeld(new Set(['KeyV'])), true, 'custom BlockParry keybind honored');
  } finally {
    setPref('modernMouseCombat', prevMouse);
    setBindings(null);
  }
});

test('blockProfileFor resolves shield/weapon tiers and ineligible states', () => {
  assert.equal(blockProfileFor(null, null, { isShield: true, templateIndex: 109 }).kind, 'buckler');
  assert.equal(blockProfileFor(null, null, { isShield: true, templateIndex: 110 }).kind, 'round');
  assert.equal(blockProfileFor(null, null, { isShield: true, templateIndex: 112 }).kind, 'heavyShield');
  assert.equal(blockProfileFor(null, { templateIndex: WEAPONS.Claymore, twoHanded: true }, null).kind, 'twoHanded');
  assert.equal(blockProfileFor(null, { templateIndex: WEAPONS.Longsword }, null).kind, 'oneHanded');

  assert.equal(blockProfileFor(null, { templateIndex: WEAPONS.Short_Bow }, null), null, 'bows cannot block');
  assert.equal(blockProfileFor(null, null, null, { sheathed: true }), null, 'sheathed cannot block');
  assert.equal(blockProfileFor(null, null, null, { climbing: true }), null, 'climbing cannot block');
  assert.equal(blockProfileFor(null, null, null, { casting: true }), null, 'casting cannot block');
});

test('resolveIncomingBlock: timed Parry, held Block, rear attack, and Guard Break', () => {
  const prevBlock = getPref('activeBlock');
  setPref('activeBlock', true);
  resetActiveBlock();
  clearPlayerStagger();
  try {
    const entity = makeEntity(6000);
    const foeAi = { feet: [0, 0, 2], _tac: { state: 'windup', blow: { start: 0, land: 1 } } };
    const foeEnt = { health: 50 };
    const fxCalls = [];
    const sounds = [];
    const audio = { playOneShot: (clip, vol, pitch) => sounds.push({ clip, vol, pitch }) };
    const spawnMeleeFx = (recipe, at) => fxCalls.push({ recipe, at });

    // 1. Fresh press -> inside Parry window
    const step1 = stepActiveBlock(0.016, { inputHeld: true, entity, shield: { isShield: true, templateIndex: 110 } });
    assert.equal(step1.blocking, true);
    assert.equal(step1.parryActive, true);

    const parryRes = resolveIncomingBlock({
      damage: 25,
      attackerPos: [0, 0, 2],
      playerPos: [0, 0, 0],
      playerYaw: 0,
      foeAi,
      foeEntity: foeEnt,
      playerEntity: entity,
      shield: { isShield: true, templateIndex: 110 },
      audio,
      spawnMeleeFx,
      hitPos: [0, 1, 1],
    });
    assert.equal(parryRes.outcome, 'parry');
    assert.equal(parryRes.damage, 0);
    assert.equal(parryRes.staggered, true);
    assert.ok(foeAi.staggerUntil > 0 && foeEnt.staggerUntil > 0, 'parry staggers enemy');
    assert.ok(fxCalls.some((c) => c.recipe === 'parryBurst'), 'parryBurst spawned');
    assert.ok(entity.fatigue > 6000, 'parry refunds small stamina');

    // 2. Advance past parry window -> standard Block
    for (let i = 0; i < 4; i++) stepActiveBlock(0.1, { inputHeld: true, entity, shield: { isShield: true, templateIndex: 110 } });
    const fatBeforeBlock = entity.fatigue;
    const blockRes = resolveIncomingBlock({
      damage: 20,
      attackerPos: [0, 0, 2],
      playerPos: [0, 0, 0],
      playerYaw: 0,
      foeAi,
      foeEntity: foeEnt,
      playerEntity: entity,
      shield: { isShield: true, templateIndex: 110 },
      audio,
      spawnMeleeFx,
    });
    const frontFatCost = fatBeforeBlock - entity.fatigue;
    assert.equal(blockRes.outcome, 'block');
    assert.equal(blockRes.damage, 5, 'Round shield mitigates 75% (20 -> 5)');
    assert.ok(frontFatCost > 0, 'block drains fatigue');

    // 3. Rear attack cannot parry & drains 2x fatigue
    resetActiveBlock();
    stepActiveBlock(0.016, { inputHeld: true, entity, shield: { isShield: true, templateIndex: 110 } });
    const fatBeforeRear = entity.fatigue;
    const rearRes = resolveIncomingBlock({
      damage: 20,
      attackerPos: [0, 0, -2],
      playerPos: [0, 0, 0],
      playerYaw: 0,
      foeAi,
      foeEntity: foeEnt,
      playerEntity: entity,
      shield: { isShield: true, templateIndex: 110 },
      audio,
      spawnMeleeFx,
    });
    const rearFatCost = fatBeforeRear - entity.fatigue;
    assert.equal(rearRes.outcome, 'block', 'rear attack cannot be parried');
    assert.equal(rearRes.damage, 12, 'rear attack halves block mitigation (37.5% -> 12)');
    assert.ok(rearFatCost > frontFatCost, 'rear attack costs extra fatigue');

    // 4. Low fatigue (after parry window expires) -> Guard Break + player stagger
    for (let i = 0; i < 4; i++) stepActiveBlock(0.1, { inputHeld: true, entity, shield: { isShield: true, templateIndex: 110 } });
    entity.fatigue = 10;
    const gbRes = resolveIncomingBlock({
      damage: 20,
      attackerPos: [0, 0, 2],
      playerPos: [0, 0, 0],
      playerYaw: 0,
      foeAi,
      foeEntity: foeEnt,
      playerEntity: entity,
      shield: { isShield: true, templateIndex: 110 },
      audio,
      spawnMeleeFx,
    });
    assert.equal(gbRes.outcome, 'guardbreak');
    assert.equal(gbRes.guardBroken, true);
    assert.equal(entity.fatigue, 0);
    assert.equal(isPlayerBlocking(), false);
    assert.equal(playerStaggerLocked(), true, 'guard break staggers player');
  } finally {
    clearPlayerStagger();
    resetActiveBlock();
    setPref('activeBlock', prevBlock);
  }
});

test('performShove pushes & staggers frontal foes only and drawBlockHud renders without throw', () => {
  const prevBlock = getPref('activeBlock');
  setPref('activeBlock', true);
  resetActiveBlock();
  clearPlayerStagger();
  try {
    const entity = makeEntity(6400);
    stepActiveBlock(0.016, { inputHeld: true, attackHeld: false, entity, shield: { isShield: true, templateIndex: 112 } });
    const stepShove = stepActiveBlock(0.016, { inputHeld: true, attackHeld: true, entity, shield: { isShield: true, templateIndex: 112 } });
    assert.equal(stepShove.shoveTriggered, true, 'Block + Attack triggers shove');
    assert.ok(entity.fatigue < 6400, 'shove spends fatigue');

    const frontFoe = { dead: false, entity: { health: 40 }, ai: { feet: [0, 0, 1.5], knockbackSpeed: 0 } };
    const rearFoe = { dead: false, entity: { health: 40 }, ai: { feet: [0, 0, -1.5], knockbackSpeed: 0 } };
    const farFoe = { dead: false, entity: { health: 40 }, ai: { feet: [0, 0, 8.0], knockbackSpeed: 0 } };
    const shoveClips = [];
    const shoveAudio = { playOneShot: (clip) => shoveClips.push(clip) };

    const res = performShove({
      playerPos: [0, 0, 0],
      playerYaw: 0,
      foes: [frontFoe, rearFoe, farFoe],
      profile: BLOCK_PROFILES.heavyShield,
      audio: shoveAudio,
    });
    assert.equal(res.hitCount, 1);
    assert.ok(frontFoe.ai.knockbackSpeed > 0 && frontFoe.ai.staggerUntil > 0, 'frontal foe pushed & staggered');
    assert.equal(rearFoe.ai.knockbackSpeed, 0, 'rear foe untouched');
    assert.equal(farFoe.ai.knockbackSpeed, 0, 'out-of-range foe untouched');
    assert.ok(shoveClips.includes(105) && shoveClips.includes(7), 'shove plays SwingLowPitch(105) and PlayerDoorBash(7)');
    assert.ok(!shoveClips.includes(421), 'shove never plays chime 421');

    const quads = [];
    const mockRenderer = { drawScreenQuad: (_tex, rect, _uv, col) => quads.push({ ...rect, c: [...col] }) };
    drawBlockHud(mockRenderer, { width: 1280, height: 720 }, { entity, cursorActive: false });
    assert.ok(quads.length >= 10, 'drawBlockHud draws stamina shield quads via drawScreenQuad');
  } finally {
    resetActiveBlock();
    setPref('activeBlock', prevBlock);
  }
});

test('console commands combat_block, combat_mouse, combat_test parry/shove', () => {
  const prevBlock = getPref('activeBlock');
  const prevMouse = getPref('modernMouseCombat');
  try {
    assert.match(executeConsoleLine('combat_block off'), /activeBlock -> off/);
    assert.equal(getPref('activeBlock'), false);
    assert.match(executeConsoleLine('combat_block on'), /activeBlock -> on/);

    assert.match(executeConsoleLine('combat_mouse modern'), /modernMouseCombat -> on/);
    assert.equal(getPref('modernMouseCombat'), true);
    assert.match(executeConsoleLine('combat_mouse classic'), /modernMouseCombat -> off/);
    assert.equal(getPref('modernMouseCombat'), false);

    assert.match(executeConsoleLine('combat_test parry'), /parry/);
    assert.match(executeConsoleLine('combat_test block'), /block/);
    assert.match(executeConsoleLine('combat_test guardbreak'), /guardbreak/);
    assert.match(executeConsoleLine('combat_test shove'), /shove/);
  } finally {
    clearPlayerStagger();
    resetActiveBlock();
    setPref('activeBlock', prevBlock);
    setPref('modernMouseCombat', prevMouse);
  }
});

test('blockStance IK aligns shield upright & keeps 1P dual-wield / 1H / shield out of center reticle', () => {
  const nif = parseNif(fs.readFileSync('vendor/weapon-sheathing/Data Files/Animations/xbase_anim/xbase_anim_sh.nif'));
  const sk = buildSkeleton(nif);
  const addon = offWeaponBoneAddon(sk, GRAPH_ROOT, skeletonSpaceMatrices, nif);
  if (addon) injectSkeletonNodes(sk, addon);
  const eye = sk.byName.get('bip01 head');
  const m0 = skeletonSpaceMatrices(sk, new Map(), GRAPH_ROOT);
  const eyePos = m0.get(eye).t;
  const sR = m0.get(sk.byName.get('bip01 r upperarm')).t;
  const eR = m0.get(sk.byName.get('bip01 r forearm')).t;
  const wR = m0.get(sk.byName.get('bip01 r hand')).t;
  const arm = Math.hypot(eR[0] - sR[0], eR[1] - sR[1], eR[2] - sR[2]) + Math.hypot(wR[0] - eR[0], wR[1] - eR[1], wR[2] - eR[2]);

  // 1. 3P Shield: outer face +Z points forward (+Y), not sky (+Z)
  {
    const pose = new Map();
    applyBlockStance(sk, pose, GRAPH_ROOT, skeletonSpaceMatrices, { view: 'third', guard: 1, hasShield: true });
    const mats = skeletonSpaceMatrices(sk, pose, GRAPH_ROOT);
    const sb = mats.get(sk.byName.get('shield bone'));
    const face = [sb.a[2], sb.a[5], sb.a[8]];
    assert.ok(face[1] > 0.85, `3P shield face.y (${face[1].toFixed(3)}) must face forward`);
    assert.ok(Math.abs(face[2]) < 0.25, `3P shield face.z (${face[2].toFixed(3)}) must stand upright`);
  }

  // 2. 1P Shield: upright forward face & lower-left wrist placement away from crosshair
  {
    const pose = new Map();
    const req = blockStanceRequest(sk, m0, { view: 'first', eyeRef: eye, guard: 1, hasShield: true });
    applyBlockStance(sk, pose, GRAPH_ROOT, skeletonSpaceMatrices, { view: 'first', eyeRef: eye, guard: 1, hasShield: true });
    const mats = skeletonSpaceMatrices(sk, pose, GRAPH_ROOT);
    const sb = mats.get(sk.byName.get('shield bone'));
    const face = [sb.a[2], sb.a[5], sb.a[8]];
    assert.ok(face[1] > 0.85, `1P shield face.y (${face[1].toFixed(3)}) must face forward`);
    assert.ok(Math.abs(face[2]) < 0.25, `1P shield face.z (${face[2].toFixed(3)}) must stand upright`);
    assert.ok(req.hands.L.at[0] - eyePos[0] < -0.3 * arm, '1P shield wrist sits in lower-left');
    assert.ok(req.hands.L.at[2] - eyePos[2] < -0.25 * arm, '1P shield wrist sits below eye level');
  }

  // 3. 1P Dual-Wield: wide wrists, curl=0, crossed diagonal blades
  {
    const pose = new Map();
    const req = blockStanceRequest(sk, m0, { view: 'first', eyeRef: eye, guard: 1, dualWield: true });
    applyBlockStance(sk, pose, GRAPH_ROOT, skeletonSpaceMatrices, { view: 'first', eyeRef: eye, guard: 1, dualWield: true });
    const mats = skeletonSpaceMatrices(sk, pose, GRAPH_ROOT);
    const wbR = mats.get(sk.byName.get('weapon bone'));
    const wbL = mats.get(sk.byName.get('weapon bone left'));
    assert.ok(req.hands.R.at[0] - eyePos[0] > 0.25 * arm, '1P dual R wrist wide right');
    assert.ok(req.hands.L.at[0] - eyePos[0] < -0.25 * arm, '1P dual L wrist wide left');
    assert.equal(req.hands.R.curl, 0);
    assert.equal(req.hands.L.curl, 0);
    assert.ok(wbR.a[1] < -0.5 && wbR.a[7] > 0.5, '1P dual R blade angles up-left');
    assert.ok(wbL.a[1] > 0.5 && wbL.a[7] > 0.5, '1P dual L blade angles up-right');
  }

  // 4. 1P 1H: empty left hand tucked low out of camera view
  {
    const req = blockStanceRequest(sk, m0, { view: 'first', eyeRef: eye, guard: 1 });
    assert.ok(req.hands.L.at[2] - eyePos[2] < -0.6 * arm, '1P 1H empty left hand stays tucked low');
  }
});

test('Modern Mouse Combat: LMB interacts when weapon is sheathed without falling back to RMB swing, while swingPressed still fires for gathering', () => {
  const prevMouse = getPref('modernMouseCombat');
  const store = createBindings();
  resetDefaults(store);
  setBindings(store);
  try {
    setPref('modernMouseCombat', true);

    setWeaponSheathedOverride(false);
    assert.equal(swingButton(), 0);
    assert.equal(isSwingButton(0), true);
    assert.equal(held(new Set(['Mouse0']), 'ActivateCenterObject'), false);

    setWeaponSheathedOverride(true);
    assert.equal(swingButton(), -1);
    assert.equal(isSwingButton(0), false);
    assert.equal(isSwingButton(2), false);
    assert.equal(held(new Set(['Mouse0']), 'ActivateCenterObject'), true);
    assert.equal(swingPressed({ downFrame: new Set(['Mouse0']), upFrame: new Set() }, new Set()), true);
  } finally {
    setWeaponSheathedOverride(null);
    setPref('modernMouseCombat', prevMouse);
    setBindings(null);
  }
});
