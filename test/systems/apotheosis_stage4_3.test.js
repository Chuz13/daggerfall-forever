// @ts-check
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  APOTHEOSIS_STAGES,
  PANTHEON_DEITIES,
  TAMRIEL_REGION_COUNT,
  ensureApotheosisState,
  selectApotheosisPortfolio,
  ensurePantheonState,
  setRegionInfluenceShare,
} from '../../src/systems/apotheosis/apotheosisCore.js';
import {
  APOTHEOSIS_MAP_MODES,
  nextApotheosisMapMode,
  DEITY_MAP_COLORS,
  PLAYER_CULT_MAP_COLOR,
  deityMapColorRgb,
  rgbaForRegionMode,
  buildApotheosisMapSnapshot,
  syncBayInfluenceLayer,
  syncContinentInfluenceLayer,
  apotheosisMapCultLegend,
  formatRegionInfluenceLine,
} from '../../src/ui/apotheosisMapOverlay.js';
import { BAY_W, BAY_H, pictureToBay, inBay } from '../../src/world/tamriel/tamrielFrame.js';
import { HeldMapWindow } from '../../src/ui/heldMap.js';

function makeAscended(portfolio = 'war', { faith = 500, nowMinutes = 20000 } = {}) {
  const ent = {
    isPlayer: true,
    name: 'MapGod',
    level: 25,
    currentRegionIndex: 17,
    items: [],
    activeEffects: [],
    stats: { personality: 60 },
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

function makeFakeCanvas(wInit = 0, hInit = 0) {
  let putCalls = 0;
  const ctx = {
    createImageData(w, h) {
      return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) };
    },
    putImageData() {
      putCalls++;
    },
  };
  return {
    width: wInit,
    height: hInit,
    getContext() { return ctx; },
    getPutCalls() { return putCalls; },
  };
}

test('Phase 4.3: Mode cycling & 16-deity + player palette integrity', () => {
  assert.deepEqual(APOTHEOSIS_MAP_MODES, ['off', 'dominion', 'cult']);
  assert.equal(nextApotheosisMapMode('off'), 'dominion');
  assert.equal(nextApotheosisMapMode('dominion'), 'cult');
  assert.equal(nextApotheosisMapMode('cult'), 'off');

  assert.equal(PLAYER_CULT_MAP_COLOR.length, 3);
  assert.deepEqual(deityMapColorRgb('player'), PLAYER_CULT_MAP_COLOR);

  const seen = new Set();
  for (const d of PANTHEON_DEITIES) {
    const rgb = DEITY_MAP_COLORS[d.id];
    assert.ok(Array.isArray(rgb) && rgb.length === 3, `color exists for ${d.id}`);
    const key = rgb.join(',');
    assert.equal(seen.has(key), false, `duplicate color for ${d.id}: ${key}`);
    seen.add(key);
  }
});

test('Phase 4.3: buildApotheosisMapSnapshot is non-mutating and covers all 71 regions', () => {
  const uninit = { apotheosis: { ascended: false } };
  assert.equal(buildApotheosisMapSnapshot(uninit), null);
  assert.equal(uninit.apotheosis.pantheon, undefined, 'no side-effect mutation on uninitialized entity');

  const god = makeAscended('order');
  setRegionInfluenceShare(god, 17, 'player', 65);
  setRegionInfluenceShare(god, 70, 'akatosh', 70);

  const snap1 = buildApotheosisMapSnapshot(god);
  assert.ok(snap1);
  assert.equal(snap1.regions.length, TAMRIEL_REGION_COUNT);
  assert.equal(snap1.regions[17].dominantId, 'player');
  assert.equal(snap1.regions[70].dominantId, 'akatosh');
  assert.ok(snap1.playerDominatedCount >= 1);
  assert.ok(snap1.topDeities.length >= 1 && snap1.topDeities.length <= 4);

  setRegionInfluenceShare(god, 63, 'player', 62);
  const snap2 = buildApotheosisMapSnapshot(god);
  assert.notEqual(snap2.sig, snap1.sig, 'sig updates when influence changes');
});

test('Phase 4.3: syncBayInfluenceLayer paints land, respects politic=64 & ocean, and caches on sig', () => {
  const god = makeAscended('war');
  setRegionInfluenceShare(god, 17, 'player', 70);
  setRegionInfluenceShare(god, 31, 'azura', 65);
  const snap = buildApotheosisMapSnapshot(god);

  // Mock MapsFile: x < 200 -> ocean (0), x in [200..400) -> politic 64 (region 31), x >= 400 -> politic 128+17 (region 17)
  const maps = {
    getPoliticIndex(px) {
      if (px < 200) return 0;
      if (px < 400) return 64;
      return 128 + 17;
    },
  };
  const canvas = makeFakeCanvas();

  const layer1 = syncBayInfluenceLayer(null, snap, 'dominion', maps, canvas);
  assert.ok(layer1);
  assert.equal(layer1.w, Math.floor(BAY_W / 2));
  assert.equal(layer1.h, Math.floor(BAY_H / 2));
  assert.equal(canvas.getPutCalls(), 1);

  const pxIdx = (gx, gy) => (gy * layer1.w + gx) * 4;
  // Ocean pixel (gx=10 -> px=20 < 200) is transparent
  assert.equal(layer1.img.data[pxIdx(10, 10) + 3], 0);
  // politic=64 -> region 31 (Azura)
  const azuraRgb = deityMapColorRgb('azura');
  assert.equal(layer1.img.data[pxIdx(150, 10)], azuraRgb[0]);
  assert.ok(layer1.img.data[pxIdx(150, 10) + 3] > 0);
  // politic=128+17 -> region 17 (Player)
  assert.equal(layer1.img.data[pxIdx(250, 10)], PLAYER_CULT_MAP_COLOR[0]);

  // Cache hit: same mode & sig does NOT call putImageData again
  const layer2 = syncBayInfluenceLayer(layer1, snap, 'dominion', maps, canvas);
  assert.equal(layer2, layer1);
  assert.equal(canvas.getPutCalls(), 1);

  // Cult mode makes non-player high-share regions fade/transparent if <1% or amber if >1%
  const cultLayer = syncBayInfluenceLayer(layer1, snap, 'cult', maps, canvas);
  assert.equal(canvas.getPutCalls(), 2);
  assert.ok(cultLayer.img.data[pxIdx(250, 10) + 3] > 0);
  assert.deepEqual(rgbaForRegionMode({ playerShare: 0, dominantShare: 80, dominantId: 'azura' }, 'cult'), [0, 0, 0, 0]);
});

test('Phase 4.3: syncContinentInfluenceLayer maps provinces 62..70, skips ocean & inBay, and caches', () => {
  const god = makeAscended('magic');
  setRegionInfluenceShare(god, 70, 'akatosh', 68); // province id 9 = Imperial = region 70
  const snap = buildApotheosisMapSnapshot(god);

  const w = 320;
  const h = 200;
  const land = new Uint8Array(w * h);
  const province = new Uint8Array(w * h);
  // Pick a pixel definitely outside inBay and one inside inBay
  let outPx = -1;
  let outPy = -1;
  let inPx = -1;
  let inPy = -1;
  for (let py = 0; py < h; py++) {
    for (let px = 0; px < w; px++) {
      const [bx, by] = pictureToBay(px + 0.5, py + 0.5);
      const inside = inBay(bx, by);
      const idx = py * w + px;
      land[idx] = 1;
      province[idx] = 9; // Imperial -> region 70
      if (!inside && outPx < 0) { outPx = px; outPy = py; }
      if (inside && inPx < 0) { inPx = px; inPy = py; }
    }
  }
  assert.ok(outPx >= 0 && inPx >= 0);

  const canvas = makeFakeCanvas();
  const trace = { w, h, land, province };
  const layer = syncContinentInfluenceLayer(null, snap, 'dominion', trace, canvas);
  assert.ok(layer);
  assert.equal(canvas.getPutCalls(), 1);

  const outIdx = (outPy * w + outPx) * 4;
  const inIdx = (inPy * w + inPx) * 4;
  assert.ok(layer.img.data[outIdx + 3] > 0, 'outer province pixel painted');
  assert.equal(layer.img.data[inIdx + 3], 0, 'inBay pixel skipped to prevent double-shading');

  const cached = syncContinentInfluenceLayer(layer, snap, 'dominion', trace, canvas);
  assert.equal(cached, layer);
  assert.equal(canvas.getPutCalls(), 1);
});

test('Phase 4.3: formatRegionInfluenceLine & KeyG hotkey gating in HeldMapWindow', () => {
  const god = makeAscended('shadows');
  setRegionInfluenceShare(god, 17, 'mehrunes_dagon', 55);
  const snap = buildApotheosisMapSnapshot(god);

  assert.equal(formatRegionInfluenceLine(snap, 17, 'off'), null);
  const domLine = formatRegionInfluenceLine(snap, 17, 'dominion');
  assert.match(domLine, /Mehrunes Dagon/);
  const cultLine = formatRegionInfluenceLine(snap, 17, 'cult');
  assert.match(cultLine, /Your Cult:/);

  // Verify HeldMapWindow KeyG cycles mode when world sheet is active & no modal is open
  const win = Object.create(HeldMapWindow.prototype);
  win.deps = { apotheosisInfluence: () => snap };
  win._phase = 'map';
  win._panel = null;
  win._panelState = null;
  win._top = null;
  win._info = null;
  win._zoneMap = false;
  win._apoMapMode = 'off';
  win._sheets = new Map([['world', {}]]);
  win._slot = { live: 'world' };
  win._chrome = null;
  win._renderKey = () => {};

  win.input('KeyG', { preventDefault() {} });
  assert.equal(win._apoMapMode, 'dominion');
  win.input('KeyG', { preventDefault() {} });
  assert.equal(win._apoMapMode, 'cult');
  win.input('KeyG', { preventDefault() {} });
  assert.equal(win._apoMapMode, 'off');

  // Blocked while modal prompt is open
  win._info = { lines: [] };
  win.input('KeyG', { preventDefault() {} });
  assert.equal(win._apoMapMode, 'off', 'KeyG must not fire while info box is open');

  // Button cycle clears _keySig so every single click immediately updates UI (no 3-click / skipped 2nd click bug)
  win._info = null;
  win._keySig = 'stale-sig';
  win._cycleApotheosisMapMode();
  assert.equal(win._apoMapMode, 'dominion');
  assert.equal(win._keySig, '');
  win._keySig = 'stale-sig-2';
  win._cycleApotheosisMapMode();
  assert.equal(win._apoMapMode, 'cult');
  assert.equal(win._keySig, '');

  // Offline Cyrodiil must not light up wild flames or block province coloring
  win._zoneLaws = () => false;
  win._hoverInZone = () => true;
  assert.equal(win._flamesUp(), false);

  const legend = apotheosisMapCultLegend();
  assert.equal(legend.length, 2);
  assert.ok(legend[0].colorCss && legend[0].label);
  assert.ok(legend[1].colorCss && legend[1].label);
});
