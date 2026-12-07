import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import {
  CHAIN_RANGE_TYPE,
  CHAIN_COST_MULT,
  CHAIN_MAX_TARGETS,
  CHAIN_JUMP_RADIUS,
  isChainSpell,
  chainAllowedForTargets,
  chainHopScale,
  scaleSpellForChainHop,
  pickNextChainTarget,
  builtinChainSpells,
} from '../../src/systems/spell/chainSpell.js';
import {
  TARGET_COST_MULT,
  calculateCastCost,
} from '../../src/systems/spellcost.js';
import {
  TARGET_FLAGS_ALL,
  TARGET_FLAGS_SELF,
  TARGET_FLAGS_OTHER,
  isTargetAllowed,
  enforceSelected,
  buildCustomSpell,
  blankEffectSettings,
} from '../../src/systems/spell/spellMaker.js';
import { TARGET_TYPES, targetTypeName } from '../../src/systems/spellcast.js';
import { allyReachFor, allyCastFrame, ALLY_RANGE_REACH } from '../../src/systems/allyCast.js';
import { POSE_CAST_RANGES } from '../../src/net/wire.js';
import { dragonWireCast } from '../../src/systems/staffDragon.js';
import { snapshotPlayer, restorePlayer } from '../../src/systems/save/save.js';
import { SpellImpactFx } from '../../src/render/spellImpactFx.js';
import { createPlayerMagic } from '../../src/scenes/hostMagic.js';
import { SpellMakerWindow } from '../../src/ui/spell/spellMakerWindow.js';
import { targetDescriptionOf } from '../../src/ui/spell/spellIcons.js';
import { spellFrame } from '../../src/ui/enhanced/enhancedSpellbook.js';
import { getConsoleCommand } from '../../src/systems/consoleCommands.js';
import { playerEntity } from '../../src/characters/playerEntity.js';
import * as tm from '../../src/systems/textManager.js';

const origSpells = playerEntity.spells;

afterEach(() => {
  playerEntity.spells = origSpells;
  tm._resetTextManagerForTests();
});

test('Chain Spell pure laws: hop scale, immutable effect scaling, target picking (radius/visited/LOS), and target flags', () => {
  assert.equal(CHAIN_RANGE_TYPE, 5);
  assert.equal(CHAIN_COST_MULT, 2.25);
  assert.equal(CHAIN_MAX_TARGETS, 4);
  assert.equal(CHAIN_JUMP_RADIUS, 7.0);

  // Vanilla TARGET_TYPES remains 5 elements so network POSE_CAST_RANGES stays intact
  assert.equal(TARGET_TYPES.length, POSE_CAST_RANGES);
  assert.equal(targetTypeName(CHAIN_RANGE_TYPE), 'Chain');

  // Hop decay: 1.0 -> 0.85 -> 0.70 -> 0.55
  assert.equal(chainHopScale(0), 1);
  assert.ok(Math.abs(chainHopScale(1) - 0.85) < 1e-9);
  assert.ok(Math.abs(chainHopScale(2) - 0.70) < 1e-9);
  assert.ok(Math.abs(chainHopScale(3) - 0.55) < 1e-9);

  const rawSpell = builtinChainSpells()[0];
  assert.equal(isChainSpell(rawSpell), true);
  assert.equal(rawSpell.effects[0].magnitudeBaseHigh, 18);

  const hop1 = scaleSpellForChainHop(rawSpell, 1);
  assert.equal(rawSpell.effects[0].magnitudeBaseHigh, 18, 'original spell is not mutated');
  assert.equal(hop1.effects[0].magnitudeBaseLow, 7);   // round(8 * 0.85) = 7
  assert.equal(hop1.effects[0].magnitudeBaseHigh, 15); // round(18 * 0.85) = 15

  const hop3 = scaleSpellForChainHop(rawSpell, 3);
  assert.equal(hop3.effects[0].magnitudeBaseLow, 4);   // round(8 * 0.55) = 4
  assert.equal(hop3.effects[0].magnitudeBaseHigh, 10); // round(18 * 0.55) = 10

  // Target picking: nearest unvisited within 7m with LOS
  const a = { id: 'a', pos: [0, 0, 0] };
  const b = { id: 'b', pos: [3, 0, 0] };
  const c = { id: 'c', pos: [5, 0, 0] };
  const far = { id: 'far', pos: [12, 0, 0] };
  const visited = new Set([a]);

  const p1 = pickNextChainTarget([0, 0, 0], [a, c, b, far], visited, { posOf: (x) => x.pos });
  assert.equal(p1?.target, b);

  // Blocked LOS skips b and selects c
  const pBlocked = pickNextChainTarget([0, 0, 0], [a, c, b, far], visited, {
    posOf: (x) => x.pos,
    losClear: (_from, to) => to[0] !== 3,
  });
  assert.equal(pBlocked?.target, c);

  // Target flag compatibility
  assert.equal(chainAllowedForTargets(TARGET_FLAGS_ALL), true);
  assert.equal(chainAllowedForTargets(TARGET_FLAGS_OTHER), true);
  assert.equal(chainAllowedForTargets(TARGET_FLAGS_SELF), false);
  assert.equal(isTargetAllowed(CHAIN_RANGE_TYPE, TARGET_FLAGS_SELF), false);
  assert.equal(isTargetAllowed(CHAIN_RANGE_TYPE, TARGET_FLAGS_OTHER), true);
  assert.equal(enforceSelected(CHAIN_RANGE_TYPE, TARGET_FLAGS_SELF), 0);
  assert.equal(enforceSelected(CHAIN_RANGE_TYPE, TARGET_FLAGS_OTHER), CHAIN_RANGE_TYPE);
});

test('Chain Spell pricing, Spellmaker, save/load, allyCast, and UI descriptions', () => {
  assert.equal(TARGET_COST_MULT[CHAIN_RANGE_TYPE], 2.25);

  const caster = { level: 5, isPlayer: true, stats: {}, skills: new Array(35).fill(50), items: [], spells: [] };
  const slots = [{ type: 4, subType: 0, settings: { ...blankEffectSettings(), magnitudeBaseLow: 10, magnitudeBaseHigh: 20 } }];
  const single = buildCustomSpell({ slots, rangeType: 2, element: 3, name: 'Bolt' });
  const chain = buildCustomSpell({ slots, rangeType: CHAIN_RANGE_TYPE, element: 3, name: 'Chain Bolt' });
  const area = buildCustomSpell({ slots, rangeType: 4, element: 3, name: 'Blast' });

  const cSingle = calculateCastCost(single, caster).sp;
  const cChain = calculateCastCost(chain, caster).sp;
  const cArea = calculateCastCost(area, caster).sp;
  assert.ok(cChain > cSingle && cChain < cArea, `Chain SP (${cChain}) between Single (${cSingle}) and Area (${cArea})`);

  // SpellMakerWindow can select Chain when allowed, and snaps back to CasterOnly if a self-only effect is added
  const w = new SpellMakerWindow({ entity: { ...caster, goldPieces: 50000, maxMagicka: 200 } });
  w.slots[0] = { type: 4, subType: 0, key: '4,0', settings: blankEffectSettings() };
  w._updateAllowedButtons();
  w._press('chain');
  assert.equal(w.rangeType, CHAIN_RANGE_TYPE);
  // Replace with Teleport (43,255 -> CasterOnly only) -> snaps off Chain back to CasterOnly (0)
  w.slots[0] = { type: 43, subType: 255, key: '43,255', settings: blankEffectSettings() };
  w._updateAllowedButtons();
  assert.equal(w.rangeType, 0);

  // Save/load preserves rangeType 5 on custom/builtin Chain spells
  const hero = {
    name: 'ChainMage',
    level: 4,
    health: 50,
    maxHealth: 50,
    magicka: 100,
    maxMagicka: 100,
    fatigue: 100,
    stats: { strength: 50, intelligence: 60, willpower: 60, agility: 50, endurance: 50, personality: 50, speed: 50, luck: 50 },
    skills: new Array(35).fill(40),
    skillUses: new Array(35).fill(0),
    spells: [chain, builtinChainSpells()[0]],
    items: [],
  };
  const snap = snapshotPlayer(hero);
  const restored = { ...structuredClone(hero), spells: [] };
  restorePlayer(restored, snap, null);
  assert.equal(restored.spells.length, 2);
  assert.equal(restored.spells[0].rangeType, CHAIN_RANGE_TYPE);
  assert.equal(restored.spells[1].rangeType, CHAIN_RANGE_TYPE);

  // AllyCast, dragonWireCast & UI descriptors
  assert.equal(allyReachFor(CHAIN_RANGE_TYPE), ALLY_RANGE_REACH);
  assert.equal(allyCastFrame(chain, 10, 'peer-1').spell.rangeType, 2);
  assert.equal(dragonWireCast({ n: 1, rangeType: CHAIN_RANGE_TYPE, element: 3 }).rangeType, 2);
  assert.equal(targetDescriptionOf(CHAIN_RANGE_TYPE), 'Chain (up to 4 targets)');
  assert.equal(spellFrame(chain).target, 'Chain (up to 4 targets)');
});

test('Chain Spell 3D VFX: SpellImpactFx.addChainArc spawns bolts, light, and sparks across all 6 looks', () => {
  const fx = new SpellImpactFx();
  for (const kind of ['fire', 'frost', 'poison', 'shock', 'magic', 'heal']) {
    fx.addChainArc(kind, [0, 1, 0], [3, 1, 2]);
  }
  assert.ok(fx.bolts.length >= 12);
  assert.ok(fx.lights.length >= 1);
  assert.ok(fx.parts.length >= 36);
  fx.step(0.05);
  assert.ok(fx.live);
});

test('Chain Spell runtime delivery in hostMagic: hops across live foes, skips defenders & LOS-blocked targets, stops on absorption, ignores wall miss', () => {
  const hits = [];
  const makeFoe = (id, x, z, opts = {}) => {
    const f = {
      id,
      dead: false,
      entity: {
        id,
        health: 100,
        maxHealth: 100,
        skills: 30,
        stats: { willpower: 10, luck: 10 },
        ...(opts.absorb ? { _enchantMods: { absorbsSpells: true } } : {}),
      },
      ai: { feet: [x, 0, z], height: 1.8 },
      ...(opts.defender ? { defender: true } : {}),
      ...(opts.spared ? { townDefender: true } : {}),
    };
    return f;
  };

  const f1 = makeFoe('f1', 0, 5);
  const f2 = makeFoe('f2', 4, 5);
  const fBlocked = makeFoe('fBlocked', 0, 9);
  const fDefender = makeFoe('fDefender', 3, 5, { defender: true });
  const f3 = makeFoe('f3', 8, 5);

  const liveFoes = [f1, f2, fBlocked, fDefender, f3];
  const hero = {
    level: 5,
    health: 100,
    maxHealth: 100,
    magicka: 200,
    maxMagicka: 200,
    stats: { willpower: 50, intelligence: 50, luck: 50 },
    skills: new Array(35).fill(50),
    spells: [],
  };

  // Wall blocks raycast only to fBlocked (z === 9)
  const collider = {
    raycast(origin, dir, dist) {
      const endZ = origin[2] + dir[2] * dist;
      if (Math.abs(endZ - 9) < 0.5) return 1.0;
      return Infinity;
    },
  };

  const magic = createPlayerMagic({
    renderer: { createBillboardBatch: () => null, destroyBillboardBatch() {}, gl: null },
    audio: { playOneShot() {}, playOneShotId() {}, play3dId() {} },
    getTexture: async () => null,
    uploadRecord: () => {},
    collider,
    playerEntity: hero,
    playerSinks: { hurt() {}, heal() {}, fatigue() {} },
    say() {},
    surfacePlayer() {},
    foes: () => liveFoes,
    foeSinks: (f) => ({
      hurt(dmg) { hits.push({ id: f.id, dmg }); },
      heal() {},
    }),
    absorbCtx: () => ({ inside: false, day: true }),
    castBusy: () => false,
    rolls: () => 0.99, // ensure saves fail cleanly in deterministic test
  });

  const chainBolt = builtinChainSpells()[0];
  magic.readySpell(chainBolt);
  // Aim straight along +Z toward f1 at (0, 0, 5)
  magic.castInput([0, 1.0, 0], [0, 0, 1]);

  // Step flight until missile hits f1 (~5m / MISSILE_SPEED), then advance hop delays
  for (let i = 0; i < 40; i++) {
    magic.update(0.05, [0, 0, 0], [0, 0, 1]);
  }

  // f1 (0,5) -> f2 (4,5) -> f3 (8,5); fBlocked is behind wall; fDefender is spared
  const hitIds = hits.map((h) => h.id);
  assert.deepEqual(hitIds, ['f1', 'f2', 'f3']);
  assert.ok(hits[1].dmg < hits[0].dmg, 'hop 1 damage decays');
  assert.ok(hits[2].dmg < hits[1].dmg, 'hop 2 damage decays further');

  // Verify wall miss does NOT chain
  hits.length = 0;
  const wallMagic = createPlayerMagic({
    renderer: { createBillboardBatch: () => null, destroyBillboardBatch() {}, gl: null },
    audio: { playOneShot() {}, playOneShotId() {}, play3dId() {} },
    getTexture: async () => null,
    uploadRecord: () => {},
    collider: { raycast: () => 1.0 },
    playerEntity: hero,
    playerSinks: { hurt() {}, heal() {}, fatigue() {} },
    say() {},
    surfacePlayer() {},
    foes: () => [f1, f2],
    foeSinks: (f) => ({ hurt(dmg) { hits.push({ id: f.id, dmg }); } }),
    absorbCtx: () => ({ inside: false, day: true }),
    castBusy: () => false,
    rolls: () => 0.99,
  });
  wallMagic.readySpell(chainBolt);
  wallMagic.castInput([0, 1.0, 0], [0, 0, 1]);
  for (let i = 0; i < 20; i++) wallMagic.update(0.05, [0, 0, 0], [0, 0, 1]);
  assert.equal(hits.length, 0, 'hitting a wall does not trigger chain');

  // Verify absorption halts further chaining
  hits.length = 0;
  const fAbsorb = makeFoe('fAbsorb', 0, 5, { absorb: true });
  const fAfter = makeFoe('fAfter', 2, 5);
  const absMagic = createPlayerMagic({
    renderer: { createBillboardBatch: () => null, destroyBillboardBatch() {}, gl: null },
    audio: { playOneShot() {}, playOneShotId() {}, play3dId() {} },
    getTexture: async () => null,
    uploadRecord: () => {},
    collider: { raycast: () => Infinity },
    playerEntity: hero,
    playerSinks: { hurt() {}, heal() {}, fatigue() {} },
    say() {},
    surfacePlayer() {},
    foes: () => [fAbsorb, fAfter],
    foeSinks: (f) => ({ hurt(dmg) { hits.push({ id: f.id, dmg }); } }),
    absorbCtx: () => ({ inside: false, day: true }),
    castBusy: () => false,
    rolls: () => 0.99,
  });
  absMagic.readySpell(chainBolt);
  absMagic.castInput([0, 1.0, 0], [0, 0, 1]);
  for (let i = 0; i < 30; i++) absMagic.update(0.05, [0, 0, 0], [0, 0, 1]);
  assert.deepEqual(hits, [], 'absorption halts chain before hopping to fAfter');
});

test('Chain Spell console command give_chain_spells grants 4 spells idempotently and all 26 locales have all 7 keys', () => {
  playerEntity.spells = [];
  const cmd = getConsoleCommand('give_chain_spells');
  assert.ok(cmd);
  const res1 = cmd.callback([]);
  assert.match(res1, /Added 4 Chain spell/);
  assert.equal(playerEntity.spells.length, 4);
  assert.ok(playerEntity.spells.every((s) => s.rangeType === CHAIN_RANGE_TYPE));

  const res2 = cmd.callback([]);
  assert.match(res2, /already in your spellbook/);
  assert.equal(playerEntity.spells.length, 4);

  const keys = [
    'spell.target.chain',
    'spell.target.chainDesc',
    'spell.target.chainTip',
    'spell.dff.chainLightning',
    'spell.dff.arcingFlame',
    'spell.dff.bitingFrostChain',
    'spell.dff.chainMend',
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
