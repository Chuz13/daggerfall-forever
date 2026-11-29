import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  BANDIT_HOLDUP_COOLDOWN_MINUTES,
  BANDIT_HOLDUP_MAGIC_COST,
  HOLDUP_CONTEXT,
  HOLDUP_OUTCOME,
  computeBanditHoldupCounts,
  shouldTriggerBanditHoldup,
  buildBanditHoldupLeaderSpec,
  buildBanditHoldupRoster,
  buildBanditLeaderLoot,
  stripPlayerForHoldupSurrender,
  computeHoldupBribeGold,
  pickHoldupDynamicOption,
  resolveHoldupSurrender,
  resolveHoldupFight,
  resolveHoldupStreetwise,
  resolveHoldupIntimidate,
  resolveHoldupBribe,
  resolveHoldupDuel,
  resolveHoldupMagic,
  resolveHoldupEscape,
  evaluateHoldupUnderworldRecognition,
  resolveHoldupKinPeace,
  resolveHoldupKinBetray,
  BANDIT_HOLDUP_BETRAYAL_REP_PENALTY,
} from '../../../src/systems/living/banditHoldup.js';
import {
  LIVING_ENCOUNTER_SCALE,
  PRESENCE,
  resetLivingConfig,
} from '../../../src/systems/living/livingConfig.js';
import {
  getLastBanditHoldupMinute,
  setLastBanditHoldupMinute,
  getLivingSaveData,
  restoreLivingSaveData,
} from '../../../src/systems/living/livingDirector.js';
import { grantRoadIntelBuff } from '../../../src/systems/living/travelDirector.js';
import {
  LIVING_SITE_KINDS,
  buildLivingSiteBlueprint,
  createLivingSceneHost,
  executeLivingConsoleCommand,
} from '../../../src/systems/living/livingWorldSpawner.js';
import { SKILLS } from '../../../src/systems/skills.js';
import { equipTableOf, EQUIP_SLOTS } from '../../../src/systems/equip.js';
import { SOCIAL_GROUPS } from '../../../src/formats/factionFile.js';
import { THE_THIEVES_GUILD, THE_DARK_BROTHERHOOD } from '../../../src/systems/faction/factionRep.js';
import { BAG_TEMPLATE } from '../../../src/net/bagLaw.js';

function makePlayer(overrides = {}) {
  const skills = new Array(35).fill(30);
  const skillUses = new Array(35).fill(0);
  const player = {
    level: 5,
    goldPieces: 500,
    health: 100,
    currentHealth: 100,
    maxHealth: 100,
    fatigue: 100,
    maxFatigue: 100,
    magicka: 60,
    maxMagicka: 60,
    stats: {
      Strength: 55,
      Intelligence: 55,
      Willpower: 55,
      Agility: 55,
      Endurance: 55,
      Personality: 55,
      Speed: 55,
      Luck: 50,
    },
    skills,
    skillUses,
    items: [],
    legalRep: {},
    regionalReputations: {},
    sGroupReputations: new Array(11).fill(0),
    ...overrides,
  };
  return player;
}

describe('Bandit Holdup (Living Tamriel)', () => {
  beforeEach(() => {
    resetLivingConfig();
    setLastBanditHoldupMinute(-999999);
  });

  it('scales gang size 5/10/20 outdoors and 5/10/14 in towns', () => {
    assert.deepEqual(
      computeBanditHoldupCounts({ scale: LIVING_ENCOUNTER_SCALE.LOW, inTown: false }),
      { scale: 1, total: 5, leaderCount: 1, subordinateCount: 4 },
    );
    assert.deepEqual(
      computeBanditHoldupCounts({ scale: LIVING_ENCOUNTER_SCALE.MID, inTown: false }),
      { scale: 2, total: 10, leaderCount: 1, subordinateCount: 9 },
    );
    assert.deepEqual(
      computeBanditHoldupCounts({ scale: LIVING_ENCOUNTER_SCALE.HIGH, inTown: false }),
      { scale: 4, total: 20, leaderCount: 1, subordinateCount: 19 },
    );
    assert.deepEqual(
      computeBanditHoldupCounts({ scale: LIVING_ENCOUNTER_SCALE.HIGH, inTown: true }),
      { scale: 4, total: 14, leaderCount: 1, subordinateCount: 13 },
    );
  });

  it('enforces day/night, road/wilderness, town, afloat, cooldown, Road Intel, and 71-region parity', () => {
    // Town daytime: blocked
    assert.equal(
      shouldTriggerBanditHoldup({
        nowMinutes: 2000,
        inTown: true,
        isNight: false,
        rng: () => 0.01,
      }).trigger,
      false,
    );

    // Town night: triggers
    const townNight = shouldTriggerBanditHoldup({
      nowMinutes: 2000,
      inTown: true,
      isNight: true,
      regionIndex: 55, // outer Tamriel parity
      rng: () => 0.01,
    });
    assert.equal(townNight.trigger, true);
    assert.equal(townNight.context, HOLDUP_CONTEXT.TOWN_NIGHT);

    // Off-road daytime: blocked
    assert.equal(
      shouldTriggerBanditHoldup({
        nowMinutes: 2000,
        inTown: false,
        onRoad: false,
        isNight: false,
        rng: () => 0.01,
      }).trigger,
      false,
    );

    // Off-road night: allowed (small chance)
    const wildNight = shouldTriggerBanditHoldup({
      nowMinutes: 2000,
      inTown: false,
      onRoad: false,
      isNight: true,
      rng: () => 0.01,
    });
    assert.equal(wildNight.trigger, true);
    assert.equal(wildNight.context, HOLDUP_CONTEXT.WILD_NIGHT);

    // Road night > Road day probability
    const roadDay = shouldTriggerBanditHoldup({
      nowMinutes: 2000,
      onRoad: true,
      isNight: false,
      regionIndex: 17, // Iliac Bay
      rng: () => 0.99,
    });
    const roadNight = shouldTriggerBanditHoldup({
      nowMinutes: 2000,
      onRoad: true,
      isNight: true,
      regionIndex: 55, // Outer Tamriel
      rng: () => 0.99,
    });
    assert.ok(roadNight.chance > roadDay.chance);

    // Afloat: blocked
    assert.equal(
      shouldTriggerBanditHoldup({
        nowMinutes: 2000,
        onRoad: true,
        isNight: true,
        isAfloat: true,
        rng: () => 0.01,
      }).trigger,
      false,
    );

    // Cooldown enforced
    assert.equal(
      shouldTriggerBanditHoldup({
        nowMinutes: 2000,
        lastHoldupMinute: 2000 - (BANDIT_HOLDUP_COOLDOWN_MINUTES - 10),
        onRoad: true,
        isNight: true,
        rng: () => 0.01,
      }).trigger,
      false,
    );

    // Road Intel halves outdoor chance
    grantRoadIntelBuff(17, 2000, 1440);
    const roadNightIntel = shouldTriggerBanditHoldup({
      nowMinutes: 2000,
      onRoad: true,
      isNight: true,
      regionIndex: 17,
      rng: () => 0.99,
    });
    assert.ok(roadNightIntel.chance < roadNight.chance * 0.6);
  });

  it('persists holdup cooldown in livingDirector save data', () => {
    setLastBanditHoldupMinute(12345);
    assert.equal(getLastBanditHoldupMinute(), 12345);
    const snap = getLivingSaveData();
    setLastBanditHoldupMinute(-999999);
    restoreLivingSaveData(snap);
    assert.equal(getLastBanditHoldupMinute(), 12345);
  });

  it('builds elite miniboss leader, tactical roster, and canonical loot', () => {
    const lowLeader = buildBanditHoldupLeaderSpec({ playerLevel: 3, inTown: false, rng: () => 0.2 });
    assert.equal(lowLeader.eliteFoe, true);
    assert.equal(lowLeader.forcedBossTraits.length, 1);
    assert.ok(lowLeader.hpMult >= 1.75);

    const highLeader = buildBanditHoldupLeaderSpec({ playerLevel: 12, inTown: true, rng: () => 0.3 });
    assert.equal(highLeader.forcedBossTraits.length, 2);
    assert.equal(highLeader.titleKind, 'alleyBoss');

    const roster = buildBanditHoldupRoster({ subordinateCount: 4, playerLevel: 5, inTown: true });
    assert.equal(roster.length, 4);

    const loot = buildBanditLeaderLoot({ playerLevel: 5, scale: 2, rng: () => 0.5 });
    assert.ok(loot.length >= 1);
    assert.ok(loot[0].stackCount > 0);
  });

  it('strips all gold and worn gear on surrender while preserving quest items, Materials Bag, and backpack items', () => {
    const player = makePlayer({ goldPieces: 777 });
    const sword = { uid: 1, name: 'Steel Longsword', group: 'Weapons', equipSlot: EQUIP_SLOTS.RightHand };
    const cuirass = { uid: 2, name: 'Iron Cuirass', group: 'Armor', equipSlot: EQUIP_SLOTS.ChestArmor };
    const questRing = { uid: 3, name: 'Royal Signet', group: 'Jewellery', isQuestItem: true, equipSlot: EQUIP_SLOTS.Ring0 };
    const bag = { uid: 4, name: 'Your Materials Bag', group: 'UselessItems2', templateIndex: BAG_TEMPLATE };
    const backpackPotion = { uid: 5, name: 'Potion of Healing', group: 'Potions' };
    const torch = { uid: 6, name: 'Torch', group: 'LightSources', equipSlot: EQUIP_SLOTS.LeftHand };

    player.items = [sword, cuirass, questRing, bag, backpackPotion, torch];
    player.lightSource = torch;
    const slots = equipTableOf(player);
    slots[EQUIP_SLOTS.RightHand] = sword;
    slots[EQUIP_SLOTS.ChestArmor] = cuirass;
    slots[EQUIP_SLOTS.Ring0] = questRing;
    slots[EQUIP_SLOTS.LeftHand] = torch;

    const res = stripPlayerForHoldupSurrender(player);
    assert.equal(res.outcome, HOLDUP_OUTCOME.SURRENDERED_STRIPPED);
    assert.equal(res.goldTaken, 777);
    assert.equal(res.itemsStripped, 3);
    assert.equal(player.goldPieces, 0);
    assert.equal(player.lightSource, null);
    assert.equal(slots[EQUIP_SLOTS.RightHand], null);
    assert.equal(slots[EQUIP_SLOTS.ChestArmor], null);
    assert.equal(slots[EQUIP_SLOTS.LeftHand], null);
    // Preserved: questRing, bag, backpackPotion
    assert.equal(slots[EQUIP_SLOTS.Ring0], questRing);
    assert.ok(player.items.includes(questRing));
    assert.ok(player.items.includes(bag));
    assert.ok(player.items.includes(backpackPotion));
    assert.ok(!player.items.includes(sword));
    assert.ok(!player.items.includes(cuirass));

    // Second surrender while naked and penniless -> pauper beaten
    const pauperRes = resolveHoldupSurrender({ playerEntity: player });
    assert.equal(pauperRes.outcome, HOLDUP_OUTCOME.SURRENDERED_PAUPER_BEATEN);
    assert.ok(pauperRes.hpLost > 0);
    assert.ok(pauperRes.fatigueLost > 0);
    assert.ok(player.health >= 1);
    assert.ok(player.fatigue >= 1);
  });

  it('resolves Streetwise, Intimidate, Bribe, Duel, Magic, and Escape across success degrees', () => {
    const leader = { name: 'Vorn', level: 4, titleKind: 'highwayCaptain' };

    // Streetwise Triumph
    const pStreet = makePlayer();
    pStreet.skills[SKILLS.Streetwise] = 85;
    pStreet.stats.Personality = 80;
    const stTriumph = resolveHoldupStreetwise({ playerEntity: pStreet, leader, regionIndex: 17, rng: () => 0.9 });
    assert.equal(stTriumph.outcome, HOLDUP_OUTCOME.PEACE_REWARDED);
    assert.ok(stTriumph.goldDelta > 0);
    assert.ok(pStreet.goldPieces > 500);

    // Streetwise Crit Fail
    const pStreetLow = makePlayer();
    pStreetLow.skills[SKILLS.Streetwise] = 5;
    pStreetLow.stats.Personality = 20;
    const stCrit = resolveHoldupStreetwise({ playerEntity: pStreetLow, leader, regionIndex: 17, rng: () => 0.01 });
    assert.equal(stCrit.outcome, HOLDUP_OUTCOME.FIGHT_ENRAGED);
    assert.equal(stCrit.startHostile, true);

    // Intimidate Partial (half subordinates flee)
    const pIntim = makePlayer({ level: 5 });
    pIntim.skills[SKILLS.LongBlade] = 45;
    pIntim.stats.Strength = 50;
    const intPartial = resolveHoldupIntimidate({ playerEntity: pIntim, leader, regionIndex: 17, rng: () => 0.35 });
    assert.ok(
      [HOLDUP_OUTCOME.FIGHT_REDUCED, HOLDUP_OUTCOME.INTIMIDATED_FLED, HOLDUP_OUTCOME.FIGHT_FULL].includes(intPartial.outcome),
    );

    // Bribe Triumph (half gold + Road Intel)
    const pBribe = makePlayer({ goldPieces: 1000 });
    pBribe.skills[SKILLS.Mercantile] = 90;
    pBribe.stats.Personality = 85;
    const bribeWin = resolveHoldupBribe({ playerEntity: pBribe, leader, regionIndex: 17, nowMinutes: 5000, rng: () => 0.9 });
    assert.equal(bribeWin.outcome, HOLDUP_OUTCOME.BRIBE_TRIUMPH);
    assert.equal(bribeWin.roadIntelHours, 12);
    assert.ok(pBribe.goldPieces < 1000);

    // Duel 1v1
    const pDuel = makePlayer();
    pDuel.skills[SKILLS.Etiquette] = 85;
    pDuel.stats.Personality = 80;
    const duelWin = resolveHoldupDuel({ playerEntity: pDuel, leader, regionIndex: 17, rng: () => 0.9 });
    assert.equal(duelWin.outcome, HOLDUP_OUTCOME.FIGHT_DUEL_1V1);
    assert.equal(duelWin.keepSubordinates, 0);

    // Dynamic option picks Magic for mage, Escape for non-mage
    const pMage = makePlayer({ magicka: 50 });
    pMage.skills[SKILLS.Destruction] = 50;
    assert.equal(pickHoldupDynamicOption(pMage).kind, 'magic');
    const magWin = resolveHoldupMagic({ playerEntity: pMage, leader, regionIndex: 17, rng: () => 0.9 });
    assert.equal(magWin.outcome, HOLDUP_OUTCOME.MAGIC_FLED_LOOT);
    assert.equal(pMage.magicka, 50 - BANDIT_HOLDUP_MAGIC_COST);

    const pRogue = makePlayer({ magicka: 0 });
    pRogue.skills[SKILLS.Stealth] = 80;
    assert.equal(pickHoldupDynamicOption(pRogue).kind, 'escape');
    // STEALTH_INFILTRATION uses (100 - roll), so low rng() = high rollScore
    const escWin = resolveHoldupEscape({ playerEntity: pRogue, leader, regionIndex: 17, rng: () => 0.05 });
    assert.equal(escWin.outcome, HOLDUP_OUTCOME.ESCAPED_PICKPOCKET);
    assert.ok(escWin.goldDelta > 0);

    // Direct Fight
    assert.equal(resolveHoldupFight().startHostile, true);
  });

  it('integrates cleanly with createLivingSceneHost ChoiceWindow and minion removal', async () => {
    const player = makePlayer({ goldPieces: 400 });
    const pool = [];
    const openedChoices = [];
    const said = [];

    const host = createLivingSceneHost({
      feet: () => [0, 0, 0],
      ready: () => true,
      clock: () => 1320, // 22:00 night
      regionIndex: () => 55,
      inLocationRect: () => false,
      onRoad: () => true,
      heightAt: () => 0,
      playerEntity: () => player,
      spawn: async (_type, feet, opts) => {
        const rec = {
          feet: [...feet],
          entity: {
            health: 100,
            currentHealth: 100,
            maxHealth: 100,
            items: [],
          },
          ai: { isHostile: Boolean(opts?.allied === false && opts?.hostile) },
          dead: false,
        };
        pool.push(rec);
        return rec;
      },
      remove: (f) => {
        const idx = pool.indexOf(f);
        if (idx >= 0) pool.splice(idx, 1);
      },
      inPool: (f) => pool.includes(f),
      say: (text) => said.push(text),
      openChoice: (spec) => openedChoices.push(spec),
    });

    const bp = buildLivingSiteBlueprint({
      kind: LIVING_SITE_KINDS.BANDIT_HOLDUP,
      centerX: 4,
      centerZ: 4,
      heightAt: () => 0,
      regionIndex: 55,
      playerEntity: player,
      nowMinutes: 1320,
      onRoad: true,
      inTown: false,
      rng: () => 0.5,
    });
    assert.equal(bp.actors.length, 5);
    host.standBlueprint(bp);
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(pool.length, 5);

    // Step within interaction distance -> opens 7-option ChoiceWindow
    host.frame(1.1);
    assert.equal(openedChoices.length, 1);
    assert.equal(openedChoices[0].options.length, 7);

    // Choose option 1 (Surrender) -> zeroes gold, emits consequence text, releases site
    openedChoices[0].options[0].action();
    assert.equal(player.goldPieces, 0);
    assert.ok(said.length >= 1);
    assert.equal(pool.length, 0);
  });

  it('has complete living.holdup.* keys and matching placeholders across all 26 locales', () => {
    const localesDir = path.resolve('locales');
    const langs = fs.readdirSync(localesDir).sort();
    assert.equal(langs.length, 26);

    const parseCsv = (filePath) => {
      const map = new Map();
      const text = fs.readFileSync(filePath, 'utf8');
      for (const line of text.split(/\r?\n/)) {
        if (!line) continue;
        const comma = line.indexOf(',');
        if (comma < 0) continue;
        const k = line.slice(0, comma).trim();
        let v = line.slice(comma + 1).trim();
        if (v.startsWith('"') && v.endsWith('"')) {
          v = v.slice(1, -1).replace(/""/g, '"');
        }
        map.set(k, v);
      }
      return map;
    };

    const enMap = parseCsv(path.join(localesDir, 'en', 'Port_Strings.csv'));
    const holdupKeys = [...enMap.keys()].filter((k) => k.startsWith('living.holdup.'));
    assert.equal(holdupKeys.length, 56);

    const phOf = (s) => [...s.matchAll(/\{[a-zA-Z0-9_]+\}/g)].map((m) => m[0]).sort().join(',');

    for (const lang of langs) {
      const map = parseCsv(path.join(localesDir, lang, 'Port_Strings.csv'));
      for (const k of holdupKeys) {
        const val = map.get(k);
        assert.ok(val && val.length > 0, `Missing ${k} in ${lang}`);
        assert.equal(phOf(val), phOf(enMap.get(k)), `Placeholder mismatch for ${k} in ${lang}`);
      }
    }
  });

  it('supports /living holdup console subcommands (status, audit, trigger, spawn, kit, clear)', async () => {
    const player = makePlayer({ goldPieces: 100 });
    const stoodList = [];
    const sceneHost = {
      _active: null,
      standBlueprint(bp) {
        this._active = { kind: bp.kind, blueprint: bp, foes: [], hostile: false };
        stoodList.push(bp);
        return this._active;
      },
      getActiveSite() {
        return this._active;
      },
      clearSite() {
        this._active = null;
      },
    };

    const statusOut = executeLivingConsoleCommand(['holdup', 'status'], {
      regionIndex: 17,
      playerFeet: [0, 0, 0],
      heightAt: () => 0,
      playerEntity: player,
      nowMinutes: 1320,
      inLocationRect: false,
      onRoad: true,
      isAfloat: false,
      sceneHost,
    });
    assert.match(statusOut, /\[Living Holdup Status\]/);
    assert.match(statusOut, /ROAD_NIGHT/);

    const auditOut = executeLivingConsoleCommand(['holdup', 'audit'], {
      regionIndex: 55,
      playerEntity: player,
      nowMinutes: 1320,
      sceneHost,
    });
    assert.match(auditOut, /\[Living Holdup Audit\]/);
    assert.match(auditOut, /TOWN_DAY=BLOCKED/);
    assert.match(auditOut, /5\/10\/20/);
    assert.match(auditOut, /5\/10\/14/);

    // Town daytime trigger must be blocked
    const blockedDay = executeLivingConsoleCommand(['holdup', 'trigger', 'force'], {
      regionIndex: 17,
      playerFeet: [0, 0, 0],
      heightAt: () => 0,
      playerEntity: player,
      nowMinutes: 720,
      inLocationRect: true,
      onRoad: false,
      isAfloat: false,
      sceneHost,
    });
    assert.match(blockedDay, /BLOCKED: Towns only allow holdups at night/);

    // Town nighttime trigger force succeeds
    const townOk = executeLivingConsoleCommand(['holdup', 'trigger', 'force'], {
      regionIndex: 17,
      playerFeet: [0, 0, 0],
      heightAt: () => 0,
      playerEntity: player,
      nowMinutes: 1320,
      inLocationRect: true,
      onRoad: false,
      isAfloat: false,
      sceneHost,
    });
    assert.match(townOk, /Spawned TOWN_NIGHT/);
    assert.equal(stoodList.length, 1);

    // Kit command equips canonical weapon & armor, boosts gold >= 500, adds potion
    const kitOut = executeLivingConsoleCommand(['holdup', 'kit'], {
      regionIndex: 17,
      playerEntity: player,
      sceneHost,
    });
    assert.match(kitOut, /QA Kit ready: gold=500g, worn=2/);
    assert.equal(player.goldPieces, 500);
    assert.ok(player.items.length >= 3);

    // Spawn road_night directly
    const spawnOut = executeLivingConsoleCommand(['holdup', 'spawn', 'road_night'], {
      regionIndex: 55,
      playerFeet: [0, 0, 0],
      heightAt: () => 0,
      playerEntity: player,
      nowMinutes: 1320,
      sceneHost,
    });
    assert.match(spawnOut, /Spawned ROAD_NIGHT \(5 brigands/);

    // Clear resets cooldown and active site
    const clearOut = executeLivingConsoleCommand(['holdup', 'clear'], {
      regionIndex: 55,
      playerEntity: player,
      sceneHost,
    });
    assert.match(clearOut, /Cleared active site/);
    assert.equal(sceneHost.getActiveSite(), null);
    assert.equal(getLastBanditHoldupMinute(), -999999);
  });

  it('recognizes Underworld/Thieves Guild kin (20+) & kingpin (95+), excludes Dark Brotherhood, and applies -20 betrayal penalty', async () => {
    const dbOnly = makePlayer({
      factionRep: { dict: new Map([[THE_DARK_BROTHERHOOD, { rep: 100 }], [THE_THIEVES_GUILD, { rep: 0 }]]) },
    });
    assert.equal(evaluateHoldupUnderworldRecognition(dbOnly).tier, 'none');

    const kinPlayer = makePlayer({
      sGroupReputations: Object.assign(new Array(11).fill(0), { [SOCIAL_GROUPS.Underworld]: 25 }),
      factionRep: { dict: new Map([[THE_THIEVES_GUILD, { rep: 30 }]]) },
    });
    const kinRec = evaluateHoldupUnderworldRecognition(kinPlayer, { leaderLevel: 4, scale: 1 });
    assert.equal(kinRec.tier, 'kin');
    assert.equal(kinRec.tributeGold, 0);

    const peaceRes = resolveHoldupKinPeace({ playerEntity: kinPlayer, recognition: kinRec });
    assert.equal(peaceRes.outcome, HOLDUP_OUTCOME.KIN_PARTED);
    assert.equal(peaceRes.releaseSite, true);

    const kingpinPlayer = makePlayer({
      goldPieces: 100,
      sGroupReputations: Object.assign(new Array(11).fill(0), { [SOCIAL_GROUPS.Underworld]: 95 }),
    });
    const kingRec = evaluateHoldupUnderworldRecognition(kingpinPlayer, { leaderLevel: 5, scale: 2 });
    assert.equal(kingRec.tier, 'kingpin');
    assert.ok(kingRec.tributeGold > 0);
    const tribRes = resolveHoldupKinPeace({ playerEntity: kingpinPlayer, recognition: kingRec });
    assert.equal(tribRes.outcome, HOLDUP_OUTCOME.KINGPIN_TRIBUTE);
    assert.equal(kingpinPlayer.goldPieces, 100 + kingRec.tributeGold);

    // ChoiceWindow integration: 2 options when recognized; option 2 attacks and applies -20 rep
    const pool = [];
    const opened = [];
    const host = createLivingSceneHost({
      feet: () => [0, 0, 0],
      ready: () => true,
      clock: () => 1320,
      regionIndex: () => 17,
      inLocationRect: () => false,
      onRoad: () => true,
      heightAt: () => 0,
      playerEntity: () => kinPlayer,
      spawn: async (_t, feet) => {
        const rec = { feet: [...feet], entity: { health: 100, maxHealth: 100, items: [] }, ai: { isHostile: false } };
        pool.push(rec);
        return rec;
      },
      remove: (f) => {
        const i = pool.indexOf(f);
        if (i >= 0) pool.splice(i, 1);
      },
      inPool: (f) => pool.includes(f),
      say: () => {},
      openChoice: (spec) => opened.push(spec),
    });
    const bp = buildLivingSiteBlueprint({
      kind: LIVING_SITE_KINDS.BANDIT_HOLDUP,
      centerX: 2,
      centerZ: 2,
      heightAt: () => 0,
      regionIndex: 17,
      playerEntity: kinPlayer,
      nowMinutes: 1320,
      onRoad: true,
      rng: () => 0.5,
    });
    host.standBlueprint(bp);
    await new Promise((r) => setTimeout(r, 10));
    host.frame(1.1);
    assert.equal(opened[0].options.length, 2);
    opened[0].options[1].action();
    assert.equal(kinPlayer.sGroupReputations[SOCIAL_GROUPS.Underworld], 25 + BANDIT_HOLDUP_BETRAYAL_REP_PENALTY);
    assert.equal(kinPlayer.factionRep.dict.get(THE_THIEVES_GUILD).rep, 30 + BANDIT_HOLDUP_BETRAYAL_REP_PENALTY);
    assert.equal(pool.length, 5);
    assert.equal(pool[0].ai.isHostile, true);
  });
});
