// @ts-check
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  createLivingSceneHost,
  buildLivingSiteBlueprint,
  LIVING_SITE_KINDS,
  SITE_KEEP_DISTANCE_M,
} from '../../src/systems/living/livingWorldSpawner.js';
import {
  LivingTamrielConfig,
  PRESENCE,
  LIVING_ENCOUNTER_SCALE,
  resetLivingConfig,
} from '../../src/systems/living/livingConfig.js';
import { restoreLivingSaveData } from '../../src/systems/living/livingDirector.js';
import { setRegionCrisis, CRISIS_TYPE, CRISIS_PHASE } from '../../src/systems/living/regionState.js';
import { acceptRegionalCrisisContract, getActiveCrisisContract } from '../../src/systems/living/crisisPresenter.js';
import { SKILLS } from '../../src/systems/skills.js';
import { UNDEAD_HORDE_EVENT_ID } from '../../src/systems/living/undeadHorde.js';
import { ActionTextBox } from '../../src/ui/actionText.js';
import { clearSettlementProsperity, getSettlementProsperityDelta } from '../../src/systems/living/settlementProsperity.js';

function makePlayer(overrides = {}) {
  return {
    level: 10,
    goldPieces: 500,
    health: 100,
    maxHealth: 100,
    fatigue: 200,
    maxFatigue: 200,
    skills: {
      [SKILLS.Etiquette]: 80,
      [SKILLS.Streetwise]: 80,
      [SKILLS.Restoration]: 80,
      [SKILLS.Mysticism]: 80,
      [SKILLS.Thaumaturgy]: 80,
    },
    stats: { Personality: 75, Willpower: 75, Intelligence: 75, Agility: 75, Luck: 75 },
    legalRep: {},
    regionalReputations: {},
    sGroupReputations: new Array(11).fill(0),
    regionConditions: { 17: { flags: 0, values: new Uint8Array(26) } },
    factionRep: null,
    items: [],
    guildMemberships: { 9: { rank: 1, reputation: 0 } },
    ...overrides,
  };
}

function makeHostHarness({
  player,
  inLocationRect = true,
  regionIndex = 17,
  noticeDelayS = 0.75,
  noticeGuardMs = 400,
  rng = () => 0.5,
  spawnNavalSquadron = null,
} = {}) {
  const spawned = [];
  const says = [];
  const notices = [];
  const choices = [];
  let feet = [0, 0, 0];

  const host = createLivingSceneHost({
    ready: () => true,
    feet: () => feet,
    setFeet: (f) => { feet = f; },
    heightAt: () => 0,
    regionIndex: () => regionIndex,
    locationRecord: () => ({ name: 'Daggerfall', mapTableData: { mapId: 9001 } }),
    inLocationRect: () => inLocationRect,
    onRoad: () => true,
    clock: () => 1000,
    playerEntity: () => player,
    spawn: async (_mob, pos, opts = {}) => {
      const rec = {
        dead: false,
        feet: pos,
        allied: Boolean(opts.allied),
        shipmate: Boolean(opts.allied),
        entity: { team: opts.team || 'Neutral', mobileTeam: opts.team || 'Neutral', items: [] },
        ai: { isHostile: false, detected: false, target: null },
      };
      spawned.push(rec);
      return rec;
    },
    inPool: (r) => !r.dead && spawned.includes(r),
    remove: (r) => { r.dead = true; },
    say: (msg) => says.push(msg),
    openChoice: (spec) => choices.push(spec),
    showNotice: (rows, opts) => notices.push({ rows, opts }),
    playSound: () => {},
    myId: () => 'player',
    spawnNavalSquadron: spawnNavalSquadron || (() => ({
      lawShips: [{ ship: { target: null, mode: null, damage: { state: 'afloat' } } }],
      pirateShips: [{ ship: { target: null, mode: null, damage: { state: 'afloat' } } }],
    })),
    noticeDelayS,
    noticeGuardMs,
    rng,
  });

  return {
    host,
    spawned,
    says,
    notices,
    choices,
    setFeet: (next) => { feet = next; },
  };
}

test('URBAN_SKIRMISH: combat choice defers gold/rep/prosperity until victory & triggers delayed pausing notice', async () => {
  restoreLivingSaveData(null);
  resetLivingConfig();
  clearSettlementProsperity();
  LivingTamrielConfig.urban = PRESENCE.HIGH;
  LivingTamrielConfig.encounterScale = LIVING_ENCOUNTER_SCALE.LOW;
  setRegionCrisis(17, CRISIS_TYPE.WAR, CRISIS_PHASE.MID);

  const player = makePlayer({ goldPieces: 500 });
  const h = makeHostHarness({ player, inLocationRect: true, noticeDelayS: 0.75 });

  const bp = buildLivingSiteBlueprint({
    kind: LIVING_SITE_KINDS.URBAN_SKIRMISH,
    centerX: 4,
    centerZ: 0,
    heightAt: () => 0,
    regionIndex: 17,
    locationType: 0,
    playerEntity: player,
    forcedEventId: 'EVT_WAR_INTERPROVINCIAL',
    rng: () => 0.3,
  });
  const site = h.host.standBlueprint(bp);
  await Promise.resolve();
  await Promise.resolve();

  h.host.frame(1.1);
  assert.equal(h.choices.length, 1);

  // Pick Option 1 (Defenders): 200g, +7 repF1, +1 prosperity
  h.choices[0].options[0].action();

  assert.equal(player.goldPieces, 500, 'Gold must NOT be awarded at choice time');
  assert.equal(player.legalRep[17] ?? 0, 0, 'Legal rep must NOT be awarded at choice time');
  assert.equal(getSettlementProsperityDelta(9001), 0, 'Prosperity must NOT shift at choice time');
  assert.equal(h.notices.length, 0, 'Pausing notice must NOT open before combat ends');
  assert.ok(h.says.some((s) => /victory|побед|разрешения/i.test(s)), 'Choice must promise reward upon victory');

  // Ally death must NOT close the battle early!
  for (const g of h.spawned.filter((f) => f.livingRole === 'skirmish_guard')) {
    g.dead = true;
  }
  h.host.frame(1.1);
  assert.equal(site.orderRestored ?? false, false, 'Ally death must not end event prematurely');
  assert.equal(player.goldPieces, 500);

  // Defeat all rebels -> rewards applied immediately, notice delayed by 0.75s
  for (const r of h.spawned.filter((f) => f.livingRole === 'skirmish_rebel')) {
    r.dead = true;
  }
  h.host.frame(1.1);
  assert.equal(site.orderRestored, true);
  assert.equal(player.goldPieces, 700, 'Gold awarded upon victory');
  assert.equal(player.legalRep[17], 7, 'Legal rep awarded upon victory');
  assert.equal(getSettlementProsperityDelta(9001), 1, 'Prosperity shifted upon victory');
  assert.equal(h.notices.length, 0, 'Notice waits for 0.75s exhale delay');

  // While modal open (dt=0), notice waits; once dt >= 0.75s passes on HUD, notice fires with 400ms guard
  h.host.frame(0);
  assert.equal(h.notices.length, 0);
  h.host.frame(0.8);
  assert.equal(h.notices.length, 1);
  assert.equal(h.notices[0].opts.minDisplayMs, 400);
  assert.ok(h.notices[0].rows.some((r) => /200/.test(r)), 'Notice lists gold reward');

  h.host.clear();
  setRegionCrisis(17, CRISIS_TYPE.PEACE, CRISIS_PHASE.NONE);
  resetLivingConfig();
});

test('URBAN_SKIRMISH: peaceful choice opens single immediate pausing notice without double ChoiceWindow', async () => {
  restoreLivingSaveData(null);
  resetLivingConfig();
  LivingTamrielConfig.urban = PRESENCE.HIGH;
  LivingTamrielConfig.encounterScale = LIVING_ENCOUNTER_SCALE.LOW;
  setRegionCrisis(17, CRISIS_TYPE.WAR, CRISIS_PHASE.MID);

  const player = makePlayer({ goldPieces: 500 });
  const h = makeHostHarness({ player, inLocationRect: true, rng: () => 0.5 });

  const bp = buildLivingSiteBlueprint({
    kind: LIVING_SITE_KINDS.URBAN_SKIRMISH,
    centerX: 4,
    centerZ: 0,
    heightAt: () => 0,
    regionIndex: 17,
    locationType: 0,
    playerEntity: player,
    forcedEventId: 'EVT_WAR_INTERPROVINCIAL',
    rng: () => 0.5,
  });
  h.host.standBlueprint(bp);
  await Promise.resolve();
  await Promise.resolve();

  h.host.frame(1.1);
  h.says.length = 0;
  // Option 4: Etiquette truce (peace)
  h.choices[0].options[3].action();
  assert.equal(h.says.length, 0, 'Peaceful resolution must not call deps.say so ChoiceWindow closes cleanly');

  await new Promise((r) => setTimeout(r, 10));
  assert.equal(h.notices.length, 1, 'Peaceful resolution opens one pausing notice');
  assert.ok((player.legalRep[17] ?? 0) > 0, 'Peaceful resolution grants rep');

  h.host.clear();
  setRegionCrisis(17, CRISIS_TYPE.PEACE, CRISIS_PHASE.NONE);
  resetLivingConfig();
});

test('URBAN_SKIRMISH: walking away past SITE_KEEP_DISTANCE_M forfeits pending reward & emits abandoned toast', async () => {
  restoreLivingSaveData(null);
  resetLivingConfig();
  LivingTamrielConfig.urban = PRESENCE.HIGH;
  LivingTamrielConfig.encounterScale = LIVING_ENCOUNTER_SCALE.LOW;
  setRegionCrisis(17, CRISIS_TYPE.WAR, CRISIS_PHASE.MID);

  const player = makePlayer({ goldPieces: 500 });
  const h = makeHostHarness({ player, inLocationRect: true });

  const bp = buildLivingSiteBlueprint({
    kind: LIVING_SITE_KINDS.URBAN_SKIRMISH,
    centerX: 4,
    centerZ: 0,
    heightAt: () => 0,
    regionIndex: 17,
    locationType: 0,
    playerEntity: player,
    forcedEventId: 'EVT_WAR_INTERPROVINCIAL',
    rng: () => 0.3,
  });
  h.host.standBlueprint(bp);
  await Promise.resolve();
  await Promise.resolve();

  h.host.frame(1.1);
  h.choices[0].options[0].action();
  h.says.length = 0;

  h.setFeet([SITE_KEEP_DISTANCE_M + 50, 0, 0]);
  h.host.frame(1.1);

  assert.equal(player.goldPieces, 500, 'Abandoned event grants no gold');
  assert.equal(player.legalRep[17] ?? 0, 0, 'Abandoned event grants no rep');
  assert.equal(h.notices.length, 0, 'Abandoned event shows no victory modal');
  assert.ok(h.says.some((s) => /lost|утрачена|unfinished/i.test(s)), 'Emits abandoned toast');

  h.host.clear();
  setRegionCrisis(17, CRISIS_TYPE.PEACE, CRISIS_PHASE.NONE);
  resetLivingConfig();
});

test('URBAN_SKIRMISH: active CrisisContract merges into a single completion notice', async () => {
  restoreLivingSaveData(null);
  resetLivingConfig();
  LivingTamrielConfig.urban = PRESENCE.HIGH;
  LivingTamrielConfig.encounterScale = LIVING_ENCOUNTER_SCALE.LOW;
  setRegionCrisis(17, CRISIS_TYPE.WAR, CRISIS_PHASE.MID);

  const player = makePlayer({ goldPieces: 100 });
  const contract = acceptRegionalCrisisContract(17, player.level, 1000);
  assert.ok(contract);

  const h = makeHostHarness({ player, inLocationRect: true, noticeDelayS: 0 });
  const bp = buildLivingSiteBlueprint({
    kind: LIVING_SITE_KINDS.URBAN_SKIRMISH,
    centerX: 4,
    centerZ: 0,
    heightAt: () => 0,
    regionIndex: 17,
    locationType: 0,
    playerEntity: player,
    forcedEventId: 'EVT_WAR_INTERPROVINCIAL',
    rng: () => 0.3,
  });
  h.host.standBlueprint(bp);
  await Promise.resolve();
  await Promise.resolve();

  h.host.frame(1.1);
  h.choices[0].options[0].action();
  for (const r of h.spawned.filter((f) => f.livingRole === 'skirmish_rebel')) {
    r.dead = true;
  }
  h.host.frame(1.1);

  assert.equal(getActiveCrisisContract(17), null, 'Crisis contract completed');
  assert.equal(player.goldPieces, 100 + 200 + contract.rewardGold, 'Both event gold and contract gold awarded');
  assert.equal(h.notices.length, 1, 'Combined into ONE pausing notice');

  h.host.clear();
  setRegionCrisis(17, CRISIS_TYPE.PEACE, CRISIS_PHASE.NONE);
  resetLivingConfig();
});

test('UNDEAD_HORDE: wilderness Option 2 defers rep until Necromancer falls (no double rep)', async () => {
  restoreLivingSaveData(null);
  resetLivingConfig();
  LivingTamrielConfig.wilderness = PRESENCE.HIGH;
  LivingTamrielConfig.encounterScale = LIVING_ENCOUNTER_SCALE.LOW;

  const player = makePlayer({ goldPieces: 200 });
  const h = makeHostHarness({ player, inLocationRect: false, noticeDelayS: 0, rng: () => 0.5 });

  const bp = buildLivingSiteBlueprint({
    kind: LIVING_SITE_KINDS.UNDEAD_HORDE,
    centerX: 4,
    centerZ: 0,
    heightAt: () => 0,
    regionIndex: 17,
    playerEntity: player,
    rng: () => 0.5,
  });
  const site = h.host.standBlueprint(bp);
  await Promise.resolve();
  await Promise.resolve();

  h.host.frame(1.1);
  // Option 2: shatter obelisk & duel Necromancer
  h.choices[0].options[1].action();
  assert.equal(player.legalRep[17] ?? 0, 0, 'No rep awarded before Necromancer duel');
  assert.equal(player.goldPieces, 200, 'No gold awarded before Necromancer duel');

  // Kill Necromancer
  site.necromancerFoe.dead = true;
  for (const f of site.foes) f.dead = true;
  h.host.frame(1.1);

  assert.equal(player.legalRep[17], 8, 'Rep awarded once with Triumph bonus (+5 + 3 = +8, not +13)');
  assert.ok(player.goldPieces > 200, 'Horde gold awarded upon victory');
  assert.equal(h.notices.length, 1, 'Pausing notice shown on victory');

  h.host.clear();
  resetLivingConfig();
});

test('WAR_SKIRMISH: victory shows pausing notice and Pacify shows immediate pausing notice', async () => {
  restoreLivingSaveData(null);
  resetLivingConfig();
  const player = makePlayer({ goldPieces: 100 });
  const warDesc = {
    id: 'war_17',
    regIdx: 17,
    regionName: 'Daggerfall',
    sideAName: 'Crown',
    sideBName: 'Rebels',
    warKind: 'mundane',
    playerStance: null,
    pacifiedCount: 0,
  };

  const h = makeHostHarness({ player, inLocationRect: false, noticeDelayS: 0, rng: () => 0.5 });
  const bp = buildLivingSiteBlueprint({
    kind: LIVING_SITE_KINDS.WAR_SKIRMISH,
    centerX: 4,
    centerZ: 0,
    heightAt: () => 0,
    regionIndex: 17,
    playerEntity: player,
    warDesc,
    rng: () => 0.5,
  });
  h.host.standBlueprint(bp);
  await Promise.resolve();
  await Promise.resolve();

  h.host.frame(1.1);
  assert.equal(h.choices.length, 1);
  h.choices[0].options[0].action(); // Join Side A
  assert.equal(player.goldPieces, 100, 'No gold before battle');

  for (const r of h.spawned.filter((f) => f.livingRole === 'skirmish_rebel')) {
    r.dead = true;
  }
  h.host.frame(1.1);
  assert.equal(player.goldPieces, 250, '150g awarded on victory');
  assert.equal(h.notices.length, 1, 'Pausing notice shown on war skirmish victory');

  h.host.clear();
  resetLivingConfig();
});

test('NAVAL_SQUADRON: struck/sunk ships trigger deferred rep + pausing notice; Neutral gives 0 gold', async () => {
  restoreLivingSaveData(null);
  resetLivingConfig();
  const player = makePlayer({ goldPieces: 300 });
  const h = makeHostHarness({ player, inLocationRect: false, noticeDelayS: 0 });

  const bp1 = buildLivingSiteBlueprint({
    kind: LIVING_SITE_KINDS.NAVAL_SQUADRON,
    centerX: 0,
    centerZ: 0,
    heightAt: () => 0,
    regionIndex: 17,
    playerEntity: player,
    rng: () => 0.5,
  });
  const site1 = h.host.standBlueprint(bp1);
  await Promise.resolve();
  h.host.frame(1.1);
  h.choices[0].options[0].action(); // LAW
  assert.equal(player.legalRep[17] ?? 0, 0, 'Naval rep deferred until victory');

  // Pirate ship strikes colours -> victory!
  site1.navalSquadron.pirateShips[0].ship.damage.state = 'struck';
  for (const f of site1.foes.filter((x) => x.livingRole === 'naval_pirate')) f.dead = true;
  h.host.frame(1.1);
  assert.equal(player.legalRep[17], 5, 'Naval victory awards +5 rep');
  assert.equal(h.notices.length, 1, 'Naval victory shows pausing notice');

  // Neutral choice gives 0 gold
  const bp2 = buildLivingSiteBlueprint({
    kind: LIVING_SITE_KINDS.NAVAL_SQUADRON,
    centerX: 0,
    centerZ: 0,
    heightAt: () => 0,
    regionIndex: 17,
    playerEntity: player,
    rng: () => 0.5,
  });
  h.host.standBlueprint(bp2);
  await Promise.resolve();
  h.host.frame(1.1);
  h.choices[1].options[2].action(); // NEUTRAL
  assert.equal(player.goldPieces, 300, 'Naval Neutral gives 0 salvage gold');

  h.host.clear();
  resetLivingConfig();
});

test('ActionTextBox: minDisplayMs blocks premature accidental click/key dismiss and allows dismiss after guard', async () => {
  const guarded = new ActionTextBox(['Victory!'], { minDisplayMs: 120 });
  guarded.click();
  assert.equal(guarded.done, false, 'Immediate click must not dismiss guarded box');
  guarded.input();
  assert.equal(guarded.done, false, 'Immediate key input must not dismiss guarded box');

  await new Promise((r) => setTimeout(r, 150));
  guarded.click();
  assert.equal(guarded.done, true, 'Click after minDisplayMs dismisses box');

  const unguarded = new ActionTextBox(['Normal']);
  unguarded.click();
  assert.equal(unguarded.done, true, 'Default ActionTextBox (minDisplayMs=0) dismisses immediately');
});

test('BANDIT_HOLDUP: fighting and clearing gang awards +2 rep and pausing notice', async () => {
  restoreLivingSaveData(null);
  resetLivingConfig();
  const player = makePlayer({ goldPieces: 200 });
  const h = makeHostHarness({ player, inLocationRect: false, noticeDelayS: 0 });

  const bp = buildLivingSiteBlueprint({
    kind: LIVING_SITE_KINDS.BANDIT_HOLDUP,
    centerX: 0,
    centerZ: 0,
    heightAt: () => 0,
    regionIndex: 17,
    playerEntity: player,
    nowMinutes: 1000,
    onRoad: true,
    inTown: false,
    rng: () => 0.5,
  });
  const site = h.host.standBlueprint(bp);
  await Promise.resolve();
  await Promise.resolve();

  h.host.frame(1.1);
  assert.equal(h.choices.length, 1);
  // Option 2: Draw steel and fight
  h.choices[0].options[1].action();
  assert.equal(player.legalRep[17] ?? 0, 0, 'Holdup rep not awarded before fight ends');
  assert.ok(h.says.some((s) => /victory|побед|разрешения/i.test(s)), 'Holdup fight promises reward on victory');

  for (const f of site.foes) f.dead = true;
  h.host.frame(1.1);
  assert.equal(player.legalRep[17], 2, 'Holdup victory awards +2 regional rep');
  assert.equal(h.notices.length, 1, 'Holdup victory shows pausing notice');

  h.host.clear();
  resetLivingConfig();
});

test('NEMESIS_AMBUSH: defeating nemesis_leader awards bounty and pausing notice', async () => {
  restoreLivingSaveData(null);
  resetLivingConfig();
  const player = makePlayer({ goldPieces: 100 });
  const h = makeHostHarness({ player, inLocationRect: false, noticeDelayS: 0 });

  const bp = buildLivingSiteBlueprint({
    kind: LIVING_SITE_KINDS.NEMESIS_AMBUSH,
    centerX: 4,
    centerZ: 0,
    heightAt: () => 0,
    regionIndex: 17,
    playerEntity: player,
    nowMinutes: 1000,
    rng: () => 0.5,
  });
  const site = h.host.standBlueprint(bp);
  await Promise.resolve();
  await Promise.resolve();

  h.host.frame(1.1);
  assert.equal(h.choices.length, 1);
  // Option 4: Fight
  h.choices[0].options[3].action();
  assert.equal(player.goldPieces, 100, 'Nemesis bounty deferred until leader defeated');

  for (const f of site.foes) {
    if (f.livingRole === 'nemesis_leader') f.dead = true;
  }
  h.host.frame(1.1);
  assert.ok(player.goldPieces > 100, 'Nemesis bounty awarded upon leader death');
  assert.equal(h.notices.length, 1, 'Nemesis victory shows pausing notice');

  h.host.clear();
  resetLivingConfig();
});

test('BANDIT_CAMP: clearing camp with active CrisisContract awards gold/rep and pausing notice', async () => {
  restoreLivingSaveData(null);
  resetLivingConfig();
  setRegionCrisis(17, CRISIS_TYPE.WAR, CRISIS_PHASE.MID);
  const player = makePlayer({ goldPieces: 50 });
  const contract = acceptRegionalCrisisContract(17, player.level, 1000);
  assert.ok(contract);

  const h = makeHostHarness({ player, inLocationRect: false, noticeDelayS: 0 });
  const bp = buildLivingSiteBlueprint({
    kind: LIVING_SITE_KINDS.BANDIT_CAMP,
    centerX: 20,
    centerZ: 0,
    heightAt: () => 0,
    regionIndex: 17,
    playerEntity: player,
    nowMinutes: 1000,
    rng: () => 0.5,
  });
  const site = h.host.standBlueprint(bp);
  await Promise.resolve();
  await Promise.resolve();

  for (const f of site.foes) f.dead = true;
  h.host.frame(1.1);

  assert.equal(getActiveCrisisContract(17), null, 'Bandit camp completes active CrisisContract');
  assert.equal(player.goldPieces, 50 + contract.rewardGold, 'Contract gold awarded');
  assert.equal(h.notices.length, 1, 'Bandit camp contract completion shows pausing notice');

  h.host.clear();
  setRegionCrisis(17, CRISIS_TYPE.PEACE, CRISIS_PHASE.NONE);
  resetLivingConfig();
});
