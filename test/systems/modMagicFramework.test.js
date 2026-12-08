import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  registerVirtualMod,
  clearVirtualMods,
  discoverMods,
  setModEnabled,
  _resetModRegistry,
} from '../../src/systems/mods/modRegistry.js';
import {
  syncModData,
  getModOfferedSpells,
} from '../../src/systems/mods/modDataSync.js';
import {
  loadActiveModPlugins,
  unloadModPlugins,
  getAllPluginErrors,
  _resetModPluginLoader,
} from '../../src/systems/mods/modPluginLoader.js';
import {
  setModApiContext,
  _resetModPluginApi,
} from '../../src/systems/mods/modPluginApi.js';
import {
  isSkillRegistered,
  isSkillActive,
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
import {
  applySpell,
  tickActiveEffects,
  effectKindLoaded,
} from '../../src/systems/effects.js';
import { damageShieldPool } from '../../src/characters/playerEntity.js';
import { canEndBundle, endBundle, liveBundles } from '../../src/systems/mysticism.js';
import { spellTipLines } from '../../src/ui/hud/statusTips.js';
import { allyCastable } from '../../src/systems/allyCast.js';
import {
  resolveCastPayment,
  spendCastPayment,
  refundCastPayment,
  _resetCastPaymentMods,
} from '../../src/systems/spell/castPayment.js';
import { copyEffectEntry } from '../../src/systems/save/save.js';
import { createPlayerMagic } from '../../src/scenes/hostMagic.js';

function makePlayer(overrides = {}) {
  return {
    isPlayer: true,
    name: 'Tester',
    level: 5,
    health: 100,
    maxHealth: 100,
    magicka: 80,
    maxMagicka: 80,
    fatigue: 120,
    maxFatigue: 120,
    stats: {
      strength: 50,
      intelligence: 60,
      willpower: 55,
      agility: 50,
      endurance: 60,
      personality: 50,
      speed: 50,
      luck: 50,
    },
    skills: new Array(35).fill(20),
    customSkills: {},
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

test('Zero ID collisions: two mods registering identical short effect ids stay isolated', async () => {
  resetAll();
  const player = makePlayer();
  setModApiContext({ player });

  registerVirtualMod(
    { id: 'mod-a', name: 'Mod A', entry: 'plugin.js', enabled: true },
    {
      'plugin.js': `
        export default function init(api) {
          api.skills.register({ id: 'mod-a:pyro', name: 'Pyro A', category: 'magic' });
          api.spells.registerEffect({
            id: 'burn',
            school: 'mod-a:pyro',
            group: 'Pyro A',
            subgroup: 'Burn',
            supports: ['magnitude'],
            cost: { magnitude: { A: 10, B: 10, offset: 0 } },
            onApply: ({ helpers, magnitude }) => { helpers.hurtTarget(magnitude + 5); },
          });
        }
      `,
    },
  );
  registerVirtualMod(
    { id: 'mod-b', name: 'Mod B', entry: 'plugin.js', enabled: true },
    {
      'plugin.js': `
        export default function init(api) {
          api.skills.register({ id: 'mod-b:pyro', name: 'Pyro B', category: 'magic' });
          api.spells.registerEffect({
            id: 'burn',
            school: 'mod-b:pyro',
            group: 'Pyro B',
            subgroup: 'Burn',
            supports: ['magnitude'],
            cost: { magnitude: { A: 20, B: 20, offset: 0 } },
            onApply: ({ helpers, magnitude }) => { helpers.hurtTarget(magnitude + 50); },
          });
        }
      `,
    },
  );

  discoverMods();
  syncModData();
  await loadActiveModPlugins();

  assert.equal(Object.keys(getAllPluginErrors()).length, 0);
  assert.ok(effectByKey('mod-a:burn'));
  assert.ok(effectByKey('mod-b:burn'));

  const foeA = { health: 100, maxHealth: 100, activeEffects: [] };
  const foeB = { health: 100, maxHealth: 100, activeEffects: [] };
  applySpell(
    { name: 'Burn A', element: 4, rangeType: 2, effects: [{ type: -1, subType: -1, key: 'mod-a:burn', magnitudeBaseLow: 10, magnitudeBaseHigh: 10, magnitudePerLevel: 1 }] },
    1,
    foeA,
    {},
    () => 0.5,
    { entity: player },
  );
  applySpell(
    { name: 'Burn B', element: 4, rangeType: 2, effects: [{ type: -1, subType: -1, key: 'mod-b:burn', magnitudeBaseLow: 10, magnitudeBaseHigh: 10, magnitudePerLevel: 1 }] },
    1,
    foeB,
    {},
    () => 0.5,
    { entity: player },
  );

  assert.equal(foeA.health, 85);
  assert.equal(foeB.health, 40);
  resetAll();
});

test('Spellmaker, Spellbook, Chain scaling, and clean teardown for string-key mod effects', async () => {
  resetAll();
  const player = makePlayer();
  setModApiContext({ player });

  registerVirtualMod(
    { id: 'test-school', name: 'Test School', entry: 'plugin.js', enabled: true },
    {
      'plugin.js': `
        export default function init(api) {
          api.skills.register({ id: 'test-school:hex', name: 'Hexcraft', category: 'magic', primaryAttribute: 'wil' });
          api.spells.registerEffect({
            id: 'self_ward',
            school: 'test-school:hex',
            group: 'Hexcraft',
            subgroup: 'Self Ward',
            supports: ['duration', 'magnitude'],
            targetMode: 'self',
            magicOnly: true,
            beneficial: true,
            isShieldPool: true,
            endable: true,
            tags: ['ward', 'hex'],
            cost: { duration: { A: 20, B: 10, offset: 0 }, magnitude: { A: 20, B: 10, offset: 0 } },
            descriptionLines: ['Self Ward', 'Creates a protective hex shield.'],
            statusTip: (a) => 'Hex Shield: ' + Math.round(a.shieldRemaining ?? 0) + ' left.',
            onApply: ({ helpers, magnitude, duration }) => {
              helpers.pushActive({ roundsRemaining: Math.max(1, duration), shieldRemaining: magnitude, startingShield: magnitude });
            },
          });
          api.spells.registerEffect({
            id: 'hex_bolt',
            school: 'test-school:hex',
            group: 'Hexcraft',
            subgroup: 'Hex Bolt',
            supports: ['magnitude'],
            targetMode: 'other',
            magicOnly: true,
            hostile: true,
            cost: { magnitude: { A: 15, B: 10, offset: 0 } },
            onApply: ({ helpers, magnitude }) => { helpers.hurtTarget(magnitude); },
          });
        }
      `,
    },
  );

  discoverMods();
  syncModData();
  await loadActiveModPlugins();

  assert.ok(isSkillRegistered('test-school:hex'));
  assert.ok(isSkillActive('test-school:hex'));
  assert.ok(spellMakerGroups(player).includes('Hexcraft'));
  const subs = spellMakerSubgroups('Hexcraft', player);
  assert.equal(subs.length, 2);

  // Target & element rules in Spellmaker
  const selfSlot = { type: -1, subType: -1, key: 'test-school:self_ward', settings: { durationBase: 3, durationMod: 1, durationPerLevel: 1, magnitudeBaseLow: 25, magnitudeBaseHigh: 25, magnitudeLevelBase: 0, magnitudeLevelHigh: 0, magnitudePerLevel: 1 } };
  const otherSlot = { type: -1, subType: -1, key: 'test-school:hex_bolt', settings: { magnitudeBaseLow: 20, magnitudeBaseHigh: 20, magnitudePerLevel: 1 } };
  assert.equal(updateAllowedButtons([selfSlot]).targets, TARGET_FLAGS_SELF);
  assert.equal(updateAllowedButtons([selfSlot]).elements, ELEMENT_FLAGS_MAGIC_ONLY);
  assert.equal(updateAllowedButtons([otherSlot]).targets, TARGET_FLAGS_OTHER);

  // Build custom spell & check cost + Spellbook display
  const crafted = buildCustomSpell({ slots: [otherSlot], rangeType: 5, element: 4, name: 'Chain Hex' });
  assert.equal(crafted.effects[0].key, 'test-school:hex_bolt');
  assert.ok(calculateCastCost(crafted, player).sp >= 5);
  assert.ok(editedEffectCost(otherSlot, player).gold > 0);
  assert.equal(spellEffects(crafted).length, 1);
  const words = effectWords(crafted.effects[0]);
  assert.equal(words.group, 'Hexcraft');
  assert.equal(words.subgroup, 'Hex Bolt');

  // Chain scaling preserves string key and scales magnitude
  const hop1 = scaleSpellForChainHop(crafted, 1);
  assert.equal(hop1.effects[0].key, 'test-school:hex_bolt');
  assert.equal(hop1.effects[0].magnitudeBaseLow, 17);

  // Beneficial allyCastable check
  const selfSpell = buildCustomSpell({ slots: [selfSlot], rangeType: 0, element: 4, name: 'Ward' });
  assert.equal(allyCastable(selfSpell), true);
  assert.equal(allyCastable(crafted), false);

  // Shield pool absorption + HUD statusTip + endable bundle
  applySpell(selfSpell, 1, player, {}, () => 0.5, { entity: player });
  const bundles = liveBundles(player);
  assert.equal(bundles.length, 1);
  assert.equal(canEndBundle(bundles[0]), true);
  const tips = spellTipLines(player, bundles[0].bundleId);
  assert.deepEqual(tips, ['Hex Shield: 25 left.']);

  const leftover = damageShieldPool(player, 10);
  assert.equal(leftover, 0);
  assert.equal(player.activeEffects[0].shieldRemaining, 15);
  const busted = damageShieldPool(player, 20);
  assert.equal(busted, 5);
  assert.equal(player.activeEffects[0].ended, true);

  // Re-apply and end via right-click (endBundle)
  applySpell(selfSpell, 1, player, {}, () => 0.5, { entity: player });
  const endedName = endBundle(player, liveBundles(player)[0].bundleId);
  assert.equal(endedName, 'Ward');
  assert.equal(liveBundles(player).length, 0);

  // Unload mod -> complete clean teardown
  setModEnabled('test-school', false);
  unloadModPlugins();
  syncModData();
  await loadActiveModPlugins();

  assert.equal(isSkillRegistered('test-school:hex'), false);
  assert.equal(effectByKey('test-school:self_ward'), null);
  assert.equal(spellMakerGroups(player).includes('Hexcraft'), false);
  assert.equal(effectKindLoaded('test-school:self_ward'), false);

  resetAll();
});

test('Effect lifecycle (onTick with null caster, onExpire), cross-mod tags, bleed cure, and entity classify', async () => {
  resetAll();
  const player = makePlayer({ health: 80, maxHealth: 100 });
  setModApiContext({ player });

  let apiRef = null;
  let expiredCount = 0;

  registerVirtualMod(
    { id: 'mod-dot', name: 'DoT Mod', entry: 'plugin.js', enabled: true },
    {
      'plugin.js': `
        export default function init(api) {
          globalThis.__testApiDot = api;
          api.spells.registerEffect({
            id: 'crimson_dot',
            group: 'Blood',
            subgroup: 'Bleed',
            supports: ['duration', 'magnitude'],
            hostile: true,
            tags: ['bleed', 'blood'],
            onApply: ({ helpers, duration, magnitude }) => {
              helpers.pushActive({ roundsRemaining: Math.max(1, duration), magnitude });
            },
            onTick: ({ entry, helpers }) => {
              const dealt = helpers.hurtTarget(entry.magnitude);
              if (dealt > 0) helpers.healCaster(Math.floor(dealt / 2));
            },
            onExpire: () => {
              globalThis.__testOnExpire?.();
            },
          });
        }
      `,
    },
  );

  globalThis.__testOnExpire = () => { expiredCount++; };
  discoverMods();
  syncModData();
  await loadActiveModPlugins();
  apiRef = globalThis.__testApiDot;

  const foe = { health: 30, maxHealth: 30, careerIndex: 15 /* Skeleton -> Undead */, activeEffects: [] };
  const living = { health: 30, maxHealth: 30, careerIndex: 1 /* Mage -> Humanoid */, activeEffects: [] };
  assert.equal(apiRef.entities.classify(foe).isUndead, true);
  assert.equal(apiRef.entities.classify(foe).isLiving, false);
  assert.equal(apiRef.entities.classify(living).isLiving, true);

  // Apply DoT to living target (rolls: 0.99 ensures failed saving throw -> full 10 dmg)
  apiRef.effects.apply(living, 'mod-dot:crimson_dot', { caster: player, magnitude: 10, duration: 2, rolls: () => 0.99 });
  assert.equal(living.health, 20); // initial round ran on pushActive
  assert.equal(player.health, 85); // healed half of 10
  assert.equal(apiRef.effects.hasTag(living, 'bleed'), true);

  // Save/load simulation: copyEffectEntry strips caster, preserves tags, onTick survives caster === null
  const savedEntry = copyEffectEntry(living.activeEffects[0]);
  assert.equal('caster' in savedEntry, false);
  assert.deepEqual(savedEntry.tags, ['bleed', 'blood']);
  living.activeEffects = [savedEntry];

  tickActiveEffects(living, {}, () => 0.5);
  assert.equal(living.health, 10);
  // Next tick finds roundsRemaining === 0 -> fires onExpire
  tickActiveEffects(living, {}, () => 0.5);
  assert.equal(expiredCount, 1);

  // api.effects.cure('bleed') clears both entity.bleed and tagged activeEffects
  player.bleed = { left: 3, per: 2, next: 100 };
  apiRef.effects.apply(player, 'mod-dot:crimson_dot', { magnitude: 2, duration: 3 });
  assert.ok(apiRef.effects.hasTag(player, 'bleed'));
  const cured = apiRef.effects.cure(player, 'bleed');
  assert.ok(cured >= 2);
  assert.equal(player.bleed, null);
  assert.equal(apiRef.effects.hasTag(player, 'bleed'), false);

  delete globalThis.__testApiDot;
  delete globalThis.__testOnExpire;
  resetAll();
});

test('Universal castPayment: HP payment, suicide guard, safe refund, free/isFreeCast parity', async () => {
  resetAll();
  const player = makePlayer({ health: 25, maxHealth: 100, magicka: 50, maxMagicka: 50 });
  setModApiContext({ player });

  registerVirtualMod(
    { id: 'blood-pay', name: 'Blood Pay', entry: 'plugin.js', enabled: true },
    {
      'plugin.js': `
        export default function init(api) {
          api.modifiers.castPayment('blood', (_entity, spell, payment, ctx) => {
            if (spell?.customSchool !== 'blood:test') return null;
            if (ctx.isFreeCast) return { magicka: 0, health: 0, label: 'FREE' };
            return { magicka: 0, health: Math.max(5, payment.magicka) };
          });
        }
      `,
    },
  );

  discoverMods();
  syncModData();
  await loadActiveModPlugins();

  const bloodSpell = { name: 'Blood Bolt', customSchool: 'blood:test', effects: [] };
  const normalSpell = { name: 'Fireball', effects: [] };

  // Vanilla spell unchanged
  const normPay = resolveCastPayment(player, normalSpell, 20);
  assert.equal(normPay.custom, false);
  assert.equal(normPay.magicka, 20);
  assert.equal(normPay.health, 0);

  // Blood spell pays HP
  const payOk = resolveCastPayment(player, bloodSpell, 15);
  assert.equal(payOk.custom, true);
  assert.equal(payOk.magicka, 0);
  assert.equal(payOk.health, 15);
  assert.equal(payOk.label, '15 HP');
  assert.equal(payOk.ok, true);

  // Suicide guard: health <= hpCost blocks cast
  const payLethal = resolveCastPayment(player, bloodSpell, 25);
  assert.equal(payLethal.ok, false);

  // Free trap cast ignores castPayment
  const payTrap = resolveCastPayment(player, bloodSpell, 25, { free: true });
  assert.equal(payTrap.custom, false);
  assert.equal(payTrap.health, 0);
  assert.equal(payTrap.ok, true);

  // Arcane Overload free cast respected
  const payOverload = resolveCastPayment(player, bloodSpell, 0, { isFreeCast: true });
  assert.equal(payOverload.health, 0);
  assert.equal(payOverload.ok, true);

  // Spend & exact refund (never dupes Magicka!)
  const spent = spendCastPayment(player, payOk);
  assert.deepEqual(spent, { magicka: 0, health: 15, fatigue: 0 });
  assert.equal(player.health, 10);
  assert.equal(player.magicka, 50);

  refundCastPayment(player, spent);
  assert.equal(player.health, 25);
  assert.equal(player.magicka, 50);

  resetAll();
});

test('Vendor offered spells: deduplication with wayfarers-kit and dynamic mod toggling', async () => {
  resetAll();
  const wkDir = path.resolve('mods/examples/wayfarers-kit');
  const wkManifest = JSON.parse(fs.readFileSync(path.join(wkDir, 'manifest.json'), 'utf8'));
  const wkSpells = fs.readFileSync(path.join(wkDir, 'spells.json'), 'utf8');

  registerVirtualMod(
    { ...wkManifest, entry: undefined, data: { spells: 'spells.json' } },
    { 'spells.json': wkSpells },
  );
  registerVirtualMod(
    {
      id: 'extra-school',
      name: 'Extra School',
      enabled: true,
      data: { spells: 'spells.json' },
    },
    {
      'spells.json': JSON.stringify([
        {
          index: 9501,
          spellName: 'Dynamic Mod Bolt',
          customSchool: 'extra:school',
          element: 4,
          rangeType: 2,
          cost: 10,
          icon: 12,
          effects: [{ type: -1, subType: -1, key: 'extra:bolt', magnitudeBaseLow: 10, magnitudeBaseHigh: 15 }],
        },
      ]),
    },
  );

  discoverMods();
  syncModData();

  const offered = getModOfferedSpells();
  assert.equal(offered.filter((s) => s.index === 9101).length, 1);
  assert.equal(offered.filter((s) => s.index === 9501).length, 1);
  assert.equal(offered.find((s) => s.index === 9501).customSchool, 'extra:school');
  assert.equal(offered.find((s) => s.index === 9501).modSpell, true);

  // Simulate worldModes dedup against sbi
  const sbi = new Map([[9101, offered.find((s) => s.index === 9101)]]);
  const extraOffered = offered.filter((sp) => !Number.isInteger(sp?.index) || !sbi.has(sp.index));
  assert.equal(extraOffered.some((s) => s.index === 9101), false);
  assert.equal(extraOffered.some((s) => s.index === 9501), true);

  resetAll();
});

test('Regression: all 12 real mods in mods/examples/ load simultaneously with zero plugin errors', async () => {
  resetAll();
  const player = makePlayer();
  setModApiContext({ player });

  const examplesDir = path.resolve('mods/examples');
  const folders = fs.readdirSync(examplesDir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
  assert.ok(folders.length >= 12);

  for (const folder of folders) {
    const modPath = path.join(examplesDir, folder);
    const manifest = JSON.parse(fs.readFileSync(path.join(modPath, 'manifest.json'), 'utf8'));
    const files = {};
    for (const fname of fs.readdirSync(modPath)) {
      if (fname === 'manifest.json') continue;
      const full = path.join(modPath, fname);
      if (fs.statSync(full).isFile()) {
        files[fname] = fs.readFileSync(full, 'utf8');
      }
    }
    registerVirtualMod({ ...manifest, enabled: true }, files);
  }

  discoverMods();
  syncModData();
  await loadActiveModPlugins();

  const errs = getAllPluginErrors();
  assert.deepEqual(errs, {});
  resetAll();
});

test('End-to-end hostMagic: readySpell + castPayment HP cost bypasses shield and tallies custom school', async () => {
  resetAll();
  const player = makePlayer({
    health: 30,
    maxHealth: 100,
    magicka: 0,
    maxMagicka: 50,
    customSkills: { 'hm-mod:blood': { value: 25, uses: 0, recentlyRaised: false } },
    activeEffects: [{ kind: 'shield', shieldRemaining: 50, startingShield: 50, roundsRemaining: 5 }],
  });
  setModApiContext({ player });

  registerVirtualMod(
    { id: 'hm-mod', name: 'HM Mod', entry: 'plugin.js', enabled: true },
    {
      'plugin.js': `
        export default function init(api) {
          api.skills.register({ id: 'hm-mod:blood', name: 'Blood', category: 'magic', primaryAttribute: 'end' });
          api.spells.registerEffect({
            id: 'pulse',
            school: 'hm-mod:blood',
            group: 'Blood',
            subgroup: 'Pulse',
            supports: ['magnitude'],
            targetMode: 'self',
            beneficial: true,
            cost: { magnitude: { A: 20, B: 0, offset: 0 } },
            onApply: ({ helpers, magnitude }) => { helpers.healTarget(magnitude); },
          });
          api.modifiers.castPayment('hp-cost', (_entity, sp) => {
            if (sp?.customSchool !== 'hm-mod:blood') return null;
            return { magicka: 0, health: 20, denyText: 'Need more blood.' };
          });
        }
      `,
    },
  );

  discoverMods();
  syncModData();
  await loadActiveModPlugins();

  const said = [];
  const magic = createPlayerMagic({
    playerEntity: player,
    playerSinks: { heal: (n) => { player.health = Math.min(player.maxHealth, player.health + n); } },
    say: (msg) => said.push(msg),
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

  const bloodSpell = {
    index: -9901,
    name: 'Blood Pulse',
    customSchool: 'hm-mod:blood',
    rangeType: 0,
    element: 4,
    icon: 10,
    effects: [{ type: -1, subType: -1, key: 'hm-mod:pulse', magnitudeBaseLow: 5, magnitudeBaseHigh: 5, magnitudeLevelBase: 0, magnitudeLevelHigh: 0, magnitudePerLevel: 1 }],
  };

  // HP > hpCost (30 > 20): succeeds, deducts 20 HP directly (shield 50 untouched!), heals 5, tallies skill
  const ok = magic.readySpell(bloodSpell);
  assert.equal(ok, true, `said=${JSON.stringify(said)}`);
  assert.equal(player.health, 15); // 30 - 20 + 5
  assert.equal(player.activeEffects[0].shieldRemaining, 50);
  assert.ok(player.customSkills['hm-mod:blood'].uses >= 1);

  // HP <= hpCost (15 <= 20): rejected with custom denyText
  const denied = magic.readySpell(bloodSpell);
  assert.equal(denied, false);
  assert.ok(said.includes('Need more blood.'));

  resetAll();
});
