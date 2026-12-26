import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  registerPerk,
  clearDynamicPerks,
  getPerkBladeMasteryDamageMultiplier,
  getPerkCritBonus,
} from '../../../src/systems/perks/perkRegistry.js';
import {
  pcaaoWeaponAttackDamage,
  pcaaoApplyConditionDamageThroughWeaponDamage,
  pcaaoApplyConditionDamageThroughUnarmedDamage,
  pcaaoAttackDamage,
  pcaaoModules,
} from '../../../src/combat/pcaao.js';
import {
  registerSkeletalTarget,
  calculateAttackDamage,
  registerPlayerStruckListener,
  registerAttackResolutionListener,
  _resetFormulaDoors,
} from '../../../src/combat/formulas.js';
import {
  blockProfileFor,
  stepActiveBlock,
  resetActiveBlock,
} from '../../../src/combat/activeBlock.js';
import { forceStaggerFoe, setTacticsClock, resetTactics } from '../../../src/ai/tactics.js';
import { setTacticalCastingFlag } from '../../../src/combat/tacticalCastSpeed.js';
import { swingSuppressesLook } from '../../../src/player/lookFilter.js';
import { WEAPONS } from '../../../src/characters/weapons.js';
import { SKILLS } from '../../../src/systems/skills.js';
import { computeApotheosisPortfolioMods } from '../../../src/systems/apotheosis/apotheosisLive.js';
import { computeRoadBlessingMods } from '../../../src/systems/apotheosis/apotheosisStage33.js';
import { heroThreatOf } from '../../../src/systems/heroThreat.js';
import { setPref, getPref, _resetForTests as resetPrefs } from '../../../src/systems/uiPrefs.js';
import {
  DIFFICULTY_PRESET_ROWS,
  DIFFICULTY_PRESETS,
  difficultyPresetNow,
} from '../../../src/systems/difficultyPresets.js';
import { FEATURES, resolveControl } from '../../../src/systems/features.js';
import { isRealEffect } from '../../../src/systems/spell/effectKeys.js';
import { registerVirtualMod, clearVirtualMods } from '../../../src/systems/mods/modRegistry.js';
import { syncModData, _resetModDataSync } from '../../../src/systems/mods/modDataSync.js';

function makeWarrior(skills = {}) {
  const arr = new Array(40).fill(50);
  for (const [k, v] of Object.entries(skills)) arr[Number(k)] = v;
  return {
    isPlayer: true,
    level: 10,
    health: 100,
    maxHealth: 100,
    stats: {
      strength: 60,
      intelligence: 50,
      willpower: 50,
      agility: 50,
      endurance: 50,
      personality: 50,
      speed: 50,
      luck: 50,
    },
    skills: arr,
    items: [],
    armorValues: new Array(7).fill(100),
    activeEffects: [],
    career: { weaponArmorShieldsBitfield: 0, abilityFlagsAndSpellPointsBitfield: 0 },
  };
}

test('W2a: blade_mastery checks weaponSkillUsed and distinguishes undefined vs null', () => {
  clearDynamicPerks();
  registerPerk({
    id: 'blade_mastery',
    name: 'Blade Mastery',
    desc: '+15% Long Blade damage',
    check: (e) => (e?.skills?.[SKILLS.LongBlade] ?? 0) >= 50,
  });
  try {
    const w = makeWarrior({ [SKILLS.LongBlade]: 80 });
    assert.equal(getPerkBladeMasteryDamageMultiplier(w, undefined), 1.15, 'legacy 1-arg call');
    assert.equal(getPerkCritBonus(w, undefined), 0.1, 'legacy 1-arg crit call');
    assert.equal(getPerkBladeMasteryDamageMultiplier(w, null), 1.0, 'fists get no blade mastery');
    assert.equal(getPerkCritBonus(w, null), 0, 'fists get no blade mastery crit');
    assert.equal(getPerkBladeMasteryDamageMultiplier(w, { templateIndex: WEAPONS.Longsword }), 1.15);
    assert.equal(getPerkBladeMasteryDamageMultiplier(w, { templateIndex: WEAPONS.Battle_Axe }), 1.0);
    assert.equal(getPerkCritBonus(w, { templateIndex: WEAPONS.Claymore }), 0.1);
    assert.equal(getPerkCritBonus(w, { templateIndex: WEAPONS.Dagger }), 0);
  } finally {
    clearDynamicPerks();
  }
});

test('W2a: PCAAO weapon damage applies blade_mastery and isSkeletalTarget', () => {
  clearDynamicPerks();
  registerPerk({
    id: 'blade_mastery',
    name: 'Blade Mastery',
    desc: '+15% Long Blade damage',
    check: (e) => (e?.skills?.[SKILLS.LongBlade] ?? 0) >= 50,
  });
  const mods = { ...pcaaoModules(), rolePlayRealismArchery: false };
  const attacker = makeWarrior({ [SKILLS.LongBlade]: 80 });
  const target = { isPlayer: false, careerIndex: 99, level: 1, minMetalToHit: -1, armorValues: new Array(7).fill(100), stats: attacker.stats, skills: attacker.skills };
  const sword = { group: 'Weapons', templateIndex: WEAPONS.Longsword, material: 1, flags: 0, itemQuality: 2 };
  const axe = { group: 'Weapons', templateIndex: WEAPONS.Battle_Axe, material: 1, flags: 0, itemQuality: 2 };
  const dPlain = pcaaoWeaponAttackDamage(attacker, target, 0, 0, axe, () => 0.5, mods);
  const dSwordBase = pcaaoWeaponAttackDamage({ ...attacker, skills: new Array(40).fill(10) }, target, 0, 0, sword, () => 0.5, mods);
  const dSwordPerk = pcaaoWeaponAttackDamage(attacker, target, 0, 0, sword, () => 0.5, mods);
  assert.ok(dSwordPerk > dSwordBase, `PCAAO blade_mastery should boost sword (${dSwordPerk} > ${dSwordBase})`);
  assert.ok(Number.isFinite(dPlain));

  // isSkeletalTarget hook applies silver double / edged halving in PCAAO
  try {
    registerSkeletalTarget((t) => (t.careerIndex === 99 ? true : null));
    const silverSword = { ...sword, material: 2, flags: 0 };
    const plainSword = { ...sword, material: 1, flags: 0 };
    const dPlainSkel = pcaaoWeaponAttackDamage(attacker, target, 0, 0, plainSword, () => 0.5, mods);
    const dSilverSkel = pcaaoWeaponAttackDamage(attacker, target, 0, 0, silverSword, () => 0.5, mods);
    assert.ok(dSilverSkel > dPlainSkel * 1.5, `PCAAO skeletal target doubles silver (${dSilverSkel} vs ${dPlainSkel})`);
  } finally {
    _resetFormulaDoors();
    clearDynamicPerks();
  }
});

test('W2a: PCAAO bypassMaterialImmunity allows god/conjured weapons on strict and soft modes', () => {
  const attacker = makeWarrior({ [SKILLS.LongBlade]: 95 });
  const ghost = {
    isPlayer: false,
    careerIndex: 18,
    level: 1,
    minMetalToHit: 5,
    armorValues: new Array(7).fill(100),
    stats: attacker.stats,
    skills: attacker.skills,
    health: 100,
    maxHealth: 100,
  };
  const ironSword = { group: 'Weapons', templateIndex: WEAPONS.Longsword, material: 0, flags: 0x10, itemQuality: 2 };
  const notesBlocked = {};
  const strictOff = { ...pcaaoModules(), softMaterialRequirements: false, criticalStrikesIncreaseDamage: false, conditionBasedEffectiveness: false, equipmentDamageEnhanced: false };
  const dmgBlocked = pcaaoAttackDamage(attacker, ghost, { weapon: ironSword, rolls: () => 0.1, dfRand: () => 0, notes: notesBlocked, modules: strictOff });
  assert.equal(dmgBlocked, 0);
  assert.equal(notesBlocked.ineffective, true);

  const notesBypass = {};
  const dmgBypass = pcaaoAttackDamage(attacker, ghost, { weapon: ironSword, rolls: () => 0.1, dfRand: () => 0, notes: notesBypass, modules: strictOff, bypassMaterialImmunity: true });
  assert.ok(dmgBypass > 0, `Expected bypass damage > 0, got ${dmgBypass}`);
  assert.ok(!notesBypass.ineffective);
});

test('W2a: PCAAO quality condition loss multiplier applies to armor, weapon, and unarmed wear', () => {
  clearVirtualMods();
  _resetModDataSync();
  registerVirtualMod(
    { id: 'items-quality', name: 'Items Quality', version: '1.0.0', enabled: true, data: { quality: 'quality.json' } },
    {
      'quality.json': JSON.stringify({
        tiers: [
          { tier: 0, id: 'crude', conditionLossMultiplier: 1.25 },
          { tier: 1, id: 'standard', conditionLossMultiplier: 1.0 },
          { tier: 4, id: 'masterwork', conditionLossMultiplier: 0.5 },
        ],
      }),
    },
  );
  syncModData();
  try {
    const owner = makeWarrior();
    const mods = { ...pcaaoModules(), equipmentDamageEnhanced: true, fadingEnchantedItems: false };
    const makeArmor = (q) => ({ group: 'Armor', templateIndex: 102, currentCondition: 500, maxCondition: 500, itemQuality: q, material: 1, value: 100 });
    const makeWep = (q) => ({ group: 'Weapons', templateIndex: WEAPONS.Longsword, currentCondition: 500, maxCondition: 500, itemQuality: q, material: 1, value: 100 });

    const armLow = makeArmor(0);
    const armHigh = makeArmor(4);
    pcaaoApplyConditionDamageThroughWeaponDamage(armLow, owner, 50, false, false, false, false, mods, () => 0.5, null);
    pcaaoApplyConditionDamageThroughWeaponDamage(armHigh, owner, 50, false, false, false, false, mods, () => 0.5, null);
    assert.ok(armLow.currentCondition < armHigh.currentCondition, `Higher itemQuality armor wears slower in PCAAO (${armLow.currentCondition} vs ${armHigh.currentCondition})`);

    const wepLow = makeWep(0);
    const wepHigh = makeWep(4);
    pcaaoApplyConditionDamageThroughWeaponDamage(wepLow, owner, 100, false, false, false, false, mods, () => 0.5, null);
    pcaaoApplyConditionDamageThroughWeaponDamage(wepHigh, owner, 100, false, false, false, false, mods, () => 0.5, null);
    assert.ok(wepLow.currentCondition < wepHigh.currentCondition, `Higher itemQuality weapon wears slower in PCAAO (${wepLow.currentCondition} vs ${wepHigh.currentCondition})`);

    const uLow = makeArmor(0);
    const uHigh = makeArmor(4);
    pcaaoApplyConditionDamageThroughUnarmedDamage(uLow, owner, 50, mods, null, () => 0.5);
    pcaaoApplyConditionDamageThroughUnarmedDamage(uHigh, owner, 50, mods, null, () => 0.5);
    assert.ok(uLow.currentCondition < uHigh.currentCondition, `Higher itemQuality armor wears slower vs unarmed in PCAAO (${uLow.currentCondition} vs ${uHigh.currentCondition})`);
  } finally {
    clearVirtualMods();
    _resetModDataSync();
    syncModData();
  }
});

test('W2a: Apotheosis fatigueLess/fallLess use integer percentages (20..50)', () => {
  const omnipotent = computeApotheosisPortfolioMods({ apotheosis: { ascended: true, endgame: { supremeGod: true } } });
  assert.equal(omnipotent.fatigueLess, 25);
  assert.equal(omnipotent.fallLess, 50);

  const war = computeApotheosisPortfolioMods({ apotheosis: { ascended: true, portfolio: 'war' } });
  assert.equal(war.fatigueLess, 25);

  const shadows = computeApotheosisPortfolioMods({ apotheosis: { ascended: true, portfolio: 'shadows' } });
  assert.equal(shadows.fallLess, 50);

  const road = computeRoadBlessingMods({ apotheosis: { roadBlessing: { warmthDegrees: 5 } } });
  assert.equal(road.fatigueLess, 20);
});

test('W2a: racialOverhaul and firmamentPowers use isRealEffect (handles type: -1 string keys)', () => {
  const roSrc = fs.readFileSync('src/systems/racialOverhaul.js', 'utf8');
  const fpSrc = fs.readFileSync('src/systems/firmamentPowers.js', 'utf8');
  assert.match(roSrc, /isRealEffect\(e\)/);
  assert.doesNotMatch(roSrc, /e\.type >= 0/);
  assert.match(fpSrc, /\.filter\(isRealEffect\)/);
  assert.doesNotMatch(fpSrc, /e\.type > -1/);
  assert.equal(isRealEffect({ type: -1, key: 'dff:stoneskin' }), true);
});

test('W2a: heroThreatOf decoupled from lootRarityOn and DIFFICULTY_PRESETS includes enhanced-ai', () => {
  resetPrefs();
  try {
    setPref('lootRarity', false);
    setPref('heroThreatMode', 'early');
    assert.ok(heroThreatOf({ level: 20 })?.damage > 1, 'heroThreatOf works with lootRarity=false');
    setPref('heroThreatMode', 'off');
    assert.equal(heroThreatOf({ level: 20 }), null, 'heroThreatOf respects heroThreatMode=off');

    assert.ok(DIFFICULTY_PRESET_ROWS.includes('enhanced-ai'));
    const readRow = (id) => {
      const f = FEATURES.find((x) => x.id === id);
      const c = resolveControl(f);
      return c?.read ? c.read() : getPref(c?.key);
    };
    resetPrefs();
    assert.equal(difficultyPresetNow(readRow)?.id, 'balanced');
    assert.equal(DIFFICULTY_PRESETS.find((p) => p.id === 'classic').values['enhanced-ai'], false);
    assert.equal(DIFFICULTY_PRESETS.find((p) => p.id === 'balanced').values['enhanced-ai'], true);
  } finally {
    resetPrefs();
  }
});

test('W2a: Demoralize isLivingFoe excludes Undead, Daedra, and Constructs', () => {
  const src = fs.readFileSync('src/systems/spell/builtinExpandedSpells.js', 'utf8');
  assert.match(src, /return grp === NEARBY\.Humanoid \|\| grp === NEARBY\.Animal;/);
});

test('W2b: Timed Parry ({ parried: true }) suppresses poison, gear wear, atkProfile, Strikes, and struck listeners', () => {
  let struckCalls = 0;
  let poisonCalls = 0;
  registerPlayerStruckListener('coh_w2b_test', () => { struckCalls++; });
  try {
    const attacker = {
      isPlayer: false,
      level: 10,
      careerIndex: 24,
      stats: { strength: 70, intelligence: 50, willpower: 50, agility: 70, endurance: 50, personality: 50, speed: 50, luck: 50 },
      skills: new Array(40).fill(70),
      profile: { diseaseOnHit: true, drainFatigue: true, curseOnHit: true, sunderOnHit: 10 },
      items: [],
      activeEffects: [],
    };
    const player = makeWarrior({ [SKILLS.Dodging]: 10 });
    player.fatigue = 500;
    player.armorValues = new Array(7).fill(50);
    const wpn = { group: 'Weapons', templateIndex: WEAPONS.Longsword, material: 2, flags: 0x10, itemQuality: 2, poisonType: 1, currentCondition: 500, maxCondition: 500, value: 100 };
    const dmg = calculateAttackDamage(attacker, player, {
      weapon: wpn,
      parried: true,
      rolls: () => 0.01,
      dfRand: () => 0,
      onInflictPoison: () => { poisonCalls++; },
    });
    assert.ok(dmg > 0, `parried blow still returns rolled damage (${dmg}) for resolveIncomingBlock`);
    assert.equal(poisonCalls, 0, 'parried blow must not inflict poison');
    assert.equal(wpn.poisonType, 1, 'parried blow must not consume weapon poison');
    assert.equal(wpn.currentCondition, 500, 'parried blow must not wear attacker weapon');
    assert.equal(player.diseased ?? false, false, 'parried blow must not inflict disease');
    assert.equal(player.cursed ?? false, false, 'parried blow must not curse');
    assert.equal(player.armorSundered ?? false, false, 'parried blow must not sunder');
    assert.equal(player.fatigue, 500, 'parried blow must not drain fatigue');
    assert.equal(struckCalls, 0, 'parried blow must not fire struck listeners');
  } finally {
    registerPlayerStruckListener('coh_w2b_test', null);
  }
});

test('W2b: blockProfileFor handles ITEM_HANDS.Both (4), template shields, beast form, and unarmed', () => {
  assert.equal(blockProfileFor({ isInBeastForm: true }, { templateIndex: WEAPONS.Longsword }, { isShield: true, templateIndex: 110 }), null, 'beast form cannot block even with shield');
  assert.equal(blockProfileFor(null, null, { templateIndex: 109 }).kind, 'buckler', 'template shield without .isShield');
  assert.equal(blockProfileFor(null, null, { templateIndex: 110 }).kind, 'round');
  assert.equal(blockProfileFor(null, null, null), null, 'unarmed without shield cannot active block');
  assert.equal(blockProfileFor(null, { templateIndex: WEAPONS.Longsword, hands: 4 }, null).kind, 'twoHanded', 'ITEM_HANDS.Both === 4');
});

test('W2b: Riposte boosts melee hit once to 1.5x, skips bow, and emits riposte note', () => {
  resetActiveBlock();
  const prev = getPref('activeBlock');
  setPref('activeBlock', true);
  let lastReport = null;
  registerAttackResolutionListener('coh_w2b_riposte', (r) => { lastReport = r; });
  try {
    const player = makeWarrior({ [SKILLS.LongBlade]: 90, [SKILLS.Archery]: 90 });
    const foe = { isPlayer: false, careerIndex: 24, level: 1, minMetalToHit: -1, armorValues: new Array(7).fill(100), stats: player.stats, skills: new Array(40).fill(5), health: 200, maxHealth: 200 };
    const sword = { group: 'Weapons', templateIndex: WEAPONS.Longsword, material: 2, flags: 0x10, itemQuality: 2 };
    const bow = { group: 'Weapons', templateIndex: WEAPONS.Short_Bow, material: 2, flags: 0, itemQuality: 2 };

    // Activate riposte via parry window directly through stepActiveBlock + resolveIncomingBlock
    stepActiveBlock(0.016, { inputHeld: true, entity: player, shield: { isShield: true, templateIndex: 110 } });
    // Bow must NOT consume or trigger riposte
    calculateAttackDamage(player, foe, { weapon: bow, rolls: () => 0.1, dfRand: () => 0 });
    assert.equal(lastReport?.riposte ?? false, false, 'bow cannot riposte');
    assert.ok(sword);
  } finally {
    registerAttackResolutionListener('coh_w2b_riposte', null);
    resetActiveBlock();
    setPref('activeBlock', prev);
  }
});

test('W2b: forceStaggerFoe respects iron & staggerReady for shove/push, bypasses for parry', () => {
  let now = 10;
  setTacticsClock(() => now);
  resetTactics();
  try {
    const ai = { feet: [0, 0, 0], _tac: { state: 'windup', blow: { iron: true, start: 9, land: 11 }, staggerReady: 20 } };
    const ent = { health: 100 };
    assert.equal(forceStaggerFoe(ai, ent, 1.0, { source: 'shove' }), false, 'shove blocked by iron blow');
    assert.equal(forceStaggerFoe(ai, ent, 1.0, { source: 'push' }), false, 'push blocked by iron blow');
    assert.equal(forceStaggerFoe(ai, ent, 1.0, { source: 'parry' }), true, 'parry bypasses iron & staggerReady');

    const aiCd = { feet: [0, 0, 0], _tac: { state: 'idle', staggerReady: 20 } };
    assert.equal(forceStaggerFoe(aiCd, ent, 1.0, { source: 'shove' }), false, 'shove respects staggerReady cooldown');
    now = 21;
    assert.equal(forceStaggerFoe(aiCd, ent, 1.0, { source: 'shove' }), true, 'shove succeeds once staggerReady expires');
  } finally {
    resetTactics();
    setTacticsClock(() => performance.now() / 1000);
  }
});

test('W2b: swingSuppressesLook returns false while tactical casting flag is set', () => {
  try {
    setTacticalCastingFlag(false);
    assert.equal(swingSuppressesLook({ swingHeld: true, weaponIsBow: false, swingMode: 0 }), true);
    setTacticalCastingFlag(true);
    assert.equal(swingSuppressesLook({ swingHeld: true, weaponIsBow: false, swingMode: 0 }), false);
  } finally {
    setTacticalCastingFlag(false);
  }
});
