// @ts-check
// Wave 3 settlement, water, Apotheosis overlay, and save-migration integrity tests.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { LORE_LAND } from '../../src/world/tamriel/loreLandData.js';
import { decodeLoreCells } from '../../src/world/tamriel/loreLand.js';
import { CITIES, PROVINCES } from '../../src/world/tamriel/tamrielGeography.js';
import { LAKES } from '../../src/world/tamriel/tamrielWaters.js';
import { nearLake } from '../../src/world/tamrielPlaces.js';
import { LAND_LAW } from '../../src/world/tamriel/landLaw.js';
import { carryPastLand, carriedPixel, pastBay } from '../../src/world/tamriel/landCarry.js';
import { landCarried } from '../../src/scenes/landCarryHost.js';
import { syncContinentInfluenceLayer } from '../../src/ui/apotheosisMapOverlay.js';
import { setTamrielTrace, tamrielTrace, landLabelAt, landLaw } from '../../src/world/tamriel/tamrielLand.js';
import { inBay, pictureToBay, BAY_W, BAY_H } from '../../src/world/tamriel/tamrielFrame.js';
import { LANDMARKS } from '../../src/world/tamriel/tamrielLandmarks.js';

const LORE_CELLS = decodeLoreCells(LORE_LAND);

test('Wave 3: LORE_LAND decodes cleanly at 2560x2048 and Raven Rock is excluded (#1934)', () => {
  assert.equal(LORE_LAND.width, 2560);
  assert.equal(LORE_LAND.height, 2048);
  assert.equal(LORE_LAND.pictureWidth, 320);
  assert.equal(LORE_LAND.pictureHeight, 256);
  assert.equal(LORE_CELLS.length, 2560 * 2048);

  const nonZero = LORE_CELLS.reduce((n, v) => n + (v > 0 ? 1 : 0), 0);
  assert.ok(nonZero > 1_000_000, `expected >1M land cells, got ${nonZero}`);
  assert.ok(CITIES.length >= 117, `expected >=117 named cities, got ${CITIES.length}`);
  assert.equal(
    CITIES.some((c) => c.name === 'Raven Rock'),
    false,
    'Raven Rock must be excluded (#1934: founded 3E 427 vs 3E 405)',
  );
  assert.ok(LANDMARKS.length >= 20, `expected >=20 landmarks, got ${LANDMARKS.length}`);
  assert.ok(LAKES.length >= 10, `expected >=10 lakes, got ${LAKES.length}`);
});

test('Wave 3: all named cities stand on dry land outside carved lakes with no coordinate duplicates', () => {
  const seen = new Set();
  const dryMisses = [];
  const lakeHits = [];
  const dupes = [];

  for (const c of CITIES) {
    const [bx, by] = pictureToBay(c.at[0], c.at[1]);
    if (inBay(bx, by)) continue;

    const k = `${Math.round(c.at[0] * 10)},${Math.round(c.at[1] * 10)}`;
    if (seen.has(k)) dupes.push(c.name);
    seen.add(k);

    const gx = Math.floor(c.at[0] * LORE_LAND.cellsPerUnit);
    const gy = Math.floor(c.at[1] * LORE_LAND.cellsPerUnit);
    const inGrid = gx >= 0 && gy >= 0 && gx < LORE_LAND.width && gy < LORE_LAND.height;
    const h = inGrid ? LORE_CELLS[gy * LORE_LAND.width + gx] : 0;
    if (h === 0) {
      // Allow a 1-cell shore tolerance for coastal ports whose exact authored pin sits on the beach line.
      let nearDry = false;
      for (let dy = -2; dy <= 2 && !nearDry; dy++) {
        for (let dx = -2; dx <= 2 && !nearDry; dx++) {
          const nx = gx + dx, ny = gy + dy;
          if (nx >= 0 && ny >= 0 && nx < LORE_LAND.width && ny < LORE_LAND.height && LORE_CELLS[ny * LORE_LAND.width + nx] > 0) nearDry = true;
        }
      }
      if (!nearDry) dryMisses.push(`${c.name} (${c.province}) @ [${c.at[0]}, ${c.at[1]}]`);
    }
    if (nearLake(c.at[0], c.at[1], 0)) {
      lakeHits.push(`${c.name} (${c.province}) @ [${c.at[0]}, ${c.at[1]}]`);
    }
  }

  assert.deepEqual(dupes, [], `duplicate city coordinates: ${dupes.join(', ')}`);
  assert.deepEqual(dryMisses, [], `cities in deep water: ${dryMisses.join(', ')}`);
  assert.deepEqual(lakeHits, [], `cities inside carved lakes: ${lakeHits.join(', ')}`);
  assert.ok(PROVINCES.length === 9, 'expected 9 Tamriel provinces');
});

test('Wave 3: landCarry migrates pre-Wave-3 DFF saves, clears outer mini-dungeons, and remaps pixel-keyed cult sites', () => {
  // Confirm carriedPixel keeps Iliac Bay stationary and shifts outer-Tamriel pixels smoothly.
  assert.deepEqual(carriedPixel(500, 250), { x: 500, y: 250 });
  assert.equal(pastBay(500, 250), false);
  assert.equal(pastBay(2000, 1200), true);
  const shifted = carriedPixel(2500, 1500);
  assert.ok(Number.isInteger(shifted.x) && Number.isInteger(shifted.y));
  assert.notDeepEqual(shifted, { x: 2500, y: 1500 });

  /** @type {any} */
  const oldSnap = {
    v: 1,
    locationKey: 'world',
    world: { pixel: { x: 2500, y: 1500 } },
    anchorPosition: { pixel: { x: 2500, y: 1500 } },
    portalBook: [
      { n: 'Bay Home', d: [500, 250] },
      { n: 'Outer Home', d: [2500, 1500] },
    ],
    modData: {
      miniDungeons: {
        active: [
          { id: 'bay', px: 500, py: 250 },
          { id: 'outer', px: 2500, py: 1500 },
        ],
      },
    },
  };

  const carry = carryPastLand(oldSnap);
  assert.ok(carry, 'old pre-Wave-3 save must produce a carry plan');
  assert.equal(oldSnap.land, LAND_LAW);
  assert.equal(oldSnap.anchorPosition, null, 'outer-Bay Recall anchor must clear');
  assert.equal(oldSnap.modData.miniDungeons.active.length, 1, 'outer-Bay ephemeral mini-dungeon must clear');
  assert.equal(oldSnap.modData.miniDungeons.active[0].id, 'bay');

  // Apotheosis cult site with a pixel-made outer-Bay mapId remaps by locationName via landCarryHost.
  const entity = {
    apotheosis: {
      cult: {
        sites: {
          s1: { mapId: 0x30080001, regionIndex: 65, locationName: 'Balmora' },
        },
      },
    },
  };
  const fakePlaces = {
    all: () => [{ name: 'Balmora', mapId: 0x01001234, px: 2300, py: 250 }],
    byMapId: () => null,
  };
  const town = landCarried(carry, {
    worldPlaces: fakePlaces,
    nearestTownOf: () => ({ mapPixel: { x: 2300, y: 250 }, place: { name: 'Balmora' } }),
    entity,
  });
  assert.equal(town?.name, 'Balmora');
  assert.equal(entity.apotheosis.cult.sites.s1.mapId, 0x01001234);
});

test('Wave 3: apotheosisMapOverlay handles 320x256 loreTrace without clipping y >= 200', () => {
  const w = 320, h = 256;
  const land = new Uint8Array(w * h);
  const province = new Uint8Array(w * h);
  // Put land at Summerset south latitude (y = 220 >= old 200 height!)
  land[220 * w + 60] = 1;
  province[220 * w + 60] = 9; // Sumurset

  const wrote = new Uint8ClampedArray(w * h * 4);
  const fakeCanvas = {
    width: w,
    height: h,
    getContext: () => ({
      createImageData: (cw, ch) => ({ data: new Uint8ClampedArray(cw * ch * 4) }),
      putImageData: (img) => { wrote.set(img.data); },
    }),
  };
  const prevTrace = tamrielTrace();
  try {
    setTamrielTrace({ w, h, land, province });
    const snapshot = {
      sig: 'test-sig',
      regions: Array.from({ length: 71 }, (_, i) => ({
        regionIndex: i,
        dominantGodId: i >= 62 ? 'akatosh' : null,
        playerPct: i >= 62 ? 100 : 0,
        dominantPct: 100,
      })),
    };
    const layer = syncContinentInfluenceLayer(null, snapshot, 'dominion', { w, h, land, province }, fakeCanvas);
    assert.ok(layer, 'syncContinentInfluenceLayer must return a valid layer');
    assert.equal(layer.h, 256);
    assert.ok(wrote[(220 * w + 60) * 4 + 3] > 0, 'y=220 (Summerset/Auridon) must be shaded on 320x256 loreTrace');
    assert.equal(typeof landLabelAt(landLaw(tamrielTrace()), 60, 220), 'number');
    assert.ok(BAY_W === 1000 && BAY_H === 500);
  } finally {
    setTamrielTrace(prevTrace);
  }
});
