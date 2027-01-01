// @ts-check
// WAYS OF TAMRIEL — WAVE 3 DRUID WILD FORMS, FLIGHT, PRIMAL RESONANCE & HOST UNIT TESTS
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';

import { setPref, _resetForTests as resetPrefs } from '../../src/systems/uiPrefs.js';
import { SKILLS } from '../../src/systems/skills.js';
import { RACES } from '../../src/systems/races.js';
import { WEAPON_MATERIALS } from '../../src/characters/weapons.js';
import { EQUIP_SLOTS, equipTableOf } from '../../src/systems/equip.js';
import { computeEntityMods } from '../../src/systems/entityMods.js';
import { FATIGUE_MULTIPLIER } from '../../src/systems/statMods.js';
import { registerLevitateWard } from '../../src/characters/playerEntity.js';
import { Renderer } from '../../src/render/renderer.js';
import { FX_SHAPE } from '../../src/render/spellImpactFx.js';
import {
  combatSwingCost,
  armorRegenPenalty,
  stepCombatStamina,
  resetCombatStamina,
} from '../../src/combat/combatStamina.js';
import { calculateCastCost } from '../../src/systems/spellcost.js';
import { castRate } from '../../src/systems/castSpeed.js';
import {
  calculateAttackDamage,
  registerFormulaOverride,
} from '../../src/combat/formulas.js';
import { pcaaoAttackDamage } from '../../src/combat/pcaao.js';
import {
  mwViewHoldDruidThird,
  mwViewDruidForcedThird,
  mwViewHoldThird,
  mwViewHoldFirst,
  mwViewThirdPerson,
  mwViewFirstPerson,
  mwViewCanTogglePerspective,
  mwViewSaveCamera,
  mwViewHides,
  mwViewFrame,
  mwViewNewGame,
} from '../../src/player/mwView.js';
import {
  EYE_HEIGHT,
  flySink,
  swimSpeedModMult,
  runSpeedMult,
  flySpeedMult,
  footSpeedMult,
} from '../../src/player/motor.js';
import { applyMotorEffectFlags } from '../../src/scenes/shared.js';
import { onArmorSkillStruck } from '../../src/systems/skills/builtinArmorSkills.js';
import { morphSelf } from '../../src/systems/lycanthropy.js';
import { TAINT_TIERS } from '../../src/systems/necromancy/necroTaint.js';
import {
  resetWaysState,
  _ensureWaysSaveRegisteredForTests,
} from '../../src/systems/ways/waysStore.js';
import {
  discoverWay,
  swearWay,
  setWayRankDirect,
  setActiveSynergy,
} from '../../src/systems/ways/waysCore.js';
import '../../src/systems/ways/waysFolds.js';
import { setActiveQuarry, clearActiveQuarry } from '../../src/systems/ways/rangerTracking.js';
import { createTrackingHost } from '../../src/scenes/ways/trackingHost.js';
import { trackCompassPoints } from '../../src/ui/nodeMarks.js';
import {
  DRUID_FORM_IDS,
  DRUID_FORMS,
  DRUID_FEATHER_GRACE_S,
  DRUID_BAT_SINK_RATE,
  DRUID_TOWN_WARN_S,
  DRUID_INNATE_TAGS,
  druidShapeshiftOn,
  activeDruidFormId,
  isDruidWildForm,
  isDruidBeastClawForm,
  isDruidCastingForm,
  isDruidFlying,
  isDruidFeatherGrace,
  isDruidFlySinking,
  hasTideSkin,
  hasPrimalEvolution,
  canShiftIntoForm,
  canConsecrateGrove,
  isPeacefulToBeasts,
  shiftDruidForm,
  revertDruidForm,
  resetDruidRuntime,
  ensureDruidInnateAbilities,
  stripDruidInnateAbilities,
  setWildBondTargetChecker,
  druidFormHudChips,
  druidArmorRating,
  druidClawSkill,
  druidClawMaterial,
  druidMainHandEnchantResonance,
  druidClawCombatProfile,
  druidIncomingDamageMult,
  druidSprigganCastMods,
  stepDruidBatFlight,
  stepDruidSprigganRegen,
  druidSprigganThornsDamage,
  druidSeasonalAttunement,
} from '../../src/systems/ways/druidForms.js';
import { createDruidHost, druidBillboardOrientation } from '../../src/scenes/ways/druidHost.js';

function makePlayer(overrides = {}) {
  const skills = new Array(35).fill(35);
  skills[SKILLS.HandToHand] = 35;
  skills[SKILLS.Alteration] = 60;
  skills[SKILLS.Restoration] = 50;
  skills[SKILLS.Running] = 40;
  return {
    isPlayer: true,
    peer: false,
    name: 'TestDruid',
    level: 10,
    raceId: RACES.Breton,
    health: 100,
    maxHealth: 100,
    spellPoints: 100,
    maxSpellPoints: 100,
    fatigue: 100 * FATIGUE_MULTIPLIER,
    maxFatigue: 100 * FATIGUE_MULTIPLIER,
    stats: {
      strength: 50,
      intelligence: 60,
      willpower: 60,
      agility: 55,
      endurance: 55,
      personality: 50,
      speed: 55,
      luck: 50,
    },
    skills,
    customSkills: {},
    items: [],
    spells: [],
    activeEffects: [],
    armorValues: new Array(7).fill(0),
    ...overrides,
  };
}

function makeFoe(overrides = {}) {
  return {
    isPlayer: false,
    name: 'Bandit',
    level: 8,
    health: 80,
    maxHealth: 80,
    minMetalToHit: -1,
    armorValue: 0,
    armorValues: new Array(7).fill(0),
    stats: {
      strength: 50,
      intelligence: 40,
      willpower: 40,
      agility: 45,
      endurance: 50,
      personality: 40,
      speed: 50,
      luck: 50,
    },
    skills: new Array(35).fill(30),
    activeEffects: [],
    ...overrides,
  };
}

function swearDruidAtRank(rank = 5, entity = null) {
  discoverWay('druid', { silent: true });
  swearWay('druid', { entity, silent: true });
  setWayRankDirect('druid', rank);
}

beforeEach(() => {
  resetPrefs();
  _ensureWaysSaveRegisteredForTests();
  resetWaysState();
  resetDruidRuntime();
  resetCombatStamina();
  clearActiveQuarry();
  setWildBondTargetChecker(null);
  registerLevitateWard(null);
  registerFormulaOverride('calculateAttackDamage', null);
  mwViewHoldThird(false);
  mwViewHoldFirst(false);
  mwViewHoldDruidThird(false);
  mwViewNewGame(false);
});

afterEach(() => {
  resetDruidRuntime();
  clearActiveQuarry();
  setWildBondTargetChecker(null);
  registerLevitateWard(null);
  registerFormulaOverride('calculateAttackDamage', null);
  mwViewHoldThird(false);
  mwViewHoldFirst(false);
  mwViewHoldDruidThird(false);
  mwViewNewGame(false);
});

// ── 1. mwView `druidForcedThird` Camera Contract (incl. No-MW & EOTB-OFF) ────

test('druidForcedThird works with No-MW + EOTB-OFF, preserves mwViewSaveCamera, refuses Spyglass & layers cleanly with heldThird', () => {
  // Explicitly turn off MW 3P/FP visuals & keep EOTB off
  setPref('mwPlayerFp', false);
  setPref('mwPlayerTp', false);

  const preSave = mwViewSaveCamera();
  assert.equal(preSave.firstPerson, true, 'starts in first person');
  assert.equal(mwViewDruidForcedThird(), false);

  // Enter Druid 3P-only hold
  assert.equal(mwViewHoldDruidThird(true), true);
  assert.equal(mwViewDruidForcedThird(), true);
  assert.equal(mwViewThirdPerson(), true, '3P active even without MW data or EOTB');
  assert.equal(mwViewFirstPerson(), false, 'cannot force 1P in wild form');
  assert.equal(mwViewCanTogglePerspective(), false, 'perspective toggle locked in wild form');
  assert.equal(mwViewHoldFirst(true), false, 'Spyglass cleanly refused in wild form');

  // Hides 1P weapon, horse, and spell hands without unequipping
  const hides = mwViewHides();
  assert.deepEqual(hides, { weapon: true, horse: true, spellHands: true });

  // Save camera MUST record pre-shift firstPerson state, not forced 3P!
  const midSave = mwViewSaveCamera();
  assert.equal(midSave.firstPerson, true);
  assert.equal(midSave.baseDistance, preSave.baseDistance);

  // mwViewFrame runs pure mwCamera math in 3P even with no MW body & EOTB OFF
  const frameOut = mwViewFrame({
    fpEye: [0, 1.7, 0],
    feet: [0, 0, 0],
    yaw: 0,
    pitch: 0,
    state: { dt: 0.016 },
  });
  assert.equal(frameOut.thirdPerson, true);
  assert.ok(Math.hypot(frameOut.eye[0], frameOut.eye[2]) > 0.2, 'camera backed behind feet in 3P');

  // Layer Travel View heldThird over druidForcedThird, then release Travel View while still shifted
  assert.equal(mwViewHoldThird(true), true);
  assert.equal(mwViewHoldThird(false), true);
  assert.equal(mwViewThirdPerson(), true, 'remains in Druid 3P after Travel View closes');

  // Layer Travel View again, revert Druid form WHILE Travel View is open, then close Travel View -> returns to 1P!
  assert.equal(mwViewHoldThird(true), true);
  assert.equal(mwViewHoldDruidThird(false), true);
  assert.equal(mwViewDruidForcedThird(), false);
  assert.equal(mwViewThirdPerson(), true, 'Travel View stays in 3P until closed');
  assert.equal(mwViewHoldThird(false), true);
  assert.equal(mwViewThirdPerson(), false, 'returns cleanly to pre-shift 1P once both holds release');
});

// ── 2. Giant Bat Flight, flySink, 4.0s Feather-Fall & Standing EYE_HEIGHT ────

test('Bat native flight respects levitateWarded, drains FP/MP into flySink, keeps EYE_HEIGHT=1.70, and grants 4.0s Feather-Fall on mid-air exit/toggle-OFF/KO', () => {
  assert.equal(EYE_HEIGHT, 1.7, 'standing EYE_HEIGHT remains 1.70m untouched');

  const p = makePlayer({ maxHealth: 100, health: 100, fatigue: 5 * FATIGUE_MULTIPLIER, spellPoints: 2 });
  swearDruidAtRank(3, p);

  const shift = shiftDruidForm(p, 'bat', { nowMs: 1000 });
  assert.equal(shift.ok, true);
  assert.equal(p.maxHealth, 65, 'Bat -35% Max HP');
  assert.equal(p.health, 65, 'keepFraction preserves 100% HP ratio');
  assert.equal(isDruidFlying(p), true);
  assert.equal(flySpeedMult(), DRUID_FORMS.bat.speedMult);

  // applyMotorEffectFlags enables levitation when unwarded, blocks when levitateWarded()
  const motor = { waterSurfaceY: null, swimming: false, levitating: false, waterWalking: false, slowFalling: false };
  applyMotorEffectFlags(motor, p);
  assert.equal(motor.levitating, true);
  registerLevitateWard(() => true);
  applyMotorEffectFlags(motor, p);
  assert.equal(motor.levitating, false, 'Bat flight respects !levitateWarded()');
  registerLevitateWard(null);

  // Combat stamina mode: 2.0 FP/s drain -> 0 FP triggers flySink() without Winded lock
  setPref('fatigueMode', 'combat');
  let step = stepDruidBatFlight(p, 1.0, { airborne: true });
  assert.equal(step.sinking, false);
  assert.equal(p.fatigue, 3 * FATIGUE_MULTIPLIER);
  step = stepDruidBatFlight(p, 2.0, { airborne: true });
  assert.equal(p.fatigue, 0);
  assert.equal(step.sinking, true);
  assert.equal(isDruidFlySinking(), true);
  assert.ok(flySink() >= DRUID_BAT_SINK_RATE);

  // Classic stamina mode: 1 MP / 3s -> 0 MP triggers flySink()
  setPref('fatigueMode', 'classic');
  p.spellPoints = 2;
  stepDruidBatFlight(p, 0.1, { airborne: false }); // reset carry on perch
  assert.equal(isDruidFlySinking(), false);
  step = stepDruidBatFlight(p, 3.0, { airborne: true });
  assert.equal(p.spellPoints, 1);
  assert.equal(step.sinking, false);
  step = stepDruidBatFlight(p, 3.0, { airborne: true });
  assert.equal(p.spellPoints, 0);
  assert.equal(step.sinking, true);
  assert.ok(flySink() >= DRUID_BAT_SINK_RATE);

  // Mid-air manual revert -> 4.0s Feather-Fall grace & player.slowFalling = true
  const rev = revertDruidForm(p, { airborne: true, nowMs: 10_000 });
  assert.equal(rev.featherGrace, true);
  assert.equal(p.maxHealth, 100, 'base maxHealth restored on revert');
  assert.equal(isDruidFeatherGrace(p, 10_000 + 3900), true);
  assert.equal(isDruidFeatherGrace(p, 10_000 + DRUID_FEATHER_GRACE_S * 1000 + 1), false);

  // Mid-air live toggle-OFF of feat:dff-way-druid-shapeshift -> reverts + 4.0s Feather-Fall!
  shiftDruidForm(p, 'bat', { nowMs: 20_000 });
  assert.equal(activeDruidFormId(p), 'bat');
  setPref('dffWayDruidShapeshift', false);
  assert.equal(activeDruidFormId(p), null);
  assert.equal(mwViewDruidForcedThird(), false);
  assert.equal(isDruidFeatherGrace(p), true, 'toggling shapeshift OFF mid-air grants 4.0s Feather-Fall');
  applyMotorEffectFlags(motor, p);
  assert.equal(motor.slowFalling, true);

  // Mid-air KO via druidHost.tick -> auto-reverts + 4.0s Feather-Fall!
  setPref('dffWayDruidShapeshift', true);
  p.health = 65;
  shiftDruidForm(p, 'bat', { nowMs: 30_000 });
  const host = createDruidHost({
    playerEntity: () => p,
    isAirborne: () => true,
  });
  p.health = 0;
  host.tick(0.05, { nowMs: 30_500 });
  assert.equal(activeDruidFormId(p), null);
  assert.equal(isDruidFeatherGrace(p, 31_000), true, 'KO mid-air grants 4.0s Feather-Fall');
});

// ── 3. builtinArmorSkills Skip & 4-Mode combatStamina Parity ─────────────────

test('builtinArmorSkills skips hit-XP in Wolf/Bear/Bat (allows human & Spriggan) and 4-mode combatStamina parity holds', () => {
  setPref('dffArmorSkills', true);
  setPref('fatigueMode', 'combat');

  const p = makePlayer({
    stats: { strength: 50, intelligence: 50, willpower: 50, agility: 50, endurance: 50, personality: 50, speed: 50, luck: 50 },
    skills: new Array(35).fill(0),
    customSkills: { 'dff:heavy_armor': 20 },
    skillUses: {},
  });
  // Equip full Plate armor to test both armor XP skip and armorRegenPenalty skip
  const plateSlots = [
    EQUIP_SLOTS.Head,
    EQUIP_SLOTS.ChestArmor,
    EQUIP_SLOTS.RightArm,
    EQUIP_SLOTS.LeftArm,
    EQUIP_SLOTS.LegsArmor,
    EQUIP_SLOTS.Gloves,
    EQUIP_SLOTS.Feet,
  ];
  const eq = equipTableOf(p);
  for (const sl of plateSlots) {
    eq[sl] = { group: 'Armor', templateIndex: 102, material: 0x0202, nativeMaterialValue: 0x0202 };
  }

  swearDruidAtRank(4, p);
  assert.ok(armorRegenPenalty(p) > 0, 'heavy plate imposes armor regen penalty in mortal form');

  // Wolf, Bear, Bat skip both armor hit-XP and armor regen penalty
  for (const fId of ['wolf', 'bear', 'bat']) {
    shiftDruidForm(p, fId, { noToggle: true });
    assert.equal(isDruidBeastClawForm(p), true);
    assert.equal(armorRegenPenalty(p), 0, `${fId} skips armorRegenPenalty`);
    const beforeUses = p.skillUses?.['dff:heavy_armor'] ?? 0;
    onArmorSkillStruck(makeFoe(), p, 20, { struckPart: 3 });
    assert.equal(p.skillUses?.['dff:heavy_armor'] ?? 0, beforeUses, `${fId} skips armor hit-XP`);
  }

  // Spriggan does NOT skip armor systems
  shiftDruidForm(p, 'spriggan', { noToggle: true });
  assert.equal(isDruidBeastClawForm(p), false);
  assert.ok(armorRegenPenalty(p) > 0, 'Spriggan keeps armorRegenPenalty');

  // Exact flat claw costs in combat mode (4.0 / 7.5 / 3.0 / 4.5 FP) and light mode (0.6x)
  for (const [fId, expectedFp] of /** @type {const} */ ([['wolf', 4.0], ['bear', 7.5], ['bat', 3.0], ['spriggan', 4.5]])) {
    shiftDruidForm(p, fId, { noToggle: true });
    setPref('fatigueMode', 'combat');
    const cRaw = combatSwingCost(null, p);
    assert.equal(cRaw, Math.round(expectedFp * FATIGUE_MULTIPLIER), `${fId} combat claw cost = ${expectedFp} FP`);

    setPref('fatigueMode', 'light');
    const lRaw = combatSwingCost(null, p);
    assert.equal(lRaw, Math.round(expectedFp * 0.6 * FATIGUE_MULTIPLIER), `${fId} light claw cost = 0.6x`);
  }

  // Wolf sprint: 0 OOC drain, 0.65x in-combat drain
  setPref('fatigueMode', 'combat');
  shiftDruidForm(p, 'wolf', { noToggle: true });
  assert.equal(runSpeedMult(), DRUID_FORMS.wolf.speedMult);
  p.fatigue = 100 * FATIGUE_MULTIPLIER;
  stepCombatStamina(0.1, { entity: p, sprinting: true, inCombat: false });
  assert.equal(p.fatigue, 100 * FATIGUE_MULTIPLIER, 'Wolf OOC sprint costs 0 stamina');

  const fStart = p.fatigue;
  stepCombatStamina(0.1, { entity: p, sprinting: true, inCombat: true });
  const wolfCombatDrain = fStart - p.fatigue;
  revertDruidForm(p);
  resetCombatStamina();
  p.fatigue = fStart;
  stepCombatStamina(0.1, { entity: p, sprinting: true, inCombat: true });
  const mortalCombatDrain = fStart - p.fatigue;
  assert.ok(wolfCombatDrain > 0 && wolfCombatDrain < mortalCombatDrain * 0.72, 'Wolf combat sprint is ~0.65x mortal drain');
});

// ── 4. Multi-Source Night Vision (`registerNightVisionSource`) ───────────────

test('Wolf and Bat contribute 0.22 Night Vision via renderer.js multi-source registry', () => {
  const p = makePlayer();
  swearDruidAtRank(4, p);

  const fakeRenderer = Object.create(Renderer.prototype);
  fakeRenderer._decA = new Float32Array(3);
  fakeRenderer._sunScale = 0; // Night / dungeon lighting
  const dark = [0.05, 0.05, 0.05];

  const baseOut = [...fakeRenderer._nvAmb(dark)];
  assert.ok(baseOut[0] < 0.1, 'no night vision in mortal form');

  shiftDruidForm(p, 'wolf', { noToggle: true });
  const wolfOut = [...fakeRenderer._nvAmb(dark)];
  assert.ok(wolfOut[0] > 0.18 && wolfOut[2] > 0.22, 'Wolf lifts dark ambient via 0.22 night vision source');

  shiftDruidForm(p, 'bear', { noToggle: true });
  const bearOut = [...fakeRenderer._nvAmb(dark)];
  assert.ok(bearOut[0] < 0.1, 'Bear does not grant night vision');

  shiftDruidForm(p, 'bat', { noToggle: true });
  const batOut = [...fakeRenderer._nvAmb(dark)];
  assert.ok(batOut[0] > 0.18 && batOut[2] > 0.22, 'Bat lifts dark ambient via 0.22 night vision source');
});

// ── 5. Primal Resonance Lv. 1–40 & Dual-Core Combat Parity (formulas + pcaao)

test('Primal Resonance Lv.1-40 scales AR, claw skill, material pen, 40% enchant resonance, Wolf flanking & Bat/Spriggan vulnerabilities in BOTH stock and PCAAO', () => {
  const p = makePlayer({ level: 1 });
  p.skills[SKILLS.HandToHand] = 20;
  p.skills[SKILLS.Alteration] = 80; // round(80 * 0.85) = 68 > 20
  p.skills[SKILLS.Restoration] = 40;
  const eq = equipTableOf(p);
  eq[EQUIP_SLOTS.RightHand] = {
    group: 'Weapons',
    templateIndex: 118,
    material: WEAPON_MATERIALS.Daedric,
    enchantments: [{ type: 1 }, { type: 2 }],
  };

  swearDruidAtRank(1, p);
  shiftDruidForm(p, 'wolf', { noToggle: true });
  // Rank I Druid fold grants +2 Alteration (80 -> 82), round(82 * 0.85) = 70
  assert.equal(druidClawSkill(p), 70, 'claw skill takes max(H2H, 0.85*Alt, 0.75*Rest) including Druid fold');
  assert.equal(druidClawMaterial(p), WEAPON_MATERIALS.Iron, 'Lv.1 Rank I = Iron');
  assert.equal(druidArmorRating(p, 'wolf'), 6 + 0 + 8, 'Lv.1 Alt 82 Wolf AR = 14');

  const ench = druidMainHandEnchantResonance(p);
  assert.equal(ench.hasEnchant, true);
  assert.equal(ench.factor, 0.40);
  assert.ok(ench.bonusDamage >= 1);

  // Level 40 Rank V -> Daedric pen, Primal Evolution (+3 natural AR, +10% claw dmg), Tide-Skin
  p.level = 40;
  setWayRankDirect('druid', 5);
  assert.equal(hasPrimalEvolution(p), true);
  assert.equal(hasTideSkin(p), true);
  assert.equal(swimSpeedModMult(), 1.6);
  assert.equal(druidClawMaterial(p), WEAPON_MATERIALS.Daedric);
  assert.ok(druidArmorRating(p, 'bear') >= 12 + 3 + 24 + 8);
  assert.equal(druidArmorRating(p, 'bat'), 6, 'Bat AR strictly capped <= 6 even at Lv.40');

  // Argonian gets Tide-Skin at Rank III
  const arg = makePlayer({ raceId: RACES.Argonian });
  setWayRankDirect('druid', 3);
  assert.equal(hasTideSkin(arg), true);
  assert.equal(hasTideSkin(p), false);

  // Dual-core material penetration + Wolf +25% flanking (Wild-Bond target AND Ranger Quarry)
  setWayRankDirect('druid', 5);
  const daedra = makeFoe({ id: 'daedra-1', minMetalToHit: WEAPON_MATERIALS.Mithril, health: 200, maxHealth: 200 });
  const fixedRolls = () => 0.05;

  // Test BOTH stock formulas.js AND PCAAO
  for (const usePcaao of [false, true]) {
    registerFormulaOverride('calculateAttackDamage', usePcaao ? pcaaoAttackDamage : null);

    // Base Wolf claw hit penetrates Mithril minMetalToHit via Daedric Primal Resonance!
    setWildBondTargetChecker(null);
    clearActiveQuarry();
    const baseDmg = calculateAttackDamage(p, daedra, { weapon: null, rolls: fixedRolls });
    assert.ok(baseDmg > 0, `${usePcaao ? 'PCAAO' : 'stock'}: Rank V Wolf claws penetrate Mithril immunity`);

    // Wild-Bond target flanking (+25%)
    setWildBondTargetChecker((tgt) => tgt === daedra);
    const bondDmg = calculateAttackDamage(p, daedra, { weapon: null, rolls: fixedRolls });
    assert.ok(bondDmg > baseDmg, `${usePcaao ? 'PCAAO' : 'stock'}: Wolf +25% flanking vs Wild-Bond target`);

    // Ranger Quarry flanking (+25%) requires active Ranger Quarry mark
    discoverWay('ranger', { silent: true });
    swearWay('ranger', { entity: p, silent: true });
    setWildBondTargetChecker(null);
    setActiveQuarry(daedra, { nowMs: Date.now() });
    const quarryDmg = calculateAttackDamage(p, daedra, { weapon: null, rolls: fixedRolls });
    assert.ok(quarryDmg > baseDmg, `${usePcaao ? 'PCAAO' : 'stock'}: Wolf +25% flanking vs Ranger Quarry`);
    clearActiveQuarry();

    // Giant Bat incoming +50% Arrow vulnerability
    shiftDruidForm(p, 'bat', { noToggle: true });
    const archer = makeFoe({ isPlayer: false, skills: new Array(35).fill(80) });
    const bow = { group: 'Weapons', templateIndex: 130, material: WEAPON_MATERIALS.Steel };
    const batArrowDmg = calculateAttackDamage(archer, p, { weapon: bow, arrowTemplate: 131, rolls: fixedRolls });
    revertDruidForm(p);
    const mortalArrowDmg = calculateAttackDamage(archer, p, { weapon: bow, arrowTemplate: 131, rolls: fixedRolls });
    assert.ok(
      batArrowDmg >= Math.round(mortalArrowDmg * 1.35),
      `${usePcaao ? 'PCAAO' : 'stock'}: Bat takes +50% arrow damage (${batArrowDmg} vs ${mortalArrowDmg})`,
    );
    shiftDruidForm(p, 'wolf', { noToggle: true });
  }

  // Spriggan casting mods, non-lethal Briar Thorns, and foot speed
  shiftDruidForm(p, 'spriggan', { noToggle: true });
  assert.equal(isDruidCastingForm(p), true);
  assert.equal(isPeacefulToBeasts(p), true);
  assert.equal(footSpeedMult(), DRUID_FORMS.spriggan.speedMult);
  assert.deepEqual(druidSprigganCastMods(p), { active: true, canCast: true, costMult: 0.75, castSpeedMult: 1.2 });
  assert.equal(druidSprigganThornsDamage({ health: 2 }, p, 50), 1, 'Briar Thorns always non-lethal (>= 1 HP left)');
  assert.equal(druidSprigganThornsDamage({ health: 1 }, p, 50), 0, 'Briar Thorns deals 0 at 1 HP');
  assert.equal(druidIncomingDamageMult(p, { isFire: true }).dmgMult, 1.25);

  shiftDruidForm(p, 'wolf', { noToggle: true });
  assert.equal(isDruidCastingForm(p), false);
  assert.equal(druidSprigganCastMods(p).canCast, false);
});

// ── 6. Supernatural Compatibility: Lycanthropy, Vampirism, Lichdom, Apotheosis

test('Supernatural compatibility: zero racialOverride writes, Lycanthropy full-moon auto-revert/lock, Vampire moonlight regen, Lich soft tension & Apotheosis stacking', () => {
  const p = makePlayer({ maxHealth: 100, health: 50, maxSpellPoints: 100, spellPoints: 50 });
  swearDruidAtRank(5, p);

  // Zero writes to racialOverride / isInBeastForm / apotheosis
  shiftDruidForm(p, 'wolf', { noToggle: true });
  assert.equal(p.racialOverride, undefined);
  assert.equal(p.racialOverridePending, undefined);
  assert.equal(p.isInBeastForm, undefined);

  // Ascended God (Rule 26) stacks freely with Druid wild forms!
  p.apotheosis = { ascended: true, faith: 400 };
  assert.equal(canShiftIntoForm(p, 'bear').ok, true);
  shiftDruidForm(p, 'bear', { noToggle: true });
  assert.equal(activeDruidFormId(p), 'bear');
  assert.equal(p.apotheosis.ascended, true);

  // Lycanthropy full-moon forced transform silently reverts Druid form first, then locks Druid forms
  p.activeEffects = [{
    kind: 'racialOverride',
    racial: 'lycanthropy',
    isTransformed: false,
    lastCastMorphSelf: -99999,
    ended: false,
  }];
  const lycanRes = morphSelf(p, { force: true, nowMinutes: 50000 });
  assert.equal(lycanRes.ok, true);
  assert.equal(activeDruidFormId(p), null, 'full-moon Lycanthropy silently reverted Druid form');
  const blocked = canShiftIntoForm(p, 'wolf');
  assert.equal(blocked.ok, false);
  assert.equal(blocked.reason, 'lycanthropy');
  p.activeEffects = [];

  // Vampire Spriggan regens under moonlight, NOT sunlight
  p.health = 50;
  p.spellPoints = 50;
  p.activeEffects = [{ kind: 'racialOverride', racial: 'vampirism', clan: 'berne', ended: false }];
  shiftDruidForm(p, 'spriggan', { noToggle: true });
  const sunRes = stepDruidSprigganRegen(p, 1.0, { isOutdoors: true, isSunlit: true, isNight: false });
  assert.equal(sunRes.active, false, 'Vampire Spriggan does not regen in sunlight');
  const moonRes = stepDruidSprigganRegen(p, 1.0, { isOutdoors: true, isSunlit: false, isNight: true });
  assert.equal(moonRes.active, true);
  assert.equal(moonRes.moonlight, true);
  assert.equal(moonRes.healedHp, 2);
  assert.equal(moonRes.restoredMp, 3);

  // Lich soft tension: can still shift, -15% Spriggan heal, grove consecration gated by taint OR Mortal Disguise
  p.activeEffects = [{ kind: 'racialOverride', racial: 'lichdom', ended: false }];
  p.necroTaint = 80; // DEFILER+
  assert.equal(canShiftIntoForm(p, 'spriggan').ok, true, 'Lich is NOT blocked from shifting');
  const lichRegen = stepDruidSprigganRegen(p, 1.0, { isOutdoors: true, isSunlit: true, isNight: false });
  assert.equal(lichRegen.lichMult, 0.85);
  assert.equal(canConsecrateGrove(p).ok, false, 'High necroTaint Lich cannot consecrate grove unmasked');

  // With Mortal Disguise active, Lich CAN consecrate grove
  p.activeEffects.push({ kind: 'disguise', key: '54,255', ended: false });
  assert.equal(canConsecrateGrove(p).ok, true);
});

// ── 7. druidHost.js: 3D/2D Switching, Sonar/Howl/Roar, Commune, Weather, Town

test('druidHost.js: TDZ-safe construction, 3D cache vs 2D 8-angle MobileUnit, Bat Sonar -> onAerialSonarPulse, Pack Howl, Bear Roar, Commune, Weather Harmony & Town 10s warning', async () => {
  let getterTouchedDuringCtor = false;
  const p = makePlayer({ health: 100, maxHealth: 100 });
  discoverWay('druid', { silent: true });
  discoverWay('ranger', { silent: true });
  swearWay('druid', { entity: p, silent: true });
  swearWay('ranger', { entity: p, silent: true });
  setWayRankDirect('druid', 4);
  setWayRankDirect('ranger', 2);
  setActiveSynergy('wyrd_warden');

  const sounds = [];
  const messages = [];
  const decals = [];
  let weather = 'thunder';
  let inTown = false;
  let inKynareth = false;
  let townAlarmCount = 0;
  let howlHealCalls = 0;
  let roarStaggered = 0;
  const creatureCalls = [];
  let thirdCreatureUp = false;

  const foes = [
    { id: 'f1', dead: false, ai: { feet: [10, 0, 0] }, entity: makeFoe({ name: 'Skeever' }) },
    { id: 'f2', dead: false, ai: { feet: [42, 0, 0] }, entity: makeFoe({ name: 'Stalker' }) }, // within Wyrd-Warden 47.25m sonar!
    { id: 'f3', dead: false, ai: { feet: [5, 0, 0] }, entity: makeFoe({ name: 'Bandit' }) },
  ];

  const trackingHost = createTrackingHost({
    playerEntity: () => p,
    playerPos: () => [0, 0, 0],
    foes: () => foes,
  });

  const fakeFpArm = {
    thirdCreatureActive: () => thirdCreatureUp,
    async setThirdCreature(ids, scale) {
      creatureCalls.push({ ids, scale });
      thirdCreatureUp = Boolean(ids && ids.length);
      return { ok: true };
    },
  };

  let ctorDone = false;
  const host = createDruidHost({
    playerEntity: () => { if (!ctorDone) getterTouchedDuringCtor = true; return p; },
    playerPos: () => [0, 0, 0],
    playerYaw: () => 0,
    cameraPos: () => [0, 2, -4],
    isAirborne: () => false,
    isNight: () => false,
    isOutdoors: () => true,
    isSunlit: () => true,
    weatherKind: () => weather,
    setWeatherKind: (next) => { weather = next; },
    nowMinutes: () => 10_000,
    inTown: () => inTown,
    inKynarethOrCoven: () => inKynareth,
    inCityDefense: () => false,
    foes: () => foes,
    herbs: () => [{ id: 'h1', pos: [12, 0, 4] }],
    natureDisturbances: () => [{ id: 'd1', pos: [20, 0, 15] }],
    waterSummary: () => ({ rivers: [{ id: 'r1' }], lakes: [] }),
    trackingHost: () => trackingHost,
    impactFx: () => ({ _decal: (look, at, opts) => decals.push({ look, at, opts }) }),
    playSound: (clip) => sounds.push(clip),
    say: (msg) => messages.push(msg),
    onTownAlarm: () => { townAlarmCount++; },
    onHowlHealBeasts: () => { howlHealCalls++; return 1; },
    onRoarStagger: ({ foes: hit }) => { roarStaggered = hit.length; },
    fpArm: () => fakeFpArm,
    use3dCreature: () => true,
  });
  ctorDone = true;
  assert.equal(getterTouchedDuringCtor, false, 'HOST-SPLIT TDZ safe: zero synchronous deps getter calls');

  // Shift into Bat -> ALWAYS 2D MobileUnit (no 3D creature swap), Echolocation fires SOUND 125 + FX_SHAPE.ring + onAerialSonarPulse!
  setPref('mwPlayerTp', true);
  host.shiftForm('bat', { nowMs: 1000 });
  await Promise.resolve();
  assert.equal(thirdCreatureUp, false, 'Bat never mounts 3D creature rig');

  const queued = [];
  const fakeRenderer = { queueCharacterSprite: (rec) => queued.push(rec) };
  assert.equal(host.draw2dBody(fakeRenderer, { feet: [0, 0, 0], eye: [0, 2, -4], yaw: 0 }), true);
  assert.equal(queued.length, 1);
  assert.equal(queued[0].archive, 258, 'Bat renders TEXTURE.258');
  assert.equal(host.last2dPose?.orientation, druidBillboardOrientation(0, [0, 0, 0], [0, 2, -4]));

  // NaN guard in draw2dBody
  assert.equal(host.draw2dBody(fakeRenderer, { feet: [NaN, 0, 0], eye: [0, 2, -4], yaw: 0 }), false);

  // Bat Echolocation with Wyrd-Warden (+35% = 47.25m) detects f1, f2 (42m!), f3 AND auto-locks Quarry via onAerialSonarPulse!
  const sonar = host.triggerFormAbility({ nowMs: 2000 });
  assert.equal(sonar.ok, true);
  assert.equal(sonar.detected, 3);
  assert.equal(sonar.quarryLocked, true, 'Wyrd-Warden sonar auto-locks nearest foe as Quarry');
  assert.ok(sounds.includes(125), 'Echolocation plays SOUND 125');
  assert.ok(decals.some((d) => d.opts.shape === FX_SHAPE.ring), 'Echolocation spawns FX_SHAPE.ring');

  // Compass pool isolation: _druidSensePool never clobbers _trackPool
  host.setExternalSenseMarks('herbHost', [{ mark: 'way_druid', at: [12, 0, 4], reach: 45 }]);
  const druidPts = host.compassSensePoints([0, 0, 0], 2500);
  const trackPts = trackCompassPoints([{ mark: 'way_quarry', at: [5, 0, 0], d: 5, reach: 60 }]);
  assert.ok(druidPts && druidPts.length >= 1);
  assert.ok(trackPts && trackPts.length === 1);
  assert.notEqual(druidPts, trackPts, 'isolated zero-GC compass pools');

  // Shift into Wolf -> 3D MW creature swap when mwPlayerTp ON, Pack Howl plays SOUND 143 & heals beasts
  host.shiftForm('wolf', { nowMs: 3000 });
  await Promise.resolve();
  assert.equal(thirdCreatureUp, true);
  assert.deepEqual(creatureCalls.at(-1)?.ids, ['bm_wolf_grey', 'bm_wolf_red']);
  const howl = host.triggerFormAbility({ nowMs: 4000 });
  assert.equal(howl.ok, true);
  assert.ok(sounds.includes(143), 'Pack Howl plays SOUND 143');
  assert.equal(howlHealCalls, 1);

  // Shift into Bear -> Bear Roar staggers foes within 8m (f3 at 5m)
  host.shiftForm('bear', { nowMs: 5000 });
  const roar = host.triggerFormAbility({ nowMs: 6000 });
  assert.equal(roar.ok, true);
  assert.equal(roarStaggered, 1);

  // Weather Harmony (Rank III+, 1/day): thunder -> rain, second call blocked by cooldown
  const wh1 = host.weatherHarmony({ nowMinutes: 10_000 });
  assert.equal(wh1.ok, true);
  assert.equal(weather, 'rain');
  const wh2 = host.weatherHarmony({ nowMinutes: 10_100 });
  assert.equal(wh2.ok, false);
  assert.equal(wh2.reason, 'cooldown');

  // Commune with the Land (2s OOC channel, 1/h, reads Wave 3 { rivers, lakes })
  assert.equal(host.communeWithLand({ inCombat: true }).ok, false);
  const com = host.communeWithLand({ nowMinutes: 10_000, nowMs: 7000 });
  assert.equal(com.ok, true);
  assert.equal(host.isCommuning, true);
  host.tick(2.1, { nowMs: 9100, nowMinutes: 10_000 });
  assert.equal(host.isCommuning, false);
  assert.ok(messages.some((m) => m.includes('fresh water nearby')));

  // Town 10s guard warning (exempting Kynareth temple)
  inTown = true;
  inKynareth = true;
  host.tick(12, { nowMs: 21_100 });
  assert.equal(townAlarmCount, 0, 'Kynareth temple exempt from town guard alarm');

  inKynareth = false;
  host.tick(5, { nowMs: 26_100 });
  assert.equal(townAlarmCount, 0, 'no alarm before 10s warning expires');
  host.tick(DRUID_TOWN_WARN_S, { nowMs: 36_100 });
  assert.equal(townAlarmCount, 1, 'town alarm fires after 10s in wild shape');

  // Auto-revert on friendly Talk + seasonal attunement check
  host.onAutoRevertEvent('friendly_talk');
  assert.equal(activeDruidFormId(p), null);

  // Seasonal attunement reads real calendar dateFromClassicMinutes (Winter = 3 vs Summer = 2)
  const winter = druidSeasonalAttunement(0, 'rain');
  const summer = druidSeasonalAttunement(180 * 1440, 'sunny');
  assert.notEqual(winter.season, summer.season, 'seasonValue advances with classic game minutes');
  assert.equal(winter.rainy, true);
  assert.equal(winter.herbYieldBonus, 1);

  // Innate Hotbar abilities & HUD chips clean up cleanly
  ensureDruidInnateAbilities(p);
  assert.ok(p.spells.some((s) => s.tag === DRUID_INNATE_TAGS.wolf));
  assert.equal(druidFormHudChips(p, 50_000).length, 0, '0 idle HUD chips in mortal form');
  stripDruidInnateAbilities(p);
  assert.equal(p.spells.some((s) => s.tag === DRUID_INNATE_TAGS.wolf), false);

  host.dispose();
});

// ── 8. Regression: Real WebGL2 draw2dBody, Spriggan Cast/Thorns & PCAAO Silver-Bodkin ─

test('W3-REG1: draw2dBody uses createBillboardBatch + finite camRight/camUp on real-shape WebGL2 renderer (never hijacks queueCharacterSprite)', async () => {
  const p = makePlayer({ maxHealth: 100, health: 100 });
  swearDruidAtRank(4, p);
  setPref('mwPlayerTp', false);

  let spriteQueueCalls = 0;
  /** @type {Array<{ batches: any[], camRight: any, camUp: any }>} */
  const bbCalls = [];
  const fakeTex = {
    getFrameCount: () => 4,
    getSize: () => ({ width: 32, height: 32 }),
    getScale: () => ({ x: 0, y: 0 }),
  };
  const realShapeRenderer = {
    textures: new Set(),
    queueCharacterSprite() {
      spriteQueueCalls++;
      return false;
    },
    createBillboardBatch(archive, record, size) {
      return { archive, record, size: { ...size }, origin: [0, 0, 0], bounds: [0, 0, 0, 1] };
    },
    drawBillboards(batches, camRight, camUp) {
      bbCalls.push({ batches, camRight: [...camRight], camUp: [...camUp] });
    },
  };

  const host = createDruidHost({
    playerEntity: () => p,
    playerPos: () => new Float32Array([4, 0, 6]),
    playerYaw: () => 0.4,
    cameraPos: () => new Float32Array([4, 2, 2]),
    getTexture: async () => fakeTex,
    uploadRecordFrame: (arc, rec, fr) => realShapeRenderer.textures.add(`${arc}_${rec}#${fr}`),
  });

  host.shiftForm('bat', { nowMs: 1000 });
  // Prime async texture load
  host.draw2dBody(realShapeRenderer, { feet: [4, 0, 6], eye: [4, 2, 2], yaw: 0.4 });
  await Promise.resolve();
  await Promise.resolve();

  const drew = host.draw2dBody(realShapeRenderer, { feet: [4, 0, 6], eye: [4, 2, 2], yaw: 0.4 });
  assert.equal(drew, true, 'real-shape renderer draws 2D Bat via billboard batch');
  assert.equal(spriteQueueCalls, 0, 'NEVER passes 2D billboard object into 3D MW queueCharacterSprite');
  assert.equal(bbCalls.length, 1);
  assert.equal(bbCalls[0].batches[0].castOnly, false);
  assert.equal(bbCalls[0].camRight.every(Number.isFinite), true, 'camRight is strictly finite');
  assert.equal(bbCalls[0].camUp.every(Number.isFinite), true, 'camUp is strictly finite');
  host.dispose();
});

test('W3-REG2: Thorn Spriggan live-wires -25% spell cost, +20% cast speed & non-lethal 18% Briar Thorns via engine registries', () => {
  const p = makePlayer({ maxHealth: 100, health: 100 });
  swearDruidAtRank(4, p);

  const testSpell = {
    name: 'Test Heal',
    rangeType: 0,
    element: 4,
    effects: [{ type: 10, subType: 255, magnitudeBaseMin: 20, magnitudeBaseMax: 20, magnitudePlusMin: 0, magnitudePlusMax: 0, magnitudePerLevel: 1, durationBase: 0, durationPlus: 0, durationPerLevel: 1, chanceBase: 0, chancePlus: 0, chancePerLevel: 1 }],
  };
  const humanCost = calculateCastCost(testSpell, p, { online: false }).sp;
  const humanRate = castRate(p);

  shiftDruidForm(p, 'spriggan', { nowMs: 1000 });
  const sprigCost = calculateCastCost(testSpell, p, { online: false }).sp;
  const sprigRate = castRate(p);
  assert.ok(sprigCost < humanCost, `Spriggan reduces spell cost (${sprigCost} < ${humanCost})`);
  assert.ok(sprigRate > humanRate + 0.15, `Spriggan raises cast rate by +20% (${sprigRate} vs ${humanRate})`);

  // Briar Thorns fires automatically via registerPlayerStruckListener and is strictly non-lethal
  const attacker = makeFoe({ health: 50, maxHealth: 50, skills: new Array(35).fill(95) });
  const dmg = calculateAttackDamage(attacker, p, { rolls: () => 0.01, toHitMod: 100, damageMod: 25 });
  assert.ok(dmg > 0);
  assert.ok(attacker.health < 50 && attacker.health >= 1, `Briar Thorns reflected damage (foe HP ${attacker.health})`);

  // Non-lethal check at low attacker HP
  attacker.health = 2;
  calculateAttackDamage(attacker, p, { rolls: () => 0.01, toHitMod: 100, damageMod: 40 });
  assert.equal(attacker.health, 1, 'Briar Thorns never kills attacker (leaves >= 1 HP)');
});

test('W3-REG3: PCAAO applies Ranger Silver-Bodkin materialOverride to weapon to-hit parity', () => {
  const p = makePlayer({ level: 10 });
  const foe = makeFoe({ minMetalToHit: WEAPON_MATERIALS.Silver, armorValues: new Array(7).fill(0) });
  const ironBow = { group: 'Weapons', templateIndex: 130, material: WEAPON_MATERIALS.Iron, flags: 0, currentCondition: 500, maxCondition: 500 };

  const notesPlain = { diag: { toHitParts: {}, damage: {} } };
  pcaaoAttackDamage(p, foe, { weapon: ironBow, rolls: () => 0.05, notes: notesPlain });

  const notesSilver = { diag: { toHitParts: {}, damage: {} } };
  pcaaoAttackDamage(p, foe, {
    weapon: ironBow,
    rolls: () => 0.05,
    notes: notesSilver,
    rangerBow: { active: true, materialOverride: WEAPON_MATERIALS.Mithril, dmgMult: 1, armorPiercePct: 0.3, toHitBonus: 0, cancelRRHoldPenalty: false },
  });
  assert.ok(
    notesSilver.diag.toHitParts.weaponMatToHit > notesPlain.diag.toHitParts.weaponMatToHit,
    `PCAAO Silver-Bodkin materialOverride boosts weaponMatToHit (${notesSilver.diag.toHitParts.weaponMatToHit} > ${notesPlain.diag.toHitParts.weaponMatToHit})`,
  );
});

test('W3-POLISH #10a: Mid-air QuickLoad / Save-Load arms 4.0s Feather-Fall safety and live rituals shift Druid harmony', async () => {
  const { armAirborneLoadFeatherSafety } = await import('../../src/systems/ways/druidForms.js');
  const { getWayEntry } = await import('../../src/systems/ways/waysStore.js');

  const p = makePlayer({ maxHealth: 100, health: 100 });
  swearDruidAtRank(3, p);

  // Grounded or low load does NOT arm Feather-Fall
  resetDruidRuntime();
  assert.equal(armAirborneLoadFeatherSafety({ grounded: true, heightAboveGround: 10, nowMs: 50_000 }), false);
  assert.equal(armAirborneLoadFeatherSafety({ grounded: false, heightAboveGround: 1.2, nowMs: 50_000 }), false);
  assert.equal(armAirborneLoadFeatherSafety({ grounded: false, heightAboveGround: 15, inWater: true, nowMs: 50_000 }), false);
  assert.equal(isDruidFeatherGrace(p, 50_500), false);

  // Airborne load (> 1.5m above ground) arms 4.0s Feather-Fall & player.slowFalling = true
  const msgs = [];
  const dh = createDruidHost({
    playerEntity: () => p,
    playerPos: () => [0, 25, 0],
    weatherKind: () => 'thunder',
    setWeatherKind: () => {},
    nowMinutes: () => 2000,
    say: (m) => msgs.push(m),
  });
  assert.equal(dh.checkAirborneLoadSafety({ grounded: false, heightAboveGround: 22, inWater: false, nowMs: 60_000 }), true);
  assert.equal(isDruidFeatherGrace(p, 60_000 + 3900), true, 'Feather-Fall active for 4.0s after mid-air load');
  assert.equal(isDruidFeatherGrace(p, 60_000 + DRUID_FEATHER_GRACE_S * 1000 + 1), false, 'Feather-Fall expires after 4.0s');

  const motor = { waterSurfaceY: null, swimming: false, levitating: false, waterWalking: false, slowFalling: false };
  armAirborneLoadFeatherSafety({ grounded: false, heightAboveGround: 10 });
  applyMotorEffectFlags(motor, p);
  assert.equal(motor.slowFalling, true, 'shared.js sets player.slowFalling=true during airborne-load Feather-Fall');

  // Commune with the Land & Weather Harmony shift Druid harmony live (and Commune blocks in combat)
  const beforeH = getWayEntry('druid').harmony;
  const combBlocked = dh.communeWithLand({ inCombat: true, nowMinutes: 2000 });
  assert.equal(combBlocked.ok, false);
  const commOk = dh.communeWithLand({ inCombat: false, nowMinutes: 2000, instant: true });
  assert.equal(commOk.ok, true);
  assert.ok(getWayEntry('druid').harmony > beforeH, 'Commune shifts Druid harmony upward');
  const afterCommH = getWayEntry('druid').harmony;
  const wOk = dh.weatherHarmony({ nowMinutes: 2000 });
  assert.equal(wOk.ok, true);
  assert.ok(getWayEntry('druid').harmony > afterCommH, 'Weather Harmony shifts Druid harmony upward');
  dh.dispose();

  // Regression (#1 & #3): dungeonContext feeds isDruidFeatherGrace & isDruidFlying, and waysHost treats Infinity raycast miss as 60m clearance
  const { readFileSync } = await import('node:fs');
  const { createWaysHost } = await import('../../src/scenes/ways/waysHost.js');
  const dunSrc = readFileSync(new URL('../../src/scenes/dungeonContext.js', import.meta.url), 'utf8');
  assert.match(dunSrc, /get playerSlowFalling\(\)[\s\S]{0,120}isDruidFeatherGrace\(playerEntity\)/, 'dungeonContext.playerSlowFalling honors isDruidFeatherGrace');
  assert.match(dunSrc, /playerLevitating:[\s\S]{0,120}isDruidFlying\(playerEntity\)/, 'dungeonContext.playerLevitating honors isDruidFlying');
  resetDruidRuntime();
  const shaftHost = createWaysHost({
    playerEntity: () => p,
    player: () => ({ grounded: false, swimming: false, pos: [0, 30, 0] }),
    collider: () => ({ raycast: () => Infinity }),
  });
  assert.equal(shaftHost.checkAirborneLoadSafety(), true, 'Infinity downward raycast miss (deep shaft, no heightAt) arms Feather-Fall');
  assert.equal(isDruidFeatherGrace(p), true);
  shaftHost.dispose();
});

// ── 8. Bear Form Intimidation in Bandit Holdups ──────────────────────────────

test('banditHoldup: Great Bear intimidation option gates on bear form & resolves loot/fled/fight', async () => {
  const { canHoldupBearIntimidate, resolveHoldupBearForm, HOLDUP_OUTCOME } =
    await import('../../src/systems/living/banditHoldup.js');
  const p = makePlayer({ stats: { strength: 60, intelligence: 50, willpower: 50, agility: 50, endurance: 50, personality: 50, speed: 50, luck: 50 } });
  discoverWay('druid', { silent: true });
  swearWay('druid', { entity: p, silent: true });
  setWayRankDirect('druid', 2);

  // Off in human / wolf form / Druid disabled
  assert.equal(canHoldupBearIntimidate(p), false);
  shiftDruidForm(p, 'wolf', { noToggle: true });
  assert.equal(canHoldupBearIntimidate(p), false);
  shiftDruidForm(p, 'bear', { noToggle: true });
  assert.equal(canHoldupBearIntimidate(p), true);
  setPref('dffWayDruid', false);
  assert.equal(canHoldupBearIntimidate(p), false, 'disabling Druid reverts & hides option');
  setPref('dffWayDruid', true);
  shiftDruidForm(p, 'bear', { noToggle: true });
  assert.equal(canHoldupBearIntimidate(p), true);

  // High roll (livingRolls uses roll-high; <5 is critical failure) -> peaceful victory with Harmony +4 & Deeds +8
  const win = resolveHoldupBearForm({ playerEntity: p, leader: { level: 3 }, regionIndex: 17, rng: () => 0.99 });
  assert.equal(win.bearIntimidated, true);
  assert.equal(win.harmonyDelta, 4);
  assert.equal(win.deedsDelta, 8);
  assert.equal(win.releaseSite, true);
  assert.ok(win.outcome === HOLDUP_OUTCOME.INTIMIDATED_LOOT || win.outcome === HOLDUP_OUTCOME.INTIMIDATED_FLED);

  // Low roll (<5 critical failure) with weak stats -> fight
  const weakP = makePlayer({ stats: { strength: 10, intelligence: 10, willpower: 10, agility: 10, endurance: 10, personality: 10, speed: 10, luck: 10 } });
  const lose = resolveHoldupBearForm({ playerEntity: weakP, leader: { level: 30 }, regionIndex: 17, rng: () => 0.01 });
  assert.equal(lose.startHostile, true);
  assert.equal(lose.outcome, HOLDUP_OUTCOME.FIGHT_FULL);
  assert.equal(lose.bearIntimidated, false);
});

test('ensureDruidInnateAbilities sets element=4, distinct icons, and dynamically renames form voice to Echolocation in Bat form', () => {
  const p = makePlayer({ level: 15 });
  swearDruidAtRank(4, p);
  ensureDruidInnateAbilities(p);
  const voice = () => p.spells.find((s) => s.tag === DRUID_INNATE_TAGS.ability);
  assert.equal(voice()?.element, 4, 'way innate spells use Magic (4), never Fire (0)');
  assert.equal(voice()?.name, 'Wild Form Voice');

  shiftDruidForm(p, 'bat', { noToggle: true });
  assert.equal(voice()?.name, 'Echolocation');

  shiftDruidForm(p, 'bear', { noToggle: true });
  assert.equal(voice()?.name, 'Bear Roar');

  shiftDruidForm(p, 'wolf', { noToggle: true });
  assert.equal(voice()?.name, 'Pack Howl');

  revertDruidForm(p, { silent: true });
  assert.equal(voice()?.name, 'Wild Form Voice');
});
