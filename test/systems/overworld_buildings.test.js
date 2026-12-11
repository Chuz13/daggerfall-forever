import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { BUILDING_TYPES } from '../../src/world/buildingNames.js';
import {
  buildingCategory,
  resolveTownBuildingLabels,
  declutterBuildingMarks,
  OW_BUILDING_MAX_HEIGHT_M,
  OW_BUILDING_MAX_DIST_M,
  OW_BUILDING_COLORS,
  OW_BUILDING_PRIORITY,
} from '../../src/systems/travel/overworldBuildings.js';
import {
  TV_FILTER_GROUPS,
  TV_FILTER_TEXT,
  markGroup,
  markShown,
  countGroups,
  _resetTravelViewFilters,
} from '../../src/systems/travel/travelViewFilters.js';
import * as hud from '../../src/ui/travel/travelViewHud.js';

test('buildingCategory maps types and overrides to the expected color & priority groups', () => {
  assert.equal(buildingCategory(BUILDING_TYPES.GeneralStore, { quest: true }), 'quest');
  assert.equal(buildingCategory(BUILDING_TYPES.House1, { ownHome: true }), 'home');
  assert.equal(buildingCategory(BUILDING_TYPES.Palace), 'civic');
  assert.equal(buildingCategory(BUILDING_TYPES.GuildHall), 'civic');
  assert.equal(buildingCategory(BUILDING_TYPES.Temple), 'civic');
  assert.equal(buildingCategory(BUILDING_TYPES.Tavern), 'tavern');
  assert.equal(buildingCategory(BUILDING_TYPES.GeneralStore), 'shop');
  assert.equal(buildingCategory(BUILDING_TYPES.Bank), 'shop');
  assert.equal(buildingCategory(BUILDING_TYPES.FurnitureStore), 'shop');
  assert.equal(buildingCategory(BUILDING_TYPES.WeaponSmith), 'shop');
  assert.equal(buildingCategory(BUILDING_TYPES.House2), 'gate');
});

test('resolveTownBuildingLabels follows discovery, custom name, quest, home, revealAll, gates, and landmarks', () => {
  const summaries = [
    { buildingKey: 101, buildingType: BUILDING_TYPES.Tavern, name: 'The Toad and Dagger', isResidence: false },
    { buildingKey: 102, buildingType: BUILDING_TYPES.GeneralStore, name: 'Vintage General Store', isResidence: false },
    { buildingKey: 103, buildingType: BUILDING_TYPES.House1, name: '', isResidence: true },
    { buildingKey: 104, buildingType: BUILDING_TYPES.House2, name: '', isResidence: true, questName: 'Blackmailers' },
    { buildingKey: 105, buildingType: BUILDING_TYPES.GuildHall, name: 'Fighters Guild', isResidence: false },
    { buildingKey: 106, buildingType: BUILDING_TYPES.House3, name: '', isResidence: true },
  ];
  const discovered = [
    { buildingKey: 101, displayName: 'The Toad and Dagger', customUserDisplayName: 'My Favorite Inn', buildingType: BUILDING_TYPES.Tavern },
    { buildingKey: 103, displayName: 'House', isOverrideName: false, buildingType: BUILDING_TYPES.House1 },
  ];
  const ownHomes = [{ buildingKey: 106, own: true, label: 'Your house' }];
  const questKeys = new Set([105]);
  const gates = [{ id: 0, local: [10, 9, 20], walkLocal: [10, 0, 20] }];
  const landmarks = [{ id: '0,0', name: 'The Arena', local: [50, 11, 50] }];

  const rows = resolveTownBuildingLabels({
    summaries,
    discovered,
    revealAll: false,
    questKeys,
    ownHomes,
    gates,
    landmarks,
  });

  const byId = new Map(rows.map((r) => [r.id, r]));
  assert.equal(byId.get(101)?.label, 'My Favorite Inn');
  assert.equal(byId.get(101)?.category, 'tavern');
  assert.equal(byId.get(101)?.color, OW_BUILDING_COLORS.tavern);

  // Undiscovered shop is hidden when revealAll is false
  assert.equal(byId.has(102), false);
  // Discovered unnamed residence without quest/override is hidden
  assert.equal(byId.has(103), false);
  // Undiscovered residence with questName is hidden unless discovered or in questKeys
  assert.equal(byId.has(104), false);

  // Quest building from townTierOn() is shown with quest priority & color
  assert.equal(byId.get(105)?.label, 'Fighters Guild');
  assert.equal(byId.get(105)?.category, 'quest');
  assert.equal(byId.get(105)?.prio, OW_BUILDING_PRIORITY.quest);

  // Player-owned home is shown with home category
  assert.equal(byId.get(106)?.label, 'Your house');
  assert.equal(byId.get(106)?.category, 'home');
  assert.equal(byId.get(106)?.color, OW_BUILDING_COLORS.home);

  // City gate & landmark
  assert.equal(byId.get('gate:0')?.label, 'City Gate');
  assert.equal(byId.get('gate:0')?.category, 'gate');
  assert.equal(byId.get('lm:0,0')?.label, 'The Arena');
  assert.equal(byId.get('lm:0,0')?.category, 'civic');

  // revealAll reveals undiscovered named buildings
  const revealed = resolveTownBuildingLabels({ summaries, discovered, revealAll: true });
  assert.equal(revealed.find((r) => r.id === 102)?.label, 'Vintage General Store');
  assert.equal(revealed.find((r) => r.id === 102)?.category, 'shop');
});

test('declutterBuildingMarks keeps higher-priority labels and avoids occupied town plates', () => {
  const mk = (key, prio, x0, x1, y0, y1) => ({
    look: 'building',
    m: { key, prio },
    bx0: x0,
    bx1: x1,
    by0: y0,
    by1: y1,
  });

  assert.ok(OW_BUILDING_MAX_HEIGHT_M >= 450, 'covers full Overworld zoom ceiling');
  assert.ok(OW_BUILDING_MAX_DIST_M >= 820, 'covers full 8x8 cities');

  const gate = mk('bld:1,1:gate:0', 1, 100, 180, 100, 116);
  const shop = mk('bld:1,1:102', 2, 110, 210, 102, 118); // overlaps gate
  const quest = mk('bld:1,1:105', 5, 115, 200, 100, 116); // overlaps shop & gate
  const nearby = mk('bld:1,1:107', 2, 207, 287, 100, 116); // 7px clear of quest (kept with padX=3)
  const farShop = mk('bld:1,1:108', 2, 400, 480, 300, 316); // clear
  const underPlate = mk('bld:1,1:109', 4, 600, 680, 400, 416); // overlaps town plate

  const occupied = [{ x0: 590, x1: 700, y0: 390, y1: 425 }];
  const kept = declutterBuildingMarks([gate, shop, quest, nearby, farShop, underPlate], occupied);

  assert.equal(kept.has(quest), true);
  assert.equal(kept.has(nearby), true);
  assert.equal(kept.has(farShop), true);
  assert.equal(kept.has(shop), false);
  assert.equal(kept.has(gate), false);
  assert.equal(kept.has(underPlate), false);
});

test('travelViewFilters includes buildings group, counts it separately, and toggles visibility', () => {
  _resetTravelViewFilters();
  assert.ok(TV_FILTER_GROUPS.includes('buildings'));
  assert.equal(TV_FILTER_TEXT.buildings, 'Buildings');
  assert.equal(markGroup('building shop'), 'buildings');
  assert.equal(markGroup('building quest'), 'buildings');
  assert.equal(markShown({ kind: 'building shop' }, { buildings: true }), true);
  assert.equal(markShown({ kind: 'building shop' }, { buildings: false }), false);
  const counts = countGroups([
    { kind: 'place' },
    { kind: 'building shop' },
    { kind: 'building tavern' },
  ]);
  assert.equal(counts.towns, 1);
  assert.equal(counts.buildings, 2);
  const css = readFileSync(new URL('../../src/ui/enhanced/enhancedStyle.js', import.meta.url), 'utf8');
  assert.match(css, /\.tview-fdot-buildings \{ background: [^}]+\}/);
});

test('travelViewHud renders building labels without dots, registers clickable hits, and skips sayPlaces', () => {
  const calls = [];
  const ctx = new Proxy(
    {},
    {
      get: (t, k) =>
        k in t
          ? t[k]
          : k === 'measureText'
            ? (str) => ({ width: String(str).length * 7 })
            : (...a) => {
                calls.push([k, ...a]);
              },
      set: (t, k, v) => {
        t[k] = v;
        return true;
      },
    },
  );
  const win = { devicePixelRatio: 1, innerWidth: 1280, innerHeight: 720, addEventListener() {}, removeEventListener() {} };
  const doc = { defaultView: win, fonts: null };
  const mk = (tag) => {
    const n = {
      tagName: tag.toUpperCase(),
      className: '',
      children: [],
      style: { setProperty() {} },
      ownerDocument: doc,
      attrs: {},
      dataset: {},
      setAttribute(k, v) {
        this.attrs[k] = v;
      },
      append(...c) {
        this.children.push(...c);
      },
      remove() {},
      addEventListener() {},
      isConnected: true,
      width: 0,
      height: 0,
      getBoundingClientRect() {
        return { width: 0, height: 0 };
      },
    };
    if (tag === 'canvas') n.getContext = () => ctx;
    return n;
  };
  Object.assign(doc, {
    createElement: mk,
    createElementNS: (_, tag) => mk(tag),
    getElementById: () => null,
    querySelectorAll: () => [],
    head: mk('head'),
    body: mk('body'),
  });

  hud.showTravelViewHud({}, doc);
  try {
    hud.updateTravelViewHud({
      feet: null,
      heading: null,
      yaw: 0,
      where: '',
      marks: [
        {
          key: 'bld:10,20:101',
          x: 500,
          y: 300,
          front: true,
          label: 'The Toad and Dagger',
          kind: 'building tavern',
          color: OW_BUILDING_COLORS.tavern,
          prio: 2,
          pick: true,
        },
        {
          key: 'bld:10,20:offscreen',
          x: -500,
          y: 300,
          front: true,
          label: 'Offscreen Shop',
          kind: 'building shop',
          color: OW_BUILDING_COLORS.shop,
          prio: 2,
          pick: true,
        },
        {
          key: 'place:101',
          x: 500,
          y: 300,
          front: true,
          label: 'Daggerfall',
          kind: 'place',
          pick: true,
        },
      ],
    });
    const st = hud.travelViewHudState();
    assert.equal(st.hits.some((h) => h.key === 'bld:10,20:101'), true, 'town plate does not swallow building label');
    assert.equal(st.hits.some((h) => h.key === 'bld:10,20:offscreen'), false, 'offscreen building is culled, not clamped');
    assert.equal(hud.travelViewHudPickAt(500, 300), 'place:101', 'place plate sits on top of building at exact overlap');
    assert.equal(st.said, 'Daggerfall\n', 'building labels must not thrash sayPlaces DOM list');
    assert.equal(calls.filter((c) => c[0] === 'arc').length, 1, 'building label draws no dot (only place draws dot)');
  } finally {
    hud.disposeTravelViewHud();
  }
});
