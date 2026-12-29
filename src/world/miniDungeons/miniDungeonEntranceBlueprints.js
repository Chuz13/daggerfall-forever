// @ts-check
// Pillar 1: 12 Curated Tamriel-Wide Dungeon-Entrance Mini-Dungeon Blueprints (v1).
// Inspired by compact ARENA2 CAST*, RUIN*, GRVE*, and DUNG* exterior blocks (zero CUST blocks).
// Strictly capped at radius <= 18m, <= 14 exterior models, <= 2 exterior lights so sites place
// cleanly on Tamriel 2.0 16x relief without terrain flattening.

const CELLS_CRYPT_20 = Object.freeze([
  [0, 0],
  [0, 1], [-1, 1], [1, 1],
  [0, 2], [-1, 2], [1, 2],
  [0, 3], [-1, 3], [1, 3], [2, 3], [-2, 3],
  [0, 4], [-1, 4], [1, 4], [2, 4], [-2, 4],
  [0, 5], [-1, 5], [1, 5],
]);

const CELLS_BARROW_22 = Object.freeze([
  [0, 0],
  [0, 1],
  [0, 2], [-1, 2], [1, 2],
  [0, 3], [-1, 3], [1, 3], [-2, 3], [2, 3],
  [0, 4], [-1, 4], [1, 4], [-2, 4], [2, 4],
  [0, 5], [-1, 5], [1, 5],
  [0, 6], [-1, 6], [1, 6], [0, 7],
]);

const CELLS_UNDERCROFT_19 = Object.freeze([
  [0, 0],
  [0, 1], [1, 1], [-1, 1],
  [0, 2], [1, 2], [-1, 2], [2, 2],
  [0, 3], [1, 3], [-1, 3], [2, 3], [-2, 3],
  [0, 4], [1, 4], [-1, 4], [-2, 4],
  [0, 5], [1, 5],
]);

const CELLS_TOMB_21 = Object.freeze([
  [0, 0],
  [0, 1], [-1, 1], [1, 1],
  [0, 2], [-1, 2], [1, 2],
  [0, 3], [-2, 3], [-1, 3], [1, 3], [2, 3],
  [0, 4], [-2, 4], [-1, 4], [1, 4], [2, 4],
  [0, 5], [-1, 5], [1, 5], [0, 6],
]);

const CELLS_CAVERN_20 = Object.freeze([
  [0, 0],
  [0, 1], [1, 1],
  [0, 2], [1, 2], [-1, 2],
  [0, 3], [1, 3], [-1, 3], [-2, 3],
  [0, 4], [1, 4], [-1, 4], [-2, 4], [2, 4],
  [0, 5], [1, 5], [-1, 5], [2, 5],
  [1, 6],
]);

const CELLS_VAULT_18 = Object.freeze([
  [0, 0],
  [0, 1], [-1, 1], [1, 1],
  [0, 2], [-1, 2], [1, 2],
  [0, 3], [-1, 3], [1, 3],
  [0, 4], [-1, 4], [1, 4], [-2, 4], [2, 4],
  [0, 5], [-1, 5], [1, 5],
]);

const CELLS_MIRE_20 = Object.freeze([
  [0, 0],
  [0, 1], [-1, 1],
  [0, 2], [-1, 2], [1, 2],
  [0, 3], [-1, 3], [1, 3], [2, 3],
  [0, 4], [-1, 4], [1, 4], [2, 4], [-2, 4],
  [0, 5], [-1, 5], [1, 5], [-2, 5],
  [0, 6],
]);

export const MINI_DUNGEON_ENTRANCE_BLUEPRINTS = Object.freeze([
  // ── 5 Overworld Surface Stronghold Ruins ──────────────────────────────────
  Object.freeze({
    schemaVersion: 1,
    id: 'ruined_gatehouse',
    kind: 'overworld',
    natural: false,
    entranceSite: true,
    category: 'gatehouse',
    lootProfile: 'martial',
    provinces: ['HighRock', 'Imperial'],
    nameKey: 'miniLoc.ruined_gatehouse.name',
    name: 'Ruined Gatehouse',
    weight: 9,
    climates: ['Temperate', 'Mountain'],
    placement: { mode: 'flat', radius: 17, maxSlope: 1.8 },
    overworldIcon: { modelId: 506, heightM: 16 },
    exterior: {
      models: [
        { modelId: 506, dx: 0, dy: 0, dz: -7.5, yawDeg: 90, sinkM: 0.3 },
        { modelId: 43502, dx: -11.0, dy: 0, dz: 3.0, yawDeg: 90, sinkM: 0.25 },
        { modelId: 43508, dx: 10.5, dy: 0, dz: 2.5, yawDeg: 270, sinkM: 0.25 },
        { modelId: 41731, dx: -6.5, dy: 0, dz: 7.5, yawDeg: 25, sinkM: 0.08 },
        { modelId: 41732, dx: 6.5, dy: 0, dz: 7.5, yawDeg: 130, sinkM: 0.08 },
      ],
      flats: [
        { archive: 210, record: 20, dx: 0, dy: 0, dz: 9.5, light: { range: 12, color: [1.0, 0.72, 0.38] } },
        { archive: 205, record: 24, dx: 4.2, dy: 0, dz: 5.2 },
      ],
    },
    interior: null,
    containers: [
      { id: 'main_chest', role: 'main', where: 'exterior', modelId: 41811, dx: 0, dy: 0, dz: 4.8, yawDeg: 0, lootBias: 1.3 },
      { id: 'crates_1', role: 'side', where: 'exterior', modelId: 41834, dx: -6.2, dy: 0, dz: 4.2, yawDeg: 18, lootBias: 0.8 },
    ],
    encounters: {
      count: [3, 5],
      spawnPoints: [
        { where: 'exterior', dx: -4.5, dz: 9.0 },
        { where: 'exterior', dx: 4.5, dz: 9.0 },
        { where: 'exterior', dx: -3.5, dz: 1.5 },
        { where: 'exterior', dx: 3.5, dz: 1.5 },
      ],
      groups: [
        {
          id: 'imperial_deserters',
          weight: 5,
          leader: { mobile: 'Knight', minLevel: 6, chance: 0.5 },
          pool: [
            { mobile: 'Warrior', weight: 4, maxLevel: 12 },
            { mobile: 'Archer', weight: 3, maxLevel: 14 },
            { mobile: 'Rogue', weight: 2, maxLevel: 8 },
            { mobile: 'Knight', weight: 2, minLevel: 6 },
            { mobile: 'Battlemage', weight: 1, minLevel: 8 },
          ],
        },
        {
          id: 'undead_garrison',
          weight: 3,
          leader: { mobile: 'Wraith', minLevel: 7, chance: 0.45 },
          pool: [
            { mobile: 'SkeletalWarrior', weight: 4, maxLevel: 9 },
            { mobile: 'Zombie', weight: 3, minLevel: 2, maxLevel: 8 },
            { mobile: 'Ghost', weight: 2, minLevel: 5 },
            { mobile: 'Wraith', weight: 1, minLevel: 8 },
          ],
        },
      ],
    },
  }),

  Object.freeze({
    schemaVersion: 1,
    id: 'yokudan_sun_citadel',
    kind: 'overworld',
    natural: false,
    entranceSite: true,
    category: 'citadel',
    lootProfile: 'reliquary',
    provinces: ['Hammerfell', 'Elsweyr'],
    nameKey: 'miniLoc.yokudan_sun_citadel.name',
    name: 'Sun-Bleached Citadel',
    weight: 9,
    climates: ['Desert', 'Temperate'],
    placement: { mode: 'flat', radius: 18, maxSlope: 1.8 },
    overworldIcon: { modelId: 43800, heightM: 15 },
    exterior: {
      models: [
        { modelId: 43800, dx: 0, dy: 0, dz: -8.5, yawDeg: 0, sinkM: 0.3 },
        { modelId: 43405, dx: -10.5, dy: 0, dz: 2.5, yawDeg: 90, sinkM: 0.25 },
        { modelId: 43408, dx: 10.5, dy: 0, dz: 2.5, yawDeg: 270, sinkM: 0.25 },
        { modelId: 62324, dx: -6.5, dy: 0, dz: 8.0, yawDeg: 0, sinkM: 0.1 },
        { modelId: 62324, dx: 6.5, dy: 0, dz: 8.0, yawDeg: 180, sinkM: 0.1 },
      ],
      flats: [
        { archive: 210, record: 20, dx: 0, dy: 0, dz: 8.5, light: { range: 12, color: [1.0, 0.78, 0.42] } },
      ],
    },
    interior: null,
    containers: [
      { id: 'main_chest', role: 'main', where: 'exterior', modelId: 41811, dx: 0, dy: 0, dz: 3.8, yawDeg: 0, lootBias: 1.35 },
      { id: 'side_urn', role: 'side', where: 'exterior', modelId: 41834, dx: 5.2, dy: 0, dz: 3.5, yawDeg: 35, lootBias: 0.85 },
    ],
    encounters: {
      count: [3, 5],
      spawnPoints: [
        { where: 'exterior', dx: -4.2, dz: 5.8 },
        { where: 'exterior', dx: 3.2, dz: 6.2 },
        { where: 'exterior', dx: -3.8, dz: 1.5 },
        { where: 'exterior', dx: 4.5, dz: 0.8 },
      ],
      groups: [
        {
          id: 'desert_raiders',
          weight: 5,
          leader: { mobile: 'Spellsword', minLevel: 6, chance: 0.5 },
          pool: [
            { mobile: 'Rogue', weight: 3, maxLevel: 7 },
            { mobile: 'Archer', weight: 3, maxLevel: 12 },
            { mobile: 'Barbarian', weight: 2, minLevel: 3, maxLevel: 12 },
            { mobile: 'Spellsword', weight: 2, minLevel: 5 },
          ],
        },
        {
          id: 'desert_undead',
          weight: 4,
          leader: { mobile: 'Mummy', minLevel: 6, chance: 0.55 },
          pool: [
            { mobile: 'SkeletalWarrior', weight: 4, maxLevel: 9 },
            { mobile: 'Mummy', weight: 3, minLevel: 4 },
            { mobile: 'Ghost', weight: 2, minLevel: 6 },
          ],
        },
      ],
    },
  }),

  Object.freeze({
    schemaVersion: 1,
    id: 'imperial_border_bastion',
    kind: 'overworld',
    natural: false,
    entranceSite: true,
    category: 'gatehouse',
    lootProfile: 'martial',
    provinces: ['Imperial', 'HighRock'],
    nameKey: 'miniLoc.imperial_border_bastion.name',
    name: 'Border Bastion Ruin',
    weight: 9,
    climates: ['Temperate', 'Mountain', 'Desert'],
    placement: { mode: 'flat', radius: 18, maxSlope: 1.8 },
    overworldIcon: { modelId: 859, heightM: 18 },
    exterior: {
      models: [
        { modelId: 859, dx: 0, dy: 0, dz: -8.5, yawDeg: 0, sinkM: 0.45 },
        { modelId: 43506, dx: -10.8, dy: 0, dz: 3.5, yawDeg: 105, sinkM: 0.25 },
        { modelId: 43508, dx: 11.2, dy: 0, dz: 3.5, yawDeg: 255, sinkM: 0.25 },
        { modelId: 41832, dx: -3.2, dy: 0, dz: 9.2, yawDeg: 15, sinkM: 0.05 },
      ],
      flats: [
        { archive: 210, record: 20, dx: 0, dy: 0, dz: 9.5, light: { range: 12, color: [1.0, 0.72, 0.36] } },
      ],
    },
    interior: null,
    containers: [
      { id: 'main_chest', role: 'main', where: 'exterior', modelId: 41811, dx: 5.5, dy: 0, dz: 7.5, yawDeg: 210, lootBias: 1.3 },
      { id: 'crates_1', role: 'side', where: 'exterior', modelId: 41834, dx: -6.8, dy: 0, dz: 6.5, yawDeg: 40, lootBias: 0.8 },
    ],
    encounters: {
      count: [3, 5],
      spawnPoints: [
        { where: 'exterior', dx: -3.8, dz: 6.8 },
        { where: 'exterior', dx: 3.8, dz: 6.8 },
        { where: 'exterior', dx: -6.2, dz: 3.2 },
        { where: 'exterior', dx: 5.8, dz: 3.2 },
      ],
      groups: [
        {
          id: 'imperial_deserters',
          weight: 5,
          leader: { mobile: 'Battlemage', minLevel: 7, chance: 0.5 },
          pool: [
            { mobile: 'Warrior', weight: 4, minLevel: 2 },
            { mobile: 'Archer', weight: 3, maxLevel: 14 },
            { mobile: 'Knight', weight: 2, minLevel: 6 },
            { mobile: 'Battlemage', weight: 1, minLevel: 8 },
          ],
        },
        {
          id: 'orc_warband',
          weight: 3,
          leader: { mobile: 'OrcWarlord', minLevel: 7, chance: 0.5 },
          pool: [
            { mobile: 'Orc', weight: 4, minLevel: 2, maxLevel: 9 },
            { mobile: 'OrcSergeant', weight: 3, minLevel: 4 },
            { mobile: 'OrcShaman', weight: 2, minLevel: 7 },
          ],
        },
      ],
    },
  }),

  Object.freeze({
    schemaVersion: 1,
    id: 'marble_arch_sanctum',
    kind: 'overworld',
    natural: false,
    entranceSite: true,
    category: 'sanctum',
    lootProfile: 'arcane',
    provinces: ['Sumurset', 'Imperial'],
    nameKey: 'miniLoc.marble_arch_sanctum.name',
    name: 'Marble Arch Sanctum',
    weight: 9,
    climates: ['Temperate', 'Desert', 'Swamp'],
    placement: { mode: 'flat', radius: 16, maxSlope: 1.8 },
    overworldIcon: { modelId: 43204, heightM: 16 },
    exterior: {
      models: [
        { modelId: 43204, dx: -4.9, dy: 0, dz: -11.5, yawDeg: 0, sinkM: 0.25 },
        { modelId: 62312, dx: 0, dy: 0, dz: 3.5, yawDeg: 0, sinkM: 0.2 },
        { modelId: 62316, dx: -6.5, dy: 0, dz: -4.5, yawDeg: 0, sinkM: 0.1 },
        { modelId: 62316, dx: 6.5, dy: 0, dz: -4.5, yawDeg: 180, sinkM: 0.1 },
        { modelId: 41731, dx: -6.5, dy: 0, dz: 6.0, yawDeg: 45, sinkM: 0.08 },
        { modelId: 41732, dx: 6.5, dy: 0, dz: 6.0, yawDeg: 225, sinkM: 0.08 },
      ],
      flats: [
        { archive: 210, record: 20, dx: -3.2, dy: 0, dz: 5.5, light: { range: 12, color: [0.85, 0.9, 1.0] } },
        { archive: 210, record: 20, dx: 3.2, dy: 0, dz: 5.5, light: { range: 12, color: [0.85, 0.9, 1.0] } },
      ],
    },
    interior: null,
    containers: [
      { id: 'main_chest', role: 'main', where: 'exterior', modelId: 41811, dx: 0, dy: 0, dz: -1.5, yawDeg: 0, lootBias: 1.35 },
      { id: 'arcane_crate', role: 'side', where: 'exterior', modelId: 41834, dx: 4.5, dy: 0, dz: -1.0, yawDeg: 60, lootBias: 0.9 },
    ],
    encounters: {
      count: [2, 4],
      spawnPoints: [
        { where: 'exterior', dx: -4.2, dz: 1.5 },
        { where: 'exterior', dx: 4.2, dz: 1.5 },
        { where: 'exterior', dx: 0, dz: 6.5 },
      ],
      groups: [
        {
          id: 'daedric_ruin_cult',
          weight: 5,
          leader: { mobile: 'Sorcerer', minLevel: 7, chance: 0.5 },
          pool: [
            { mobile: 'Mage', weight: 4, maxLevel: 12 },
            { mobile: 'Spellsword', weight: 3, minLevel: 3 },
            { mobile: 'Sorcerer', weight: 2, minLevel: 6 },
            { mobile: 'Imp', weight: 2, maxLevel: 8 },
            { mobile: 'FireAtronach', weight: 1, minLevel: 9 },
          ],
        },
        {
          id: 'bound_atronachs',
          weight: 3,
          minLevel: 5,
          leader: { mobile: 'Daedroth', minLevel: 11, chance: 0.45 },
          pool: [
            { mobile: 'FireAtronach', weight: 3, minLevel: 5 },
            { mobile: 'IceAtronach', weight: 3, minLevel: 6 },
            { mobile: 'IronAtronach', weight: 2, minLevel: 8 },
            { mobile: 'Daedroth', weight: 1, minLevel: 10 },
          ],
        },
      ],
    },
  }),

  Object.freeze({
    schemaVersion: 1,
    id: 'canopy_temple_ruin',
    kind: 'overworld',
    natural: false,
    entranceSite: true,
    category: 'sanctum',
    lootProfile: 'alchemical',
    provinces: ['Valenwood', 'Elsweyr', 'BlackMarsh'],
    nameKey: 'miniLoc.canopy_temple_ruin.name',
    name: 'Overgrown Temple Ruin',
    weight: 9,
    climates: ['Temperate', 'Swamp'],
    placement: { mode: 'flat', radius: 16, maxSlope: 1.8 },
    overworldIcon: { modelId: 43202, heightM: 15 },
    exterior: {
      models: [
        { modelId: 43202, dx: -5.8, dy: 0, dz: -12.7, yawDeg: 0, sinkM: 0.3 },
        { modelId: 43502, dx: -9.5, dy: 0, dz: 1.5, yawDeg: 90, sinkM: 0.25 },
        { modelId: 43508, dx: 9.5, dy: 0, dz: 1.5, yawDeg: 270, sinkM: 0.25 },
        { modelId: 41731, dx: -4.5, dy: 0, dz: 6.5, yawDeg: 35, sinkM: 0.08 },
        { modelId: 41732, dx: 4.5, dy: 0, dz: 6.5, yawDeg: 145, sinkM: 0.08 },
      ],
      flats: [
        { archive: 210, record: 1, dx: 0, dy: 0, dz: 5.5, light: { range: 12, color: [0.95, 0.78, 0.42] } },
      ],
    },
    interior: null,
    containers: [
      { id: 'main_chest', role: 'main', where: 'exterior', modelId: 41811, dx: 0, dy: 0, dz: 1.8, yawDeg: 0, lootBias: 1.25 },
      { id: 'herb_crate', role: 'side', where: 'exterior', modelId: 41834, dx: -3.8, dy: 0, dz: 2.2, yawDeg: 20, lootBias: 0.9 },
    ],
    encounters: {
      count: [2, 4],
      spawnPoints: [
        { where: 'exterior', dx: -4.0, dz: 4.5 },
        { where: 'exterior', dx: 4.0, dz: 4.5 },
        { where: 'exterior', dx: 0, dz: 7.5 },
      ],
      groups: [
        {
          id: 'wild_spirits',
          weight: 5,
          leader: { mobile: 'Spriggan', minLevel: 4, chance: 0.5 },
          pool: [
            { mobile: 'Spriggan', weight: 4, maxLevel: 12 },
            { mobile: 'Nymph', weight: 3, minLevel: 3 },
            { mobile: 'Spider', weight: 3, maxLevel: 8 },
            { mobile: 'Harpy', weight: 2, minLevel: 5 },
          ],
        },
        {
          id: 'swamp_coven',
          weight: 3,
          leader: { mobile: 'Nightblade', minLevel: 6, chance: 0.45 },
          pool: [
            { mobile: 'Healer', weight: 2, maxLevel: 10 },
            { mobile: 'Mage', weight: 3, maxLevel: 12 },
            { mobile: 'Nightblade', weight: 2, minLevel: 5 },
          ],
        },
      ],
    },
  }),

  // ── 7 Underground Entrance Delves ─────────────────────────────────────────
  Object.freeze({
    schemaVersion: 1,
    id: 'moorland_mausoleum',
    kind: 'underground',
    natural: false,
    entranceSite: true,
    category: 'mausoleum',
    lootProfile: 'reliquary',
    provinces: ['HighRock', 'Imperial'],
    nameKey: 'miniLoc.moorland_mausoleum.name',
    name: 'Moorland Mausoleum',
    weight: 9,
    climates: ['Temperate', 'Mountain'],
    placement: { mode: 'flat', radius: 14, maxSlope: 1.8 },
    overworldIcon: { modelId: 43603, heightM: 15 },
    exterior: {
      entrance: { modelId: 43603, dx: 0, dy: 0, dz: 0, yawDeg: 0, sinkM: 0.1 },
      models: [
        { modelId: 43506, dx: -7.5, dy: 0, dz: -2.0, yawDeg: 90, sinkM: 0.25 },
        { modelId: 43508, dx: 7.5, dy: 0, dz: -2.0, yawDeg: 270, sinkM: 0.25 },
        { modelId: 41731, dx: -4.2, dy: 0, dz: 4.5, yawDeg: 20, sinkM: 0.08 },
      ],
      flats: [
        { archive: 210, record: 20, dx: 3.5, dy: 0, dz: 3.5, light: { range: 11, color: [1.0, 0.72, 0.36] } },
      ],
    },
    interior: {
      fabricPool: 'house1',
      wallSet: 6,
      restyleSet: 19,
      storeys: 1,
      keepRandomFurniture: false,
      cells: CELLS_CRYPT_20,
      props: [
        { modelId: 41834, cell: [-1, 1], dx: -0.25, dz: 0.4, yawDeg: 0 },
        { modelId: 41108, cell: [1, 1], dx: 0.5, dz: 0.0, yawDeg: 90 },
        { modelId: 41822, cell: [-2, 4], dx: -0.6, dz: 0.6, yawDeg: 25 },
        { modelId: 41116, cell: [2, 4], dx: 0.9, dz: -0.2, yawDeg: 270 },
      ],
      flats: [
        { archive: 210, record: 13, cell: [0, 1], dx: 0, dy: 1.5, dz: 0 },
        { archive: 210, record: 13, cell: [0, 3], dx: 0, dy: 1.5, dz: 0 },
        { archive: 210, record: 13, cell: [0, 5], dx: 0, dy: 1.5, dz: 0 },
      ],
      spawnPoints: [
        { cell: [0, 2], dx: 0, dz: 0.2 },
        { cell: [-2, 3], dx: 0.2, dz: 0 },
        { cell: [2, 3], dx: -0.2, dz: 0 },
        { cell: [0, 5], dx: 0, dz: -0.3 },
      ],
    },
    containers: [
      { id: 'main_chest', role: 'main', where: 'interior', cell: [0, 5], modelId: 41811, dx: 0, dy: 0, dz: 0.9, yawDeg: 180, lootBias: 1.35 },
      { id: 'side_crypt', role: 'side', where: 'interior', cell: [2, 4], modelId: 41818, dx: 0.4, dy: 0, dz: 0.7, yawDeg: 90, lootBias: 0.85 },
    ],
    encounters: {
      count: [3, 5],
      groups: [
        {
          id: 'crypt_undead',
          weight: 5,
          leader: { mobile: 'Wraith', minLevel: 6, chance: 0.5 },
          pool: [
            { mobile: 'SkeletalWarrior', weight: 4, maxLevel: 9 },
            { mobile: 'Zombie', weight: 3, minLevel: 2, maxLevel: 8 },
            { mobile: 'Ghost', weight: 2, minLevel: 5 },
            { mobile: 'Wraith', weight: 2, minLevel: 7 },
          ],
        },
        {
          id: 'vampire_lair',
          weight: 2,
          minLevel: 8,
          leader: { mobile: 'VampireAncient', minLevel: 14, chance: 0.4 },
          pool: [
            { mobile: 'Vampire', weight: 3, minLevel: 8 },
            { mobile: 'GiantBat', weight: 3, maxLevel: 10 },
            { mobile: 'SkeletalWarrior', weight: 2, maxLevel: 10 },
          ],
        },
      ],
    },
  }),

  Object.freeze({
    schemaVersion: 1,
    id: 'nordic_barrow_mouth',
    kind: 'underground',
    natural: false,
    entranceSite: true,
    category: 'barrow',
    lootProfile: 'scholarly',
    provinces: ['Skyrim'],
    nameKey: 'miniLoc.nordic_barrow_mouth.name',
    name: 'Nordic Barrow Mouth',
    weight: 10,
    climates: ['Mountain', 'Temperate'],
    placement: { mode: 'flat', radius: 16, maxSlope: 1.8 },
    overworldIcon: { modelId: 43601, heightM: 15 },
    exterior: {
      entrance: { modelId: 43601, dx: 0, dy: 0, dz: 0, yawDeg: 0, sinkM: 0.1 },
      models: [
        { modelId: 41731, dx: -4.8, dy: 0, dz: 3.5, yawDeg: 15, sinkM: 0.1 },
        { modelId: 41732, dx: 4.8, dy: 0, dz: 3.5, yawDeg: 195, sinkM: 0.1 },
        { modelId: 43506, dx: -8.5, dy: 0, dz: -4.0, yawDeg: 40, sinkM: 0.25 },
      ],
      flats: [
        { archive: 210, record: 20, dx: 0, dy: 0, dz: 5.5, light: { range: 11, color: [0.95, 0.78, 0.45] } },
      ],
    },
    interior: {
      fabricPool: 'house1',
      wallSet: 6,
      restyleSet: 20,
      storeys: 1,
      keepRandomFurniture: false,
      cells: CELLS_BARROW_22,
      props: [
        { modelId: 41834, cell: [-1, 2], dx: -0.25, dz: 0.3, yawDeg: 0 },
        { modelId: 41003, cell: [1, 2], dx: 0.85, dz: 0.0, yawDeg: 270 },
        { modelId: 41108, cell: [-2, 4], dx: -0.6, dz: 0.3, yawDeg: 90 },
        { modelId: 41822, cell: [2, 4], dx: 0.5, dz: 0.5, yawDeg: 35 },
      ],
      flats: [
        { archive: 210, record: 13, cell: [0, 1], dx: 0, dy: 1.5, dz: 0 },
        { archive: 210, record: 13, cell: [0, 4], dx: 0, dy: 1.5, dz: 0 },
        { archive: 210, record: 13, cell: [0, 6], dx: 0, dy: 1.5, dz: 0 },
      ],
      spawnPoints: [
        { cell: [0, 2], dx: 0, dz: 0.2 },
        { cell: [-2, 3], dx: 0.2, dz: 0 },
        { cell: [2, 3], dx: -0.2, dz: 0 },
        { cell: [0, 6], dx: 0, dz: -0.2 },
      ],
    },
    containers: [
      { id: 'main_chest', role: 'main', where: 'interior', cell: [0, 7], modelId: 41811, dx: 0, dy: 0, dz: 0.8, yawDeg: 180, lootBias: 1.35 },
      { id: 'barrow_urn', role: 'side', where: 'interior', cell: [-1, 6], modelId: 41818, dx: -0.4, dy: 0, dz: 0.5, yawDeg: 20, lootBias: 0.85 },
    ],
    encounters: {
      count: [3, 5],
      groups: [
        {
          id: 'nordic_draugr',
          weight: 6,
          leader: { mobile: 'Wraith', minLevel: 6, chance: 0.55 },
          pool: [
            { mobile: 'SkeletalWarrior', weight: 4, maxLevel: 10 },
            { mobile: 'Zombie', weight: 3, minLevel: 2, maxLevel: 9 },
            { mobile: 'Ghost', weight: 2, minLevel: 5 },
            { mobile: 'Wraith', weight: 2, minLevel: 8 },
          ],
        },
        {
          id: 'mountain_raiders',
          weight: 2,
          leader: { mobile: 'Barbarian', minLevel: 5, chance: 0.45 },
          pool: [
            { mobile: 'Barbarian', weight: 4, maxLevel: 12 },
            { mobile: 'Archer', weight: 3, maxLevel: 12 },
            { mobile: 'Warrior', weight: 2, minLevel: 4 },
          ],
        },
      ],
    },
  }),

  Object.freeze({
    schemaVersion: 1,
    id: 'frost_crag_undercroft',
    kind: 'underground',
    natural: false,
    entranceSite: true,
    category: 'cavern',
    lootProfile: 'martial',
    provinces: ['Skyrim', 'HighRock'],
    nameKey: 'miniLoc.frost_crag_undercroft.name',
    name: 'Frost-Crag Undercroft',
    weight: 9,
    climates: ['Mountain'],
    placement: { mode: 'flat', radius: 15, maxSlope: 1.8 },
    overworldIcon: { modelId: 43506, heightM: 14 },
    exterior: {
      entrance: { modelId: 43600, dx: 0, dy: 0, dz: 0, yawDeg: 0, sinkM: 0.05 },
      models: [
        { modelId: 43510, dx: 0, dy: 0, dz: -1.2, yawDeg: 90, sinkM: 0.25 },
        { modelId: 43506, dx: -7.5, dy: 0, dz: 1.5, yawDeg: 90, sinkM: 0.25 },
        { modelId: 43508, dx: 7.5, dy: 0, dz: 1.5, yawDeg: 270, sinkM: 0.25 },
        { modelId: 41832, dx: 2.8, dy: 0, dz: 3.2, yawDeg: 20, sinkM: 0.05 },
      ],
      flats: [
        { archive: 210, record: 20, dx: -2.8, dy: 0, dz: 4.0, light: { range: 11, color: [0.95, 0.72, 0.36] } },
      ],
    },
    interior: {
      fabricPool: 'house1',
      wallSet: 6,
      restyleSet: 23,
      storeys: 1,
      keepRandomFurniture: false,
      cells: CELLS_UNDERCROFT_19,
      props: [
        { modelId: 41834, cell: [1, 1], dx: 0.25, dz: 0.4, yawDeg: 0 },
        { modelId: 41116, cell: [-2, 3], dx: -0.6, dz: 0.2, yawDeg: 90 },
        { modelId: 41108, cell: [2, 3], dx: 0.5, dz: -0.2, yawDeg: 90 },
      ],
      flats: [
        { archive: 210, record: 13, cell: [0, 1], dx: 0, dy: 1.5, dz: 0 },
        { archive: 210, record: 13, cell: [0, 3], dx: 0, dy: 1.5, dz: 0 },
        { archive: 210, record: 13, cell: [1, 5], dx: 0, dy: 1.5, dz: 0 },
      ],
      spawnPoints: [
        { cell: [0, 2], dx: 0, dz: 0.2 },
        { cell: [-1, 3], dx: 0.2, dz: 0 },
        { cell: [2, 2], dx: -0.2, dz: 0 },
        { cell: [0, 5], dx: 0, dz: -0.2 },
      ],
    },
    containers: [
      { id: 'main_chest', role: 'main', where: 'interior', cell: [1, 5], modelId: 41811, dx: 0.2, dy: 0, dz: 0.8, yawDeg: 180, lootBias: 1.3 },
      { id: 'side_crate', role: 'side', where: 'interior', cell: [-2, 4], modelId: 41818, dx: -0.3, dy: 0, dz: 0.7, yawDeg: 45, lootBias: 0.8 },
    ],
    encounters: {
      count: [3, 5],
      groups: [
        {
          id: 'orc_warband',
          weight: 5,
          leader: { mobile: 'OrcWarlord', minLevel: 6, chance: 0.5 },
          pool: [
            { mobile: 'Orc', weight: 4, maxLevel: 9 },
            { mobile: 'OrcSergeant', weight: 3, minLevel: 4 },
            { mobile: 'OrcShaman', weight: 2, minLevel: 6 },
          ],
        },
        {
          id: 'dwemer_remnant_constructs',
          weight: 3,
          minLevel: 5,
          leader: { mobile: 'IronAtronach', minLevel: 10, chance: 0.45 },
          pool: [
            { mobile: 'IronAtronach', weight: 3, minLevel: 6 },
            { mobile: 'IceAtronach', weight: 2, minLevel: 6 },
            { mobile: 'SkeletalWarrior', weight: 2, maxLevel: 9 },
          ],
        },
      ],
    },
  }),

  Object.freeze({
    schemaVersion: 1,
    id: 'velothi_ancestral_tomb',
    kind: 'underground',
    natural: false,
    entranceSite: true,
    category: 'mausoleum',
    lootProfile: 'arcane',
    provinces: ['Morrowind'],
    nameKey: 'miniLoc.velothi_ancestral_tomb.name',
    name: 'Ancestral Tomb',
    weight: 10,
    climates: ['Desert', 'Mountain', 'Temperate'],
    placement: { mode: 'flat', radius: 14, maxSlope: 1.8 },
    overworldIcon: { modelId: 43603, heightM: 15 },
    exterior: {
      entrance: { modelId: 43603, dx: 0, dy: 0, dz: 0, yawDeg: 0, sinkM: 0.1 },
      models: [
        { modelId: 41731, dx: -5.2, dy: 0, dz: 2.2, yawDeg: 0, sinkM: 0.1 },
        { modelId: 41731, dx: 5.2, dy: 0, dz: 2.2, yawDeg: 180, sinkM: 0.1 },
      ],
      flats: [
        { archive: 210, record: 20, dx: -2.6, dy: 0, dz: 4.5, light: { range: 11, color: [1.0, 0.58, 0.3] } },
        { archive: 210, record: 20, dx: 2.6, dy: 0, dz: 4.5, light: { range: 11, color: [1.0, 0.58, 0.3] } },
      ],
    },
    interior: {
      fabricPool: 'house1',
      wallSet: 6,
      restyleSet: 63,
      storeys: 1,
      keepRandomFurniture: false,
      cells: CELLS_TOMB_21,
      props: [
        { modelId: 41003, cell: [-1, 1], dx: -0.6, dz: 0.3, yawDeg: 90 },
        { modelId: 41834, cell: [1, 1], dx: 0.25, dz: 0.3, yawDeg: 0 },
        { modelId: 41822, cell: [-2, 4], dx: -0.5, dz: 0.6, yawDeg: 20 },
      ],
      flats: [
        { archive: 210, record: 13, cell: [0, 1], dx: 0, dy: 1.5, dz: 0 },
        { archive: 210, record: 13, cell: [0, 3], dx: 0, dy: 1.5, dz: 0 },
        { archive: 210, record: 13, cell: [0, 5], dx: 0, dy: 1.5, dz: 0 },
      ],
      spawnPoints: [
        { cell: [0, 2], dx: 0, dz: 0.2 },
        { cell: [-2, 3], dx: 0.2, dz: 0 },
        { cell: [2, 3], dx: -0.2, dz: 0 },
        { cell: [0, 5], dx: 0, dz: -0.2 },
      ],
    },
    containers: [
      { id: 'main_chest', role: 'main', where: 'interior', cell: [0, 6], modelId: 41811, dx: 0, dy: 0, dz: 0.8, yawDeg: 180, lootBias: 1.35 },
      { id: 'ash_urn', role: 'side', where: 'interior', cell: [2, 4], modelId: 41818, dx: 0.4, dy: 0, dz: 0.7, yawDeg: 90, lootBias: 0.9 },
    ],
    encounters: {
      count: [3, 5],
      groups: [
        {
          id: 'dunmer_ancestral',
          weight: 6,
          leader: { mobile: 'Wraith', minLevel: 6, chance: 0.55 },
          pool: [
            { mobile: 'SkeletalWarrior', weight: 4, maxLevel: 9 },
            { mobile: 'Ghost', weight: 3, minLevel: 3 },
            { mobile: 'Zombie', weight: 2, maxLevel: 8 },
            { mobile: 'Wraith', weight: 2, minLevel: 7 },
          ],
        },
        {
          id: 'daedric_ruin_cult',
          weight: 3,
          leader: { mobile: 'Daedroth', minLevel: 9, chance: 0.45 },
          pool: [
            { mobile: 'FireDaedra', weight: 2, minLevel: 7 },
            { mobile: 'Spellsword', weight: 3, minLevel: 4 },
            { mobile: 'Mage', weight: 2, maxLevel: 12 },
          ],
        },
      ],
    },
  }),

  Object.freeze({
    schemaVersion: 1,
    id: 'basalt_ash_sanctum',
    kind: 'underground',
    natural: false,
    entranceSite: true,
    category: 'cavern',
    lootProfile: 'alchemical',
    provinces: ['Morrowind'],
    nameKey: 'miniLoc.basalt_ash_sanctum.name',
    name: 'Basalt Ash Sanctum',
    weight: 9,
    climates: ['Mountain', 'Desert', 'Swamp'],
    placement: { mode: 'slope', radius: 13, maxSlope: 14 },
    overworldIcon: { modelId: 43601, heightM: 14 },
    exterior: {
      entrance: { modelId: 43601, dx: 0, dy: 0, dz: 0, yawDeg: 0, sinkM: 0.15 },
      models: [
        { modelId: 41732, dx: -4.2, dy: 0, dz: 2.5, yawDeg: 35, sinkM: 0.1 },
        { modelId: 41731, dx: 4.5, dy: 0, dz: 2.0, yawDeg: 210, sinkM: 0.1 },
      ],
      flats: [
        { archive: 210, record: 1, dx: 0, dy: 0, dz: 4.5, light: { range: 11, color: [1.0, 0.55, 0.25] } },
      ],
    },
    interior: {
      fabricPool: 'house1',
      wallSet: 6,
      restyleSet: 47,
      storeys: 1,
      keepRandomFurniture: false,
      cells: CELLS_CAVERN_20,
      props: [
        { modelId: 41834, cell: [1, 1], dx: 0.25, dz: 0.3, yawDeg: 0 },
        { modelId: 41822, cell: [-2, 4], dx: -0.4, dz: 0.5, yawDeg: 15 },
      ],
      flats: [
        { archive: 210, record: 1, cell: [0, 2], dx: 0, dy: 0, dz: 0 },
        { archive: 210, record: 1, cell: [0, 4], dx: 0, dy: 0, dz: 0 },
        { archive: 210, record: 1, cell: [1, 6], dx: 0, dy: 0, dz: 0 },
      ],
      spawnPoints: [
        { cell: [0, 2], dx: 0, dz: 0.2 },
        { cell: [-1, 3], dx: 0.2, dz: 0 },
        { cell: [2, 4], dx: -0.2, dz: 0 },
        { cell: [1, 5], dx: 0, dz: -0.2 },
      ],
    },
    containers: [
      { id: 'main_chest', role: 'main', where: 'interior', cell: [1, 6], modelId: 41811, dx: 0, dy: 0, dz: 0.8, yawDeg: 180, lootBias: 1.3 },
      { id: 'ash_stash', role: 'side', where: 'interior', cell: [2, 5], modelId: 41818, dx: 0.4, dy: 0, dz: 0.6, yawDeg: 35, lootBias: 0.9 },
    ],
    encounters: {
      count: [3, 5],
      groups: [
        {
          id: 'daedric_ruin_cult',
          weight: 5,
          leader: { mobile: 'FireDaedra', minLevel: 7, chance: 0.45 },
          pool: [
            { mobile: 'Imp', weight: 3, maxLevel: 8 },
            { mobile: 'FireAtronach', weight: 3, minLevel: 5 },
            { mobile: 'FireDaedra', weight: 2, minLevel: 7 },
            { mobile: 'Mage', weight: 2, maxLevel: 12 },
          ],
        },
        {
          id: 'dunmer_ancestral',
          weight: 4,
          leader: { mobile: 'Ghost', minLevel: 5, chance: 0.45 },
          pool: [
            { mobile: 'Zombie', weight: 4, maxLevel: 8 },
            { mobile: 'SkeletalWarrior', weight: 3, maxLevel: 10 },
            { mobile: 'Ghost', weight: 2, minLevel: 4 },
          ],
        },
      ],
    },
  }),

  Object.freeze({
    schemaVersion: 1,
    id: 'red_mesa_vault',
    kind: 'underground',
    natural: false,
    entranceSite: true,
    category: 'cavern',
    lootProfile: 'scholarly',
    provinces: ['Hammerfell', 'Elsweyr'],
    nameKey: 'miniLoc.red_mesa_vault.name',
    name: 'Red-Mesa Vault',
    weight: 9,
    climates: ['Desert', 'Mountain'],
    placement: { mode: 'slope', radius: 13, maxSlope: 14 },
    overworldIcon: { modelId: 43602, heightM: 14 },
    exterior: {
      entrance: { modelId: 43602, dx: 0, dy: 0, dz: 0, yawDeg: 0, sinkM: 0.15 },
      models: [
        { modelId: 43400, dx: -5.2, dy: 0, dz: 2.0, yawDeg: 45, sinkM: 0.2 },
        { modelId: 41731, dx: 4.8, dy: 0, dz: 2.5, yawDeg: 20, sinkM: 0.1 },
      ],
      flats: [
        { archive: 210, record: 20, dx: -2.2, dy: 0, dz: 4.0, light: { range: 11, color: [1.0, 0.78, 0.42] } },
      ],
    },
    interior: {
      fabricPool: 'house1',
      wallSet: 6,
      restyleSet: 45,
      storeys: 1,
      keepRandomFurniture: false,
      cells: CELLS_VAULT_18,
      props: [
        { modelId: 41834, cell: [-1, 1], dx: -0.25, dz: 0.3, yawDeg: 0 },
        { modelId: 41003, cell: [1, 1], dx: 0.85, dz: 0.0, yawDeg: 270 },
        { modelId: 41108, cell: [-2, 4], dx: -0.5, dz: 0.3, yawDeg: 90 },
      ],
      flats: [
        { archive: 210, record: 13, cell: [0, 1], dx: 0, dy: 1.5, dz: 0 },
        { archive: 210, record: 13, cell: [0, 3], dx: 0, dy: 1.5, dz: 0 },
        { archive: 210, record: 13, cell: [0, 5], dx: 0, dy: 1.5, dz: 0 },
      ],
      spawnPoints: [
        { cell: [0, 2], dx: 0, dz: 0.2 },
        { cell: [-1, 3], dx: 0.2, dz: 0 },
        { cell: [1, 3], dx: -0.2, dz: 0 },
        { cell: [0, 5], dx: 0, dz: -0.2 },
      ],
    },
    containers: [
      { id: 'main_chest', role: 'main', where: 'interior', cell: [0, 5], modelId: 41811, dx: 0, dy: 0, dz: 0.8, yawDeg: 180, lootBias: 1.35 },
      { id: 'vault_crate', role: 'side', where: 'interior', cell: [2, 4], modelId: 41818, dx: 0.3, dy: 0, dz: 0.6, yawDeg: 90, lootBias: 0.85 },
    ],
    encounters: {
      count: [3, 4],
      groups: [
        {
          id: 'dwemer_remnant_constructs',
          weight: 5,
          leader: { mobile: 'IronAtronach', minLevel: 7, chance: 0.5 },
          pool: [
            { mobile: 'GiantScorpion', weight: 3, maxLevel: 9 },
            { mobile: 'Spider', weight: 2, maxLevel: 8 },
            { mobile: 'IronAtronach', weight: 3, minLevel: 5 },
          ],
        },
        {
          id: 'desert_raiders',
          weight: 3,
          leader: { mobile: 'Nightblade', minLevel: 5, chance: 0.45 },
          pool: [
            { mobile: 'Thief', weight: 3, maxLevel: 6 },
            { mobile: 'Rogue', weight: 4, maxLevel: 10 },
            { mobile: 'Nightblade', weight: 2, minLevel: 5 },
          ],
        },
      ],
    },
  }),

  Object.freeze({
    schemaVersion: 1,
    id: 'sunken_mire_crypt',
    kind: 'underground',
    natural: false,
    entranceSite: true,
    category: 'mausoleum',
    lootProfile: 'alchemical',
    provinces: ['BlackMarsh', 'Valenwood'],
    nameKey: 'miniLoc.sunken_mire_crypt.name',
    name: 'Sunken Mire Crypt',
    weight: 10,
    climates: ['Swamp', 'Temperate'],
    placement: { mode: 'flat', radius: 14, maxSlope: 1.8 },
    overworldIcon: { modelId: 43603, heightM: 14 },
    exterior: {
      entrance: { modelId: 43603, dx: 0, dy: 0, dz: 0, yawDeg: 0, sinkM: 0.15 },
      models: [
        { modelId: 43506, dx: -7.5, dy: 0, dz: 2.0, yawDeg: 105, sinkM: 0.3 },
        { modelId: 43508, dx: 7.5, dy: 0, dz: 2.0, yawDeg: 255, sinkM: 0.3 },
      ],
      flats: [
        { archive: 210, record: 1, dx: 0, dy: 0, dz: 4.5, light: { range: 11, color: [0.82, 0.95, 0.55] } },
      ],
    },
    interior: {
      fabricPool: 'house1',
      wallSet: 6,
      restyleSet: 24,
      storeys: 1,
      keepRandomFurniture: false,
      cells: CELLS_MIRE_20,
      props: [
        { modelId: 41834, cell: [-1, 1], dx: -0.25, dz: 0.3, yawDeg: 0 },
        { modelId: 41822, cell: [2, 3], dx: 0.5, dz: 0.5, yawDeg: 25 },
        { modelId: 41116, cell: [-2, 4], dx: -0.5, dz: 0.3, yawDeg: 90 },
      ],
      flats: [
        { archive: 210, record: 13, cell: [0, 1], dx: 0, dy: 1.5, dz: 0 },
        { archive: 210, record: 13, cell: [0, 3], dx: 0, dy: 1.5, dz: 0 },
        { archive: 210, record: 13, cell: [0, 5], dx: 0, dy: 1.5, dz: 0 },
      ],
      spawnPoints: [
        { cell: [0, 2], dx: 0, dz: 0.2 },
        { cell: [-1, 3], dx: 0.2, dz: 0 },
        { cell: [2, 3], dx: -0.6, dz: -0.5 },
        { cell: [0, 5], dx: 0, dz: -0.2 },
      ],
    },
    containers: [
      { id: 'main_chest', role: 'main', where: 'interior', cell: [0, 6], modelId: 41811, dx: 0, dy: 0, dz: 0.8, yawDeg: 180, lootBias: 1.3 },
      { id: 'mire_crate', role: 'side', where: 'interior', cell: [-2, 5], modelId: 41818, dx: -0.4, dy: 0, dz: 0.6, yawDeg: 20, lootBias: 0.9 },
    ],
    encounters: {
      count: [3, 5],
      groups: [
        {
          id: 'swamp_horrors',
          weight: 5,
          leader: { mobile: 'Wraith', minLevel: 6, chance: 0.45 },
          pool: [
            { mobile: 'Zombie', weight: 4, maxLevel: 9 },
            { mobile: 'Spider', weight: 3, maxLevel: 8 },
            { mobile: 'SkeletalWarrior', weight: 3, maxLevel: 9 },
            { mobile: 'Wraith', weight: 1, minLevel: 7 },
          ],
        },
        {
          id: 'swamp_necromancers',
          weight: 3,
          leader: { mobile: 'Sorcerer', minLevel: 7, chance: 0.5 },
          pool: [
            { mobile: 'Mage', weight: 3, maxLevel: 12 },
            { mobile: 'Zombie', weight: 3, maxLevel: 8 },
            { mobile: 'Sorcerer', weight: 2, minLevel: 6 },
          ],
        },
      ],
    },
  }),
]);
