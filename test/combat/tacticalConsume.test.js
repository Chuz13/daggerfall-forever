import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';

import {
  TACTICAL_CONSUME_DURATION_S,
  TACTICAL_CONSUME_SPEED_MULT,
  tacticalConsumablesOn,
  isTacticalConsuming,
  tacticalConsumeSpeedMult,
  tacticalConsumeHandsDip,
  stepTacticalConsume,
  cancelTacticalConsume,
  resetTacticalConsume,
  drawTacticalConsumeHud,
} from '../../src/combat/tacticalConsume.js';
import { useItem } from '../../src/systems/useItem.js';
import { makePotion, POTION_RECIPES, potionRecipeKey, ELIXIR_OF_UNLIFE_KEY } from '../../src/systems/potions.js';
import { setItemFields } from '../../src/systems/item/itemTemplates.js';
import { createSurvivalItem, TEMPLATE } from '../../src/systems/survival/items.js';
import { FOOD_STAGE } from '../../src/systems/survival/food.js';
import { survivalOf } from '../../src/systems/survival/needs.js';
import { SKILLS } from '../../src/systems/skills.js';
import { installRoleplayRealismModules } from '../../src/systems/roleplayRealismItems/rriInstall.js';
import { BANDAGE_TEMPLATE } from '../../src/systems/roleplayRealismItems/rriRealism.js';
import { setModSetting, modSetting } from '../../src/systems/modSettings.js';
import { blockProfileFor } from '../../src/combat/activeBlock.js';
import { applyPlayerStagger, clearPlayerStagger } from '../../src/systems/blowEffects.js';
import { getPref, setPref } from '../../src/systems/uiPrefs.js';
import { FEATURES, checkFeature } from '../../src/systems/features.js';
import { whereIs } from '../../src/ui/settings/settingsMap.js';
import { mintEsRelic } from '../../src/systems/esRelics/esRelics.js';
import { setPvpFight, resetPvpPotions } from '../../src/combat/pvpPotions.js';

installRoleplayRealismModules();

function makeHealingPotion() {
  const rec = POTION_RECIPES.find((r) => r.name === 'healing');
  return setItemFields(makePotion(potionRecipeKey(rec.ingredients)));
}

function makeBandage() {
  return setItemFields({
    group: 'UselessItems2',
    templateIndex: BANDAGE_TEMPLATE,
    currentCondition: 100,
    maxCondition: 100,
    stackCount: 2,
  });
}

describe('Tactical Real-Time Combat Consumables (feat:tactical-consumables)', () => {
  const origPref = getPref('tacticalConsumables');
  const origRriEnabled = modSetting('roleplay-realism-items', 'Enabled');
  const origRriBandage = modSetting('roleplay-realism-items', 'bandaging');

  beforeEach(() => {
    resetTacticalConsume({ clearHost: true });
    clearPlayerStagger();
    resetPvpPotions();
    setPref('tacticalConsumables', false);
  });

  afterEach(() => {
    resetTacticalConsume({ clearHost: true });
    clearPlayerStagger();
    resetPvpPotions();
    setPref('tacticalConsumables', origPref);
    setModSetting('roleplay-realism-items', 'Enabled', origRriEnabled);
    setModSetting('roleplay-realism-items', 'bandaging', origRriBandage);
  });

  it('registers feat:tactical-consumables under Combat > Rules & armour with default Off', () => {
    const entry = FEATURES.find((f) => f.id === 'tactical-consumables');
    assert.ok(entry, 'feature entry exists');
    assert.deepEqual(checkFeature(entry), [], 'passes checkFeature');
    assert.equal(entry.control.initial, false);
    assert.equal(tacticalConsumablesOn(), false);
    const loc = whereIs('feat:tactical-consumables');
    assert.equal(loc?.tab?.id, 'combat');
    assert.equal(loc?.section?.id, 'rules');
  });

  it('stays instant when toggle is Off even in combat', () => {
    setPref('tacticalConsumables', false);
    const potion = makeHealingPotion();
    const pack = [potion];
    let drank = 0;
    const res = useItem(potion, pack, {
      entity: { health: 20, maxHealth: 100, items: pack },
      drinkPotion: () => { drank++; return 'Healing'; },
      tacticalHost: { inCombat: () => true },
    });
    assert.equal(res.kind, 'potion');
    assert.equal(drank, 1);
    assert.equal(pack.length, 0);
    assert.equal(isTacticalConsuming(), false);
  });

  it('stays instant outside combat when toggle is On', () => {
    setPref('tacticalConsumables', true);
    const potion = makeHealingPotion();
    const pack = [potion];
    let drank = 0;
    const res = useItem(potion, pack, {
      entity: { health: 20, maxHealth: 100, items: pack },
      drinkPotion: () => { drank++; return 'Healing'; },
      tacticalHost: { inCombat: () => false },
    });
    assert.equal(res.kind, 'potion');
    assert.equal(drank, 1);
    assert.equal(pack.length, 0);
    assert.equal(isTacticalConsuming(), false);
  });

  it('channels potions for 1.3s unpaused in combat, freezes on pause, locks block, slows movement, and commits at end', () => {
    setPref('tacticalConsumables', true);
    const potion = makeHealingPotion();
    const pack = [potion];
    const entity = { health: 20, maxHealth: 100, items: pack };
    let drank = 0;
    const host = { inCombat: () => true, isClimbing: () => false };

    const res = useItem(potion, pack, {
      entity,
      drinkPotion: () => { drank++; return 'Healing'; },
      tacticalHost: host,
    });
    assert.equal(res.kind, 'consuming');
    assert.equal(res.consumeKind, 'potion');
    assert.equal(res.closesWindow, true);
    assert.equal(res.popToHUD, true);
    assert.equal(drank, 0);
    assert.equal(pack.length, 1);
    assert.equal(isTacticalConsuming(), true);
    assert.equal(tacticalConsumeSpeedMult(), TACTICAL_CONSUME_SPEED_MULT);
    assert.equal(blockProfileFor(entity, null, null), null);

    // Paused time must not advance the channel
    stepTacticalConsume(0.8, { paused: true, entity });
    assert.equal(isTacticalConsuming(), true);
    assert.equal(drank, 0);

    // Second use while busy is refused
    const second = useItem(potion, pack, {
      entity,
      drinkPotion: () => { drank++; return 'Healing'; },
      tacticalHost: host,
    });
    assert.equal(second.kind, 'refused');
    assert.equal(second.refused, true);

    // Advance 0.6s live: still consuming, hands lowered
    for (let i = 0; i < 6; i++) stepTacticalConsume(0.1, { paused: false, entity });
    assert.equal(isTacticalConsuming(), true);
    assert.ok(tacticalConsumeHandsDip() > 0.2, 'hands dip during channel');
    assert.equal(drank, 0);

    // Finish remaining 0.7s -> commits
    for (let i = 0; i < 8; i++) stepTacticalConsume(0.1, { paused: false, entity });
    assert.equal(isTacticalConsuming(), false);
    assert.equal(drank, 1);
    assert.equal(pack.length, 0);
    assert.equal(tacticalConsumeSpeedMult(), 1);
  });

  it('channels food, waterskin, and RRI bandages identically in combat', () => {
    setPref('tacticalConsumables', true);
    setModSetting('roleplay-realism-items', 'Enabled', true);
    setModSetting('roleplay-realism-items', 'bandaging', true);

    const host = { inCombat: () => true, isClimbing: () => false };

    // Food (Bread) — seed survival at minute 0 so at minute 10000 Veteran rules allow eating
    const bread = createSurvivalItem(TEMPLATE.Bread, { stackCount: 1 });
    const entity = {
      health: 40,
      maxHealth: 100,
      skills: { [SKILLS.Medical]: 60 },
      items: [bread],
    };
    survivalOf(entity, 0);
    const rFood = useItem(bread, entity.items, { entity, nowMinute: 10000, tacticalHost: host });
    assert.equal(rFood.kind, 'consuming');
    assert.equal(rFood.consumeKind, 'food');
    assert.equal(entity.items.length, 1);
    for (let i = 0; i < 14; i++) stepTacticalConsume(0.1, { paused: false, entity });
    assert.equal(entity.items.length, 0);

    // Waterskin
    const skin = createSurvivalItem(TEMPLATE.Waterskin);
    const startWater = skin.water;
    entity.items.push(skin);
    const rWater = useItem(skin, entity.items, { entity, tacticalHost: host });
    assert.equal(rWater.kind, 'consuming');
    assert.equal(rWater.consumeKind, 'drink');
    assert.equal(skin.water, startWater);
    for (let i = 0; i < 14; i++) stepTacticalConsume(0.1, { paused: false, entity });
    assert.ok(skin.water < startWater, 'waterskin drained on commit');

    // RRI Bandage
    const bandage = makeBandage();
    entity.items.push(bandage);
    const rBand = useItem(bandage, entity.items, { entity, tacticalHost: host });
    assert.equal(rBand.kind, 'consuming');
    assert.equal(rBand.consumeKind, 'bandage');
    assert.equal(entity.health, 40);
    assert.equal(bandage.stackCount, 2);
    for (let i = 0; i < 14; i++) stepTacticalConsume(0.1, { paused: false, entity });
    assert.ok(entity.health > 40, 'bandage healed on commit');
    assert.equal(bandage.stackCount, 1);
  });

  it('cancels without consuming item on hard stagger, paralysis, or manual cancel', () => {
    setPref('tacticalConsumables', true);
    const potion = makeHealingPotion();
    const pack = [potion];
    const entity = { health: 50, maxHealth: 100, items: pack };
    let drank = 0;
    const host = { inCombat: () => true };

    // Stagger interruption
    useItem(potion, pack, { entity, drinkPotion: () => { drank++; return 'Healing'; }, tacticalHost: host });
    assert.equal(isTacticalConsuming(), true);
    applyPlayerStagger({ entity, bypassGuard: true, skipShake: true });
    stepTacticalConsume(0.05, { paused: false, entity });
    assert.equal(isTacticalConsuming(), false);
    assert.equal(drank, 0);
    assert.equal(pack.length, 1);

    // Paralysis interruption
    clearPlayerStagger(entity);
    useItem(potion, pack, { entity, drinkPotion: () => { drank++; return 'Healing'; }, tacticalHost: host });
    assert.equal(isTacticalConsuming(), true);
    stepTacticalConsume(0.05, { paused: false, entity, paralyzed: true });
    assert.equal(isTacticalConsuming(), false);
    assert.equal(drank, 0);
    assert.equal(pack.length, 1);

    // Explicit cancel (e.g. re-opening inventory)
    useItem(potion, pack, { entity, drinkPotion: () => { drank++; return 'Healing'; }, tacticalHost: host });
    assert.equal(isTacticalConsuming(), true);
    assert.equal(cancelTacticalConsume(), true);
    assert.equal(isTacticalConsuming(), false);
    assert.equal(drank, 0);
    assert.equal(pack.length, 1);
  });

  it('refuses while climbing and keeps special bottles, ES Relics, and quest items instant', () => {
    setPref('tacticalConsumables', true);
    const potion = makeHealingPotion();
    const pack = [potion];
    const entity = { health: 50, maxHealth: 100, items: pack };

    const climbingRes = useItem(potion, pack, {
      entity,
      drinkPotion: () => 'Healing',
      tacticalHost: { inCombat: () => true, isClimbing: () => true },
    });
    assert.equal(climbingRes.kind, 'refused');
    assert.equal(isTacticalConsuming(), false);

    // Elixir of Unlife bypasses channel
    const elixir = setItemFields(makePotion(ELIXIR_OF_UNLIFE_KEY));
    pack.push(elixir);
    const elixirRes = useItem(elixir, pack, {
      entity,
      tacticalHost: { inCombat: () => true },
    });
    assert.equal(elixirRes.kind, 'potion');
    assert.equal(elixirRes.potion, 'Elixir of Unlife');
    assert.equal(isTacticalConsuming(), false);

    // ES Relic (The White Phial) bypasses channel
    const phial = mintEsRelic('white-phial');
    pack.push(phial);
    const phialRes = useItem(phial, pack, {
      entity,
      chooseTarget: true,
      tacticalHost: { inCombat: () => true },
    });
    assert.notEqual(phialRes.kind, 'consuming');
    assert.equal(isTacticalConsuming(), false);

    // Quest-marked bottle bypasses channel
    const questBottle = makeHealingPotion();
    questBottle.questItem = true;
    pack.push(questBottle);
    let qDrank = 0;
    const qRes = useItem(questBottle, pack, {
      entity,
      drinkPotion: () => { qDrank++; return 'Healing'; },
      tacticalHost: { inCombat: () => true },
    });
    assert.equal(qRes.kind, 'potion');
    assert.equal(qDrank, 1);
    assert.equal(isTacticalConsuming(), false);
  });

  it('lets immediate refusals (putrid food, empty waterskin, pvpPotionRefusal) refuse immediately', () => {
    setPref('tacticalConsumables', true);
    const host = { inCombat: () => true };
    const entity = { health: 50, maxHealth: 100, items: [] };

    const putridBread = createSurvivalItem(TEMPLATE.Bread);
    putridBread.foodStage = FOOD_STAGE.Putrid;
    const rPutrid = useItem(putridBread, [putridBread], { entity, tacticalHost: host });
    assert.notEqual(rPutrid.kind, 'consuming');
    assert.equal(isTacticalConsuming(), false);

    const emptySkin = createSurvivalItem(TEMPLATE.Waterskin);
    emptySkin.water = 0;
    const rEmpty = useItem(emptySkin, [emptySkin], { entity, tacticalHost: host });
    assert.equal(rEmpty.kind, 'empty');
    assert.equal(isTacticalConsuming(), false);

    setPvpFight(true);
    const p1 = makeHealingPotion();
    const p2 = makeHealingPotion();
    useItem(p1, [p1], { entity, drinkPotion: () => 'Healing', tacticalHost: { inCombat: () => false } });
    const rPvp = useItem(p2, [p2], { entity, drinkPotion: () => 'Healing', tacticalHost: host });
    assert.equal(rPvp.kind, 'refused');
    assert.equal(isTacticalConsuming(), false);
  });

  it('draws zero-art HUD progress bar and pixel glyph cleanly', () => {
    setPref('tacticalConsumables', true);
    const potion = makeHealingPotion();
    useItem(potion, [potion], {
      entity: { health: 50, maxHealth: 100, items: [potion] },
      drinkPotion: () => 'Healing',
      tacticalHost: { inCombat: () => true },
    });
    stepTacticalConsume(0.4, { paused: false });
    const calls = [];
    const renderer = { drawScreenQuad: (...args) => calls.push(args) };
    drawTacticalConsumeHud(renderer, { width: 1280, height: 720 }, { cursorActive: false, scale: 1 });
    assert.ok(calls.length >= 10, `expected procedural glyph + progress bar quads, got ${calls.length}`);
    assert.ok(TACTICAL_CONSUME_DURATION_S === 1.3);
  });
});
