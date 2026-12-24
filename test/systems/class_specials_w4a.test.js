import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  pcaaoBonusToHit,
  pcaaoBonusOrPenaltyByEnemyType,
  pcaaoEnemyGroup,
  BONUS_TO_HIT_CHANCE,
  BONUS_TO_HIT_DAMAGE_SHARE,
} from '../../src/combat/pcaao.js';
import { ENEMY_GROUPS, GROUP_BITS } from '../../src/combat/formulas.js';
import { runStrideOf, ATHLETICISM_RUN_SCALE } from '../../src/systems/skills.js';
import { fistsForbidden } from '../../src/systems/equip.js';
import { SPECIAL_ABILITY_BITS, mageryUnbacked, cannotAdd } from '../../src/systems/specialAdvantages.js';
import {
  savingChance,
  savingThrow,
  ELEMENTS,
  EFFECT_FLAGS,
  CRITICAL_WEAKNESS_DAMAGE_SCALE,
  CRITICAL_WEAKNESS_STATUS_SAVE,
} from '../../src/systems/spellcast.js';
import { isEntityImmuneToParalysis, isEntityImmuneToDisease } from '../../src/systems/effects.js';
import { CAREER_ABSORB_CHANCE, tryAbsorption, SPELL_ABSORPTION } from '../../src/systems/absorption.js';
import {
  sunBurnAmount,
  holyBurnAmount,
  SUN_DAMAGE_AMOUNT,
  HOLY_DAMAGE_AMOUNT,
} from '../../src/systems/burnAmounts.js';
import {
  regenerateAmount,
  rapidHealingAmount,
  rapidHealingNow,
  passiveSpecialsMagicRound,
  setPassiveSpecialsHost,
} from '../../src/systems/passiveSpecials.js';
import { setSyntheticTimeIncrease } from '../../src/systems/effectBroker.js';
import {
  VAMPIRE_STAT_SHARE,
  vampireStatAmount,
  vampireStatSign,
  createVampirismCurse,
  vampirismMagicRound,
} from '../../src/systems/vampirism.js';
import { runMagicRoundsFor } from '../../src/systems/worldTick.js';
import { enchantmentMagicRound } from '../../src/systems/enchantments.js';

const NO_ROLL = () => 0;

test('pcaaoBonusToHit and Bonus to Hit damage share work across levels while preserving DFF liveUndeadCurse', () => {
  // ENEMY_GROUPS: Undead=1, Humanoid=3 (check attackModifierFlags bit layout: bonus=1 in 2-bit slot)
  const undeadPlayer = { isPlayer: true, activeEffects: [{ kind: 'racialOverride', racial: 'vampirism', ended: false }] };
  assert.equal(pcaaoEnemyGroup(undeadPlayer), ENEMY_GROUPS.Undead);
  assert.equal(pcaaoEnemyGroup({ isPlayer: false, affinity: 'Human', careerIndex: 5 }), ENEMY_GROUPS.Humanoid);

  const player = { isPlayer: true, level: 20, stats: { willpower: 50 }, attackModifierFlags: GROUP_BITS[ENEMY_GROUPS.Humanoid][0] };
  const humanFoe = { isPlayer: false, level: 20, affinity: 'Human', careerIndex: 1 };
  assert.equal(pcaaoBonusToHit(player, humanFoe), BONUS_TO_HIT_CHANCE);
  assert.equal(
    pcaaoBonusOrPenaltyByEnemyType(player, humanFoe, NO_ROLL, 100),
    Math.round(100 * BONUS_TO_HIT_DAMAGE_SHARE),
  );
});

test('Athleticism stride, forbidden fists, and unbacked magery disadvantages', () => {
  assert.equal(runStrideOf({ career: { abilityFlagsAndSpellPointsBitfield: SPECIAL_ABILITY_BITS.athleticism } }), ATHLETICISM_RUN_SCALE);
  assert.equal(runStrideOf({ career: { abilityFlagsAndSpellPointsBitfield: 0 } }), 1);

  assert.equal(fistsForbidden({ weaponArmorShieldsBitfield: 4 }), true);
  assert.equal(fistsForbidden({ weaponArmorShieldsBitfield: 0 }), false);

  assert.equal(mageryUnbacked([{ primary: 'darknessPoweredMagery' }]), true);
  assert.equal(mageryUnbacked([{ primary: 'darknessPoweredMagery' }, { primary: 'increasedMagery' }]), false);
  assert.equal(cannotAdd({ primary: 'lightPoweredMagery', secondary: '' }, [], []), true);
});

test('class Immunity: whole for Paralysis and Poison, +50 to save (95% cap) for other harms; Critical Weakness doubles elemental damage and cuts status save', () => {
  const immunePlayer = {
    isPlayer: true,
    raceId: 1,
    stats: { willpower: 50 },
    career: { immunityFlags: EFFECT_FLAGS.Fire | EFFECT_FLAGS.Paralysis | EFFECT_FLAGS.Poison | EFFECT_FLAGS.Disease },
    activeEffects: [],
  };
  const sc = savingChance(ELEMENTS.Fire, EFFECT_FLAGS.Fire, immunePlayer);
  assert.equal(sc.immune, false);
  assert.equal(sc.chance, 95);
  assert.equal(savingChance(ELEMENTS.Magic, EFFECT_FLAGS.Paralysis, immunePlayer).immune, true);
  assert.equal(savingChance(ELEMENTS.DiseaseOrPoison, EFFECT_FLAGS.Poison, immunePlayer).immune, true);
  assert.equal(isEntityImmuneToParalysis(immunePlayer), true);
  assert.equal(isEntityImmuneToDisease(immunePlayer), false);

  const weakPlayer = {
    isPlayer: true,
    raceId: 2, // Redguard (no Breton Magic resistance)
    stats: { willpower: 50 },
    career: { criticalWeaknessFlags: EFFECT_FLAGS.Fire | EFFECT_FLAGS.Paralysis },
    activeEffects: [],
  };
  const fireSc = savingChance(ELEMENTS.Fire, EFFECT_FLAGS.Fire, weakPlayer);
  assert.equal(fireSc.scale, CRITICAL_WEAKNESS_DAMAGE_SCALE);
  assert.equal(savingThrow(ELEMENTS.Fire, EFFECT_FLAGS.Fire, weakPlayer, 0, () => 0.99), 100 * CRITICAL_WEAKNESS_DAMAGE_SCALE);

  const paraSc = savingChance(ELEMENTS.Magic, EFFECT_FLAGS.Paralysis, weakPlayer);
  assert.equal(paraSc.chance, Math.max(5, 55 - CRITICAL_WEAKNESS_STATUS_SAVE));
});

test('career Spell Absorption rolls at CAREER_ABSORB_CHANCE (50%)', () => {
  assert.equal(CAREER_ABSORB_CHANCE, 50);
  const target = {
    isPlayer: true,
    level: 5,
    magicka: 0,
    maxMagicka: 100,
    skills: new Array(35).fill(30),
    career: { spellAbsorptionFlags: SPELL_ABSORPTION.Always },
    activeEffects: [],
  };
  const fire = { type: 4, subType: 0, magnitudeBaseLow: 10, magnitudeBaseHigh: 10, magnitudeLevelBase: 0, magnitudeLevelHigh: 0, magnitudePerLevel: 1 };
  assert.ok(tryAbsorption(fire, 2, target, { rolls: () => 0.49 }) > 0);
  assert.equal(tryAbsorption(fire, 2, target, { rolls: () => 0.50 }), 0);
});

test('burnAmounts, synthetic time skip (#1881), and Wave 1 sun-burn-once (#1882)', () => {
  assert.equal(sunBurnAmount({ maxHealth: 1000 }), 20);
  assert.equal(sunBurnAmount({ maxHealth: 100 }), SUN_DAMAGE_AMOUNT);
  assert.equal(holyBurnAmount(1000), 20);
  assert.equal(holyBurnAmount(100), HOLY_DAMAGE_AMOUNT);
  assert.equal(regenerateAmount(500), 5);
  assert.equal(rapidHealingAmount(500), 10);

  const prev = setPassiveSpecialsHost({
    now: () => 720,
    isInside: () => false,
    inPrison: () => false,
    isHolyPlace: () => false,
  });
  try {
    const vamp = {
      isPlayer: true,
      health: 1000,
      maxHealth: 1000,
      stats: { strength: 80, willpower: 80, agility: 80, endurance: 80, personality: 80, speed: 80, luck: 80 },
      activeEffects: [],
      spells: [],
      items: [{ group: 'Usable', templateIndex: 10, isEquipped: true, enchantments: [{ type: 10, param: 0 }] }],
    };
    createVampirismCurse(vamp, 'Lyrezi', { now: 0 });
    vampirismMagicRound(vamp, { nowMinutes: 0, skyMinutes: 720 });
    assert.equal(vampireStatSign(720, true), -1);
    assert.equal(vampireStatAmount(vamp, 'strength'), Math.round(80 * VAMPIRE_STAT_SHARE));
    assert.equal(vamp.racialOverride.statMods.strength, -20);

    // Night lifts cap via statMaxMods.
    vampirismMagicRound(vamp, { nowMinutes: 0, skyMinutes: 0 });
    assert.equal(vamp.racialOverride.statMods.strength, 20);
    assert.equal(vamp.racialOverride.statMaxMods.strength, 20);

    // Synthetic time window skips BOTH sun and holy ground burns (#1881).
    let hurts = 0;
    const sinks = { hurt: (n) => { hurts += n; }, heal: () => {} };
    setSyntheticTimeIncrease(true);
    passiveSpecialsMagicRound(vamp, { nowMinutes: 4, clockMinutes: 720, sinks });
    setSyntheticTimeIncrease(false);
    assert.equal(hurts, 0);

    // Real round via worldTick.runMagicRoundsFor fires sun burn ONCE even if both UserTakesDamage and vampire sun curse run (#1882).
    runMagicRoundsFor(vamp, 3, 4, {
      sinks,
      skyMinutes: 720,
      enchantCtx: { inSunlight: () => true, inHolyPlace: () => false },
    });
    assert.equal(hurts, 20, 'sun burn lands once per round, not stacked');
    assert.equal(rapidHealingNow({ health: 50, maxHealth: 100, career: { rapidHealing: 1 } }, 720), true);
  } finally {
    setPassiveSpecialsHost(prev);
  }
});
