// @ts-check
// ═══════════════════════════════════════════════════════════════════
// DFF CROSS-SYSTEM COHESION CONTRACTS — COH-WAYS (W1+)
//
// Permanent non-regression ratchet verifying Ways of Tamriel honours
// every DFF architectural red line, boot ceiling, Frontier v2 parity,
// supernatural stacking, unit contracts, and QuickLoad hygiene.
// ═══════════════════════════════════════════════════════════════════

import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { _resetForTests as resetPrefs } from '../../src/systems/uiPrefs.js';
import { NODE_MARK_CSS } from '../../src/ui/nodeMarks.js';
import {
  WAY_IDS,
  resetWaysState,
  _ensureWaysSaveRegisteredForTests,
} from '../../src/systems/ways/waysStore.js';
import {
  discoverWay,
  swearWay,
  setWayRankDirect,
  shiftWayHarmony,
  wayRank,
} from '../../src/systems/ways/waysCore.js';
import { waysEntityFold } from '../../src/systems/ways/waysFolds.js';
import { setActiveQuarry, getActiveQuarry, clearActiveQuarry } from '../../src/systems/ways/rangerTracking.js';
import { createWaysHost } from '../../src/scenes/ways/waysHost.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const STATIC_IMPORT = /^\s*(?:import\s[^'"]*?from\s*|import\s*|export\s[^'"]*?from\s*)['"]([^'"]+)['"]/gm;

function staticReach(entry) {
  const seen = new Set();
  const q = [resolve(ROOT, entry)];
  while (q.length) {
    const f = q.pop();
    if (!f || seen.has(f)) continue;
    seen.add(f);
    let src = '';
    try {
      src = readFileSync(f, 'utf8');
    } catch {
      continue;
    }
    for (const m of src.matchAll(STATIC_IMPORT)) {
      const spec = m[1];
      if (!spec.startsWith('.')) continue;
      const base = resolve(dirname(f), spec);
      for (const cand of [base, `${base}.js`]) {
        try {
          if (statSync(cand).isFile() && /\.m?js$/.test(cand) && !seen.has(cand)) {
            q.push(cand);
            break;
          }
        } catch {
          /* next candidate */
        }
      }
    }
  }
  return new Set([...seen].map((f) => relative(ROOT, f).replace(/\\/g, '/')));
}

beforeEach(() => {
  resetPrefs();
  _ensureWaysSaveRegisteredForTests();
  resetWaysState();
  clearActiveQuarry();
});

test('COH-WAYS-1: src/main.js and src/systems/textManager.js static graphs import ZERO Ways modules (BOOT2 safety)', () => {
  const mainReach = staticReach('src/main.js');
  const textReach = staticReach('src/systems/textManager.js');
  const leakedMain = [...mainReach].filter((p) => p.includes('/ways/'));
  const leakedText = [...textReach].filter((p) => p.includes('/ways/'));
  assert.deepEqual(leakedMain, [], `Ways leaked onto src/main.js boot graph: ${leakedMain.join(', ')}`);
  assert.deepEqual(leakedText, [], `Ways leaked onto textManager.js graph: ${leakedText.join(', ')}`);
});

test('COH-WAYS-2: travelViewMarks.js, NODE_MARK_CSS, and companionSlots.js remain strictly untouched by Ways', () => {
  const tvm = readFileSync(join(ROOT, 'src/scenes/travelViewMarks.js'), 'utf8');
  assert.doesNotMatch(tvm, /systems\/ways|scenes\/ways/, 'travelViewMarks.js must never import Ways');
  assert.deepEqual(Object.keys(NODE_MARK_CSS).sort(), ['fishing', 'herbalism', 'hunting', 'logging', 'mining']);
  const cSlots = readFileSync(join(ROOT, 'src/systems/companionSlots.js'), 'utf8');
  assert.doesNotMatch(cSlots, /wildBond|ways/i, 'COMPANION_SLOTS stays exclusive to Naval Crew & Sworn Revenants');
});

test('COH-WAYS-3: Ways never mutates entity.racialOverride or entity.apotheosis (Rule 26 coexistence)', () => {
  const entity = {
    isPlayer: true,
    level: 25,
    skills: new Array(35).fill(80),
    customSkills: {},
    racialOverride: Object.freeze({ type: 'lich', lich: true }),
    apotheosis: Object.freeze({ ascended: true, faith: 400 }),
  };
  for (const id of WAY_IDS) {
    discoverWay(id, { silent: true });
    swearWay(id, { entity });
    setWayRankDirect(id, 5, { entity });
    shiftWayHarmony(id, 50, { entity });
  }
  assert.equal(entity.racialOverride.type, 'lich');
  assert.equal(entity.apotheosis.ascended, true);
  assert.equal(entity.apotheosis.faith, 400);
});

test('COH-WAYS-4: waysEntityFold emits integer percentage units (0..100) for fatigueLess and fallLess', () => {
  const entity = { isPlayer: true, level: 25, skills: new Array(35).fill(80), customSkills: {} };
  for (const id of WAY_IDS) {
    discoverWay(id, { silent: true });
    swearWay(id, { entity });
    setWayRankDirect(id, 5, { entity });
  }
  const mods = waysEntityFold(entity);
  assert.ok(Number.isInteger(mods.fatigueLess) && mods.fatigueLess >= 0 && mods.fatigueLess <= 100);
  assert.ok(Number.isInteger(mods.fallLess) && mods.fallLess >= 0 && mods.fallLess <= 100);
});

test('COH-WAYS-5: Frontier v2 peaceful roadside posts, spotted strongholds, and Mini-Dungeons are NEVER hidden by Tracks & Fog', () => {
  const host = createWaysHost({
    playerPos: () => new Float32Array([0, 0, 0]),
    isNight: () => true,
  });
  const marks = [
    { key: 'frontier:roadside_10_15', at: [700, 2, 0], label: 'Waystation', kind: 'place' },
    { key: 'frontier:stronghold_10_16', at: [720, 2, 0], label: 'Old Bastion', kind: 'place dungeon' },
    { key: 'minidungeon:md_42', at: [710, 2, 0], label: 'Hidden Barrow', kind: 'lair' },
    { key: 'band:far_band', at: [750, 2, 0], label: 'Bandits, 4', kind: 'band', pick: true },
  ];
  const out = host.filterOverworldMarks(marks);
  assert.ok(out.some((m) => m.key === 'frontier:roadside_10_15'));
  assert.ok(out.some((m) => m.key === 'frontier:stronghold_10_16'));
  assert.ok(out.some((m) => m.key === 'minidungeon:md_42'));
  assert.ok(!out.some((m) => m.key === 'band:far_band'), 'unspotted far enemy band hidden in fog');
  host.dispose();
});

test('COH-WAYS-6: waysHost.onSceneReset clears transient runtime state without wiping persistent Way progress', () => {
  const entity = { isPlayer: true, level: 20, skills: new Array(35).fill(70), customSkills: {} };
  const host = createWaysHost({ playerEntity: () => entity, playerPos: () => [0, 0, 0] });
  discoverWay('ranger', { silent: true });
  swearWay('ranger', { entity });
  setWayRankDirect('ranger', 3, { entity });
  setActiveQuarry({ id: 'q1', entity: { name: 'Bear', health: 80 } }, { durationMs: 60_000 });
  assert.ok(getActiveQuarry());
  host.onSceneReset();
  assert.equal(getActiveQuarry(), null);
  assert.equal(wayRank('ranger'), 3);
  host.dispose();
});

test('COH-WAYS-W2-1: trackingHost strictly uses collider.surfaceHit (never raycastHit) and world.js draws decals BEFORE setFlatWind (WIND3)', () => {
  const thSrc = readFileSync(join(ROOT, 'src/scenes/ways/trackingHost.js'), 'utf8');
  assert.match(thSrc, /collider\.surfaceHit\(/, 'trackingHost must use collider.surfaceHit');
  assert.doesNotMatch(thSrc, /collider\.raycastHit\(/, 'trackingHost must NEVER call collider.raycastHit');
  const worldSrc = readFileSync(join(ROOT, 'src/scenes/world.js'), 'utf8');
  const decalPos = worldSrc.indexOf('waysHost?.drawDecals?.();');
  const windPos = worldSrc.indexOf('renderer.setFlatWind(');
  assert.ok(decalPos > 0 && windPos > decalPos, 'WIND3: waysHost.drawDecals must stay strictly before setFlatWind');
});

test('COH-WAYS-W2-2: bandStandStalked in world.js enforces Frontier v2 peaceful roadside post exclusion and never forces noticedPlayer', () => {
  const worldSrc = readFileSync(join(ROOT, 'src/scenes/world.js'), 'utf8');
  const fnStart = worldSrc.indexOf('function bandStandStalked(');
  assert.ok(fnStart > 0, 'world.js must define bandStandStalked');
  const fnBody = worldSrc.slice(fnStart, fnStart + 900);
  assert.match(fnBody, /isInsidePeacefulFrontierPost/, 'bandStandStalked must refuse peaceful Frontier posts');
  assert.doesNotMatch(fnBody, /noticedPlayer/, 'bandStandStalked must spawn unalerted without forcing noticedPlayer');
});

test('COH-WAYS-W3-1: Wild-Bond host never imports companionSlots.js and world.js spreads wildBondBodies/wildBondCapsules & Druid 2D body', () => {
  const wbHostSrc = readFileSync(join(ROOT, 'src/scenes/ways/wildBondHost.js'), 'utf8');
  assert.doesNotMatch(wbHostSrc, /from\s+['"][^'"]*companionSlots/, 'wildBondHost must remain strictly outside COMPANION_SLOTS');
  const wbCoreSrc = readFileSync(join(ROOT, 'src/systems/ways/wildBond.js'), 'utf8');
  assert.doesNotMatch(wbCoreSrc, /from\s+['"][^'"]*companionSlots/, 'wildBond core must remain strictly outside COMPANION_SLOTS');
  const worldSrc = readFileSync(join(ROOT, 'src/scenes/world.js'), 'utf8');
  assert.match(worldSrc, /wildBondBodies/, 'world.js must wire wildBondBodies into companion pools');
  assert.match(worldSrc, /wildBondCapsules/, 'world.js must wire wildBondCapsules into bodyCapsules');
  assert.match(worldSrc, /drawDruid2dBody/, 'world.js must wire drawDruid2dBody for 3P wild forms');
  assert.match(worldSrc, /compassSensePoints/, 'world.js must wire Druid compassSensePoints');
});

test('COH-WAYS-W3-2: druidNatureHost & Sacred Grove exclude Frontier v2 strongholds/roadside posts and save.js walks wildBond.beasts', () => {
  const nhSrc = readFileSync(join(ROOT, 'src/scenes/ways/druidNatureHost.js'), 'utf8');
  assert.match(nhSrc, /frontierStronghold/, 'druidNatureHost excludes Frontier strongholds');
  assert.match(nhSrc, /frontierSite/, 'druidNatureHost excludes Frontier roadside posts');
  assert.match(nhSrc, /watersIn/, 'druidNatureHost excludes Wave 3 carved rivers/lakes');
  const wcSrc = readFileSync(join(ROOT, 'src/systems/ways/druidWildcraft.js'), 'utf8');
  assert.match(wcSrc, /frontierStronghold/, 'Sacred Grove excludes Frontier strongholds');
  assert.match(wcSrc, /frontierSite/, 'Sacred Grove excludes Frontier roadside posts');
  const saveSrc = readFileSync(join(ROOT, 'src/systems/save/save.js'), 'utf8');
  assert.match(saveSrc, /wildBond\?\.beasts/, 'save.js heldItemLists walks modData["dff.ways"].wildBond.beasts');
});

test('COH-WAYS-BH-1: world.js, hostMagic.js, useItem.js, and growthTab.js wire live player Ways entrypoints end-to-end', () => {
  const worldSrc = readFileSync(join(ROOT, 'src/scenes/world.js'), 'utf8');
  assert.match(worldSrc, /waysHost\?\.tryTriggerInnateSpell\?\.\(sp\)/, 'world.js must intercept innate way_* spells');
  assert.match(worldSrc, /!isDruidCastingForm\(playerEntity\)/, 'world.js must gate normal spellcasting in non-casting Druid forms');
  assert.match(worldSrc, /hasTideSkin\(e\)/, 'world.js must wire Tide-Skin into setWaterBreathingRule');
  assert.match(worldSrc, /isWildBondKey\(key\)/, 'world.js openCompanionPack must handle Wild-Bond beasts');
  assert.match(worldSrc, /buildWildBondTameSpec\(/, 'world.js must support Parley-OFF Wild-Bond taming');
  assert.match(worldSrc, /checkArrowHitsTrap:/, 'world.js exterior arrows.update must wire checkArrowHitsTrap');
  assert.match(worldSrc, /arrowTemplate:\s*shot\.arrowTemplate/, 'world.js exterior arrows.fire must pass arrowTemplate');
  assert.match(worldSrc, /waysHost\?\.lights\?\.\(\)/, 'world.js must feed waysHost.lights() into withPlayerLights');
  assert.match(worldSrc, /modStartLoad:[\s\S]{0,400}waysHost\?\.onSceneReset\?\.\([^)]*\)/, 'same-dungeon QuickLoad modStartLoad must reset waysHost');
  const cyclePos = worldSrc.indexOf("act === 'CycleArrow'");
  const extGatePos = worldSrc.indexOf("if (!townTalk.overlayActive && !isTacticalSimPaused() && (modes?.mode ?? 'exterior') === 'exterior')");
  assert.ok(cyclePos > 0 && extGatePos > cyclePos, 'CycleArrow must sit above the exterior-only key gate so it works in dungeons/interiors');

  const magicSrc = readFileSync(join(ROOT, 'src/scenes/hostMagic.js'), 'utf8');
  assert.match(magicSrc, /onInnateSpell\s*=\s*null/, 'hostMagic.js must accept onInnateSpell');
  assert.match(magicSrc, /if\s*\(onInnateSpell\?\.\(sp\)\)\s*return true;/, 'hostMagic.js readySpell must dispatch onInnateSpell');
  assert.match(magicSrc, /impactFx:\s*\(\)\s*=>\s*fx/, 'hostMagic.js must expose impactFx() for Ways rings/bursts');

  const useSrc = readFileSync(join(ROOT, 'src/systems/useItem.js'), 'utf8');
  assert.match(useSrc, /applyPoisonToWeapon\(chosen,\s*item,\s*\{\s*entity\s*\}\)/, 'useItem.js must pass { entity } to applyPoisonToWeapon for #764');

  const growthSrc = readFileSync(join(ROOT, 'src/ui/growth/growthTab.js'), 'utf8');
  assert.match(growthSrc, /ways\.wildcraft\.ui\.satchel/, 'growthTab.js must render Druid Wildcraft Field Satchel');
  assert.match(growthSrc, /ways\.wildcraft\.ui\.forage/, 'growthTab.js must render Forage Wild Flora button');
});
