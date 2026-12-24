import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DUNGEON_TYPES, LOCATION_TYPES } from '../../src/formats/mapsFile.js';
import { lairPlaceId, interiorBlocksOfRoll, HUGE_DAY_SIZE } from '../../src/world/tamrielDungeons.js';
import {
  OUTER_DUNGEON_REROLL_PREF,
  lairEpochOf,
  outerDungeonRerollDays,
  rollLairForEpoch,
  isLairDayRoll,
  sameDayRoll,
} from '../../src/world/dungeon/dungeonDayRoll.js';
import { richnessKeyOf, richnessOf, richerGold } from '../../src/world/dungeon/dungeonRichness.js';
import { dungeonSizeClass } from '../../src/world/dungeon/dungeonLabel.js';
import { dungeonSizeFor } from '../../src/world/smallerDungeons.js';
import { createDungeonDayLocks, STATIC_DAY_ROLL } from '../../src/scenes/dungeonDayLocks.js';
import { automapKeyOf } from '../../src/systems/automap/automap.js';
import { isSameInterior, makeAnchor, WORLD_CONTEXT } from '../../src/systems/teleportAnchor.js';
import { setPref, getPref } from '../../src/systems/uiPrefs.js';
import { FEATURES, checkFeature } from '../../src/systems/features.js';
import { whereIs } from '../../src/ui/settings/settingsMap.js';
import { goldStack } from '../../src/systems/inventory.js';

const LAIR_ID = lairPlaceId(1234);
const BAY_ID = 12345;

test('outer dungeon rerolls: deterministic epoch rolling, huge size, cemetery clamp, and off switch', () => {
  const saved = getPref(OUTER_DUNGEON_REROLL_PREF);
  try {
    setPref(OUTER_DUNGEON_REROLL_PREF, '14');
    assert.equal(outerDungeonRerollDays(), 14);
    assert.equal(lairEpochOf(0), 1);
    assert.equal(lairEpochOf(14 * 1440 - 1), 1);
    assert.equal(lairEpochOf(14 * 1440), 2);

    const a = rollLairForEpoch(LAIR_ID, 1);
    const b = rollLairForEpoch(LAIR_ID, 1);
    const c = rollLairForEpoch(LAIR_ID, 2);
    assert.deepEqual(a, b, 'same mapId and epoch produce identical roll');
    assert.equal(sameDayRoll(a, b), true);
    assert.equal(sameDayRoll(a, c), false);
    assert.equal(sameDayRoll(null, STATIC_DAY_ROLL), true);
    assert.equal(isLairDayRoll(a.roll), true);
    assert.equal(rollLairForEpoch(BAY_ID, 1), null, 'Iliac Bay / non-lair IDs never roll');

    setPref(OUTER_DUNGEON_REROLL_PREF, 'off');
    assert.equal(outerDungeonRerollDays(), 0);
    assert.equal(lairEpochOf(14 * 1440), 0);

    // Huge block count is 6..8 for normal types, stays template count for Cemetery
    const crypt = {
      mapTableData: { dungeonType: DUNGEON_TYPES.Crypt },
      dungeon: { blocks: [{ blockName: 'N0000001.RDB' }, { blockName: 'N0000002.RDB' }] },
    };
    const count = interiorBlocksOfRoll(crypt, { size: HUGE_DAY_SIZE, layoutSeed: 42 });
    assert.ok(count >= 6 && count <= 8, `huge crypt interior blocks=${count}`);
    const cemetery = {
      mapTableData: { dungeonType: DUNGEON_TYPES.Cemetery },
      dungeon: { blocks: [{ blockName: 'N0000001.RDB' }] },
    };
    assert.equal(interiorBlocksOfRoll(cemetery, { size: HUGE_DAY_SIZE, layoutSeed: 42 }), 1);
  } finally {
    setPref(OUTER_DUNGEON_REROLL_PREF, saved);
  }
});

test('outer dungeon rerolls: SmallerDungeons wins when enabled; otherwise rolled size is preserved', () => {
  const rolled = rollLairForEpoch(LAIR_ID, 1);
  const loc = {
    hasDungeon: true,
    mapTableData: { mapId: LAIR_ID, locationType: LOCATION_TYPES.DungeonLabyrinth, dungeonType: DUNGEON_TYPES.Crypt },
    dungeon: { blocks: new Array(16).fill({ blockName: 'N0000001.RDB' }) },
    country: { px: 420, py: 120, dungeon: true, dayRoll: { day: 1, roll: { ...rolled.roll, size: 'huge' } } },
  };
  assert.equal(dungeonSizeFor(loc, { setting: true, medium: true, world: true }), 'small', 'classic SmallerDungeons wins');
  assert.equal(dungeonSizeFor(loc, { setting: false, medium: true, world: true }), 'full', 'rolled lair ignores medium/world shrinking');
  assert.equal(dungeonSizeClass(loc), 'huge');
});

test('outer dungeon richness: scales gold stacks only and leaves non-gold items intact', () => {
  const richLoc = { country: { dayRoll: { day: 1, roll: { richness: 'rich' } } } };
  const poorLoc = { country: { dayRoll: { day: 1, roll: { richness: 'poor' } } } };
  const normalLoc = { country: { dayRoll: { day: 1, roll: { richness: 'normal' } } } };
  assert.equal(richnessKeyOf(richLoc), 'rich');
  assert.equal(richnessOf(richLoc), 1.5);
  assert.equal(richnessKeyOf(poorLoc), 'poor');
  assert.equal(richnessOf(poorLoc), 0.5);
  assert.equal(richnessKeyOf(normalLoc), 'normal');
  assert.equal(richnessOf(normalLoc), 1);

  const items = [goldStack(100), { shortName: 'Dagger', group: 'Weapons', templateIndex: 113, stackCount: 1 }];
  const richOut = richerGold(items, 1.5);
  assert.equal(richOut[0].stackCount, 150);
  assert.equal(richOut[1], items[1]);
  const poorOut = richerGold(items, 0.5);
  assert.equal(poorOut[0].stackCount, 50);
  assert.equal(richerGold([goldStack(1)], 0.5)[0].stackCount, 1, 'never below 1 gold');
});

test('dungeonDayLocks: enforces priority inside > quest > remains > saved and static lock for legacy entries', () => {
  const questRoll = { day: 2, roll: rollLairForEpoch(LAIR_ID, 2).roll };
  const remainsRoll = { day: 3, roll: rollLairForEpoch(LAIR_ID, 3).roll };
  const savedRoll = { day: 4, roll: rollLairForEpoch(LAIR_ID, 4).roll };
  const insideRoll = { day: 5, roll: rollLairForEpoch(LAIR_ID, 5).roll };

  let quests = [];
  let remains = [];
  const locks = createDungeonDayLocks({
    currentMinutes: () => 0,
    questMachine: () => ({
      siteLinks: quests,
      getQuest: (uid) => ({ getPlace: () => quests.find((q) => q.questUID === uid)?.place }),
    }),
    remains: () => remains,
  });

  // Pre-6A quest with no dayRoll locks to static layout
  quests = [{ mapId: LAIR_ID, questUID: 1, placeSymbol: 'p1', place: { siteDetails: {} } }];
  assert.deepEqual(locks.effectiveEntry(LAIR_ID), STATIC_DAY_ROLL);
  assert.equal(locks.lockStateOf(LAIR_ID), 'quest');

  // Remains lock
  quests = [];
  remains = [{ place: { mapId: LAIR_ID, dayRoll: remainsRoll } }];
  assert.deepEqual(locks.effectiveEntry(LAIR_ID), remainsRoll);
  assert.equal(locks.lockStateOf(LAIR_ID), 'remains');

  // Quest beats remains
  quests = [{ mapId: LAIR_ID, questUID: 2, placeSymbol: 'p2', place: { siteDetails: { dayRoll: questRoll } } }];
  assert.deepEqual(locks.effectiveEntry(LAIR_ID), questRoll);

  // Saved lock when no quest/remains
  quests = [];
  remains = [];
  locks.holdSaved(LAIR_ID, savedRoll);
  assert.deepEqual(locks.effectiveEntry(LAIR_ID), savedRoll);
  assert.equal(locks.lockStateOf(LAIR_ID), 'saved');

  // Inside beats saved/quest/remains
  locks.holdInside(LAIR_ID, insideRoll);
  assert.deepEqual(locks.effectiveEntry(LAIR_ID), insideRoll);
  assert.equal(locks.lockStateOf(LAIR_ID), 'inside');

  locks.resetTransient();
  assert.equal(locks.lockStateOf(LAIR_ID), 'none');
});

test('automapKeyOf and Recall isSameInterior respect rolled lair epoch', () => {
  const e1 = rollLairForEpoch(LAIR_ID, 1);
  const e2 = rollLairForEpoch(LAIR_ID, 2);
  const loc1 = { regionIndex: 17, name: 'Test Lair', mapTableData: { mapId: LAIR_ID }, country: { dungeon: true, dayRoll: e1 } };
  const loc2 = { regionIndex: 17, name: 'Test Lair', mapTableData: { mapId: LAIR_ID }, country: { dungeon: true, dayRoll: e2 } };
  const locStatic = { regionIndex: 17, name: 'Test Lair', mapTableData: { mapId: LAIR_ID }, country: { dungeon: true, dayRoll: null } };

  assert.equal(automapKeyOf(loc1), `17/Test Lair#${LAIR_ID}@1`);
  assert.equal(automapKeyOf(loc2), `17/Test Lair#${LAIR_ID}@2`);
  assert.equal(automapKeyOf(locStatic), `17/Test Lair#${LAIR_ID}`);

  const anchor = makeAnchor({
    worldContext: WORLD_CONTEXT.Dungeon,
    pixel: { x: 420, y: 120 },
    nativeX: 0,
    nativeZ: 0,
    y: 0,
    local: [1, 2, 3],
    yaw: 0,
    pitch: 0,
    buildingKey: 0,
    interior: null,
    dungeon: { whole: true, dayRoll: e1 },
  });
  assert.equal(isSameInterior(anchor, { insideDungeon: true, pixel: { x: 420, y: 120 }, dungeonDayRoll: e1 }), true);
  assert.equal(isSameInterior(anchor, { insideDungeon: true, pixel: { x: 420, y: 120 }, dungeonDayRoll: e2 }), false);
});

test('settings contract: feat:dff-outer-dungeon-rerolls registered in settingsMap and valid', () => {
  const entry = FEATURES.find((f) => f.id === 'dff-outer-dungeon-rerolls');
  assert.ok(entry, 'feature declared in FEATURES');
  assert.deepEqual(checkFeature(entry), []);
  const loc = whereIs('feat:dff-outer-dungeon-rerolls');
  assert.ok(loc && loc.section.id === 'dungeons', `expected section dungeons, got ${JSON.stringify(loc)}`);
});
