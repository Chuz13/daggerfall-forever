import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { CLIMATES, regionOfTheatre } from '../../src/formats/mapsTables.js';
import {
  REGIONAL_DEFAULTS,
  REGIONAL_MATERIALS,
  SURVEYOR_REGIONAL_MULT,
  homeShare,
  mainSourceOres,
  regionalDraws,
  homeHerbs,
} from '../../src/net/regionalNodes.js';
import { vein, regionWritTable } from '../../src/net/nodeLaw.js';
import { motherlodeOre } from '../../src/net/motherlodeLaw.js';
import { oreMapTip } from '../../src/ui/oreMapTip.js';
import { MINING_GROUND_LINE, MINING_SURVEYOR_LINE } from '../../src/ui/professions/profPages.js';
import { GATHER_TOPS } from '../../src/ui/professions/craftHall.js';
import { SURVEYOR, specOf } from '../../src/net/professionLaw.js';

const MORROWIND = regionOfTheatre(4);
const HIGH_ROCK = regionOfTheatre(1);
const HAMMERFELL = regionOfTheatre(2);
const VALENWOOD = regionOfTheatre(6);
const BLACK_MARSH = regionOfTheatre(8);
const WAYREST = 23;
const DRAGONTAIL = 1;

test('wave 6B regionalNodes: lore homes for ores, woods, and tier-3 herbs across Bay & outer Tamriel', () => {
  const byMat = (m) => REGIONAL_MATERIALS.find((e) => e.material === m);

  assert.equal(homeShare(byMat('ore:ebony'), MORROWIND), 1);
  assert.equal(homeShare(byMat('ore:orichalcum'), WAYREST), 1);
  assert.equal(homeShare(byMat('ore:mithril'), DRAGONTAIL), 1);
  assert.equal(homeShare(byMat('log:ironwood'), VALENWOOD), 1);
  assert.equal(homeShare(byMat('log:ghostwood'), HIGH_ROCK), 1);
  assert.equal(homeShare(byMat('log:mahogany'), BLACK_MARSH), 1);
  assert.equal(homeShare(byMat('ore:dwarven'), HAMMERFELL), 1);

  assert.ok(mainSourceOres(MORROWIND).includes('ore:ebony'));
  assert.ok(mainSourceOres(WAYREST).includes('ore:orichalcum'));
  assert.ok(homeHerbs(CLIMATES.Swamp, BLACK_MARSH).includes(24), 'Black Poppy grows in Black Marsh swamps');
  assert.ok(homeHerbs(CLIMATES.Desert, HAMMERFELL).length === 0 || homeHerbs(CLIMATES.Woodlands, HAMMERFELL).includes(26));
});

test('wave 6B Surveyor perk doubles regional rare ore chance and is wired into localProfDoor', () => {
  assert.equal(SURVEYOR_REGIONAL_MULT, 2);
  const normal = regionalDraws('vein', CLIMATES.Mountain, MORROWIND, false);
  const boosted = regionalDraws('vein', CLIMATES.Mountain, MORROWIND, true);
  const ebonyNormal = normal.find((d) => d.material === 'ore:ebony');
  const ebonyBoosted = boosted.find((d) => d.material === 'ore:ebony');
  assert.ok(ebonyNormal && ebonyBoosted);
  assert.equal(ebonyBoosted.chance, ebonyNormal.chance * 2);

  // Statistical sanity check across deterministic sample
  let hitsNormal = 0;
  let hitsSurveyed = 0;
  for (let day = 1; day <= 600; day++) {
    const a = vein({ x: 1800, y: 200, day, slot: 0, climate: CLIMATES.Mountain, region: MORROWIND, confirmed: true, surveyed: false });
    const b = vein({ x: 1800, y: 200, day, slot: 0, climate: CLIMATES.Mountain, region: MORROWIND, confirmed: true, surveyed: true });
    if (a?.regional) hitsNormal++;
    if (b?.regional) hitsSurveyed++;
  }
  assert.ok(hitsSurveyed > hitsNormal, `expected surveyor (${hitsSurveyed}) > normal (${hitsNormal})`);

  const doorSrc = fs.readFileSync('src/systems/professions/localProfDoor.js', 'utf8');
  assert.match(doorSrc, /vein\(\{[^}]*surveyed:\s*specs\[100\]\s*===\s*SURVEYOR/);
});

test('wave 6B oreMapTip & profPages have zero online/witness/player text', () => {
  const tip = oreMapTip({ climate: CLIMATES.Mountain, region: MORROWIND });
  assert.ok(tip);
  const joined = [tip.title, ...tip.lines].join('\n');
  assert.doesNotMatch(joined, /witness|player|account/i);
  assert.match(joined, /Veins:/);
  assert.match(joined, /Rare veins:/);
  assert.match(joined, /Main source of/);
  assert.match(joined, /Morrowind: 2x the veins/);
  assert.match(joined, /Dungeons:/);

  assert.doesNotMatch(MINING_GROUND_LINE, /witness|player|account/i);
  assert.doesNotMatch(MINING_SURVEYOR_LINE, /witness|player|account/i);
  const specText = specOf('mining', 100, SURVEYOR)?.text ?? '';
  assert.match(specText, /twice as often/i);
  assert.doesNotMatch(specText, /witness|other players/i);
});

test('wave 6B motherlodeOre, regionWritTable, and craftHall GATHER_TOPS use regional tables', () => {
  assert.equal(motherlodeOre(10, 0, MORROWIND), 'ore:ebony');
  assert.equal(motherlodeOre(10, 0, WAYREST), 'ore:orichalcum');

  const writ = regionWritTable(MORROWIND, [{ climate: CLIMATES.MountainWoods, confirmed: true }], 0, REGIONAL_DEFAULTS);
  assert.ok(writ.some((r) => r.material === 'ore:ebony'), 'Morrowind writ table includes Ebony');

  assert.equal(GATHER_TOPS.mining, 6);
  assert.equal(GATHER_TOPS.logging, 6);
});

test('wave 6B TDZ guard: createProfessionsHost avoids eager host.online read before bootWorld declares online', () => {
  const profHostSrc = fs.readFileSync('src/scenes/professionsHost.js', 'utf8');
  assert.match(profHostSrc, /createGatherHost\(\{\s*online:\s*!!host\.isOnlinePage,/);
  assert.doesNotMatch(profHostSrc, /createGatherHost\(\{\s*online:\s*!!host\.online,/);

  const worldSrc = fs.readFileSync('src/scenes/world.js', 'utf8');
  assert.match(worldSrc, /createProfessionsHost\(\{[\s\S]{0,120}isOnlinePage:\s*params\.has\('online'\),/);
  assert.match(worldSrc, /witnessed:\s*params\.has\('online'\)\s*&&\s*profBook\s*\?\s*witnessMapReader\(profBook\)\s*:\s*null,/);
});
