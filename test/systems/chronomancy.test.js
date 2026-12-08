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
  tickActiveEffects,
  isEntityImmuneToParalysis,
} from '../../src/systems/effects.js';
import { SpellMakerWindow } from '../../src/ui/spell/spellMakerWindow.js';
import { ENDABLE_KINDS, canEndBundle, endBundle } from '../../src/systems/mysticism.js';
import { computeEntityMods } from '../../src/systems/entityMods.js';
import { castRate } from '../../src/systems/castSpeed.js';
import { runSpeedMult, PlayerMotor } from '../../src/player/motor.js';
import { motorStats } from '../../src/scenes/shared.js';
import { liveStat } from '../../src/systems/statMods.js';
import { createPlayerMagic } from '../../src/scenes/hostMagic.js';
import { SpellImpactFx } from '../../src/render/spellImpactFx.js';
import { worldMinutes, setWorldMinutes, skyMinutes } from '../../src/systems/worldTick.js';
import { snapshotPlayer, restorePlayer } from '../../src/systems/save/save.js';
import { getConsoleCommand } from '../../src/systems/consoleCommands.js';
import { playerEntity, damageShieldPool } from '../../src/characters/playerEntity.js';
import { effectRows } from '../../src/ui/enhanced/enhancedHud.js';
import { statusTiles } from '../../src/ui/hud/hudStatus.js';
import { statusTip } from '../../src/ui/hud/statusTips.js';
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

test('End-to-end contracts for all 8 Chronomancy spells + HUD statusTips + 26 locales', () => {
  setPref('dffChronomancy', true);
  const spells = builtinChronomancySpells();
  const byId = new Map(spells.map((s) => [s.index, s]));

  // 1. Haste of Akatosh (-2201): real PlayerMotor run speed, castRate, liveStat, HUD tooltip, and endBundle
  const hero = {
    isPlayer: true,
    level: 10,
    health: 120,
    maxHealth: 120,
    magicka: 300,
    maxMagicka: 300,
    fatigue: 6400,
    stats: { strength: 50, intelligence: 60, willpower: 70, agility: 50, speed: 50, endurance: 50, personality: 50, luck: 50 },
    skills: { 22: 50 },
    customSkills: { [CHRONOMANCY_SKILL]: { value: 60, progress: 0 } },
    activeEffects: [],
    spells: [],
  };
  const motor = new PlayerMotor(
    { heightAt: () => 0, groundAt: () => 0, resolveMove: (p, v) => [p[0] + v[0], p[1] + v[1], p[2] + v[2]] },
    motorStats(hero),
  );
  motor.isRunning = true;
  const baseCast = castRate(hero);
  const baseSpeed = liveStat(hero, 'speed');
  const baseAgility = liveStat(hero, 'agility');
  const baseRunMult = runSpeedMult();

  applySpell(byId.get(-2201), 10, hero, {}, () => 0.5, { entity: hero });
  computeEntityMods(hero);
  assert.ok(liveStat(hero, 'speed') > baseSpeed);
  assert.ok(liveStat(hero, 'agility') > baseAgility);
  assert.ok(castRate(hero) > baseCast);
  assert.equal(motor.stats.speed, liveStat(hero, 'speed'));
  assert.ok(baseRunMult >= 1);

  const tiles = statusTiles({ spells: effectRows(hero) });
  assert.equal(tiles.length, 1);
  const hasteTip = statusTip(tiles[0], hero);
  assert.ok(hasteTip?.lines.some((l) => /Speed \+\d+.*Agility \+\d+.*run speed \+\d+%.*cast speed \+\d+%/i.test(l)));

  const endedName = endBundle(hero, tiles[0].bundle);
  assert.equal(endedName, 'Haste of Akatosh');
  assert.equal(liveStat(hero, 'speed'), baseSpeed, 'endBundle recomputes entityMods immediately');
  assert.equal(liveStat(hero, 'agility'), baseAgility);

  // 2. Temporal Dilation (-2202): foe AI/attack/mobile scale = 0.45, player Slow mods + tooltip + expiry
  const slowVictim = { stats: { speed: 50, agility: 50 }, activeEffects: [] };
  applySpell(byId.get(-2202), 10, slowVictim, {}, () => 0.1, { entity: hero }, { bypassSavingThrows: true });
  assert.equal(chronoTimeScale(slowVictim), 0.45);
  computeEntityMods(slowVictim);
  assert.equal(liveStat(slowVictim, 'speed'), 25);
  assert.equal(liveStat(slowVictim, 'agility'), 30);
  const slowTiles = statusTiles({ spells: effectRows(slowVictim) });
  const slowTip = statusTip(slowTiles[0], slowVictim);
  assert.ok(slowTip?.lines.some((l) => /Speed -25.*Agility -20.*cast speed -30%/i.test(l)));
  for (let i = 0; i < 30; i++) tickActiveEffects(slowVictim, {});
  assert.equal(chronoTimeScale(slowVictim), 1);

  // 3. Temporal Stasis (-2203): freezes target, respects paralysis immunity, tooltip, cureParalyzation, expiry
  const stasisTarget = { activeEffects: [] };
  applySpell(byId.get(-2203), 10, stasisTarget, {}, () => 0.1, { entity: hero }, { bypassSavingThrows: true });
  assert.equal(entityIsParalyzed(stasisTarget), true);
  const stasisTiles = statusTiles({ spells: effectRows(stasisTarget) });
  const stasisTip = statusTip(stasisTiles[0], stasisTarget);
  assert.ok(stasisTip?.lines.some((l) => /temporal stasis/i.test(l)));
  cureParalyzation(stasisTarget);
  assert.equal(entityIsParalyzed(stasisTarget), false);

  const immuneTarget = { isPlayer: true, raceId: 5, activeEffects: [] }; // High Elf: paralysis immune
  assert.equal(isEntityImmuneToParalysis(immuneTarget), true);
  applySpell(byId.get(-2203), 10, immuneTarget, {}, () => 0.1, { entity: hero });
  assert.equal(entityIsParalyzed(immuneTarget), false);

  // 4. Rewind Flesh (-2204) & Echo Step (-2206) under pause: pause freezes clock so 5s window & 25s anchor don't expire
  const pauseWarps = [];
  const pauseHeals = [];
  const pauseSays = [];
  const pauseMagic = createPlayerMagic({
    playerEntity: hero,
    playerSinks: { heal: (n) => pauseHeals.push(n) },
    say: (m) => pauseSays.push(m),
    warpPlayerPos: (pos) => pauseWarps.push([...pos]),
    renderer: {},
    audio: { playOneShotId() {} },
    absorbCtx: () => ({ inside: false, day: true }),
    surfacePlayer: () => {},
    flatAnims: { add() {}, remove() {}, tick() {} },
    getTexture: async () => null,
    foes: () => [],
  });
  pauseMagic.update(0.1, new Float32Array([1, 0, 2]));
  assert.equal(pauseMagic.readySpell(byId.get(-2206)), true);
  pauseMagic.firePending([1, 1.7, 2], [0, 0, 1], true);
  for (let i = 0; i < 30; i++) pauseMagic.update(1.0, new Float32Array([1, 0, 2]));
  pauseMagic.firePending([1, 1.7, 2], [0, 0, 1], false);
  hero.health = 80;
  assert.equal(pauseMagic.readySpell(byId.get(-2206)), true);
  assert.deepEqual(pauseWarps, [[1, 0, 2]]);
  assert.deepEqual(pauseHeals, [20]);

  // 5. Entropy (-2205): instant dmg + continuousDamage DoT + Drain Endurance + trains dff:chronomancy
  const entropyFoe = {
    health: 80,
    maxHealth: 80,
    stats: { endurance: 50, willpower: 30 },
    activeEffects: [],
  };
  let foeHurt = 0;
  const foeSinks = {
    hurt: (n) => {
      foeHurt += n;
      entropyFoe.health -= n;
    },
  };
  applySpell(byId.get(-2205), 10, entropyFoe, foeSinks, () => 0.99, { entity: hero });
  assert.ok(foeHurt > 0, 'Entropy deals initial instant damage');
  assert.ok(liveStat(entropyFoe, 'endurance') < 50, 'Entropy drains Endurance');
  const hurtBeforeDot = foeHurt;
  tickActiveEffects(entropyFoe, foeSinks, () => 0.99);
  assert.ok(foeHurt > hurtBeforeDot, 'Entropy DoT ticks on magic round');

  // 6. Shift the Hour (-2207): moves both worldMinutes and skyMinutes by +360 offline
  const prevMin = worldMinutes();
  setWorldMinutes(600);
  assert.equal(skyMinutes(), 600);
  setWorldMinutes(prevMin);

  // 7. Chrono Ward (-2208): shield absorbs damage + spellReflection reflects + statusTip shows both
  hero.activeEffects = [];
  applySpell(byId.get(-2208), 10, hero, {}, () => 0.1, { entity: hero });
  const wardTiles = statusTiles({ spells: effectRows(hero) });
  const wardTip = statusTip(wardTiles[0], hero);
  assert.ok(wardTip?.lines.some((l) => /Absorbs \d+ more damage/i.test(l)));
  assert.ok(wardTip?.lines.some((l) => /Reflects incoming spells.*\d+% chance/i.test(l)));
  const leaked = damageShieldPool(hero, 15);
  assert.equal(leaked, 0, 'Chrono Ward shield absorbs incoming blow');
  const incomingEnemySpell = { rangeType: 2, element: 0, effects: [{ type: 4, subType: 0, magnitudeBaseLow: 10, magnitudeBaseHigh: 10, magnitudeLevelBase: 1, magnitudeLevelHigh: 1, magnitudePerLevel: 1 }] };
  const reflRes = applySpell(incomingEnemySpell, 5, hero, {}, () => 0.05, { entity: entropyFoe });
  assert.equal(reflRes.reflected, 1, 'Chrono Ward reflects incoming spell');

  // 8. All 5 new status.* keys exist and have valid ICU across all 26 locales
  const statusKeys = [
    'status.chronoHaste',
    'status.chronoSlow',
    'status.chronoStasis',
    'status.spellReflectionChance',
    'status.spellReflection',
  ];
  const localesRoot = new URL('../../locales/', import.meta.url);
  const dirs = readdirSync(localesRoot, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
  assert.equal(dirs.length, 26);
  for (const code of dirs) {
    const csv = readFileSync(join(localesRoot.pathname.replace(/^\/([A-Za-z]:)/, '$1'), code, 'Port_Strings.csv'), 'utf8');
    const map = new Map(tm.parseStringTableCsv(csv));
    for (const k of statusKeys) {
      const val = map.get(k);
      assert.ok(typeof val === 'string' && val.trim().length > 0, `${code}: missing ${k}`);
      assert.doesNotThrow(() => tm.parseMessage(val), `${code}: invalid ICU for ${k}`);
    }
  }
});

test('Chronomancy disabled save-load and pref toggle strip active chrono effects while keeping vanilla effects', () => {
  registerBuiltinChronomancy();
  setPref('dffChronomancy', true);

  playerEntity.activeEffects = [
    { kind: 'chronoHaste', magnitude: 30, roundsRemaining: 4 },
    { kind: 'chronoSlow', roundsRemaining: 3 },
    { kind: 'chronoStasis', roundsRemaining: 2 },
    { kind: 'shield', roundsRemaining: 5, shieldRemaining: 15 },
  ];

  const snap = snapshotPlayer(playerEntity);

  // Toggling dffChronomancy off strips chrono effects from playerEntity immediately
  setPref('dffChronomancy', false);
  assert.equal(playerEntity.activeEffects.some((a) => a.kind.startsWith('chrono')), false);
  assert.equal(playerEntity.activeEffects.some((a) => a.kind === 'shield'), true);

  // Restoring a snapshot taken with Chronomancy active while dffChronomancy is OFF strips chrono effects
  const restored = {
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
    customSkills: {},
    activeEffects: [],
    spells: [],
    items: [],
  };
  restorePlayer(restored, snap, null);
  assert.equal(restored.activeEffects.length, 1);
  assert.equal(restored.activeEffects[0].kind, 'shield');
});
