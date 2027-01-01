import { spawnSync } from 'node:child_process';

const startTime = performance.now();

const DFF_TESTS = [
  // Core DFF design-intent invariants (DFF_Changes.md & Rule 24)
  'test/systems/dff_design_invariants.test.js',
  'test/systems/dff_cross_mechanics_audit.test.js',
  'test/systems/cohesion/coh_w1.test.js',
  'test/systems/cohesion/coh_w2.test.js',
  'test/systems/cohesion/coh_w3.test.js',
  'test/systems/cohesion/coh_w4.test.js',
  'test/systems/cohesion/coh_w5.test.js',
  'test/systems/dff_cohesion_contracts.test.js',
  'test/systems/ways_w1.test.js',
  'test/systems/ways_w2_archery.test.js',
  'test/systems/ways_w2_tracking.test.js',
  'test/systems/ways_w3_druid_forms.test.js',
  'test/systems/ways_w3_wildbond_world.test.js',
  'test/systems/miniDungeons_clearing.test.js',
  'test/systems/miniDungeons_entrances.test.js',
  'test/world/worldOfDaggerfall/wod_expanded.test.js',
  // Balance Blocks 1-7
  'test/systems/living/balanceBlock1LivingNemesis.test.js',
  'test/systems/balanceBlock2Lethality.test.js',
  'test/systems/balanceBlock3StaggerReflexes.test.js',
  'test/systems/balanceBlock4PacksTraits.test.js',
  'test/systems/balanceBlock5ReputationMatrix.test.js',
  'test/systems/balanceBlock6RegionRisk.test.js',
  'test/systems/balanceBlock7ModularDifficulty.test.js',
  // Living Tamriel
  'test/systems/livingTravel.test.js',
  'test/systems/livingSceneWiring.test.js',
  'test/systems/livingTamrielStage1Parity.test.js',
  // Apotheosis
  'test/systems/apotheosis_stage0.test.js',
  'test/systems/apotheosis_stage4_4.test.js',
  // Necromancy, Spell Maker & Economy
  'test/systems/necromancy_integration.test.js',
  'test/systems/necromancy_phase5.test.js',
  'test/systems/necromancy_perks.test.js',
  'test/systems/spell/spellmakerwindow.test.js',
  'test/systems/soulgemstock.test.js',
  'test/systems/shopstock.test.js',
  // Project Legacy
  'test/systems/legacy_dynasty.test.js',
  'test/systems/legacy_offline_housing.test.js',
  'test/systems/legacy/auditlegacy.test.js',
  // Racial Overhaul
  'test/systems/racial_overhaul.test.js',
  'test/systems/racialquests.test.js',
  // Visual Overhaul, Renderer & Combat
  'test/render/la_cost.test.js',
  'test/render/la_post.test.js',
  'test/systems/arrow2_bowhide.test.js',
  'test/combat/weapon/smooth_weapon_anim.test.js',
  // UI, Storage, Audio & Gates
  'test/ui/font3_readable.test.js',
  'test/systems/save/filestorage.test.js',
  'test/systems/debug_console.test.js',
  'test/systems/audio.test.js',
  'test/systems/audio3d.test.js',
  'test/tooling/tamrielwide.test.js',
  'test/systems/org2_options.test.js',
];

console.log(`▶ Running DFF fast regression suite (${DFF_TESTS.length} files)...`);
const res = spawnSync(process.execPath, ['--test', ...DFF_TESTS], { stdio: 'inherit' });
const elapsed = ((performance.now() - startTime) / 1000).toFixed(2);

if (res.status === 0) {
  console.log(`\n✔ DFF FAST SUITE PASSED (${DFF_TESTS.length} files) in ${elapsed}s`);
  process.exit(0);
} else {
  console.error(`\n✖ DFF FAST SUITE FAILED in ${elapsed}s`);
  process.exit(res.status ?? 1);
}
