import test from 'node:test';
import assert from 'node:assert/strict';

import { setPref, resetPrefs } from '../../src/systems/uiPrefs.js';
import {
  FATIGUE_MODES,
  fatigueModeNow,
  isCombatStaminaActive,
  staminaSkillDiscount,
  combatSwingCost,
  combatBlockHitCost,
  combatShoveCost,
  combatParryRestore,
  combatTechniqueCost,
  combatJumpCost,
  effectiveMaxFatigue,
  fatigueReserveRatio,
  armorRegenPenalty,
  survivalRegenModifier,
  encumbranceStaminaMods,
  activeHostileFatigueRegenMult,
  exhaustedSwingSpeedMult,
  exhaustedDamageMult,
  isStaminaWinded,
  isStaminaExhausted,
  staminaAllowsSprint,
  bindCombatStaminaEntity,
  isEntityLich,
  isEntityVampire,
  isEntityTransformedWerecreature,
  noteStaminaSpend,
  noteOverEncumberedSprintAttempt,
  setStaminaCueListener,
  clearStaminaDelay,
  resetCombatStamina,
  stepCombatStamina,
  currentRegenPctPerSec,
  movementFatigueMult,
  warPortfolioCombatMult,
  getCombatStaminaHudState,
} from '../../src/combat/combatStamina.js';
import { swingFatigueCost, SWING_WEAPON_FATIGUE_LOSS, SWING_FATIGUE_COST } from '../../src/scenes/hostCombat.js';
import { getMeleeWeaponAnimTime } from '../../src/characters/weaponStates.js';
import { calculateAttackDamage } from '../../src/combat/formulas.js';
import { installPcaao, uninstallPcaao } from '../../src/combat/pcaao.js';
import {
  stepActiveBlock,
  resolveIncomingBlock,
  resetActiveBlock,
  BLOCK_PROFILES,
} from '../../src/combat/activeBlock.js';
import { applyVitalsChange, createVitalsRig, drawVitalsBars } from '../../src/ui/hud/hudVitals.js';
import { VITALS_CSS } from '../../src/ui/enhanced/enhancedPlusStyle.js';
import { checkMinionRebellion } from '../../src/systems/necromancy/minionController.js';
import { DIFFICULTY_PRESETS, difficultyPresetNow } from '../../src/systems/difficultyPresets.js';
import { FEATURES, resolveControl } from '../../src/systems/features.js';
import { WEAPONS, WEAPON_MATERIALS } from '../../src/characters/weapons.js';
import { EQUIP_SLOTS } from '../../src/systems/equip.js';
import { SKILLS } from '../../src/systems/skills.js';
import { RACES } from '../../src/systems/races.js';
import { FATIGUE_MULTIPLIER, maxFatigue } from '../../src/systems/statMods.js';
import { DISEASES } from '../../src/systems/diseases.js';
import { POISONS } from '../../src/systems/poisons.js';
import { SURVIVAL_PREF } from '../../src/systems/survival/switch.js';

function makePlayer(overrides = {}) {
  const stats = {
    strength: 50,
    intelligence: 50,
    willpower: 50,
    agility: 50,
    endurance: 50,
    personality: 50,
    speed: 50,
    luck: 50,
    ...(overrides.stats ?? {}),
  };
  const entity = {
    isPlayer: true,
    peer: false,
    level: 10,
    health: 100,
    maxHealth: 100,
    magicka: 50,
    maxMagicka: 50,
    fatigue: (stats.strength + stats.endurance) * FATIGUE_MULTIPLIER,
    stats,
    skills: new Array(35).fill(30),
    raceId: RACES.Breton,
    items: [],
    activeEffects: [],
    equip: { slots: new Array(27).fill(null) },
    ...overrides,
  };
  entity.stats = stats;
  return entity;
}

function makeWeapon(templateIndex, extra = {}) {
  return { group: 'Weapons', templateIndex, material: WEAPON_MATERIALS.Steel, ...extra };
}

test.beforeEach(() => {
  resetPrefs();
  resetCombatStamina();
  resetActiveBlock();
});

test('4-mode fatigueMode setting and difficulty preset linkage', () => {
  assert.deepEqual(FATIGUE_MODES, ['classic', 'classicPlus', 'light', 'combat']);
  assert.equal(fatigueModeNow(), 'combat', 'default mode is combat');
  assert.equal(isCombatStaminaActive(), true);

  const readRow = (id) => {
    const f = FEATURES.find((x) => x.id === id);
    const c = resolveControl(f);
    return c?.initial;
  };
  assert.equal(difficultyPresetNow(readRow)?.id, 'balanced');
  const classicPreset = DIFFICULTY_PRESETS.find((p) => p.id === 'classic');
  assert.equal(classicPreset.values['fatigue-mode'], 'classic');
  for (const id of ['balanced', 'veteran', 'hardcore']) {
    assert.equal(DIFFICULTY_PRESETS.find((p) => p.id === id).values['fatigue-mode'], 'combat');
  }

  // Mid-combat mode switch clears winded immediately
  const p = makePlayer({ fatigue: 0 });
  noteStaminaSpend(p, 64, { inCombat: true, triggerWinded: true });
  assert.equal(isStaminaWinded(), true);
  setPref('fatigueMode', 'classic');
  assert.equal(isStaminaWinded(), false);
  assert.equal(isCombatStaminaActive(), false);
});

test('swingFatigueCost honors all 4 modes', () => {
  const p = makePlayer();
  const sword = makeWeapon(WEAPONS.Longsword);

  setPref('fatigueMode', 'classic');
  assert.equal(swingFatigueCost(sword, p), SWING_WEAPON_FATIGUE_LOSS);

  setPref('fatigueMode', 'classicPlus');
  assert.equal(swingFatigueCost(sword, p), SWING_FATIGUE_COST);

  setPref('fatigueMode', 'light');
  const lightCost = swingFatigueCost(sword, p);

  setPref('fatigueMode', 'combat');
  const combatCost = swingFatigueCost(sword, p);
  assert.ok(combatCost > 250, `expected flat FP x64 combat cost, got ${combatCost}`);
  assert.ok(Math.abs(lightCost / combatCost - 0.6) < 0.05, `light should be ~0.6x combat (${lightCost} vs ${combatCost})`);
});

test('piecewise weapon skill discount: 0%@0, -10%@50, -25%@100, -35%@200', () => {
  assert.ok(Math.abs(staminaSkillDiscount(0) - 0) < 1e-9);
  assert.ok(Math.abs(staminaSkillDiscount(50) - 0.10) < 1e-9);
  assert.ok(Math.abs(staminaSkillDiscount(100) - 0.25) < 1e-9);
  assert.ok(Math.abs(staminaSkillDiscount(200) - 0.35) < 1e-9);
  assert.ok(Math.abs(staminaSkillDiscount(300) - 0.35) < 1e-9, 'clamped at 200');
});

test('weapon classes, Stendarr Hammer cap, Staff 1H, guns, werewolf, offhand, and races', () => {
  setPref('fatigueMode', 'combat');
  const p = makePlayer();
  const unarmed = combatSwingCost(null, p);
  const wraps = combatSwingCost({ group: 'Weapons', templateIndex: 563 }, p);
  const wolf = combatSwingCost(null, p, { isWerewolf: true });
  assert.equal(unarmed, wraps);
  assert.equal(unarmed, wolf);

  const dagger = combatSwingCost(makeWeapon(WEAPONS.Dagger), p);
  const longsword = combatSwingCost(makeWeapon(WEAPONS.Longsword), p);
  const claymore = combatSwingCost(makeWeapon(WEAPONS.Claymore), p);
  const staff = combatSwingCost(makeWeapon(WEAPONS.Staff), p);
  const bow = combatSwingCost(makeWeapon(WEAPONS.Long_Bow), p);
  const stendarr = combatSwingCost(makeWeapon(WEAPONS.Warhammer, { weightInKg: 85 }), p);
  const offhand = combatSwingCost(makeWeapon(WEAPONS.Longsword), p, { offHand: true });

  assert.ok(unarmed < dagger && dagger < longsword && longsword < claymore);
  assert.ok(staff < claymore, 'Staff uses 1H formula rather than heavy 2H');
  assert.equal(Math.round(bow / FATIGUE_MULTIPLIER), 7);
  assert.ok(stendarr < 28 * FATIGUE_MULTIPLIER, 'effWeight capped at 14 kg');
  assert.ok(Math.abs(offhand / longsword - 0.75) < 0.02);

  // Redguard swing discount (-30%) with no double-dip from movement fatigueLess
  const rg = makePlayer({ raceId: RACES.Redguard, _mods: { fatigueLess: 25 } });
  const br = makePlayer({ raceId: RACES.Breton });
  const rgCost = combatSwingCost(makeWeapon(WEAPONS.Longsword), rg);
  const brCost = combatSwingCost(makeWeapon(WEAPONS.Longsword), br);
  assert.ok(Math.abs(rgCost / brCost - 0.70) < 0.02, 'Redguard should be 0.70x swing (no fatigueLess double-dip)');

  // Imperial shield block/shove (-25%)
  const imp = makePlayer({ raceId: RACES.Imperial });
  imp.equip.slots[EQUIP_SLOTS.RightHand] = { group: 'Armor', templateIndex: 112, isShield: true };
  assert.ok(combatBlockHitCost(BLOCK_PROFILES.heavyShield, 20, imp) <= combatBlockHitCost(BLOCK_PROFILES.heavyShield, 20, br));
  assert.ok(combatShoveCost(BLOCK_PROFILES.heavyShield, imp) <= combatShoveCost(BLOCK_PROFILES.heavyShield, br));
});

test('Active Block pause safety, 0 FP raise, flat costs, +10% parry, and resetActiveBlock', () => {
  setPref('fatigueMode', 'combat');
  setPref('activeBlock', true);
  const p = makePlayer();
  const startFat = p.fatigue;
  const shield = { group: 'Armor', templateIndex: 112, isShield: true };

  // Raising block costs 0 FP in Combat Stamina
  stepActiveBlock(0.016, { inputHeld: true, entity: p, shield });
  assert.equal(p.fatigue, startFat, 'raising block costs 0 FP');

  // Drop block -> parryRearmCooldown = 0.5s, must NOT tick down while paused
  stepActiveBlock(0.016, { inputHeld: false, entity: p, shield });
  stepActiveBlock(0.5, { inputHeld: false, entity: p, shield, paused: true });
  stepActiveBlock(0.016, { inputHeld: true, entity: p, shield });
  // Parry window should be 0 because paused did NOT drain parryRearmCooldown
  const foe = { dead: false, health: 40, armorValues: new Array(7).fill(0) };
  const blocked = resolveIncomingBlock({
    damage: 20,
    playerEntity: p,
    foeEntity: foe,
    foeAi: null,
    rear: false,
  });
  assert.equal(blocked.outcome, 'block', 'paused must not reset parryRearmCooldown');

  // Fresh timed parry restores +10% maxFatigue and clears delay/winded
  resetActiveBlock();
  p.fatigue = Math.round(maxFatigue(p) * 0.5);
  noteStaminaSpend(p, 128, { inCombat: true, triggerWinded: false });
  stepActiveBlock(0.016, { inputHeld: true, entity: p, shield });
  const parry = resolveIncomingBlock({
    damage: 20,
    playerEntity: p,
    foeEntity: foe,
    foeAi: null,
    rear: false,
  });
  assert.equal(parry.outcome, 'parry');
  assert.equal(combatParryRestore(p), Math.round(maxFatigue(p) * 0.10));
  assert.equal(getCombatStaminaHudState(p).delayLeft, 0);

  // resetActiveBlock MUST NOT wipe Combat Stamina (sailing calls resetActiveBlock every frame!)
  p.fatigue = 0;
  noteStaminaSpend(p, 64, { inCombat: true, triggerWinded: true });
  assert.equal(isStaminaWinded(), true);
  resetActiveBlock();
  assert.equal(isStaminaWinded(), true, 'resetActiveBlock must preserve stamina winded timer');
  resetCombatStamina();
  assert.equal(isStaminaWinded(), false, 'resetCombatStamina clears winded timer');
});

test('0-stamina dry-land slowdown (weaponStates), damage penalty (formulas), and undefined fatigue guard', () => {
  setPref('fatigueMode', 'combat');
  const full = makePlayer();
  const empty = makePlayer({ fatigue: 0 });
  const noFatigueMock = makePlayer();
  delete noFatigueMock.fatigue;
  const enemy = { isPlayer: false, fatigue: 0, stats: { strength: 50, speed: 50 } };

  // undefined fatigue & enemy MUST be unaffected
  assert.equal(exhaustedSwingSpeedMult(noFatigueMock), 1);
  assert.equal(exhaustedDamageMult(noFatigueMock), 1);
  assert.equal(exhaustedSwingSpeedMult(enemy), 1);
  assert.equal(exhaustedDamageMult(enemy), 1);

  assert.equal(exhaustedSwingSpeedMult(empty), 0.75);
  assert.equal(exhaustedDamageMult(empty), 0.65);

  const tFull = getMeleeWeaponAnimTime(50, { entity: full, weaponType: 0 });
  const tEmpty = getMeleeWeaponAnimTime(50, { entity: empty, weaponType: 0 });
  assert.ok(tEmpty > tFull * 1.25, `exhausted swing should be noticeably slower (${tEmpty} vs ${tFull})`);

  // Exhausted damage penalty applies in calculateAttackDamage (both classic formulas and PCAAO)
  const weapon = makeWeapon(WEAPONS.Longsword);
  const foeFull = { isPlayer: false, level: 5, health: 200, maxHealth: 200, armor: 0, armorValues: new Array(7).fill(0), stats: { strength: 40, agility: 40, luck: 40 }, skills: new Array(35).fill(20) };
  const foeEmpty = { ...foeFull, health: 200, armorValues: new Array(7).fill(0) };
  const hitSkills = new Array(35).fill(80);
  const cFull = makePlayer({ skills: hitSkills });
  const cEmpty = makePlayer({ fatigue: 0, skills: hitSkills });
  const dFull = calculateAttackDamage(cFull, foeFull, { weapon, rolls: () => 0.05, dfRand: () => 5 });
  const dEmpty = calculateAttackDamage(cEmpty, foeEmpty, { weapon, rolls: () => 0.05, dfRand: () => 5 });
  assert.ok(dFull > 0 && dEmpty > 0, `expected classic hits to land (${dFull}, ${dEmpty})`);
  assert.equal(dEmpty, Math.max(1, Math.round(dFull * 0.65)), `exhausted hit should deal 0.65x damage (${dEmpty} vs ${dFull})`);

  // PCAAO dual-core parity: install PCAAO with armorHitFormulaRedone ON and verify shared post-core tail
  installPcaao({
    read: (k) => ({
      Enabled: true,
      equipmentDamageEnhanced: true,
      armorHitFormulaRedone: true,
      criticalStrikesIncreaseDamage: true,
      conditionBasedEffectiveness: true,
      softMaterialRequirements: true,
      fixedStrengthDamageModifier: true,
    })[k] ?? false,
    other: () => undefined,
  });
  try {
    const pFoeFull = { ...foeFull, health: 200, armorValues: new Array(7).fill(0) };
    const pFoeEmpty = { ...foeFull, health: 200, armorValues: new Array(7).fill(0) };
    const pdFull = calculateAttackDamage(cFull, pFoeFull, { weapon, rolls: () => 0.05, dfRand: () => 5 });
    const pdEmpty = calculateAttackDamage(cEmpty, pFoeEmpty, { weapon, rolls: () => 0.05, dfRand: () => 5 });
    assert.ok(pdFull > 0 && pdEmpty > 0, `expected PCAAO hits to land (${pdFull}, ${pdEmpty})`);
    assert.equal(pdEmpty, Math.max(1, Math.round(pdFull * 0.65)), `PCAAO exhausted hit should deal 0.65x damage (${pdEmpty} vs ${pdFull})`);
  } finally {
    uninstallPcaao();
  }
});

test('Skyrim reserve cap, armor penalty, poison/disease regen penalties, and minion rebellion guard', () => {
  setPref('fatigueMode', 'combat');
  setPref(SURVIVAL_PREF, 'veteran');
  const p = makePlayer({
    survival: {
      lastAte: -2000, // starving
      thirst: 999,    // dehydrated
      sleepDebt: 0,
      lastFelt: -25,
      lastMinute: 1000,
    },
  });
  const ratio = fatigueReserveRatio(p, 1000);
  assert.ok(ratio < 0.85, `expected C&C reserve cap < 0.85, got ${ratio}`);
  assert.equal(effectiveMaxFatigue(p, 1000), Math.trunc(maxFatigue(p) * ratio));
  assert.ok(survivalRegenModifier(p, 1000) < 0);

  // FAT=1 disease adds reserve cap & regen penalty
  const sick = makePlayer({
    activeEffects: [{ kind: 'disease', disease: DISEASES.Plague, incubationOver: true, ended: false }],
  });
  assert.ok(fatigueReserveRatio(sick) <= 0.86);
  assert.ok(activeHostileFatigueRegenMult(sick) < 1);

  // Somnalius poison suppresses regen -60%
  const poisoned = makePlayer({
    activeEffects: [{ kind: 'poison', poison: POISONS.Somnalius, ended: false }],
  });
  assert.ok(Math.abs(activeHostileFatigueRegenMult(poisoned) - 0.40) < 1e-6);

  // Encumbrance >75% adds regen penalty
  const heavy = makePlayer({
    items: [{ group: 'MiscItems', templateIndex: 0, weightInKg: 70, stackCount: 1 }],
  });
  assert.ok(encumbranceStaminaMods(heavy).regenPenalty > 0);

  // Heavy armor regen penalty mitigated by END 90
  const plate = { group: 'Armor', templateIndex: 102, nativeMaterialValue: 0x0201 };
  const lowEnd = makePlayer({ stats: { endurance: 50 } });
  lowEnd.equip.slots[EQUIP_SLOTS.ChestArmor] = plate;
  const highEnd = makePlayer({ stats: { endurance: 90 } });
  highEnd.equip.slots[EQUIP_SLOTS.ChestArmor] = plate;
  assert.ok(armorRegenPenalty(lowEnd) > 0);
  assert.equal(armorRegenPenalty(highEnd), 0);

  // Necromancy minions must NOT rebel on 0 combat stamina when Combat Stamina is active
  const necro = makePlayer({ fatigue: 0, magicka: 50 });
  const minion = { id: 'm1', dead: false, rebelled: false, controlled: false, stance: 'follow' };
  assert.equal(checkMinionRebellion(necro, minion, { rolls: () => 0 }), false);
});

test('stepCombatStamina regen, timeScale sprint exemption, swim pause, and Classic HUD smoother fix', () => {
  setPref('fatigueMode', 'combat');
  const p = makePlayer();
  p.fatigue = 3200; // 50%

  // Out-of-combat regen after 1.20s delay -> fills smoothly
  noteStaminaSpend(p, 64, { inCombat: false });
  for (let i = 0; i < 20; i++) stepCombatStamina(0.05, { entity: p, inCombat: false });
  assert.equal(p.fatigue, 3200, 'still inside 1.20s delay after 1.0s');
  for (let i = 0; i < 20; i++) stepCombatStamina(0.05, { entity: p, inCombat: false });
  assert.ok(p.fatigue > 3200, 'regen runs after 1.20s delay expires');

  // timeScale > 1 skips sprint drain
  const before = p.fatigue;
  stepCombatStamina(0.1, { entity: p, sprinting: true, timeScale: 20 });
  assert.ok(p.fatigue >= before, 'accelerated travel must not drain sprint');

  // Swimming pauses regen for non-Argonian
  p.fatigue = 2000;
  clearStaminaDelay();
  stepCombatStamina(0.1, { entity: p, swimming: true, standing: false });
  assert.ok(p.fatigue < 2000, 'swimming drains stamina instead of regenerating');

  // Jump cost scales with Jumping skill
  const jLow = combatJumpCost(makePlayer({ skills: new Array(35).fill(0) }));
  const jHigh = combatJumpCost(makePlayer({ skills: new Array(35).fill(100) }));
  assert.ok(jHigh < jLow);
  assert.ok(combatTechniqueCost({ fatigue: 5 }) === 10 * FATIGUE_MULTIPLIER);

  // Classic HUD smoother does not freeze on continuous regen deltas (<2%)
  const rig = createVitalsRig();
  rig.main.fatigue.amount = 0.5;
  rig.gain.fatigue.amount = 0.5;
  rig.loss.fatigue.amount = 0.5;
  applyVitalsChange(rig, 'fatigue', { lost: -64, lostPercent: -0.01 }, { health: 100, maxHealth: 100, fatigue: 3264, maxFatigue: 6400, magicka: 50, maxMagicka: 50 });
  assert.equal(rig.main.fatigue.cycleTimer, false, 'small continuous regen must not arm -0.25s delay');
  assert.ok(rig.main.fatigue.amount > 0.5, 'Classic HUD main fatigue bar advances immediately');
  assert.equal(staminaAllowsSprint(p), true);
  assert.equal(isStaminaExhausted(p), false);

  // Holding block regenerates at 0.30x (combat) and 0.50x (light) instead of freezing at 0
  setPref('fatigueMode', 'combat');
  const fullRateCombat = currentRegenPctPerSec(p, { inCombat: true, blocking: false });
  const blockRateCombat = currentRegenPctPerSec(p, { inCombat: true, blocking: true });
  assert.ok(Math.abs(blockRateCombat / fullRateCombat - 0.30) < 1e-6, 'combat block regen should be 0.30x');
  p.fatigue = 3200;
  clearStaminaDelay();
  stepCombatStamina(0.1, { entity: p, inCombat: true, blocking: true });
  assert.ok(p.fatigue > 3200, 'holding block still regenerates stamina');

  setPref('fatigueMode', 'light');
  const fullRateLight = currentRegenPctPerSec(p, { inCombat: true, blocking: false });
  const blockRateLight = currentRegenPctPerSec(p, { inCombat: true, blocking: true });
  assert.ok(Math.abs(blockRateLight / fullRateLight - 0.50) < 1e-6, 'light block regen should be 0.50x');

  // stepCombatStamina clamps fatigue down to effectiveMaxFatigue when above C&C/disease cap
  setPref('fatigueMode', 'combat');
  setPref(SURVIVAL_PREF, 'veteran');
  const capped = makePlayer({
    fatigue: maxFatigue(p),
    survival: {
      lastAte: -2000,
      thirst: 999,
      sleepDebt: 0,
      lastFelt: -25,
      lastMinute: 1000,
    },
  });
  const effCap = effectiveMaxFatigue(capped, 1000);
  assert.ok(capped.fatigue > effCap);
  stepCombatStamina(0.05, { entity: capped, nowMin: 1000 });
  assert.equal(capped.fatigue, effCap, 'fatigue above reserve cap must clamp immediately');

  // .hud-fatigue .hud-cap must sit under .hud-vlabel / .hud-num (z-index: 0, never 2)
  const capRule = VITALS_CSS.match(/\.hud-fatigue\s+\.hud-cap\s*\{[^}]*\}/);
  assert.ok(capRule, '.hud-fatigue .hud-cap rule must exist in VITALS_CSS');
  assert.match(capRule[0], /z-index:\s*0\s*;/);
  assert.doesNotMatch(capRule[0], /z-index:\s*2\s*;/);
});

test('Apotheosis War Portfolio and Pax Amaranth grant -25% combat stamina discount without movement double-dip', () => {
  setPref('fatigueMode', 'combat');
  const sword = makeWeapon(WEAPONS.Longsword);
  const mortal = makePlayer({ _mods: { fatigueLess: 25 } });
  const warGod = makePlayer({
    apotheosis: { ascended: true, stage: 'ascended', portfolio: 'war' },
    _mods: { fatigueLess: 25 },
  });
  const supremeGod = makePlayer({
    apotheosis: { ascended: true, stage: 'ascended', portfolio: 'magic', endgame: { supremeGod: true } },
    _mods: { fatigueLess: 25 },
  });
  const magicGod = makePlayer({
    apotheosis: { ascended: true, stage: 'ascended', portfolio: 'magic' },
    _mods: { fatigueLess: 25 },
  });

  assert.equal(warPortfolioCombatMult(mortal), 1.0);
  assert.equal(warPortfolioCombatMult(warGod), 0.75);
  assert.equal(warPortfolioCombatMult(supremeGod), 0.75);
  assert.equal(warPortfolioCombatMult(magicGod), 1.0);

  // Swings
  assert.ok(Math.abs(combatSwingCost(sword, warGod) / combatSwingCost(sword, mortal) - 0.75) < 0.02);
  assert.ok(Math.abs(combatSwingCost(sword, supremeGod) / combatSwingCost(sword, mortal) - 0.75) < 0.02);
  assert.equal(combatSwingCost(sword, magicGod), combatSwingCost(sword, mortal));

  // Block hit, Shove, and Weapon Techniques
  assert.ok(Math.abs(combatBlockHitCost(BLOCK_PROFILES.heavyShield, 20, warGod) / combatBlockHitCost(BLOCK_PROFILES.heavyShield, 20, mortal) - 0.75) < 0.02);
  assert.ok(Math.abs(combatShoveCost(BLOCK_PROFILES.heavyShield, warGod) / combatShoveCost(BLOCK_PROFILES.heavyShield, mortal) - 0.75) < 0.02);
  assert.ok(Math.abs(combatTechniqueCost({ fatigue: 10 }, warGod) / combatTechniqueCost({ fatigue: 10 }, mortal) - 0.75) < 0.02);
  assert.equal(combatTechniqueCost({ fatigue: 10 }, magicGod), combatTechniqueCost({ fatigue: 10 }, mortal));

  // No double-dip on movementFatigueMult (still 0.75 from fatigueLess: 25, never 0.5625)
  assert.ok(Math.abs(movementFatigueMult(warGod) - 0.75) < 1e-6);
  assert.ok(Math.abs(movementFatigueMult(supremeGod) - 0.75) < 1e-6);
});

test('naked Lv.10 Nord (STR 100, END 68, 168 FP) drains sharply over continuous Longsword swings with no mid-combo regen', () => {
  setPref('fatigueMode', 'combat');
  const nord = makePlayer({
    raceId: RACES.Nord,
    level: 10,
    stats: { strength: 100, endurance: 68, speed: 56 },
    skills: new Array(35).fill(15),
  });
  const startMax = maxFatigue(nord);
  assert.equal(startMax, 168 * FATIGUE_MULTIPLIER);
  const sword = makeWeapon(WEAPONS.Longsword);
  const swingCost = combatSwingCost(sword, nord);

  // 12 swings spaced 0.90s apart in a test room (inCombat: false)
  let totalSpent = 0;
  for (let s = 0; s < 12; s++) {
    nord.fatigue = Math.max(0, nord.fatigue - swingCost);
    totalSpent += swingCost;
    noteStaminaSpend(nord, swingCost, { combatAction: true });
    for (let t = 0; t < 18; t++) {
      stepCombatStamina(0.05, { entity: nord, inCombat: false });
    }
  }
  const netSpentFp = (startMax - nord.fatigue) / FATIGUE_MULTIPLIER;
  assert.equal(nord.fatigue, startMax - totalSpent, 'regen must not trigger between 0.90s Longsword swings');
  assert.ok(netSpentFp > 100, `expected > 100 FP spent across 12 swings, got ${netSpentFp}`);
});

test('pre-release regressions: racialOverride objects, rested sleep regen, Stamina potions, Broadsword 118, bound sprint lock, and Classic DFU migration', async () => {
  const { applySpell } = await import('../../src/systems/effects.js');
  const { potionBundle, potionBundleForItem } = await import('../../src/systems/potions.js');
  const { loadPrefs, getPref, _resetForTests } = await import('../../src/systems/uiPrefs.js');

  setPref('fatigueMode', 'combat');
  setPref(SURVIVAL_PREF, 'veteran');

  // 1. Canonical racialOverride objects (vampire / lichdom / ancient_lichdom / lycanthropy)
  const vamp = makePlayer({
    racialOverride: { kind: 'racialOverride', racial: 'vampire', ended: false },
    survival: { lastAte: -2000, thirst: 999, sleepDebt: 2000, lastFelt: -25, lastMinute: 1000 },
  });
  const lich = makePlayer({
    racialOverride: { kind: 'racialOverride', racial: 'lichdom', ended: false },
    survival: { lastAte: -2000, thirst: 999, sleepDebt: 2000, lastFelt: -25, lastMinute: 1000 },
  });
  const archlich = makePlayer({
    racialOverride: { kind: 'racialOverride', racial: 'ancient_lichdom', ended: false },
    survival: { lastAte: -2000, thirst: 999, sleepDebt: 2000, lastFelt: -25, lastMinute: 1000 },
  });
  const wolfUntransformed = makePlayer({
    racialOverride: { kind: 'racialOverride', racial: 'lycanthropy', isTransformed: false, ended: false },
  });
  const wolfTransformed = makePlayer({
    racialOverride: { kind: 'racialOverride', racial: 'lycanthropy', isTransformed: true, ended: false },
  });

  assert.equal(isEntityVampire(vamp), true);
  assert.equal(isEntityLich(lich), true);
  assert.equal(isEntityLich(archlich), true);
  assert.equal(isEntityTransformedWerecreature(wolfUntransformed), false);
  assert.equal(isEntityTransformedWerecreature(wolfTransformed), true);
  assert.equal(fatigueReserveRatio(lich, 1000), 1.0, 'Lich ignores C&C reserve caps including temperature');
  assert.equal(fatigueReserveRatio(archlich, 1000), 1.0, 'Ancient Lich ignores C&C reserve caps');
  assert.ok(fatigueReserveRatio(vamp, 1000) > 0.7, 'Vampire ignores hunger/thirst/sleep caps (only extreme temp)');
  assert.equal(survivalRegenModifier(lich, 1000), 0, 'Lich takes no C&C regen penalty');

  // 2. Well-rested player under default C&C Veteran has NO phantom -12% sleep regen penalty
  const rested = makePlayer({
    survival: { lastAte: 999, thirst: 0, sleepDebt: 0, lastFelt: 10, lastMinute: 1000, boons: [] },
  });
  assert.equal(survivalRegenModifier(rested, 1000), 0, 'well-rested player must not suffer phantom -12% sleep penalty');

  // 3. Reserve cap hard floor is 25% in combat mode (prevents 1-swing instant Winded lockout)
  const wrecked = makePlayer({
    survival: { lastAte: -5000, thirst: 9999, sleepDebt: 9999, lastFelt: -60, lastMinute: 1000 },
    activeEffects: [
      { kind: 'disease', disease: DISEASES.Plague, incubationOver: true, ended: false },
      { kind: 'disease', disease: DISEASES.Cholera, incubationOver: true, ended: false },
    ],
  });
  assert.equal(fatigueReserveRatio(wrecked, 1000), 0.25, 'combat reserve cap floor must be 0.25');

  // 4. Stamina potion 25% floor works for bundleType:'potion' regardless of locale name and for Skyrim Alchemy
  const { POTION_RECIPES, potionRecipeKey } = await import('../../src/systems/potions.js');
  const staminaRec = POTION_RECIPES.find((r) => r.displayName === 'Stamina');
  assert.ok(staminaRec, 'Stamina potion recipe must exist');
  const staminaKey = potionRecipeKey(staminaRec.ingredients);
  const baseStamina = potionBundle(staminaKey);
  assert.ok(baseStamina?.effects?.length, 'Stamina potion bundle must have effects');
  const healed = [];
  const drinker = makePlayer({ fatigue: 100 });
  const sinks = { restoreFatigue: (n) => healed.push(n) };
  const ruStaminaBundle = { ...baseStamina, name: 'Выносливость' }; // localized name must NOT break floor
  applySpell(ruStaminaBundle, 1, drinker, sinks, () => 0.1);
  const minFloor = Math.round(maxFatigue(drinker) * 0.25);
  assert.ok(healed.length > 0 && healed[0] >= minFloor, `localized Stamina potion must hit 25% floor (${healed[0]} vs ${minFloor})`);

  const alchStamina = potionBundleForItem({
    alch: { name: 'Зелье выносливости', kind: 'potion', effects: [{ id: 'restoreFatigue', mag: 5, dur: 0, chance: 100 }] },
  });
  assert.ok(alchStamina?.effects?.length, 'Skyrim Alchemy Stamina potion bundle must have effects');
  healed.length = 0;
  applySpell(alchStamina, 1, drinker, sinks, () => 0.1);
  assert.ok(healed.length > 0 && healed[0] >= minFloor, `Skyrim Alchemy Stamina potion must hit 25% floor (${healed[0]} vs ${minFloor})`);

  // 5. Broadsword (118) uses LongBlade skill and 1H formula, NOT ShortBlade
  const sbOnly = makePlayer({ skills: new Array(35).fill(10) });
  sbOnly.skills[SKILLS.ShortBlade] = 100;
  sbOnly.skills[SKILLS.LongBlade] = 10;
  const lbOnly = makePlayer({ skills: new Array(35).fill(10) });
  lbOnly.skills[SKILLS.ShortBlade] = 10;
  lbOnly.skills[SKILLS.LongBlade] = 100;
  const broadsword = makeWeapon(WEAPONS.Broadsword);
  assert.ok(combatSwingCost(broadsword, lbOnly) < combatSwingCost(broadsword, sbOnly), 'Broadsword must scale with LongBlade, not ShortBlade');

  // 6. Bound entity enforces 0 FP and overMax sprint lock when motor calls _canSprint() with no args
  const runner = makePlayer({ fatigue: 0 });
  bindCombatStaminaEntity(runner);
  try {
    assert.equal(staminaAllowsSprint(), false, '0 FP blocks sprint via bound entity');
    runner.fatigue = maxFatigue(runner);
    assert.equal(staminaAllowsSprint(), true);
    runner.items = [{ group: 'MiscItems', templateIndex: 0, weightInKg: 120, stackCount: 1 }];
    assert.equal(staminaAllowsSprint(), false, '>100% encumbrance blocks sprint via bound entity');
  } finally {
    bindCombatStaminaEntity(null);
  }

  // 7. v0.9.1 Classic DFU shelf migrates to fatigueMode: 'classic'
  const prevLS = globalThis.localStorage;
  try {
    const store = new Map();
    store.set('dagger.ui.v1', JSON.stringify({
      _rev: 2,
      enhancedAI: false,
      regionalRiskZones: 'off',
      heroThreatMode: 'classic',
      tacticalStagger: 'classic',
      tacticalPacks: false,
      livingMobTraits: 0,
      livingDungeonMobTraits: 0,
    }));
    globalThis.localStorage = {
      getItem: (k) => store.get(k) ?? null,
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k),
    };
    _resetForTests();
    loadPrefs();
    assert.equal(getPref('fatigueMode'), 'classic', 'v0.9.1 Classic DFU shelf must preserve classic fatigueMode');
  } finally {
    if (prevLS === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = prevLS;
    _resetForTests();
  }
});

test('Classic HUD drawVitalsBars draws reserve cap and winded frame only when stamina opts are supplied', () => {
  const rig = createVitalsRig();
  const skin = {
    health: { img: { tex: 'h' }, loss: [0, 0, 0], gain: [0, 0, 0] },
    fatigue: { img: { tex: 'f' }, loss: [0, 0, 0], gain: [0, 0, 0] },
    magicka: { img: { tex: 'm' }, loss: [0, 0, 0], gain: [0, 0, 0] },
  };
  const rects = {
    health: { x: 10, y: 100, w: 8, h: 50 },
    fatigue: { x: 26, y: 100, w: 8, h: 50 },
    magicka: { x: 42, y: 100, w: 8, h: 50 },
  };
  const callsNoOpts = [];
  drawVitalsBars({ drawScreenQuad: (...args) => callsNoOpts.push(args) }, rig, skin, rects, false);
  assert.equal(callsNoOpts.length, 3, 'without stamina opts, draws only the 3 main bars');

  const callsWithStam = [];
  drawVitalsBars(
    { drawScreenQuad: (...args) => callsWithStam.push(args) },
    rig,
    skin,
    rects,
    false,
    { stamina: { active: true, reservePct: 0.7, winded: true } },
  );
  assert.equal(callsWithStam.length, 7, 'adds 2 reserve-cap quads + 2 winded frame quads');
});

test('over-encumbered sprint denial emits cooldown-gated cue, lockedFlash, and stacks listeners cleanly', async () => {
  setPref('fatigueMode', 'combat');
  resetCombatStamina();

  const { PlayerMotor } = await import('../../src/player/motor.js');
  const cuesA = [];
  const cuesB = [];
  const unsubA = setStaminaCueListener((kind) => cuesA.push(kind));
  const p = makePlayer({
    fatigue: 6400,
    stats: { strength: 50 },
    items: [{ group: 'MiscItems', templateIndex: 0, weightInKg: 100, stackCount: 1 }],
  });
  bindCombatStaminaEntity(p);

  try {
    // 1. noteOverEncumberedSprintAttempt sets lockedFlash and respects 3.0s cooldown
    noteOverEncumberedSprintAttempt();
    assert.equal(getCombatStaminaHudState(p).lockedFlash, true, 'lockedFlash lights up immediately');
    assert.deepEqual(cuesA, ['overEncumbered']);
    noteOverEncumberedSprintAttempt();
    assert.deepEqual(cuesA, ['overEncumbered'], 'repeated attempts inside cooldown do not spam');

    // Step past 3.0s cooldown in <=0.1s slices
    for (let i = 0; i < 32; i++) stepCombatStamina(0.1, { entity: p });
    assert.equal(getCombatStaminaHudState(p).lockedFlash, false, 'lockedFlash expires cleanly');
    noteOverEncumberedSprintAttempt();
    assert.deepEqual(cuesA, ['overEncumbered', 'overEncumbered'], 'cue fires again after cooldown');

    // 2. Temporary listener (e.g. dungeon weaponRig) intercepts then restores outer listener on dispose
    const unsubB = setStaminaCueListener((kind) => cuesB.push(kind));
    for (let i = 0; i < 32; i++) stepCombatStamina(0.1, { entity: p });
    noteOverEncumberedSprintAttempt();
    assert.deepEqual(cuesB, ['overEncumbered'], 'top listener receives cue');
    assert.equal(cuesA.length, 2, 'outer listener is paused while temporary listener is mounted');

    unsubB();
    for (let i = 0; i < 32; i++) stepCombatStamina(0.1, { entity: p });
    noteOverEncumberedSprintAttempt();
    assert.equal(cuesA.length, 3, 'outer listener is restored after temporary dispose');

    // 3. Real PlayerMotor edge-triggered sprint denial fires overEncumbered cue
    const motor = new PlayerMotor({
      move: (pos) => ({ pos, grounded: true, groundKey: 'ground' }),
      heightAt: () => 0,
      raycast: () => Infinity,
    });
    motor.grounded = true;
    motor._runMode = true;
    for (let i = 0; i < 32; i++) stepCombatStamina(0.1, { entity: p });
    motor.update(1 / 60, { forward: 1, strafe: 0, run: true });
    assert.equal(motor.isRunning, false, 'over-encumbered sprint remains blocked');
    assert.equal(cuesA.length, 4, 'motor sprint denial emits overEncumbered cue');
    assert.equal(getCombatStaminaHudState(p).lockedFlash, true, 'motor sprint denial triggers lockedFlash');

    unsubA();
    setStaminaCueListener(null);
    for (let i = 0; i < 32; i++) stepCombatStamina(0.1, { entity: p });
    noteOverEncumberedSprintAttempt();
    assert.equal(cuesA.length, 4, 'clearing listener stack stops future cues');
  } finally {
    bindCombatStaminaEntity(null);
    setStaminaCueListener(null);
    resetCombatStamina();
  }
});
