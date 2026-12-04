import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { dfWeaponShape, dfWeaponToMw, pickWeaponRecord, weaponRecords, parseBsaIndex } from '../../src/formats/morrowind/mwFirstPerson.js';
import { fpWeaponKey, weaponPartPaths } from '../../src/combat/fpArm.js';
import { WEAPONS } from '../../src/characters/weapons.js';
import { weaponOfMaterial } from '../../src/combat/enemyEquipment.js';

const rows = [
  ['Dagger', 0, 'dagger'], ['Tanto', 0, 'tanto'], ['Shortsword', 0, 'shortsword'], ['Wakazashi', 0, 'wakizashi'],
  ['Longsword', 1, 'longsword'], ['Katana', 1, 'katana'], ['Claymore', 2, 'claymore'], ['Dai_Katana', 2, 'dai-katana'],
  ['Mace', 3, 'mace'], ['Staff', 5, 'staff'], ['Warhammer', 4, 'warhammer'],
  ['War_Axe', 8, 'battle axe'], ['Battle_Axe', 7, 'war axe'], ['Long_Bow', 9, 'long bow'],   // PIN MOVED (MW-AXES): Daggerfall's axe names are Morrowind's crossed
];
const records = rows.map(([, type, name]) => ({ id: `daedric ${name}`, type, model: `w/${name}.nif`, enchanted: false }));
records.push({ id: 'daedric club', type: 3, model: 'w/club.nif', enchanted: false });

for (const [template, , name] of rows) {
  test(`model shape: Daedric ${template} selects its own mesh and preload`, () => {
    const weapon = weaponOfMaterial(WEAPONS[template], 9);
    const expected = records.find((r) => r.id === `daedric ${name}`);
    const got = pickWeaponRecord(records, dfWeaponToMw(weapon, WEAPONS), 'Daedric', { shape: dfWeaponShape(weapon, WEAPONS) });
    assert.equal(got.id, expected.id);
    assert.deepEqual(weaponPartPaths({ weapon, allWeapons: records }), [`meshes/${expected.model}`]);
    assert.equal(pickWeaponRecord([...records].reverse(), got.type, 'Daedric', { shape: dfWeaponShape(weapon, WEAPONS) }).id, expected.id);
  });
}
test('model shape: switching same-class, same-metal weapons invalidates the rig', () => {
  for (const names of [['Dagger', 'Tanto', 'Shortsword', 'Wakazashi'], ['Longsword', 'Katana'], ['Claymore', 'Dai_Katana']]) {
    assert.equal(new Set(names.map((n) => fpWeaponKey(weaponOfMaterial(WEAPONS[n], 9), false))).size, names.length);
  }
  assert.equal(fpWeaponKey({ werecreatureClaws: true }, false), fpWeaponKey(null, false));
});
test('model shape: missing mesh, absent equivalent, material, type and enchantment fallbacks remain safe', () => {
  const shape = 'longsword';
  const pool = [
    { id: 'daedric katana', type: 1, model: 'katana.nif', enchanted: false },
    { id: 'daedric longsword', type: 1, model: 'longsword.nif', enchanted: false },
    { id: 'iron longsword', type: 1, model: 'iron.nif', enchanted: false },
    { id: 'a daedric longsword', type: 1, model: 'enchanted.nif', enchanted: true },
  ];
  assert.equal(pickWeaponRecord(pool, 1, 'Daedric', { shape, has: (p) => p !== 'meshes/longsword.nif' }).id, 'daedric katana');
  assert.equal(pickWeaponRecord(pool, 1, 'Iron', { shape }).id, 'iron longsword');
  assert.equal(pickWeaponRecord(pool, 1, 'Daedric', { shape: 'broadsword' }).id, 'daedric katana');
  assert.equal(pickWeaponRecord(pool, 1, 'Daedric', { shape }).id, 'daedric longsword');
  assert.equal(pickWeaponRecord(pool, 9, 'Daedric', { shape }), null);
});
test('model shape: retail records select existing Daedric meshes', { skip: !process.env.MW_DATA_PATH }, () => {
  const retail = weaponRecords(new Uint8Array(readFileSync(join(process.env.MW_DATA_PATH, 'Morrowind.esm'))));
  const bsa = parseBsaIndex(new Uint8Array(readFileSync(join(process.env.MW_DATA_PATH, 'Morrowind.bsa'))));
  const files = new Set(bsa.files.map((f) => f.name));
  const has = (p) => files.has(p.toLowerCase());
  for (const [template, , name] of rows) {
    const weapon = weaponOfMaterial(WEAPONS[template], 9);
    const got = pickWeaponRecord(retail, dfWeaponToMw(weapon, WEAPONS), 'Daedric', { shape: dfWeaponShape(weapon, WEAPONS), has });
    assert.equal(got.id, `daedric ${name}`);
    assert.ok(has(`meshes/${got.model}`));
    assert.deepEqual(weaponPartPaths({ weapon, allWeapons: retail, has }), [`meshes/${got.model}`]);
  }
});

test('model shape: distinct silhouettes (dai-katana, katana, wakizashi, tanto, saber, shortbow, flail, staff, warhammer) avoid claymore/club/6th/daedric fallbacks', () => {
  const mwPool = [
    { id: 'steel dai-katana', type: 2, model: 'w/w_daikatana.nif', enchanted: false },
    { id: 'daedric dai-katana', type: 2, model: 'w/w_dai-katana_daedric.nif', enchanted: false },
    { id: 'iron claymore', type: 2, model: 'w/w_claymore_iron.nif', enchanted: false },
    { id: 'dwarven claymore', type: 2, model: 'w/w_claymore_dwarven.nif', enchanted: false },
    { id: 'silver claymore', type: 2, model: 'w/w_claymore_silver.nif', enchanted: false },
    { id: 'steel katana', type: 1, model: 'w/w_n_katana.nif', enchanted: false },
    { id: 'daedric katana', type: 1, model: 'w/w_katana_daedric.nif', enchanted: false },
    { id: 'iron saber', type: 1, model: 'w/w_saber_iron.nif', enchanted: false },
    { id: 'ebony scimitar', type: 1, model: 'w/w_ebony_scimitar.nif', enchanted: false },
    { id: 'iron broadsword', type: 1, model: 'w/w_broadsword_iron.nif', enchanted: false },
    { id: 'ebony broadsword', type: 1, model: 'w/w_broadsword_ebony.nif', enchanted: false },
    { id: 'iron wakizashi', type: 0, model: 'w/w_wakizashi_iron.nif', enchanted: false },
    { id: 'steel tanto', type: 0, model: 'w/w_tanto.nif', enchanted: false },
    { id: 'daedric tanto', type: 0, model: 'w/w_tanto_daedric.nif', enchanted: false },
    { id: 'iron dagger', type: 0, model: 'w/w_dagger_iron.nif', enchanted: false },
    { id: 'bonemold long bow', type: 9, model: 'w/w_longbow_bonemold.nif', enchanted: false },
    { id: 'short bow', type: 9, model: 'w/w_shortbow_steel.nif', enchanted: false },
    { id: 'steel longbow', type: 9, model: 'w/w_longbow_steel.nif', enchanted: false },
    { id: 'iron club', type: 3, model: 'w/w_club_iron.nif', enchanted: false },
    { id: 'iron mace', type: 3, model: 'w/w_mace_iron.nif', enchanted: false },
    { id: '6th bell hammer', type: 4, model: 'w/w_6th_hammer.nif', enchanted: false },
    { id: 'iron warhammer', type: 4, model: 'w/w_warhammer_iron.nif', enchanted: false },
    { id: 'daedric staff', type: 5, model: 'w/w_staff_daedric.nif', enchanted: false },
    { id: 'wooden staff', type: 5, model: 'w/w_staff_wood.nif', enchanted: false },
  ];
  // Dai-Katana across non-Daedric materials picks steel dai-katana instead of claymores or daedric dai-katana
  for (const mat of ['Iron', 'Elven', 'Dwarven', 'Ebony', 'Orcish']) {
    assert.equal(pickWeaponRecord(mwPool, 2, mat, { shape: 'daikatana' }).id, 'steel dai-katana', `${mat} Dai-Katana`);
  }
  assert.equal(pickWeaponRecord(mwPool, 2, 'Daedric', { shape: 'daikatana' }).id, 'daedric dai-katana');
  assert.equal(pickWeaponRecord(mwPool, 1, 'Ebony', { shape: 'katana' }).id, 'steel katana');
  assert.equal(pickWeaponRecord(mwPool, 0, 'Silver', { shape: 'tanto' }).id, 'steel tanto');
  assert.equal(pickWeaponRecord(mwPool, 0, 'Elven', { shape: 'wakizashi' }).id, 'iron wakizashi');
  assert.equal(pickWeaponRecord(mwPool, 1, 'Ebony', { shape: 'saber' }).id, 'ebony scimitar');
  assert.equal(pickWeaponRecord(mwPool, 9, 'Steel', { shape: 'shortbow' }).id, 'short bow');
  assert.equal(pickWeaponRecord(mwPool, 9, 'Iron', { shape: 'shortbow' }).id, 'short bow');
  assert.equal(pickWeaponRecord(mwPool, 3, 'Iron', { shape: 'flail' }).id, 'iron mace');
  assert.equal(pickWeaponRecord(mwPool, 4, 'Ebony', { shape: 'warhammer' }).id, 'iron warhammer');
  assert.equal(pickWeaponRecord(mwPool, 5, 'Iron', { shape: 'staff' }).id, 'wooden staff');
  assert.equal(dfWeaponShape({ templateIndex: 514 }, WEAPONS), 'mace');
});
