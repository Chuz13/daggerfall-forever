// @ts-check
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { ENEMY_BASICS, isClassEnemyId, enemyDisplayName } from '../../src/characters/enemy/enemyBasics.js';
import { customCareerTemplate } from '../../src/characters/enemy/customEnemies.js';
import { creatureLook, creatureMatch } from '../../src/characters/creatureBodies.js';
import { MOBILE_TYPES } from '../../src/characters/mobile/mobileTypes.js';
import { enemyEntityGroup, ENEMY_GROUPS } from '../../src/combat/enemyGroups.js';
import { isSkeletalTarget, enemyLanguageSkill } from '../../src/combat/formulas.js';
import { foeWearsGhost } from '../../src/characters/enemy/foeLook.js';
import { enemySpellIndices } from '../../src/systems/enemySpells.js';
import { vendorTextureStandIn, vendorFrameCount } from '../../src/systems/textureReplacement.js';
import { encounterTable, _resetEncounterTableSelectors } from '../../src/characters/encounterTableDoor.js';
import { FEATURES, checkFeature } from '../../src/systems/features.js';
import { whereIs } from '../../src/ui/settings/settingsMap.js';
import { setPref } from '../../src/systems/uiPrefs.js';
import { resolveMobileType } from '../../src/systems/consoleCommands.js';
import { buildUndeadHordeRoster } from '../../src/systems/living/undeadHorde.js';
import { classifyCorpseEntityType } from '../../src/systems/necromancy/corpseRegistry.js';
import { rollMiniDungeonEncounter } from '../../src/systems/miniDungeons/miniDungeonEncounters.js';
import { MINI_DUNGEON_SAMPLE_BLUEPRINTS } from '../../src/world/miniDungeons/miniDungeonBlueprint.js';
import {
  ARENA2_MONSTER_FRAMES,
  MW_BESTIARY_ARCHIVE_BASE,
  MW_BESTIARY_ENTRIES,
  MW_BESTIARY_IDS,
  mwBestiaryOn,
} from '../../src/systems/mwBestiary/mwBestiaryData.js';
import { DEX_ART } from '../../src/systems/enemyExpansion/dexArt.js';
import { pseudoArchiveCollisions } from '../../src/world/eliteGates/pseudoArchives.js';
import { tintSpriteRgba } from '../../src/systems/mwBestiary/mwBestiaryArt.js';
import {
  mwBestiaryEncounterModifier,
  mwBestiaryMiniDungeonExtras,
} from '../../src/systems/mwBestiary/mwBestiarySpawns.js';
import { installMorrowindBestiary } from '../../src/systems/mwBestiary/mwBestiaryInstall.js';

installMorrowindBestiary();

test('MW Bestiary: 29 creatures (300..328) registered cleanly with no excluded creatures', async () => {
  assert.equal(MW_BESTIARY_ENTRIES.length, 29);

  const excludedCrea = new Set([
    'centurion_projectile',
    'cliff racer',
    'bm_riekling_mounted',
    'nix-hound',
    'alit',
    'netch_betty',
    'netch_bull',
    'guar',
    'bm_horker',
    'scrib',
    'kwama forager',
    'kwama worker',
    'kwama warrior',
    'kwama queen',
    'rat_pack_rerlas',
    'almalexia',
    'almalexia_warrior',
    'vivec_god',
    'dagoth_ur_1',
  ]);

  for (const e of MW_BESTIARY_ENTRIES) {
    assert.ok(e.id >= 300 && e.id <= 328, `id ${e.id} in 300..328`);
    assert.equal(isClassEnemyId(e.id), false, `${e.name} must not have class bit`);
    assert.ok(ENEMY_BASICS[e.id], `${e.name} in ENEMY_BASICS`);
    assert.ok(customCareerTemplate(e.id), `${e.name} has custom career`);
    const career = await customCareerTemplate(e.id).load(() => null);
    assert.ok(career && career.strength > 0, `${e.name} career loads`);
    assert.ok(creatureLook({ mobileType: e.id }), `${e.name} has 3D creature match`);
    assert.equal(excludedCrea.has(e.crea.creature[0]), false, `excluded creature ${e.crea.creature[0]} must not exist`);
    assert.equal(enemyDisplayName(e.id), e.name);
    assert.equal(vendorTextureStandIn(e.art.archive)?.vendor, true, `${e.name} has 2D standIn archive`);
    assert.ok(vendorFrameCount(e.art.archive, 0) >= 4, `${e.name} has idle frames`);
  }

  // Ancient Lich (33) 3D upgrade
  assert.deepEqual(creatureMatch(MOBILE_TYPES.AncientLich).creature, ['lich_barilzar', 'lich']);
});

test('MW Bestiary: groups, skeletal, ghost, spellbooks, and runtime tint', () => {
  assert.equal(enemyEntityGroup(MW_BESTIARY_IDS.Clannfear), ENEMY_GROUPS.Daedra);
  assert.equal(enemyEntityGroup(MW_BESTIARY_IDS.Bonelord), ENEMY_GROUPS.Undead);
  assert.equal(enemyEntityGroup(MW_BESTIARY_IDS.PlagueWolf), ENEMY_GROUPS.Animals);
  assert.equal(enemyEntityGroup(MW_BESTIARY_IDS.GoblinOfficer), ENEMY_GROUPS.Humanoid);
  assert.equal(enemyEntityGroup(MW_BESTIARY_IDS.CenturionSpider), ENEMY_GROUPS.None);

  assert.equal(isSkeletalTarget({ mobileType: MW_BESTIARY_IDS.Bonelord, careerIndex: MW_BESTIARY_IDS.Bonelord }), true);
  assert.equal(isSkeletalTarget({ mobileType: MW_BESTIARY_IDS.Bonewolf, careerIndex: MW_BESTIARY_IDS.Bonewolf }), true);
  assert.equal(isSkeletalTarget({ mobileType: MW_BESTIARY_IDS.Clannfear, careerIndex: MW_BESTIARY_IDS.Clannfear }), false);

  assert.equal(foeWearsGhost(MW_BESTIARY_IDS.DwarvenSpectre), true);
  assert.equal(foeWearsGhost(MW_BESTIARY_IDS.HircineStrength), true);
  assert.equal(foeWearsGhost(MW_BESTIARY_IDS.Clannfear), false);

  assert.ok(enemySpellIndices({ careerIndex: MW_BESTIARY_IDS.Bonelord, isClass: false }).length >= 3);
  assert.ok(enemySpellIndices({ careerIndex: MW_BESTIARY_IDS.GoldenSaint, isClass: false }).length >= 3);
  assert.ok(enemyLanguageSkill({ mobileType: MW_BESTIARY_IDS.Clannfear }) >= 0);

  // Verify no caster has Balyna's Antidote (0x3c) mislabeled as Lightning
  for (const e of MW_BESTIARY_ENTRIES) {
    assert.equal(e.spells.includes(0x3c), false, `${e.name} must not carry 0x3c Balyna's Antidote`);
  }

  // Verify Daggerfall soulPts scale (0 for beasts/Dwemer constructs, >= 1000 for soul-trappable)
  assert.equal(ENEMY_BASICS[MW_BESTIARY_IDS.PlagueWolf].soulPts, 0);
  assert.equal(ENEMY_BASICS[MW_BESTIARY_IDS.CenturionSpider].soulPts, 0);
  assert.equal(ENEMY_BASICS[MW_BESTIARY_IDS.GoldenSaint].soulPts, 250000);
  assert.equal(ENEMY_BASICS[MW_BESTIARY_IDS.HircineGuile].soulPts, 500000);

  // Verify Sixth House are living humanoids (not Undead) and corpseRegistry classifies all 5 categories
  for (const id of [MW_BESTIARY_IDS.CorprusStalker, MW_BESTIARY_IDS.AshZombie, MW_BESTIARY_IDS.AshGhoul, MW_BESTIARY_IDS.AscendedSleeper]) {
    assert.equal(enemyEntityGroup(id), ENEMY_GROUPS.Humanoid, `Sixth House ${id} is Humanoid`);
    assert.equal(classifyCorpseEntityType(id), 'humanoid');
  }
  assert.equal(classifyCorpseEntityType(MW_BESTIARY_IDS.CenturionSpider), 'construct');
  assert.equal(classifyCorpseEntityType(MW_BESTIARY_IDS.Imperfect), 'construct');
  assert.equal(classifyCorpseEntityType(MW_BESTIARY_IDS.Bonelord), 'undead');
  assert.equal(classifyCorpseEntityType(MW_BESTIARY_IDS.Clannfear), 'daedra');
  assert.equal(classifyCorpseEntityType(MW_BESTIARY_IDS.Kagouti), 'beast');

  const sampleSrc = { width: 1, height: 1, data: new Uint8Array([100, 120, 80, 255]) };
  const tinted = tintSpriteRgba(sampleSrc, { tint: [220, 90, 50], s: 0.7 });
  assert.ok(tinted.data[0] > tinted.data[2], 'tint shifts red above blue');
  assert.equal(tinted.data[3], 255);
});

test('MW Bestiary: settings contract & live toggle gating across spawns', () => {
  const feat = FEATURES.find((f) => f.id === 'dff-mw-bestiary');
  assert.ok(feat, 'feat:dff-mw-bestiary registered in FEATURES');
  assert.deepEqual(checkFeature(feat), []);
  const loc = whereIs('feat:dff-mw-bestiary');
  assert.equal(loc?.tab?.id, 'combat');
  assert.equal(loc?.section?.id, 'enemies');

  setPref('dffMwBestiary', true);
  assert.equal(mwBestiaryOn(), true);
  assert.ok(mwBestiaryMiniDungeonExtras('undead_crypt', 'Temperate', 14).length > 0);
  const modded = mwBestiaryEncounterModifier(new Array(20).fill(0), 4, null);
  assert.ok(Array.isArray(modded) && modded.some((id) => id >= 300 && id <= 328));
  assert.equal(mwBestiaryEncounterModifier(new Array(20).fill(0), 19, null), null, 'underwater table 19 untouched');

  // City-Night tables (20,23,26,29,32,35) and Tamriel Town-Night tables (100+3*i) must remain untouched
  for (const cityIdx of [20, 23, 26, 29, 32, 35, 100, 103, 184]) {
    assert.equal(mwBestiaryEncounterModifier(new Array(20).fill(0), cityIdx, null), null, `town/city table ${cityIdx} untouched`);
  }

  // Hircine's Aspects must not spawn in regular outdoor Bay/Tamriel tables, but DO appear as Lv 18+ Mini-Dungeon leaders
  const hircineIds = new Set([MW_BESTIARY_IDS.HircineStrength, MW_BESTIARY_IDS.HircineSpeed, MW_BESTIARY_IDS.HircineGuile]);
  for (let idx = 20; idx <= 37; idx++) {
    const t = mwBestiaryEncounterModifier(new Array(20).fill(0), idx, null);
    if (t) assert.equal(t.some((id) => hircineIds.has(id)), false, `Hircine aspect must not spawn on Bay table ${idx}`);
  }
  const spiritLeaders = mwBestiaryMiniDungeonExtras('wild_spirits', 'Mountain', 20).filter((e) => e.isLeader);
  assert.ok(spiritLeaders.some((e) => e.mobileType === MW_BESTIARY_IDS.HircineStrength));
  const cultLeaders = mwBestiaryMiniDungeonExtras('rogue_cult', 'Temperate', 20).filter((e) => e.isLeader);
  assert.ok(cultLeaders.some((e) => e.mobileType === MW_BESTIARY_IDS.HircineGuile));

  // Verify encounterTable() applies modifier cleanly when enabled and skips when disabled
  const tEnabled = encounterTable(4, { dungeon: { unknown2: 1, region: 1 } });
  assert.ok(tEnabled.some((id) => id >= 300 && id <= 328));

  setPref('dffMwBestiary', false);
  assert.equal(mwBestiaryOn(), false);
  assert.deepEqual(mwBestiaryMiniDungeonExtras('undead_crypt', 'Temperate', 14), []);
  assert.equal(mwBestiaryEncounterModifier(new Array(20).fill(0), 4, null), null);
  const tDisabled = encounterTable(4, { dungeon: { unknown2: 1, region: 1 } });
  assert.equal(tDisabled.some((id) => id >= 300 && id <= 328), false);

  const hordeOff = buildUndeadHordeRoster(20, { playerLevel: 15, rng: () => 0.1 });
  assert.equal(hordeOff.some((id) => id >= 300), false);

  setPref('dffMwBestiary', true);
  const cryptBp = MINI_DUNGEON_SAMPLE_BLUEPRINTS.find((b) => b.id === 'ancient_crypt');
  assert.ok(cryptBp);
  const md = rollMiniDungeonEncounter(cryptBp, { forcedHostile: true, playerLevel: 15, rng: () => 0.99 });
  assert.equal(md.hostile, true);
  assert.ok(md.roster.every((r) => !/^\d+$/.test(r.name)), 'mini-dungeon roster names must never be raw numbers');
});

test('MW Bestiary: console resolveMobileType & 26-locale completeness', () => {
  assert.deepEqual(resolveMobileType('clannfear'), { id: 300, name: 'Clannfear' });
  assert.deepEqual(resolveMobileType('300'), { id: 300, name: 'Clannfear' });
  assert.deepEqual(resolveMobileType('imperfect'), { id: 321, name: 'Imperfect' });
  assert.deepEqual(resolveMobileType('ascendedsleeper'), { id: 328, name: 'Ascended Sleeper' });

  const localesDir = path.resolve('locales');
  const langs = fs.readdirSync(localesDir).filter((d) => fs.statSync(path.join(localesDir, d)).isDirectory());
  assert.equal(langs.length, 26);
  const required = [
    'features.dffMwBestiary.title',
    'features.dffMwBestiary.note',
    ...MW_BESTIARY_ENTRIES.map((e) => e.localeKey),
  ];
  for (const lang of langs) {
    const csv = fs.readFileSync(path.join(localesDir, lang, 'Port_Strings.csv'), 'utf8');
    const keys = new Set(csv.split(/\r?\n/).filter(Boolean).map((l) => l.split(',')[0]));
    for (const k of required) {
      assert.ok(keys.has(k), `missing ${k} in locales/${lang}/Port_Strings.csv`);
    }
  }
});

test('MW Bestiary: Block 1 regression guards (archive collisions, hasIdle frame bounds, 3D scale)', () => {
  assert.equal(MW_BESTIARY_ARCHIVE_BASE, 38600);
  assert.deepEqual(pseudoArchiveCollisions(), [], 'no pseudo-archive collisions');

  for (const e of MW_BESTIARY_ENTRIES) {
    const frames =
      e.art.srcType === 'arena2' ? ARENA2_MONSTER_FRAMES[e.art.srcArchive] : DEX_ART[e.art.srcArchive]?.frames;
    assert.ok(Array.isArray(frames) && frames.length >= 15, `${e.name} has valid frame table`);
    if (e.basics.hasIdle) {
      assert.ok(frames.length >= 20, `${e.name} hasIdle requires >= 20 records, got ${frames.length}`);
    }
    const atkMax = Math.max(...e.basics.primaryAttackAnimFrames.filter((x) => x >= 0));
    assert.ok(atkMax < frames[5], `${e.name} atkMax=${atkMax} must be < frames[5]=${frames[5]}`);
  }

  for (const id of [MW_BESTIARY_IDS.DwarvenSpectre, MW_BESTIARY_IDS.HircineSpeed, MW_BESTIARY_IDS.Shalk]) {
    assert.equal(ENEMY_BASICS[id].hasIdle, false, `mobile ${id} (15-record archive) must have hasIdle=false`);
  }

  const snowBear = MW_BESTIARY_ENTRIES.find((e) => e.id === MW_BESTIARY_IDS.SnowBear);
  assert.equal(snowBear?.crea.creature[0], 'bm_bear_snow_unique');
  assert.ok((snowBear?.crea.scale ?? 1) > 1, 'Snow Bear 3D scale multiplier > 1');

  const corprus = MW_BESTIARY_ENTRIES.find((e) => e.id === MW_BESTIARY_IDS.CorprusStalker);
  assert.equal(corprus?.crea.scale, 1.5);
});
