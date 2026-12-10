import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import {
  EXPANDED_SPELLS_PREF,
  EXPANDED_EFFECT_KEYS,
  expandedSpellsEnabled,
  nightEyeBoost,
  builtinExpandedSpells,
  registerBuiltinExpandedSpells,
} from '../../src/systems/spell/builtinExpandedSpells.js';
import { FEATURES, checkFeature } from '../../src/systems/features.js';
import { whereIs } from '../../src/ui/settings/settingsMap.js';
import { setPref, getPref } from '../../src/systems/uiPrefs.js';
import {
  getCustomSpellEffects,
  effectByKey,
  portEffectDescription,
} from '../../src/systems/spell/spellEffects.js';
import { isReadyMadeSpellIndex } from '../../src/systems/spell/spellMaker.js';
import { calculateCastCost } from '../../src/systems/spellcost.js';
import { applySpell, hasActiveEffect, effectEntryLoaded, entityIsParalyzed } from '../../src/systems/effects.js';
import { meshGlow, spriteGlow, fistGlow } from '../../src/systems/weaponGlow.js';
import { pcaaoArmorToHit } from '../../src/combat/pcaao.js';
import { endBundle } from '../../src/systems/mysticism.js';
import {
  computeEntityMods,
  entityModsOf,
  entityArmorPoints,
  entitySkillMod,
  entityWeightMult,
  weaponBlowMods,
} from '../../src/systems/entityMods.js';
import { blowTaken } from '../../src/systems/blowTaken.js';
import { castRate } from '../../src/systems/castSpeed.js';
import { spellPowerMult, spellPierce } from '../../src/systems/spell/spellPower.js';
import { savingChance, EFFECT_FLAGS } from '../../src/systems/spellcast.js';
import { reportPlayerKill } from '../../src/systems/playerKills.js';
import { setPlayerDoor } from '../../src/systems/playerDoor.js';
import { SKILLS } from '../../src/systems/skills.js';
import { getConsoleCommand } from '../../src/systems/consoleCommands.js';
import { playerEntity } from '../../src/characters/playerEntity.js';

function makeEntity(extra = {}) {
  return {
    isPlayer: false,
    dead: false,
    level: 10,
    health: 100,
    maxHealth: 100,
    magicka: 100,
    maxMagicka: 100,
    fatigue: 200,
    stats: {
      strength: 50,
      intelligence: 60,
      willpower: 60,
      agility: 50,
      endurance: 50,
      personality: 50,
      speed: 50,
      luck: 50,
    },
    skills: new Array(35).fill(50),
    activeEffects: [],
    items: [],
    ...extra,
  };
}

const _savedPref = getPref(EXPANDED_SPELLS_PREF);
const _savedPlayerActive = playerEntity.activeEffects;
const _savedPlayerSpells = playerEntity.spells;
const _savedPlayerMagicka = playerEntity.magicka;
const _savedPlayerMaxMagicka = playerEntity.maxMagicka;

afterEach(() => {
  setPref(EXPANDED_SPELLS_PREF, _savedPref);
  playerEntity.activeEffects = _savedPlayerActive ?? [];
  playerEntity.spells = _savedPlayerSpells;
  playerEntity.magicka = _savedPlayerMagicka;
  playerEntity.maxMagicka = _savedPlayerMaxMagicka;
  computeEntityMods(playerEntity);
  setPlayerDoor(null);
});

test('Settings contract: feat:dff-expanded-spells is wired cleanly and toggles live', () => {
  registerBuiltinExpandedSpells();
  const entry = FEATURES.find((f) => f.id === 'dff-expanded-spells');
  assert.ok(entry, 'feat:dff-expanded-spells must exist in FEATURES');
  assert.deepEqual(checkFeature(entry), []);

  const loc = whereIs('feat:dff-expanded-spells');
  assert.equal(loc.tab.id, 'dff');
  assert.equal(loc.section.id, 'customSkills');

  setPref(EXPANDED_SPELLS_PREF, true);
  assert.equal(expandedSpellsEnabled(), true);
  assert.equal(effectEntryLoaded({ kind: 'dffStoneskin', customEffectKey: 'dff:stoneskin' }), true);

  playerEntity.activeEffects = [{ kind: 'dffStoneskin', magnitude: 15, roundsRemaining: 5 }];
  computeEntityMods(playerEntity);
  assert.ok(entityArmorPoints(playerEntity, 0) > 0);

  setPref(EXPANDED_SPELLS_PREF, false);
  assert.equal(expandedSpellsEnabled(), false);
  assert.equal(hasActiveEffect(playerEntity, 'dffStoneskin'), false);
  assert.equal(entityArmorPoints(playerEntity, 0), 0);
  assert.equal(effectEntryLoaded({ kind: 'dffStoneskin', customEffectKey: 'dff:stoneskin' }), false);
});

test('Catalog: 24 spells live in ready-made band (-47101..-47124), cover all 20 effect keys, and console command grants them', () => {
  setPref(EXPANDED_SPELLS_PREF, true);
  const spells = builtinExpandedSpells();
  assert.equal(spells.length, 24);
  const indices = new Set(spells.map((s) => s.index));
  assert.equal(indices.size, 24);
  const coveredKeys = new Set();
  for (const sp of spells) {
    assert.ok(sp.index <= -47101 && sp.index >= -47124, `unexpected index ${sp.index}`);
    assert.equal(isReadyMadeSpellIndex(sp.index), true, `spell ${sp.name} must be in ready-made band`);
    const cost = calculateCastCost(sp, makeEntity({ isPlayer: true }));
    assert.ok(cost.sp >= 5, `spell ${sp.name} should cost >= 5 SP`);
    for (const ef of sp.effects) {
      if (ef?.key) coveredKeys.add(ef.key);
    }
  }
  for (const k of Object.values(EXPANDED_EFFECT_KEYS)) {
    assert.ok(coveredKeys.has(k), `every effect key must have a ready-made spell (${k})`);
  }

  // Console command give_expanded_spells grants all 24 spells without duplicates
  playerEntity.spells = [];
  const cmd = getConsoleCommand('give_expanded_spells');
  assert.ok(cmd, 'give_expanded_spells console command must be registered');
  const msg1 = cmd.callback([]);
  assert.match(msg1, /24/);
  assert.equal(playerEntity.spells.length, 24);
  const msg2 = cmd.callback([]);
  assert.match(msg2, /already in your spellbook/i);
  assert.equal(playerEntity.spells.length, 24);

  const customEffects = getCustomSpellEffects({ activeOnly: true });
  const keys = new Set(customEffects.map((e) => e.key));
  for (const k of Object.values(EXPANDED_EFFECT_KEYS)) {
    assert.ok(keys.has(k), `missing custom spell effect ${k}`);
    assert.ok(effectByKey(k), `effectByKey(${k}) must resolve`);
    const desc = portEffectDescription(k);
    assert.ok(Array.isArray(desc) && desc.length >= 2, `description missing for ${k}`);
  }
});

test('Weakness to Element, Elemental Weapon, Stoneskin, Feather, Climate Ward, Sanctuary, Marked for Death', () => {
  setPref(EXPANDED_SPELLS_PREF, true);
  const spells = builtinExpandedSpells();
  const byIdx = new Map(spells.map((s) => [s.index, s]));

  const player = makeEntity({ isPlayer: true });
  const foe = makeEntity({ mobileType: 15 }); // Skeleton (Undead)
  const caster = { entity: player, sinks: {} };

  // Weakness to Fire (-47101)
  const baseChance = savingChance(0, EFFECT_FLAGS.Fire, foe).chance;
  applySpell(byIdx.get(-47101), 10, foe, {}, () => 0.99, caster, { bypassSavingThrows: true });
  assert.equal(hasActiveEffect(foe, 'dffWeakness'), true);
  assert.ok(savingChance(0, EFFECT_FLAGS.Fire, foe).chance < baseChance, 'fire saving chance should drop');
  assert.ok(blowTaken(100, player, foe, null, { kind: 'spell', element: 0 }) > 100);

  // Elemental Weapon (-47104)
  applySpell(byIdx.get(-47104), 10, player, {}, () => 0.5, caster);
  assert.ok(weaponBlowMods(null, 20, player, foe, { estimate: true }) > 20);

  // Oakflesh (-47105)
  applySpell(byIdx.get(-47105), 10, player, {}, () => 0.5, caster);
  assert.ok(entityArmorPoints(player, 0) > 0);

  // Feather (-47107)
  applySpell(byIdx.get(-47107), 10, player, {}, () => 0.5, caster);
  assert.ok(entityWeightMult(player) > 0);

  // Hearth's Embrace (-47108)
  applySpell(byIdx.get(-47108), 10, player, {}, () => 0.5, caster);
  const mods = entityModsOf(player);
  assert.ok(mods.coldDegrees > 0 && mods.heatDegrees > 0 && mods.dry > 0 && mods.fatigueLess > 0);

  // Sanctuary (-47115)
  applySpell(byIdx.get(-47115), 10, player, {}, () => 0.5, caster);
  assert.ok(blowTaken(100, foe, player, null, { kind: 'melee' }) < 100);

  // Mark for Death (-47116)
  applySpell(byIdx.get(-47116), 10, foe, {}, () => 0.99, caster, { bypassSavingThrows: true });
  assert.ok(entityArmorPoints(foe, 0) < 0);
  assert.ok(blowTaken(100, player, foe, null, { kind: 'melee' }) > 100);
});

test('Element switching: Cloak replaces element cleanly; Weakness stacks distinct elements and renews same', () => {
  setPref(EXPANDED_SPELLS_PREF, true);
  const spells = builtinExpandedSpells();
  const byIdx = new Map(spells.map((s) => [s.index, s]));

  const player = makeEntity({ isPlayer: true });
  const foe = makeEntity({ mobileType: 15 });
  const caster = { entity: player, sinks: {} };

  // Flame Cloak (-47109) -> Frost Cloak (-47110) replaces fire with frost
  applySpell(byIdx.get(-47109), 10, player, {}, () => 0.5, caster);
  assert.ok((entityModsOf(player).resist.fire ?? 0) > 0);
  applySpell(byIdx.get(-47110), 10, player, {}, () => 0.5, caster);
  const activeCloaks = player.activeEffects.filter((a) => !a.ended && a.kind === 'dffElementalCloak');
  assert.equal(activeCloaks.length, 1);
  assert.equal(activeCloaks[0].element, 1);
  assert.equal(entityModsOf(player).resist.fire ?? 0, 0);
  assert.ok((entityModsOf(player).resist.frost ?? 0) > 0);

  // Weakness to Fire (-47101) + Weakness to Magic (-47103) both persist; recasting Fire renews without duplicating
  applySpell(byIdx.get(-47101), 10, foe, {}, () => 0.99, caster, { bypassSavingThrows: true });
  applySpell(byIdx.get(-47103), 10, foe, {}, () => 0.99, caster, { bypassSavingThrows: true });
  applySpell(byIdx.get(-47101), 10, foe, {}, () => 0.99, caster, { bypassSavingThrows: true });
  const weaknesses = foe.activeEffects.filter((a) => !a.ended && a.kind === 'dffWeakness');
  assert.equal(weaknesses.length, 2);
  assert.deepEqual(weaknesses.map((w) => w.element).sort(), [0, 4]);
});

test('Saving throw & immunity: resisted hostile spells apply no debuff, damage, knockback, or flee', () => {
  setPref(EXPANDED_SPELLS_PREF, true);
  const spells = builtinExpandedSpells();
  const byIdx = new Map(spells.map((s) => [s.index, s]));
  const player = makeEntity({ isPlayer: true });
  const caster = { entity: player, sinks: {} };

  const immuneSkeleton = makeEntity({
    mobileType: 15,
    career: { immunityFlags: EFFECT_FLAGS.Magic | EFFECT_FLAGS.Fire },
  });

  // Weakness to Fire vs Fire-immune foe
  const rWeak = applySpell(byIdx.get(-47101), 10, immuneSkeleton, {}, () => 0.5, caster);
  assert.equal(hasActiveEffect(immuneSkeleton, 'dffWeakness'), false);
  assert.ok((rWeak.saved ?? 0) >= 1);

  // Mark for Death vs Magic-immune foe
  const rMark = applySpell(byIdx.get(-47116), 10, immuneSkeleton, {}, () => 0.5, caster);
  assert.equal(hasActiveEffect(immuneSkeleton, 'dffMarkedForDeath'), false);
  assert.ok((rMark.saved ?? 0) >= 1);

  // Arcane Harvest vs Magic-immune foe
  const rHarv = applySpell(byIdx.get(-47111), 10, immuneSkeleton, {}, () => 0.5, caster);
  assert.equal(hasActiveEffect(immuneSkeleton, 'dffArcaneHarvest'), false);
  assert.ok((rHarv.saved ?? 0) >= 1);

  // Force Push vs Magic-immune foe
  const aiPush = { feet: [3, 0, 4], knockbackSpeed: 0, knockbackDir: [0, 0, 0] };
  const rPush = applySpell(
    byIdx.get(-47119),
    10,
    immuneSkeleton,
    { hurt: (d) => { immuneSkeleton.health -= d; } },
    () => 0.5,
    caster,
    { foe: { ai: aiPush, entity: immuneSkeleton } },
  );
  assert.equal(immuneSkeleton.health, 100);
  assert.equal(aiPush.knockbackSpeed, 0);
  assert.ok((rPush.saved ?? 0) >= 1);

  // Turn Undead vs Magic-immune Skeleton
  let fleeCalls = 0;
  const rTurn = applySpell(
    byIdx.get(-47120),
    10,
    immuneSkeleton,
    {},
    () => 0.5,
    caster,
    { bypassChance: true, foe: { ai: { feet: [2, 0, 0], flee: () => { fleeCalls++; } }, entity: immuneSkeleton } },
  );
  assert.equal(hasActiveEffect(immuneSkeleton, 'dffTurned'), false);
  assert.equal(fleeCalls, 0);
  assert.ok((rTurn.saved ?? 0) >= 1);
});

test('Fortify Skill, Fortify Magicka (no recast exploit & endBundle clamp), Purge, Night Eye, Arcane Surge', () => {
  setPref(EXPANDED_SPELLS_PREF, true);
  const spells = builtinExpandedSpells();
  const byIdx = new Map(spells.map((s) => [s.index, s]));

  const player = makeEntity({ isPlayer: true, magicka: 40, maxMagicka: 100 });
  const caster = { entity: player, sinks: {} };

  // Martial Focus (-47113) & Blessing of Zenithar (-47112)
  applySpell(byIdx.get(-47113), 10, player, {}, () => 0.5, caster);
  assert.ok(entitySkillMod(player, SKILLS.LongBlade) > 0);
  assert.equal(entitySkillMod(player, SKILLS.Destruction), 0, 'must not buff magic schools');

  applySpell(byIdx.get(-47112), 10, player, {}, () => 0.5, caster);
  assert.ok(entitySkillMod(player, SKILLS.Mercantile) > 0);

  // Font of Magicka (-47114): grants initial magicka boost once, not on recast; endBundle clamps magicka
  let dynamicBonus = 0;
  Object.defineProperty(player, 'maxMagicka', {
    configurable: true,
    get() {
      return 100 + (entityModsOf(this).magicka ?? 0) + dynamicBonus;
    },
  });
  applySpell(byIdx.get(-47114), 10, player, {}, () => 0.5, caster);
  assert.ok(entityModsOf(player).magicka >= 40);
  const mpAfterFirst = player.magicka;
  assert.ok(mpAfterFirst > 40);
  applySpell(byIdx.get(-47114), 10, player, {}, () => 0.5, caster);
  assert.equal(player.magicka, mpAfterFirst, 'recasting Fortify Magicka must not grant infinite magicka');

  player.magicka = player.maxMagicka; // full boosted pool (e.g. 150)
  const fontEntry = player.activeEffects.find((a) => a.kind === 'dffFortifyMagicka');
  assert.ok(fontEntry?.bundleId != null);
  endBundle(player, fontEntry.bundleId);
  assert.equal(player.magicka, 100, 'ending Font of Magicka must clamp magicka to restored maxMagicka');
  dynamicBonus = 0;

  // Night Eye (-47118)
  assert.equal(nightEyeBoost(player), 0);
  applySpell(byIdx.get(-47118), 10, player, {}, () => 0.5, caster);
  assert.equal(nightEyeBoost(player), 0.22);

  // Arcane Surge (-47122)
  const baseCast = castRate(player);
  const basePower = spellPowerMult(player, makeEntity());
  const basePierce = spellPierce(player, makeEntity());
  applySpell(byIdx.get(-47122), 10, player, {}, () => 0.5, caster);
  assert.ok(castRate(player) > baseCast);
  assert.ok(spellPowerMult(player, makeEntity()) > basePower);
  assert.ok(spellPierce(player, makeEntity()) > basePierce);

  // Purge Afflictions (-47117)
  player.activeEffects.push(
    { kind: 'poison', roundsRemaining: 4 },
    { kind: 'silenced', roundsRemaining: 4 },
    { kind: 'transferAttribute', stat: 'strength', magnitude: 10, roundsRemaining: 4 },
    { kind: 'dffWeakness', element: 0, magnitude: 20, roundsRemaining: 4 },
    { kind: 'dffDemoralized', roundsRemaining: 3 },
  );
  const rPurgeFail = applySpell(byIdx.get(-47117), 1, player, {}, () => 0.99, caster);
  assert.equal(rPurgeFail.chanceFailed, 1);
  assert.equal(hasActiveEffect(player, 'poison'), true);

  applySpell(byIdx.get(-47117), 10, player, {}, () => 0.01, caster, { bypassChance: true });
  assert.equal(hasActiveEffect(player, 'poison'), false);
  assert.equal(hasActiveEffect(player, 'silenced'), false);
  assert.equal(hasActiveEffect(player, 'transferAttribute'), false);
  assert.equal(hasActiveEffect(player, 'dffWeakness'), false);
  assert.equal(hasActiveEffect(player, 'dffDemoralized'), false);
});

test('Arcane Harvest, Force Push (boss knockback guard), Turn Undead & Demoralize (class enemies + reflection guard)', () => {
  setPref(EXPANDED_SPELLS_PREF, true);
  const spells = builtinExpandedSpells();
  const byIdx = new Map(spells.map((s) => [s.index, s]));

  playerEntity.magicka = 50;
  playerEntity.maxMagicka = 150;
  const caster = { entity: playerEntity, sinks: {} };

  setPlayerDoor({
    feet: () => [0, 0, 0],
    foes: () => [],
    hurtFoe: () => {},
    say: () => {},
  });

  // Arcane Harvest (-47111)
  const foe1 = makeEntity({ mobileType: 129 });
  applySpell(byIdx.get(-47111), 10, foe1, {}, () => 0.99, caster, { bypassSavingThrows: true });
  assert.equal(hasActiveEffect(foe1, 'dffArcaneHarvest'), true);
  reportPlayerKill(foe1, { kind: 'spell' });
  assert.ok(playerEntity.magicka > 50, 'Arcane Harvest kill should restore player magicka');

  // Force Push (-47119) normal foe vs staffBoss
  const aiPush = {
    feet: [3, 0, 4],
    knockbackSpeed: 0,
    knockbackDir: [0, 0, 0],
    _tac: { state: 'idle', until: 0, staggerReady: 0 },
  };
  const foePush = makeEntity({ mobileType: 129 });
  applySpell(
    byIdx.get(-47119),
    10,
    foePush,
    { hurt: (d) => { foePush.health -= d; } },
    () => 0.99,
    caster,
    { bypassSavingThrows: true, foe: { ai: aiPush, entity: foePush } },
  );
  assert.ok(foePush.health < 100);
  assert.ok(aiPush.knockbackSpeed > 4);
  assert.equal(aiPush._tac.state, 'staggered');

  const bossAi = { feet: [3, 0, 4], knockbackSpeed: 0, knockbackDir: [0, 0, 0] };
  const bossFoe = makeEntity({ mobileType: 129, staffBoss: true });
  applySpell(
    byIdx.get(-47119),
    10,
    bossFoe,
    { hurt: (d) => { bossFoe.health -= d; } },
    () => 0.99,
    caster,
    { bypassSavingThrows: true, foe: { ai: bossAi, entity: bossFoe } },
  );
  assert.equal(bossAi.knockbackSpeed, 0, 'Force Push must not knock back staffBoss');

  // Turn Undead (-47120) affects undead monsters only; ignores class enemies like City Watch (146) or Mage (143)
  let fleeCalls = 0;
  const aiMock = { feet: [2, 0, 0], flee: () => { fleeCalls++; } };
  const undead = makeEntity({ mobileType: 15 }); // Skeleton
  const cityWatch = makeEntity({ mobileType: 146, isClass: true }); // City Watchman (146 - 128 = 18 collides with Ghost monster id!)
  const humanMage = makeEntity({ mobileType: 143, isClass: true }); // Mage (143 - 128 = 15 collides with Skeleton monster id!)

  applySpell(byIdx.get(-47120), 10, undead, {}, () => 0.99, caster, {
    bypassSavingThrows: true,
    bypassChance: true,
    foe: { ai: aiMock, entity: undead },
  });
  assert.equal(hasActiveEffect(undead, 'dffTurned'), true);
  assert.equal(fleeCalls, 1);

  applySpell(byIdx.get(-47120), 10, cityWatch, {}, () => 0.99, caster, {
    bypassSavingThrows: true,
    bypassChance: true,
    foe: { ai: aiMock, entity: cityWatch },
  });
  assert.equal(hasActiveEffect(cityWatch, 'dffTurned'), false, 'City Watchman must not be treated as Undead');

  // Demoralize (-47121) affects class enemies & living monsters, skips undead & player reflection
  applySpell(byIdx.get(-47121), 10, humanMage, {}, () => 0.99, caster, {
    bypassSavingThrows: true,
    bypassChance: true,
    foe: { ai: aiMock, entity: humanMage },
  });
  assert.equal(hasActiveEffect(humanMage, 'dffDemoralized'), true);
  assert.equal(fleeCalls, 2);

  applySpell(byIdx.get(-47121), 10, playerEntity, {}, () => 0.99, caster, {
    bypassSavingThrows: true,
    bypassChance: true,
  });
  assert.equal(hasActiveEffect(playerEntity, 'dffDemoralized'), false, 'Demoralize must never affect player');
});

test('26-language localization parity for all expanded spell keys', () => {
  const localesDir = join(process.cwd(), 'locales');
  const langs = readdirSync(localesDir).filter((d) => !d.startsWith('.'));
  assert.equal(langs.length, 26);

  const parseKeys = (lang) => {
    const raw = readFileSync(join(localesDir, lang, 'Port_Strings.csv'), 'utf8');
    const map = new Map();
    for (const line of raw.split(/\r?\n/)) {
      if (!line) continue;
      const idx = line.indexOf(',');
      if (idx > 0) map.set(line.slice(0, idx), line.slice(idx + 1));
    }
    return map;
  };

  const enMap = parseKeys('en');
  const required = [
    'features.dffExpandedSpells.title',
    'features.dffExpandedSpells.note',
    'spell.dff.weaknessFire',
    'spell.dff.oakflesh',
    'spell.dff.feather',
    'spell.dff.hearthsEmbrace',
    'spell.dff.flameCloak',
    'spell.dff.arcaneHarvest',
    'spell.dff.blessingOfZenithar',
    'spell.dff.fontOfMagicka',
    'spell.dff.sanctuary',
    'spell.dff.markForDeath',
    'spell.dff.purgeAfflictions',
    'spell.dff.nightEye',
    'spell.dff.telekineticWave',
    'spell.dff.turnUndead',
    'spell.dff.demoralize',
    'spell.dff.arcaneSurge',
    'spell.dff.shadowsGuile',
    'spell.dff.travelersVigor',
    'spell.dff.tip.weakness',
    'spell.dff.tip.arcaneSurge',
    'spell.dff.arcaneHarvest.gain',
    'spell.dff.purge.done',
    'spell.dff.weakness.applied',
    'spell.dff.markedForDeath.applied',
    'spell.dff.resisted',
  ];

  const extractPlaceholders = (s) => [...String(s).matchAll(/\{([a-zA-Z0-9_]+)\}/g)].map((m) => m[1]).sort();

  for (const lang of langs) {
    const m = parseKeys(lang);
    for (const k of required) {
      assert.ok(m.has(k) && m.get(k).trim().length > 0, `Missing ${k} in ${lang}`);
      assert.deepEqual(
        extractPlaceholders(m.get(k)),
        extractPlaceholders(enMap.get(k)),
        `Placeholder mismatch for ${k} in ${lang}`,
      );
    }
  }
});

test('Elemental Weapon provides 3D/2D weapon glow & bare-fist glow across all elements, isolated from peers', () => {
  setPref(EXPANDED_SPELLS_PREF, true);
  setPref('weaponGlow', true);
  const spells = builtinExpandedSpells();
  const byIdx = new Map(spells.map((s) => [s.index, s]));
  const plainSword = { templateIndex: 120, isIdentified: true };

  // Clean slate
  playerEntity.activeEffects = [];
  assert.equal(meshGlow(plainSword, { on: true }), null);
  assert.equal(spriteGlow(plainSword, { on: true }), null);
  assert.equal(fistGlow(undefined, true), null);

  // Flame Blade (-47104, Fire -> fire3)
  const caster = { entity: playerEntity, sinks: {} };
  applySpell(byIdx.get(-47104), 10, playerEntity, {}, () => 0.5, caster);
  assert.equal(meshGlow(plainSword, { on: true })?.word, 'fire3');
  assert.equal(spriteGlow(plainSword, { on: true })?.word, 'fire3');
  assert.equal(fistGlow(undefined, true)?.word, 'fire3');
  // Peer isolation: passing explicit peer kit must NOT read local player's buff
  assert.equal(fistGlow({ weapon: null }, true), null);

  // Frost (1 -> frost3), Shock (3 -> shock3), Poison (2 -> arcane2), Magic (4 -> arcane2)
  const cases = [
    [1, 'frost3'],
    [3, 'shock3'],
    [2, 'arcane2'],
    [4, 'arcane2'],
  ];
  for (const [el, expectedWord] of cases) {
    const custom = { ...byIdx.get(-47104), element: el };
    applySpell(custom, 10, playerEntity, {}, () => 0.5, caster);
    assert.equal(meshGlow(plainSword, { on: true })?.word, expectedWord, `element ${el} should yield ${expectedWord}`);
  }

  // Pref OFF or buff cleared -> glow disappears
  setPref(EXPANDED_SPELLS_PREF, false);
  assert.equal(meshGlow(plainSword, { on: true }), null);
  assert.equal(fistGlow(undefined, true), null);
  setPref(EXPANDED_SPELLS_PREF, true);
  playerEntity.activeEffects = [];
});

test('Weakness to Fire lands on Fire-immune Daedra Lord, breaks Fire immunity, never paralyzes, and boosts Fireball & Flame Blade', () => {
  setPref(EXPANDED_SPELLS_PREF, true);
  const spells = builtinExpandedSpells();
  const byIdx = new Map(spells.map((s) => [s.index, s]));
  const said = [];
  setPlayerDoor({
    feet: () => [0, 0, 0],
    foes: () => [],
    hurtFoe: () => {},
    say: (m) => said.push(m),
  });

  const daedraLord = makeEntity({
    mobileType: 31,
    health: 200,
    maxHealth: 200,
    armorValues: [-50, -50, -50, -50, -50, -50, -50],
    career: { immunityFlags: EFFECT_FLAGS.Fire },
  });
  playerEntity.activeEffects = [];
  const caster = { entity: playerEntity, sinks: {} };

  assert.equal(savingChance(0, EFFECT_FLAGS.Fire, daedraLord).immune, true);

  // Weakness to Fire (-47101) rolls Magic save (not Fire), so it lands on Fire-Immune Daedra Lord
  const rWeak = applySpell(byIdx.get(-47101), 10, daedraLord, {}, () => 0.95, caster);
  assert.equal(hasActiveEffect(daedraLord, 'dffWeakness'), true);
  assert.equal(rWeak.saved ?? 0, 0);
  assert.equal(entityIsParalyzed(daedraLord), false, 'Weakness to Fire must never paralyze');
  assert.equal(savingChance(0, EFFECT_FLAGS.Fire, daedraLord).immune, false, 'Fire immunity should be broken');
  assert.ok(said.some((s) => s.includes('Fire')), 'Player should receive HUD feedback');

  // Fireball (Damage Health, element 0) now deals real amplified damage
  const fireball = {
    element: 0,
    rangeType: 2,
    effects: [{ type: 4, subType: 0, magnitudeBaseLow: 20, magnitudeBaseHigh: 20, magnitudeLevelBase: 0, magnitudeLevelHigh: 0, magnitudePerLevel: 1 }],
  };
  let hurtTotal = 0;
  applySpell(fireball, 10, daedraLord, { hurt: (d) => { hurtTotal += d; } }, () => 0.95, caster);
  assert.ok(hurtTotal > 0, 'Fire spell should damage Daedra Lord after Weakness to Fire');

  // Flame Blade bonus melee damage is also amplified by matching Fire weakness
  applySpell(byIdx.get(-47104), 10, playerEntity, {}, () => 0.5, caster);
  const plainSword = { templateIndex: 120, isIdentified: true };
  const baseWithNoWeakness = weaponBlowMods(plainSword, 20, playerEntity, makeEntity(), { estimate: true });
  const boostedWithWeakness = weaponBlowMods(plainSword, 20, playerEntity, daedraLord, { estimate: true });
  assert.ok(boostedWithWeakness > baseWithNoWeakness, 'Flame Blade bonus should be amplified by Weakness to Fire');
  playerEntity.activeEffects = [];
});

test('Marked for Death reduces foe armor in pcaaoArmorToHit (monster & class enemy) and amplifies physical damage', () => {
  setPref(EXPANDED_SPELLS_PREF, true);
  const spells = builtinExpandedSpells();
  const byIdx = new Map(spells.map((s) => [s.index, s]));
  const said = [];
  setPlayerDoor({
    feet: () => [0, 0, 0],
    foes: () => [],
    hurtFoe: () => {},
    say: (m) => said.push(m),
  });

  const monster = makeEntity({ mobileType: 31, armorValues: [-50, -50, -50, -50, -50, -50, -50] });
  const classFoe = makeEntity({ mobileType: 129, isClass: true });
  const caster = { entity: playerEntity, sinks: {} };

  const baseMonsterToHit = pcaaoArmorToHit(monster, 2);
  const baseClassToHit = pcaaoArmorToHit(classFoe, 2);
  assert.equal(baseMonsterToHit, -50);
  assert.equal(baseClassToHit, 60);

  applySpell(byIdx.get(-47116), 10, monster, {}, () => 0.95, caster);
  applySpell(byIdx.get(-47116), 10, classFoe, {}, () => 0.95, caster);

  assert.equal(hasActiveEffect(monster, 'dffMarkedForDeath'), true);
  assert.equal(hasActiveEffect(classFoe, 'dffMarkedForDeath'), true);
  assert.ok(pcaaoArmorToHit(monster, 2) > baseMonsterToHit, 'Monster should be easier to hit under PCAAO');
  assert.ok(pcaaoArmorToHit(classFoe, 2) > baseClassToHit, 'Class enemy should be easier to hit under PCAAO');
  assert.ok(blowTaken(20, playerEntity, monster, null, { kind: 'melee' }) > 20, 'Physical damage should be amplified');
  assert.ok(said.some((s) => s.includes('Marked for Death')), 'Player should receive Marked for Death HUD feedback');
});
