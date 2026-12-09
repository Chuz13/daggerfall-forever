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
import { calculateCastCost } from '../../src/systems/spellcost.js';
import { applySpell, hasActiveEffect } from '../../src/systems/effects.js';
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
import { setPlayerDoor, playerDoor } from '../../src/systems/playerDoor.js';
import { SKILLS } from '../../src/systems/skills.js';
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
const _savedPlayerMagicka = playerEntity.magicka;
const _savedPlayerMaxMagicka = playerEntity.maxMagicka;

afterEach(() => {
  setPref(EXPANDED_SPELLS_PREF, _savedPref);
  playerEntity.activeEffects = _savedPlayerActive ?? [];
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

  playerEntity.activeEffects = [{ kind: 'dffStoneskin', magnitude: 15, roundsRemaining: 5 }];
  computeEntityMods(playerEntity);
  assert.ok(entityArmorPoints(playerEntity, 0) > 0);

  setPref(EXPANDED_SPELLS_PREF, false);
  assert.equal(expandedSpellsEnabled(), false);
  assert.equal(hasActiveEffect(playerEntity, 'dffStoneskin'), false);
  assert.equal(entityArmorPoints(playerEntity, 0), 0);
});

test('Catalog: 22 spells have unique negative indices and valid Spell Maker effects', () => {
  setPref(EXPANDED_SPELLS_PREF, true);
  const spells = builtinExpandedSpells();
  assert.equal(spells.length, 22);
  const indices = new Set(spells.map((s) => s.index));
  assert.equal(indices.size, 22);
  for (const sp of spells) {
    assert.ok(sp.index <= -2401 && sp.index >= -2422, `unexpected index ${sp.index}`);
    const cost = calculateCastCost(sp, makeEntity({ isPlayer: true }));
    assert.ok(cost.sp >= 5, `spell ${sp.name} should cost >= 5 SP`);
  }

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

  // Weakness to Fire (-2401)
  const baseChance = savingChance(0, EFFECT_FLAGS.Fire, foe).chance;
  applySpell(byIdx.get(-2401), 10, foe, {}, () => 0.99, caster, { bypassSavingThrows: true });
  assert.equal(hasActiveEffect(foe, 'dffWeakness'), true);
  assert.ok(savingChance(0, EFFECT_FLAGS.Fire, foe).chance < baseChance, 'fire saving chance should drop');
  assert.ok(blowTaken(100, player, foe, null, { kind: 'spell', element: 0 }) > 100);

  // Elemental Weapon (-2404)
  applySpell(byIdx.get(-2404), 10, player, {}, () => 0.5, caster);
  assert.ok(weaponBlowMods(null, 20, player, foe, { estimate: true }) > 20);

  // Oakflesh (-2405)
  applySpell(byIdx.get(-2405), 10, player, {}, () => 0.5, caster);
  assert.ok(entityArmorPoints(player, 0) > 0);

  // Feather (-2407)
  applySpell(byIdx.get(-2407), 10, player, {}, () => 0.5, caster);
  assert.ok(entityWeightMult(player) > 0);

  // Hearth's Embrace (-2408)
  applySpell(byIdx.get(-2408), 10, player, {}, () => 0.5, caster);
  const mods = entityModsOf(player);
  assert.ok(mods.coldDegrees > 0 && mods.heatDegrees > 0 && mods.dry > 0 && mods.fatigueLess > 0);

  // Sanctuary (-2415)
  applySpell(byIdx.get(-2415), 10, player, {}, () => 0.5, caster);
  assert.ok(blowTaken(100, foe, player, null, { kind: 'melee' }) < 100);

  // Mark for Death (-2416)
  applySpell(byIdx.get(-2416), 10, foe, {}, () => 0.99, caster, { bypassSavingThrows: true });
  assert.ok(entityArmorPoints(foe, 0) < 0);
  assert.ok(blowTaken(100, player, foe, null, { kind: 'melee' }) > 100);
});

test('Fortify Skill, Fortify Magicka (no recast exploit), Purge, Night Eye, Arcane Surge', () => {
  setPref(EXPANDED_SPELLS_PREF, true);
  const spells = builtinExpandedSpells();
  const byIdx = new Map(spells.map((s) => [s.index, s]));

  const player = makeEntity({ isPlayer: true, magicka: 40, maxMagicka: 100 });
  const caster = { entity: player, sinks: {} };

  // Martial Focus (-2413) & Blessing of Zenithar (-2412)
  applySpell(byIdx.get(-2413), 10, player, {}, () => 0.5, caster);
  assert.ok(entitySkillMod(player, SKILLS.LongBlade) > 0);
  assert.equal(entitySkillMod(player, SKILLS.Destruction), 0, 'must not buff magic schools');

  applySpell(byIdx.get(-2412), 10, player, {}, () => 0.5, caster);
  assert.ok(entitySkillMod(player, SKILLS.Mercantile) > 0);

  // Font of Magicka (-2414): grants initial magicka boost once, not on recast
  applySpell(byIdx.get(-2414), 10, player, {}, () => 0.5, caster);
  assert.ok(entityModsOf(player).magicka >= 40);
  const mpAfterFirst = player.magicka;
  assert.ok(mpAfterFirst > 40);
  applySpell(byIdx.get(-2414), 10, player, {}, () => 0.5, caster);
  assert.equal(player.magicka, mpAfterFirst, 'recasting Fortify Magicka must not grant infinite magicka');

  // Night Eye (-2418)
  assert.equal(nightEyeBoost(player), 0);
  applySpell(byIdx.get(-2418), 10, player, {}, () => 0.5, caster);
  assert.equal(nightEyeBoost(player), 0.22);

  // Arcane Surge (-2422)
  const baseCast = castRate(player);
  const basePower = spellPowerMult(player, makeEntity());
  const basePierce = spellPierce(player, makeEntity());
  applySpell(byIdx.get(-2422), 10, player, {}, () => 0.5, caster);
  assert.ok(castRate(player) > baseCast);
  assert.ok(spellPowerMult(player, makeEntity()) > basePower);
  assert.ok(spellPierce(player, makeEntity()) > basePierce);

  // Purge Afflictions (-2417)
  player.activeEffects.push(
    { kind: 'poison', roundsRemaining: 4 },
    { kind: 'silenced', roundsRemaining: 4 },
    { kind: 'dffWeakness', element: 0, magnitude: 20, roundsRemaining: 4 },
  );
  applySpell(byIdx.get(-2417), 10, player, {}, () => 0.01, caster, { bypassChance: true });
  assert.equal(hasActiveEffect(player, 'poison'), false);
  assert.equal(hasActiveEffect(player, 'silenced'), false);
  assert.equal(hasActiveEffect(player, 'dffWeakness'), false);
});

test('Arcane Harvest, Force Push, Turn Undead, Demoralize', () => {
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

  // Arcane Harvest (-2411)
  const foe1 = makeEntity({ mobileType: 129 });
  applySpell(byIdx.get(-2411), 10, foe1, {}, () => 0.99, caster, { bypassSavingThrows: true });
  assert.equal(hasActiveEffect(foe1, 'dffArcaneHarvest'), true);
  reportPlayerKill(foe1, { kind: 'spell' });
  assert.ok(playerEntity.magicka > 50, 'Arcane Harvest kill should restore player magicka');

  // Force Push (-2419)
  const aiPush = {
    feet: [3, 0, 4],
    knockbackSpeed: 0,
    knockbackDir: [0, 0, 0],
    _tac: { state: 'idle', until: 0, staggerReady: 0 },
  };
  const foePush = makeEntity({ mobileType: 129 });
  applySpell(
    byIdx.get(-2419),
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

  // Turn Undead (-2420) affects undead only
  let fleeCalls = 0;
  const aiUndead = { feet: [2, 0, 0], flee: () => { fleeCalls++; } };
  const undead = makeEntity({ mobileType: 15 }); // Skeleton
  const bandit = makeEntity({ mobileType: 129 }); // Humanoid
  applySpell(byIdx.get(-2420), 10, undead, {}, () => 0.01, caster, {
    bypassSavingThrows: true,
    bypassChance: true,
    foe: { ai: aiUndead, entity: undead },
  });
  assert.equal(hasActiveEffect(undead, 'dffTurned'), true);
  assert.equal(fleeCalls, 1);

  applySpell(byIdx.get(-2420), 10, bandit, {}, () => 0.01, caster, {
    bypassSavingThrows: true,
    bypassChance: true,
    foe: { ai: aiUndead, entity: bandit },
  });
  assert.equal(hasActiveEffect(bandit, 'dffTurned'), false);

  // Demoralize (-2421) affects living foes, skips undead
  applySpell(byIdx.get(-2421), 10, bandit, {}, () => 0.01, caster, {
    bypassSavingThrows: true,
    bypassChance: true,
    foe: { ai: aiUndead, entity: bandit },
  });
  assert.equal(hasActiveEffect(bandit, 'dffDemoralized'), true);
  assert.equal(fleeCalls, 2);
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
    'spell.dff.tip.weakness',
    'spell.dff.tip.arcaneSurge',
    'spell.dff.arcaneHarvest.gain',
    'spell.dff.purge.done',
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
