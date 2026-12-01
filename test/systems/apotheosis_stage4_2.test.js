// @ts-check
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  APOTHEOSIS_STAGES,
  CHAMPION_CONVERT_FAITH_COST,
  CHAMPION_EXECUTE_FAITH_GAIN,
  CHAMPION_SPARE_FAITH_GAIN,
  CHAMPION_SPARE_ORDER_FAITH_GAIN,
  ensureApotheosisState,
  selectApotheosisPortfolio,
  ensurePantheonState,
  getRegionInfluence,
  apotheosisChampionParty,
  clearApotheosisChampions,
  DEITY_CHAMPION_PROFILES,
  getChampionHuntCooldownMinutes,
  getChampionHuntAcolyteCount,
  pickHuntingDeity,
  getChampionHuntStatus,
  shouldTriggerChampionHunt,
  markChampionHuntTriggered,
  clearChampionHuntCooldown,
  buildChampionHuntSquad,
  rollChampionExecutionLoot,
  beginApotheosisChampionYield,
  buildChampionJudgmentModel,
  resolveChampionJudgment,
  getAlliedSiegeChampionSpec,
  getCultSiegePreview,
} from '../../src/systems/apotheosis/apotheosisCore.js';
import { setPref } from '../../src/systems/uiPrefs.js';
import { fateColumn, fateKey } from '../../src/ui/revenant/revenantFateView.js';
import { createExteriorFoes } from '../../src/scenes/exteriorFoes.js';
import { SPARING_MS } from '../../src/systems/revenant/revenantFate.js';
import { snapshotPlayer, restorePlayer } from '../../src/systems/save/save.js';
import { _resetForTests as resetOfflineHomes } from '../../src/systems/offlineHomes.js';

function makeAscended(portfolio = 'war', { region = 17, faith = 500, nowMinutes = 20000 } = {}) {
  const ent = {
    isPlayer: true,
    name: 'AurbisAscendant',
    level: 25,
    gender: 'male',
    currentRegionIndex: region,
    goldPieces: 100000,
    health: 250,
    maxHealth: 250,
    currentHealth: 250,
    magicka: 200,
    maxMagicka: 200,
    fatigue: 400,
    maxFatigue: 400,
    items: [],
    activeEffects: [],
    stats: { personality: 60, luck: 55 },
    skills: {},
    apotheosis: {
      ascended: true,
      stage: APOTHEOSIS_STAGES.AWAITING_PORTFOLIO,
      source: 'mantella',
      faith,
      maxFaith: 1000,
      ascendedAtMinutes: nowMinutes - 1440,
      sacrificedArtifacts: [],
    },
  };
  ensureApotheosisState(ent);
  selectApotheosisPortfolio(ent, portfolio, { free: true, nowMinutes });
  ensurePantheonState(ent, { nowMinutes });
  return ent;
}

function makeFakeDocEl() {
  const makeNode = (tag, cls, text) => {
    const attrs = {};
    const children = [];
    return {
      tagName: tag.toUpperCase(),
      className: cls || '',
      textContent: text ?? '',
      children,
      attrs,
      onclick: null,
      title: '',
      append(...nodes) { children.push(...nodes); },
      insertBefore(n) { children.unshift(n); },
      setAttribute(k, v) { attrs[k] = String(v); },
      get firstChild() { return children[0] ?? null; },
    };
  };
  return makeNode;
}

test('Phase 4.2: Acolyte counts follow Living Tamriel encounterScale (1-2 / 3-4 / 6-8)', () => {
  for (let i = 0; i < 10; i++) {
    const low = getChampionHuntAcolyteCount(1, () => i / 10);
    assert.ok(low >= 1 && low <= 2, `LOW scale acolytes=${low}`);
    const mid = getChampionHuntAcolyteCount(2, () => i / 10);
    assert.ok(mid >= 3 && mid <= 4, `MID scale acolytes=${mid}`);
    const high = getChampionHuntAcolyteCount(4, () => i / 10);
    assert.ok(high >= 6 && high <= 8, `HIGH scale acolytes=${high}`);
  }
});

test('Phase 4.2: Hostile Champion Hunt guards (mortal, ocean, city, cooldown, war priority)', () => {
  setPref('apotheosisWorldHostility', 'normal');
  assert.equal(getChampionHuntCooldownMinutes(), 4 * 1440);

  const mortal = { apotheosis: { ascended: false } };
  assert.equal(shouldTriggerChampionHunt(mortal, 17, 30000, { rng: () => 0 }).reason, 'mortal');

  const god = makeAscended('war', { nowMinutes: 30000 });
  for (const d of Object.values(god.apotheosis.pantheon.deities)) {
    d.status = 'neutral';
    d.relation = 0;
  }
  assert.equal(shouldTriggerChampionHunt(god, 17, 30000, { isOcean: true, rng: () => 0 }).reason, 'ocean');
  assert.equal(shouldTriggerChampionHunt(god, 17, 30000, { isAfloat: true, rng: () => 0 }).reason, 'ocean');
  assert.equal(shouldTriggerChampionHunt(god, 17, 30000, { inCity: true, rng: () => 0 }).reason, 'city');
  assert.equal(shouldTriggerChampionHunt(god, 17, 30000, { rng: () => 0 }).reason, 'no_hostile_deity');

  // Hostile deity + War deity -> War deity prioritized
  god.apotheosis.pantheon.deities.molag_bal.status = 'hostile';
  god.apotheosis.pantheon.deities.molag_bal.relation = -70;
  god.apotheosis.pantheon.deities.mara.status = 'war';
  god.apotheosis.pantheon.deities.mara.relation = -80;

  const picked = pickHuntingDeity(god, { rng: () => 0 });
  assert.equal(picked?.deity?.id, 'mara', 'war status prioritized over hostile');

  const trig = shouldTriggerChampionHunt(god, 17, 30000, { isFastTravel: true, rng: () => 0.01 });
  assert.equal(trig.trigger, true);
  assert.equal(trig.godId, 'mara');

  // Cooldown blocks subsequent hunt until cleared or elapsed
  markChampionHuntTriggered(god, 30000);
  const blocked = shouldTriggerChampionHunt(god, 17, 30000 + 60, { isFastTravel: true, rng: () => 0.01 });
  assert.equal(blocked.trigger, false);
  assert.equal(blocked.reason, 'cooldown');

  clearChampionHuntCooldown(god);
  const readyAgain = shouldTriggerChampionHunt(god, 17, 30000 + 60, { isFastTravel: true, rng: () => 0.01 });
  assert.equal(readyAgain.trigger, true);

  // Squad uses verified profiles for all 16 deities
  assert.equal(Object.keys(DEITY_CHAMPION_PROFILES).length, 16);
  const squad = buildChampionHuntSquad(god, { godId: 'mehrunes_dagon', encounterScale: 2, rng: () => 0.5 });
  assert.equal(squad.godId, 'mehrunes_dagon');
  assert.ok(squad.acolytes.length >= 3 && squad.acolytes.length <= 4);
  assert.ok(squad.champion.mobile != null);
});

test('Phase 4.2: Captured Champion Judgment — Execute (trophy + offline relic loot), Spare (+Order cleanse), Convert (+150F party)', () => {
  clearApotheosisChampions();
  const god = makeAscended('order', { region: 17, faith: 400, nowMinutes: 40000 });
  god.apotheosis.apostasyCount = 2;
  god.apotheosis.pantheon.deities.mehrunes_dagon.status = 'war';
  god.apotheosis.pantheon.deities.mehrunes_dagon.relation = -75;

  const squad = buildChampionHuntSquad(god, { godId: 'mehrunes_dagon', encounterScale: 1, rng: () => 0 });

  // 1. Execute (offline mode -> trophy + real offline relic loot)
  const foeExec = {
    dead: false,
    ai: { isHostile: true, feet: [0, 0, 0] },
    entity: { health: 0, apotheosisEnemyChampion: { ...squad.champion, regionIndex: 17 } },
  };
  const yExec = beginApotheosisChampionYield(god, foeExec, { isOnline: false, rolls: () => 0.25 });
  assert.ok(yExec);
  assert.equal(foeExec.entity.health, 1);
  assert.ok(foeExec.yielded?.apotheosisChampion);
  assert.ok(foeExec.trophy?.name, 'named trophy minted');
  assert.equal(foeExec.trophy?.isIdentified, true, 'trophy is identified');
  assert.ok(Array.isArray(foeExec.championSpoils) && foeExec.championSpoils.length >= 1, 'offline relic loot rolled');
  assert.equal(foeExec.championSpoils.every((it) => it.isIdentified === true), true, 'all offline relic spoils drop identified');

  // Online mode withholds offline spoils (keeps trophy only)
  const onlineLoot = rollChampionExecutionLoot(god, squad.champion, { isOnline: true, rolls: () => 0.25 });
  assert.ok(onlineLoot.trophy?.name);
  assert.equal(onlineLoot.trophy?.isIdentified, true);
  assert.equal(onlineLoot.spoils.length, 0);

  const infBefore = getRegionInfluence(god, 17).playerShare;
  const resExec = resolveChampionJudgment(god, foeExec, 'kill', { nowMinutes: 40010, regionIndex: 17 });
  assert.equal(resExec.ok, true);
  assert.equal(resExec.choice, 'kill');
  assert.ok(resExec.drops.length >= 2, 'drops include trophy + offline relic spoils');
  assert.equal(resExec.drops.every((it) => it.isIdentified === true), true, 'all dropped execution items are identified');
  assert.equal(god.apotheosis.cult.championsJudged.executed, 1);
  assert.equal(god.apotheosis.pantheon.deities.mehrunes_dagon.championsDefeated, 1);
  assert.ok(getRegionInfluence(god, 17).playerShare > infBefore);

  // Double-judge idempotency
  const dup = resolveChampionJudgment(god, foeExec, 'kill', { nowMinutes: 40010, regionIndex: 17 });
  assert.equal(dup.ok, false);
  assert.equal(dup.reason, 'already_judged');

  // 2. Spare (Order portfolio grants +40 Faith and cleanses 1 Apostasy stack)
  const foeSpare = {
    dead: false,
    ai: { isHostile: true, feet: [0, 0, 0] },
    entity: { health: 0, apotheosisEnemyChampion: { ...squad.champion, regionIndex: 17 } },
  };
  beginApotheosisChampionYield(god, foeSpare, { isOnline: false });
  const faithBeforeSpare = god.apotheosis.faith;
  const repBeforeSpare = god.apotheosis.pantheon.deities.mehrunes_dagon.relation;
  const resSpare = resolveChampionJudgment(god, foeSpare, 'spare', { nowMinutes: 40020, regionIndex: 17 });
  assert.equal(resSpare.ok, true);
  assert.equal(resSpare.apostasyCleared, 1);
  assert.equal(god.apotheosis.apostasyCount, 1);
  assert.equal(god.apotheosis.faith, faithBeforeSpare + Math.round(CHAMPION_SPARE_ORDER_FAITH_GAIN * 0.8)); // 2 stacks = -20% Faith gain at cast time
  assert.ok(god.apotheosis.pantheon.deities.mehrunes_dagon.relation > repBeforeSpare);
  assert.equal(god.apotheosis.cult.championsJudged.spared, 1);

  // Non-Order spare grants +25 Faith
  selectApotheosisPortfolio(god, 'shadows', { free: true, nowMinutes: 40025 });
  const foeSpareNonOrder = {
    dead: false,
    ai: { isHostile: true, feet: [0, 0, 0] },
    entity: { health: 0, apotheosisEnemyChampion: { ...squad.champion, regionIndex: 17 } },
  };
  beginApotheosisChampionYield(god, foeSpareNonOrder, { isOnline: false });
  const faithBeforeNonOrder = god.apotheosis.faith;
  const resSpare2 = resolveChampionJudgment(god, foeSpareNonOrder, 'spare', { nowMinutes: 40030, regionIndex: 17 });
  assert.equal(resSpare2.faithDelta, CHAMPION_SPARE_FAITH_GAIN);
  assert.equal(god.apotheosis.faith, faithBeforeNonOrder + Math.round(CHAMPION_SPARE_FAITH_GAIN * 0.9)); // 1 Apostasy stack = -10%

  // 3. Convert (blocked below 150 Faith, succeeds >= 150 Faith & joins party)
  god.apotheosis.faith = 100;
  const foeConv = {
    dead: false,
    ai: { isHostile: true, feet: [0, 0, 0] },
    entity: { health: 0, apotheosisEnemyChampion: { ...squad.champion, regionIndex: 17 } },
  };
  beginApotheosisChampionYield(god, foeConv, { isOnline: false });
  const modelLow = buildChampionJudgmentModel(god, foeConv);
  assert.equal(modelLow.options.length, 3);
  assert.equal(modelLow.options[2].id, 'convert');
  assert.equal(modelLow.options[2].disabled, true);
  assert.equal(resolveChampionJudgment(god, foeConv, 'convert', { nowMinutes: 40040 }).reason, 'not_enough_faith');

  god.apotheosis.faith = 300;
  const modelOk = buildChampionJudgmentModel(god, foeConv);
  assert.equal(modelOk.options[2].disabled, false);
  const resConv = resolveChampionJudgment(god, foeConv, 'convert', { nowMinutes: 40045, regionIndex: 17 });
  assert.equal(resConv.ok, true);
  assert.equal(god.apotheosis.faith, 300 - CHAMPION_CONVERT_FAITH_COST);
  assert.equal(god.apotheosis.cult.championsJudged.converted, 1);
  assert.equal(apotheosisChampionParty.party.length, 1);
  assert.equal(apotheosisChampionParty.party[0].portfolio, 'shadows');
  assert.equal(apotheosisChampionParty.party[0].isConvertedChampion, true);
  clearApotheosisChampions();
});

test('Phase 4.2: revenantFateView renders 3 choices & routes C key to convert without breaking Revenant', () => {
  const god = makeAscended('magic', { faith: 400 });
  const squad = buildChampionHuntSquad(god, { godId: 'azura', encounterScale: 1 });
  const foe = {
    dead: false,
    ai: { isHostile: true, feet: [0, 0, 0] },
    entity: { health: 0, apotheosisEnemyChampion: squad.champion },
  };
  beginApotheosisChampionYield(god, foe, { isOnline: false });
  const model = buildChampionJudgmentModel(god, foe);

  const el = makeFakeDocEl();
  let picked = null;
  let chosen = null;
  const col = fateColumn(model, null, {
    el,
    onPick: (id) => { picked = id; },
    onChoose: (id) => { chosen = id; },
  });
  assert.ok(col);
  assert.equal(fateKey({ key: 'c' }, model, null, { onPick: (id) => { picked = id; }, onChoose: (id) => { chosen = id; } }), true);
  assert.equal(picked, 'convert');
  assert.equal(fateKey({ key: 'c' }, model, 'convert', { onPick: (id) => { picked = id; }, onChoose: (id) => { chosen = id; } }), true);
  assert.equal(chosen, 'convert');
});

test('Phase 4.2: Allied God Champion siege spec & Save/Load persistence of Phase 4.2 fields', () => {
  resetOfflineHomes();
  const god = makeAscended('order', { region: 17, faith: 400, nowMinutes: 50000 });
  assert.equal(getAlliedSiegeChampionSpec(god), null, 'no allied deity yet');

  god.apotheosis.pantheon.deities.stendarr.status = 'allied';
  god.apotheosis.pantheon.deities.stendarr.relation = 95;
  const spec = getAlliedSiegeChampionSpec(god);
  assert.equal(spec?.deityId, 'stendarr');
  assert.equal(spec?.portfolio, 'order');

  const preview = getCultSiegePreview(god, {
    tier: 2,
    branch: 'militant',
    siege: { attackerGodId: 'mehrunes_dagon', attackerCount: 4, defenderCount: 2 },
  });
  assert.equal(preview?.alliedChampion?.deityId, 'stendarr');

  // Save/Load round-trip preserves lastChampionHuntMinutes & championsJudged
  markChampionHuntTriggered(god, 51234);
  god.apotheosis.cult.championsJudged = { executed: 2, spared: 1, converted: 3 };
  const snap = snapshotPlayer(god, { position: [0, 0, 0], yaw: 0 }, 0, { offline: true });
  const restored = makeAscended('war', { region: 17, faith: 100 });
  restorePlayer(restored, snap, []);
  const st = getChampionHuntStatus(restored, 51234);
  assert.equal(st.lastChampionHuntMinutes, 51234);
  assert.deepEqual(st.judged, { executed: 2, spared: 1, converted: 3 });
});

test('Phase 4.2: Sparing a Hostile Champion disarms & portal-despawns living Hunt Acolytes', async () => {
  const god = makeAscended('order', { region: 17, faith: 400, nowMinutes: 60000 });
  const careers = (() => {
    const b = new Uint8Array(74);
    const v = new DataView(b.buffer);
    b[10] = 0x08;
    v.setUint16(52, 4, true);
    for (let i = 0; i < 8; i++) v.setUint16(58 + i * 2, 50, true);
    const NAME_FIELD = 14;
    const ENTRY = 18;
    const out = new Uint8Array(4 + b.length + ENTRY);
    const dv = new DataView(out.buffer);
    dv.setInt16(0, 1, true);
    dv.setUint16(2, 0x0100, true);
    out.set(b, 4);
    const name = 'ENEMY002.CFG';
    for (let i = 0; i < name.length; i++) out[4 + b.length + i] = name.charCodeAt(i);
    dv.setInt32(4 + b.length + NAME_FIELD, b.length, true);
    return out;
  })();
  const stubTex = {
    getSize: () => ({ width: 64, height: 100 }),
    getScale: () => ({ width: 0, height: 0 }),
    recordCount: 20,
    getFrameCount: () => 5,
  };
  const renderer = {
    createBillboardBatch: (archive, record, size) => ({ archive, record, size, conceal: undefined, dissolve: undefined, origin: null }),
    destroyBillboardBatch: () => {},
    destroyBatch: () => {},
    textures: new Map(),
    uploadTexture: () => ({}),
    uploadEmissionTexture: () => ({}),
  };
  const pool = createExteriorFoes({
    renderer,
    collider: { raycast: () => Infinity, heightAt: () => 0, raycastHit: () => ({ dist: Infinity, normal: null }), sphereOverlaps: () => false },
    fetchBytes: async (n) => { if (n === 'MONSTER.BSA') return careers; throw new Error(`no ${n}`); },
    getTexture: async () => stubTex,
    uploadRecordFrame: () => {},
    currentMinute: () => 60000,
    currentPixelKey: () => '3,12',
    inLocation: () => false,
    playerEntity: god,
    audio: null,
    onPlayerHurt: () => {},
    rolls: () => 0.5,
    rand: () => 0.9,
    say: () => {},
    fates: true,
    dropLoot: () => {},
    shake: () => {},
  });

  const squad = buildChampionHuntSquad(god, { godId: 'mehrunes_dagon', encounterScale: 1, rng: () => 0 });
  const champ = await pool.spawnFoe(2, [0, 0, 0], { feetGiven: true, level: 20 });
  champ.entity.apotheosisEnemyChampion = { ...squad.champion, regionIndex: 17 };

  const acolyte = await pool.spawnFoe(2, [2, 0, 0], { feetGiven: true, level: 16 });
  acolyte.entity.apotheosisHuntAcolyte = true;
  acolyte.entity.apotheosisHuntId = squad.champion.id;
  acolyte.ai.isHostile = true;
  acolyte.ai.detected = true;
  acolyte.ai.target = god;

  const bystander = await pool.spawnFoe(2, [6, 0, 0], { feetGiven: true, level: 10 });
  bystander.ai.isHostile = true;
  bystander.ai.target = god;

  assert.equal(pool.forceYieldChampion(champ), true);
  assert.ok(champ.yielded?.apotheosisChampion);
  assert.equal(pool.chooseFate(champ, 'spare'), true);

  // Living hunt acolyte is calmed and enters portal sparing state; bystander is untouched
  assert.ok(champ.sparing?.apotheosisChampion);
  assert.ok(acolyte.sparing?.apotheosisChampion);
  assert.equal(acolyte.ai.isHostile, false);
  assert.equal(acolyte.ai.target, null);
  assert.equal(bystander.sparing, undefined);
  assert.equal(bystander.ai.isHostile, true);

  // Advance past SPARING_MS and tick pool.update -> Champion & Acolyte despawn, bystander remains
  champ.sparing.at = Date.now() - SPARING_MS - 50;
  acolyte.sparing.at = Date.now() - SPARING_MS - 50;
  pool.update(0.016, [0, 0, 3], [0, 1.6, 3]);
  assert.equal(pool.foes.includes(champ), false, 'spared champion despawned');
  assert.equal(pool.foes.includes(acolyte), false, 'spared hunt acolyte despawned');
  assert.equal(pool.foes.includes(bystander), true, 'unrelated foe remains');
});
