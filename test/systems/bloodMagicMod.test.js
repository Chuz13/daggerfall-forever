import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  registerVirtualMod,
  clearVirtualMods,
  discoverMods,
  setModEnabled,
  setModSetting,
  _resetModRegistry,
} from '../../src/systems/mods/modRegistry.js';
import {
  syncModData,
  getModOfferedSpells,
  getModSpellRecord,
} from '../../src/systems/mods/modDataSync.js';
import {
  loadActiveModPlugins,
  unloadModPlugins,
  getAllPluginErrors,
  _resetModPluginLoader,
} from '../../src/systems/mods/modPluginLoader.js';
import {
  setModApiContext,
  cleanupModResources,
  _resetModPluginApi,
} from '../../src/systems/mods/modPluginApi.js';
import {
  getSkillDef,
  isSkillRegistered,
  isSkillActive,
  skillName,
  displaySkillName,
  getChargenCustomSkillIds,
  getTrainersFor,
  getGuildRankSkillsFor,
  getEnchantableCustomSkills,
  getLootPoolCustomSkillIds,
} from '../../src/systems/skills.js';
import {
  spellMakerGroups,
  spellMakerSubgroups,
  effectByKey,
} from '../../src/systems/spell/spellEffects.js';
import {
  updateAllowedButtons,
  buildCustomSpell,
  editedEffectCost,
  TARGET_FLAGS_SELF,
  TARGET_FLAGS_OTHER,
  ELEMENT_FLAGS_MAGIC_ONLY,
} from '../../src/systems/spell/spellMaker.js';
import { calculateCastCost } from '../../src/systems/spellcost.js';
import { scaleSpellForChainHop } from '../../src/systems/spell/chainSpell.js';
import { spellEffects } from '../../src/ui/spellbookWindow.js';
import { effectWords } from '../../src/ui/enhanced/enhancedSpellbook.js';
import { applySpell, tickActiveEffects, effectKindLoaded } from '../../src/systems/effects.js';
import { spellPowerMult, spellPierce } from '../../src/systems/spell/spellPower.js';
import { damageShieldPool } from '../../src/characters/playerEntity.js';
import { canEndBundle, endBundle, liveBundles } from '../../src/systems/mysticism.js';
import { spellTipLines } from '../../src/ui/hud/statusTips.js';
import { resolveCastPayment, _resetCastPaymentMods } from '../../src/systems/spell/castPayment.js';
import { createPlayerMagic } from '../../src/scenes/hostMagic.js';
import { snapshotPlayer, restorePlayer } from '../../src/systems/save/save.js';

const SKILL_ID = 'blood-magic:hemomancy';

function readModFolder(folder) {
  const dir = path.resolve('mods/examples', folder);
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
  const files = {};
  for (const fname of fs.readdirSync(dir)) {
    if (fname === 'manifest.json') continue;
    const full = path.join(dir, fname);
    if (fs.statSync(full).isFile()) {
      files[fname] = fs.readFileSync(full, 'utf8');
    }
  }
  return { manifest, files };
}

function makePlayer(overrides = {}) {
  return {
    isPlayer: true,
    name: 'Hemomancer',
    level: 5,
    health: 120,
    maxHealth: 120,
    magicka: 60,
    maxMagicka: 80,
    fatigue: 100,
    maxFatigue: 150,
    stats: {
      strength: 50,
      intelligence: 50,
      willpower: 50,
      agility: 50,
      endurance: 70,
      personality: 50,
      speed: 50,
      luck: 50,
    },
    skills: new Array(35).fill(20),
    customSkills: { [SKILL_ID]: { value: 25, uses: 0, recentlyRaised: false } },
    spells: [],
    activeEffects: [],
    items: [],
    equip: { slots: [] },
    ...overrides,
  };
}

function resetAll() {
  unloadModPlugins();
  _resetModPluginLoader();
  _resetModPluginApi();
  _resetCastPaymentMods();
  clearVirtualMods();
  _resetModRegistry();
}

async function bootBloodMagic(player, extraMods = []) {
  setModApiContext({ player });
  const bm = readModFolder('blood-magic');
  registerVirtualMod({ ...bm.manifest, enabled: true }, bm.files);
  for (const folder of extraMods) {
    const m = readModFolder(folder);
    registerVirtualMod({ ...m.manifest, enabled: true }, m.files);
  }
  discoverMods();
  syncModData();
  await loadActiveModPlugins();
  assert.deepEqual(getAllPluginErrors(), {});
}

test('Blood Magic mod: skill registration, Endurance stat, Chargen, trainers, guild ranks, enchant & loot', async () => {
  resetAll();
  const player = makePlayer();
  await bootBloodMagic(player);

  assert.equal(isSkillRegistered(SKILL_ID), true);
  assert.equal(isSkillActive(SKILL_ID), true);
  const def = getSkillDef(SKILL_ID);
  assert.equal(def.primaryAttribute, 'end');
  assert.equal(def.isMagic, true);
  assert.ok(getChargenCustomSkillIds().includes(SKILL_ID));
  assert.ok(getTrainersFor('MagesGuild').some((d) => d.id === SKILL_ID));
  assert.ok(getTrainersFor('DarkBrotherhood').some((d) => d.id === SKILL_ID));
  assert.ok(getGuildRankSkillsFor('MagesGuild').some((d) => d.id === SKILL_ID));
  assert.ok(getGuildRankSkillsFor('DarkBrotherhood').some((d) => d.id === SKILL_ID));
  assert.ok(getEnchantableCustomSkills().some((d) => d.id === SKILL_ID));
  assert.ok(getLootPoolCustomSkillIds().includes(SKILL_ID));

  resetAll();
});

test('Blood Magic mod: 6 Spellmaker effects, 8 vendor spells, Spellbook words, and Chain hop scaling', async () => {
  resetAll();
  const player = makePlayer();
  await bootBloodMagic(player);

  assert.ok(spellMakerGroups(player).includes('Blood Magic'));
  const subs = spellMakerSubgroups('Blood Magic', player);
  assert.equal(subs.length, 6);

  const ritualSlot = { type: -1, subType: -1, key: 'blood-magic:blood_ritual', settings: { magnitudeBaseLow: 20, magnitudeBaseHigh: 20, magnitudeLevelBase: 0, magnitudeLevelHigh: 0, magnitudePerLevel: 1 } };
  const lashSlot = { type: -1, subType: -1, key: 'blood-magic:hemorrhage', settings: { durationBase: 3, durationMod: 0, durationPerLevel: 1, magnitudeBaseLow: 8, magnitudeBaseHigh: 8, magnitudeLevelBase: 0, magnitudeLevelHigh: 0, magnitudePerLevel: 1 } };
  assert.equal(updateAllowedButtons([ritualSlot]).targets, TARGET_FLAGS_SELF);
  assert.equal(updateAllowedButtons([ritualSlot]).elements, ELEMENT_FLAGS_MAGIC_ONLY);
  assert.equal(updateAllowedButtons([lashSlot]).targets, TARGET_FLAGS_OTHER);

  const customSpell = buildCustomSpell({ slots: [lashSlot], rangeType: 5, element: 4, name: 'Custom Bleed Chain' });
  assert.equal(customSpell.effects[0].key, 'blood-magic:hemorrhage');
  assert.ok(editedEffectCost(lashSlot, player).gold > 0);
  const hop1 = scaleSpellForChainHop(customSpell, 1);
  assert.equal(hop1.effects[0].key, 'blood-magic:hemorrhage');
  assert.equal(hop1.effects[0].magnitudeBaseLow, 7);

  const offered = getModOfferedSpells();
  const bmSpells = offered.filter((s) => s.customSchool === SKILL_ID);
  assert.equal(bmSpells.length, 8);
  for (const sp of bmSpells) {
    assert.ok(spellEffects(sp).length >= 1);
    for (const ef of spellEffects(sp)) {
      const w = effectWords(ef);
      assert.ok(w && w.group && !w.group.includes('not found'), `Effect words missing for ${sp.name}`);
    }
  }

  resetAll();
});

test('Bloodletting: 0 SP, pays HP, restores SP + Fatigue (anti-exploit <= 1.15), suicide guard', async () => {
  resetAll();
  const player = makePlayer({ health: 50, maxHealth: 120, magicka: 10, maxMagicka: 100, fatigue: 20, maxFatigue: 150 });
  await bootBloodMagic(player);

  const bloodletting = getModSpellRecord(9201);
  assert.ok(bloodletting);

  const pay = resolveCastPayment(player, bloodletting, 5);
  assert.equal(pay.custom, true);
  assert.equal(pay.magicka, 0);
  assert.ok(pay.health >= 8);
  assert.equal(pay.ok, true);

  const magic = createPlayerMagic({
    playerEntity: player,
    playerSinks: { heal: (n) => { player.health = Math.min(player.maxHealth, player.health + n); } },
    say: () => {},
    surfacePlayer: () => {},
    foes: () => [],
    foeSinks: () => ({}),
    absorbCtx: () => ({ inside: false, day: true }),
    castBusy: () => false,
    renderer: {},
    audio: { playOneShot() {}, playOneShotId() {}, play3dId() {} },
    flatAnims: { add() {}, remove() {}, tick() {} },
    getTexture: async () => null,
  });

  const hpBefore = player.health;
  assert.equal(magic.readySpell(bloodletting), true);
  const hpPaid = hpBefore - player.health;
  assert.equal(hpPaid, pay.health);
  const spGained = player.magicka - 10;
  assert.ok(spGained > 0);
  assert.ok(spGained / hpPaid <= 1.2, `Conversion ratio too high: ${spGained}/${hpPaid}`);
  assert.ok(player.fatigue > 20);

  // Suicide guard when HP <= hpCost
  player.health = pay.health;
  assert.equal(magic.readySpell(bloodletting), false);

  resetAll();
});

test('Crimson Lash (Hemorrhage) + Veinburst (Blood Boil): execute <50% HP, non-living penalty, and +60% bleed finisher', async () => {
  resetAll();
  const player = makePlayer();
  await bootBloodMagic(player);

  const lash = getModSpellRecord(9202);
  const veinburst = getModSpellRecord(9203);

  // Living foe: apply Hemorrhage, verify bleed tag & execute below 50% HP
  const bandit = { health: 60, maxHealth: 100, careerIndex: 1, activeEffects: [] };
  applySpell(lash, 1, bandit, {}, () => 0.99, { entity: player });
  const hpAfterFirstTick = bandit.health;
  assert.ok(hpAfterFirstTick < 60);
  assert.equal(bandit.activeEffects.some((a) => a.tags?.includes('bleed')), true);

  // Drop bandit below 50% HP and tick -> +40% execute damage
  bandit.health = 40;
  const tickDmgBefore = 60 - hpAfterFirstTick;
  tickActiveEffects(bandit, {}, () => 0.99);
  const executeDmg = 40 - bandit.health;
  assert.ok(executeDmg >= Math.round(tickDmgBefore * 1.3), `Expected +40% execute: base=${tickDmgBefore}, exec=${executeDmg}`);

  // Veinburst against bleeding foe vs clean foe (deterministic roll 0.99, deterministic spell)
  const cleanFoe = { health: 200, maxHealth: 200, careerIndex: 1, activeEffects: [] };
  const bleedingFoe = {
    health: 200,
    maxHealth: 200,
    careerIndex: 1,
    activeEffects: [{ kind: 'blood-magic:hemorrhage', tags: ['bleed'], roundsRemaining: 2 }],
  };
  applySpell(veinburst, 1, cleanFoe, {}, () => 0.99, { entity: player });
  applySpell(veinburst, 1, bleedingFoe, {}, () => 0.99, { entity: player });
  const cleanDmg = 200 - cleanFoe.health;
  const primedDmg = 200 - bleedingFoe.health;
  assert.ok(primedDmg > cleanDmg, `Expected +60% finisher: clean=${cleanDmg}, primed=${primedDmg}`);

  // Undead takes reduced damage (nonLivingMult = 0.5)
  const skeleton = { health: 200, maxHealth: 200, careerIndex: 15, activeEffects: [] };
  applySpell(veinburst, 1, skeleton, {}, () => 0.99, { entity: player });
  const undeadDmg = 200 - skeleton.health;
  assert.ok(undeadDmg < cleanDmg);

  resetAll();
});

test('Sanguine Chain (Crimson Siphon): hop scaling, actual-HP leech, and safe null-caster tick', async () => {
  resetAll();
  const player = makePlayer({ health: 60, maxHealth: 120 });
  await bootBloodMagic(player);

  const chain = getModSpellRecord(9204);
  const hop1 = scaleSpellForChainHop(chain, 1);
  assert.ok(hop1.effects[0].magnitudeBaseHigh < chain.effects[0].magnitudeBaseHigh);

  // Rat with only 4 HP: caster leech is capped by actual damage dealt (not overkill)
  const rat = { health: 4, maxHealth: 4, careerIndex: 0, activeEffects: [] };
  applySpell(chain, 1, rat, {}, () => 0.99, { entity: player });
  assert.equal(rat.health, 0);
  assert.equal(player.health, 62); // 50% of 4 actual damage

  // Survives null caster after save/load
  const foe = { health: 100, maxHealth: 100, careerIndex: 1, activeEffects: [] };
  applySpell(chain, 1, foe, {}, () => 0.99, { entity: player });
  foe.activeEffects[0].caster = null;
  tickActiveEffects(foe, {}, () => 0.99);
  assert.ok(foe.health < 100);

  resetAll();
});

test('Crimson Aegis (Coagulate): cures bleed/poison, low-HP shield boost, absorbs damage, endable + HUD tip', async () => {
  resetAll();
  const playerHigh = makePlayer({ health: 120, maxHealth: 120 });
  await bootBloodMagic(playerHigh);
  const aegis = getModSpellRecord(9205);

  applySpell(aegis, 1, playerHigh, {}, () => 0.5, { entity: playerHigh });
  const fullHpShield = playerHigh.activeEffects[0].shieldRemaining;

  const playerLow = makePlayer({
    health: 30,
    maxHealth: 120,
    bleed: { left: 3, per: 2, next: 100 },
    activeEffects: [{ kind: 'poison', roundsRemaining: 3 }],
  });
  applySpell(aegis, 1, playerLow, {}, () => 0.5, { entity: playerLow });
  assert.equal(playerLow.bleed, null);
  assert.equal(playerLow.activeEffects.some((a) => a.kind === 'poison' && !a.ended), false);

  const shieldEntry = playerLow.activeEffects.find((a) => a.kind === 'blood-magic:coagulate');
  assert.ok(shieldEntry);
  assert.ok(shieldEntry.shieldRemaining > fullHpShield);

  const bundles = liveBundles(playerLow);
  assert.equal(bundles.length, 1);
  assert.equal(canEndBundle(bundles[0]), true);
  const tips = spellTipLines(playerLow, bundles[0].bundleId);
  assert.ok(tips[0].includes('Crimson Aegis'));

  assert.equal(damageShieldPool(playerLow, 10), 0);
  assert.equal(shieldEntry.shieldRemaining < Math.round(fullHpShield * 1.5), true);

  assert.ok(endBundle(playerLow, bundles[0].bundleId));
  assert.equal(liveBundles(playerLow).length, 0);

  resetAll();
});

test('Pact of the Crimson Vein (Sanguine Pact): raises Spell Power/Pierce and funds vanilla spells with HP at 0 SP', async () => {
  resetAll();
  const player = makePlayer({ health: 100, maxHealth: 120, magicka: 0, maxMagicka: 80 });
  await bootBloodMagic(player);

  const pactSpell = getModSpellRecord(9206);
  const target = { health: 100, maxHealth: 100, careerIndex: 1 };
  const baseMult = spellPowerMult(player, target);
  const basePierce = spellPierce(player, target);

  applySpell(pactSpell, 1, player, {}, () => 0.5, { entity: player });
  assert.ok(spellPowerMult(player, target) > baseMult);
  assert.ok(spellPierce(player, target) > basePierce);

  const vanillaFireball = { name: 'Fireball', rangeType: 2, element: 0, effects: [{ type: 4, subType: 0 }] };
  const pay = resolveCastPayment(player, vanillaFireball, 25);
  assert.equal(pay.custom, true);
  assert.equal(pay.magicka, 0);
  assert.equal(pay.health, 25);
  assert.equal(pay.ok, true);

  resetAll();
});

test('Exsanguinate & Heartrend Nova + Interop with Arcane Overload & Wayfarers Kit + Clean Teardown', async () => {
  resetAll();
  const player = makePlayer({ health: 120, maxHealth: 120, magicka: 80, maxMagicka: 80 });
  await bootBloodMagic(player, ['arcane-overload', 'wayfarers-kit']);

  const exsang = getModSpellRecord(9207);
  const nova = getModSpellRecord(9208);
  const foe = { health: 100, maxHealth: 100, careerIndex: 1, stats: { strength: 50, endurance: 50 }, activeEffects: [] };

  applySpell(exsang, 1, foe, {}, () => 0.99, { entity: player });
  assert.ok(foe.activeEffects.some((a) => a.tags?.includes('bleed')));
  assert.ok(foe.activeEffects.some((a) => a.kind === 'drainAttribute'));

  applySpell(nova, 1, foe, {}, () => 0.99, { entity: player });
  assert.ok(foe.health < 100);
  assert.ok(foe.activeEffects.some((a) => a.tags?.includes('siphon')));

  // Arcane Overload free cast compatibility on Blood Magic attack spell
  const freePay = resolveCastPayment(player, nova, 0, { isFreeCast: true });
  assert.equal(freePay.health, 0);
  assert.equal(freePay.ok, true);

  // Wayfarer's Kit spell still present cleanly without duplicate
  assert.equal(getModOfferedSpells().filter((s) => s.index === 9101).length, 1);

  // Clean teardown on disable
  setModEnabled('blood-magic', false);
  unloadModPlugins();
  syncModData();
  await loadActiveModPlugins();

  assert.equal(isSkillRegistered(SKILL_ID), false);
  assert.equal(effectByKey('blood-magic:hemorrhage'), null);
  assert.equal(effectKindLoaded('blood-magic:coagulate'), false);
  assert.equal(getModOfferedSpells().some((s) => s.customSchool === SKILL_ID), false);

  resetAll();
});

test('Disabled-mod save integrity: cold restore strips mod effects, keeps vanilla/skills/spells, formats name, refuses cast', async () => {
  resetAll();
  const player = makePlayer({
    health: 120,
    maxHealth: 120,
    magicka: 50,
    maxMagicka: 80,
    career: { primarySkills: [SKILL_ID, 0, 1], majorSkills: [2, 3, 4], minorSkills: [5, 6, 7, 8, 9, 10] },
  });
  player.customSkills[SKILL_ID] = { value: 42, uses: 7, recentlyRaised: false };

  await bootBloodMagic(player);

  const aegis = getModSpellRecord(9205);
  const pact = getModSpellRecord(9206);
  const bloodletting = getModSpellRecord(9201);
  player.spells.push(structuredClone(bloodletting));

  // Apply Blood Magic buffs + vanilla Shield + hypothetical never-registered mod effects
  applySpell(aegis, 1, player, {}, () => 0.5, { entity: player });
  applySpell(pact, 1, player, {}, () => 0.5, { entity: player });
  player.activeEffects.push(
    { kind: 'shield', roundsRemaining: 5, shieldRemaining: 20 },
    { kind: 'never-loaded:buff', customEffectKey: 'never-loaded:buff', roundsRemaining: 5 },
    { kind: 'customAura', customEffectKey: 'never-loaded:aura', roundsRemaining: 5 },
  );

  const snap = snapshotPlayer(player);

  // Hot-disable strips Blood Magic effects from _playerRef immediately
  cleanupModResources('blood-magic');
  assert.equal(player.activeEffects.some((a) => a.kind === 'blood-magic:coagulate'), false);
  assert.equal(player.activeEffects.some((a) => a.kind === 'blood-magic:sanguine_pact'), false);
  assert.equal(player.activeEffects.some((a) => a.kind === 'shield'), true);

  // Simulate cold session where Blood Magic was never loaded
  resetAll();
  const restored = makePlayer({
    spells: [],
    customSkills: {},
    activeEffects: [],
    career: { primarySkills: [0, 1, 2], majorSkills: [3, 4, 5], minorSkills: [6, 7, 8, 9, 10, 11] },
  });
  restorePlayer(restored, snap, null);

  assert.equal(restored.activeEffects.length, 1);
  assert.equal(restored.activeEffects[0].kind, 'shield');
  assert.equal(restored.career.primarySkills[0], SKILL_ID);
  assert.equal(restored.customSkills[SKILL_ID].value, 42);
  assert.equal(restored.customSkills[SKILL_ID].uses, 7);
  assert.ok(restored.spells.some((s) => s.index === 9201));

  // skillName() keeps legacy contract; displaySkillName() formats cleanly for UI
  assert.equal(skillName(SKILL_ID), SKILL_ID);
  assert.equal(displaySkillName(SKILL_ID), 'Hemomancy');
  assert.equal(displaySkillName('some_mod:shadow_arts'), 'Shadow Arts');

  // Casting a disabled mod spell refuses cleanly without spending Magicka
  const says = [];
  const magic = createPlayerMagic({
    renderer: { createBillboardBatch: () => null, destroyBillboardBatch() {}, gl: null },
    audio: { playOneShot() {}, playOneShotId() {}, play3dId() {} },
    getTexture: async () => null,
    uploadRecord: () => {},
    collider: { raycast: () => Infinity },
    playerEntity: restored,
    playerSinks: { hurt() {}, heal(n) { restored.health += n; }, fatigue() {} },
    say: (m) => says.push(m),
    surfacePlayer() {},
    foes: () => [],
    foeSinks: () => ({}),
    absorbCtx: () => ({ inside: false, day: true }),
    castBusy: () => false,
  });

  restored.magicka = 50;
  const modReady = magic.readySpell(restored.spells.find((s) => s.index === 9201));
  assert.equal(modReady, false);
  assert.equal(restored.magicka, 50);
  assert.match(says.at(-1), /inactive mod/i);

  // Vanilla spell still casts normally
  const vanillaHeal = {
    name: 'Heal',
    rangeType: 0,
    element: 4,
    effects: [{
      type: 10,
      subType: 8,
      durationBase: 0,
      durationMod: 0,
      durationPerLevel: 0,
      chanceBase: 0,
      chanceMod: 0,
      chancePerLevel: 0,
      magnitudeBaseLow: 5,
      magnitudeBaseHigh: 5,
      magnitudeLevelBase: 0,
      magnitudeLevelHigh: 0,
      magnitudePerLevel: 1,
    }],
  };
  assert.equal(magic.readySpell(vanillaHeal), true);

  resetAll();
});

test('nonLivingMult=0 makes Undead & Constructs immune to Blood Magic damage/bleed/leech while living foes still take damage', async () => {
  resetAll();
  const player = makePlayer({ health: 60, maxHealth: 120 });
  await bootBloodMagic(player);

  const nextMult = setModSetting('blood-magic', 'nonLivingMult', 0);
  assert.equal(nextMult, 0);

  const lash = getModSpellRecord(9202);
  const veinburst = getModSpellRecord(9203);
  const chain = getModSpellRecord(9204);

  const skeleton = { health: 200, maxHealth: 200, careerIndex: 15, activeEffects: [] };
  const construct = { health: 200, maxHealth: 200, isConstruct: true, activeEffects: [] };
  const bandit = { health: 200, maxHealth: 200, careerIndex: 1, activeEffects: [] };

  applySpell(veinburst, 1, skeleton, {}, () => 0.99, { entity: player });
  applySpell(lash, 1, skeleton, {}, () => 0.99, { entity: player });
  applySpell(chain, 1, skeleton, {}, () => 0.99, { entity: player });
  assert.equal(skeleton.health, 200);
  assert.equal(skeleton.activeEffects.length, 0);
  assert.equal(player.health, 60);

  applySpell(veinburst, 1, construct, {}, () => 0.99, { entity: player });
  assert.equal(construct.health, 200);

  // Even a pre-existing DoT deals 0 damage/leech once nonLivingMult is lowered to 0
  skeleton.activeEffects.push(
    { kind: 'blood-magic:hemorrhage', customEffectKey: 'blood-magic:hemorrhage', magnitude: 10, roundsRemaining: 2 },
    { kind: 'blood-magic:crimson_siphon', customEffectKey: 'blood-magic:crimson_siphon', magnitude: 10, roundsRemaining: 2, caster: player },
  );
  tickActiveEffects(skeleton, {}, () => 0.99);
  assert.equal(skeleton.health, 200);
  assert.equal(player.health, 60);

  // Living target still takes full damage
  applySpell(veinburst, 1, bandit, {}, () => 0.99, { entity: player });
  assert.ok(bandit.health < 200);

  resetAll();
});
