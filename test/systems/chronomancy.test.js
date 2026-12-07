import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import {
  CHRONOMANCY_SKILL,
  CHRONO_EFFECTS,
  chronomancyEnabled,
  builtinChronomancySpells,
  createChronoRewindBuffer,
  createChronoAnchor,
  registerBuiltinChronomancy,
} from '../../src/systems/skills/builtinChronomancy.js';
import {
  allActiveSkillIds,
  governingStatForCustomSkill,
  getTrainersFor,
} from '../../src/systems/skills.js';
import {
  SPELL_MAKER_EFFECTS,
  spellMakerGroups,
  spellMakerSubgroups,
  effectByKey,
  portEffectDescription,
} from '../../src/systems/spell/spellEffects.js';
import {
  allowedTargetsOf,
  TARGET_FLAGS_SELF,
  TARGET_FLAGS_OTHER,
  TARGET_FLAGS_ALL,
} from '../../src/systems/spell/spellMaker.js';
import { calculateCastCost } from '../../src/systems/spellcost.js';
import {
  applySpell,
  chronoTimeScale,
  chronoHastePower,
  entityIsParalyzed,
  cureParalyzation,
} from '../../src/systems/effects.js';
import { SpellMakerWindow } from '../../src/ui/spell/spellMakerWindow.js';
import { ENDABLE_KINDS, canEndBundle } from '../../src/systems/mysticism.js';
import { computeEntityMods } from '../../src/systems/entityMods.js';
import { castRate } from '../../src/systems/castSpeed.js';
import { runSpeedMult } from '../../src/player/motor.js';
import { createPlayerMagic } from '../../src/scenes/hostMagic.js';
import { SpellImpactFx } from '../../src/render/spellImpactFx.js';
import { worldMinutes, setWorldMinutes } from '../../src/systems/worldTick.js';
import { snapshotPlayer, restorePlayer } from '../../src/systems/save/save.js';
import { getConsoleCommand } from '../../src/systems/consoleCommands.js';
import { playerEntity } from '../../src/characters/playerEntity.js';
import { setPref, _resetForTests as resetPrefs } from '../../src/systems/uiPrefs.js';
import * as tm from '../../src/systems/textManager.js';

const origSpells = playerEntity.spells;
const origActive = playerEntity.activeEffects;
const origCustomSkills = playerEntity.customSkills;
const origWorldMin = worldMinutes();

afterEach(() => {
  resetPrefs();
  tm._resetTextManagerForTests();
  playerEntity.spells = origSpells;
  playerEntity.activeEffects = origActive;
  playerEntity.customSkills = origCustomSkills;
  setWorldMinutes(origWorldMin);
  computeEntityMods(playerEntity);
  registerBuiltinChronomancy();
});

test('Chronomancy opt-in gating: OFF by default, ON exposes skill, 6 Spellmaker effects, and cost scaling', () => {
  registerBuiltinChronomancy();
  assert.equal(chronomancyEnabled(), false);
  assert.equal(allActiveSkillIds().includes(CHRONOMANCY_SKILL), false);
  // Static SPELL_MAKER_EFFECTS count stays verbatim at 103
  assert.equal(SPELL_MAKER_EFFECTS.length, 103);
  assert.equal(spellMakerGroups().includes('Chronomancy'), false);

  setPref('dffChronomancy', true);
  assert.equal(chronomancyEnabled(), true);
  assert.equal(allActiveSkillIds().includes(CHRONOMANCY_SKILL), true);
  assert.equal(governingStatForCustomSkill(CHRONOMANCY_SKILL), 'willpower');
  assert.ok(getTrainersFor('MagesGuild').some((d) => d.id === CHRONOMANCY_SKILL));
  assert.ok(getTrainersFor('Akatosh').some((d) => d.id === CHRONOMANCY_SKILL));

  assert.equal(spellMakerGroups().includes('Chronomancy'), true);
  const subs = spellMakerSubgroups('Chronomancy');
  assert.equal(subs.length, 6);
  assert.ok(effectByKey('57,255'));
  assert.ok(Array.isArray(portEffectDescription('57,255')));

  // Target flags
  assert.equal(allowedTargetsOf(CHRONO_EFFECTS.Haste, 255), TARGET_FLAGS_ALL);
  assert.equal(allowedTargetsOf(CHRONO_EFFECTS.Slow, 255), TARGET_FLAGS_OTHER);
  assert.equal(allowedTargetsOf(CHRONO_EFFECTS.Stasis, 255), TARGET_FLAGS_OTHER);
  assert.equal(allowedTargetsOf(CHRONO_EFFECTS.Rewind, 255), TARGET_FLAGS_SELF);
  assert.equal(allowedTargetsOf(CHRONO_EFFECTS.Echo, 255), TARGET_FLAGS_SELF);
  assert.equal(allowedTargetsOf(CHRONO_EFFECTS.Shift, 255), TARGET_FLAGS_SELF);

  // Skill scaling on Chronomancy spell cost
  const spells = builtinChronomancySpells();
  assert.equal(spells.length, 8);
  const lowHero = { level: 5, isPlayer: true, stats: {}, skills: new Array(35).fill(5), customSkills: { [CHRONOMANCY_SKILL]: { value: 10, uses: 0, recentlyRaised: false } } };
  const highHero = { level: 5, isPlayer: true, stats: {}, skills: new Array(35).fill(5), customSkills: { [CHRONOMANCY_SKILL]: { value: 90, uses: 0, recentlyRaised: false } } };
  assert.ok(calculateCastCost(spells[0], highHero).sp < calculateCastCost(spells[0], lowHero).sp);
});

test('Chronomancy Haste, Temporal Dilation (Slow + Chain), and Temporal Stasis mechanics', () => {
  registerBuiltinChronomancy();
  setPref('dffChronomancy', true);

  const spells = builtinChronomancySpells();
  const haste = spells.find((s) => s.index === -2201);
  const dilation = spells.find((s) => s.index === -2202);
  const stasis = spells.find((s) => s.index === -2203);
  const ward = spells.find((s) => s.index === -2208);

  // Haste boosts playerEntity Speed, castRate, and runSpeedMult
  playerEntity.activeEffects = [];
  const baseRate = castRate(playerEntity);
  const baseRun = runSpeedMult();
  applySpell(haste, 5, playerEntity, {}, () => 0.5, { entity: playerEntity });
  assert.ok(chronoHastePower(playerEntity) >= 25);
  const mods = computeEntityMods(playerEntity);
  assert.ok(mods.stats.speed > 0);
  assert.ok(castRate(playerEntity) > baseRate);
  assert.ok(runSpeedMult() > baseRun);

  // Temporal Dilation slows target AI time scale to 0.45 and has Chain rangeType 5
  assert.equal(dilation.rangeType, 5);
  const foe = { level: 3, stats: { willpower: 10, luck: 10 }, activeEffects: [] };
  assert.equal(chronoTimeScale(foe), 1);
  let rIdx = 0;
  const seqRolls = () => [0.1, 0.95][rIdx++ % 2];
  applySpell(dilation, 5, foe, {}, seqRolls, { entity: playerEntity });
  assert.equal(chronoTimeScale(foe), 0.45);

  // Temporal Stasis freezes target via entityIsParalyzed and respects FreeAction immunity
  const foe2 = { level: 3, stats: { willpower: 10, luck: 10 }, activeEffects: [] };
  rIdx = 0;
  applySpell(stasis, 5, foe2, {}, seqRolls, { entity: playerEntity });
  assert.equal(entityIsParalyzed(foe2), true);
  foe2.activeEffects.push({ kind: 'freeAction', roundsRemaining: 5 });
  assert.equal(entityIsParalyzed(foe2), false);

  // Chrono Ward grants Shield + Spell Reflection
  const caster = { level: 5, stats: {}, activeEffects: [] };
  applySpell(ward, 5, caster, {}, () => 0.5, { entity: caster });
  assert.ok(caster.activeEffects.length >= 2);
});

test('Chronomancy Rewind Flesh, Echo Step, and Shift the Hour in hostMagic + save round-trip', () => {
  registerBuiltinChronomancy();
  setPref('dffChronomancy', true);

  // Pure Rewind buffer
  const buf = createChronoRewindBuffer();
  const hero = {
    name: 'ChronoMage',
    level: 5,
    health: 80,
    maxHealth: 80,
    magicka: 100,
    maxMagicka: 100,
    fatigue: 60,
    stats: { strength: 50, intelligence: 60, willpower: 70, agility: 50, endurance: 50, personality: 50, speed: 50, luck: 50 },
    skills: new Array(35).fill(30),
    skillUses: new Array(35).fill(0),
    customSkills: { [CHRONOMANCY_SKILL]: { value: 55, uses: 1, recentlyRaised: false } },
    activeEffects: [{ kind: 'poison', roundsRemaining: 3 }],
    spells: builtinChronomancySpells(),
    items: [],
  };
  buf.sample(hero, 0.0);
  hero.health = 20;
  hero.fatigue = 10;
  hero.magicka = 10;
  const rw = buf.rewind(hero, { nowS: 5.0 });
  assert.equal(rw.restoredHp, 60);
  assert.equal(hero.health, 80);
  assert.equal(hero.magicka, 10, 'magicka is never rewound');
  assert.equal(rw.cured, 1);

  // Pure Echo anchor
  const anch = createChronoAnchor();
  anch.place([10, 2, 15], 80, 1.0, 25);
  hero.health = 40;
  const ret = anch.triggerReturn(hero, 10.0);
  assert.deepEqual(ret.pos, [10, 2, 15]);
  assert.equal(ret.healAmount, 20);
  assert.equal(anch.active(10.1), null, 'consumed after return');

  // hostMagic integration: Echo Step + Shift the Hour
  hero.health = 80;
  hero.magicka = 200;
  const warps = [];
  const says = [];
  setWorldMinutes(1000);
  const magic = createPlayerMagic({
    renderer: { createBillboardBatch: () => null, destroyBillboardBatch() {}, gl: null },
    audio: { playOneShot() {}, playOneShotId() {}, play3dId() {} },
    getTexture: async () => null,
    uploadRecord: () => {},
    collider: { raycast: () => Infinity },
    playerEntity: hero,
    playerSinks: { hurt() {}, heal(n) { hero.health += n; }, fatigue() {} },
    say: (m) => says.push(m),
    surfacePlayer() {},
    foes: () => [],
    foeSinks: () => ({}),
    absorbCtx: () => ({ inside: false, day: true }),
    surfacePlayer: () => {},
    castBusy: () => false,
    warpPlayerPos: (p) => warps.push([...p]),
  });

  const echo = builtinChronomancySpells().find((s) => s.index === -2206);
  const shift = builtinChronomancySpells().find((s) => s.index === -2207);

  magic.update(0.1, [3, 1, 4], [0, 0, 1]);
  magic.readySpell(echo);
  magic.castInput([3, 2, 4], [0, 0, 1]);
  assert.match(says.at(-1), /anchor set/i);

  hero.health = 50;
  magic.update(0.6, [12, 1, 20], [0, 0, 1]);
  magic.readySpell(echo);
  magic.castInput([12, 2, 20], [0, 0, 1]);
  assert.deepEqual(warps, [[3, 1, 4]]);
  assert.equal(hero.health, 65);

  magic.readySpell(shift);
  magic.castInput([3, 2, 4], [0, 0, 1]);
  assert.equal(worldMinutes(), 1360);

  // Save/load preserves customSkills['dff:chronomancy'] and all 8 Chronomancy spells
  const snap = snapshotPlayer(hero);
  const restored = { ...structuredClone(hero), spells: [], customSkills: {} };
  restorePlayer(restored, snap, null);
  assert.equal(restored.customSkills[CHRONOMANCY_SKILL].value, 55);
  assert.equal(restored.spells.length, 8);
});

test('Chronomancy console command give_chrono_spells and 26-locale Port_Strings.csv keys', () => {
  playerEntity.spells = [];
  const cmd = getConsoleCommand('give_chrono_spells');
  assert.ok(cmd);

  setPref('dffChronomancy', false);
  assert.match(cmd.callback([]), /disabled/i);

  const res = cmd.callback(['force']);
  assert.match(res, /Added 8 Chronomancy spell/);
  assert.equal(chronomancyEnabled(), true);
  assert.equal(playerEntity.spells.length, 8);
  assert.match(cmd.callback([]), /already in your spellbook/);

  const keys = [
    'features.dffChronomancy.title',
    'features.dffChronomancy.note',
    'skill.dff.chronomancy',
    'skill.desc.dff.chronomancy',
    'spell.dff.hasteOfAkatosh',
    'spell.dff.temporalDilation',
    'spell.dff.temporalStasis',
    'spell.dff.rewindFlesh',
    'spell.dff.entropy',
    'spell.dff.echoStep',
    'spell.dff.shiftTheHour',
    'spell.dff.chronoWard',
    'chrono.rewind.done',
    'chrono.rewind.restored',
    'chrono.rewind.steady',
    'chrono.echo.placed',
    'chrono.echo.returned',
    'chrono.echo.unavailable',
    'chrono.shift.done',
    'chrono.shift.onlineBlocked',
  ];

  const localesRoot = new URL('../../locales/', import.meta.url);
  const dirs = readdirSync(localesRoot, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
  assert.equal(dirs.length, 26);

  for (const code of dirs) {
    const csv = readFileSync(join(localesRoot.pathname.replace(/^\/([A-Za-z]:)/, '$1'), code, 'Port_Strings.csv'), 'utf8');
    const map = new Map(tm.parseStringTableCsv(csv));
    for (const k of keys) {
      const val = map.get(k);
      assert.ok(typeof val === 'string' && val.trim().length > 0, `${code}: missing ${k}`);
      assert.doesNotThrow(() => tm.parseMessage(val), `${code}: invalid ICU for ${k}`);
    }
  }
});

test('Chronomancy SpellMakerWindow: effectOf, EffectSettingsEditorWindow flags, and descriptionRows work', () => {
  setPref('dffChronomancy', true);
  const w = new SpellMakerWindow({ entity: playerEntity });

  // 57,255 Temporal Haste supports duration + magnitude (not chance)
  w._addAndEditSlot(effectByKey('57,255'));
  assert.equal(w.effectOf(w.slots[0])?.key, '57,255');
  assert.ok(w.editor);
  assert.equal(w.editor.enabled('durationBase'), true);
  assert.equal(w.editor.enabled('magnitudeBaseLow'), true);
  assert.equal(w.editor.enabled('chanceBase'), false);
  const hasteRows = w.editor.descriptionRows();
  assert.ok(hasteRows.length >= 2 && hasteRows.every((r) => typeof r.text === 'string' && r.center === true));

  // 58,255 Temporal Dilation & 59,255 Temporal Stasis support duration + chance (not magnitude)
  w._addAndEditSlot(effectByKey('58,255'));
  assert.equal(w.editor.enabled('durationBase'), true);
  assert.equal(w.editor.enabled('chanceBase'), true);
  assert.equal(w.editor.enabled('magnitudeBaseLow'), false);

  w._addAndEditSlot(effectByKey('59,255'));
  assert.equal(w.effectOf(w.slots[2])?.key, '59,255');
  assert.equal(w.editor.enabled('durationBase'), true);
  assert.equal(w.editor.enabled('chanceBase'), true);
  assert.equal(w.editor.enabled('magnitudeBaseLow'), false);
});

test('Chronomancy regressions: Rewind anti-double-cast, chronoStasis cure, Anchor shift, and HUD endable Haste', () => {
  // 1. Anchor shift for floating-origin recenter & safe no-op when empty
  const anchor = createChronoAnchor();
  assert.doesNotThrow(() => anchor.shift([819.2, 0, -819.2]));
  anchor.place([10, 2, -5], 100, 1);
  anchor.shift([819.2, 0, -819.2]);
  assert.deepEqual(anchor.active(2).pos, [829.2, 2, -824.2]);

  // 2. Rewind cures chronoStasis and prevents immediate double-rewind exploit
  const hero = { health: 100, maxHealth: 100, fatigue: 6400, stats: { strength: 50, endurance: 50 }, activeEffects: [] };
  const buf = createChronoRewindBuffer();
  buf.sample(hero, 0);
  hero.health = 60;
  hero.activeEffects.push({ kind: 'chronoStasis', roundsRemaining: 3 });
  const r1 = buf.rewind(hero, { nowS: 5 });
  assert.equal(r1.restoredHp, 40);
  assert.equal(r1.cured, 1);
  assert.equal(hero.health, 100);
  assert.equal(hero.activeEffects.some((a) => a.kind === 'chronoStasis'), false);

  // Taking new damage immediately after rewind must NOT re-use the old pre-rewind sample
  hero.health = 70;
  const r2 = buf.rewind(hero, { nowS: 5.2 });
  assert.equal(r2.restoredHp, 0);
  assert.equal(hero.health, 70);

  // 3. cureParalyzation removes chronoStasis as well as paralyze
  const victim = {
    activeEffects: [
      { kind: 'paralyze', roundsRemaining: 2 },
      { kind: 'chronoStasis', roundsRemaining: 2 },
    ],
  };
  cureParalyzation(victim);
  assert.equal(victim.activeEffects.length, 0);

  // 4. ENDABLE_KINDS allows ending chronoHaste, but not chronoSlow or chronoStasis
  assert.equal(ENDABLE_KINDS.has('chronoHaste'), true);
  assert.equal(canEndBundle({ bundleId: 1, bundleType: 'Spell', entries: [{ kind: 'chronoHaste' }] }), true);
  assert.equal(canEndBundle({ bundleId: 2, bundleType: 'Spell', entries: [{ kind: 'chronoSlow' }] }), false);
  assert.equal(canEndBundle({ bundleId: 3, bundleType: 'Spell', entries: [{ kind: 'chronoStasis' }] }), false);
});

test('Echo Step works with Float32Array player.pos in hostMagic and spawns 3D beacon VFX', () => {
  setPref('dffChronomancy', true);
  const hero = {
    level: 10,
    health: 100,
    maxHealth: 100,
    magicka: 200,
    maxMagicka: 200,
    fatigue: 6400,
    stats: { willpower: 70, intelligence: 60, strength: 50, endurance: 50, speed: 50, agility: 50, personality: 50, luck: 50 },
    skills: { 22: 50 },
    customSkills: { [CHRONOMANCY_SKILL]: { value: 60 } },
    activeEffects: [],
    spells: [],
  };
  const said = [];
  const warps = [];
  const heals = [];
  const magic = createPlayerMagic({
    playerEntity: hero,
    playerSinks: { heal: (n) => heals.push(n) },
    say: (msg) => said.push(msg),
    warpPlayerPos: (pos) => warps.push([...pos]),
    renderer: {},
    audio: { playOneShotId() {} },
    absorbCtx: () => ({ inside: false, day: true }),
    surfacePlayer: () => {},
    flatAnims: { add() {}, remove() {}, tick() {} },
    getTexture: async () => null,
    foes: () => [],
  });

  const echoSpell = builtinChronomancySpells().find((s) => s.index === -2206);
  assert.ok(echoSpell);

  // Real motor.pos is a Float32Array(3)
  magic.update(0.1, new Float32Array([10, 2, -5]));
  assert.equal(magic.readySpell(echoSpell), true);
  assert.equal(said.some((s) => /anchor set/i.test(s)), true);
  assert.equal(warps.length, 0);

  // Moving away and stepping updates anchor beacon pulses
  magic.update(0.6, new Float32Array([25, 2, -5]));
  hero.health = 60;

  // Second cast returns to anchor and heals 50% of lost HP (40 * 0.5 = 20)
  assert.equal(magic.readySpell(echoSpell), true);
  assert.deepEqual(warps, [[10, 2, -5]]);
  assert.deepEqual(heals, [20]);
  assert.equal(said.some((s) => /snaps you back/i.test(s)), true);
});

test('SpellImpactFx.addChronoBeacon accepts Array and Float32Array with soft local light', () => {
  const fx = new SpellImpactFx(() => 0.5);
  assert.equal(fx.addChronoBeacon(new Float32Array([4, 1, -3]), { remainingShare: 0.8 }), true);
  assert.equal(fx.live, true);
  assert.ok(fx.decals.length >= 2);
  assert.ok(fx.parts.length >= 10);
  assert.equal(fx.lights.length, 1);
  assert.ok(fx.lights[0].range <= 4.5, 'beacon light stays softer than combat bursts');
  assert.equal(fx.addChronoBeacon([1, 2, 3], { remainingShare: 0.1 }), true);
  assert.equal(fx.addChronoBeacon([NaN, 0, 0]), false);
});
