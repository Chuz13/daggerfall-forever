// @ts-check
import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { setPref } from '../../src/systems/uiPrefs.js';
import { resetWaysState, getWaysState } from '../../src/systems/ways/waysStore.js';
import { discoverWay, swearWay, recordWayDeed, activeWayHudChips } from '../../src/systems/ways/waysCore.js';
import { setActiveQuarry, clearActiveQuarry } from '../../src/systems/ways/rangerTracking.js';
import {
  WAYS_ITEM_ARCHIVE,
  RANGER_ARROW_TEMPLATES,
  RANGER_ARROW_LIST,
  createRangerArrow,
  setSelectedArrowTemplate,
  getSelectedArrowTemplate,
  cycleSelectedArrow,
  activeArrowTemplateFor,
  silverBodkinMaterialForRank,
  arrowRecoveryChance,
  rangerArrowHitMods,
  arrowCounterLabelFor,
  spawnAetherFlareLight,
  activeAetherFlareLights,
  tickAetherFlares,
  offsetAetherFlares,
  clearAetherFlares,
  tryRelightPlayerCampfire,
} from '../../src/systems/ways/rangerArrows.js';
import {
  updateBowDrawCadence,
  sampleBowReleaseCadence,
  bowCadenceVisualState,
  bowCadenceFovRad,
  rangerBowCombatMods,
  resolveRangerArrowHitEffects,
  drainFoeFatigueWithClassicFallback,
  resetBowCadence,
} from '../../src/systems/ways/rangerBow.js';
import {
  RANGER_TRAP_TEMPLATES,
  RANGER_TRAP_LIST,
  createRangerTrap,
  maxActiveTraps,
  beginTrapArming,
  stepTrapArming,
  cancelTrapArming,
  isTrapArming,
  trapArmingState,
} from '../../src/systems/ways/rangerTraps.js';
import { createRangerTrapHost, isTrapExemptAlly } from '../../src/scenes/ways/rangerTrapHost.js';
import { itemFindings, lawfulItem } from '../../src/systems/item/itemLaw.js';
import { customTemplateCollisions, isAmmunition } from '../../src/systems/item/itemTemplates.js';
import { ARROW_TEMPLATE, addItem, spendAmmoFor, ammoCountFor } from '../../src/systems/inventory.js';
import { WEAPONS, WEAPON_MATERIALS } from '../../src/characters/weapons.js';
import { createWeapon } from '../../src/combat/enemyEquipment.js';
import { calculateAttackDamage } from '../../src/combat/formulas.js';
import { pcaaoAttackDamage, pcaaoModules } from '../../src/combat/pcaao.js';
import { resetCombatStamina, isStaminaWinded, noteStaminaSpend } from '../../src/combat/combatStamina.js';
import { FATIGUE_MULTIPLIER } from '../../src/systems/effects.js';
import { setTacticsClock, tacticsNow, gapCloses } from '../../src/ai/tactics.js';
import { blowK } from '../../src/ai/tells.js';
import { EnemyAI } from '../../src/characters/enemy/enemyMotor.js';
import { fletchYield, fletchBatch5, fletchCustomArrow } from '../../src/systems/fletching.js';
import { useItem } from '../../src/systems/useItem.js';
import { ArrowFlight, playerArrowHitFoe, burstElementalArrowAt } from '../../src/combat/arrowFlight.js';
import { Collider } from '../../src/player/collider.js';
import { markQuiver, refundQuiver, QUIVER_TEMPLATES } from '../../src/systems/arena/arenaQuiver.js';
import { restCost, restBlock, REST_KIND } from '../../src/systems/survival/rest.js';
import { canFieldDressCorpse, fieldDressCorpse } from '../../src/scenes/corpseMarker.js';
import { ACTIONS, PORT_ACTIONS } from '../../src/systems/inputActions.js';
import { paceMarkLayout } from '../../src/ui/bowPaceMark.js';
import { arrowCountLabel, registerArrowLabelProvider } from '../../src/ui/hud/hud.js';
import { EQUIP_SLOTS } from '../../src/systems/equip.js';
import { stockShopShelf } from '../../src/systems/shopStock.js';
import { BUILDING_TYPES } from '../../src/world/buildingNames.js';
import { FIRE_MINUTES } from '../../src/systems/survival/camp.js';

function makePlayer(level = 10) {
  return {
    isPlayer: true,
    peer: false,
    level,
    stats: {
      strength: 65,
      intelligence: 50,
      willpower: 50,
      agility: 75,
      endurance: 60,
      personality: 50,
      speed: 65,
      luck: 55,
    },
    skills: new Array(35).fill(60),
    health: 120,
    maxHealth: 120,
    fatigue: 120 * FATIGUE_MULTIPLIER,
    maxFatigue: 120 * FATIGUE_MULTIPLIER,
    magicka: 80,
    maxMagicka: 80,
    items: [],
    equip: { slots: new Array(28).fill(null) },
    isCrouching: false,
    career: { abilityFlagsAndSpellPointsBitfield: 0, weaponArmorShieldsBitfield: 0 },
  };
}

function swearRangerAtRank(entity, rank = 1) {
  discoverWay('ranger');
  swearWay('ranger', { entity, nowMin: 100 });
  const entry = getWaysState().sworn.ranger;
  if (entry) {
    entry.rank = rank;
    entry.active = true;
  }
}

beforeEach(() => {
  setPref('dffWays', true);
  setPref('dffWayRanger', true);
  setPref('dffWayRangerBow', 'full');
  setPref('dffWayRangerTraps', true);
  setPref('fatigueMode', 'combat');
  setPref('enhancedAI', true);
  setPref('aoeAllyFriendlyFire', false);
  resetWaysState();
  resetBowCadence();
  resetCombatStamina();
  clearActiveQuarry();
  clearAetherFlares();
  cancelTrapArming();
  setTacticsClock(() => 100);
});

describe('Ways W2: Custom Arrows (#770..#775), itemLaw, spendAmmoFor & Flares', () => {
  it('registers #770..#775 and #785..#789 cleanly with 0 collisions and passes itemLaw', () => {
    assert.equal(customTemplateCollisions().length, 0, 'zero template index collisions');
    assert.equal(WAYS_ITEM_ARCHIVE, 38392);

    for (const def of RANGER_ARROW_LIST) {
      const it = createRangerArrow(def.index, 20, { ensureArt: false });
      assert.ok(it, `created arrow #${def.index}`);
      assert.equal(isAmmunition(it), true, `#${def.index} registered as ammunition`);
      assert.equal(it.itemQuality, undefined, 'arrows never carry itemQuality (no stack fragmentation)');
      assert.deepEqual(itemFindings(it), [], `arrow #${def.index} lawful`);
      assert.equal(lawfulItem(it), true);
      // itemLaw :304 fix: alchPoison on ammunition MUST be flagged 'poison'
      assert.ok(
        itemFindings({ ...it, alchPoison: { name: 'Venom', remainingS: 30, maxS: 30, effects: [] } }).includes('poison'),
        `alchPoison rejected on custom arrow #${def.index}`,
      );
      // itemLaw :610 fix: item-maker enchantment on ammunition MUST be flagged 'enchantments'
      assert.ok(
        itemFindings({ ...it, enchantments: [{ type: 11, param: 0, enchantCost: 100, parentEnchantment: 0, key: 'EnhancesSkill:0' }] }).includes('enchantments'),
        `item maker row rejected on custom arrow #${def.index}`,
      );
    }

    for (const def of RANGER_TRAP_LIST) {
      const tr = createRangerTrap(def.index, 2, { ensureArt: false });
      assert.ok(tr, `created trap #${def.index}`);
      assert.deepEqual(itemFindings(tr), [], `trap #${def.index} lawful`);
      assert.equal(lawfulItem(tr), true);
    }
  });

  it('cycles ONLY carried arrows, spends selected arrow, and auto-falls back to #131 when dry', () => {
    const player = makePlayer();
    const bow = createWeapon(WEAPONS.Long_Bow, WEAPON_MATERIALS.Steel, () => 0);
    addItem(player.items, { ...createWeapon(ARROW_TEMPLATE, 0, () => 0), stackCount: 5 });
    addItem(player.items, createRangerArrow(RANGER_ARROW_TEMPLATES.silverBodkin, 1, { ensureArt: false }));

    // Cycle carries only [131, 771]
    assert.equal(getSelectedArrowTemplate(), 131);
    const c1 = cycleSelectedArrow(player, 1);
    assert.equal(c1.templateIndex, 771);
    assert.equal(c1.changed, true);

    // Spend last #771 -> shoots 771 and immediately auto-falls back to #131
    const shot = { summoned: false, arrowTemplate: 131, fellBack: false, fallbackMessage: null };
    assert.equal(spendAmmoFor(player.items, bow, shot), true);
    assert.equal(shot.arrowTemplate, 771);
    assert.equal(shot.fellBack, true);
    assert.ok(shot.fallbackMessage);
    assert.equal(getSelectedArrowTemplate(), 131);

    // Next shot spends #131
    const shot2 = { summoned: false, arrowTemplate: 131 };
    assert.equal(spendAmmoFor(player.items, bow, shot2), true);
    assert.equal(shot2.arrowTemplate, 131);
    assert.equal(ammoCountFor(player.items, bow), 4);
  });

  it('respects Starflight (#564) infinite ONLY for #131 and Bound Bow specialty arrow spending', () => {
    const player = makePlayer();
    const bow = createWeapon(WEAPONS.Short_Bow, WEAPON_MATERIALS.Iron, () => 0);
    const boundBow = { ...createWeapon(WEAPONS.Long_Bow, WEAPON_MATERIALS.Daedric, () => 0), boundConjured: true };
    // Starflight #564 in inventory + 2 Broadhead #770 + 3 conjured #131
    player.items.push({ group: 'Weapons', templateIndex: 564, name: 'Starflight', stackCount: 1 });
    addItem(player.items, createRangerArrow(770, 2, { ensureArt: false }));
    player.items.push({ group: 'Weapons', templateIndex: 131, stackCount: 3, timeForItemToDisappear: 999999 });

    // Select #770 -> Starflight does NOT make #770 infinite; it spends #770!
    setSelectedArrowTemplate(770);
    const s1 = { summoned: false, arrowTemplate: 131 };
    assert.equal(spendAmmoFor(player.items, bow, s1), true);
    assert.equal(s1.arrowTemplate, 770);
    assert.equal(s1.summoned, false);

    // Bound Bow also spends carried #770 when selected
    const s2 = { summoned: false, arrowTemplate: 131 };
    assert.equal(spendAmmoFor(player.items, boundBow, s2), true);
    assert.equal(s2.arrowTemplate, 770);
    assert.equal(s2.summoned, false);
    assert.equal(getSelectedArrowTemplate(), 131, 'auto-fell back to #131 after #770 ran dry');

    // Now on #131, Starflight grants infinite summoned shots
    const s3 = { summoned: false, arrowTemplate: 131 };
    assert.equal(spendAmmoFor(player.items, bow, s3), true);
    assert.equal(s3.arrowTemplate, 131);
    assert.equal(s3.summoned, true);
  });

  it('scales Silver-Bodkin material (Silver I -> Mithril III -> Daedric V), recovery rates, HUD label, campfire relight, and Aether-Flare cap', () => {
    assert.equal(silverBodkinMaterialForRank(1), WEAPON_MATERIALS.Silver);
    assert.equal(silverBodkinMaterialForRank(3), WEAPON_MATERIALS.Mithril);
    assert.equal(silverBodkinMaterialForRank(5), WEAPON_MATERIALS.Daedric);

    assert.equal(arrowRecoveryChance(770, 1).chance, 0.50);
    assert.equal(arrowRecoveryChance(770, 3).chance, 0.70);
    assert.equal(arrowRecoveryChance(772, 5).chance, 0.35);
    assert.equal(arrowRecoveryChance(772, 5).returnTemplate, 131);
    assert.equal(arrowRecoveryChance(773, 5).chance, 0);
    assert.equal(arrowRecoveryChance(775, 5).chance, 0);

    // HUD arrowCountLabel returns custom tag + color
    const player = makePlayer();
    player.equip.slots[EQUIP_SLOTS.RightHand] = createWeapon(WEAPONS.Long_Bow, WEAPON_MATERIALS.Steel, () => 0);
    addItem(player.items, createRangerArrow(771, 14, { ensureArt: false }));
    setSelectedArrowTemplate(771);
    registerArrowLabelProvider(arrowCounterLabelFor);
    const lbl = arrowCountLabel(player, false, { enabled: true, leftHand: false });
    assert.ok(lbl && lbl.text.includes('14') && lbl.text.includes('SLV'), `got HUD label: ${lbl?.text}`);

    // #773 Pitch-Fire relights cold player campfire
    const coldCamp = { kind: 'fire', pos: [10, 0, 10], litUntil: 50, wear: 3, fuel: true, mine: true };
    const relit = tryRelightPlayerCampfire([10.5, 0, 10.2], [coldCamp], { nowMin: 100 });
    assert.equal(relit, coldCamp);
    assert.equal(coldCamp.litUntil, 100 + FIRE_MINUTES);

    // #775 Aether-Flare: max 2 non-shadow adoptLight lights + 18m ai.investigate() + offsetAll
    let investigated = null;
    const foe = {
      dead: false,
      ai: {
        feet: [15, 0, 10],
        noticedPlayer: false,
        inSight: false,
        investigate: (pt, opts) => { investigated = { pt, opts }; return true; },
      },
    };
    const removed = [];
    spawnAetherFlareLight([10, 0, 10], { foes: [foe], removeLight: (l) => removed.push(l) });
    spawnAetherFlareLight([20, 0, 10], { removeLight: (l) => removed.push(l) });
    spawnAetherFlareLight([30, 0, 10], { removeLight: (l) => removed.push(l) });
    assert.equal(activeAetherFlareLights().length, 2, 'strictly capped at 2 active flares');
    assert.equal(removed.length, 1, 'oldest flare retired');
    assert.equal(activeAetherFlareLights()[0].shadow, false, 'non-shadow light');
    assert.ok(investigated, 'unalerted foe within 18m called ai.investigate()');

    offsetAetherFlares([100, 0, -50]);
    assert.equal(activeAetherFlareLights()[0].x, 120);
    tickAetherFlares(50, { paused: false });
    assert.equal(activeAetherFlareLights().length, 0);
  });
});

describe('Ways W2: Hunter Cadence, 4-Mode Stamina, Dual-Core Combat & AI Seams', () => {
  it('supports Short/Long BowDrawback=True sweet spot, BowDrawback=False 0.35s rhythm, and 4-mode over-hold stamina', () => {
    const player = makePlayer();
    const shortBow = createWeapon(WEAPONS.Short_Bow, WEAPON_MATERIALS.Steel, () => 0);
    const longBow = createWeapon(WEAPONS.Long_Bow, WEAPON_MATERIALS.Steel, () => 0);

    // Short Bow sweet spot (0.35..1.05s)
    const snap = sampleBowReleaseCadence({ weapon: shortBow, drawTimeS: 0.20, bowDrawback: true });
    assert.equal(snap.state, 'snap');
    assert.equal(snap.dmgMult, 0.90);

    const sweet = sampleBowReleaseCadence({ weapon: shortBow, drawTimeS: 0.65, bowDrawback: true });
    assert.equal(sweet.state, 'sweet');
    assert.equal(sweet.isSweetSpot, true);
    assert.equal(sweet.dmgMult, 1.15);
    assert.equal(sweet.toHitBonus, 12);
    assert.equal(sweet.cancelRRHoldPenalty, true);

    // Long Bow sweet spot (0.55..1.45s) & bowPaceMark golden pulse
    updateBowDrawCadence(0.7, { drawing: true, bowDrawback: true, weapon: longBow, entity: player });
    const vis = bowCadenceVisualState();
    assert.equal(vis.inSweetSpot, true);
    const layout = paceMarkLayout({ stacks: 0, filled: 1 }, 1080, vis);
    assert.equal(layout.shown, true);
    assert.equal(layout.sweet, true);

    // BowDrawback = False: 0.35s post-refill rhythm window
    resetBowCadence();
    updateBowDrawCadence(0.1, { bowDrawback: false, weapon: longBow, entity: player, paceFilled: 0.6 });
    updateBowDrawCadence(0.05, { bowDrawback: false, weapon: longBow, entity: player, paceFilled: 1.0 });
    assert.equal(bowCadenceVisualState().inSweetSpot, true);
    const noDbRelease = sampleBowReleaseCadence({ weapon: longBow, bowDrawback: false });
    assert.equal(noDbRelease.isSweetSpot, true);

    // 4-mode combatStamina: Classic = 0 over-hold drain; Combat drains to 0 and cancels once without double penalty
    resetBowCadence();
    setPref('fatigueMode', 'classic');
    const fatBeforeClassic = player.fatigue;
    updateBowDrawCadence(3.5, { drawing: true, bowDrawback: true, weapon: longBow, entity: player });
    assert.equal(player.fatigue, fatBeforeClassic, 'ZERO over-hold drain in classic mode');

    resetBowCadence();
    setPref('fatigueMode', 'combat');
    player.fatigue = 2 * FATIGUE_MULTIPLIER;
    let cancelled = 0;
    updateBowDrawCadence(3.0, { drawing: true, bowDrawback: true, weapon: longBow, entity: player });
    updateBowDrawCadence(1.5, {
      drawing: true,
      bowDrawback: true,
      weapon: longBow,
      entity: player,
      onCancelDraw: () => { cancelled++; },
    });
    assert.equal(player.fatigue, 0);
    assert.equal(cancelled, 1, 'cancels bow draw cleanly once on 0 FP');
    assert.equal(isStaminaWinded(), true);
  });

  it('maintains dual-core parity (formulas.js + pcaao.js) for Silver-Bodkin material, armor pierce & Bow Ambush <= 2.25x', () => {
    const player = makePlayer(18);
    player.isCrouching = true;
    swearRangerAtRank(player, 5);
    const ironBow = createWeapon(WEAPONS.Long_Bow, WEAPON_MATERIALS.Iron, () => 0);

    // Undead enemy requiring Mithril (5) -> Iron Bow with #771 Silver-Bodkin at Rank V (Daedric = 9) MUST penetrate in BOTH cores!
    const undeadTarget = {
      isPlayer: false,
      isClass: false,
      mobileType: 19, // Lich
      basics: { id: 19, enemyGroup: 1 },
      minMetalToHit: WEAPON_MATERIALS.Mithril,
      armorValues: [60, 60, 60, 60, 60, 60, 60],
      stats: { agility: 40, luck: 40, speed: 40, endurance: 50 },
      level: 10,
      health: 200,
      maxHealth: 200,
    };
    setActiveQuarry(undeadTarget);
    const sweet = sampleBowReleaseCadence({ weapon: ironBow, drawTimeS: 0.9, bowDrawback: true });

    const mods = rangerBowCombatMods(player, undeadTarget, ironBow, {
      arrowTemplate: 771,
      cadence: sweet,
      unaware: true,
      crouching: true,
    });
    assert.equal(mods.materialOverride, WEAPON_MATERIALS.Daedric);
    assert.equal(mods.armorPiercePct, 0.40, '30% Silver-Bodkin + 10% Quarry = 40% (<= 50%)');
    assert.equal(mods.ambushMult, 2.25, 'Bow Ambush clamped strictly <= 2.25x');

    // Stock formulas.js
    const stockDmg = calculateAttackDamage(player, undeadTarget, {
      weapon: ironBow,
      rolls: () => 0.1,
      unaware: true,
      crouching: true,
      arrowTemplate: 771,
      cadence: sweet,
    });
    assert.ok(stockDmg > 0, `stock core penetrates Mithril immunity with #771 (dmg=${stockDmg})`);

    // PCAAO core
    const pcaaoMods = pcaaoModules((k) => k === 'Enabled' || k === 'armorHitFormulaRedone');
    const pcaaoDmg = pcaaoAttackDamage(player, undeadTarget, {
      weapon: ironBow,
      rolls: () => 0.1,
      unaware: true,
      modules: pcaaoMods,
      rangerBow: mods,
    });
    assert.ok(pcaaoDmg > 0, `PCAAO core penetrates Mithril immunity with #771 (dmg=${pcaaoDmg})`);
  });

  it('implements Pinning Shot, Interrupt K_ARROW, Enhanced AI OFF forceStaggerFoe 5s CD, and weaponRig RMB cancel', () => {
    const player = makePlayer(10);
    swearRangerAtRank(player, 2);

    // Interrupt K_ARROW override
    assert.equal(blowK({ kind: 'arrow', arrowKOverride: 1.0 }), 1.0);
    assert.equal(blowK({ kind: 'arrow', arrowKOverride: 1.3 }), 1.3);

    // Pinning Shot + Enhanced AI OFF fallback with 5s cooldown
    setPref('enhancedAI', false);
    const foe = {
      dead: false,
      entity: { name: 'Bandit', health: 80, maxHealth: 80, fatigue: 10 * FATIGUE_MULTIPLIER },
      ai: { moving: true, feet: [5, 0, 5], staggerUntil: 0, slowUntil: 0, slowMult: 1 },
    };
    const res = resolveRangerArrowHitEffects({
      foe,
      attacker: player,
      damage: 25,
      arrowTemplate: 770,
      cadence: { isSweetSpot: true },
      nowS: 100,
    });
    assert.equal(res.pinned, true);
    assert.equal(foe.ai.slowMult, 0.60);
    assert.equal(foe.ai.slowUntil, 104);
    assert.equal(res.exhaustedStagger, true, 'Enhanced AI OFF triggers forceStaggerFoe fallback');
    assert.ok(foe.ai.staggerUntil >= 101);

    // Within 5s cooldown, second exhaust drain does NOT re-stagger
    foe.entity.fatigue = 5 * FATIGUE_MULTIPLIER;
    const second = drainFoeFatigueWithClassicFallback(foe, 10 * FATIGUE_MULTIPLIER, { nowS: 102 });
    assert.equal(second, false, '5s per-foe cooldown prevents stunlock');
    foe.entity.fatigue = 5 * FATIGUE_MULTIPLIER;
    const afterCd = drainFoeFatigueWithClassicFallback(foe, 10 * FATIGUE_MULTIPLIER, { nowS: 106 });
    assert.equal(afterCd, true, 'staggers again after 5s cooldown');

    // Verify modernMouseCombat RMB cancel hook in weaponRig.js
    const rigSrc = readFileSync(new URL('../../src/combat/weapon/weaponRig.js', import.meta.url), 'utf8');
    assert.ok(rigSrc.includes("getPref('modernMouseCombat') === true && blkInputHeld"), 'modernMouseCombat RMB cancel present');
  });

  it('implements ai.investigate() with offsetOrigin and ai.rootUntil blocking dash/leap in tactics', () => {
    const motor = new EnemyAI(null, [0, 0, 0], 0);
    assert.equal(motor.investigate([10, 0, 0], { durationS: 6, pace: 0.65 }), true);
    assert.ok(motor._investigate);
    motor.offsetOrigin([50, 0, -20]);
    assert.deepEqual(motor._investigate.pos, [60, 0, -20], 'investigate point shifted by offsetOrigin');

    // Root blocks gap closers (dash/leap) in tactics.js
    setTacticsClock(() => 200);
    motor.rootUntil = 203.5;
    assert.equal(gapCloses(motor, 'charge', 8, 8, 0), false, 'rooted foe cannot charge');
    assert.equal(gapCloses(motor, 'leap', 6, 6, 0), false, 'rooted foe cannot leap');
  });
});

describe('Ways W2: Traps (#785..#789), Frontier v2 Ally Immunity & Bushcraft', () => {
  it('enforces arming stamina/Winded lock, cap 4/5, arrow detonation, #785 reclaim, Frontier v2 immunity, and offsetAll/clear', () => {
    const player = makePlayer(10);
    swearRangerAtRank(player, 2);
    assert.equal(maxActiveTraps(), 4);
    swearRangerAtRank(player, 4);
    assert.equal(maxActiveTraps(), 5);

    // Winded lock blocks trap arming in combat stamina mode
    player.fatigue = 0;
    noteStaminaSpend(player, 100, { triggerWinded: true, combatAction: true });
    assert.equal(isStaminaWinded(), true);
    const jawItem = createRangerTrap(RANGER_TRAP_TEMPLATES.ironJaw, 2, { ensureArt: false });
    addItem(player.items, jawItem);
    assert.equal(beginTrapArming(jawItem, player, { inCombat: true }).reason, 'winded');

    // Recover stamina and arm #785 (0.5s OOC)
    resetCombatStamina();
    player.fatigue = 100 * FATIGUE_MULTIPLIER;
    const arm = beginTrapArming(jawItem, player, { inCombat: false });
    assert.equal(arm.ok, true);
    assert.equal(isTrapArming(), true);
    assert.ok(trapArmingState());
    const done = stepTrapArming(1.0, { paused: false });
    assert.equal(done.completed, true);
    assert.equal(jawItem.stackCount, 1, 'consumed 1 trap on completion');

    // Deploy traps via host
    let damaged = [];
    const host = createRangerTrapHost({
      playerEntity: () => player,
      playerPos: () => [0, 0, 0],
      isOnline: () => false,
      dealDamage: (f, d) => damaged.push({ f, d }),
    });
    assert.equal(activeWayHudChips(player).length, 0, '0 idle HUD chips before deploying');

    const trJaw = host.deployTrap(785, [5, 0, 5]);
    assert.ok(trJaw);
    assert.equal(activeWayHudChips(player).length, 1, '1 active HUD chip when traps deployed');

    // FRONTIER v2 ALLY IMMUNITY: Roadside Post Watchmen, Rangers, Pilgrims, Travelers MUST NEVER trigger or take blast dmg!
    const frontierWatchman = {
      dead: false,
      allied: true,
      hostile: false,
      crimeOnAssault: true,
      role: 'watchman',
      ai: { feet: [5.1, 0, 5.1], rootUntil: 0 },
      entity: { name: 'Roadside Watchman', health: 100, maxHealth: 100 },
    };
    const frontierTraveler = {
      dead: false,
      allied: true,
      hostile: false,
      crimeOnAssault: true,
      isTraveler: true,
      role: 'traveler',
      ai: { feet: [5.0, 0, 5.0], rootUntil: 0 },
      entity: { name: 'Waystation Traveler', health: 80, maxHealth: 80 },
    };
    assert.equal(isTrapExemptAlly(frontierWatchman), true);
    assert.equal(isTrapExemptAlly(frontierTraveler), true);

    host.tick(0.1, { foes: [frontierWatchman, frontierTraveler], playerPos: [0, 0, 0], nowS: 200 });
    assert.equal(damaged.length, 0, 'Frontier v2 allies NEVER trigger player traps');
    assert.equal(trJaw.armed, true);

    // Hostile foe triggers #785 Iron Jaw -> rooted, damaged, and 100% reclaimable on E!
    const bandit = {
      dead: false,
      allied: false,
      hostile: true,
      ai: { feet: [5.2, 0, 5.2], rootUntil: 0, moving: true },
      entity: { name: 'Bandit', health: 100, maxHealth: 100 },
    };
    host.tick(0.1, { foes: [bandit], playerPos: [0, 0, 0], nowS: 200 });
    assert.equal(damaged.length, 1);
    assert.ok(bandit.ai.rootUntil > 200, 'bandit rooted by #785 Iron Jaw');
    assert.equal(trJaw.sprung, true);

    const near = host.nearestOwnedTrap([5, 1.5, 4], [0, -0.5, 1], 2.5);
    assert.equal(near, trJaw, 'sprung #785 Iron Jaw is reclaimable');
    assert.equal(host.reclaimTrap(near, player), true);
    assert.equal(jawItem.stackCount, 2, '100% reclaimed into pack');

    // #787 Pitch Firepot detonated by arrow segment (r = 0.65m) spares Frontier v2 allies when aoeAllyFF === false
    damaged = [];
    const trPot = host.deployTrap(787, [10, 0, 10]);
    assert.ok(trPot);
    const hit = host.checkArrowHitsTrap(
      [8, 0.2, 10],
      [12, 0.2, 10],
      {
        foes: [
          { ...frontierWatchman, ai: { feet: [10.5, 0, 10.5] } },
          { ...bandit, ai: { feet: [10.5, 0, 10.5] } },
        ],
        arrowTemplate: 773,
      },
    );
    assert.ok(hit, 'arrow segment within 0.65m detonates #787 Pitch Firepot');
    assert.equal(damaged.length, 1, 'only hostile bandit damaged, Frontier Watchman spared');
    assert.equal(damaged[0].f.entity.name, 'Bandit');

    // Floating-origin offsetAll & QuickLoad clear()
    const trCal = host.deployTrap(786, [2, 0, 3]);
    host.offsetAll([100, 0, -50]);
    assert.deepEqual(trCal.pos, [102, 0, -47]);
    host.clear();
    assert.equal(host.activeTrapCount(), 0);
    assert.equal(activeWayHudChips(player).length, 0);
    host.dispose();
  });

  it('verifies Fletching (15-20/30 + Fletch x5), 71-region Shop Stock, Arena Quiver, Bivouac, Field-Dress & CycleArrow EOF', () => {
    const player = makePlayer(10);
    swearRangerAtRank(player, 2);

    // Fletching: 15..20 for Ranger, 30 with Bowyer / #764 Wyrd Pitch, Fletch x5
    const twigs = { templateIndex: 8, stackCount: 6 };
    assert.equal(fletchYield(twigs), 15);
    assert.equal(fletchYield(twigs, { spec50: 'bowyer' }), 30);
    assert.equal(fletchYield(twigs, { wyrdPitch: true }), 30);
    const list = [twigs];
    const b5 = fletchBatch5(twigs, list);
    assert.equal(b5.count, 75, 'Fletch x5 crafts 75 arrows in 1 click');
    const cArr = fletchCustomArrow(771, list, { wyrdPitch: true });
    assert.equal(cArr.count, 30);

    // 71-region Shop Stock
    const ws = stockShopShelf({ buildingType: BUILDING_TYPES.WeaponSmith, quality: 14 }, player, { rolls: () => 0.99, shelfIndex: 0 });
    assert.ok(ws.some((it) => it.templateIndex === 770), 'WeaponSmith stocks #770 Broadhead');
    assert.ok(ws.some((it) => it.templateIndex === 771), 'WeaponSmith stocks #771 Silver-Bodkin');
    assert.ok(ws.some((it) => it.templateIndex === 785), 'WeaponSmith stocks #785 Iron Jaw');

    // Arena Quiver refund includes #770..#775
    assert.ok(QUIVER_TEMPLATES.includes(771));
    const qItems = [createRangerArrow(771, 10, { ensureArt: false })];
    const mark = markQuiver(qItems);
    qItems[0].stackCount = 6;
    assert.equal(refundQuiver(qItems, mark, new Map([[771, 4]])), 4);
    assert.equal(qItems[0].stackCount, 10);

    // Scout's Bivouac (Rank II+): 0 stiffHours, 0.5x ambushes (0.25x with Wild-Bond), clears noWildSleep in temperate weather
    const roughCost = restCost(REST_KIND.Rough);
    assert.equal(roughCost.stiffHours, 0);
    assert.equal(roughCost.encounters, 1); // 2 * 0.5 = 1
    const guardedCost = restCost(REST_KIND.Rough, undefined, { bivouac: true, wildBondGuard: true });
    assert.equal(guardedCost.encounters, 0.5); // 2 * 0.25 = 0.5
    assert.equal(restBlock({ tempWord: 'comfortable', noWildSleep: true }), null, 'bivouac clears temperate noWildSleep');
    assert.ok(restBlock({ tempWord: 'freezing', noWildSleep: true }), 'still blocks freezing without fire');

    // Field-Dress on beast corpse (once per corpse)
    const wolfCorpse = { mobileType: 1, entity: { mobileType: 1, name: 'Wolf' } };
    assert.equal(canFieldDressCorpse(wolfCorpse), true);
    const fd = fieldDressCorpse(wolfCorpse, player);
    assert.equal(fd.ok, true);
    assert.equal(canFieldDressCorpse(wolfCorpse), false, 'cannot field-dress same corpse twice');

    // CycleArrow appended strictly at EOF of ACTIONS & PORT_ACTIONS
    assert.equal(ACTIONS[ACTIONS.length - 1], 'CycleArrow');
    assert.equal(ACTIONS[43], 'AutoRun', 'DFU classic indices untouched');
    assert.ok(PORT_ACTIONS.includes('CycleArrow'));
  });

  it('regression: Broadhead bleed safety, Pitch-Fire/Hoarfrost AoE splash, Interrupt K_ARROW inside dealDamage, Flare hit & createCamps relight', () => {
    const player = makePlayer(14);
    swearRangerAtRank(player, 3);
    const bow = createWeapon(WEAPONS.Long_Bow, WEAPON_MATERIALS.Steel, () => 0);

    // 1. Broadhead (#770) must NOT call hitEffects.bleed(bloodAt, obj) (would crash real hitEffects.bleed(dt, bodies, view))
    //    AND must queue a real pause-safe bleed DoT ticked by tickAetherFlares!
    const bandit = {
      dead: false,
      allied: false,
      hostile: true,
      entity: { isPlayer: false, isClass: true, name: 'Bandit', health: 100, maxHealth: 100, armorValues: [100, 100, 100, 100, 100, 100, 100], stats: { agility: 40, luck: 40, speed: 40, endurance: 40 }, level: 5 },
      ai: { feet: [10, 0, 10], yaw: 0, height: 1.8, moving: false, slowUntil: 0, slowMult: 1 },
    };
    const strictHitEffects = {
      showBloodSplash: () => {},
      bleed: (dt, bodies) => {
        if (!Array.isArray(bodies)) throw new TypeError('bodies is not iterable');
      },
    };
    const dotHits = [];
    playerArrowHitFoe(
      { pos: [10, 1, 10], dir: [0, 0, 1], weapon: bow, arrowTemplate: 770 },
      bandit,
      {
        playerEntity: player,
        playerFeet: [0, 0, 0],
        hitEffects: strictHitEffects,
        dealDamage: (f, d) => { f.entity.health -= d; },
        rolls: () => 0.1,
      },
    );
    tickAetherFlares(2.1, { paused: false, dealDamage: (f, d) => { dotHits.push({ f, d }); } });
    assert.ok(dotHits.length >= 2, 'Broadhead bleed DoT ticks damage over time');

    // 2. Interrupt K_ARROW (1.3 for Silver-Bodkin #771 on winding foe) is active INSIDE dealDamage via blowK()!
    let kInsideDealDamage = 0;
    const windingFoe = {
      dead: false,
      entity: { isPlayer: false, isClass: true, name: 'Knight', health: 120, maxHealth: 120, armorValues: [60, 60, 60, 60, 60, 60, 60], stats: { agility: 40, luck: 40, speed: 40, endurance: 40 }, level: 8 },
      ai: { feet: [10, 0, 10], yaw: 0, height: 1.8, _tac: { state: 'windup', blow: { kind: 'heavy' } } },
    };
    playerArrowHitFoe(
      { pos: [10, 1, 10], dir: [0, 0, 1], weapon: bow, arrowTemplate: 771, cadence: { isSweetSpot: true } },
      windingFoe,
      {
        playerEntity: player,
        playerFeet: [0, 0, 0],
        dealDamage: () => { kInsideDealDamage = blowK({ kind: 'arrow' }); },
        rolls: () => 0.1,
      },
    );
    assert.equal(kInsideDealDamage, 1.3, 'Silver-Bodkin interrupt K_ARROW (1.3) applies inside dealDamage');

    // 3. Pitch-Fire (#773) AoE splash damages nearby hostile foe & spares Frontier v2 ally
    const nearbyBandit = {
      dead: false,
      allied: false,
      hostile: true,
      entity: { name: 'Raider', health: 100, maxHealth: 100 },
      ai: { feet: [11.5, 0, 10], yaw: 0, height: 1.8 },
    };
    const nearbyWatch = {
      dead: false,
      allied: true,
      hostile: false,
      crimeOnAssault: true,
      entity: { name: 'Watchman', health: 100, maxHealth: 100 },
      ai: { feet: [11.0, 0, 10], yaw: 0, height: 1.8 },
    };
    const splashLog = [];
    playerArrowHitFoe(
      { pos: [10, 1, 10], dir: [0, 0, 1], weapon: bow, arrowTemplate: 773 },
      bandit,
      {
        playerEntity: player,
        playerFeet: [0, 0, 0],
        splashFoes: [bandit, nearbyBandit, nearbyWatch],
        dealDamage: (f, d) => splashLog.push({ name: f.entity.name, d }),
        rolls: () => 0.1,
      },
    );
    assert.ok(splashLog.some((x) => x.name === 'Raider'), 'Pitch-Fire splash hits nearby hostile foe');
    assert.equal(splashLog.some((x) => x.name === 'Watchman'), false, 'Pitch-Fire splash spares Frontier ally');

    // 4. Aether-Flare (#775) direct foe hit spawns light; createCamps { rec, owner } wrapper relights cleanly
    clearAetherFlares();
    playerArrowHitFoe(
      { pos: [10, 1, 10], dir: [0, 0, 1], weapon: bow, arrowTemplate: 775 },
      bandit,
      { playerEntity: player, playerFeet: [0, 0, 0], dealDamage: () => {}, rolls: () => 0.1 },
    );
    assert.equal(activeAetherFlareLights().length, 1, 'Aether-Flare direct foe hit spawns light');

    const wrappedCamp = { owner: null, rec: { kind: 'fire', pos: [10, 0, 10], litUntil: 50, wear: 2, fuel: true } };
    const relitWrap = tryRelightPlayerCampfire([10.5, 0, 10.2], [wrappedCamp], { nowMin: 200 });
    assert.equal(relitWrap, wrappedCamp, 'supports createCamps { rec, owner } entries');
    assert.equal(wrappedCamp.rec.litUntil, 200 + FIRE_MINUTES);

    // 5. Classic HUD arrowCountLabel returns normalized [0..1] WebGL RGBA + cssColor without enhancedHud registration
    player.equip.slots[EQUIP_SLOTS.RightHand] = bow;
    addItem(player.items, createRangerArrow(770, 10, { ensureArt: false }));
    setSelectedArrowTemplate(770);
    const classicLbl = arrowCountLabel(player, false, { enabled: true, leftHand: false });
    assert.ok(classicLbl && classicLbl.color.every((c) => c >= 0 && c <= 1), 'Classic HUD color is normalized [0..1]');
    assert.ok(typeof classicLbl.cssColor === 'string' && classicLbl.cssColor.startsWith('rgb('), 'DOM cssColor provided');
  });

  it('regression: Field Fletching inventory UI (Wood & #131), custom arrow Use selection, Way Primers in shops, TrapHost bleed/burst/chip isolation, Field-Dress deeds & paused investigate', () => {
    const player = makePlayer(10);
    swearRangerAtRank(player, 2);

    // 1. Inventory Use on Wood opens Field Fletching chooseTarget menu with Fletch x5 & unlocked custom arrows
    const twigs = { templateIndex: 8, stackCount: 6 };
    addItem(player.items, twigs);
    const menu = useItem(twigs, player.items, { entity: player, localItems: player.items, chooseTarget: true });
    assert.equal(menu.kind, 'chooseTarget', 'Ranger using Wood in inventory opens Field Fletching choices');
    assert.ok(menu.targets.some((x) => x.batchCount === 5), 'Fletch x5 option present');
    assert.ok(menu.targets.some((x) => x.arrowTemplate === 773), 'Rank II Pitch-Fire option present');
    const pitchTarget = menu.targets.find((x) => x.arrowTemplate === 773);
    const crafted = useItem(twigs, player.items, { entity: player, localItems: player.items, target: pitchTarget, chooseTarget: false });
    assert.equal(crafted.arrowTemplate, 773);
    assert.equal(crafted.count, 15);

    // 2. Using a custom arrow (#773) from inventory/hotbar selects it in quiver
    const pfStack = player.items.find((it) => it.templateIndex === 773);
    assert.ok(pfStack);
    const selRes = useItem(pfStack, player.items, { entity: player, localItems: player.items });
    assert.equal(selRes.kind, 'text');
    assert.equal(getSelectedArrowTemplate(), 773, 'Using custom arrow selects it in quiver');

    // 3. Using #131 Standard Arrows with chooseTarget offers switching back & Field Fletching
    const stdStack = { ...createWeapon(ARROW_TEMPLATE, 0, () => 0), stackCount: 10 };
    addItem(player.items, stdStack);
    const stdMenu = useItem(stdStack, player.items, { entity: player, localItems: player.items, chooseTarget: true });
    assert.equal(stdMenu.kind, 'chooseTarget', 'Using #131 in inventory with wood opens Field Fletching / Select Standard');
    const hotbarStd = useItem(stdStack, player.items, { entity: player, localItems: player.items, chooseTarget: false });
    assert.equal(hotbarStd.kind, 'text');
    assert.equal(getSelectedArrowTemplate(), 131, 'Hotbar press on #131 switches quiver back to standard arrows');

    // 4. Way Primers stocked in General Store & Bookseller (organic discovery!)
    const gs = stockShopShelf({ buildingType: BUILDING_TYPES.GeneralStore, quality: 10 }, player, { rolls: () => 0.99, shelfIndex: 0 });
    const bs = stockShopShelf({ buildingType: BUILDING_TYPES.Bookseller, quality: 10 }, player, { rolls: () => 0.99, shelfIndex: 0 });
    assert.ok(gs.some((it) => it.templateIndex === 860) && gs.some((it) => it.templateIndex === 861), 'GeneralStore stocks Druid #860 & Ranger #861 primers');
    assert.ok(bs.some((it) => it.templateIndex === 860) && bs.some((it) => it.templateIndex === 861), 'Bookseller stocks Druid #860 & Ranger #861 primers');

    // 5. TrapHost: SpellImpactFx.burst() called, #785 Iron Jaw 8s bleed ticks, and dungeon dispose does NOT nuke exterior HUD chip!
    const bursts = [];
    const trapDmgs = [];
    const extTraps = createRangerTrapHost({
      playerEntity: () => player,
      playerPos: () => [0, 0, 0],
      impactFx: () => ({ burst: (kind, pos, opts) => bursts.push({ kind, pos, opts }) }),
      dealDamage: (f, d, opts) => trapDmgs.push({ d, source: opts?.source }),
    });
    const dunTraps = createRangerTrapHost({ playerEntity: () => player, playerPos: () => [0, 0, 0] });
    extTraps.deployTrap(785, [5, 0, 5]);
    dunTraps.dispose();
    assert.equal(activeWayHudChips(player).length, 1, 'disposing dungeon trapHost never deletes exterior trap HUD chip');

    const foe = { dead: false, allied: false, hostile: true, ai: { feet: [5.1, 0, 5.1], rootUntil: 0, moving: true }, entity: { name: 'Wolf', health: 100, maxHealth: 100 } };
    extTraps.tick(0.1, { foes: [foe], playerPos: [0, 0, 0], nowS: 300 });
    extTraps.tick(2.1, { foes: [foe], playerPos: [0, 0, 0], nowS: 302.1 });
    assert.ok(trapDmgs.some((x) => x.source === 'trapBleed'), '#785 Iron Jaw 8s bleed ticks damage over time');

    extTraps.deployTrap(787, [10, 0, 10]);
    extTraps.checkArrowHitsTrap([9, 0.2, 10], [11, 0.2, 10], { foes: [foe], arrowTemplate: 773 });
    assert.ok(bursts.some((b) => b.kind === 'fire'), 'Pitch Firepot invokes SpellImpactFx.burst("fire", ...)');
    extTraps.dispose();

    // 6. Field-Dress awards actual Ranger field deeds (fixed recordWayDeed arg shape!)
    const deedsBefore = getWaysState().sworn.ranger.deeds;
    const bearCorpse = { mobileType: 5, entity: { mobileType: 5, name: 'Grizzly Bear' } };
    assert.equal(fieldDressCorpse(bearCorpse, player).ok, true);
    assert.ok(getWaysState().sworn.ranger.deeds > deedsBefore, 'Field-Dress awards Ranger field deeds');

    // 7. EnemyAI.investigate() survives pause without being cleared!
    const mockCollider = {
      raycastHit: () => ({ dist: Infinity, hit: false }),
      raycast: () => Infinity,
      capsuleCast: () => ({ dist: Infinity, hit: false }),
      heightAt: () => 0,
      move: (p) => ({ pos: p, grounded: true, sides: false }),
    };
    const motor = new EnemyAI(mockCollider, [0, 0, 0], 0);
    motor.investigate([12, 0, 0], { durationS: 6, pace: 0.65 });
    // Player is behind the foe at -Z (unseen), game is paused -> _investigate MUST survive!
    motor._step(0.05, [0, 0, -50], null, false, true);
    assert.ok(motor._investigate, 'pausing the game does NOT cancel ai._investigate');
    // When player steps in front and is spotted -> _investigate MUST cancel immediately!
    motor._step(0.05, [0, 0, 10], null, false, false);
    assert.equal(motor._investigate, null, 'spotting the player cancels ai._investigate immediately');
  });

  it('regression (#4a, #5a, consumption): wall/ground #773/#774 AoE burst, bowCadenceFovRad zoom, #764 fletch consumption & #761 mid-toss drop', () => {
    const player = makePlayer(14);
    swearRangerAtRank(player, 3);
    const bow = createWeapon(WEAPONS.Long_Bow, WEAPON_MATERIALS.Steel, () => 0);

    // 1. #4a: Wall hit with #773 Pitch-Fire bursts 2.5m fire + burn, spares Frontier ally, honors aoeSelfFriendlyFire
    const quadIdx = new Uint32Array([0, 1, 2, 0, 2, 3]);
    const I = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
    const wallCollider = new Collider(() => 0);
    wallCollider.addMesh('wall', new Float32Array([-5, -5, 5, 5, -5, 5, 5, 5, 5, -5, 5, 5]), quadIdx, I);
    const raider = { dead: false, allied: false, hostile: true, entity: { name: 'Raider', health: 100, maxHealth: 100, fatigue: 100 * FATIGUE_MULTIPLIER }, ai: { feet: [1.0, 0, 4.8], slowUntil: 0, slowMult: 1 } };
    const watchman = { dead: false, allied: true, hostile: false, crimeOnAssault: true, entity: { name: 'Watchman', health: 100, maxHealth: 100 }, ai: { feet: [0.5, 0, 4.8], slowUntil: 0, slowMult: 1 } };
    const surfHits = [];
    let selfDmgs = 0;
    setPref('aoeAllyFriendlyFire', false);
    setPref('aoeSelfFriendlyFire', false);

    const flight = new ArrowFlight({ getGpuMesh: () => null, collider: wallCollider });
    flight.fire([0, 1.5, 3.8], [0, 0, 1], { fromPlayer: true, weapon: bow, arrowTemplate: 773, muzzle: { world: [0, 1.5, 3.8] } });
    for (let i = 0; i < 20 && flight.arrows.some((a) => !a.dead); i++) {
      flight.update(0.05, {
        playerEntity: player,
        playerFeet: [0, 0, 3.8],
        foeTargets: [{ feet: raider.ai.feet, ref: raider }, { feet: watchman.ai.feet, ref: watchman }],
        onSurfaceArrowDamage: (f, d) => surfHits.push({ name: f.entity.name, d }),
        hurtPlayer: (d) => { selfDmgs += d; },
      });
    }
    assert.ok(surfHits.some((x) => x.name === 'Raider'), '#773 wall hit splashes nearby hostile foe');
    assert.equal(surfHits.some((x) => x.name === 'Watchman'), false, '#773 wall hit spares Frontier v2 ally');
    assert.equal(selfDmgs, 0, 'aoeSelfFriendlyFire=false spares player');

    // Enable aoeSelfFriendlyFire & test #774 Hoarfrost ground burst (slow + fatigue drain + self dmg)
    setPref('aoeSelfFriendlyFire', true);
    const frostHits = [];
    const frostRes = burstElementalArrowAt(774, [1.2, 0, 4.8], {
      playerEntity: player,
      playerFeet: [1.5, 0, 4.8],
      foes: [raider, watchman],
      dealDamage: (f, d) => frostHits.push({ name: f.entity.name, d }),
      hurtPlayer: (d) => { selfDmgs += d; },
      nowS: 500,
    });
    assert.equal(frostRes.hitCount, 1);
    assert.equal(frostRes.selfHit, true);
    assert.ok(selfDmgs > 0, 'aoeSelfFriendlyFire=true applies self splash damage');
    assert.equal(raider.ai.slowMult, 0.70, '#774 surface burst slows nearby foe');
    assert.ok(raider.entity.fatigue < 100 * FATIGUE_MULTIPLIER, '#774 surface burst drains foe fatigue');

    // 2. #5a: Hunter's Cadence -6 deg draw camera FOV zoom honors combatFeel & prefersReducedMotion
    resetBowCadence();
    setPref('combatFeel', 'modern');
    setPref('dffWayRangerBow', 'full');
    updateBowDrawCadence(0.8, { drawing: true, bowDrawback: true, weapon: bow, entity: player });
    const fovZoom = bowCadenceFovRad();
    assert.ok(fovZoom < -0.05 && fovZoom >= (-6.01 * Math.PI) / 180, `expected smooth negative FOV rad, got ${fovZoom}`);
    setPref('combatFeel', 'off');
    assert.equal(bowCadenceFovRad(), 0, 'combatFeel=off zeroes bow cadence FOV zoom');
    setPref('combatFeel', 'modern');
    resetBowCadence();
    assert.equal(bowCadenceFovRad(), 0, 'resetBowCadence zeroes FOV zoom');

    // 3. Fletching consumption: carrying #764 Wyrd Pitch consumes 1x #764 when boosting standard arrows & grants craft deeds
    const twigs = { templateIndex: 8, stackCount: 2 };
    const pitch = { templateIndex: 764, stackCount: 2 };
    player.items = [twigs, pitch];
    const deedsBefore = getWaysState().sworn.ranger.deeds;
    const fletched = useItem(twigs, player.items, { entity: player, localItems: player.items });
    assert.equal(fletched.count, 30, '#764 boosts fletched batch to 30');
    assert.equal(pitch.stackCount, 1, '1x #764 Wyrd Pitch was actually consumed (never infinite 30x!)');
    assert.ok(getWaysState().sworn.ranger.deeds > deedsBefore, 'Ranger fletching grants craft deeds');

    // 4. Trap arming rejects missing trap item
    assert.equal(beginTrapArming(createRangerTrap(785, 1, { ensureArt: false }), { ...player, items: [] }).reason, 'missing');
  });
});
