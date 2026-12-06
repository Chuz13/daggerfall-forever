import { test } from 'node:test';
import assert from 'node:assert/strict';

import '../../src/systems/professions/profTemplates.js';
import '../../src/systems/esRelics/esRelics.js';
import { BAG_TEMPLATE, BAG_ROW, BAG_BASE_PRICE, isBagItem } from '../../src/net/bagLaw.js';
import { mintEsRelic } from '../../src/systems/esRelics/esRelicsStore.js';
import { validEsRelicItem } from '../../src/systems/esRelics/esRelicsData.js';
import {
  templateByIndex,
  itemUseHandler,
  customTemplateCollisions,
  setItemFields,
} from '../../src/systems/item/itemTemplates.js';
import { templateGroups } from '../../src/systems/item/itemLaw.js';
import { repairItemLists } from '../../src/systems/save/save.js';
import { attachFactionRep } from '../../src/systems/faction/factionRep.js';
import { applyTransfer } from '../../src/systems/item/itemTransfer.js';
import { takeOneInto } from '../../src/systems/inventory.js';
import { filterByPage } from '../../src/ui/packPages.js';
import { applyAdventurerCorpseLoot, LIVING_ADVENTURER_LOOT } from '../../src/systems/living/adventurerGear.js';
import { equipItem, isEquipped } from '../../src/systems/equip.js';
import { createHorseCartRuntime } from '../../src/systems/horse/horseCart.js';
import { WAGON_MODE, TRANSPORT } from '../../src/systems/horse/horseCartLaw.js';
import { readSpellsStd, readSpellRecord, SPELL_RECORD_SIZE } from '../../src/formats/spellsStd.js';
import { PARTS, RATIO, WX0, WZ0 } from '../hccWorld.mjs';

test('Pass 1.1: Materials Bag (600) and Totem of Claw and Fang (702) have no collision and repairItemLists recovers 0.7.7 saves', () => {
  assert.equal(customTemplateCollisions().length, 0, 'no built-in custom template index collisions');

  const bagTpl = templateByIndex(BAG_TEMPLATE);
  assert.equal(bagTpl?.name, 'Materials Bag');
  assert.equal(bagTpl?.worldTextureArchive, 205);
  assert.equal(bagTpl?.worldTextureRecord, 44);
  assert.equal(bagTpl?.hasNoEncumbrance, true);
  assert.deepEqual(templateGroups(BAG_TEMPLATE), ['UselessItems2']);
  assert.equal(itemUseHandler(BAG_TEMPLATE), null);

  const totemTpl = templateByIndex(702);
  assert.equal(totemTpl?.name, 'Totem of Claw and Fang');
  assert.deepEqual(templateGroups(702), ['MiscItems']);
  const totem = mintEsRelic('totem-of-claw-and-fang');
  assert.equal(totem.templateIndex, 702);
  assert.equal(validEsRelicItem(totem), true);
  const useRes = itemUseHandler(702)(totem);
  assert.equal(useRes?.kind, 'text');
  assert.match(useRes?.text ?? '', /Totem of Claw and Fang/);

  // 1) Pre-0.7.7 Materials Bag
  const pre077Bag = {
    uid: 1,
    group: 'UselessItems2',
    templateIndex: 600,
    name: 'Materials Bag',
    value: 250,
    currentCondition: 0,
    maxCondition: 0,
  };
  // 2) Materials Bag bought during 0.7.7 (overwritten by Totem template 600)
  const corrupted077Bag = {
    uid: 2,
    group: 'UselessItems2',
    templateIndex: 600,
    name: 'Totem of Claw and Fang',
    value: 16000,
    currentCondition: 1500,
    maxCondition: 1500,
  };
  // 3) Legitimate Totem of Claw and Fang minted during 0.7.7 at templateIndex 600
  const saved077Totem = {
    uid: 3,
    group: 'MiscItems',
    templateIndex: 600,
    name: 'Totem of Claw and Fang',
    value: 16000,
    currentCondition: 1500,
    maxCondition: 1500,
    esArtifact: 'totem-of-claw-and-fang',
    enchantments: [],
  };

  repairItemLists([[pre077Bag, corrupted077Bag, saved077Totem]]);

  assert.equal(isBagItem(pre077Bag), true);
  assert.equal(pre077Bag.name, BAG_ROW.name);

  assert.equal(isBagItem(corrupted077Bag), true);
  assert.equal(corrupted077Bag.name, BAG_ROW.name);
  assert.equal(corrupted077Bag.value, BAG_BASE_PRICE);
  assert.equal(corrupted077Bag.currentCondition, 0);
  assert.equal(corrupted077Bag.maxCondition, 0);

  assert.equal(saved077Totem.templateIndex, 702);
  assert.equal(saved077Totem.group, 'MiscItems');
  assert.equal(validEsRelicItem(saved077Totem), true);

  // Idempotent on second run
  repairItemLists([[pre077Bag, corrupted077Bag, saved077Totem]]);
  assert.equal(saved077Totem.templateIndex, 702);
  assert.equal(corrupted077Bag.value, BAG_BASE_PRICE);
});

test('Pass 1.2: attachFactionRep refuses empty factionDict without consuming savedFactionRep', () => {
  const saved = { ids: [1], rep: [42], flags: [0], power: [50] };
  const entity = { savedFactionRep: saved, pendingFactionRep: [{ id: 1, amount: 5 }] };

  const resEmpty = attachFactionRep(entity, new Map());
  assert.equal(resEmpty, null);
  assert.equal(entity.factionRep, undefined);
  assert.deepEqual(entity.savedFactionRep, saved, 'savedFactionRep must not be deleted on empty dict');
  assert.equal(entity.pendingFactionRep.length, 1);

  const dict = new Map([[1, { id: 1, name: 'Test Faction', rep: 0, flags: 0, power: 10, parent: 0, children: [] }]]);
  const store = attachFactionRep(entity, dict);
  assert.ok(store);
  assert.equal(entity.savedFactionRep, undefined);
  assert.equal(store.dict.get(1).rep, 47);
});

test('Pass 1.3a: looting equipped ambush mini-boss items strips equipSlot so Pack tabs display them immediately', () => {
  const corpseEntity = { items: [], goldPieces: 25 };
  const dagger = setItemFields({ uid: 101, group: 'Weapons', templateIndex: 113, name: 'Steel Dagger', value: 20, currentCondition: 100, maxCondition: 100, weightInKg: 1 });
  const helm = setItemFields({ uid: 102, group: 'Armor', templateIndex: 102, name: 'Steel Helm', value: 40, currentCondition: 100, maxCondition: 100, weightInKg: 2 });
  equipItem(corpseEntity, dagger);
  equipItem(corpseEntity, helm);
  corpseEntity.items.push(dagger, helm);
  assert.equal(isEquipped(dagger), true);
  assert.equal(isEquipped(helm), true);

  // applyAdventurerCorpseLoot clears equipSlot on corpse items
  applyAdventurerCorpseLoot(corpseEntity, LIVING_ADVENTURER_LOOT.FULL);
  assert.equal(isEquipped(dagger), false);
  assert.equal(isEquipped(helm), false);

  // Defense in depth: even if an item still had equipSlot on transfer/takeOneInto, transfer strips it
  dagger.equipSlot = 'RightHand';
  helm.equipSlot = 'Head';
  const player = { items: [], goldPieces: 0 };

  applyTransfer(dagger, { amount: 1 }, corpseEntity.items, player.items, { entity: player, toPlayer: true });
  takeOneInto(player, corpseEntity.items, helm);

  assert.equal(isEquipped(dagger), false);
  assert.equal(isEquipped(helm), false);
  assert.equal(filterByPage(player.items, 'weapons').length, 1);
  assert.equal(filterByPage(player.items, 'armor').length, 1);
});

test('Pass 1.3b: deployed wagon stays visible across pixel boundaries without flickering', () => {
  let swPx = { x: 10, y: 20 };
  let gpsPx = { x: 11, y: 20 }; // player.pos vs cam.pos straddling a seam
  let wagonPx = { x: 9, y: 20 }; // deploySetback landed on adjacent pixel
  const w = { mode: TRANSPORT.Foot, pos: [0, 0.9, 0], yaw: 0, now: 0, weight: 0 };
  const phys = {
    now: () => w.now,
    raycastAll: (o, d, max) => (d[1] < 0 && o[1] >= 0 && o[1] <= max ? [{ point: [o[0], 0, o[2]], distance: o[1], normal: [0, 1, 0] }] : []),
    sphereCastClear: () => true,
    threats: () => [],
  };
  const rt = createHorseCartRuntime({
    ready: () => true,
    transport: { get: () => w.mode, set: (m) => { w.mode = m; }, hasCart: () => true, hasHorse: () => true, isOnShip: () => false, onDeck: () => false },
    player: { position: () => [...w.pos], forward: () => [0, 0, 1], movement: () => ({ position: [...w.pos], forward: [0, 0, 1] }) },
    gps: { worldX: () => WX0, worldZ: () => WZ0, scenePosition: () => [...w.pos], currentMapPixel: () => gpsPx },
    streaming: { isReady: () => true, isInit: () => false, mapPixelX: () => swPx.x, mapPixelY: () => swPx.y, ratio: () => RATIO },
    enterExit: { isPlayerInside: () => false, isPlayerInsideDungeon: () => false, isPlayerInsideBuilding: () => false, buildingKey: () => 0, dungeonId: () => 0 },
    entity: { wagonWeight: () => w.weight, wagonKgLimit: () => 750 },
    activateMode: () => 'grab',
    fadeInProgress: () => false,
    say: () => {},
    setMidScreenText: () => {},
    tooFarText: () => 'Too far',
    settings: () => ({}),
    actionPressed: () => false,
    now: () => w.now,
    travelOptionsActive: () => null,
    worldCoordToMapPixel: () => wagonPx,
    openInventoryWithWagon: () => {},
    log: { info: () => {}, warn: () => {}, error: () => {} },
    phys,
    presentation: {
      wagonParts: () => PARTS,
      horseArt: { ensureStationary: () => true, ensureWalk: () => {}, hasWalk: () => true },
      onChanged: () => {},
    },
  });

  rt.lateUpdate(0.016);
  rt.tryUseTransport(TRANSPORT.Cart);
  rt.lateUpdate(0.016);
  w.mode = TRANSPORT.Foot;
  rt.lateUpdate(0.016);
  assert.equal(rt.getSaveData().Mode, WAGON_MODE.Deployed);
  assert.ok(rt.view().deployed?.isGrounded, 'wagon stays grounded when pixel is adjacent (<=1) and gps/streaming straddle a seam');

  // When player moves > 1 pixel away, wagon should unload cleanly
  swPx = { x: 12, y: 20 };
  rt.lateUpdate(0.016);
  assert.equal(rt.view().deployed, null, 'wagon unloads when > 1 pixel away from streaming center');
});

test('Pass 1.4: readSpellsStd patches unpatched Steam/GOG Jumping spell (#38) from 32,-1 to 27,-1', () => {
  const bytes = new Uint8Array(SPELL_RECORD_SIZE);
  const v = new DataView(bytes.buffer);
  // 3 effects: [32, -1], [-1, -1], [-1, -1]
  v.setInt8(0, 32);
  v.setInt8(1, -1);
  v.setInt8(2, -1);
  v.setInt8(3, -1);
  v.setInt8(4, -1);
  v.setInt8(5, -1);
  // element=4, rangeType=0
  v.setUint8(6, 4);
  v.setUint8(7, 0);
  // name at offset 47 (6+1+1+2+4+9+9+15 = 47)
  const name = 'Jumping';
  for (let i = 0; i < name.length; i++) v.setUint8(47 + i, name.charCodeAt(i));
  v.setUint8(47 + 25, 1); // icon
  v.setUint8(47 + 26, 38); // index

  // Raw classic save reader stays untouched
  const raw = readSpellRecord(bytes, 0);
  assert.equal(raw.effects[0].type, 32);
  assert.equal(raw.effects[0].subType, -1);

  // Standard SPELLS.STD reader patches #38 to Jumping (27,-1)
  const [patched] = readSpellsStd(bytes);
  assert.equal(patched.index, 38);
  assert.equal(patched.effects[0].type, 27);
  assert.equal(patched.effects[0].subType, -1);
});
