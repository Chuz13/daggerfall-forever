import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { isOrcArtFile, orcHeadPixels, orcBodyPixels, buildOrcArtFile } from '../../src/characters/paperdoll/orcPaperdollArt.js';
import { CifRciFile } from '../../src/formats/cifRciFile.js';
import { ImgFile } from '../../src/formats/imgFile.js';
import { pointInOrsinium, traceProvinces, MAP_W, MAP_H, ORSINIUM_LABEL } from '../../src/ui/provinceMap.js';
import { raceAtPickerPoint } from '../../src/ui/chargenArt.js';
import { raceDescriptionRows } from '../../src/systems/raceDescription.js';
import { raceByKey } from '../../src/systems/races.js';

const ARENA2 = process.env.ARENA2_PATH;
const skipReal = !ARENA2 || !existsSync(join(ARENA2 ?? '', 'FACE01I0.CIF')) ? 'ARENA2_PATH not set or missing' : false;

test('isOrcArtFile recognises exactly the seven synthetic Orc paperdoll files', () => {
  const expected = ['FACE08I0.CIF', 'FACE18I0.CIF', 'VAMP08I0.CIF', 'BODY08I0.IMG', 'BODY08I1.IMG', 'BODY18I0.IMG', 'BODY18I1.IMG'];
  for (const f of expected) assert.equal(isOrcArtFile(f), true, f);
  for (const f of ['FACE01I0.CIF', 'VAMP00I0.CIF', 'BODY01I0.IMG', 'SCBG02I0.IMG']) assert.equal(isOrcArtFile(f), false, f);
});

test('orcBodyPixels and orcHeadPixels recolour skin to green, preserve vampire blood, and draw tusks', () => {
  const colours = {
    lumaOf: (i) => i,
    greenOf: (i) => 160 + (i % 10),
    redNear: () => 240,
  };
  const bodyOut = orcBodyPixels(Uint8Array.from([0, 35, 100, 245]), colours);
  assert.equal(bodyOut[0], 0);
  assert.equal(bodyOut[1], 165);
  assert.equal(bodyOut[2], 100);
  assert.equal(bodyOut[3], 165);

  const w = 10;
  const h = 10;
  const data = new Uint8Array(w * h).fill(35);
  data[5 * w + 5] = 242; // blood pixel on vampire face
  const out = orcHeadPixels(
    { width: w, height: h, data },
    { size: [w, h], tusks: [3, 6], lipRow: 6, vampire: true },
    3,
    colours,
  );
  assert.equal(out[5 * w + 5], 242, 'vampire blood stays red');
  assert.equal(out[4 * w + 3], 64, 'tusk tip');
  assert.equal(out[6 * w + 3], 66, 'tusk root');
  assert.equal(out[6 * w + 2], 67, 'man tusk flare');
});

test('Orsinium enclave integrates cleanly into 320x200 province map without breaking synthetic pickers', () => {
  assert.equal(pointInOrsinium(ORSINIUM_LABEL[0], ORSINIUM_LABEL[1]), true);
  assert.equal(pointInOrsinium(10, 10), false);

  const fullPicker = { width: MAP_W, height: MAP_H, data: new Uint8Array(MAP_W * MAP_H) };
  assert.equal(raceAtPickerPoint(fullPicker, ORSINIUM_LABEL[0], ORSINIUM_LABEL[1])?.key, 'Orc');
  const traced = traceProvinces(fullPicker);
  assert.equal(traced.some((p) => p.key === 'Orc' && p.enclave), true);

  const smallPicker = { width: 4, height: 3, data: new Uint8Array(12) };
  assert.equal(raceAtPickerPoint(smallPicker, 0, 0), null);
  assert.equal(traceProvinces(smallPicker).length, 0);

  const rows = raceDescriptionRows(raceByKey('Orc'), null);
  assert.ok(rows.length >= 2);
  assert.match(rows.map((r) => r.text).join(' '), /Orsinium/);
});

test('buildOrcArtFile builds valid FACE, BODY, and VAMP assets from real ARENA2', { skip: skipReal }, async () => {
  const read = async (name) => new Uint8Array(readFileSync(join(ARENA2, name)));
  const face = await buildOrcArtFile('FACE08I0.CIF', read);
  const cif = new CifRciFile();
  cif.load(face, 'FACE08I0.CIF');
  assert.equal(cif.recordCount, 10);

  const vamp = await buildOrcArtFile('VAMP08I0.CIF', read);
  const vcif = new CifRciFile();
  vcif.load(vamp, 'VAMP08I0.CIF');
  assert.ok(vcif.recordCount >= 10);

  const body = await buildOrcArtFile('BODY08I0.IMG', read);
  const img = new ImgFile();
  img.load(body, 'BODY08I0.IMG');
  assert.ok(img.getDFBitmap().data.length > 0);
});
